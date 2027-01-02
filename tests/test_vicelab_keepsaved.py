"""ViceLab: picking one part keeps the others as the "Saved now" row has them.

Edits always go onto the save as downloaded. A download that already wears another character, saved as "her own look",
went back to that character's face and body when only the hair was picked after it: the new pick took the place of
"her own look". The pick now carries what was saved ('under'), and the writer writes that first."""
import json
import os
import pathlib
import shutil
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'engine'))
sys.path.insert(0, str(ROOT / 'tests'))
import charlooks as L                       # noqa: E402
import featurelib as fl                     # noqa: E402
import nodescript                           # noqa: E402
from test_charlooks_157 import save         # noqa: E402

LOOK = 'ped_afc52d61'                       # Cellerica Recruit (F)
ALL = ['face', 'hair', 'body']
OWN = {'preset': 'own', 'parts': ALL}


def write(b, pick, who='lucia'):
    return L.apply(b, {'experimental': True, who: pick})[0]


def worn(b):
    """How many of the look's face, hair and body pieces the character has on."""
    st = L.worn_state(fl.Save(b).text(L.LOOKS), 'lucia')
    on = {k for k, _ in (st['kits'] or (None, []))[1] or []}
    look = L.PRESETS[('lucia', LOOK)]
    return {g: len({k for k, _ in look.get(g) or []} & on) for g in ALL}


class Writer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.download = write(save(), {'preset': LOOK, 'parts': ALL})        # the download already wears the look
        cls.whole = worn(cls.download)

    def test_the_download_wears_all_three(self):
        self.assertTrue(all(self.whole.values()), self.whole)

    def test_only_the_picked_part_changes_from_what_was_saved(self):
        for part in ALL:
            got = worn(write(self.download, {'preset': LOOK, 'parts': [part], 'under': OWN}))
            self.assertEqual(got, {g: (self.whole[g] if g == part else 0) for g in ALL}, part)

    def test_without_under_the_download_shows_through(self):
        got = worn(write(self.download, {'preset': LOOK, 'parts': ['hair']}))
        self.assertEqual(got, self.whole)

    def test_a_save_is_read_part_by_part(self):
        own = write(self.download, {'preset': 'own', 'parts': ALL})
        for parts in (['hair'], ['face'], ['face', 'hair'], ALL):
            c = L.read(write(own, {'preset': LOOK, 'parts': parts}))['characters']['lucia']
            self.assertEqual({g: c['nowParts'][g] != 'own' for g in ALL}, {g: g in parts for g in ALL}, parts)
            if 'face' in parts:
                self.assertEqual(c['nowParts'], {g: LOOK if g in parts else 'own' for g in ALL}, parts)
        self.assertNotIn('nowParts', L.read(own)['characters']['lucia'])

    def test_under_is_checked(self):
        bad = ({'preset': LOOK, 'parts': ['hair'], 'under': {'under': OWN, **OWN}},
               {'preset': LOOK, 'parts': ['hair'], 'under': {'custom': []}},
               {'preset': LOOK, 'parts': ['hair'], 'under': 'own'},
               {'preset': 'own', 'parts': ALL, 'under': OWN},
               {'under': OWN})
        for pick in bad:
            with self.assertRaises(fl.FeatureError, msg=pick):
                write(self.download, pick)


