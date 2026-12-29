#!/usr/bin/env bash
# Builds and paints every zombie except the Walker, which has its own script (tools/build_walker.sh) and comes first.
# Usage: tools/build_zombies.sh [name ...]          everything when no name is given; about 2 minutes each, two at a time
#        STAGE=paint tools/build_zombies.sh name    only paints again (about 25 seconds)
set -euo pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
ALL=(runner spitter crawler armoured bloater screamer brute conductor hive)
export BLENDER STAGE="${STAGE:-all}"

one() {
  set -euo pipefail
  if [ "$STAGE" != paint ]; then
    "$BLENDER" -b --factory-startup --python-exit-code 1 -P "tools/zombies/$1.py" 2>&1 | grep -E 'STEP (layout|weights|outfit|EXPORTED)|Error|File "|line [0-9]' | sed "s/^/$1: /"
  fi
  python tools/zombies/paint.py "$1" 2>&1 | sed "s/^/$1: /"
}
export -f one

names=("$@")
[ ${#names[@]} -gt 0 ] || names=("${ALL[@]}")
for name in "${names[@]}"; do
  [ -f "tools/zombies/$name.py" ] && [[ " ${ALL[*]} " == *" $name "* ]] || { echo "Unknown zombie: $name. Choose from: ${ALL[*]}"; exit 1; }
done
printf '%s\n' "${names[@]}" | xargs -P 2 -I{} bash -c 'one {}'
