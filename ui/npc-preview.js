// Inline NPC swap preview. Reads assets only; never writes a save.
export function shapeAmounts(sliders = [], saved = {}, pick = {}) {
  const kits = {...(pick.restore || pick.resetShape ? {} : saved), ...(pick.restore ? {} : pick.shape || {})};
  const values = {};
  for (const x of sliders) {
    const option = x.opts?.find(o => o[1] === kits[x.id]);
    if (option && Number.isFinite(option[0])) values[x.name] = option[0];
  }
  return values;
}

export function codeModel(index, who, model, sourceLook) {
  const matches = Object.values(index?.[who] || {}).filter(x => x.model === model);
  const exact = Number.isInteger(sourceLook) ? matches.filter(x => x.look === sourceLook) : [];
  return exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
}

export function completePieces(pieces = [], fallback = [], skin = []) {
  const parts = pieces.filter(g => g?.src?.web && !g.hair && !skin.some(r => g.body && g.slot === 'body ' + r));
  const slots = new Set(parts.map(g => g.slot));
  if (!slots.has('full')) {
    for (const g of fallback) {
      if (!g?.src?.web || slots.has(g.slot)) continue;
      if (g.slot === 'top' && (slots.has('top') || slots.has('outer'))) continue;
      if (!['top', 'bottom'].includes(g.slot)) continue;
      parts.push(g); slots.add(g.slot);
    }
  }
  return parts;
}

export function bestTier(files, wantHd = false) {
  if (!files) return null;
  if (wantHd) return files.hdp || files.hd || files.web || null;
  return files.web || files.hd || files.hdp || null;
}

export function hasHigherTier(model) {
  if (!model) return false;
  return Boolean(
    (model.base?.hd && model.base.hd !== model.base.web) ||
    (model.base?.hdp && model.base.hdp !== model.base.web) ||
    (model.hair?.hd && model.hair.hd !== model.hair.web) ||
    (model.hair?.hdp && model.hair.hdp !== model.hair.web) ||
    model.hair?.hdpFace
  );
}

const FACE_LIGHT = {
  key: {color: 0xfff6ee, intensity: 1.85, pos: [1.1, 1.9, 3.6]},
  fill: {color: 0xe6efff, intensity: 0.95, pos: [-2.1, 1.2, 2.8]},
  rim: {color: 0xd4e2ff, intensity: 1.05, pos: [-1.0, 2.4, -3.2]},
  env: 0.95,
  exposure: 1.06,
};

function snapshotLights(v) {
  if (!v?.key || !v?.fill || !v?.rim) return null;
  const pick = l => ({color: l.color?.getHex?.(), intensity: l.intensity, pos: l.position ? [l.position.x, l.position.y, l.position.z] : null});
  return {
    key: pick(v.key),
    fill: pick(v.fill),
    rim: pick(v.rim),
    env: v.scene?.environmentIntensity ?? 0.7,
    exposure: v.renderer?.toneMappingExposure ?? 1.0,
  };
}

function applyLightPreset(v, cfg) {
  if (!v || !cfg) return;
  for (const k of ['key', 'fill', 'rim']) {
    const l = v[k], c = cfg[k];
    if (!l || !c) continue;
    if (c.color != null && l.color?.setHex) l.color.setHex(c.color);
    if (c.intensity != null) l.intensity = c.intensity;
    if (c.pos && l.position?.set) l.position.set(c.pos[0], c.pos[1], c.pos[2]);
  }
  if (v.scene && cfg.env != null) v.scene.environmentIntensity = cfg.env;
  if (v.renderer && cfg.exposure != null) v.renderer.toneMappingExposure = cfg.exposure;
}

function snapshotCameraLimits(v) {
  if (!v?.controls || !v?.camera) return null;
  return {
    minDistance: v.controls.minDistance,
    maxDistance: v.controls.maxDistance,
    near: v.camera.near,
  };
}

function restoreCameraLimits(v, limits) {
  if (!v || !limits) return;
  if (v.controls && limits.minDistance != null) v.controls.minDistance = limits.minDistance;
  if (v.controls && limits.maxDistance != null) v.controls.maxDistance = limits.maxDistance;
  if (v.camera && limits.near != null) {
    v.camera.near = limits.near;
    v.camera.updateProjectionMatrix?.();
  }
}

