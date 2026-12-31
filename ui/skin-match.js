// ViceLab: whether the face's skin colour matches the body's, for the looks picked under "What to change".
// The colours are measured from the textures of the preview models (the head material of the face's look, the body
// materials of the body's look), so they are an estimate, not what the game draws. app.js puts an empty
// [data-skin-match] box in the panel; this fills it.
(() => {
  const HEAD = /shader00_379efcef/, BODY = /shader00_210fbc6a/;
  const MOUTH = /^(d4688e960ba957d6|71d9c2337096a066)\//;   // teeth and tongue share the body's shader
  const SAME = 6, NEAR = 8;                                 // CIE76 distance: <= SAME matches, <= NEAR is slight
  const done = new Map(), files = new Map();
  let assets = null, index = null, manifest = null;

  const json = async url => { const r = await fetch(url, {credentials: 'omit'}); if (!r.ok) throw new Error(r.status); return r.json(); };
  const once = (held, load) => held || load().catch(e => { assets = index = manifest = null; throw e; });
  const base = () => assets = once(assets, async () => {
    const r = await fetch('/api/models3d'); const j = r.ok ? await r.json() : null;
    return j?.assets?.base || new URL('/assets3d/', location.href).href;
  });
  const getIndex = () => index = once(index, async () => json(new URL('npc/index.json', await base())));
  const getManifest = () => manifest = once(manifest, async () => json(new URL('manifest.json', await base())));

  async function glb(file) {
    const r = await fetch(new URL(file, await base()), {credentials: 'omit'});
    if (!r.ok) throw new Error(r.status);
    const buf = await r.arrayBuffer(), len = new DataView(buf).getUint32(12, true);
    return {buf, bin: 28 + len, doc: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)))};
  }

  // skin-like pixels of one texture; of a head texture only the middle, where the face is (hair surrounds it)
  async function pixels({buf, bin, doc}, material, head, out) {
    const t = material.pbrMetallicRoughness?.baseColorTexture?.index;
    if (t == null) return;
    const tex = doc.textures[t], image = doc.images[tex.extensions?.EXT_texture_webp?.source ?? tex.source];
    const view = doc.bufferViews[image.bufferView];
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(buf, bin + (view.byteOffset || 0), view.byteLength)], {type: image.mimeType}));
    const canvas = new OffscreenCanvas(128, 128), ctx = canvas.getContext('2d', {willReadFrequently: true});
    const [x, y, w, h] = head ? [0.3, 0.2, 0.4, 0.5] : [0, 0, 1, 1];
    ctx.drawImage(bitmap, x * bitmap.width, y * bitmap.height, w * bitmap.width, h * bitmap.height, 0, 0, 128, 128);
    bitmap.close();
    const d = ctx.getImageData(0, 0, 128, 128).data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (d[i + 3] > 200 && r > 40 && r > g && g >= b - 8 && r - b > 12 && r - b < 130) out.push([r, g, b]);
    }
  }

  // {head: '#RRGGBB' | null, body: '#RRGGBB' | null, hasBody} of one model file (hasBody with no body colour: untextured)
  function colours(file) {
    if (!files.has(file)) {
      const run = (async () => {
        const model = await glb(file), head = [], body = [];
        let hasBody = false;
        for (const m of model.doc.materials || []) {
          const name = String(m.name || '');
          if (HEAD.test(name)) await pixels(model, m, true, head);
          else if (BODY.test(name) && !MOUTH.test(name)) { hasBody = true; await pixels(model, m, false, body); }
        }
        const median = list => list.length < 500 ? null : '#' + [0, 1, 2].map(c => list.map(p => p[c]).sort((a, b) => a - b)[list.length >> 1]
          .toString(16).padStart(2, '0')).join('').toUpperCase();
        return {head: median(head), body: median(body), hasBody};
      })();
      run.catch(() => files.delete(file));
      files.set(file, run);
    }
    return files.get(file);
  }

  let names = null;                                          // looks whose model is filed under another id
  const getNames = () => names ||= json('lookmodels.json').catch(() => ({}));
  async function part(who, id, side) {
    const own = async () => (await colours((await getManifest()).characters[who].base.file))[side];
    if (id === 'own') return own();
    const filed = (await getIndex()).looks?.[who];
    const file = (filed?.[id]?.base || filed?.[(await getNames())[who]?.[id]]?.base)?.file;
    if (!file) return null;
    const got = await colours(file);
    // a model with no body at all keeps the character's; one whose body has no texture: its colour isn't known
    return got[side] || (side === 'body' && !got.hasBody ? own() : null);
  }

  const lab = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = f(r * 0.2126 + g * 0.7152 + b * 0.0722),
      z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const distance = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

  const chip = hex => `<span class="skin-chip"><span class="skin-dot" style="background:${hex}"></span><code>${hex}</code></span>`;
  const rate = (face, body) => {
    if (!body) return '<span class="skin-rate">—</span>';
    const d = distance(face, body);
    const [state, word] = d <= SAME ? ['ok', 'Match'] : d <= NEAR ? ['near', 'Slightly different'] : ['off', 'Clearly different'];
    return `<span class="skin-rate"><span class="skin-verdict is-${state}">${word}</span><code>ΔE ${d.toFixed(1)}</code></span>`;
  };
  // a part's cell: the name of the look it comes from, over its skin colour (hair has none)
  const text = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const from = name => !name ? '<b class="skin-from">Own look</b>' : name === 'mixed' ? '<b class="skin-from">A mix of looks</b>'
    : `<b class="skin-from" data-no-i18n>${text(name)}</b>`;
  const cell = (name, hex, moved) => `<span class="skin-cell${moved ? ' is-changed' : ''}">${from(name)}${hex ? chip(hex) : hex === null ? '<span>No body colour</span>' : ''}</span>`;
  const row = (title, look, moved = {}) => `<span class="skin-title">${title}</span>${cell(look.from.face, look.face, moved.face)}${cell(look.from.hair, undefined, moved.hair)}`
    + `${cell(look.from.body, look.body, moved.body)}${rate(look.face, look.body)}`;
  // one row when saving changes nothing; else the two, with what changes marked in the second
  function markup(now, next, toned, unpicked, mixed, none) {
    const moved = {face: now.face !== next.face || now.from.face !== next.from.face, hair: now.from.hair !== next.from.hair,
      body: now.body !== next.body || now.from.body !== next.from.body};
    const differs = moved.face || moved.hair || moved.body;
    return `<div class="skin-match-head"><strong>Skin colour</strong></div>`
      + `<div class="skin-grid"><span></span><span class="skin-col">Face</span><span class="skin-col">Hair</span><span class="skin-col">Body</span><span></span>`
      + row('Saved now', now) + (differs ? row('After saving', next, moved) : '') + `</div>`
      + (differs || none ? '' : `<p class="note vl-keep">Saving now changes none of these.</p>`)
      + (unpicked && differs ? `<p class="note skin-changed vl-keep">No look is picked. Saving now brings back the look in the downloaded save.</p>` : '')
      + (mixed ? `<p class="note skin-changed">Face and body come from different looks. In the game the skin tone may follow the face, not the body colour shown here.</p>` : '')
      + `<p class="note">An estimate from the preview models. Not confirmed on a PS5.</p>`
      + (toned ? `<p class="note">The chosen skin tone is not included in this check.</p>` : '');
  }

  const look = async (who, face, body) => {
    const [f, b] = [await part(who, face, 'head'), await part(who, body, 'body')];
    return f ? {face: f, body: b} : null;
  };

  async function fill(box) {
    box.dataset.done = '1';
    const d = box.dataset;
    const from = now => Object.fromEntries(['face', 'hair', 'body'].map(g => [g, d[(now ? 'nowFrom' : 'from') + g[0].toUpperCase() + g.slice(1)] || '']));
    const key = [d.who, d.face, d.body, d.toned, d.nowFace, d.nowBody, d.nowToned, d.unpicked, d.none, ...Object.values(from(false)), ...Object.values(from(true))].join('|');
    let got = done.get(key);
    if (got == null) {
      try {
        const next = await look(d.who, d.face, d.body), now = await look(d.who, d.nowFace || d.face, d.nowBody || d.body);
        got = next && now ? {html: markup({...now, from: from(true)}, {...next, from: from(false)}, d.toned === '1' || d.nowToned === '1', d.unpicked === '1', d.body !== 'own' && d.body !== d.face, d.none === '1'), face: next.face, body: next.body} : {html: ''};
        done.set(key, got);
      } catch { return; }                                    // no models (offline): say nothing
    }
    if (!got.html || !box.isConnected) return;
    box.innerHTML = got.html;
    box.dataset.bodyHex = got.body || '';
    box.dataset.faceHex = got.face;
    box.hidden = false;
    document.querySelectorAll('.skin-card').forEach(paint);
    pair();
    if (target?.who !== d.who || target.body !== got.body || target.face !== got.face) { target = {who: d.who, face: got.face, body: got.body}; changed(); }
  }

  // each character's card: its face colour (facecolours.json) against the body in the box above ("After saving", else
  // "Saved now"), and the colour of its body, if it has one (bodycolours.json), against the face there. The "Face
  // matching" and "Body matching" filters ask the same (SGSkinMatch, app.js nsMatch). tools/gen_*colours.py
  let faces = null, bodies = {}, target = null;
  const changed = () => document.dispatchEvent(new Event('vicelab:skin'));
  const read = file => fetch(file).then(r => r.ok ? r.json() : null).catch(() => null);
  Promise.all([read('facecolours.json'), read('bodycolours.json')]).then(([f, b]) => { faces = f; bodies = b || {}; if (f) { scan(); changed(); } });
  // Skin tone (app.js nsToneHtml): the face's colour beside the body's, over the dots. With a tone picked or saved the
  // body's is what the preview paints for it (npc-preview.js): the own body moved from the own tone to that one
  const OWN_SKIN = {lucia: {seen: '#95745F', tone: '#D7AE8F'}, jason: {seen: '#A87C6A', tone: '#E6BDA0'}};
  const linear = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const srgb = list => '#' + list.map(v => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
    .toString(16).padStart(2, '0')).join('').toUpperCase();
  function pair() {
    const line = document.querySelector('.ns-tone-pair'), box = document.querySelector('[data-skin-match][data-face-hex]');
    if (!line || !box) return;
    const own = OWN_SKIN[line.dataset.who] || OWN_SKIN.lucia, face = box.dataset.faceHex;
    const tone = line.dataset.tone, body = tone ? toned(own, tone) : box.dataset.bodyHex;
    const out = `<span>Face</span>${chip(face)}<span>Body</span>${body ? chip(body) : '<span>No body colour</span>'}${body ? rate(face, body) : ''}`;
    if (line.dataset.shown !== out) {
      line.dataset.shown = out;
      line.innerHTML = out;
      line.hidden = false;
    }
    closest(line.parentNode, own, face);
  }
  const toned = (own, tone) => { const [seen, to, from] = [own.seen, tone, own.tone].map(linear); return srgb(seen.map((v, i) => v * to[i] / from[i])); };
  // the tones closest to the face by ΔE, as squares. Each stands for its own square further down (the same data-*, so
  // the app's click does the same)
  const CLOSEST = 7;
  function closest(panel, own, face) {
    const row = panel.querySelector('.ns-tone-near');
    if (!row) return;
    const list = [...panel.querySelectorAll('.ns-tone')].map(b => [distance(face, toned(own, b.dataset.hex)), b.dataset.hex, b]);
    const top = list.sort((a, b) => a[0] - b[0]).slice(0, CLOSEST);
    const key = top.map(([d, hex, b]) => [hex, d.toFixed(1), b.dataset.kit, b.getAttribute('aria-pressed')].join()).join('|');
    if (row.dataset.shown === key) return;
    row.dataset.shown = key;
    row.hidden = !top.length;
    if (row.previousElementSibling?.matches('.ns-near-h')) row.previousElementSibling.hidden = !top.length;
    row.replaceChildren(...top.map(([d, hex, source]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ns-near';
      for (const [k, v] of Object.entries(source.dataset)) if (k !== 'hex') b.dataset[k] = v;
      b.disabled = source.disabled;
      b.setAttribute('aria-pressed', source.getAttribute('aria-pressed') || 'false');
      b.setAttribute('aria-label', `${hex} ΔE ${d.toFixed(1)}`);
      b.innerHTML = `<span class="ns-near-sq" style="background:${hex}"></span><code>${hex}</code><small>ΔE ${d.toFixed(1)}</small>`;
      return b;
    }));
  }
  window.SGSkinMatch = (id, side) => {
    const mine = target && (side === 'body' ? bodies : faces)?.[target.who]?.[id];
    const other = mine && (side === 'body' ? target.face : target.body);
    return !!other && distance(mine, other) <= SAME;
  };
  function paint(tag) {
    const hex = tag.dataset.hex, mine = tag.dataset.body, box = document.querySelector('[data-skin-match][data-body-hex]');
    const apart = (a, b, what) => {
      if (!b) return '<span></span>';
      const d = distance(a, b), state = d <= SAME ? 'ok' : d <= NEAR ? 'near' : 'off';
      return `<span class="skin-de is-${state}" title="${what}">ΔE ${d.toFixed(1)}</span>`;
    };
    let out = `<span>Face</span>${chip(hex)}${apart(hex, box?.dataset.bodyHex, 'This face against the body above')}`;
    if (mine) out += `<span>Body</span>${chip(mine)}${apart(mine, box?.dataset.faceHex, 'This body against the face above')}`;
    if (tag.dataset.shown !== out) { tag.dataset.shown = out; tag.innerHTML = out; }
  }
  function tagCard(card) {
    const who = card.querySelector('[data-who]')?.dataset.who, id = card.dataset.nsid, hex = faces?.[who]?.[id];
    const into = card.querySelector('.ns-card-txt');
    if (!into) return;
    card.dataset.skinSeen = '1';
    if (!hex) return;
    const tag = document.createElement('span');
    tag.className = 'skin-card';
    tag.dataset.hex = hex;
    if (bodies[who]?.[id]) tag.dataset.body = bodies[who][id];
    into.appendChild(tag);
    paint(tag);
  }
  const scan = () => {
    document.querySelectorAll('[data-skin-match]:not([data-done])').forEach(fill);
    if (faces) document.querySelectorAll('.ns-card[data-nsid]:not([data-skin-seen])').forEach(tagCard);
    pair();
  };
  new MutationObserver(scan).observe(document.documentElement, {childList: true, subtree: true});
  scan();
})();
