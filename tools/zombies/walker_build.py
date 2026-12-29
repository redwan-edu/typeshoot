"""Turns the shaped Walker into a game model: texture layout, bakes, skeleton, outfits and distant versions.

Usage: blender -b --factory-startup -P tools/zombies/walker_build.py [-- nobake]   (after walker_details.py)
"""
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *  # noqa: E402,F403
from walker_tears import distance  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source" / "zombies"
BUILD = SOURCE / "build"
OUT = ROOT / "public" / "assets" / "zombies"
SCALE = 1.77 / 139.79
SIZE = 2048
STARTED = time.time()

# Bone names in the game -> (name in the original, parent).
BONES = {
    "hips": ("root.x_01", None),
    "spine_1": ("spine_01.x_014", "hips"), "spine_2": ("spine_02.x_015", "spine_1"), "spine_3": ("spine_03.x_016", "spine_2"),
    "spine_4": ("spine_04.x_017", "spine_3"), "spine_5": ("spine_05.x_018", "spine_4"),
    "neck_1": ("c_subneck_1.x_030", "spine_5"), "neck_2": ("neck.x_031", "neck_1"), "head": ("head.x_032", "neck_2"),
    "shoulder_l": ("shoulder.l_024", "spine_5"), "arm_l": ("arm_stretch.l_025", "shoulder_l"),
    "forearm_l": ("forearm_stretch.l_026", "arm_l"), "hand_l": ("hand.l_027", "forearm_l"),
    "shoulder_r": ("shoulder.r_019", "spine_5"), "arm_r": ("arm_stretch.r_020", "shoulder_r"),
    "forearm_r": ("forearm_stretch.r_021", "arm_r"), "hand_r": ("hand.r_022", "forearm_r"),
    "thigh_l": ("thigh_stretch.l_02", "hips"), "shin_l": ("leg_stretch.l_03", "thigh_l"), "foot_l": ("foot.l_04", "shin_l"), "toes_l": ("toes_01.l_05", "foot_l"),
    "thigh_r": ("thigh_stretch.r_08", "hips"), "shin_r": ("leg_stretch.r_09", "thigh_r"), "foot_r": ("foot.r_010", "shin_r"), "toes_r": ("toes_01.r_011", "foot_r"),
}
CLOTH = ("jacket", "shirt", "trousers")
JACKET = ["jacket", "lapel_l", "lapel_r", "collar", "flap_l", "flap_r", "welt", "button_1", "button_2"]
SHIRT = ["shirt", "shirt_collar"]
SHIRT_BUTTONS = [f"shirt_button_{i}" for i in range(5)]
TIE = ["tie_blade", "tie_knot", "tie_band_l", "tie_band_r"]
SKIN = ["head", "eyes", "neck", "hands"]
LEGS = ["trousers", "belt", "buckle"]

# Outfit: parts, colour of each cloth, how open the optional rips are, and the shape of the face.
OUTFITS = {
    "a": {
        "parts": SKIN + JACKET + SHIRT + TIE + LEGS + ["knee_r", "arm_patch", "leg_l", "shoe_r", "sole_r", "hair_a"],
        "tint": {"jacket": (0.150, 0.170, 0.225), "trousers": (0.145, 0.165, 0.218), "shirt": (0.95, 0.95, 0.92), "tie": (0.62, 0.09, 0.08), "hair": (0.60, 0.50, 0.42), "skin": (1.0, 1.0, 1.0)},
        "open": {"trousers"},
        "face": {2: 0.35, 10: 0.22},
    },
    "b": {
        "parts": SKIN + ["shirt_whole", "shirt_collar"] + SHIRT_BUTTONS + TIE + LEGS + ["knee_r", "arm_patch", "forearm_r", "shoe_l", "sole_l", "shoe_r", "sole_r"],
        "tint": {"trousers": (0.23, 0.21, 0.19), "shirt": (0.66, 0.78, 0.95), "tie": (0.14, 0.20, 0.40), "hair": (0.5, 0.5, 0.5), "skin": (0.96, 0.90, 0.88)},
        "open": {"shirt_whole"},
        "face": {9: 0.55, 11: 0.8, 10: 0.12},
    },
    "c": {
        "parts": SKIN + JACKET + SHIRT + LEGS + ["ribs", "knee_r", "arm_patch", "leg_l", "shoe_r", "sole_r", "hair_b"],
        "tint": {"jacket": (0.36, 0.27, 0.185), "trousers": (0.155, 0.15, 0.145), "shirt": (0.92, 0.88, 0.76), "hair": (0.95, 0.80, 0.62), "skin": (0.88, 0.95, 0.90)},
        "open": {"trousers", "shirt"},
        "face": {2: 0.75, 10: 0.10, 12: 0.7},
    },
}
KIND = {**{n: "jacket" for n in JACKET}, **{n: "shirt" for n in SHIRT + ["shirt_whole"] + SHIRT_BUTTONS}, **{n: "tie" for n in TIE},
        "trousers": "trousers", "belt": "leather", "buckle": "leather", "shoe_l": "leather", "shoe_r": "leather", "sole_l": "leather", "sole_r": "leather",
        "hair_a": "hair", "hair_b": "hair"}


