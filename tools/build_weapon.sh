#!/usr/bin/env bash
# Rebuilds the gun, hands and their textures. Usage: tools/build_weapon.sh
set -euo pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/weapon.py 2>&1 | grep -E 'CONTACT|BAKED|EXPORTED|Error:|Traceback|File "' | grep -v HIP
python tools/weapon_textures.py