PAGE_JS = r"""
const fs = require('node:fs'), vm = require('node:vm');
const js = fs.readFileSync(process.argv[1], 'utf8');
const R = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const LOOK = process.argv[3];
const src = js.slice(js.indexOf('  // ---- Character looks'), js.indexOf('  // ---- Experimental options'));
const store = {};
const slot = {file: 'f', applied: null};
const ctx = {
  S: {items: {f: {charLooks: R}}, wd: {}, slot: 'f'}, esc: v => String(v ?? ''), ic: () => '', T: s => s,
  nf: new Intl.NumberFormat('en-US'), riskTag: () => '', isAuto: () => false, testedBadge: () => '', sign: () => '', EXP: true,
  WD_EXP_GO: '', wd3Fold: (k, s, b) => b, wd3Problem: () => '', ERR: {}, D: {}, draftOf: () => ctx.D, mdFreeSlot: () => '9dc7a0b3',
  ofLeft: () => 3, slotOf: () => slot, toast: () => {}, wdRender() {}, $: () => null, CSS: {escape: s => s},
  api: async () => ({}), localStorage: {getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }},
  JSON, Object, Array, Number, Set, console,
};
ctx.wdExp = () => true;
vm.runInNewContext(src + '\nthis.api = {onCharLooks, clEdit, vlSource};', ctx);
const A = ctx.api, list = R.presets.lucia, c = R.characters.lucia;
const own = {preset: 'own', parts: ['face', 'hair', 'body']};
const press = async (saved, one) => {
  slot.applied = saved ? {charLooks: {lucia: saved}} : null;
  ctx.D = saved ? {charLooks: {lucia: JSON.parse(JSON.stringify(saved))}} : {};
  ctx.S.wd.clCard = true;                                  // the card's own buttons, as in NPC swap
  await A.onCharLooks('cl-use', {dataset: {who: 'lucia', id: LOOK, ...(one ? {one} : {})}});
  const pick = A.clEdit(ctx.D.charLooks).lucia;
  return {pick, after: ['face', 'hair', 'body'].map(g => A.vlSource(list, c, pick, pick.parts, g))};
};
(async () => {
  const hair = await press(own, 'hair');
  const again = await press(hair.pick, 'face');
  await A.onCharLooks('cl-unpick', {dataset: {who: 'lucia'}});
  const removed = A.clEdit(ctx.D.charLooks).lucia || null;
  await A.onCharLooks('cl-unpick', {dataset: {who: 'lucia'}});
  const removedSaved = A.clEdit(ctx.D.charLooks).lucia || null;
  console.log(JSON.stringify({now: c.now, hair, again, removed, removedSaved, all: await press(own, ''), fresh: await press(null, 'hair')}));
})();
"""


@unittest.skipUnless(shutil.which('node'), 'Node.js is not installed')
class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        read = L.read(write(save(), {'preset': LOOK, 'parts': ALL}))
        with tempfile.TemporaryDirectory() as d:
            data = os.path.join(d, 'read.json')
            pathlib.Path(data).write_text(json.dumps(read), 'utf-8')
            proc = nodescript.run(['node', '-e', PAGE_JS, str(ROOT / 'ui' / 'app.js'), data, LOOK], capture_output=True, text=True, timeout=60)
        assert proc.returncode == 0, proc.stderr[-2000:]
        cls.r = json.loads(proc.stdout.strip().splitlines()[-1])

    def test_one_part_keeps_the_saved_own_look(self):
        self.assertEqual(self.r['now'], LOOK)
        self.assertEqual(self.r['hair']['pick']['under'], OWN)
        self.assertEqual(self.r['hair']['after'], ['own', LOOK, 'own'])

    def test_a_second_part_keeps_it_too(self):
        self.assertEqual(self.r['again']['after'], [LOOK, LOOK, 'own'])
        self.assertEqual(self.r['again']['pick']['under'], OWN)

    def test_removing_the_pick_goes_back_to_what_was_saved(self):
        self.assertEqual(self.r['removed'], self.r['hair']['pick'])      # the face added since: out again
        self.assertEqual(self.r['removedSaved'], OWN)                    # the saved hair too: her own look stays

    def test_the_whole_look_needs_nothing_under(self):
        self.assertNotIn('under', self.r['all']['pick'])

    def test_with_nothing_saved_the_download_is_what_shows(self):
        self.assertNotIn('under', self.r['fresh']['pick'])
        self.assertEqual(self.r['fresh']['after'], [LOOK, LOOK, LOOK])


if __name__ == '__main__':
    unittest.main()
