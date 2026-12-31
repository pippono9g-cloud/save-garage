// ViceLab: a small full-length figure on each character card that has a body of its own: that character's face and hair
// (from its own model) on the body its slider values give (bodyshapes.json, tools/gen_bodyshapes.py), in plain clothes.
// Models are loaded only for cards scrolled into view, one at a time. Dragging a figure turns it: it is drawn from
// TURNS sides while its model is loaded. A look with no model of its own gets a blank head, never the player's face.
import {load} from './face-live.js';

const PLAIN = {lucia: ['62d2e13b', '7d8094c9'], jason: ['dea658c2', '711ebc42']};    // app.js B3D_PLAIN
const W = 240, H = 560, IDLE = 60000, KEEP = 200, TURNS = 16, STEP = 9;   // STEP: pixels dragged per side
const HEAD = 0.2;                                                        // the top of the picture: head and neck
const figures = new Map(), waiting = [];
let shapes = null, stances = null, rig = null, busy = false, idle = 0;

const loadShapes = () => shapes ||= fetch('bodyshapes.json').then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)))
  .catch(e => { shapes = null; throw e; });

async function makeRig() {
  const all = await load();
  stances ||= (await import('./wardrobe/viewer-stances.js').catch(() => null))?.STANCES || {};
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;height:${H}px`;
  document.body.append(box);
  const viewer = new all.mod.Viewer(box, {quality: 'web', backdrop: null, backdropAuto: false, backdropButton: false, onDemand: true, view: [0, 0.02, 1]});
  if (viewer.scene) viewer.scene.background = null;
  viewer.renderer?.setClearColor?.(0x000000, 0);
  return {...all, viewer, box};
}

const drop = () => { rig?.viewer.dispose(); rig?.box.remove(); rig = null; };

function plain(who) {
  const {src, assets} = rig, items = assets.manifest.garments_by_item || {}, garments = assets.manifest.garments || [];
  return PLAIN[who].map(id => (items[`${who}:${id}`] || []).map(i => garments[i]).find(g => g?.item_id === id)).filter(Boolean)
    .map(g => ({src: {web: src(g.tiers?.web) || src(g)}, slot: g.slot, layer: g.layer || '', body: g.kind === 'body', hides: g.hides || []}));
}

function blankHead(from) {
  const c = document.createElement('canvas');
  c.width = from.width; c.height = from.height;
  const g = c.getContext('2d');
  g.drawImage(from, 0, 0);
  g.globalCompositeOperation = 'source-atop';               // only where the figure is drawn
  g.fillStyle = '#4a5262';
  g.fillRect(0, 0, c.width, c.height * HEAD);
  return c;
}

async function figure(who, id) {
  const shape = (await loadShapes())[who]?.[id];
  if (!shape) return '';
  const key = who + '|' + id;
  if (figures.has(key)) return figures.get(key);
  clearTimeout(idle);
  rig ||= await makeRig();
  const {viewer, mod, body, chars, modelOf, assets} = rig, c = chars[who], model = modelOf(who, id);
  if (!c) return '';
  // the character's own head and hair; the player's body stands in where the assets have no model, its head greyed out
  const resolved = model ? {...c, ...model, poses: c.poses} : c, stop = new AbortController();
  try {
    await body.dress(viewer, c, {who, model: model ? id : 'own', resolved, pieces: plain(who), assets, tier: f => f.web,
      signal: stop.signal, disposeTree: mod.disposeTree});
    const pose = body.bindControls(viewer, c, stop.signal, () => {}, mod.disposeTree);
    await pose.ready;
    viewer.setStance?.(stances[who]?.idle || null, false);
    viewer.setPose(pose(shape));
    body.frameBody(viewer);
    viewer.preset('front');
    const turned = viewer.base.root, front = turned.rotation.y, sides = [];
    for (let i = 0; i < TURNS; i++) {
      turned.rotation.y = front + i * 2 * Math.PI / TURNS;
      turned.updateMatrixWorld(true);
      viewer.draw();                                         // and read at once: the canvas keeps a frame only until then
      sides.push((model ? viewer.renderer.domElement : blankHead(viewer.renderer.domElement)).toDataURL('image/webp', 0.85));
    }
    turned.rotation.y = front;
    sides.blank = !model;
    figures.set(key, sides);
    if (figures.size > KEEP) figures.delete(figures.keys().next().value);
    return figures.get(key);
  } finally {
    stop.abort();
    idle = setTimeout(() => { if (!busy) drop(); }, IDLE);
  }
}

function put(card, sides) {
  const img = document.createElement('img');
  img.className = 'body-fig';
  img.src = sides[0];
  img.alt = '';
  img.draggable = false;
  img.title = sides.blank ? 'No 3D face for this look: body shape only. Drag to turn.' : 'Drag to turn';
  let side = 0, held = null;
  img.addEventListener('pointerdown', e => { held = {x: e.clientX, side}; img.setPointerCapture(e.pointerId); e.preventDefault(); });
  img.addEventListener('pointermove', e => {
    if (!held) return;
    side = ((held.side + Math.round((e.clientX - held.x) / STEP)) % TURNS + TURNS) % TURNS;
    img.src = sides[side];
  });
  for (const type of ['pointerup', 'pointercancel']) img.addEventListener(type, () => { held = null; });
  card.classList.add('has-fig');
  card.append(img);
}

async function next() {
  if (busy) return;
  busy = true;
  while (waiting.length) {
    const card = waiting.shift(), who = card.querySelector('[data-who]')?.dataset.who;
    if (!card.isConnected || !who) continue;
    try {
      const sides = await figure(who, card.dataset.nsid);
      if (sides && card.isConnected) put(card, sides);
    } catch (e) {
      console.info('body figure:', card.dataset.nsid, e?.message || e);
      drop();
    }
    await new Promise(done => setTimeout(done));             // the page stays responsive between pictures
  }
  busy = false;
}

const seen = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); waiting.push(e.target); }
  void next();
}, {rootMargin: '200px'});

const scan = () => document.querySelectorAll('.ns-card[data-nsid]:not([data-fig-seen])').forEach(card => { card.dataset.figSeen = '1'; seen.observe(card); });
new MutationObserver(scan).observe(document.documentElement, {childList: true, subtree: true});
scan();