def say(*words):
    print("STEP", *words, round(time.time() - STARTED, 1), flush=True)


def keep_faces(obj, name, test):
    """A copy with only the faces whose centre passes the test."""
    new = copy(obj, name)
    if new.data.shape_keys:
        new.shape_key_clear()
    c = np.array([tuple(p.center) for p in new.data.polygons])
    ok = test(c)
    edit(new, lambda bm: (bm.faces.ensure_lookup_table(), bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(~ok)[0]], context="FACES")))
    return new


def split_skin(o):
    """Keeps only the skin that can be seen: neck and chest, and whatever shows through the rips."""
    body = o["body"]
    x, y, z = 0, 1, 2
    neck = lambda c: (c[:, z] > 1.24) & (np.abs(c[:, x]) < 0.125) & ((c[:, y] < 0.02) | (c[:, z] > 1.40))
    leg = lambda c: (c[:, x] > 0) & (c[:, z] < 0.42)
    ribs = lambda c: ~neck(c) & (distance("shirt", c, False) < 0.05) & (c[:, x] < 0.2) & (c[:, x] > -0.12) & (c[:, z] > 0.95) & (c[:, y] < 0.03)
    keep_faces(body, "neck", neck)
    keep_faces(body, "leg_l", leg)
    keep_faces(body, "ribs", ribs)
    keep_faces(body, "knee_r", lambda c: (c[:, x] < -0.02) & (distance("trousers", c, True) < 0.05) & (c[:, z] < 0.6) & (c[:, y] < 0.03))
    keep_faces(body, "arm_patch", lambda c: (c[:, x] < -0.17) & (distance("jacket", c, True) < 0.045) & (c[:, z] > 1.15))
    keep_faces(body, "forearm_r", lambda c: (c[:, x] < -0.27) & (c[:, z] < 1.28))


def eyes(o):
    """One pair of eyes, with the mirrored one turned the right way out."""
    edit(o["eye_b"], lambda bm: bmesh.ops.reverse_faces(bm, faces=bm.faces))
    for n in ("eye_a", "eye_b"):
        reduce_to(o[n], 240)
        # The left eye uses the first eye's picture layout too.
    both = join("eyes", [o["eye_a"], o["eye_b"]])
    return both


def jaw_weights(head):
    """Finds the jaw from the original's own closed-mouth shape: its hinge, and how much each point follows it."""
    keys = head.data.shape_keys.key_blocks
    def points(k):
        out = np.empty(len(head.data.vertices) * 3, np.float32)
        k.data.foreach_get("co", out)
        return out.reshape(-1, 3).astype(np.float64)
    base = points(keys[0])
    move = points(keys[2]) - base
    size = np.linalg.norm(move, axis=1)
    strong = size > size.max() * 0.55
    a, b = base[strong], (base + move)[strong]
    ca, cb = a.mean(0), b.mean(0)
    u, _, vt = np.linalg.svd((a - ca).T @ (b - cb))
    r = vt.T @ np.diag([1, 1, np.sign(np.linalg.det(vt.T @ u.T))]) @ u.T
    turn = lambda p: (p - ca) @ r.T + cb
    full = turn(base) - base
    follow = np.clip((move * full).sum(1) / np.maximum((full ** 2).sum(1), 1e-10), 0, 1)
    follow[size < size.max() * 0.03] = 0
    say(f"jaw: closes by {math.degrees(math.acos(np.clip((np.trace(r) - 1) / 2, -1, 1))):.0f} degrees, {int((follow > 0.5).sum())} points follow")
    return follow.astype(np.float32), Vector((0, 0.0, 1.622))  # just in front of the ears


