"""Realistic people for the estate, built with MPFB 2 (MakeHuman) — Matthew and Lizzie.

Needs the MPFB extension and the CC0 MakeHuman asset packs (system assets, skins 01/02, dress 01) installed in
MPFB's user data folder. Everything here runs in its own "Characters" scene so the estate scene is untouched.

    build_characters()      create both people (skin, eyes, brows, lashes, hair, clothes, game-engine rig)
    build_actions(arm)      key the five clips the app blends: idle, walk, talk, wave, phone
    export_character(name)  write assets/models/char-<name>.glb (skinned, WebP textures, clips as animations)
"""
import math
import os
import re

import bpy
from mathutils import Quaternion, Vector

PEOPLE = {
    "Matthew": {
        "phenotype": {"age": 0.585, "cupsize": 0.5, "firmness": 0.6, "gender": 1.0, "height": 0.6, "muscle": 0.64,
                      "proportions": 0.65, "race": {"african": 0.05, "asian": 0.05, "caucasian": 0.9}, "weight": 0.56},
        "skin_mhmat": "toigo_light_skin_male_bronze/toigo_light_skin_male_bronze.mhmat",
        "eyebrows": "eyebrow001/eyebrow001.mhclo", "eyelashes": "eyelashes01/eyelashes01.mhclo",
        "hair": "short02/short02.mhclo",
        "clothes": ["male_casualsuit01/male_casualsuit01.mhclo", "shoes01/shoes01.mhclo"],
    },
    "Lizzie": {
        "phenotype": {"age": 0.56, "cupsize": 0.55, "firmness": 0.6, "gender": 0.0, "height": 0.45, "muscle": 0.5,
                      "proportions": 0.7, "race": {"african": 0.03, "asian": 0.02, "caucasian": 0.95}, "weight": 0.42},
        "skin_mhmat": "toigo_light_skin_female_bronze/toigo_light_skin_female_bronze.mhmat",
        "eyebrows": "eyebrow010/eyebrow010.mhclo", "eyelashes": "eyelashes02/eyelashes02.mhclo",
        "hair": "long01/long01.mhclo",
        "clothes": ["toigo_halter_dress_knee_length/toigo_halter_dress_knee_length.mhclo", "shoes04/shoes04.mhclo"],
    },
}


def _human_service():
    from bl_ext.blender_org.mpfb.services.humanservice import HumanService
    return HumanService


def build_characters(report=print):
    H = _human_service()
    sc = bpy.data.scenes.get("Characters") or bpy.data.scenes.new("Characters")
    bpy.context.window.scene = sc
    for i, (name, p) in enumerate(PEOPLE.items()):
        old = bpy.data.objects.get(name)
        if old:
            for o in list(old.children):
                bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.objects.remove(old, do_unlink=True)
        info = {"name": name, "skin_material_type": "GAMEENGINE", "eyes": "high-poly/high-poly.mhclo",
                "eyes_material_type": "MAKESKIN", "eyes_material_settings": {}, "teeth": "", "tongue": "",
                "clothes_material_type": "MAKESKIN", "rig": "game_engine", "proxy": "", "targets": [], "expressions": [],
                "makeup": [], "color_adjustments": {}, "skin_material_settings": {}, **p}
        st = H.get_default_deserialization_settings()
        st["subdiv_levels"] = 0
        body = H.deserialize_from_dict(info, st)
        body.parent.location.x = 1.2 * i
        build_actions(body.parent)
        report(f"{name}: built")


def ik(arm, side, elbow_rel, hand_rel):
    """Two-bone arm IK. Targets are offsets from the shoulder in upper-arm lengths (armature space: -Y forward,
    Z up, x mirrored for the right side). Returns the upper and lower arm pose quaternions."""
    B = arm.data.bones
    U, L, Hb = B["upperarm_" + side], B["lowerarm_" + side], B["hand_" + side]
    sx = 1 if side == "l" else -1
    S = U.head_local
    Lu = (L.head_local - S).length
    e = S + Vector((elbow_rel[0] * sx, elbow_rel[1], elbow_rel[2])) * Lu
    d = (Vector((hand_rel[0] * sx, hand_rel[1], hand_rel[2])) * Lu + S - e).normalized()
    Ru, Rl = U.matrix_local.to_3x3(), L.matrix_local.to_3x3()
    Qu = (L.head_local - S).normalized().rotation_difference((e - S).normalized())
    Qx = (Qu @ (Hb.head_local - L.head_local).normalized()).rotation_difference(d)
    qu = (Ru.inverted() @ Qu.to_matrix() @ Ru).to_quaternion()
    ql = (Rl.inverted() @ Qu.to_matrix().inverted() @ Qx.to_matrix() @ Qu.to_matrix() @ Rl).to_quaternion()
    return qu, ql