function applyFaceFraming(v, baseLimits = null) {
  v.preset?.('face');
  const t = v.controls?.target, p = v.camera?.position;
  if (!t || !p) return;
  const dx = p.x - t.x, dy = p.y - t.y, dz = p.z - t.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > 0) {
    // Allow much closer inspection of eyes, lips, skin and lashes without near-plane clipping.
    const refMin = baseLimits?.minDistance ?? v.controls?.minDistance ?? dist * 0.5;
    const faceMin = Math.max(Math.min(refMin * 0.28, dist * 0.22), 0.08);
    if (v.controls) v.controls.minDistance = faceMin;
    if (v.camera) {
      v.camera.near = 0.005;
      v.camera.updateProjectionMatrix?.();
    }
    // the whole head of hair in the frame, crown to ends, not the face alone
    t.y += 0.03;
    const nd = Math.max(dist * 1.15, faceMin);
    const nx = 0.04, ny = 0.02, nz = 1, len = Math.hypot(nx, ny, nz);
    p.set(t.x + (nx / len) * nd, t.y + (ny / len) * nd, t.z + (nz / len) * nd);
    v.controls?.update?.();
  }
}

const CUSTOM_FACE_STORE = 'vicelab-custom-faces-v1';

export function faceKeyOf(choice = {}) {
  const model = String(choice.codeModel || choice.id || '').trim().toLowerCase();
  if (!model) return '';
  return Number.isInteger(choice.sourceLook) ? `${model}|look:${choice.sourceLook}` : model;
}