def read_original():
    """Rest joints and the three sample movements, converted to our upright, metre-sized body."""
    bpy.ops.import_scene.gltf(filepath=str(SOURCE / "zombie_rigged.glb"))
    arm = next(x for x in bpy.data.objects if x.type == "ARMATURE" and x.name != "walker")
    rest = {n: arm.data.bones[old].matrix_local.copy() for n, (old, _) in BONES.items()}
    joints = {n: (arm.data.bones[old].head_local * SCALE, arm.data.bones[old].tail_local * SCALE) for n, (old, _) in BONES.items()}
    world = arm.matrix_world.copy()
    k = SCALE / 0.01
    scene = bpy.context.scene
    moves = {}
    for action in list(bpy.data.actions):
        if not action.slots or action.slots[0].target_id_type != "OBJECT":
            continue
        name = {"Idle": "idle", "Walk1": "walk", "Attack1.001": "attack"}[action.name]
        arm.animation_data.action = action
        arm.animation_data.action_slot = action.slots[0]
        frames = []
        for f in range(0, 53):
            scene.frame_set(min(f, 51), subframe=0.84 if f == 52 else 0)
            bpy.context.view_layer.update()
            pose = {}
            for n, (old, _) in BONES.items():
                m = Matrix.Scale(k, 4) @ world @ arm.pose.bones[old].matrix @ rest[n].inverted() @ Matrix.Scale(1 / SCALE, 4)
                pose[n] = Matrix.LocRotScale(m.to_translation(), m.to_quaternion(), None)
            frames.append(pose)
        moves[name] = frames
    for x in list(bpy.data.objects):
        if x.name not in MINE:
            bpy.data.objects.remove(x)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    return joints, moves


def build_skeleton(joints, hinge, eye_centres, word):
    bones = {}
    for n, (_, parent) in BONES.items():
        head, tail = joints[n]
        if n.startswith("neck") or n == "head":
            tail = head + Vector((0, 0, 0.13 if n == "head" else 0.02))
        if n.startswith("hand"):
            tail = head + (tail - head).normalized() * 0.09
        bones[n] = (parent, head, tail)
    bones["jaw"] = ("head", hinge, hinge + Vector((0, -0.09, -0.05)))
    for side, c in eye_centres.items():
        bones[f"eye_{side}"] = ("head", c, c + Vector((0, -0.03, 0)))
    bones["word"] = ("head", word, word + Vector((0, -0.05, 0)))
    return make_skeleton("walker", bones)


LIMBS = [(f"{a}_{s}", f"{b}_{s}", f"{c}_{s}", ahead) for s in "lr" for a, b, c, ahead in (("thigh", "shin", "foot", -1), ("arm", "forearm", "hand", 0.4))]


