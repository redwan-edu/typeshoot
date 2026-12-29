#!/usr/bin/env bash
# Rebuilds the train that races through, its light and its passengers. Usage: tools/build_express.sh [draft|final]
set -euo pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
"$BLENDER" -b --factory-startup --python-exit-code 1 -P tools/express.py -- "${1:-draft}" 2>&1 | grep -E 'BAKED|CROWD|EXPORTED|Error|Traceback|File "'
python tools/lightmaps.py express
