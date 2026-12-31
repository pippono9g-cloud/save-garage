"""ViceLab: ui/bodycolours.json, the body skin colour of every look that has a body of its own (bodyshapes.json) and a
model, for the cards' Body row and the "Body matching" filter (ui/skin-match.js). Measured as skin-match.js does it: the
body materials of the look's model, without the mouth. Looks share textures, so each is downloaded once. Needs Pillow.
Run after gen_bodyshapes.py and gen_facecolours.py: python3 tools/gen_bodycolours.py"""
import io
import json
import re
import struct
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from gen_facecolours import BASE, ROOT, get

OUT = ROOT / 'ui' / 'bodycolours.json'
MOUTH = re.compile(r'^(d4688e960ba957d6|71d9c2337096a066)/')
textures = {}                                                # (material, bytes) -> its skin pixels


def pixels(url, size, doc, material):
    t = material.get('pbrMetallicRoughness', {}).get('baseColorTexture', {}).get('index')
    if t is None:
        return []
    tex = doc['textures'][t]
    image = doc['images'][tex.get('extensions', {}).get('EXT_texture_webp', {}).get('source', tex.get('source'))]
    view = doc['bufferViews'][image['bufferView']]
    key = (material['name'], view['byteLength'])
    if key not in textures:
        start = 28 + size + view.get('byteOffset', 0)
        pic = Image.open(io.BytesIO(get(url, start, start + view['byteLength'] - 1))).convert('RGBA')
        pic = pic.resize((128, 128), Image.BILINEAR)
        textures[key] = [(r, g, b) for r, g, b, a in pic.getdata() if a > 200 and r > 40 and r > g >= b - 8 and 12 < r - b < 130]
    return textures[key]


def colour(file):
    url = BASE + file
    size = struct.unpack('<I', get(url, 12, 15))[0]
    doc = json.loads(get(url, 20, 19 + size))
    found = []
    for m in doc.get('materials', []):
        name = str(m.get('name', ''))
        if 'shader00_210fbc6a' in name and not MOUTH.match(name):
            found += pixels(url, size, doc, m)
    if len(found) < 500:
        return None
    return '#' + ''.join('%02X' % sorted(p[c] for p in found)[len(found) // 2] for c in range(3))


def one(file):
    for _ in range(3):
        try:
            return file, colour(file)
        except Exception as e:  # noqa: BLE001
            last = e
    print('failed', file, last)
    return file, None


def main():
    looks = json.loads(get(BASE + 'npc/index.json'))['looks']
    shapes = json.loads((ROOT / 'ui' / 'bodyshapes.json').read_text())
    alias = json.loads((ROOT / 'ui' / 'lookmodels.json').read_text())
    files = {}
    for who, ids in shapes.items():
        for pid in ids:
            e = looks[who].get(pid) or {}
            e = e if e.get('base') else looks[who].get(alias[who].get(pid)) or {}
            if e.get('base'):
                files[who, pid] = e['base'] if isinstance(e['base'], str) else e['base']['file']
    with ThreadPoolExecutor(6) as pool:
        got = dict(pool.map(one, sorted(set(files.values()))))
    out = {who: {pid: got[f] for (w, pid), f in files.items() if w == who and got[f]} for who in shapes}
    OUT.write_text(json.dumps(out, separators=(',', ':'), sort_keys=True) + '\n')
    print('looks with a model', len(files), '; measured', {w: len(v) for w, v in out.items()}, '; textures', len(textures), ';', OUT.stat().st_size, 'bytes')
    print({k: out['lucia'].get(k) for k in ('mandy', 'valentina', 'nicole', 'vicki', 'andrea', 'ped_afc52d61')})


if __name__ == '__main__':
    main()