def build_actions(arm):
    """Key idle, walk, wave, phone and talk. Rotations are written as armature-space axis/angle turns relative to the
    rest pose (X = the character's left, -Y forward, Z up), or as IK results."""
    arm.animation_data_create()
    R = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}

    def q(name, axis, deg):
        Rb = R[name]
        Q = Quaternion(Vector(axis).normalized(), math.radians(deg)).to_matrix()
        return (Rb.inverted() @ Q @ Rb).to_quaternion()

    def combine(name, rots):
        if isinstance(rots, Quaternion):
            return rots
        out = Quaternion()
        for axis, deg in rots:
            out = out @ q(name, axis, deg)
        return out

    S = lambda s: math.sin(s * 2 * math.pi)
    C = lambda s: math.cos(s * 2 * math.pi)

    def relaxed(breath=0, sway=0, la=0, ra=0, le=0, re_=0):
        return {
            "upperarm_l": [((0, 1, 0), 38), ((1, 0, 0), 8 + la)], "upperarm_r": [((0, -1, 0), 38), ((1, 0, 0), 8 + ra)],
            "lowerarm_l": [((1, 0, 0), 46 + le), ((0, 1, 0), -18)], "lowerarm_r": [((1, 0, 0), 46 + re_), ((0, 1, 0), 18)],
            "hand_l": [((0, 0, 1), 6)], "hand_r": [((0, 0, -1), 6)],
            "spine_02": [((1, 0, 0), breath)], "spine_03": [((1, 0, 0), -breath * 0.8)],
            "head": [((0, 0, 1), sway)], "neck_01": [],
        }

    N = 48
    clips = {"idle": [relaxed(breath=0.8 * S(i / (N * 2)), sway=2 * S(i / (N * 4))) for i in range(N * 2 + 1)]}
    walk = []
    for i in range(N + 1):
        s = i / N
        sw = S(s)
        p = relaxed(la=-20 * sw, ra=20 * sw, le=-12 * max(0, sw), re_=-12 * max(0, -sw))
        p["thigh_l"] = [((1, 0, 0), -26 * sw)]
        p["thigh_r"] = [((1, 0, 0), 26 * sw)]
        p["calf_l"] = [((1, 0, 0), 6 + 42 * max(0, C(s + 0.1)))]
        p["calf_r"] = [((1, 0, 0), 6 + 42 * max(0, -C(s + 0.1)))]
        p["foot_l"] = [((1, 0, 0), -12 * sw)]
        p["foot_r"] = [((1, 0, 0), 12 * sw)]
        p["pelvis"] = [((0, 0, 1), 5 * sw)]
        p["spine_03"] = [((0, 0, 1), -7 * sw)]
        walk.append(p)
    clips["walk"] = walk
    wave = []
    for i in range(N + 1):
        s = i / N
        p = relaxed()
        p["upperarm_r"], p["lowerarm_r"] = ik(arm, "r", (0.9, -0.15, -0.25), (1.0 + 0.28 * S(s * 2), -0.3, 0.82))
        p["hand_r"] = [((0, 1, 0), 12 * S(s * 2))]
        p["head"] = [((0, 0, 1), -5)]
        wave.append(p)
    clips["wave"] = wave
    phone = []
    for i in range(N * 2 + 1):
        s = i / (N * 2)
        p = relaxed(breath=0.6 * S(s))
        p["upperarm_r"], p["lowerarm_r"] = ik(arm, "r", (0.2, -0.3, -0.92), (-0.3, -1.1, -0.75 + 0.03 * S(s)))
        p["hand_r"] = [((0, 1, 0), -70), ((1, 0, 0), -15)]
        p["neck_01"] = [((1, 0, 0), 10)]
        p["head"] = [((1, 0, 0), 16 + 2 * S(s)), ((0, 0, 1), -6)]
        phone.append(p)
    clips["phone"] = phone
    talk = []
    for i in range(N * 2 + 1):
        s = i / (N * 2)
        p = relaxed(breath=0.6 * S(s))
        for sd, ph in (("l", 0), ("r", 0.35)):
            p["upperarm_" + sd], p["lowerarm_" + sd] = ik(arm, sd, (0.15, -0.2, -0.98), (0.15 + 0.15 * S(s * 2 + ph), -0.85 - 0.1 * S(s * 3 + ph), -0.95 + 0.12 * S(s * 2 + ph)))
        p["head"] = [((0, 0, 1), 5 * S(s)), ((1, 0, 0), 3 * S(s * 2))]
        talk.append(p)
    clips["talk"] = talk
    for name, frames in clips.items():
        act = bpy.data.actions.get(arm.name + "|" + name)
        if act:
            bpy.data.actions.remove(act)
        act = bpy.data.actions.new(arm.name + "|" + name)
        arm.animation_data.action = act
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        bones = sorted(set().union(*[f.keys() for f in frames]))
        for fi, spec in enumerate(frames):
            for b in bones:
                pb = arm.pose.bones[b]
                pb.rotation_quaternion = combine(b, spec.get(b, []))
                pb.keyframe_insert("rotation_quaternion", frame=fi + 1)
        act.use_fake_user = True
    arm.animation_data.action = bpy.data.actions[arm.name + "|idle"]


