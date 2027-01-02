// ViceLab: the bigger picture of a character's face (on hover, focus or tap) is drawn from the same 3D head, hair and
// lights as the preview's face view, in place of the small ready-made picture. It stays where there is no model or the
// browser can't draw it. Still the models of savegarage.dev, not the game's renderer.
import {faceShot} from './npc-preview.js?vl=face2';
import {readIndex} from './wardrobe/viewer-npc.js?v=1.70.0&vl=perf1';

const KEEP = 40, IDLE = 60000;
const shots = new Map();                     // who|id -> picture, newest last
let ready = null, box = null, viewer = null, idle = 0, wanted = null, busy = false;

const json = async url => { const r = await fetch(url, {credentials: 'omit'}); if (!r.ok) throw new Error(r.status); return r.json(); };

export function load() {
  return ready ||= (async () => {
    const assets = (await (await fetch('/api/models3d')).json()).assets, base = assets.base;
    const [manifest, list, mod, body, names] = await Promise.all([json(new URL('manifest.json', base)), json(new URL('npc/index.json', base)),
      import('./viewer3d.js?v=1.70.0'), import('./body-preview.js?v=1.70.0&vl=soft1'), json('lookmodels.json').catch(() => ({}))]);
    const src = x => { const f = typeof x === 'string' ? x : x?.file; return f ? {url: new URL(f, base).href, size: Number(x?.size ?? x?.bytes) || 0, meshopt: true} : null; };
    const tiers = x => { if (!x) return null; const web = src(x.tiers?.web) || src(x), hd = src(x.tiers?.hd) || src(x.hd); return web || hd ? {web: web || hd, hd} : null; };
    const chars = {};
    for (const who of ['lucia', 'jason']) {
      const c = manifest.characters?.[who];
      if (!c) continue;
      const poses = {};
      for (const [k, x] of Object.entries(c.poses || {})) if (/^[a-z0-9_+.-]{1,80}$/.test(k) && /\.json$/.test(x?.file || '') && !x.file.includes('..')) poses[k] = src(x).url;
      chars[who] = {base: tiers(c.base), hair: tiers(c.hair), layers: c.base.mesh_layers || {}, poses, shape: c.base.body_shape || ''};
    }
    const index = readIndex(list, base);
    // the look's own head: filed under its id, or under another look of the same model (lookmodels.json)
    const modelOf = (who, id) => [index?.[who]?.[id], index?.[who]?.[names[who]?.[id]]].find(m => m?.base) || null;
    return {src, assets: {...assets, manifest}, modelOf, chars, mod, body};
  })().catch(e => { ready = null; throw e; });
}

async function shoot(who, id) {
  const {assets, modelOf, chars, mod, body} = await load();
  const model = modelOf(who, id);
  if (!model || !chars[who]) return '';
  clearTimeout(idle);
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;width:512px;height:512px';
    document.body.append(box);
  }
  viewer ||= new mod.Viewer(box, {quality: 'web', backdrop: null, backdropAuto: false, backdropButton: false, onDemand: true, view: [0.22, 0.04, 1]});
  try {
    return await faceShot({viewer, mod, body, base: chars[who], model, who, id, assets});
  } finally {
    idle = setTimeout(() => { viewer?.dispose(); box?.remove(); viewer = box = null; }, IDLE);
  }
}

function show(button, src) {
  const img = button.querySelector('.npcf-big img');
  if (img && src) { img.src = src; button.classList.add('is-live'); }
}

function note(button, text) {
  const big = button.querySelector('.npcf-big');
  if (!big) return;
  let line = big.querySelector('.npcf-live');
  if (!line) { line = document.createElement('span'); line.className = 'npcf-live'; big.append(line); }
  line.textContent = text;
}

// one picture at a time; when it is done, only the face asked for last is drawn next
async function next() {
  if (busy || !wanted) return;
  const {button, who, id} = wanted, key = who + '|' + id;
  wanted = null;
  busy = true;
  try {
    let src = shots.get(key);
    if (src === undefined) {
      note(button, 'Loading a 3D close-up…');
      src = await shoot(who, id);
      shots.set(key, src);
      if (shots.size > KEEP) shots.delete(shots.keys().next().value);
    }
    show(button, src);
    note(button, src ? '3D close-up. The game’s own lighting differs.' : '');
  } catch (e) {
    console.info('face close-up:', e?.message || e);
    note(button, '');
  } finally {
    busy = false;
    void next();
  }
}

let timer = 0;
function ask(event) {
  const button = event.target?.closest?.('[data-npcf]');
  if (!button) return;
  // opens upwards when there is no room under it
  button.querySelector('.npcf-big')?.classList.toggle('is-up', button.getBoundingClientRect().top + 480 > innerHeight);
  if (button.classList.contains('is-live')) return;
  const card = button.closest('[data-nsid]'), who = card?.querySelector('[data-who]')?.dataset.who;
  if (!who) return;
  clearTimeout(timer);
  // a pointer just passing over loads nothing
  timer = setTimeout(() => {
    if (!button.isConnected || !(button.matches(':hover') || button === document.activeElement || button.getAttribute('aria-expanded') === 'true')) return;
    wanted = {button, who, id: card.dataset.nsid};
    void next();
  }, 250);
}

for (const type of ['mouseover', 'focusin', 'click']) document.addEventListener(type, ask);