def steady_limbs(pose, rest):
    """The original rig stretches its bones. Ours keep their length: feet and hands still go where they
    went, and knees and elbows bend to reach."""
    head = {n: m.to_translation() for n, m in rest.items()}
    about = lambda place, turn, n: Matrix.Translation(place) @ turn.to_matrix().to_4x4() @ Matrix.Translation(-head[n])
    turns = {n: pose[n].to_quaternion() for n in BONES}
    fixed = {}

    def follow():
        for n, (_, parent) in BONES.items():
            fixed[n] = about(fixed[parent] @ head[n] if parent else pose[n] @ head[n], turns[n], n)

    follow()
    for a, b, c, ahead in LIMBS:
        start, goal, bend = fixed[a] @ head[a], pose[c] @ head[c], pose[b] @ head[b]
        upper, lower = (head[b] - head[a]).length, (head[c] - head[b]).length
        line = goal - start
        reach = max(abs(upper - lower) * 1.05, min(line.length, (upper + lower) * 0.992))
        line.normalize()
        side = bend - start
        side = side - line * side.dot(line)
        steer = Vector((0, ahead, 0)) @ line * line
        side += (Vector((0, ahead, 0)) - steer) * 0.04  # decides which way a straight limb bends
        side.normalize()
        along = (upper * upper - lower * lower + reach * reach) / (2 * reach)
        joint = start + line * along + side * math.sqrt(max(0, upper * upper - along * along))
        for n, end, target, origin in ((a, b, joint, start), (b, c, start + line * reach, joint)):
            now = turns[n] @ (head[end] - head[n])
            turns[n] = now.rotation_difference(target - origin) @ turns[n]
    follow()
    return fixed


def add_moves(arm, moves):
    """Writes the movements onto our skeleton, one track each."""
    arm.animation_data_create()
    scene = bpy.context.scene
    scene.render.fps = 24
    rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
    shift = {}
    for b in arm.pose.bones:
        b.rotation_mode = "QUATERNION"
    for name, frames in moves.items():
        action = bpy.data.actions.new(name)
        arm.animation_data.action = action
        last = {}
        for f, pose in enumerate(frames):
            pose = steady_limbs(pose, rest)
            for n, (_, parent) in BONES.items():
                local = rest[n].inverted() @ (pose[parent].inverted() @ pose[n] if parent else pose[n]) @ rest[n]
                b = arm.pose.bones[n]
                q = local.to_quaternion()
                if n in last and q.dot(last[n]) < 0:
                    q.negate()
                last[n] = q
                b.rotation_quaternion = q
                b.keyframe_insert("rotation_quaternion", frame=f)
                if n == "hips":
                    b.location = local.to_translation()
                    b.keyframe_insert("location", frame=f)
                else:
                    shift[n] = max(shift.get(n, 0), local.to_translation().length)
                    if shift[n] > 0.004:
                        b.location = local.to_translation()
                        b.keyframe_insert("location", frame=f)
        arm.animation_data.action = None
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.name = name
        track.mute = True
    for b in arm.pose.bones:
        b.rotation_quaternion, b.location = (1, 0, 0, 0), (0, 0, 0)
    say("movements: joints that shift, in mm:", {n: round(v * 1000) for n, v in shift.items() if v > 0.004})


def give_weights(o, parts, follow, hinge, eye_centres):
    names = list(BONES) + ["jaw", "eye_l", "eye_r"]
    col = names.index
    for old_new in (("body",), ("hands",), ("head",)):
        for g in o[old_new[0]].vertex_groups:
            for n, (old, _) in BONES.items():
                if g.name == old:
                    g.name = n
    skin_p = np.vstack([coords(o[n].data) for n in ("body", "hands")])
    skin_w = np.vstack([weights_of(o[n], names) for n in ("body", "hands")])
    tables = {}

    def only(obj, bone):
        t = np.zeros((len(obj.data.vertices), len(names)), np.float32)
        t[:, col(bone)] = 1
        return t

    for part in parts:
        p, n = coords(part.data), part.name
        if n == "head":
            t = only(part, "head")
            t[:, col("head")], t[:, col("jaw")] = 1 - follow, follow
        elif n == "eyes":
            t = np.zeros((len(p), len(names)), np.float32)
            t[:, col("eye_l")] = p[:, 0] > 0
            t[:, col("eye_r")] = p[:, 0] <= 0
        elif n.startswith("hair"):
            t = only(part, "head")
        elif n in CLOTH or n == "shirt_whole":
            t = smooth_table(part, nearest_weights(p, skin_p, skin_w), 10 if n == "jacket" else 6)
            if n == "jacket":  # below the button the jacket hangs from the hips more than from the legs
                k = np.clip((1.0 - p[:, 2]) / 0.12, 0, 1)[:, None]
                hips = np.zeros_like(t)
                hips[:, col("hips")] = 1
                t = t * (1 - 0.45 * k) + hips * 0.45 * k
        elif n.startswith(("shoe", "sole")):
            t = nearest_weights(p, skin_p, skin_w)
        elif n in ("neck", "leg_l", "ribs", "knee_r", "arm_patch", "forearm_r", "hands"):
            t = nearest_weights(p, skin_p, skin_w, 1)
        else:
            host = "jacket" if n in JACKET else "trousers" if n in ("belt", "buckle") else "shirt"
            t = nearest_weights(p, coords(o[host].data), tables[host])
        tables[n] = t
        set_weights(part, names, t)


