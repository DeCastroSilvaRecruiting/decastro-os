# Franschhoek estate builder: rebuilds the De Castro OS farm as a Cape winelands estate in the Franschhoek valley.
#
# Two layers on the same objects:
#   * Game layer, exported to the app ("DCOS Models"): light meshes with painted vertex colours.
#       valley-terrain (valley floor, foothills, the mountain wall)   hides the app's ground and hills
#       vineyards (trellised rows on the valley slopes)                 hides the app's planting
#       oak-trees (oak avenue, oaks and stone pines)                    hides the app's planting
#       manor (Cape Dutch H-plan homestead, thatch, holbol gables)      replaces the farmhouse
#       wine-cellar (at the seed store)                                  joins the farmhouse group
#       module-<k> (a gabled cottage or cellar per workshop)            replaces each workshop building
#       farm-dam (the pond as a farm dam)                                hides the app's pond
#   * Render layer, Blender only: subdivision and displacement that only apply in renders, fynbos scattered on the
#     slopes, gravel farm roads, Cycles, a physical sky with late-afternoon sun from the north-west, and a camera for
#     every art slot it can frame (title.png, ws-hq.png, ws-<workshop>.png).
#
# Scale: 1 Blender unit = 1 app unit = about 10 real metres. App (x, y, z) Y-up = Blender (x, -z, y) Z-up.
# Blender +Y is north. The valley opens to the north-west and the mountains rise highest to the east and south,
# as around Franschhoek. An artistic recreation, not a survey: heights and distances are compressed.

import math
import random

import bpy
import bmesh
from mathutils import Quaternion, Vector, noise

from . import ART, MODELS, collection, read_json

RENDER = "FH Render"
SCATTER = "FH Scatter sources"
TAG = "dcos_fh"
SEED = 1688  # the year the Huguenots reached the valley

SLOT_DEG = [96, 136, 176, 216, 256, 292]
CORE = 27.0  # flat valley floor the app's paths and islands sit on


# ------------------------------------------------------------------ colour
def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def jitter(c, rnd, amt=0.06):
    k = 1 + (rnd.random() - 0.5) * 2 * amt
    return tuple(max(0.0, min(1.0, x * k)) for x in c)


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ mesh builder
class MB:
    """Collects vertices, faces and a colour per corner, then makes one object with a painted material."""

    def __init__(self):
        self.v, self.f, self.c, self.m = [], [], [], []
        self.mat = "paint"  # material for the faces added next (see MATERIALS)

    def face(self, pts, col):
        base = len(self.v)
        self.v.extend(pts)
        self.f.append(tuple(range(base, base + len(pts))))
        cols = col if isinstance(col, list) else [col] * len(pts)
        self.c.extend(cols)
        self.m.append(self.mat)

    def box(self, c, s, col, rot=0.0):
        cx, cy, cz = c
        hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
        co, si = math.cos(rot), math.sin(rot)
        P = lambda x, y, z: (cx + x * co - y * si, cy + x * si + y * co, cz + z)
        corners = [P(x, y, z) for z in (-hz, hz) for y in (-hy, hy) for x in (-hx, hx)]
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            self.face([corners[i] for i in q], col)

    def extrude(self, pts2d, plane, offset, depth, col, side_col=None):
        """A flat polygon (u, v) extruded `depth` along the plane's normal. plane 'XZ' (normal Y) or 'YZ' (normal X)."""
        def P(u, v, d):
            return (u, offset + d, v) if plane == "XZ" else (offset + d, u, v)
        h = depth / 2
        front = [P(u, v, -h) for u, v in pts2d]
        back = [P(u, v, h) for u, v in reversed(pts2d)]
        if plane == "YZ":
            front, back = [P(u, v, h) for u, v in pts2d], [P(u, v, -h) for u, v in reversed(pts2d)]
        self.face(front, col)
        self.face(back, col)
        n = len(pts2d)
        for i in range(n):
            u0, v0 = pts2d[i]
            u1, v1 = pts2d[(i + 1) % n]
            q = [P(u0, v0, -h), P(u0, v0, h), P(u1, v1, h), P(u1, v1, -h)] if plane == "XZ" else [P(u0, v0, h), P(u0, v0, -h), P(u1, v1, -h), P(u1, v1, h)]
            self.face(q, side_col or col)

    def gable_roof(self, x0, x1, y0, y1, ze, zr, col, axis="X", thick=0.05):
        """Thatched pitched roof. axis X: ridge runs along X between x0..x1 over y0..y1."""
        if axis == "X":
            ym = (y0 + y1) / 2
            self.face([(x0, y0, ze), (x1, y0, ze), (x1, ym, zr), (x0, ym, zr)], col)
            self.face([(x1, y1, ze), (x0, y1, ze), (x0, ym, zr), (x1, ym, zr)], col)
            dark = tuple(x * 0.7 for x in col)
            self.face([(x0, y0, ze - thick), (x1, y0, ze - thick), (x1, y0, ze), (x0, y0, ze)], dark)
            self.face([(x1, y1, ze - thick), (x0, y1, ze - thick), (x0, y1, ze), (x1, y1, ze)], dark)
        else:
            xm = (x0 + x1) / 2
            self.face([(x1, y0, ze), (x1, y1, ze), (xm, y1, zr), (xm, y0, zr)], col)
            self.face([(x0, y1, ze), (x0, y0, ze), (xm, y0, zr), (xm, y1, zr)], col)
            dark = tuple(x * 0.7 for x in col)
            self.face([(x1, y1, ze - thick), (x1, y0, ze - thick), (x1, y0, ze), (x1, y1, ze)], dark)
            self.face([(x0, y0, ze - thick), (x0, y1, ze - thick), (x0, y1, ze), (x0, y0, ze)], dark)

    def make(self, name, coll, rough=0.85, smooth=False, mat_name=None, split=0.0):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        keys = list(dict.fromkeys(self.m))
        me.polygons.foreach_set("material_index", [keys.index(k) for k in self.m])
        attr = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
        flat = []
        for c in self.c:
            flat.extend((c[0], c[1], c[2], 1.0))
        attr.data.foreach_set("color", flat)
        # Consistent outward normals (colours ride along with the loops).
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        # Split long edges so baked shading (ambient occlusion) has vertices to land on.
        for _ in range(4 if split else 0):
            long = [e for e in bm.edges if e.calc_length() > split]
            if not long:
                break
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bm.to_mesh(me)
        bm.free()
        attr = me.color_attributes.get("Col")
        try:
            me.color_attributes.active_color = attr
            me.color_attributes.render_color_index = me.color_attributes.find("Col")
        except Exception:
            pass
        if smooth:
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        ob = bpy.data.objects.new(name, me)
        ob[TAG] = 1
        coll.objects.link(ob)
        for k in keys:
            ob.data.materials.append(painted(mat_name or f"FH {name}", rough) if k == "paint" else leafcard_material() if k == "leafcard" else material(k))
        return ob