SIZES = {"body": 2048, "eyes": 256, "lashes": 256, "brows": 256, "hair": 1024, "shoes": 512, "cloth": 1024}
KIND = {"body": "DC skin", "eyes": "DC eyes", "lashes": "DC hair lashes", "brows": "DC hair brows", "hair": "DC hair",
        "shoes": "DC leather shoes", "cloth": "DC fabric"}


def _role(o):
    n = o.name.lower()
    if n.endswith(".body"):
        return "body"
    if "high-poly" in n or "low-poly" in n:
        return "eyes"
    if "eyelash" in n:
        return "lashes"
    if "eyebrow" in n:
        return "brows"
    if any(k in n for k in ("short0", "long0", "bob0", "braid", "ponytail", "afro")):
        return "hair"
    if "shoes" in n:
        return "shoes"
    return "cloth"


def _scaled(img, size):
    nm = f"{img.name}@{size}"
    ex = bpy.data.images.get(nm)
    if ex:
        return ex
    c = img.copy()
    c.name = nm
    if max(c.size) > size:
        c.scale(size, size)
    return c


def _gltf(path):
    base = dict(filepath=path, export_format="GLB", use_selection=True, use_active_scene=True, export_apply=False,
                export_skins=True, export_animations=True, export_animation_mode="NLA_TRACKS", export_yup=True,
                export_morph=False, export_texcoords=True, export_normals=True, export_tangents=False,
                export_force_sampling=True, export_def_bones=True, export_cameras=False, export_lights=False,
                export_vertex_color="NONE", export_image_format="WEBP", export_image_quality=88)
    while True:
        try:
            return bpy.ops.export_scene.gltf(**base)
        except TypeError as e:  # an option this Blender version does not know
            m = re.search(r'keyword "(\w+)"', str(e))
            if not m:
                raise
            base.pop(m.group(1))


def export_character(arm_name, out_dir, report=print):
    """Export one person from copies (masks and shape keys applied, simple materials named for the app's shading),
    leaving the MPFB originals editable."""
    src = bpy.data.objects[arm_name]
    sc = bpy.context.scene
    col = bpy.data.collections.new("_export_" + arm_name)
    sc.collection.children.link(col)
    a2 = src.copy()
    a2.data = src.data.copy()
    col.objects.link(a2)
    a2.location = (0, 0, 0)
    a2.name = "rig_" + arm_name
    a2.animation_data_clear()
    a2.animation_data_create()
    for pb in a2.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
    try:
        for o in [o for o in src.children if o.type == "MESH" and not o.hide_get()]:
            r = _role(o)
            m2 = o.copy()
            m2.data = o.data.copy()
            col.objects.link(m2)
            m2.parent = a2
            m2.name = r + "_" + arm_name
            for ob in bpy.context.selected_objects:
                ob.select_set(False)
            bpy.context.view_layer.objects.active = m2
            m2.select_set(True)
            if m2.data.shape_keys:
                bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
            for md in list(m2.modifiers):
                if md.type == "ARMATURE":
                    md.object = a2
                else:
                    bpy.ops.object.modifier_apply(modifier=md.name)
            img = None
            for n in o.material_slots[0].material.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and not any(k in n.image.name.lower() for k in ("normal", "_ao", "bump", "spec")):
                    img = n.image
                    break
            mat = bpy.data.materials.new(f"{KIND[r]} {arm_name}")
            mat.use_nodes = True
            nt = mat.node_tree
            bs = nt.nodes["Principled BSDF"]
            bs.inputs["Roughness"].default_value = {"eyes": 0.08, "body": 0.55, "shoes": 0.4}.get(r, 0.8)
            if img:
                t = nt.nodes.new("ShaderNodeTexImage")
                t.image = _scaled(img, SIZES[r])
                nt.links.new(t.outputs["Color"], bs.inputs["Base Color"])
                if r in ("hair", "lashes", "brows"):
                    nt.links.new(t.outputs["Alpha"], bs.inputs["Alpha"])
            m2.data.materials.clear()
            m2.data.materials.append(mat)
        for ob in bpy.context.selected_objects:
            ob.select_set(False)
        for o in col.objects:
            o.select_set(True)
        bpy.context.view_layer.objects.active = a2
        for a in [a for a in bpy.data.actions if a.name.startswith(arm_name + "|")]:
            tr = a2.animation_data.nla_tracks.new()
            tr.name = a.name.split("|")[1]
            tr.strips.new(tr.name, 1, a)
            tr.mute = True
        rel = f"assets/models/char-{arm_name.lower()}.glb"
        path = os.path.join(out_dir, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        _gltf(path)
        report(f"{rel}: {os.path.getsize(path) >> 10} KB")
        return rel
    finally:
        for o in list(col.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(col)
