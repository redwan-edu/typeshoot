"""Saves the Walker's joints and movements in a plain file, so the other zombies can borrow them until phase 5.

Usage: blender -b --factory-startup -P tools/zombies/moves.py   (after walker_build.py)
"""
import sys
from pathlib import Path

import bpy
import numpy as np

BUILD = Path(__file__).resolve().parents[2] / "assets-source" / "zombies" / "build"
bpy.ops.wm.open_mainfile(filepath=str(BUILD / "walker_3.blend"))
arm = bpy.data.objects["walker"]
names = [b.name for b in arm.data.bones]
rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
out = {"names": np.array(names), "heads": np.array([tuple(arm.data.bones[n].head_local) for n in names]), "tails": np.array([tuple(arm.data.bones[n].tail_local) for n in names])}
for track in arm.animation_data.nla_tracks:
    track.mute = True
for track in list(arm.animation_data.nla_tracks):
    action = track.strips[0].action
    arm.animation_data.action = action
    arm.animation_data.action_slot = action.slots[0]
    turns, places = [], []
    for f in range(0, 53):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        change = {n: arm.pose.bones[n].matrix @ rest[n].inverted() for n in names}
        turns.append([tuple(change[n].to_quaternion()) for n in names])
        places.append(tuple(change["hips"] @ rest["hips"].to_translation() - rest["hips"].to_translation()))
    out[f"{track.name}_turns"], out[f"{track.name}_hips"] = np.array(turns), np.array(places)
    print("MOVE", track.name, len(turns), "frames")
np.savez(BUILD / "moves.npz", **out)