function readFaceStore() {
  try {
    const raw = globalThis.localStorage?.getItem(CUSTOM_FACE_STORE);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}

function writeFaceStore(map) {
  try { globalThis.localStorage?.setItem(CUSTOM_FACE_STORE, JSON.stringify(map)); return true; }
  catch { return false; }
}

function getCustomFace(key) {
  if (!key) return '';
  const v = readFaceStore()[key];
  return typeof v === 'string' && v.startsWith('data:image/') ? v : '';
}

function setCustomFace(key, dataUrl) {
  if (!key || !dataUrl) return false;
  const map = readFaceStore();
  map[key] = dataUrl;
  return writeFaceStore(map);
}

function removeCustomFace(key) {
  if (!key) return false;
  const map = readFaceStore();
  delete map[key];
  return writeFaceStore(map);
}

function readResizedImage(file, maxSide = 512) {
  return new Promise((res, rej) => {
    const reader = new FileReader();
    reader.onerror = () => rej(new Error('read'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => rej(new Error('img'));
      img.onload = () => {
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxSide / Math.max(w, h, 1));
        const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        canvas.getContext('2d').drawImage(img, 0, 0, cw, ch);
        res(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function metaHtml(choice, escape, translate) {
  const parts = [];
  if (choice.codeModel) parts.push(`<span>${escape(choice.codeModel)}</span>`);
  if (Number.isInteger(choice.sourceLook)) parts.push(`<span>${translate('look')} ${choice.sourceLook}</span>`);
  const kc = choice.kitCounts;
  if (kc) {
    if (kc.face) parts.push(`<span>${kc.face} ${translate('face')}</span>`);
    if (kc.hair) parts.push(`<span>${kc.hair} ${translate('hair')}</span>`);
    if (kc.body) parts.push(`<span>${kc.body} ${translate('body')}</span>`);
    if (kc.outfit) parts.push(`<span>${kc.outfit} ${translate('outfit')}</span>`);
  } else if (choice.bodyKitCount) {
    parts.push(`<span>${choice.bodyKitCount} ${translate('body kits')}</span>`);
  }
  return parts.length ? `<div class="ns-preview-meta">${parts.join('')}</div>` : '';
}

// Match in-game behavior: Skin tone colors the body while the face keeps its own shade so users can match the neck seam.
// Also guard by height relative to SKEL_Head because NPC .glb mesh/material names are often hashed hex IDs.
// ViceLab: a tone goes on the body's skin only (never the clothes, teeth or the head), and in place of the colour the
// texture has, not on top of it: the material's colour is wanted ÷ had (linear), so any body shows the same for a tone.
// Wanted: the character's own body colour, moved from their own tone to the one picked (both from the game's table)
const SKIN_BODY = /shader00_210fbc6a/, SKIN_MOUTH = /^(d4688e960ba957d6|71d9c2337096a066)\//;
const OWN_SKIN = {lucia: {seen: '#95745F', tone: '#D7AE8F'}, jason: {seen: '#A87C6A', tone: '#E6BDA0'}};
const texColours = new WeakMap();
function textureColour(image) {                             // the median skin-like pixel, '#rrggbb' or ''
  if (!image) return '';
  if (!texColours.has(image)) {
    let hex = '';
    try {
      const ctx = new OffscreenCanvas(64, 64).getContext('2d', {willReadFrequently: true});
      ctx.drawImage(image, 0, 0, 64, 64);
      const d = ctx.getImageData(0, 0, 64, 64).data, px = [];
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (d[i + 3] > 200 && r > 40 && r > g && g >= b - 8 && r - b > 12 && r - b < 130) px.push([r, g, b]);
      }
      if (px.length > 100) hex = '#' + [0, 1, 2].map(c => px.map(p => p[c]).sort((x, y) => x - y)[px.length >> 1].toString(16).padStart(2, '0')).join('');
    } catch { /* an image the canvas can't read: left as it is */ }
    texColours.set(image, hex);
  }
  return texColours.get(image);
}
function applySkinTone(v, hex, who) {
  const root = v?.base?.root;
  if (!root?.traverse) return;
  const own = OWN_SKIN[who] || OWN_SKIN.lucia, clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '';
  root.traverse(o => {
    if (!o?.isMesh || !o.material) return;
    for (const m of [].concat(o.material)) {
      const name = String(m?.name || '');
      if (!m?.color?.clone || !SKIN_BODY.test(name) || SKIN_MOUTH.test(name)) continue;
      const base = m.userData.vlBase ||= {r: m.color.r, g: m.color.g, b: m.color.b};
      let {r, g, b} = base;
      // an untextured body already carries a skin colour as its own (body-preview.js matchFlatSkin)
      const has = clean && (m.map ? textureColour(m.map.image) : '#' + m.color.clone().setRGB(r, g, b).getHexString());
      if (clean && has) {
        const lin = h => m.color.clone().setStyle(h), to = lin(clean), tone = lin(own.tone), seen = lin(own.seen), had = lin(has);
        const k = c => seen[c] * to[c] / tone[c] / Math.max(had[c], 0.001);
        [r, g, b] = m.map ? [k('r'), k('g'), k('b')] : [seen.r * to.r / tone.r, seen.g * to.g / tone.g, seen.b * to.b / tone.b];
      }
      m.color.setRGB(r, g, b);
      m.needsUpdate = true;
    }
  });
}

function applyCameraView(v, cam, baseLimits) {
  if (!v) return;
  if (cam === 'face') {
    applyFaceFraming(v, baseLimits);
    return;
  }
  restoreCameraLimits(v, baseLimits);
  if (cam === 'three-quarter') {
    v.preset?.('front');
    const t = v.controls?.target, p = v.camera?.position;
    if (t && p) {
      const dist = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
      const nx = 0.42, ny = 0.06, nz = 1, len = Math.hypot(nx, ny, nz);
      p.set(t.x + (nx / len) * dist, t.y + (ny / len) * dist, t.z + (nz / len) * dist);
      v.controls?.update?.();
    }
    return;
  }
  v.preset?.(cam);
}

// ViceLab: one still of a look's face for the cards' bigger picture (face-live.js): the models, hair and lights of the
// face view above, a step further back, drawn in a viewer of the caller's
export async function faceShot({viewer: v, mod, body, base, model, who, id, assets}) {
  if (v.scene) v.scene.background = null;
  v.renderer?.setClearColor?.(0x000000, 0);
  v.setTier?.('hd');
  await body.dress(v, base, {who, model: id, resolved: {...base, ...model, poses: base.poses || {}}, pieces: [], bodyOnly: true,
    assets, tier: x => bestTier(x, true), signal: new AbortController().signal, disposeTree: mod.disposeTree});
  body.frameBody(v);
  applyLightPreset(v, FACE_LIGHT);
  applyFaceFraming(v);
  const t = v.controls?.target, p = v.camera?.position;
  if (t && p) { p.set(t.x + (p.x - t.x) * 0.66, t.y + (p.y - t.y) * 0.66, t.z + (p.z - t.z) * 0.66); v.controls?.update?.(); }
  v.draw();                                             // and read at once: the canvas keeps a frame only until then
  return v.renderer.domElement.toDataURL('image/png');
}

export function create({loadViewer, loadBody, loadIndex, loadStances, resolve, escape, translate = s => s} = {}) {
  let root = null, viewer = null, ctl = null, hdCtl = null, key = '', serial = 0, poseApply = null, currentShape = {}, currentTone = '', currentWho = 'lucia';
  let baseLights = null, baseCamLimits = null, hdLoaded = false, activeCam = 'three-quarter', armsDown = true, stances = null;
  let stageLight = 'dark', spinning = false, appliedToneKey = null, poseRaf = 0;
  // ViceLab: the Wardrobe's idle animation (breathing, a weight shift, small head and arm moves; no blink, the models
  // have no eyelid bones) over the standing pose. Still with reduced motion or a software graphics driver
  let idleLib = null, idleRig = null, idleBase = null, idleClock = 0, idlePrev = 0, idleDrawn = 0, idleAmp = 0;
  const idleLoad = () => (idleLib ||= Promise.all([import('./wardrobe/viewer-idle.js?vl=1'), import('three')])
    .then(([I, THREE]) => { idleLib = {I, THREE}; viewer?.wake?.(); })
    .catch(() => { idleLib = null; }));
  const idleReset = () => { idleRig?.forget(); idleBase = null; };      // the bones were posed afresh
  const idleTick = now => {
    const v = viewer;
    if (!idleLib?.I || !v?.base || v.software || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const {I, THREE} = idleLib;
    const dt = idlePrev ? Math.min(I.IDLE.maxStepMs, Math.max(0, now - idlePrev)) : 0;
    idlePrev = now;
    idleAmp = Math.min(1, idleAmp + dt / I.IDLE.inMs);
    idleClock += dt / 1000;
    if (idleDrawn && now - idleDrawn < 1000 / I.IDLE.fps.desktop - 2) return true;
    idleDrawn = now;
    if (idleBase !== v.base) {
      idleRig ||= I.createIdle(THREE);
      idleRig.forget();
      const grafted = [];
      for (const sl of v.slots.values()) for (const b of sl.root.userData.sgGrafted || []) grafted.push(b);
      idleRig.bind(v.base, {grafted});
      idleBase = v.base;
      idleAmp = 0;
    }
    idleRig.apply(idleClock, I.ease(idleAmp));
    v.dirty = true;
    return true;
  };
  const pose = () => {
    if (!viewer?.base || !poseApply) return;
    if (typeof requestAnimationFrame !== 'function') { idleReset(); viewer.setPose(poseApply(currentShape)); viewer.render(); return; }
    if (poseRaf) return;
    poseRaf = requestAnimationFrame(() => {
      poseRaf = 0;
      if (viewer?.base && poseApply) { idleReset(); viewer.setPose(poseApply(currentShape)); viewer.render(); }
    });
  };
  const tone = (force = false) => {
    if (!viewer?.base) return;
    if (!force && appliedToneKey === currentTone) return;
    appliedToneKey = currentTone;
    applySkinTone(viewer, currentTone, currentWho);
    viewer.render();
  };
  function dispose() {
    ++serial; if (poseRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(poseRaf); poseRaf = 0;
    ctl?.abort(); hdCtl?.abort(); viewer?.dispose(); root?.remove();
    root = viewer = ctl = hdCtl = poseApply = baseLights = baseCamLimits = null; key = ''; currentShape = {}; currentTone = ''; appliedToneKey = null; hdLoaded = false; activeCam = 'front';
  }
  async function update(slot, choice) {
    if (!slot) { dispose(); return; }
    if (!root) { root = document.createElement('div'); root.className = 'ns-preview-content'; }
    if (root.parentNode !== slot) slot.append(root);
    currentShape = choice.shape || {};
    currentTone = choice.skinTone || '';
    currentWho = choice.who || 'lucia';
    const {shape, skinTone, ...geometry} = choice;
    const next = JSON.stringify(geometry);
    if (next === key) { pose(); tone(); return; }
    key = next;
    appliedToneKey = null;
    const job = ++serial;
    ctl?.abort(); hdCtl?.abort(); viewer?.dispose(); viewer = null; poseApply = null; baseLights = null; baseCamLimits = null; hdLoaded = false;
    const controller = ctl = new AbortController(), signal = controller.signal;
    const E = escape, label = choice.name || choice.who, fKey = faceKeyOf(choice), savedPhoto = getCustomFace(fKey);
    const portraitSrc = savedPhoto || choice.face || '';
    root.innerHTML = `<div class="ns-preview-stage" data-bg="${stageLight}" tabindex="0" aria-label="${E(label)}">
        <div class="ns-preview-canvas"></div>
        ${portraitSrc ? `<img class="ns-preview-portrait" src="${E(portraitSrc)}" alt="${E(label)}">` : ''}
        <div class="ns-preview-custom-face" data-nsp-custom-face${savedPhoto ? '' : ' hidden'}><img data-nsp-custom-face-img src="${savedPhoto ? E(savedPhoto) : ''}" alt="${E(label)}"><span>${translate('In-game face')}</span></div>
        <div class="ns-stage-top">
          <div class="ns-stage-pill" role="toolbar" aria-label="${translate('Stage tools')}">
            <button type="button" class="ns-stage-btn" data-nsp-bg title="${translate('Toggle dark / light backdrop')}" aria-pressed="${stageLight === 'light'}">${stageLight === 'dark' ? '◐' : '◑'}</button>
            <button type="button" class="ns-stage-btn" data-nsp-face-cam title="${translate('Close-up face view')}" aria-pressed="false">◎</button>
            <button type="button" class="ns-stage-btn" data-nsp-zoom="in" aria-label="${translate('Zoom in')}" title="${translate('Zoom in')}">+</button>
            <button type="button" class="ns-stage-btn" data-nsp-zoom="out" aria-label="${translate('Zoom out')}" title="${translate('Zoom out')}">−</button>
            ${fKey ? `<button type="button" class="ns-stage-btn" data-nsp-face-add title="${translate(savedPhoto ? 'Replace face photo' : 'Attach face photo')}">📷</button><input type="file" accept="image/*" data-nsp-face-input hidden>` : ''}
          </div>
          <span class="ns-stage-name" title="${E(label)}">${E(label)}</span>
        </div>
        <div class="ns-stage-bar" role="toolbar" aria-label="${translate('Camera controls')}">
          <select class="ns-stage-select" data-nsp-cam-select aria-label="${translate('Camera angle')}">
            <option value="three-quarter" selected>${translate('Three-quarter')}</option>
            <option value="front">${translate('Full body')}</option>
            <option value="face">${translate('Face')}</option>
            <option value="back">${translate('Back')}</option>
          </select>
          <span class="ns-stage-sep" aria-hidden="true"></span>
          <button type="button" class="ns-stage-btn" data-nsp-spin aria-pressed="${spinning}" title="${translate('Turntable spin')}">↻</button>
          <button type="button" class="ns-stage-btn" data-nsp-pose aria-pressed="${armsDown}" title="${translate('Standing pose / Arms out')}">웃</button>
          <button type="button" class="ns-stage-btn" data-nsp-reset title="${translate('Reset view')}">⟲</button>
        </div>
      </div>
      <div class="ns-preview-controls" hidden><button type="button" data-nsp-camera="front">${translate('Full body')}</button><button type="button" data-nsp-camera="face">${translate('Face')}</button><button type="button" data-nsp-camera="back">${translate('Back')}</button></div>
      <p class="ns-preview-status" role="status">${translate('Loading the 3D preview…')}</p>`;
    const say = text => { if (job === serial) root.querySelector('[role="status"]').textContent = translate(text); };
    const syncCustomFace = dataUrl => {
      const card = root.querySelector('[data-nsp-custom-face]'), img = root.querySelector('[data-nsp-custom-face-img]');
      const add = root.querySelector('[data-nsp-face-add]'), rm = root.querySelector('[data-nsp-face-remove]');
      if (card) card.hidden = !dataUrl;
      if (img) img.src = dataUrl || '';
      if (add) add.textContent = translate(dataUrl ? 'Replace face photo' : 'Attach face photo');
      if (rm) rm.hidden = !dataUrl;
      const p = root.querySelector('.ns-preview-portrait');
      if (p && dataUrl) p.src = dataUrl;
    };
    const faceInput = root.querySelector('[data-nsp-face-input]');
    root.querySelector('[data-nsp-face-add]')?.addEventListener?.('click', () => faceInput?.click?.());
    faceInput?.addEventListener?.('change', async () => {
      const file = faceInput.files?.[0];
      faceInput.value = '';
      if (!file) return;
      try {
        const dataUrl = await readResizedImage(file);
        if (setCustomFace(fKey, dataUrl)) { syncCustomFace(dataUrl); say('In-game face photo attached and saved locally.'); }
        else say('Could not save photo in browser storage.');
      } catch { say('Could not read the selected image file.'); }
    });
    root.querySelector('[data-nsp-face-remove]')?.addEventListener?.('click', () => {
      removeCustomFace(fKey);
      syncCustomFace('');
      say('Custom face photo removed.');
    });
    const markCam = cam => {
      activeCam = cam;
      const sel = root.querySelector('[data-nsp-cam-select]');
      if (sel) sel.value = cam;
      root.querySelector('[data-nsp-face-cam]')?.setAttribute?.('aria-pressed', String(cam === 'face'));
      root.querySelectorAll('[data-nsp-camera]').forEach(btn => btn.setAttribute?.('aria-pressed', String(btn.dataset.nspCamera === cam)));
    };
    const stageEl = root.querySelector('.ns-preview-stage');
    const bgBtn = root.querySelector('[data-nsp-bg]');
    bgBtn?.addEventListener?.('click', () => {
      stageLight = stageLight === 'dark' ? 'light' : 'dark';
      if (stageEl) stageEl.dataset.bg = stageLight;
      bgBtn.setAttribute?.('aria-pressed', String(stageLight === 'light'));
      bgBtn.textContent = stageLight === 'dark' ? '◐' : '◑';
    });
    const spinBtn = root.querySelector('[data-nsp-spin]');
    spinBtn?.addEventListener?.('click', () => {
      spinning = !spinning;
      spinBtn.setAttribute?.('aria-pressed', String(spinning));
      viewer?.setSpin?.(spinning);
    });
    const camSel = root.querySelector('[data-nsp-cam-select]');
    camSel?.addEventListener?.('change', () => {
      const cam = camSel.value;
      markCam(cam);
      if (!viewer) return;
      if (cam === 'face') void enhanceFace();
      else { applyLightPreset(viewer, baseLights); applyCameraView(viewer, cam, baseCamLimits); viewer.render(); }
    });
    root.querySelector('[data-nsp-face-cam]')?.addEventListener?.('click', () => {
      const next = activeCam === 'face' ? 'three-quarter' : 'face';
      markCam(next);
      if (!viewer) return;
      if (next === 'face') void enhanceFace();
      else { applyLightPreset(viewer, baseLights); applyCameraView(viewer, next, baseCamLimits); viewer.render(); }
    });
    root.querySelector('[data-nsp-reset]')?.addEventListener?.('click', () => {
      markCam('three-quarter');
      if (!viewer) return;
      applyLightPreset(viewer, baseLights);
      applyCameraView(viewer, 'three-quarter', baseCamLimits);
      viewer.render();
    });
    let activeMod = null, activeBody = null, activeModel = null, activeResolved = null, activePieces = null;
    async function enhanceFace(keepCamera = false) {
      if (!viewer || job !== serial || signal.aborted) return;
      viewer.setTier?.('hd');
      applyLightPreset(viewer, activeCam === 'face' ? FACE_LIGHT : baseLights);
      if (!keepCamera) applyFaceFraming(viewer, baseCamLimits);
      viewer.render();
      if (hdLoaded || !activeBody || !activeMod || !activeResolved) return;
      if (hdCtl?.busy && !hdCtl.signal.aborted) return;   // already on its way
      hdCtl?.abort();
      const hc = hdCtl = new AbortController();
      hc.busy = true;
      const hasHd = hasHigherTier(activeModel);
      say(hasHd ? 'Enhancing face and hair detail (HD)…' : 'Refining hair strands and lighting…');
      try {
        await activeBody.dress(viewer, choice.base, {who: choice.who, model: choice.id || 'own', resolved: activeResolved, pieces: activePieces || [],
          bodyOnly: !activePieces?.length, assets: choice.assets, hairColour: choice.hairColour, strandHair: true, tier: x => bestTier(x, true), signal: hc.signal, disposeTree: activeMod.disposeTree});
        if (hc.signal.aborted || signal.aborted || job !== serial) return;
        hdLoaded = true;
        poseApply = activeBody.bindControls(viewer, choice.base, hc.signal, () => { if (job === serial) pose(); }, activeMod.disposeTree);
        pose();
        applyStance();
        applySkinTone(viewer, currentTone, currentWho);
        activeBody.frameBody(viewer);
        baseCamLimits = snapshotCameraLimits(viewer);
        if (activeCam === 'face') { applyLightPreset(viewer, FACE_LIGHT); applyFaceFraming(viewer, baseCamLimits); }
        else { applyLightPreset(viewer, baseLights); applyCameraView(viewer, activeCam, baseCamLimits); }
        viewer.render();
        say(hasHd
          ? 'Enhanced face preview · HD head and refined hair strands applied with portrait lighting.'
          : 'Enhanced face preview · refined desktop hair strands and portrait lighting applied. No separate HD texture exists for this model.');
      } catch {
        if (!hc.signal.aborted && !signal.aborted && job === serial) {
          say('Enhanced face preview · portrait lighting applied. Higher-resolution face files could not load.');
        }
      } finally { hc.busy = false; }
    }
    root.querySelectorAll('[data-nsp-camera]').forEach(b => b.addEventListener('click', () => {
      const cam = b.dataset.nspCamera;
      markCam(cam);
      if (!viewer) return;
      if (cam === 'face') {
        void enhanceFace();
      } else {
        restoreCameraLimits(viewer, baseCamLimits);
        applyLightPreset(viewer, baseLights);
        viewer.preset(cam);
        viewer.render();
      }
    }));
    const applyStance = () => {
      if (!viewer?.setStance || !viewer?.base) return;
      const st = armsDown ? stances?.[choice.who]?.idle || null : null;
      idleReset();
      viewer.setStance(st, false);
      if (poseApply) viewer.setPose(poseApply(currentShape));
      applySkinTone(viewer, currentTone, currentWho);
      if (activeCam === 'face') applyFaceFraming(viewer, baseCamLimits);
      viewer.render();
    };
    const poseBtn = root.querySelector('[data-nsp-pose]');
    poseBtn?.addEventListener?.('click', async () => {
      armsDown = !armsDown;
      poseBtn.setAttribute?.('aria-pressed', String(armsDown));
      poseBtn.textContent = translate(armsDown ? 'Arms out' : 'Arms down');
      if (armsDown && !stances && loadStances) {
        try { const mod = await loadStances(); stances = mod?.STANCES || mod?.default || null; } catch { /* ignore */ }
      }
      if (job !== serial || !viewer) return;
      applyStance();
    });
    root.querySelectorAll('[data-nsp-zoom]').forEach(b => b.addEventListener('click', () => {
      if (!viewer) return;
      viewer.zoom?.(b.dataset.nspZoom === 'in' ? 0.72 : 1.35);
      viewer.render();
    }));
    try {
      if (choice.problem) { say(choice.problem); root.querySelector('.ns-preview-controls').hidden = true; return; }
      const index = await loadIndex(signal);
      if (signal.aborted || job !== serial) return;
      // ViceLab: choice.mix names the looks the body, the face and the hair come from, when they differ
      const part = spec => {
        if (!spec) return null;
        const m = spec.id === 'own' ? choice.base : resolve(index, {...choice, ...spec, own: false, hash: '', problem: ''});
        return m?.base?.web ? m : null;
      };
      const mixBody = part(choice.mix?.body), mixFace = part(choice.mix?.face), mixHair = part(choice.mix?.hair);
      const matched = mixBody || resolve(index, choice);
      const useFallbackBody = !matched?.base?.web && (choice.codePreview || choice.codeModel) && !!choice.base?.base?.web;
      const model = matched?.base?.web ? matched : (useFallbackBody ? choice.base : null);
      if (!model?.base?.web) {
        say(choice.codePreview || choice.codeModel ? 'Code read successfully, but no matching 3D appearance is available. This code has not been saved.' : 'No matching 3D asset. The selected character’s portrait is shown when available.');
        root.querySelector('.ns-preview-controls').hidden = true;
        return;
      }
      const [mod, body] = await Promise.all([loadViewer(), loadBody()]);
      if (signal.aborted || job !== serial) return;
      activeMod = mod; activeBody = body; activeModel = model;
      const v = viewer = new mod.Viewer(root.querySelector('.ns-preview-canvas'), {quality: 'web', backdrop: null, backdropAuto: false, backdropButton: false, onDemand: true, onTick: idleTick, view: [0.22, 0.04, 1]});
      void idleLoad();
      if (v.scene) v.scene.background = null;
      v.renderer?.setClearColor?.(0x000000, 0);
      baseLights = snapshotLights(v);
      // ViceLab: every model, the character's own too, wears the plain clothes the cards' figures wear, untinted
      // (white). A look's model is also open under the chest (clothes cover it in the game)
      const plain = (choice.fallback || []).filter(g => g?.src?.web).map(({tint: _t, ...g}) => g);
      const pieces = activePieces = plain.length >= 2 ? plain : [];
      const resolved = activeResolved = {...choice.base, ...model, poses: choice.base?.poses || {}};
      if (mixFace && mixFace.base.web.url !== model.base.web.url) resolved.head = mixFace.base;
      if (mixHair) { resolved.hair = mixHair.hair; resolved.scalp = mixHair === choice.base ? choice.base.scalp : null; }
      // ViceLab: real 3D Brows & Lashes preview from the picked donor NPC model hash (ns-facebit)
      const findDonorByModel = models => {
        if (!Array.isArray(models) || !models.length || !index?.[choice.who]) return null;
        const pool = Object.values(index[choice.who]);
        for (const mh of models) {
          const key = String(mh || '').toLowerCase().replace(/^0x/, '');
          const hit = pool.find(e => e?.hair && (String(e.id || '').toLowerCase() === key || String(e.model || '').toLowerCase().includes(key)));
          if (hit?.hair) return hit.hair;
        }
        return null;
      };
      resolved.browsHair = findDonorByModel(choice.browsModels);
      resolved.lashesHair = findDonorByModel(choice.lashesModels);
      await body.dress(v, choice.base, {who: choice.who, model: choice.id || 'own', resolved, pieces,
        bodyOnly: !pieces.length, assets: choice.assets, hairColour: choice.hairColour, strandHair: true, tier: x => bestTier(x, false), signal, disposeTree: mod.disposeTree});
      if (signal.aborted || job !== serial) return;
      poseApply = body.bindControls(v, choice.base, signal, () => { if (job === serial) pose(); }, mod.disposeTree);
      pose();
      if (armsDown && !stances && loadStances) {
        try { const modSt = await loadStances(); stances = modSt?.STANCES || modSt?.default || null; } catch { /* ignore */ }
      }
      applyStance();
      applySkinTone(v, currentTone, currentWho);
      body.frameBody(v);
      baseCamLimits = snapshotCameraLimits(v);
      markCam(activeCam);
      applyCameraView(v, activeCam, baseCamLimits);
      if (activeCam === 'face') applyLightPreset(v, FACE_LIGHT);
      if (spinning) v.setSpin?.(true);
      v.render();
      const portrait = root.querySelector('.ns-preview-portrait'); if (portrait) portrait.hidden = true;
      say(useFallbackBody
        ? 'No 3D face/hair file for this NPC · showing base 3D body with code proportions. Attach an in-game face photo below to see the face.'
        : (choice.codePreview || choice.codeModel ? 'Model asset preview · body controls from the code are applied where supported.' : 'Body-only 3D preview · proportions applied directly to the body. In-game rendering may differ.'));
      void enhanceFace(true);   // HD is the default: it loads by itself once the first body is on screen
    } catch (e) {
      if (!signal.aborted && job === serial) {
        viewer?.dispose(); viewer = null;
        say('3D preview unavailable. The portrait is shown when available.');
        root.querySelector('.ns-preview-controls').hidden = true;
      }
    }
  }
  // ViceLab: synchronous same-tick 3D snapshot (tight tilted 3/4 head+hair only, restores user's camera with zero flicker)
  globalThis.__vlSnap3D = ({size = 128, head = true, tilt = true} = {}) => {
    try {
      if (!viewer?.renderer?.domElement || !viewer.draw) return '';
      const cam = viewer.camera, ctrl = viewer.controls;
      const savedPos = cam?.position ? [cam.position.x, cam.position.y, cam.position.z] : null;
      const savedTgt = ctrl?.target ? [ctrl.target.x, ctrl.target.y, ctrl.target.z] : null;
      const savedMin = ctrl?.minDistance, savedNear = cam?.near;
      if (head && tilt && cam && ctrl) {
        viewer.preset?.('face');
        const t = ctrl.target, p = cam.position;
        const dist = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
        if (dist > 0) {
          t.y += 0.028;
          // Tighter 3/4 head+hair portrait zoom (v57)
          const nd = Math.max(dist * 0.96, 0.28);
          const nx = 0.46, ny = 0.12, nz = 0.88, len = Math.hypot(nx, ny, nz);
          ctrl.minDistance = Math.min(ctrl.minDistance || nd, nd * 0.5);
          cam.near = 0.005;
          cam.updateProjectionMatrix?.();
          p.set(t.x + (nx / len) * nd, t.y + (ny / len) * nd, t.z + (nz / len) * nd);
          ctrl.update?.();
        }
      }
      viewer.draw();
      const canvas = viewer.renderer.domElement;
      if (!canvas.width || !canvas.height) return '';
      const out = document.createElement('canvas');
      out.width = size; out.height = size;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#0f1420';
      ctx.fillRect(0, 0, size, size);
      if (head) {
        const crop = Math.min(canvas.width, canvas.height) * (tilt ? 0.82 : 0.72);
        const sx = (canvas.width - crop) / 2;
        const sy = Math.max(0, (canvas.height - crop) * (tilt ? 0.41 : 0.16));
        ctx.drawImage(canvas, sx, sy, crop, crop, 0, 0, size, size);
      } else {
        const scale = Math.max(size / canvas.width, size / canvas.height);
        const w = canvas.width * scale, h = canvas.height * scale;
        ctx.drawImage(canvas, (size - w) / 2, (size - h) * 0.12, w, h);
      }
      const url = out.toDataURL('image/jpeg', 0.72);
      // Restore user's exact camera right away so the live preview doesn't jump
      if (savedPos && savedTgt && cam && ctrl) {
        cam.position.set(savedPos[0], savedPos[1], savedPos[2]);
        ctrl.target.set(savedTgt[0], savedTgt[1], savedTgt[2]);
        if (savedMin != null) ctrl.minDistance = savedMin;
        if (savedNear != null) { cam.near = savedNear; cam.updateProjectionMatrix?.(); }
        ctrl.update?.();
        viewer.draw();
      }
      return url && url.length > 1500 ? url : '';
    } catch { return ''; }
  };
  return {update, dispose};
}
