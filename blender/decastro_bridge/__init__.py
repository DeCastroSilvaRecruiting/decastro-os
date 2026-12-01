# De Castro OS Bridge — a Blender add-on that makes imagery for the De Castro OS app world.
#
#  * Set up scene: loads the app's world layout as markers, so you model in the right place.
#  * Models: everything in the "DCOS Models" collection exports as .glb into assets/models/,
#    with its position and turn written to assets/models/manifest.json. The app loads them into the 3D world.
#  * Art: cameras in the "DCOS Art" collection named after an art slot (title.png, ws-learn.png…) render at
#    that slot's size into assets/art/. The Tower banners, portraits and title pick them up.
#  * Publish: commits through your local git clone, or uploads with the GitHub API using a token kept only in
#    Blender's preferences on this computer.
#
# Install: Edit › Preferences › Get Extensions › ▾ › Install from Disk… and pick decastro_bridge.zip
# (or Add-ons › Install from Disk on older builds). Then View3D › Sidebar (N) › De Castro OS.

bl_info = {
    "name": "De Castro OS Bridge",
    "author": "De Castro OS",
    "version": (1, 2, 0),
    "blender": (4, 2, 0),
    "location": "View3D > Sidebar > De Castro OS",
    "description": "Export models and render art for the De Castro OS app world, and publish them to GitHub",
    "category": "Import-Export",
}

import base64
import json
import time
import math
import os
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request

import bpy
from bpy.props import BoolProperty, EnumProperty, StringProperty

MODELS = "DCOS Models"
ART = "DCOS Art"
LAYOUT = "DCOS Layout"
DEFAULT_REPO = "DeCastroSilvaRecruiting/decastro-os"
SITE = "https://decastrosilvarecruiting.github.io/decastro-os/"
ADDON_ID = __package__ or __name__


# ------------------------------------------------------------------ settings
def prefs():
    return bpy.context.preferences.addons[ADDON_ID].preferences


class DCOS_Preferences(bpy.types.AddonPreferences):
    bl_idname = ADDON_ID

    repo_dir: StringProperty(
        name="Project folder",
        description="Your local copy of the decastro-os repository (git clone). Leave empty to upload with a token instead",
        subtype="DIR_PATH",
        default="",
    )
    github_repo: StringProperty(name="GitHub repository", default=DEFAULT_REPO)
    branch: StringProperty(name="Branch", default="main")
    token: StringProperty(
        name="GitHub token",
        description="Fine-grained token with Contents: read and write on decastro-os only. Stored in Blender's preferences on this computer",
        subtype="PASSWORD",
        default="",
    )

    def draw(self, context):
        col = self.layout.column()
        col.prop(self, "repo_dir")
        col.label(text="With a project folder, files are written there and published with git.")
        col.separator()
        col.prop(self, "github_repo")
        col.prop(self, "branch")
        col.prop(self, "token")
        col.label(text="Without a folder, files upload straight to GitHub with this token (decastro-os only).")


def repo_dir():
    d = bpy.path.abspath(prefs().repo_dir or "").rstrip("\\/")
    return d if d and os.path.isdir(os.path.join(d, "assets")) else ""


def out_dir():
    """Where files are written: the project folder, or a temporary staging folder for API uploads."""
    d = repo_dir()
    if d:
        return d
    d = os.path.join(tempfile.gettempdir(), "dcos-bridge")
    os.makedirs(os.path.join(d, "assets", "models"), exist_ok=True)
    os.makedirs(os.path.join(d, "assets", "art"), exist_ok=True)
    return d


