#!/usr/bin/env bash
# Rebuilds the Walker from its original model. Usage: tools/build_walker.sh [all|details|build|paint]
# Each word starts from that stage: all shapes the clothes again (about 3 minutes), paint only redoes the pictures.
set -euo pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
FROM="${1:-all}"
case "$FROM" in all | details | build | paint) ;; *) echo "Unknown stage: $FROM" >&2; exit 1 ;; esac
run() { "$BLENDER" -b --factory-startup --python-exit-code 1 -P "tools/zombies/$1.py" 2>&1 | grep -E 'DRAPED|DONE|STEP|turned|Error|Traceback|File "' | grep -v HIP; }
case "$FROM" in all) run walker_shape ;;& all | details) run walker_details ;;& all | details | build) run walker_build ;;& esac
python tools/zombies/walker_paint.py
