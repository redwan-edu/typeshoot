"""Downloads the game's free materials, props and hand models and compresses them for the game.

Usage: python tools/fetch_assets.py
Originals go to assets-source (left untouched), game versions to public/assets.
Files already downloaded are not fetched again.
"""
import base64
import hashlib
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "assets-source" / "polyhaven"
OUT = ROOT / "public" / "assets"

TEXTURES = {
    "worn_tile_floor": "2k",
    "long_white_tiles": "2k",
    "cracked_concrete_wall": "1k",
    "concrete_wall_007": "1k",
    "rusty_metal_02": "1k",
    "corrugated_iron_02": "1k",
    "blue_metal_plate": "1k",
    "weathered_brown_planks": "1k",
    "brown_leather": "1k",
    "denmin_fabric_02": "1k",
}
MAPS = {"Diffuse": "diff", "nor_gl": "nor", "arm": "arm"}
# MIT licensed, from https://github.com/immersive-web/webxr-input-profiles. SHA-256 of each file.
HANDS_URL = "https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0.20/"
HANDS = {
    "dist/profiles/generic-hand/left.glb": "vGd4MUSUTqHNpU2SR4hYJepfudRlFGn+fQC+UXpcK4c=",
    "dist/profiles/generic-hand/right.glb": "KReQwU9/iKf5vTUzDEc5Ltjo05WuZyj0u3CJ8bwfK5Y=",
    "LICENSE.md": "DvDIfo/90GgfMy3Ds58oTe4hZtH4U/q8OFOIT+gabzA=",
}
PROPS = ["painted_wooden_bench", "barrel_03", "trashbag", "metal_trash_can", "utility_box_01", "wooden_crate_01"]


def get(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "asset-fetch/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except OSError:
            if attempt == 3:
                raise
    raise AssertionError("unreachable")


def save(url: str, md5: str, path: Path) -> None:
    if path.exists() and hashlib.md5(path.read_bytes()).hexdigest() == md5:
        return
    data = get(url)
    if hashlib.md5(data).hexdigest() != md5:
        raise RuntimeError(f"Checksum mismatch: {url}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def save_hands() -> None:
    folder = ROOT / "assets-source" / "webxr-hands"
    folder.mkdir(parents=True, exist_ok=True)
    for name, expected in HANDS.items():
        path = folder / Path(name).name
        if path.exists():
            continue
        data = get(HANDS_URL + name)
        if base64.b64encode(hashlib.sha256(data).digest()).decode() != expected:
            raise RuntimeError(f"Checksum mismatch: {name}")
        path.write_bytes(data)


def to_webp(source: Path, target: Path, quality: int) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    Image.open(source).convert("RGB").save(target, "WEBP", quality=quality, method=5)


def main() -> None:
    save_hands()
    names = [*TEXTURES, *PROPS]
    with ThreadPoolExecutor(8) as pool:
        listings = dict(zip(names, pool.map(lambda n: json.loads(get(f"https://api.polyhaven.com/files/{n}")), names)))

        downloads = []
        conversions = []
        for name, size in TEXTURES.items():
            for key, short in MAPS.items():
                entry = listings[name][key][size]["jpg"]
                path = SOURCE / "textures" / name / Path(entry["url"]).name
                downloads.append((entry["url"], entry["md5"], path))
                conversions.append((path, OUT / "textures" / f"{name}_{short}.webp", 84 if short == "diff" else 88))
        for name in PROPS:
            entry = listings[name]["gltf"]["1k"]["gltf"]
            folder = SOURCE / "props" / name
            downloads.append((entry["url"], entry["md5"], folder / f"{name}.gltf"))
            for relative, item in entry["include"].items():
                path = folder / relative
                if not path.resolve().is_relative_to(folder.resolve()):
                    raise RuntimeError(f"Unexpected path in listing: {relative}")
                downloads.append((item["url"], item["md5"], path))
                if relative.endswith(".jpg"):
                    short = Path(relative).stem.removesuffix("_1k").replace("_nor_gl", "_nor")
                    conversions.append((path, OUT / "textures" / f"{short}.webp", 84))

        list(pool.map(lambda d: save(*d), downloads))
        list(pool.map(lambda c: to_webp(*c), conversions))

    original = sum(p.stat().st_size for _, _, p in downloads)
    game = sum(p.stat().st_size for _, p, _ in conversions)
    print(f"{len(downloads)} files, {original / 1e6:.1f} MB original, {game / 1e6:.1f} MB in game textures")


main()
