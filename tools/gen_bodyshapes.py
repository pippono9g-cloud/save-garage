"""ViceLab: ui/bodyshapes.json, the body slider values each character look holds, for the small figure on its card
(ui/body-thumbs.js). Run again after the looks in engine/ change: python3 tools/gen_bodyshapes.py"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
import charlooks as cl  # noqa: E402

out = {w: {} for w in cl.WHO}
for (who, pid), p in {**cl.library(), **cl.PRESETS}.items():
    kits = {k for k, *_ in p.get('body') or []}
    if not kits or (p.get('faceOnly') and not p.get('fullBody')):
        continue                                   # a face and hair look: no body of its own (app.js clBody)
    sliders = cl.SLIDERS if isinstance(cl.SLIDERS, list) else cl.SLIDERS[who]
    shape = {x['name']: v for x in sliders for v, kit in x['opts'] if kit in kits}
    out[who][pid] = shape
(ROOT / 'ui' / 'bodyshapes.json').write_text(json.dumps(out, separators=(',', ':'), sort_keys=True) + '\n')
print({w: len(v) for w, v in out.items()}, (ROOT / 'ui' / 'bodyshapes.json').stat().st_size, 'bytes')