def bake_maps(parts, highs):
    """Bakes positions, original colours, folds and contact shading into the shared layout."""
    # Merged into three pieces: what every outfit has, what hangs over it, and what only some outfits have.
    over = set(JACKET) | {"hair_a"}
    rare = {"hair_b", "forearm_r", "shoe_l", "sole_l", "ribs"}
    lows = [copy(bpy.data.objects[low], f"{low}_low") for low in highs]
    for x in parts:
        x.data.materials.clear()
        x.data.materials.append(bpy.data.materials.new(f"slot_{x.name}"))
    merged = [join(f"merged_{n}", [p for p in parts if test(p.name)]) for n, test in (
        ("common", lambda n: n not in over | rare), ("over", lambda n: n in over), ("rare", lambda n: n in rare))]
    show = lambda *seen: [setattr(x, "hide_render", x not in seen) for x in bpy.data.objects if x.type == "MESH"]
    baker = Baker(merged, SIZE, BUILD)

    def position(nodes, links, part, socket):
        g = nodes.new("ShaderNodeNewGeometry")
        add = nodes.new("ShaderNodeVectorMath")
        add.inputs[1].default_value = (1, 1, 1)
        links.new(g.outputs["Position"], add.inputs[0])
        links.new(add.outputs[0], socket)

    def identity(nodes, links, part, socket):
        v = PART_IDS[part] / 64
        socket.default_value = (v, v, v, 1)

    def picture(which):
        def source(nodes, links, part, socket):
            image = SOURCE_MATERIAL[part].get(which)
            if image is None:
                socket.default_value = (0, 0, 0, 1)
                return
            uv = nodes.new("ShaderNodeUVMap")
            uv.uv_map = "src"
            t = nodes.new("ShaderNodeTexImage")
            t.image = image
            links.new(uv.outputs[0], t.inputs[0])
            links.new(t.outputs["Alpha" if which == "alpha" else "Color"], socket)
        return source

    def skin_normal(nodes, links, part):
        s = nodes.new("ShaderNodeBsdfDiffuse")
        image = SOURCE_MATERIAL[part].get("normal")
        if image:
            uv = nodes.new("ShaderNodeUVMap")
            uv.uv_map = "src"
            t = nodes.new("ShaderNodeTexImage")
            t.image = image
            n = nodes.new("ShaderNodeNormalMap")
            n.uv_map = "src"
            links.new(uv.outputs[0], t.inputs[0])
            links.new(t.outputs[0], n.inputs["Color"])
            links.new(n.outputs[0], s.inputs["Normal"])
        return s.outputs[0]

    show(*merged)
    for name, build, kind in (
        ("position", emit(position), "EMIT"), ("part", emit(identity), "EMIT"), ("colour", emit(picture("colour")), "EMIT"),
        ("rough", emit(picture("rough")), "EMIT"), ("alpha", emit(picture("alpha")), "EMIT"), ("normal_skin", skin_normal, "NORMAL"),
    ):
        for part in parts:
            baker.fill(part.data.materials[0], build, part.name)
        baker.run(name, kind)
        say("baked", name)
    # Folds: from the full cloth onto the lighter one.
    plain_ = lambda nodes, links, part: nodes.new("ShaderNodeBsdfDiffuse").outputs[0]
    for low, high in zip(lows, highs.values()):
        high = bpy.data.objects[high]
        show(low, high)
        low.data.materials.clear()
        low.data.materials.append(bpy.data.materials.new("low"))
        baker.fill(low.data.materials[0], plain_, "low")
        baker.clear()
        activate(low, high)
        high.select_set(True)
        bpy.ops.object.bake(type="NORMAL", use_selected_to_active=True, cage_extrusion=0.012, max_ray_distance=0.03, margin=0, use_clear=False)
        baker.save(f"normal_{low.name[:-4]}")
        say("baked folds", low.name)
    # Contact shading.
    scene = bpy.context.scene
    scene.world = scene.world or bpy.data.worlds.new("w")
    scene.world.light_settings.distance = 0.22
    common, top, some = merged
    for name, target, seen in (("ao_common", common, (common,)), ("ao_over", top, (common, top)), ("ao_rare", some, (some,))):
        show(*seen)
        baker.run(name, "AO", [target], samples=40)
        say("baked", name)
    for x in merged + lows:
        bpy.data.objects.remove(x)
    show(*bpy.data.objects)


