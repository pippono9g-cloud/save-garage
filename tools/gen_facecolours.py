"""ViceLab: ui/facecolours.json, the face skin colour of every character model, for the cards and the "Matching body"
filter (ui/skin-match.js). Only each model's head texture is downloaded (HTTP ranges), and the colour is measured as
skin-match.js does it. Also ui/lookmodels.json: looks whose model is filed under another id, matched by the game's
model name as app.js does (codeModel). Needs Pillow. Run again after savegarage.dev's models change:
python3 tools/gen_facecolours.py   (--aliases: only match the names again, no textures)"""
import io
import json
import pathlib
import struct
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

BASE = 'https://savegarage.dev/assets3d/'
ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'ui' / 'facecolours.json'
sys.path.insert(0, str(ROOT / 'engine'))
import charlooks as cl  # noqa: E402


def aliases(looks):
    out = {who: {} for who in looks}
    for (who, pid), p in {**cl.library(), **cl.PRESETS}.items():
        have = looks.get(who, {})
        if (have.get(pid) or {}).get('base') or not p.get('model'):
            continue
        same = [i for i, e in have.items() if e.get('model') == p['model'] and e.get('base')]
        if len(same) == 1:
            out[who][pid] = same[0]
    return out


def write(colours, looks):
    found = aliases(looks)
    for who, pairs in found.items():
        colours[who].update({pid: colours[who][i] for pid, i in pairs.items() if i in colours[who]})
    OUT.write_text(json.dumps(colours, separators=(',', ':'), sort_keys=True) + '\n')
    (ROOT / 'ui' / 'lookmodels.json').write_text(json.dumps(found, separators=(',', ':'), sort_keys=True) + '\n')
    print('same model under another id', {w: len(v) for w, v in found.items()})


def get(url, first=None, last=None):
    head = {'User-Agent': 'ViceLab-tools'}
    if first is not None:
        head['Range'] = f'bytes={first}-{last}'
    with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=60) as r:
        if first is not None and r.status != 206:
            raise OSError(f'no range: {r.status}')
        return r.read()


def colour(file):
    url = BASE + file
    size = struct.unpack('<I', get(url, 12, 15))[0]
    doc = json.loads(get(url, 20, 19 + size))
    pixels = []
    for m in doc.get('materials', []):
        if 'shader00_379efcef' not in str(m.get('name', '')):
            continue
        t = m.get('pbrMetallicRoughness', {}).get('baseColorTexture', {}).get('index')
        if t is None:
            continue
        tex = doc['textures'][t]
        image = doc['images'][tex.get('extensions', {}).get('EXT_texture_webp', {}).get('source', tex.get('source'))]
        view = doc['bufferViews'][image['bufferView']]
        start = 28 + size + view.get('byteOffset', 0)
        pic = Image.open(io.BytesIO(get(url, start, start + view['byteLength'] - 1))).convert('RGBA')
        w, h = pic.size
        pic = pic.resize((128, 128), Image.BILINEAR, box=(0.3 * w, 0.2 * h, 0.7 * w, 0.7 * h))
        pixels += [(r, g, b) for r, g, b, a in pic.getdata() if a > 200 and r > 40 and r > g >= b - 8 and 12 < r - b < 130]
    if len(pixels) < 500:
        return None
    return '#' + ''.join('%02X' % sorted(p[c] for p in pixels)[len(pixels) // 2] for c in range(3))


def one(job):
    who, look, file = job
    for _ in range(3):
        try:
            return who, look, colour(file)
        except Exception as e:  # noqa: BLE001
            last = e
    print('failed', who, look, last)
    return who, look, None


def main():
    index = json.loads(get(BASE + 'npc/index.json'))
    if '--aliases' in sys.argv:
        write(json.loads(OUT.read_text()), index['looks'])
        return
    jobs = [(who, look, e['base'] if isinstance(e['base'], str) else e['base']['file'])
            for who, looks in index['looks'].items() for look, e in looks.items() if e.get('base')]
    out = {who: {} for who in index['looks']}
    with ThreadPoolExecutor(6) as pool:
        for who, look, hex_ in pool.map(one, jobs):
            if hex_:
                out[who][look] = hex_
    write(out, index['looks'])
    print('models', len(jobs), '; measured', {w: len(v) for w, v in out.items()}, ';', OUT.stat().st_size, 'bytes')
    print({k: out['lucia'].get(k) for k in ('mandy', 'valentina', 'andrea', 'ped_afc52d61')})


if __name__ == '__main__':
    main()