# ------------------------------------------------------------------ reading project files (local, else the live site)
def read_online(rel):
    """The published copy of a site file (bypassing local copies), or None when offline."""
    if not getattr(bpy.app, "online_access", True):
        return None
    try:
        with urllib.request.urlopen(SITE + rel.replace("\\", "/") + f"?t={int(time.time())}", timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:
        return None


def read_json(rel):
    d = repo_dir()
    if d and os.path.isfile(os.path.join(d, rel)):
        with open(os.path.join(d, rel), "r", encoding="utf-8") as f:
            return json.load(f)
    staged = os.path.join(out_dir(), rel)
    if os.path.isfile(staged):
        with open(staged, "r", encoding="utf-8") as f:
            return json.load(f)
    if not getattr(bpy.app, "online_access", True):
        return None
    try:
        with urllib.request.urlopen(SITE + rel.replace("\\", "/"), timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:
        return None


def art_slots():
    data = read_json("assets/art/slots.json") or {}
    return data.get("slots", [])


def slot_items(self, context):
    items = [(s["file"], s["file"], s.get("where", "")) for s in art_slots()]
    return items or [("title.png", "title.png", "Title art")]


# ------------------------------------------------------------------ helpers
def collection(name, color="COLOR_04"):
    col = bpy.data.collections.get(name)
    if not col:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
        try:
            col.color_tag = color
        except Exception:
            pass
    return col


def blender_to_app(v):
    """Blender (x, y, z), Z up  →  app (x, z, -y), Y up. Same conversion as the glTF exporter."""
    return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]


def app_to_blender(p):
    return (p[0], -p[2], p[1])


def roots(col):
    """Top-level objects of a collection (their children export with them)."""
    objs = set(col.all_objects)
    return [o for o in col.all_objects if o.parent is None or o.parent not in objs]


def slug(name):
    keep = "".join(ch.lower() if ch.isalnum() else "-" for ch in name).strip("-")
    while "--" in keep:
        keep = keep.replace("--", "-")
    return keep or "model"


# ------------------------------------------------------------------ core actions (also used by render_cli.py)
def setup_scene(report=print):
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    models, art, lay = collection(MODELS, "COLOR_05"), collection(ART, "COLOR_03"), collection(LAYOUT, "COLOR_01")
    layout = read_json("assets/models/world-layout.json")
    if not layout:
        report("Could not read world-layout.json from the project folder or the live site")
        return 0
    for o in list(lay.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    n = 0
    for m in layout.get("markers", []):
        e = bpy.data.objects.new(f"@{m['name']}", None)
        e.empty_display_type = "CONE" if m.get("kind") == "module" else "PLAIN_AXES"
        e.empty_display_size = 0.6
        e.location = app_to_blender(m["pos"])
        e["dcos_label"] = m.get("label", m["name"])
        e.hide_render = True
        lay.objects.link(e)
        n += 1
    if "@ground-guide" not in bpy.data.objects:
        mesh = bpy.data.meshes.new("ground-guide")
        r = 24.0
        mesh.from_pydata([(-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0)], [], [(0, 1, 2, 3)])
        g = bpy.data.objects.new("@ground-guide", mesh)
        g.display_type = "WIRE"
        g.hide_render = True
        lay.objects.link(g)
    if not any(o.type == "LIGHT" for o in scene.objects):
        sun = bpy.data.lights.new("Sun", "SUN")
        sun.energy = 3.0
        so = bpy.data.objects.new("Sun", sun)
        so.rotation_euler = (math.radians(50), 0, math.radians(35))
        scene.collection.objects.link(so)
    report(f"Layout ready: {n} markers. Model inside '{MODELS}', add art cameras in '{ART}'.")
    return n


def island_local(app_pos, turn_deg):
    layout = read_json("assets/models/world-layout.json") or {}
    isl = [m for m in layout.get("markers", []) if m.get("kind") == "island"]
    if not isl:
        return app_pos, round(turn_deg, 2)
    mk = min(isl, key=lambda m: (m["pos"][0] - app_pos[0]) ** 2 + (m["pos"][2] - app_pos[2]) ** 2)
    a = math.radians(mk["deg"])
    th = math.atan2(-math.cos(a), -math.sin(a))
    dx, dz = app_pos[0] - mk["pos"][0], app_pos[2] - mk["pos"][2]
    c, n = math.cos(th), math.sin(th)
    # inverse of the app's Ry(th): x = c*dx - n*dz, z = n*dx + c*dz
    lx, lz = c * dx - n * dz, n * dx + c * dz
    return [round(lx, 4), round(app_pos[1], 4), round(lz, 4)], round(turn_deg - math.degrees(th), 2)


def gltf_export(path, colors=True):
    """Export the selection as .glb. Painted models carry their colours per vertex; baked models carry a compact
    WebP (or JPEG) texture atlas instead. Options differ between Blender versions, so fall back gracefully."""
    base = dict(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                export_texcoords=True, export_normals=True, export_materials="EXPORT", export_cameras=False,
                export_lights=False, export_animations=False)
    col = [{"export_vertex_color": "ACTIVE"}, {"export_colors": True}] if colors else [{"export_vertex_color": "NONE"}, {"export_colors": False}]
    img = [{"export_image_format": "WEBP"}, {"export_image_format": "JPEG", "export_jpeg_quality": 86}, {}]
    for c in col + [{}]:
        for i in img:
            try:
                return bpy.ops.export_scene.gltf(**base, **c, **i)
            except TypeError:
                continue
    return bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True)


def export_models(report=print):
    col = bpy.data.collections.get(MODELS)
    if not col or not col.all_objects:
        report(f"Nothing in the '{MODELS}' collection")
        return []
    base = out_dir()
    mdir = os.path.join(base, "assets", "models")
    os.makedirs(mdir, exist_ok=True)
    man_path = os.path.join(mdir, "manifest.json")
    manifest = None
    if os.path.isfile(man_path):
        with open(man_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)
    online = read_online("assets/models/manifest.json")
    if manifest is None:
        manifest = online or {"version": 1, "models": []}
    elif online:  # keep models added elsewhere (another tool, another computer) that this folder has not seen yet
        have = {m["name"] for m in manifest.get("models", [])}
        manifest.setdefault("models", []).extend(m for m in online.get("models", []) if m.get("name") not in have)
    by_name = {m["name"]: m for m in manifest.get("models", [])}
    written = []
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for root in roots(col):
        name = slug(root.name)
        # Position and turn go to the manifest; the model is exported at the origin.
        loc, rot = root.location.copy(), root.rotation_euler.copy()
        mode = root.rotation_mode
        root.rotation_mode = "XYZ"
        turn = root.rotation_euler.z
        root.location = (0, 0, 0)
        root.rotation_euler.z = 0
        bpy.ops.object.select_all(action="DESELECT")
        stack = [root]
        while stack:
            o = stack.pop()
            if o.visible_get():
                o.select_set(True)
            stack.extend(o.children)
        bpy.context.view_layer.objects.active = root
        path = os.path.join(mdir, f"{name}.glb")
        try:
            gltf_export(path, colors=not root.get("dcos_baked"))
        finally:
            root.location = loc
            root.rotation_euler = rot
            root.rotation_mode = mode
        entry = by_name.get(name, {"name": name})
        entry.update({"file": f"{name}.glb", "pos": blender_to_app(loc), "rotY": round(math.degrees(turn), 2), "scale": 1})
        theme = str(root.get("dcos_island", "")).strip()
        if theme:
            # Island model: store its place relative to the nearest island marker (+z facing the estate), so the app
            # can stand it on whichever island that venture gets.
            entry["island"] = theme
            entry["pos"], entry["rotY"] = island_local(blender_to_app(loc), math.degrees(turn))
        else:
            entry.pop("island", None)
        entry.setdefault("shadow", True)
        # Custom properties on the object steer how the app uses it (set by the Franschhoek builder, or by hand).
        hides = [h.strip() for h in str(root.get("dcos_hides", "")).split(",") if h.strip()]
        if hides:
            entry["hides"] = hides
        else:
            entry.pop("hides", None)
        if root.get("dcos_replaces"):
            entry["replaces"] = str(root["dcos_replaces"])
        else:
            entry.pop("replaces", None)
        if "dcos_shadow" in root:
            entry["shadow"] = bool(root["dcos_shadow"])
        if root.get("dcos_pass"):
            entry["pass"] = str(root["dcos_pass"])
        by_name[name] = entry
        written.append(f"assets/models/{name}.glb")
    manifest["version"] = 1
    manifest["models"] = sorted(by_name.values(), key=lambda m: m["name"])
    with open(man_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    written.append("assets/models/manifest.json")
    report(f"Exported {len(written) - 1} model(s)")
    return written


def render_art(only=None, report=print):
    col = bpy.data.collections.get(ART)
    slots = {s["file"]: s for s in art_slots()}
    # Any camera named like an image file renders; known slots use their size, others a banner (portraits square).
    for o in (col.all_objects if col else []):
        f = o.name.split(".png")[0] + ".png" if ".png" in o.name else None
        if o.type == "CAMERA" and f and f not in slots:
            slots[f] = {"file": f, "size": "1024x1024" if f in ("matthew.png", "lizzie.png") else "1536x640"}
    cams = [o for o in (col.all_objects if col else []) if o.type == "CAMERA" and (o.name.split(".png")[0] + ".png") in slots]
    if only:
        cams = [c for c in cams if c.name.split(".png")[0] + ".png" == only]
    if not cams:
        report(f"No cameras in the '{ART}' collection. Run Build Franschhoek estate, or Add art camera, first")
        return []
    scene = bpy.context.scene
    base = out_dir()
    adir = os.path.join(base, "assets", "art")
    os.makedirs(adir, exist_ok=True)
    keep = (scene.camera, scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage, scene.render.filepath, scene.render.image_settings.file_format)
    written = []
    try:
        scene.render.image_settings.file_format = "PNG"
        scene.render.resolution_percentage = 100
        for cam in cams:
            f = cam.name.split(".png")[0] + ".png"
            w, h = (int(x) for x in slots[f]["size"].lower().split("x"))
            scene.camera = cam
            scene.render.resolution_x, scene.render.resolution_y = w, h
            scene.render.filepath = os.path.join(adir, f)
            bpy.ops.render.render(write_still=True)
            written.append(f"assets/art/{f}")
            report(f"Rendered {f} at {w}x{h}")
    finally:
        scene.camera, scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage, scene.render.filepath, scene.render.image_settings.file_format = keep
    return written


def add_art_camera(slot):
    col = collection(ART, "COLOR_03")
    s = {x["file"]: x for x in art_slots()}.get(slot, {"size": "1536x640"})
    w, h = (int(x) for x in s["size"].lower().split("x"))
    cam_data = bpy.data.cameras.new(slot)
    cam_data.lens = 35
    cam = bpy.data.objects.new(slot, cam_data)
    cam.location = (0, -14, 7)
    cam.rotation_euler = (math.radians(68), 0, 0)
    col.objects.link(cam)
    scene = bpy.context.scene
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = w, h
    return cam


# ------------------------------------------------------------------ publishing
def publish(files, message, report=print):
    """Publish written files: git in the project folder if there is one, else the GitHub contents API."""
    files = sorted(set(files))
    if not files:
        report("Nothing to publish")
        return False
    d = repo_dir()
    if d and os.path.isdir(os.path.join(d, ".git")) and shutil.which("git"):
        try:
            run = lambda *a: subprocess.run(["git", *a], cwd=d, check=True, capture_output=True, text=True)
            run("pull", "--rebase", "--autostash")
            run("add", "--", *files)
            if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=d).returncode == 0:
                report("No changes to publish")
                return True
            run("commit", "-m", message)
            run("push")
            report(f"Pushed {len(files)} file(s). The site updates in a few minutes.")
            return True
        except subprocess.CalledProcessError as e:
            report(f"git failed: {(e.stderr or e.stdout or str(e)).strip()[:300]}")
            return False
    p = prefs()
    if not getattr(bpy.app, "online_access", True):
        report("Turn on Preferences › System › Network › Allow Online Access to upload")
        return False
    if not p.token:
        report("Set a project folder (git) or a GitHub token in the add-on preferences")
        return False
    base = out_dir()
    headers = {"Authorization": f"Bearer {p.token}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "dcos-blender-bridge"}
    ok = 0
    for rel in files:
        url = f"https://api.github.com/repos/{p.github_repo}/contents/{rel}"
        sha = None
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{url}?ref={p.branch}", headers=headers), timeout=30) as r:
                sha = json.loads(r.read().decode()).get("sha")
        except urllib.error.HTTPError as e:
            if e.code != 404:
                report(f"{rel}: GitHub {e.code}")
                continue
        with open(os.path.join(base, rel), "rb") as f:
            content = base64.b64encode(f.read()).decode()
        body = {"message": f"{message} ({os.path.basename(rel)})", "content": content, "branch": p.branch}
        if sha:
            body["sha"] = sha
        req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={**headers, "Content-Type": "application/json"}, method="PUT")
        try:
            with urllib.request.urlopen(req, timeout=120):
                ok += 1
        except urllib.error.HTTPError as e:
            report(f"{rel}: GitHub {e.code} {e.read().decode()[:200]}")
    report(f"Uploaded {ok}/{len(files)} file(s). The site updates in a few minutes.")
    return ok == len(files)


# ------------------------------------------------------------------ operators
class DCOS_OT_setup(bpy.types.Operator):
    bl_idname = "dcos.setup_scene"
    bl_label = "Set up world layout"
    bl_description = "Create the De Castro OS collections and load the app's world markers"

    def execute(self, context):
        setup_scene(lambda m: self.report({"INFO"}, m))
        return {"FINISHED"}


class DCOS_OT_add_camera(bpy.types.Operator):
    bl_idname = "dcos.add_art_camera"
    bl_label = "Add art camera"
    bl_description = "Add a camera for an art slot, sized to that slot"
    slot: EnumProperty(name="Art slot", items=slot_items)

    def invoke(self, context, event):
        return context.window_manager.invoke_props_dialog(self)

    def execute(self, context):
        cam = add_art_camera(self.slot)
        self.report({"INFO"}, f"Camera {cam.name} added: frame the shot through it (Numpad 0)")
        return {"FINISHED"}


class DCOS_OT_export(bpy.types.Operator):
    bl_idname = "dcos.export_models"
    bl_label = "Export models"
    publish_too: BoolProperty(default=False)

    def execute(self, context):
        files = export_models(lambda m: self.report({"INFO"}, m))
        if self.publish_too and files:
            publish(files, "art: models from Blender", lambda m: self.report({"INFO"}, m))
        return {"FINISHED"}


class DCOS_OT_render(bpy.types.Operator):
    bl_idname = "dcos.render_art"
    bl_label = "Render art"
    publish_too: BoolProperty(default=False)

    def execute(self, context):
        files = render_art(report=lambda m: self.report({"INFO"}, m))
        if self.publish_too and files:
            publish(files, "art: renders from Blender", lambda m: self.report({"INFO"}, m))
        return {"FINISHED"}


class DCOS_OT_franschhoek(bpy.types.Operator):
    bl_idname = "dcos.build_franschhoek"
    bl_label = "Build Franschhoek estate"
    bl_description = "Rebuild the farm as a Cape Dutch wine estate in the Franschhoek valley: manor, cottages, vineyards, oaks, dam, mountains, sky and art cameras"

    def invoke(self, context, event):
        return context.window_manager.invoke_confirm(self, event)

    def execute(self, context):
        from . import franschhoek
        franschhoek.build(lambda m: self.report({"INFO"}, m))
        return {"FINISHED"}


class DCOS_OT_open_site(bpy.types.Operator):
    bl_idname = "dcos.open_site"
    bl_label = "Open the app"

    def execute(self, context):
        bpy.ops.wm.url_open(url=SITE + "#/engine")
        return {"FINISHED"}


class DCOS_PT_panel(bpy.types.Panel):
    bl_label = "De Castro OS"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "De Castro OS"

    def draw(self, context):
        lay = self.layout
        p = prefs()
        box = lay.box()
        box.label(text=("Folder: " + repo_dir()) if repo_dir() else ("Upload with token" if p.token else "Set up in Preferences ›  Add-ons"), icon="FILE_FOLDER")
        lay.operator("dcos.setup_scene", icon="WORLD")
        lay.operator("dcos.build_franschhoek", icon="SCENE_DATA")
        lay.separator()
        lay.label(text=f"Models  ({MODELS})")
        row = lay.row(align=True)
        row.operator("dcos.export_models", text="Export", icon="EXPORT").publish_too = False
        row.operator("dcos.export_models", text="Export + publish", icon="URL").publish_too = True
        lay.separator()
        lay.label(text=f"Art  ({ART})")
        lay.operator("dcos.add_art_camera", icon="CAMERA_DATA")
        row = lay.row(align=True)
        row.operator("dcos.render_art", text="Render", icon="RENDER_STILL").publish_too = False
        row.operator("dcos.render_art", text="Render + publish", icon="URL").publish_too = True
        lay.separator()
        lay.operator("dcos.open_site", icon="WORLD_DATA")


CLASSES = (DCOS_Preferences, DCOS_OT_setup, DCOS_OT_franschhoek, DCOS_OT_add_camera, DCOS_OT_export, DCOS_OT_render, DCOS_OT_open_site, DCOS_PT_panel)


def register():
    for c in CLASSES:
        bpy.utils.register_class(c)


def unregister():
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)