def tidy_sources(o):
    """Remembers the original pictures of the borrowed parts."""
    def pictures(obj):
        mat = obj.data.materials[0]
        tree = mat.node_tree
        got = {}
        for n in tree.nodes:
            if n.type != "TEX_IMAGE" or n.image is None:
                continue
            for out in n.outputs:
                for l in out.links:
                    kind = l.to_node.type
                    if kind in ("BSDF_PRINCIPLED",) and l.to_socket.name == "Base Color" or kind == "MIX":
                        got.setdefault("colour", n.image)
                    elif kind == "NORMAL_MAP":
                        got["normal"] = n.image
                    elif kind in ("SEPARATE_COLOR", "SEPRGB"):
                        got.setdefault("rough", n.image)
                    if out.name == "Alpha":
                        got["alpha"] = n.image
        return got
    found = {n: pictures(o[n]) for n in ("body", "head", "hands", "eye_a", "hair_a", "hair_b")}
    for n, g in found.items():
        print("PICTURES", n, {k: v.name for k, v in g.items()})
    return found


def outfit(key, spec, o, tables_from):
    """Joins the parts of one outfit into a single mesh and makes its lighter versions."""
    pieces = []
    face = spec["face"]
    for n in spec["parts"]:
        src = o[n]
        new = copy(src, f"tmp_{n}")
        if n == "head":
            keys = src.data.shape_keys.key_blocks
            get = lambda k: coords_of(keys[k])
            base = get(0)
            moved = sum(((get(k + 1) - base) * v for k, v in face.items()), np.zeros_like(base))
            new.shape_key_clear()
            set_coords(new.data, base + moved)
            HEAD_MOVE[key] = (base, moved)
        if n.startswith("hair"):
            base, moved = HEAD_MOVE[key]
            p = coords(new.data)
            set_coords(new.data, p + nearest_weights(p, base, moved + 1.0, 4) * 0 + follow_skin(p, base, moved))
        kind = KIND.get(n, "skin")
        tint = spec["tint"].get(kind, (1, 1, 1))
        limit = 0.72 if n in spec["open"] else 0.5
        while new.data.color_attributes:
            new.data.color_attributes.remove(new.data.color_attributes[0])
        attr = new.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        attr.data.foreach_set("color", np.tile(np.array([*tint, limit], np.float32), len(new.data.loops)))
        # Drop cloth that is entirely inside a hole.
        if n in RIPPED:
            layer = RIPPED[n]
            c = np.array([tuple(p.center) for p in new.data.polygons])
            gone = distance(layer, c, True) < -0.018
            if n in spec["open"]:
                gone |= distance(layer, c, False) < -0.03
            edit(new, lambda bm: (bm.faces.ensure_lookup_table(), bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(gone)[0]], context="FACES")))
        for uv in [u.name for u in new.data.uv_layers if u.name != "atlas"]:
            new.data.uv_layers.remove(new.data.uv_layers[uv])
        new.data.materials.clear()
        new.data.materials.append(bpy.data.materials.get("walker") or bpy.data.materials.new("walker"))
        for poly in new.data.polygons:
            poly.use_smooth = True
        pieces.append(new)
    activate(*pieces)
    bpy.ops.object.join()
    full = pieces[0]
    full.name = full.data.name = f"walker_{key}_0"
    count = triangles(full)
    made = [full]
    for level, target in ((1, 9000), (2, 2600)):
        low = copy(full, f"walker_{key}_{level}")
        reduce_to(low, target)
        made.append(low)
    say(f"outfit {key}: {count} triangles, then {triangles(made[1])} and {triangles(made[2])}")
    return made


