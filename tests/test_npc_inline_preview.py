"""Inline preview updates on selection and cancels stale loads without editing saves."""
import json
from pathlib import Path
import shutil
import unittest
import nodescript

ROOT = Path(__file__).resolve().parents[1]

@unittest.skipUnless(shutil.which('node'), 'Node required')
class Preview(unittest.TestCase):
    def test_selection_missing_asset_and_stale_request(self):
        script = r'''
const {create, completePieces, shapeAmounts, codeModel, bestTier, hasHigherTier, faceKeyOf} = await import(MODULE);
const assert = (await import('node:assert/strict')).default;
assert.equal(faceKeyOf({codeModel: 'A_F_X_Test', sourceLook: 13}), 'a_f_x_test|look:13');
assert.equal(faceKeyOf({id: 'mandy'}), 'mandy');
assert.equal(faceKeyOf({}), '');
assert.deepEqual(bestTier({web: {url: 'w'}, hd: {url: 'h'}, hdp: {url: 'p'}}, false), {url: 'w'});
assert.deepEqual(bestTier({web: {url: 'w'}, hd: {url: 'h'}, hdp: {url: 'p'}}, true), {url: 'p'});
assert.deepEqual(bestTier({web: {url: 'w'}, hd: {url: 'h'}}, true), {url: 'h'});
assert.deepEqual(bestTier({web: {url: 'w'}}, true), {url: 'w'});
assert.equal(hasHigherTier({base: {web: {url: 'w'}, hd: {url: 'h'}}}), true);
assert.equal(hasHigherTier({base: {web: {url: 'w'}}, hair: {web: {url: 'hw'}, hdpFace: {url: 'f'}}}), true);
assert.equal(hasHigherTier({base: {web: {url: 'w'}}}), false);
const catalog = {lucia: {one: {model: 'cs_test', look: 1}, two: {model: 'cs_test', look: 2}}};
assert.equal(codeModel(catalog, 'lucia', 'cs_test', 2), catalog.lucia.two);
assert.equal(codeModel(catalog, 'lucia', 'cs_test'), null);
assert.equal(codeModel(catalog, 'jason', 'cs_test', 2), null);
const part = slot => ({slot, src: {web: {url: slot}}});
const upper = {...part('body upper'), body: true};
assert.deepEqual(completePieces([upper, part('bottom')], [part('top'), part('bottom')], ['upper']).map(g => g.slot), ['bottom', 'top']);
assert.deepEqual(completePieces([part('full')], [part('top'), part('bottom')]).map(g => g.slot), ['full']);
const sliders = [{id: 'chest', name: 'Chest: volume', opts: [[0, 'neutral'], [.5, 'mid'], [1, 'high']]}];
assert.deepEqual(shapeAmounts(sliders, {chest: 'mid'}, {shape: {chest: 'high'}}), {'Chest: volume': 1});
assert.deepEqual(shapeAmounts(sliders, {chest: 'mid'}, {shape: {chest: ''}}), {});
assert.deepEqual(shapeAmounts(sliders, {chest: 'mid'}, {resetShape: true}), {});
assert.deepEqual(shapeAmounts(sliders, {chest: 'mid'}, {restore: true, shape: {chest: 'high'}}), {});
class El {
  constructor() { this.children = new Map(); this.parentNode = null; this.hidden = false; this.textContent = ''; }
  set innerHTML(s) { this.html = s; this.children.clear(); }
  querySelector(s) { if (!this.children.has(s)) this.children.set(s, new El()); return this.children.get(s); }
  querySelectorAll() { return []; }
  append(el) { el.parentNode = this; this.child = el; }
  remove() { this.parentNode = null; }
}
globalThis.document = {createElement: () => new El()};
const loads = [], disposed = [], shapes = [];
class Viewer {
  constructor() { this.id = loads.length; this.base = {}; }
  setPose(value) { shapes.push(value); }
  async loadBase(src) { loads.push(src.url); }
  async setSlot() {}
  preset() {}
  render() {}
  dispose() { disposed.push(this.id); }
}
let pending;
const preview = create({loadViewer: async () => ({Viewer}), loadBody: async () => ({
  dress: async (v, player, {resolved, pieces}) => { await v.loadBase(resolved.base.web); },
  bindControls: () => values => ({values}), frameBody: () => {}
}), escape: s => s,
  loadIndex: signal => pending ? pending(signal) : Promise.resolve({}),
  resolve: (_, c) => c.id === 'missing' ? null : {base: {web: {url: c.id}}}});
const slot = new El();
await preview.update(slot, {id: 'mandy', name: 'Mandy', who: 'lucia', staged: true});
const ready = slot.child.querySelector('[role="status"]').textContent;
await preview.update(slot, {id: 'mandy', name: 'Mandy', who: 'lucia', staged: true, shape: {'Chest: volume': .8}});
assert.equal(loads.length, 1);
assert.deepEqual(shapes.at(-1), {values: {'Chest: volume': .8}});
await preview.update(slot, {id: 'missing', name: 'Unknown', who: 'lucia'});
const missing = slot.child.querySelector('[role="status"]').textContent;
let release, staleSignal;
pending = signal => { staleSignal = signal; return new Promise(r => release = r); };
const slow = preview.update(slot, {id: 'old', name: 'Old', who: 'lucia'});
pending = null;
await preview.update(slot, {id: 'vicki', name: 'Vicki', who: 'lucia'});
release({}); await slow;
const aborted = staleSignal.aborted;
const title = slot.child.html.includes('Vicki');
preview.dispose();
console.log(JSON.stringify({loads, ready, missing, aborted, title, disposed}));
'''.replace('MODULE', json.dumps((ROOT / 'ui/npc-preview.js').as_uri()))
        r = nodescript.run([shutil.which('node'), '--input-type=module', '-e', script], capture_output=True, text=True, timeout=20)
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        self.assertEqual(out['loads'], ['mandy', 'vicki'])
        self.assertIn('Body-only 3D preview', out['ready'])
        self.assertIn('No matching 3D asset', out['missing'])
        self.assertTrue(out['aborted'])
        self.assertTrue(out['title'])
        self.assertTrue(out['disposed'])
