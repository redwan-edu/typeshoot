#!/usr/bin/env bash
# Makes the three guns, side by side, then the arms and arsenal.json, and last the pictures for the weapon list. Takes about a minute.
set -euo pipefail
cd "$(dirname "$0")/.."
blender="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
make() { "$blender" -b --factory-startup --python-exit-code 1 -P tools/arsenal.py -- "$@" 2>&1 | grep -E "HELD|EXPORTED|Traceback|Error:" | grep -v HIP; }
jobs=()
for weapon in sniper blaster pistol; do
  make $weapon & jobs+=($!)
done
for job in "${jobs[@]}"; do wait "$job"; done
make arms
"$blender" -b --factory-startup --python-exit-code 1 -P tools/weapon_icons.py 2>&1 | grep -E "EXPORTED|Traceback|Error:"
