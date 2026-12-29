"""Lists what is inside GLB files: meshes, materials, picture sizes, bones, face shapes and animations."""
import json, struct, sys

def read(path):
    data = open(path, "rb").read()
    magic, _, _ = struct.unpack_from("<4sII", data)
    assert magic == b"glTF", path
    at, doc, blob = 12, None, b""
    while at < len(data):
        size, kind = struct.unpack_from("<I4s", data, at)
        if kind == b"JSON": doc = json.loads(data[at + 8:at + 8 + size])
        elif kind == b"BIN\0": blob = data[at + 8:at + 8 + size]
        at += 8 + size
    return doc, blob

def picture_size(b):
    if b[:4] == b"\x89PNG": return struct.unpack(">II", b[16:24])
    i = 2
    while i < len(b) - 9:
        if b[i] != 0xFF: i += 1; continue
        if b[i + 1] in (0xC0, 0xC1, 0xC2): h, w = struct.unpack(">HH", b[i + 5:i + 9]); return w, h
        i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
    return None

for path in sys.argv[1:]:
    d, blob = read(path)
    acc = d["accessors"]
    print("==", path.split("/")[-1], "| extensions:", d.get("extensionsUsed", []), "|", (d["asset"].get("extras") or {}))
    for m in d["meshes"]:
        for p in m["primitives"]:
            pos = acc[p["attributes"]["POSITION"]]
            tris = acc[p["indices"]]["count"] // 3 if "indices" in p else pos["count"] // 3
            mat = d["materials"][p["material"]]["name"] if "material" in p else None
            print(f"  mesh {m.get('name', '')[:34]:34} mat {str(mat)[:24]:24} tris {tris:7} verts {pos['count']:7} skin {'JOINTS_0' in p['attributes']} shapes {len(p.get('targets', []))} {(m.get('extras') or {}).get('targetNames', '')}")
    v = d.get("bufferViews", [])
    pics = []
    for i in d.get("images", []):
        o = v[i["bufferView"]]; b = blob[o.get("byteOffset", 0):o.get("byteOffset", 0) + o["byteLength"]]
        pics.append(f"{picture_size(b)}")
    print("  pictures:", ", ".join(pics))
    for m in d.get("materials", []):
        r = m.get("pbrMetallicRoughness", {})
        print("  material", m.get("name"), "colour", "baseColorTexture" in r, "rough", "metallicRoughnessTexture" in r, "normal", "normalTexture" in m, m.get("alphaMode", ""), list((m.get("extensions") or {}).keys()))
    for s in d.get("skins", []): print("  bones", len(s["joints"]), [d["nodes"][j].get("name", "")[:18] for j in s["joints"]][:70])
    for a in d.get("animations", []): print("  animation", a.get("name"), "seconds", round(max(acc[s["input"]]["max"][0] for s in a["samplers"]), 2))
