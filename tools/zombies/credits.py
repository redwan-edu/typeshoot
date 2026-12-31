"""Writes the credits that ship with the game, from the details Sketchfab stores inside each downloaded model.
Usage: python tools/zombies/credits.py"""
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MOVEMENT = """
Zombie movements: 100STYLE dataset by Ian Mason, Sebastian Starke and Taku Komura, changed for the game.
Licence: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
https://zenodo.org/records/8127870
"""
SOURCE, OUT = ROOT / "assets-source" / "zombies", ROOT / "public" / "assets" / "zombies" / "CREDITS.txt"


def details(file):
    with file.open("rb") as f:
        f.read(12)
        size, _ = struct.unpack("<II", f.read(8))
        return json.loads(f.read(size))["asset"]["extras"]


found = [details(f) for f in SOURCE.glob("*.glb")]
wrong = [d["title"] for d in found if not d["license"].startswith("CC-BY-4.0")]
if wrong:
    raise SystemExit(f"Not CC BY 4.0: {wrong}")
lines = sorted(f'"{d["title"]}" by {d["author"].rsplit(" (", 1)[0]}, {d["source"]}' for d in found)
OUT.write_text("Zombie models used in TypeShooter, all changed for the game.\nLicence: CC BY 4.0, https://creativecommons.org/licenses/by/4.0/\n\n" + "\n".join(lines) + "\n" + MOVEMENT, encoding="utf-8")
print(f"{len(lines)} models credited")
