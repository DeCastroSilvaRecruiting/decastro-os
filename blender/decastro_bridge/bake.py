"""Texture baking for the De Castro OS world.

Each model's surfaces get procedural detail on top of their painted colours (lime-plaster stains and rising damp,
combed thatch fibres, timber grain, stone joints, leaf mottling). That look is then baked into one texture atlas per
model, because the browser game cannot run Blender's node materials: it shows the baked image instead. The painted
colours already carry baked ambient occlusion, so the atlas includes soft contact shadows too.
"""
import bpy

DETAIL = {  # material key -> how its surface is broken up before baking
    "plaster": "plaster", "thatch": "thatch", "timber": "timber", "bark": "timber", "stone": "stone", "paving": "stone",
    "leaves": "leaves", "meadow": "leaves", "water": None, "glass": None, "metal": None, "lamp": None,
}


def _key(mat):
    n = (mat.name if mat else "").lower()
    for k in DETAIL:
        if k in n:
            return k
    return None


def _detail_value(nt, kind):
    """A float socket around 1.0 that multiplies the painted colour."""
    N, L = nt.nodes, nt.links
    coord = N.new("ShaderNodeTexCoord")

    def noise(scale, stretch=(1.0, 1.0, 1.0), detail=4.0):
        mp = N.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = stretch
        L.new(coord.outputs["Object"], mp.inputs["Vector"])
        tx = N.new("ShaderNodeTexNoise")
        tx.inputs["Scale"].default_value = scale
        tx.inputs["Detail"].default_value = detail
        L.new(mp.outputs["Vector"], tx.inputs["Vector"])
        return tx.outputs["Fac"]

    def remap(sock, a, b, lo, hi):
        mr = N.new("ShaderNodeMapRange")
        mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = a, b
        mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = lo, hi
        L.new(sock, mr.inputs["Value"])
        return mr.outputs["Result"]

    def times(x, y):
        m = N.new("ShaderNodeMath")
        m.operation = "MULTIPLY"
        L.new(x, m.inputs[0])
        L.new(y, m.inputs[1])
        return m.outputs[0]

    if kind == "plaster":
        stains = remap(noise(5.0), 0.3, 0.7, 0.86, 1.05)
        streaks = remap(noise(3.0, (8.0, 8.0, 0.6)), 0.35, 0.65, 0.93, 1.02)
        sep = N.new("ShaderNodeSeparateXYZ")
        L.new(coord.outputs["Object"], sep.inputs[0])
        damp = remap(sep.outputs["Z"], 0.0, 0.2, 0.72, 1.0)  # rising damp at the foot of the walls
        return times(times(stains, streaks), damp)
    if kind == "thatch":
        fibres = remap(noise(1.0, (90.0, 5.0, 90.0), 2.0), 0.35, 0.65, 0.72, 1.12)
        patches = remap(noise(2.5), 0.3, 0.7, 0.82, 1.08)
        return times(fibres, patches)
    if kind == "timber":
        mp = N.new("ShaderNodeMapping")
        L.new(coord.outputs["Object"], mp.inputs["Vector"])
        w = N.new("ShaderNodeTexWave")
        w.inputs["Scale"].default_value = 22.0
        w.inputs["Distortion"].default_value = 6.0
        w.inputs["Detail"].default_value = 3.0
        L.new(mp.outputs["Vector"], w.inputs["Vector"])
        return times(remap(w.outputs["Fac"], 0.0, 1.0, 0.8, 1.06), remap(noise(8.0), 0.3, 0.7, 0.9, 1.05))
    if kind == "stone":
        v = N.new("ShaderNodeTexVoronoi")
        v.feature = "DISTANCE_TO_EDGE"
        v.inputs["Scale"].default_value = 16.0
        L.new(coord.outputs["Object"], v.inputs["Vector"])
        joints = remap(v.outputs["Distance"], 0.0, 0.07, 0.55, 1.0)
        return times(joints, remap(noise(9.0), 0.3, 0.7, 0.86, 1.06))
    if kind == "leaves":
        return remap(noise(18.0), 0.3, 0.7, 0.8, 1.1)
    return None


def detail_material(mat, key):
    """Rebuild a copied material for baking: painted colour × procedural detail → Principled base colour."""
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return
    for link in list(bsdf.inputs["Base Color"].links):
        nt.links.remove(link)
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    val = _detail_value(nt, DETAIL.get(key))
    if val is None:
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        return
    sc = nt.nodes.new("ShaderNodeVectorMath")
    sc.operation = "SCALE"
    nt.links.new(vc.outputs["Color"], sc.inputs[0])
    nt.links.new(val, sc.inputs["Scale"])
    nt.links.new(sc.outputs["Vector"], bsdf.inputs["Base Color"])


def _uv(ob):
    me = ob.data
    for uv in list(me.uv_layers):
        me.uv_layers.remove(uv)
    uv = me.uv_layers.new(name="Bake")
    me.uv_layers.active = uv
    bpy.ops.object.select_all(action="DESELECT")
    ob.hide_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_model(ob, size=1024, report=print):
    """Bake one model's surfaces into a texture atlas and switch its materials to that image."""
    if ob.type != "MESH" or not ob.data.color_attributes.get("Col"):
        return False
    sc = bpy.context.scene
    _uv(ob)
    img = bpy.data.images.get(f"{ob.name} atlas")
    if img:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(f"{ob.name} atlas", size, size, alpha=False)
    # each object gets its own copies of the shared materials, so each can point at its own atlas
    for slot in ob.material_slots:
        if not slot.material:
            continue
        key = _key(slot.material)
        base = slot.material.name.split(" @")[0]
        m = slot.material.copy()
        m.name = f"{base} @{ob.name}"
        slot.material = m
        detail_material(m, key)
        node = m.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        m.node_tree.nodes.active = node
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 1
    sc.render.bake.use_pass_direct = False
    sc.render.bake.use_pass_indirect = False
    sc.render.bake.use_pass_color = True
    sc.render.bake.margin = 6
    sc.render.bake.target = "IMAGE_TEXTURES"
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, margin=6)
    img.pack()
    # the exported material: the baked atlas as base colour (roughness, metal and glow stay)
    for slot in ob.material_slots:
        m = slot.material
        if not m:
            continue
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        for n in list(nt.nodes):
            if n not in (bsdf, out):
                nt.nodes.remove(n)
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "Bake"
        nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    ob["dcos_baked"] = 1
    report(f"Baked {ob.name} at {size}px")
    return True


SIZES = {"manor": 2048, "wine-cellar": 1024, "farm-dam": 512}


def bake_all(names=None, report=print):
    col = bpy.data.collections.get("DCOS Models")
    done = 0
    for ob in list(col.all_objects) if col else []:
        if ob.type != "MESH" or ob.name in ("vineyards", "valley-terrain", "oak-trees") or ob.get("dcos_baked"):
            continue
        if names and ob.name not in names:
            continue
        try:
            done += bool(bake_model(ob, SIZES.get(ob.name, 1024), report))
        except Exception as e:  # keep going: one model failing should not stop the rest
            report(f"Could not bake {ob.name}: {e}")
            if bpy.context.object and bpy.context.object.mode != "OBJECT":
                bpy.ops.object.mode_set(mode="OBJECT")
    report(f"Baked {done} model(s)")
    return done