def coords_of(block):
    out = np.empty(len(block.data) * 3, np.float32)
    block.data.foreach_get("co", out)
    return out.reshape(-1, 3)


def follow_skin(points, base, moved):
    tree = KDTree(len(base))
    for i, p in enumerate(base):
        tree.insert(Vector(p), i)
    tree.balance()
    out = np.zeros_like(points)
    for k, p in enumerate(points):
        near = tree.find_n(Vector(p), 5)
        w = np.array([1 / max(d, 1e-4) for _, _, d in near])
        out[k] = (moved[[i for _, i, _ in near]] * w[:, None]).sum(0) / w.sum()
    return out


HEAD_MOVE, PART_IDS, SOURCE_MATERIAL, MINE = {}, {}, {}, set()
RIPPED = {"jacket": "jacket", "shirt": "shirt", "shirt_whole": "shirt", "trousers": "trousers"}


def main():
    bake = "nobake" not in sys.argv
    bpy.ops.wm.open_mainfile(filepath=str(BUILD / "walker_2.blend"))
    o = bpy.data.objects
    if "hands.001" in o:
        o["hands.001"].name = "hands"
    found = tidy_sources(o)
    split_skin(o)
    eyes(o)
    for n in ("skin", "whole"):
        bpy.data.objects.remove(o[n])
    # The full cloth stays behind for baking the folds; lighter copies go into the game.
    highs = {}
    for n, count in (("jacket", 8200), ("shirt", 6200), ("trousers", 6200)):
        high = o[n]
        high.name = f"{n}_high"
        highs[n] = high.name
        reduce_to(copy(high, n), count)
    whole = o["shirt"]
    whole.name = "shirt_whole"
    highs["shirt_whole"] = highs.pop("shirt")
    for s in "lr":
        reduce_to(o[f"shoe_{s}"], 900)
    names = SKIN + ["leg_l", "ribs", "knee_r", "arm_patch", "forearm_r"] + JACKET + ["shirt_whole", "shirt_collar"] + SHIRT_BUTTONS + TIE + LEGS + ["shoe_l", "sole_l", "shoe_r", "sole_r", "hair_a", "hair_b"]
    parts = [o[n] for n in names]
    PART_IDS.update({n: i + 1 for i, n in enumerate(names)})
    for n in names:
        SOURCE_MATERIAL[n] = found[{"eyes": "eye_a", "hands": "hands", "head": "head", "hair_a": "hair_a", "hair_b": "hair_b"}.get(n, "body")] if KIND.get(n, "skin") in ("skin", "hair") else {}

    arm_line = {1: (Vector((0.172, 0.08, 1.413)), Vector((0.324, 0.10, 1.200)), Vector((0.476, 0.105, 0.988))), -1: (Vector((-0.172, 0.062, 1.413)), Vector((-0.322, 0.058, 1.194)), Vector((-0.470, 0.034, 0.975)))}

    def sleeve_region(c):
        s = 1 if c.x > 0 else -1
        a, b, d = arm_line[s]
        along = (b - a).normalized()
        if (c - a).dot(along) > 0.035 and abs(c.x) > 0.19:
            on = b if (c - b).dot((d - b).normalized()) > 0 else a
            line = (d - b).normalized() if on is b else along
            centre = on + line * (c - on).dot(line)
            return (s, "front" if c.y < centre.y else "back")
        return ("body", "back" if c.y > 0.03 else s)

    regions_to_seams(o["jacket"], sleeve_region)
    regions_to_seams(o["shirt_whole"], sleeve_region)
    regions_to_seams(o["trousers"], lambda c: (c.x > 0, c.y > 0.035))
    for s in "lr":
        regions_to_seams(o[f"shoe_{s}"], lambda c, k=0.118 if s == "l" else -0.112: c.x > k)
    density = {"head": 2.1, "eyes": 2.4, "hands": 1.25, "neck": 1.35, "ribs": 1.2, "leg_l": 1.0, "knee_r": 1.0, "arm_patch": 1.0, "forearm_r": 1.0, "hair_a": 0.85, "hair_b": 0.8, "tie_blade": 1.2, "tie_knot": 1.4,
               "lapel_l": 1.15, "lapel_r": 1.15, "shirt_collar": 1.2, "sole_l": 0.6, "sole_r": 0.6, "shoe_l": 0.9, "shoe_r": 0.9, "trousers": 0.88}
    layout(parts, lambda n: density.get(n, 1.0), {"head", "eyes", "neck", "hands", "leg_l", "ribs", "knee_r", "arm_patch", "forearm_r", "hair_a", "hair_b"})
    used = sum(uv_area(p) for p in parts)
    say(f"layout: {used:.0%} of the texture used")
    if bake:
        bake_maps(parts, highs)

    # Under a jacket only the front of the shirt, the cuffs and what shows through the shoulder can be seen.
    keep_faces(whole, "shirt", lambda c: ((c[:, 1] < 0.0) & (np.abs(c[:, 0]) < 0.17)) | (c[:, 2] > 1.40) | ((np.abs(c[:, 0]) > 0.20) & (c[:, 2] > 1.2) & (c[:, 0] < 0)) | (np.abs(c[:, 0]) > 0.40))

    follow, hinge = jaw_weights(o["head"])
    e = coords(o["eyes"].data)
    centres = {"l": Vector((e[e[:, 0] > 0].min(0) + e[e[:, 0] > 0].max(0)) / 2), "r": Vector((e[e[:, 0] < 0].min(0) + e[e[:, 0] < 0].max(0)) / 2)}
    tree = surface(o["eyes"], *[keep_faces(o["head"], "face", lambda c: c[:, 2] > 0)])
    word = tree.ray_cast(Vector((0, -1, 1.705)), Vector((0, 1, 0)))[0]
    MINE.update(x.name for x in o)
    joints, moves = read_original()
    arm = build_skeleton(joints, hinge, centres, word)
    MINE.add(arm.name)
    order = [whole, o["shirt"]] + [p for p in parts if p is not whole]
    order.sort(key=lambda p: 0 if p.name in CLOTH or p.name == "shirt_whole" else 1)
    give_weights(o, order, follow, hinge, centres)
    say("weights")
    made = []
    for key, spec in OUTFITS.items():
        made += outfit(key, spec, o, None)
    for m in made:
        m.parent = arm
        m.modifiers.clear()
        m.modifiers.new("skeleton", "ARMATURE").object = arm
    add_moves(arm, moves)
    bpy.ops.wm.save_as_mainfile(filepath=str(BUILD / "walker_3.blend"))
    OUT.mkdir(parents=True, exist_ok=True)
    activate(arm, *made)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "walker.glb"), export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
        export_materials="PLACEHOLDER", export_vertex_color="ACTIVE", export_normals=True, export_tangents=False, export_skins=True, export_def_bones=False,
        export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_draco_position_quantization=13, export_draco_normal_quantization=9, export_draco_texcoord_quantization=12, export_draco_color_quantization=10,
    )
    say(f"EXPORTED {(OUT / 'walker.glb').stat().st_size / 1e6:.2f} MB")


def uv_area(obj):
    uv = np.empty(len(obj.data.loops) * 2, np.float32)
    obj.data.uv_layers["atlas"].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    total = 0
    for p in obj.data.polygons:
        q = uv[list(p.loop_indices)]
        x, y = q[:, 0], q[:, 1]
        total += abs((x * np.roll(y, -1) - y * np.roll(x, -1)).sum()) / 2
    return total


if __name__ == "__main__":
    main()
