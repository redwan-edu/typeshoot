#!/usr/bin/env bash
# Rebuilds the station, its light maps and the grid of light that falls on zombies. Usage: tools/build_station.sh [draft|final]
set -euo pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/station.py -- "${1:-draft}" 2>&1 | grep -E 'BAKED|EXPORTED|Error|Traceback|File "'
python tools/lightmaps.py
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/light_probes.py 2>&1 | grep -E 'BAKED|EXPORTED|Error|Traceback|File "'