def painted(name, rough=0.85, disp=0.0):
    """Base colour from the painted colour attribute (exports to the app); bump and displacement only show in renders."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None) or nodes.new("ShaderNodeBsdfPrincipled")
    out = next((n for n in nodes if n.type == "OUTPUT_MATERIAL"), None) or nodes.new("ShaderNodeOutputMaterial")
    if not bsdf.outputs[0].links:
        links.new(bsdf.outputs[0], out.inputs[0])
    vc = nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    links.new(vc.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough
    # Render-only surface detail: a fine noise bump (the glTF exporter leaves it out).
    tex = nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 60.0
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    links.new(tex.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


# Material names the app reads (assets/js/models.js): plaster, thatch, timber, bark, stone, paving, leaves, meadow,
# water get the app's matching surface shading; glass is glossy, metal metallic, lamp glows warm after dusk.
MATERIALS = {
    "plaster": (0.92, 0.0), "thatch": (0.95, 0.0), "timber": (0.6, 0.0), "bark": (0.9, 0.0), "stone": (0.85, 0.0),
    "paving": (0.9, 0.0), "leaves": (0.85, 0.0), "meadow": (1.0, 0.0), "water": (0.05, 0.0), "glass": (0.08, 0.0),
    "metal": (0.35, 1.0), "lamp": (0.5, 0.0),
}


def material(key):
    name = f"DC {key}"
    m = bpy.data.materials.get(name)
    if m:
        return m
    rough, metal = MATERIALS.get(key, (0.85, 0.0))
    m = painted(name, rough)
    try:
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Metallic"].default_value = metal
        if key == "lamp":
            b.inputs["Emission Color"].default_value = (1.0, 0.62, 0.3, 1)
            b.inputs["Emission Strength"].default_value = 1.2
    except Exception:
        pass
    return m


def bake_ao(objs, report=print, distance=0.45, samples=24):
    """Bake ambient occlusion into each model's painted colours: soft contact shadows under eaves, trees and in corners,
    which the app then shows without any extra cost."""
    sc = bpy.context.scene
    prev = sc.render.engine
    sc.render.engine = "CYCLES"
    try:
        sc.cycles.samples = samples
        sc.render.bake.target = "VERTEX_COLORS"
        if sc.world:
            sc.world.light_settings.distance = distance
    except Exception as e:
        report(f"AO bake unavailable: {e}")
        sc.render.engine = prev
        return
    done = 0
    for ob in objs:
        if ob is None or ob.type != "MESH" or ob.get("dcos_ao"):
            continue
        me = ob.data
        col = me.color_attributes.get("Col")
        if not col:
            continue
        ao = me.color_attributes.get("AO") or me.color_attributes.new(name="AO", type="FLOAT_COLOR", domain="CORNER")
        try:
            me.color_attributes.active_color = ao
            bpy.ops.object.select_all(action="DESELECT")
            ob.hide_set(False)
            ob.select_set(True)
            bpy.context.view_layer.objects.active = ob
            bpy.ops.object.bake(type="AO")
            n = len(me.loops)
            c, a = [0.0] * (4 * n), [0.0] * (4 * n)
            col.data.foreach_get("color", c)
            ao.data.foreach_get("color", a)
            for i in range(n):
                k = 0.38 + 0.62 * a[i * 4]
                c[i * 4] *= k
                c[i * 4 + 1] *= k
                c[i * 4 + 2] *= k
            col.data.foreach_set("color", c)
            ob["dcos_ao"] = 1
            done += 1
        except Exception as e:
            report(f"AO bake skipped {ob.name}: {e}")
        finally:
            if me.color_attributes.get("AO"):
                me.color_attributes.remove(me.color_attributes["AO"])
            try:
                me.color_attributes.active_color = me.color_attributes["Col"]
                me.color_attributes.render_color_index = me.color_attributes.find("Col")
            except Exception:
                pass
    sc.render.engine = prev
    report(f"Baked shading into {done} models")


def tag_model(ob, hides=None, replaces=None, rot=0.0, loc=(0, 0, 0)):
    ob.location = loc
    ob.rotation_euler = (0, 0, rot)
    if hides:
        ob["dcos_hides"] = ",".join(hides)
    if replaces:
        ob["dcos_replaces"] = replaces
    return ob


def render_only(ob, subdiv=0, displace=0.0, size=0.6):
    """Modifiers that show in renders but not in the viewport, so the exported game mesh stays light."""
    if subdiv:
        m = ob.modifiers.new("FH Subdiv", "SUBSURF")
        m.levels = 0
        m.render_levels = subdiv
    if displace:
        tex = bpy.data.textures.get(f"FH clouds {size}") or bpy.data.textures.new(f"FH clouds {size}", "CLOUDS")
        tex.noise_scale = size
        m = ob.modifiers.new("FH Displace", "DISPLACE")
        m.texture = tex
        m.strength = displace
        m.show_viewport = False


# ------------------------------------------------------------------ the land
def app_to_bl(p):
    return Vector((p[0], -p[2], p[1]))


def ang_diff(a, b):
    return (a - b + 180) % 360 - 180


def height(x, y):
    """Terrain height (Blender units) at Blender x, y. Flat valley floor, vineyard foothills, then the mountain wall."""
    r = math.hypot(x, y)
    if r < CORE:
        return -0.02
    th = math.degrees(math.atan2(y, x))  # Blender angle, +Y north
    # Highest to the south-east (the Franschhoek pass side), open to the north-west towards Paarl.
    wall = 30 + 26 * (0.5 + 0.5 * math.cos(math.radians(th + 45)))
    wall *= 1 - 0.62 * math.exp(-((ang_diff(th, 135) / 30) ** 2))
    p = Vector((x * 0.018, y * 0.018, 0.0))
    crag = noise.ridged_multi_fractal(p, 1.0, 2.1, 5, 1.0, 2.0)
    roll = noise.fractal(Vector((x * 0.05, y * 0.05, 3.0)), 0.8, 2.0, 4)
    foot = 2.4 * smooth(CORE, 58, r) + 0.9 * roll * smooth(CORE, 40, r)
    mount = wall * smooth(52, 125, r) ** 1.35 * (0.62 + 0.38 * min(1.6, crag))
    return foot + mount - 0.02


def terrain_colour(x, y, z, slope, rnd):
    r = math.hypot(x, y)
    floor = mix(lin("#5f7034"), lin("#7f7d45"), 0.35 + 0.35 * noise.noise(Vector((x * 0.08, y * 0.08, 1.0))))
    vine_soil = lin("#7b664a")
    fynbos = mix(lin("#66704f"), lin("#8a8768"), 0.5 + 0.5 * noise.noise(Vector((x * 0.04, y * 0.04, 7.0))))
    rock = mix(lin("#8c8476"), lin("#a28f7c"), 0.5 + 0.5 * noise.noise(Vector((x * 0.03, y * 0.03, 11.0))))
    if r < CORE:
        c = floor
    else:
        c = mix(floor, fynbos, smooth(CORE, 50, r))
        if in_vineyard_zone(x, y):
            c = mix(c, vine_soil, 0.55)
        c = mix(c, rock, smooth(0.55, 0.95, slope) * smooth(45, 70, r) + smooth(28, 50, z) * 0.5)
    return jitter(c, rnd, 0.05)


def in_vineyard_zone(x, y):
    """Vineyards in app sector -50°..80° (clear of the venture islands, bridges and the oak avenue) from r 10, and all round beyond the islands."""
    r = math.hypot(x, y)
    app_deg = -math.degrees(math.atan2(y, x))
    if 10 <= r <= 44 and -50 <= app_deg <= 80:
        return True
    return 30 <= r <= 42


def terrain_data(rnd):
    """Vertices, faces, per-vertex colours and fynbos weights of the valley (pure Python, no Blender data)."""
    radii = [0, 3, 6, 10, 14, 18, 22, 25, CORE]
    r = CORE
    while r < 45:
        r += 1.5
        radii.append(r)
    while r < 100:
        r += 3
        radii.append(r)
    while r < 176:
        r += 6
        radii.append(r)
    seg = 144
    verts, faces, cols, fyn = [], [], [], []
    for ri in radii:
        for k in range(seg if ri > 0 else 1):
            a = 2 * math.pi * k / seg
            x, y = ri * math.cos(a), ri * math.sin(a)
            z = height(x, y)
            e = 0.6
            gx = (height(x + e, y) - height(x - e, y)) / (2 * e)
            gy = (height(x, y + e) - height(x, y - e)) / (2 * e)
            slope = min(1.0, math.hypot(gx, gy))
            verts.append((x, y, z))
            cols.append(terrain_colour(x, y, z, slope, rnd))
            w = 0.0
            if 30 <= ri <= 130 and not (ri <= 44 and in_vineyard_zone(x, y)):
                w = (1 - slope * 0.7) * (1 - smooth(90, 130, ri) * 0.6)
            fyn.append(w)
    for k in range(seg):  # centre fan
        faces.append((0, 1 + k, 1 + (k + 1) % seg))
    for i in range(1, len(radii) - 1):
        b0, b1 = 1 + (i - 1) * seg, 1 + i * seg
        for k in range(seg):
            k1 = (k + 1) % seg
            faces.append((b0 + k, b1 + k, b1 + k1, b0 + k1))
    return verts, faces, cols, fyn


def build_terrain(col, scatter_col, rnd):
    verts, faces, cols, fyn = terrain_data(rnd)
    me = bpy.data.meshes.new("valley-terrain")
    me.from_pydata(verts, [], faces)
    me.update()
    attr = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    flat = []
    for loop in me.loops:
        c = cols[loop.vertex_index]
        flat.extend((c[0], c[1], c[2], 1.0))
    attr.data.foreach_set("color", flat)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new("valley-terrain", me)
    ob[TAG] = 1
    col.objects.link(ob)
    me.materials.append(material("meadow"))
    vg = ob.vertex_groups.new(name="fynbos")
    for i, w in enumerate(fyn):
        if w > 0.02:
            vg.add([i], w, "REPLACE")
    render_only(ob, subdiv=2, displace=0.35, size=0.9)
    # Fynbos and protea bushes scattered on the slopes in renders.
    bush = make_bush(scatter_col)
    try:
        mod = ob.modifiers.new("FH Fynbos", "PARTICLE_SYSTEM")
        ps = ob.particle_systems[-1]
        st = ps.settings
        st.name = "FH Fynbos"
        st.type = "HAIR"
        st.count = 40000
        st.hair_length = 1.0
        st.render_type = "OBJECT"
        st.instance_object = bush
        st.particle_size = 0.12
        st.size_random = 0.7
        st.use_advanced_hair = True
        st.use_rotations = True
        st.rotation_mode = "NOR"
        st.phase_factor_random = 2.0
        st.display_percentage = 5
        ps.vertex_group_density = "fynbos"
        ps.seed = SEED
    except Exception as e:  # scatter is a nicety; never block the build
        print("Fynbos scatter skipped:", e)
    ob["dcos_shadow"] = 0
    return tag_model(ob, hides=["terrain", "hills"])


def make_bush(scatter_col):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in bm.verts:
        v.co.z = max(0.0, v.co.z) * 0.8
        v.co *= 1 + (noise.noise(v.co * 3) * 0.25)
    me = bpy.data.meshes.new("FH bush")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("FH bush", me)
    ob[TAG] = 1
    scatter_col.objects.link(ob)
    m = bpy.data.materials.get("FH Fynbos") or bpy.data.materials.new("FH Fynbos")
    try:
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (*lin("#5d6a45"), 1)
        b.inputs["Roughness"].default_value = 0.9
    except Exception:
        pass
    me.materials.append(m)
    return ob


# ------------------------------------------------------------------ vineyards and trees
def build_vineyards(col, rnd):
    mb = MB()
    cell, spacing = 6.0, 0.36
    rows = 0
    for gx in range(-8, 8):
        for gy in range(-8, 8):
            x0, y0 = gx * cell, gy * cell
            corners = [(x0 + 0.4, y0 + 0.4), (x0 + cell - 0.4, y0 + 0.4), (x0 + 0.4, y0 + cell - 0.4), (x0 + cell - 0.4, y0 + cell - 0.4)]
            if not all(in_vineyard_zone(x, y) for x, y in corners):
                continue
            along_x = (gx + gy) % 2 == 0
            n = int((cell - 0.8) / spacing)
            green = jitter(lin("#5e7a37"), rnd, 0.12)
            dark = tuple(c * 0.55 for c in green)
            for i in range(n):
                o = 0.4 + spacing * (i + 0.5)
                a = (x0 + 0.4, y0 + o) if along_x else (x0 + o, y0 + 0.4)
                b = (x0 + cell - 0.4, y0 + o) if along_x else (x0 + o, y0 + cell - 0.4)
                vine_row(mb, a, b, green, dark, rnd)
                rows += 1
    ob = mb.make("vineyards", col, rough=0.9)
    render_only(ob, subdiv=1, displace=0.05, size=0.08)
    print(f"Vineyards: {rows} rows")
    ob["dcos_shadow"] = 0
    return tag_model(ob, hides=["planting"])


def vine_row(mb, a, b, green, dark, rnd, segs=3, half=0.065, low=0.05, high=0.19):
    ax, ay = a
    bx, by = b
    L = math.hypot(bx - ax, by - ay)
    nx, ny = -(by - ay) / L * half, (bx - ax) / L * half
    pts = []
    for s in range(segs + 1):
        t = s / segs
        x, y = ax + (bx - ax) * t, ay + (by - ay) * t
        z = height(x, y)
        pts.append((x, y, z))
    top = jitter(green, rnd, 0.08)
    for s in range(segs):
        (x0, y0, z0), (x1, y1, z1) = pts[s], pts[s + 1]
        for side in (1, -1):
            q = [(x0 + nx * side, y0 + ny * side, z0 + low), (x1 + nx * side, y1 + ny * side, z1 + low), (x1, y1, z1 + high), (x0, y0, z0 + high)]
            if side == -1:
                q = [q[1], q[0], q[3], q[2]]
            mb.mat = "leaves"
            mb.face(q, [dark, dark, top, top])


def leaf_texture(name="DC leafcard texture", size=512, seed=7):
    """A cluster of small leaves with a transparent background, drawn in Python (no downloads needed)."""
    import numpy as np
    img = bpy.data.images.get(name)
    if img:
        return img
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    rgba = np.zeros((size, size, 4), np.float32)
    for _ in range(95):
        r = 0.46 * np.sqrt(rng.random())
        a = rng.random() * 2 * np.pi
        cx, cy = 0.5 + r * np.cos(a), 0.5 + r * np.sin(a)
        ang = rng.random() * np.pi
        L, W = 0.07 + rng.random() * 0.05, 0.03 + rng.random() * 0.015
        dx, dy = xx - cx, yy - cy
        u = (dx * np.cos(ang) + dy * np.sin(ang)) / L
        v = (-dx * np.sin(ang) + dy * np.cos(ang)) / W
        wob = 1.0 + 0.12 * np.sin(u * 9.0)  # lobed edge, like an oak leaf
        inside = (u * u + (v * wob) ** 2) < 1.0
        shade = 0.62 + 0.38 * rng.random()
        tone = np.array([0.36, 0.5, 0.2]) * shade + rng.normal(0, 0.03, 3)
        g = (0.82 + 0.18 * (1 - np.abs(v))) [..., None] * tone  # lighter along the midrib
        rgba[inside, :3] = g[inside]
        rgba[inside, 3] = 1.0
    img = bpy.data.images.new(name, size, size, alpha=True)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.pack()
    return img


def leafcard_material():
    """Leaf cards: the leaf texture as base colour (tinted per tree by the painted colours) with an alpha cut-out."""
    m = bpy.data.materials.get("DC leafcard")
    if m:
        return m
    m = bpy.data.materials.new("DC leafcard")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = leaf_texture()
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    cut = nt.nodes.new("ShaderNodeMath")
    cut.operation = "GREATER_THAN"
    cut.inputs[1].default_value = 0.5
    nt.links.new(tex.outputs["Alpha"], cut.inputs[0])
    nt.links.new(cut.outputs[0], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.8
    try:
        m.surface_render_method = "DITHERED"
    except Exception:
        pass
    return m


def oak(mb, x, y, s, rnd, pine=False, cards=None):
    """A tree: tapered trunk, a few limbs, a dark inner crown and leaf cards over it (cards gets (crown centre, face) pairs)."""
    z = height(x, y)
    bark = lin("#4b3c2e")
    th, tr = (0.95 if pine else 0.45) * s, 0.06 * s
    mb.mat = "bark"
    for k in range(6):
        a0, a1 = k * math.pi / 3, (k + 1) * math.pi / 3
        p = lambda a, zz, rr: (x + math.cos(a) * rr, y + math.sin(a) * rr, zz)
        mb.face([p(a0, z, tr * 1.25), p(a1, z, tr * 1.25), p(a1, z + th, tr * 0.7), p(a0, z + th, tr * 0.7)], bark)
    blobs = [(0, 0, th + 0.25 * s, 0.75 * s, 0.75 * s, 0.22 * s)] if pine else [
        (0, 0, th + 0.35 * s, 0.55 * s, 0.55 * s, 0.42 * s),
        (0.3 * s, 0.1 * s, th + 0.2 * s, 0.4 * s, 0.4 * s, 0.32 * s),
        (-0.25 * s, -0.2 * s, th + 0.25 * s, 0.42 * s, 0.4 * s, 0.34 * s),
        (0.05 * s, 0.32 * s, th + 0.3 * s, 0.36 * s, 0.34 * s, 0.3 * s),
        (-0.1 * s, -0.05 * s, th + 0.62 * s, 0.36 * s, 0.36 * s, 0.26 * s)]
    # limbs from the trunk top towards each crown mass
    for bx, by, bz, rx, ry, rz in blobs[1:]:
        a = (x, y, z + th * 0.85)
        b2 = (x + bx * 0.8, y + by * 0.8, z + bz - rz * 0.4)
        d = Vector(b2) - Vector(a)
        side = d.cross(Vector((0, 0, 1))).normalized() * 0.025 * s if d.length > 1e-6 else Vector((0.02, 0, 0))
        mb.face([tuple(Vector(a) - side), tuple(Vector(a) + side), tuple(Vector(b2) + side * 0.5), tuple(Vector(b2) - side * 0.5)], darker(bark, 0.9))
    mb.mat = "leaves"
    hi, lo = (lin("#5c6f3c"), lin("#2f3f25")) if not pine else (lin("#4f6438"), lin("#2b3a22"))
    for bx, by, bz, rx, ry, rz in blobs:
        c = Vector((x + bx, y + by, z + bz))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        bm.faces.ensure_lookup_table()
        hi_j, lo_j = jitter(hi, rnd, 0.1), jitter(lo, rnd, 0.1)
        for f in bm.faces:  # inner crown, a little smaller and darker: it fills the gaps between cards
            pts, cs = [], []
            for v in f.verts:
                w = v.co * 0.86 * (1 + noise.noise(v.co * 2.3 + Vector((x, y, 0))) * 0.18)
                pts.append((c.x + w.x * rx, c.y + w.y * ry, c.z + w.z * rz))
                cs.append(darker(mix(lo_j, hi_j, 0.5 + 0.5 * v.co.z), 0.75))
            mb.face(pts, cs)
        bm.free()
        if cards is None:
            continue
        # leaf cards scattered over the crown surface, facing roughly outwards, tinted darker underneath
        n = int((70 if not pine else 55) * (rx * ry + ry * rz + rx * rz) / (0.55 * 0.55 * 3 * s * s) * s)
        for _ in range(max(18, n)):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
            p = Vector((c.x + d.x * rx * rnd.uniform(0.85, 1.08), c.y + d.y * ry * rnd.uniform(0.85, 1.08), c.z + d.z * rz * rnd.uniform(0.85, 1.08)))
            t1 = d.cross(Vector((0, 0, 1)))
            t1 = t1.normalized() if t1.length > 1e-3 else Vector((1, 0, 0))
            t1.rotate(Quaternion(d, rnd.uniform(0, math.pi)))
            t2 = d.cross(t1).normalized()
            t1, t2 = t1 * 0.2 * s, t2 * 0.2 * s
            tint = mix(lo_j, hi_j, 0.35 + 0.65 * (0.5 + 0.5 * d.z))
            mb.mat = "leafcard"
            mb.face([tuple(p - t1 - t2), tuple(p + t1 - t2), tuple(p + t1 + t2), tuple(p - t1 + t2)], tint)
            cards.append((len(mb.f) - 1, tuple(c)))
            mb.mat = "leaves"


def card_uvs_and_normals(ob, cards):
    """Leaf cards get the whole leaf texture (uv 0–1) and normals pointing away from their crown centre, so light
    wraps around the canopy like a real tree instead of showing every flat card."""
    me = ob.data
    uv = me.uv_layers.new(name="UVMap")
    card_set = {fi: c for fi, c in cards}
    normals = []
    corner = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for poly in me.polygons:
        c = card_set.get(poly.index)
        for j, li in enumerate(poly.loop_indices):
            if c is not None:
                uv.data[li].uv = corner[j % 4]
                v = me.vertices[me.loops[li].vertex_index].co
                normals.append(tuple((Vector(v) - Vector(c)).normalized()))
            else:
                uv.data[li].uv = (0.0, 0.0)
                normals.append(tuple(poly.normal))
    try:
        me.normals_split_custom_set(normals)
    except Exception as e:
        print(f"Crown normals skipped: {e}")


def build_trees(col, layout, rnd):
    mb = MB()
    cards = []
    n = 0
    # No avenue on the entrance drive: the walking camera looks along it at the start point, so trees there
    # would stand between the camera and the characters.
    # Oaks around the werf and stone pines between the venture islands.
    tries = 0
    while n < 46 and tries < 2000:
        tries += 1
        deg = rnd.uniform(-180, 180)
        pine = rnd.random() < 0.3
        r = rnd.uniform(14.5, 17.5) if pine else rnd.uniform(9.6, 13.5)
        if -52 <= deg <= 82:  # vineyard side
            continue
        if any(abs(ang_diff(deg, s)) < (8 if r < 14 else 11) for s in SLOT_DEG):  # bridges and islands
            continue
        ax, az = math.cos(math.radians(deg)) * r, math.sin(math.radians(deg)) * r
        if math.hypot(ax + 10, az - 3.5) < 3.6:  # the dam
            continue
        p = app_to_bl([ax, 0, az])
        oak(mb, p.x, p.y, rnd.uniform(0.8, 1.15), rnd, pine, cards)
        n += 1
    ob = mb.make("oak-trees", col, rough=0.95)
    card_uvs_and_normals(ob, cards)
    # (no render-time subdivision: the leaf cards must stay flat quads)
    print(f"Trees: {n}")
    return tag_model(ob, hides=["planting"])


# ------------------------------------------------------------------ Cape Dutch buildings
WHITE, PLINTH, GREEN, GLASS, STOEP, DOOR = (lin(h) for h in ("#f1eee6", "#a59d90", "#3d5a3c", "#1f2a2c", "#c8b9a2", "#5a4330"))
SILL, BRASS, IRON, LAMP, FRAME = (lin(h) for h in ("#e4ded2", "#b08a4a", "#24262a", "#ffd9a0", "#fbf9f4"))
darker = lambda c, k=0.8: tuple(x * k for x in c)


def thatch(rnd):
    return jitter(lin("#7a6a4c"), rnd, 0.08)


def holbol(w, ze, zr, extra=0.18):
    """A Cape Dutch holbol (convex-concave) gable outline, base width w, from eave ze rising above ridge zr."""
    hw, hr = w / 2, zr - ze
    half = [(-hw, ze), (-hw, ze + 0.07), (-hw * 0.72, ze + 0.07 + hr * 0.18), (-hw * 0.62, ze + hr * 0.42), (-hw * 0.74, ze + hr * 0.55),
            (-hw * 0.5, ze + hr * 0.7), (-hw * 0.32, ze + hr * 0.86), (-hw * 0.36, zr + extra * 0.25), (-hw * 0.18, zr + extra * 0.55), (-0.04, zr + extra)]
    return half + [(-u, v) for u, v in reversed(half)]


def gable(mb, w, ze, zr, extra, plane, offset, facing, depth=0.06):
    """A whitewashed holbol gable with a moulded rim standing proud of the wall."""
    mb.mat = "plaster"
    pts = holbol(w, ze, zr, extra)
    mb.extrude(pts, plane, offset, depth, WHITE)
    cx = 0.0
    rim = [(cx + (u - cx) * 1.045, ze + (v - ze) * 1.03) for u, v in pts]
    mb.extrude(rim, plane, offset - facing * (depth / 2 + 0.008), 0.016, darker(WHITE, 0.93))


def shutter(mb, x, y, z, w, h, facing):
    mb.mat = "timber"
    mb.box((x, y + 0.016 * facing, z), (w, 0.012, h), GREEN)
    for k in range(6):  # louvres
        mb.box((x, y + 0.026 * facing, z - h / 2 + (k + 0.5) * h / 6), (w * 0.84, 0.007, h / 6 * 0.42), darker(GREEN, 0.8))


def window(mb, x, y, z, facing=-1, w=0.16, h=0.24, shutters=True):
    """Sash window set into the wall: glazing, frame, glazing bars, a sill and louvred shutters."""
    t = 0.018
    mb.mat = "glass"
    mb.box((x, y + 0.006 * facing, z), (w, 0.01, h), GLASS)
    mb.mat = "timber"
    for sx in (-1, 1):
        mb.box((x + sx * (w / 2 + t / 2), y + 0.014 * facing, z), (t, 0.026, h + 2 * t), FRAME)
    for sz in (-1, 1):
        mb.box((x, y + 0.014 * facing, z + sz * (h / 2 + t / 2)), (w + 2 * t, 0.026, t), FRAME)
    mb.box((x, y + 0.013 * facing, z), (0.008, 0.012, h), FRAME)
    for f in (-1 / 6, 1 / 6):
        mb.box((x, y + 0.013 * facing, z + f * h), (w, 0.012, 0.008), FRAME)
    mb.mat = "plaster"
    mb.box((x, y + 0.026 * facing, z - h / 2 - t - 0.01), (w + 0.07, 0.05, 0.022), SILL)
    if shutters:
        for sd in (-1, 1):
            shutter(mb, x + sd * (w / 2 + t + 0.042), y, z, 0.075, h + 0.02, facing)


def door(mb, x, y, z0, facing=-1, w=0.18, h=0.28, lanterns=True):
    """Stable door with raised panels, frame, fanlight, a stone step and wall lanterns either side."""
    mb.mat = "timber"
    for sx in (-1, 1):
        mb.box((x + sx * (w / 2 + 0.012), y + 0.014 * facing, z0 + h / 2 + 0.03), (0.024, 0.03, h + 0.08), FRAME)
    mb.box((x, y + 0.014 * facing, z0 + h + 0.083), (w + 0.05, 0.03, 0.024), FRAME)
    mb.box((x, y + 0.008 * facing, z0 + h / 2), (w, 0.016, h), DOOR)
    for pz in (0.26, 0.74):
        for sx in (-1, 1):
            mb.box((x + sx * w * 0.22, y + 0.017 * facing, z0 + h * pz), (w * 0.34, 0.008, h * 0.34), darker(DOOR, 1.18))
    mb.box((x, y + 0.017 * facing, z0 + h * 0.5), (w, 0.009, 0.01), darker(DOOR, 0.7))
    mb.mat = "metal"
    mb.box((x + w * 0.36, y + 0.022 * facing, z0 + h * 0.48), (0.012, 0.012, 0.03), BRASS)
    mb.mat = "glass"
    mb.box((x, y + 0.008 * facing, z0 + h + 0.035), (w, 0.012, 0.07), GLASS)
    mb.mat = "timber"
    for k in (-1, 0, 1):
        mb.box((x + k * w * 0.25, y + 0.013 * facing, z0 + h + 0.035), (0.008, 0.012, 0.07), FRAME)
    mb.mat = "stone"
    mb.box((x, y + 0.06 * facing, z0 + 0.008), (w + 0.14, 0.12, 0.016), darker(SILL, 0.85))
    if lanterns:
        for sx in (-1, 1):
            lx, lz = x + sx * (w / 2 + 0.1), z0 + h * 0.85
            mb.mat = "metal"
            mb.box((lx, y + 0.02 * facing, lz), (0.012, 0.04, 0.012), IRON)
            mb.box((lx, y + 0.045 * facing, lz + 0.04), (0.05, 0.05, 0.012), IRON)
            mb.box((lx, y + 0.045 * facing, lz - 0.032), (0.04, 0.04, 0.01), IRON)
            mb.mat = "lamp"
            mb.box((lx, y + 0.045 * facing, lz + 0.004), (0.034, 0.034, 0.06), LAMP)


def thatch_roof(mb, L, D, ze, zr, col, over=0.1, thick=0.075, axis="X", cx=0.0, cy=0.0):
    """Thick reed thatch: overhanging eaves, two raised courses on each slope and a rounded ridge cap."""
    mb.mat = "thatch"
    hv = D / 2
    k = (zr - ze) / hv
    ve = hv + over
    zl = ze - k * over  # eave height after the overhang
    u0, u1 = -L / 2 - 0.02, L / 2 + 0.02

    def P(u, v, z):
        return (cx + u, cy + v, z) if axis == "X" else (cx + v, cy + u, z)

    def Q(pts):
        mb.face([P(*p) for p in pts], col)

    under = darker(col, 0.62)
    for sgn in (-1, 1):
        vv = sgn * ve
        top = [(u0, vv, zl + thick), (u1, vv, zl + thick), (u1, 0, zr + thick), (u0, 0, zr + thick)]
        bot = [(u0, vv, zl), (u1, vv, zl), (u1, 0, zr), (u0, 0, zr)]
        Q(top if sgn < 0 else top[::-1])
        mb.face([P(*p) for p in (bot[::-1] if sgn < 0 else bot)], under)
        mb.face([P(u0, vv, zl), P(u1, vv, zl), P(u1, vv, zl + thick), P(u0, vv, zl + thick)], darker(col, 0.72))  # eave edge
        for t in (0.34, 0.66):  # raised courses
            va, vb = vv * (1 - t), vv * (1 - t - 0.07)
            za, zb = zl + (zr - zl) * t + thick, zl + (zr - zl) * (t + 0.07) + thick
            lift = 0.014
            mb.face([P(u0, va, za + lift), P(u1, va, za + lift), P(u1, vb, zb + lift), P(u0, vb, zb + lift)], darker(col, 1.06))
            mb.face([P(u0, va, za), P(u1, va, za), P(u1, va, za + lift), P(u0, va, za + lift)], darker(col, 0.66))
    for uu in (u0, u1):  # roof ends (mostly behind the gables)
        mb.face([P(uu, -ve, zl), P(uu, -ve, zl + thick), P(uu, 0, zr + thick), P(uu, ve, zl + thick), P(uu, ve, zl), P(uu, 0, zr)], under)
    # rounded ridge cap
    for a0 in range(6):
        a, b2 = math.pi * a0 / 6, math.pi * (a0 + 1) / 6
        r = 0.045
        mb.face([P(u0, -math.cos(a) * r, zr + thick + math.sin(a) * r * 0.8), P(u1, -math.cos(a) * r, zr + thick + math.sin(a) * r * 0.8),
                 P(u1, -math.cos(b2) * r, zr + thick + math.sin(b2) * r * 0.8), P(u0, -math.cos(b2) * r, zr + thick + math.sin(b2) * r * 0.8)], darker(col, 0.78))


def walls(mb, L, D, H, base, cx=0.0, cy=0.0, col=WHITE):
    mb.mat = "stone"
    mb.box((cx, cy, base / 2), (L + 0.06, D + 0.06, base), PLINTH)
    mb.mat = "plaster"
    mb.box((cx, cy, base + H / 2), (L, D, H), col)
    mb.box((cx, cy, base + H - 0.012), (L + 0.025, D + 0.025, 0.026), darker(col, 0.97))  # eave moulding


def chimney(mb, x, y, z, h=0.3):
    mb.mat = "plaster"
    mb.box((x, y, z + h / 2), (0.14, 0.14, h), WHITE)
    mb.box((x, y, z + h + 0.015), (0.18, 0.18, 0.03), darker(WHITE, 0.92))
    mb.mat = "stone"
    mb.box((x, y, z + h + 0.045), (0.07, 0.07, 0.03), IRON)


def stoep(mb, cx, fy, width, depth=0.4, height=0.06, facing=-1):
    mb.mat = "paving"
    yc = fy + facing * depth / 2
    mb.box((cx, yc, height / 2), (width, depth, height), STOEP)
    mb.box((cx, fy + facing * (depth + 0.06), height / 4), (0.5, 0.12, height / 2), darker(STOEP, 0.92))  # step
    mb.mat = "plaster"
    for sx in (-1, 1):
        mb.box((cx + sx * (width / 2 - 0.03), yc, height + 0.05), (0.06, depth, 0.1), WHITE)  # low stoep walls / benches
    mb.mat = "leaves"
    for sx in (-1, 1):  # potted plants at the step
        px = cx + sx * 0.32
        mb.mat = "stone"
        mb.box((px, fy + facing * (depth - 0.05), height + 0.04), (0.07, 0.07, 0.08), lin("#9a6b4f"))
        mb.mat = "leaves"
        mb.box((px, fy + facing * (depth - 0.05), height + 0.12), (0.09, 0.09, 0.08), lin("#4d6b3a"))


def manor(col, rnd):
    mb = MB()
    L, D, H, base = 2.7, 0.95, 0.42, 0.06
    ze, zr = base + H, base + H + 0.55
    th = thatch(rnd)
    walls(mb, L, D, H, base)
    thatch_roof(mb, L, D, ze, zr, th, over=0.1)
    for sx in (-1, 1):  # end gables and chimneys
        gable(mb, D + 0.04, ze - 0.02, zr, 0.1, "YZ", sx * (L / 2 + 0.02), sx)
        chimney(mb, sx * 1.05, 0, zr - 0.05, 0.34)
    fy = -D / 2
    gable(mb, 0.95, ze - 0.05, zr + 0.12, 0.22, "XZ", fy - 0.04, -1, 0.08)  # central front gable over the door
    door(mb, 0, fy, base, -1, 0.22, 0.32)
    window(mb, 0, fy - 0.08, ze + 0.22, -1, 0.12, 0.14, shutters=False)  # gable loft window
    for x in (-1.05, -0.55, 0.55, 1.05):
        window(mb, x, fy, base + 0.22, -1)
    # rear wing (T-plan) towards the beds
    RW, RL = 0.9, 1.0
    y0, y1 = D / 2, D / 2 + RL
    walls(mb, RW, RL, H, base, 0, (y0 + y1) / 2)
    thatch_roof(mb, RL, RW, ze, zr - 0.05, th, over=0.09, axis="Y", cy=(y0 + y1) / 2)
    gable(mb, RW + 0.04, ze - 0.02, zr - 0.05, 0.1, "XZ", y1 + 0.02, 1)
    for y in (y0 + 0.3, y0 + 0.7):
        for sx in (-1, 1):
            mb.mat = "glass"
            mb.box((sx * (RW / 2 + 0.006), y, base + 0.22), (0.012, 0.16, 0.24), GLASS)
    for x in (-0.9, 0.9):
        window(mb, x, D / 2, base + 0.22, 1)
    stoep(mb, 0, fy, 1.9, 0.45)
    ob = mb.make("manor", col, rough=0.8, split=0.22)
    return tag_model(ob, replaces="vault", loc=app_to_bl([0, 0, 2.55]))


def cottage(name, col, rnd, big=False):
    mb = MB()
    L, D, H, base = (2.0, 1.0, 0.5, 0.06) if big else (1.4, 0.75, 0.36, 0.05)
    ze, zr = base + H, base + H + (0.5 if big else 0.42)
    wc = WHITE if not big else lin("#ece6d8")
    th = thatch(rnd)
    walls(mb, L, D, H, base, col=wc)
    thatch_roof(mb, L, D, ze, zr, th, over=0.09 if big else 0.08, thick=0.08 if big else 0.065)
    for sx in (-1, 1):
        gable(mb, D + 0.03, ze - 0.02, zr, 0.06, "YZ", sx * (L / 2 + 0.015), sx, 0.05)
    chimney(mb, L / 2 - 0.22, 0.1, zr - 0.12, 0.26)
    fy = -D / 2
    gable(mb, 0.8 if big else 0.55, ze - 0.04, zr + 0.1, 0.16, "XZ", fy - 0.035, -1, 0.07)
    if big:  # cellar: wide double doors
        door(mb, -0.11, fy, base, -1, 0.21, 0.42, lanterns=False)
        door(mb, 0.11, fy, base, -1, 0.21, 0.42, lanterns=False)
        for x in (-0.65, 0.65):
            window(mb, x, fy, base + 0.3, -1, 0.14, 0.2)
        for x in (-0.36, 0.36):
            mb.mat = "metal"
            mb.box((x, fy - 0.03, base + 0.42), (0.05, 0.05, 0.012), IRON)
            mb.mat = "lamp"
            mb.box((x, fy - 0.03, base + 0.39), (0.035, 0.035, 0.05), LAMP)
    else:
        door(mb, 0, fy, base, -1, 0.18, 0.28)
        for x in (-0.44, 0.44):
            window(mb, x, fy, base + 0.19, -1, 0.14, 0.2)
        for x in (-0.4, 0.4):  # back windows
            window(mb, x, D / 2, base + 0.19, 1, 0.12, 0.18)
    stoep(mb, 0, fy, 1.0 if not big else 1.3, 0.3 if not big else 0.36, base)
    return mb.make(name, col, rough=0.8, split=0.2)


def build_buildings(col, layout, rnd):
    out = [manor(col, rnd)]
    cellar = cottage("wine-cellar", col, rnd, big=True)
    out.append(tag_model(cellar, replaces="vault", loc=app_to_bl([3.8, 0, 0])))
    for m in layout.get("markers", []):
        if m.get("kind") != "module":
            continue
        ops = m.get("group") == "operations"
        ob = cottage(m["name"], col, rnd, big=ops)
        turn = m.get("turn")
        if turn is None:
            turn = math.atan2(m["pos"][0], m["pos"][2]) + (math.pi if ops else 0)
        out.append(tag_model(ob, replaces=m["name"], rot=turn, loc=app_to_bl([m["pos"][0], 0, m["pos"][2]])))
    return out


def build_dam(col, rnd):
    mb = MB()
    seg, rx, ry = 48, 2.6, 1.7
    water, bank = lin("#3c5c5f"), lin("#857257")
    ring = lambda k, s, z: (math.cos(2 * math.pi * k / seg) * rx * s, math.sin(2 * math.pi * k / seg) * ry * s, z)
    for k in range(seg):
        mb.mat = "water"
        mb.face([(0, 0, 0.004), ring(k, 1, 0.004), ring(k + 1, 1, 0.004)], water)
        mb.mat = "stone"
        mb.face([ring(k, 1, 0.004), ring(k, 1.14, 0.03), ring(k + 1, 1.14, 0.03), ring(k + 1, 1, 0.004)], bank)
    mb.mat = "leaves"
    for k in range(0, seg, 2):  # reed clumps
        x, y, _ = ring(k + rnd.random(), 1.08, 0)
        mb.box((x, y, 0.12), (0.06, 0.06, 0.22 + rnd.random() * 0.12), jitter(lin("#7d7c4c"), rnd, 0.15))
    ob = mb.make("farm-dam", col, rough=0.1)
    return tag_model(ob, hides=["pond"], loc=app_to_bl([-10, 0, 3.5]))


# ------------------------------------------------------------------ render-only extras
def build_roads(col):
    mb = MB()
    gravel = lin("#c2ad86")

    def ribbon(pts, w):
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            L = math.hypot(x1 - x0, y1 - y0) or 1
            nx, ny = -(y1 - y0) / L * w, (x1 - x0) / L * w
            mb.face([(x0 - nx, y0 - ny, 0.012), (x1 - nx, y1 - ny, 0.012), (x1 + nx, y1 + ny, 0.012), (x0 + nx, y0 + ny, 0.012)], gravel)

    ring = [(math.cos(math.radians(d)) * 7.62, -math.sin(math.radians(d)) * 7.62) for d in range(0, 362, 4)]
    ribbon(ring, 0.3)
    ribbon([(0, 8), (0, -14)], 0.26)
    ribbon([(-7, 0), (7, 0)], 0.22)
    ob = mb.make("FH roads", col, rough=0.98)
    return ob


def world_and_render():
    scene = bpy.context.scene
    try:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 160
        scene.cycles.use_denoising = True
    except Exception:
        pass
    sun_el, sun_az = math.radians(16), math.radians(300)  # late afternoon, sun in the north-west (southern hemisphere)
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    try:
        world.use_nodes = True
    except Exception:
        pass
    nt = world.node_tree
    if nt is None:
        raise RuntimeError("the world has no shader nodes; sky not set")
    bg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None) or nt.nodes.new("ShaderNodeBackground")
    out = next((n for n in nt.nodes if n.type == "OUTPUT_WORLD"), None) or nt.nodes.new("ShaderNodeOutputWorld")
    if not bg.outputs[0].links:
        nt.links.new(bg.outputs[0], out.inputs[0])
    sky = next((n for n in nt.nodes if n.type == "TEX_SKY"), None) or nt.nodes.new("ShaderNodeTexSky")
    kinds = [i.identifier for i in sky.bl_rna.properties["sky_type"].enum_items]
    for k in ("MULTIPLE_SCATTERING", "SINGLE_SCATTERING", "NISHITA", "HOSEK_WILKIE"):
        if k in kinds:
            sky.sky_type = k
            break
    for prop, val in (("sun_disc", False), ("sun_elevation", sun_el), ("sun_rotation", sun_az), ("altitude", 300.0), ("air_density", 1.0), ("dust_density", 1.6)):
        try:
            setattr(sky, prop, val)
        except Exception:
            pass
    nt.links.new(sky.outputs[0], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.35
    sun = bpy.data.objects.get("FH Sun")
    if not sun:
        sun = bpy.data.objects.new("FH Sun", bpy.data.lights.new("FH Sun", "SUN"))
        scene.collection.objects.link(sun)
    sun[TAG] = 1
    sun.data.energy = 4.0
    sun.data.color = (1.0, 0.86, 0.68)
    try:
        sun.data.angle = math.radians(0.6)
    except Exception:
        pass
    # Light travels from the sun towards the ground: aim the lamp's -Z along that direction.
    to_sun = Vector((math.cos(sun_el) * math.sin(sun_az), math.cos(sun_el) * math.cos(sun_az), math.sin(sun_el)))
    sun.rotation_euler = (-to_sun).to_track_quat("-Z", "Y").to_euler()
    for o in list(scene.objects):  # the default "Sun" from Set up world layout would double the light
        if o.type == "LIGHT" and o.name == "Sun":
            o.hide_render = True
            o.hide_viewport = True


def camera(name, loc, target, lens=35, art=None):
    cam = bpy.data.objects.get(name)
    if not cam or cam.type != "CAMERA":
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    dest = art or bpy.context.scene.collection
    if cam.name not in dest.objects:
        dest.objects.link(cam)
    cam[TAG] = 1
    cam.data.lens = lens
    cam.data.clip_end = 2000
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return cam


def build_cameras(layout):
    art = collection(ART, "COLOR_03")
    cams = [camera("title.png", (-15.0, -24.0, 4.2), (5.0, 12.0, 5.5), 32, art)]
    m = app_to_bl([0, 0, 2.55])
    cams.append(camera("ws-hq.png", (m.x + 0.3, m.y - 6.2, 0.75), (m.x, m.y, 0.55), 30, art))
    for mk in layout.get("markers", []):
        if mk.get("kind") != "module":
            continue
        k = mk["name"][7:]
        p = app_to_bl(mk["pos"])
        a = mk.get("turn", 0.0)
        front = Vector((math.sin(a), -math.cos(a), 0))  # front faces Blender -y before the turn
        loc = p + front * 3.0 + Vector((0.6, 0, 0.85))
        cams.append(camera(f"ws-{k}.png", tuple(loc), tuple(p + Vector((0, 0, 0.4))), 30, art))
    return cams


# ------------------------------------------------------------------ entry point
def clear_previous():
    for o in list(bpy.data.objects):
        if o.get(TAG):
            bpy.data.objects.remove(o, do_unlink=True)
    cube = bpy.data.objects.get("Cube")
    if cube and cube.type == "MESH" and len(cube.data.vertices) == 8 and cube.location.length < 1e-6:
        bpy.data.objects.remove(cube, do_unlink=True)


def build(report=print):
    layout = read_json("assets/models/world-layout.json")
    if not layout:
        report("Could not read world-layout.json: set the project folder, or allow online access")
        return []
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    clear_previous()
    rnd = random.Random(SEED)
    models = collection(MODELS, "COLOR_05")
    render = collection(RENDER, "COLOR_06")
    scatter = collection(SCATTER, "COLOR_07")
    scatter.hide_render = True
    scatter.hide_viewport = True
    made = [
        build_terrain(models, scatter, rnd),
        build_vineyards(models, rnd),
        build_trees(models, layout, rnd),
        *build_buildings(models, layout, rnd),
        build_dam(models, rnd),
    ]
    try:
        bake_ao([o for o in made if o.name != "vineyards"], report)
    except Exception as e:
        report(f"Skipped the shading bake: {e}")
    cams = build_cameras(layout)
    bpy.context.scene.camera = cams[0]
    for step in (lambda: build_roads(render), world_and_render):
        try:
            step()
        except Exception as e:  # sky, lighting and roads are extras: never lose the models or cameras over them
            report(f"Skipped part of the render setup: {e}")
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in made)
    report(f"Franschhoek estate built: {len(made)} models (~{tris:,} triangles for the app), {len(cams)} art cameras. Look through title.png (Numpad 0), then Render or Export.")
    return made
