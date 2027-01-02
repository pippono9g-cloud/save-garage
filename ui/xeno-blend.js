(() => {
  const THUMB_BASE = "https://build.xenoking.com/data/thumbs/";
  const state = {
    db: null,
    bodyShapes: null,
    hairMap: null,
    hair3dList: null,
    loadingDb: false,
    gender: "female",
    tab: "faces",
    hairSub: "styles",
    search: "",
    faceFilter: "all",
    hairFilter: "3d",
    page: 1,
    pageSize: 90,
    lastHash: "",
    lastBodyIdx: -1,
    lastAutoWho: "",
    drawerOpen: false,
    current: { face: null, hair: null, hairColour: null, body: null, skinTone: null, brows: null, lashes: null },
  };

  const MY_MODEL_KEY = "vicelab_my_models_v1";
  const MY_MODEL_SLOTS = 5;
  const HAIR3D_THUMBS_KEY = "vicelab_hair3d_thumbs_v5";
  let hairSnapTimer = null;
  let hairBatchRunning = false;
  let hairBatchStop = false;

  function loadHair3dThumbs() {
    try { return JSON.parse(localStorage.getItem(HAIR3D_THUMBS_KEY) || "{}") || {}; } catch { return {}; }
  }
  function saveHair3dThumb(g, kit, dataUrl) {
    if (!dataUrl || dataUrl.length < 1500) return false;
    try {
      const map = loadHair3dThumbs();
      map[`${g}:${kit}`] = dataUrl;
      localStorage.setItem(HAIR3D_THUMBS_KEY, JSON.stringify(map));
      return true;
    } catch {
      return false;
    }
  }
  function captureHeadSquareFrom3D() {
    try {
      if (typeof globalThis.__vlSnap3D === "function") {
        const url = globalThis.__vlSnap3D({ size: 128, head: true, tilt: true });
        if (url && url.length > 1500) return url;
      }
    } catch {}
    return "";
  }
  function applyHairOnlyByNpc(who, npcId) {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.dataset.act = "ns-use";
    trigger.dataset.one = "hair";
    trigger.dataset.who = who;
    trigger.dataset.id = npcId;
    trigger.style.display = "none";
    document.body.appendChild(trigger);
    trigger.click();
    trigger.remove();
  }
  function updateHairCardImg(kit, url) {
    const cardImg = document.querySelector(`#xb-body [data-kit="${kit}"] .xb-thumb img`);
    if (cardImg) {
      cardImg.src = url;
      cardImg.parentElement.classList.remove("broken");
      cardImg.parentElement.classList.add("is-live3d");
    }
  }
  async function runHairBatchCapture(g) {
    if (hairBatchRunning) {
      hairBatchStop = true;
      return;
    }
    const list = state.hair3dList?.[g] || [];
    if (!list.length) return;
    if (typeof globalThis.__vlSnap3D !== "function") {
      showToast("3D preview not ready yet");
      return;
    }
    const who = g === "male" ? "jason" : "lucia";
    const saved = loadHair3dThumbs();
    const todo = list.filter((x) => !saved[`${g}:${x.kit}`]);
    if (!todo.length) {
      showToast(`All ${list.length} 3D hair cards already captured!`);
      return;
    }
    hairBatchRunning = true;
    hairBatchStop = false;
    const btn = document.getElementById("xb-snap-all");
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let done = list.length - todo.length;
    for (const x of todo) {
      if (hairBatchStop || state.gender !== g) break;
      const curBtn = document.getElementById("xb-snap-all");
      if (curBtn) curBtn.textContent = `Stop (${done}/${list.length})`;
      state.lastHash = x.hashId;
      state.current.hair = { npcId: x.npcId, kit: x.kit, hash: x.hashId, label: x.name, hasXenoThumb: x.hasXenoThumb };
      applyHairOnlyByNpc(who, x.npcId);
      // Wait for the 3D hair asset & HD head pass to load cleanly
      await sleep(1700);
      if (hairBatchStop || state.gender !== g) break;
      const url = captureHeadSquareFrom3D();
      if (url) {
        saveHair3dThumb(g, x.kit, url);
        updateHairCardImg(x.kit, url);
        done += 1;
      }
    }
    hairBatchRunning = false;
    hairBatchStop = false;
    const endBtn = document.getElementById("xb-snap-all");
    if (endBtn) endBtn.textContent = done >= list.length ? `All ${list.length} ✓` : `Capture All (${done}/${list.length})`;
    showToast(`Captured ${done}/${list.length} tilted 3D hair cards!`);
  }

  function loadMyModels() {
    try {
      const raw = JSON.parse(localStorage.getItem(MY_MODEL_KEY) || "null");
      const norm = (arr) => {
        const out = Array.isArray(arr) ? arr.slice(0, MY_MODEL_SLOTS) : [];
        while (out.length < MY_MODEL_SLOTS) out.push(null);
        return out;
      };
      return { female: norm(raw?.female), male: norm(raw?.male) };
    } catch {
      return { female: [null, null, null, null, null], male: [null, null, null, null, null] };
    }
  }

  function saveMyModels(data) {
    try {
      localStorage.setItem(MY_MODEL_KEY, JSON.stringify(data));
      return true;
    } catch {
      showToast("Storage full — try deleting an old slot");
      return false;
    }
  }

  function capturePreviewThumb(fallbackUrl) {
    try {
      if (typeof globalThis.__vlSnap3D === "function") {
        const url = globalThis.__vlSnap3D({ size: 180, head: true });
        if (url && url.length > 1500) return url;
      }
    } catch {}
    return fallbackUrl || "";
  }

  function readCurrentModelSnapshot(slotIdx, customName) {
    const g = state.gender;
    const who = g === "male" ? "jason" : "lucia";
    const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

    // Read live slider values
    const sliders = {};
    let sliderCount = 0;
    document.querySelectorAll('.ns-sliders-table .cl-sl input[type="range"]').forEach((inp) => {
      const row = inp.closest(".cl-sl");
      const rawLabel = (row?.querySelector("label")?.textContent || "").trim();
      const details = inp.closest("details.cl-sl-grp");
      const rawGroup = (details?.querySelector("summary.cl-sl-g > span")?.textContent || details?.querySelector("summary")?.textContent || "").trim();
      if (!rawLabel) return;
      sliders[`${rawGroup}:${rawLabel}`] = Number(inp.value);
      sliderCount += 1;
    });

    // Read active hair colour
    const hairCBtn = document.querySelector('#ns-hairc-box button[data-act="ns-haircolour"][aria-pressed="true"], button.ns-hairc[aria-pressed="true"]');
    const hairColour = hairCBtn ? {
      hash: hairCBtn.dataset.kit || hairCBtn.dataset.hash || "",
      tone: hairCBtn.style?.getPropertyValue("--tone") || hairCBtn.getAttribute("style") || "",
      label: hairCBtn.getAttribute("aria-label") || hairCBtn.title || "",
    } : state.current.hairColour;

    // Read active skin tone
    const toneBtn = document.querySelector('#ns-tone-box button.ns-tone[aria-pressed="true"], button[data-act="ns-tone"][aria-pressed="true"]');
    const skinTone = toneBtn ? {
      kit: toneBtn.dataset.kit || "",
      hex: toneBtn.dataset.hex || toneBtn.style?.getPropertyValue("--tone") || "",
    } : state.current.skinTone;

    // Read active brows & lashes
    const pressedBits = Array.from(document.querySelectorAll('#ns-bits-box button.ns-bit[aria-pressed="true"], button[data-act="ns-facebit"][aria-pressed="true"]'));
    let brows = state.current.brows;
    let lashes = state.current.lashes;
    for (const b of pressedBits) {
      const part = (b.dataset.part || b.dataset.kind || "").toLowerCase();
      const id = b.dataset.kit || b.dataset.hash || b.dataset.id || "";
      if (!id) continue;
      if (part.includes("lash")) lashes = { part: b.dataset.part || "lashes", id };
      else brows = { part: b.dataset.part || "brows", id };
    }

    const face = state.current.face ? { ...state.current.face } : null;
    const hair = state.current.hair ? { ...state.current.hair } : null;
    const fallbackThumb = face?.hash ? `${THUMB_BASE}${face.hash}.webp`
      : hair?.hasXenoThumb && hair?.hash ? `${THUMB_BASE}${hair.hash}.webp`
      : hair?.npcId ? `https://savegarage.dev/assets3d/thumbs/npc/${hair.npcId}.webp` : "";

    return {
      name: (customName || "").trim() || `${g === "male" ? "Male" : "Female"} Model ${slotIdx + 1}`,
      gender: g,
      who,
      savedAt: Date.now(),
      thumb: capturePreviewThumb(fallbackThumb),
      face,
      hair,
      hairColour,
      skinTone,
      brows,
      lashes,
      bodyLabel: state.current.body?.label || (state.lastBodyIdx > 0 ? `Body #${state.lastBodyIdx}` : ""),
      sliders,
      sliderCount,
    };
  }

  function applySavedModel(model) {
    if (!model) return;
    const keepY = window.scrollY;
    const lockY = () => { if (Math.abs(window.scrollY - keepY) > 8) window.scrollTo({ top: keepY, behavior: "instant" }); };
    const who = model.gender === "male" ? "jason" : "lucia";
    const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

    // Restore current metadata
    state.current.face = model.face || null;
    state.current.hair = model.hair || null;
    state.current.hairColour = model.hairColour || null;
    state.current.skinTone = model.skinTone || null;
    state.current.brows = model.brows || null;
    state.current.lashes = model.lashes || null;

    // Step 1: Apply Face
    if (model.face?.hash) {
      sendToViceLab({ part: "head", hash: model.face.hash, label: model.face.label || "Face" });
    }

    // Step 2: Apply Hair (delayed slightly so Face hash finishes cleanly)
    setTimeout(() => {
      if (model.hair?.npcId) {
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.dataset.act = "ns-use";
        trigger.dataset.one = "hair";
        trigger.dataset.who = who;
        trigger.dataset.id = model.hair.npcId;
        trigger.style.display = "none";
        document.body.appendChild(trigger);
        trigger.click();
        trigger.remove();
        state.lastHash = model.hair.hash || state.lastHash;
      } else if (model.hair?.hash) {
        sendToViceLab({ part: "hair", hash: model.hair.hash, label: model.hair.label || "Hair" });
      }
      lockY();
    }, model.face?.hash ? 520 : 40);

    // Step 3: Apply Skin tone, Hair colour, Brows/Lashes, and Sliders (NO auto-save!)
    setTimeout(() => {
      if (model.skinTone?.kit) {
        const btn = document.querySelector(`#ns-tone-box button.ns-tone[data-kit="${model.skinTone.kit}"]:not([disabled]), button[data-act="ns-tone"][data-kit="${model.skinTone.kit}"]:not([disabled])`);
        if (btn) btn.click();
      }
      if (model.hairColour?.hash) {
        const btn = document.querySelector(`#ns-hairc-box button[data-act="ns-haircolour"][data-kit="${model.hairColour.hash}"]:not([disabled])`);
        if (btn) btn.click();
      }
      if (model.brows?.id) {
        const btn = Array.from(document.querySelectorAll('#ns-bits-box button.ns-bit:not([disabled])')).find((b) => (b.dataset.kit || b.dataset.hash || b.dataset.id) === model.brows.id);
        if (btn) btn.click();
      }
      if (model.lashes?.id) {
        const btn = Array.from(document.querySelectorAll('#ns-bits-box button.ns-bit:not([disabled])')).find((b) => (b.dataset.kit || b.dataset.hash || b.dataset.id) === model.lashes.id);
        if (btn) btn.click();
      }

      const savedSliders = model.sliders || {};
      const wanted = new Map();
      for (const [k, v] of Object.entries(savedSliders)) wanted.set(norm(k), Number(v));
      if (wanted.size) {
        const inputs = Array.from(document.querySelectorAll('.ns-sliders-table .cl-sl input[type="range"]:not([disabled])'));
        let last = null;
        for (const inp of inputs) {
          const row = inp.closest(".cl-sl");
          const rawLabel = (row?.querySelector("label")?.textContent || "").trim();
          const details = inp.closest("details.cl-sl-grp");
          const rawGroup = (details?.querySelector("summary.cl-sl-g > span")?.textContent || details?.querySelector("summary")?.textContent || "").trim();
          const key = norm(`${rawGroup}:${rawLabel}`);
          if (!wanted.has(key)) continue;
          const val = wanted.get(key);
          if (Number(inp.value) !== val) {
            inp.value = String(val);
            inp.dispatchEvent(new Event("input", { bubbles: true }));
            last = inp;
          }
        }
        if (last) last.dispatchEvent(new Event("change", { bubbles: true }));
      }
      lockY();
      setTimeout(lockY, 180);
      showToast(`Loaded "${model.name}" — press Save edits to apply to your save!`);
    }, (model.face?.hash ? 520 : 40) + (model.hair?.npcId || model.hair?.hash ? 420 : 40));
  }

  function showToast(msg) {
    let t = document.getElementById("xb-toast");
    if (!t) { t = document.createElement("div"); t.id = "xb-toast"; t.className = "xb-toast"; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  function thumbHtml(hashId, name) {
    const safe = (name || hashId || "").replace(/"/g, "&quot;");
    return `<div class="xb-thumb"><img src="${THUMB_BASE}${hashId}.webp" alt="${safe}" loading="lazy" referrerpolicy="no-referrer"><div class="xb-thumb-fb">${safe}</div></div>`;
  }

  function colorCss(c) {
    if (!c) return "#334155";
    if (c.stripedPlaceholder) return "repeating-linear-gradient(45deg,#334155,#334155 6px,#475569 6px,#475569 12px)";
    const r = c.colors?.root || "#334155", t = c.colors?.tip || r, k = c.colors?.streak;
    return k ? `linear-gradient(120deg,${r} 0%,${r} 48%,${k} 50%,${t} 100%)` : `linear-gradient(135deg,${r},${t})`;
  }

  function buildUniqueBodyList(rawDict) {
    const groups = new Map();
    for (const [npcKey, sliders] of Object.entries(rawDict || {})) {
      if (!sliders || !Object.keys(sliders).length) continue;
      const sig = JSON.stringify(Object.entries(sliders).sort(([a], [b]) => a.localeCompare(b)));
      if (!groups.has(sig)) {
        groups.set(sig, { sliders, count: 0, sampleKey: npcKey });
      }
      groups.get(sig).count += 1;
    }
    return Array.from(groups.values())
      .sort((a, b) => b.count - a.count)
      .map((item, idx) => {
        const topTraits = Object.entries(item.sliders)
          .filter(([, v]) => Math.abs(Number(v)) >= 0.2)
          .sort((a, b) => Math.abs(Number(b[1])) - Math.abs(Number(a[1])))
          .slice(0, 3)
          .map(([k, v]) => {
            const shortK = k.replace(/^Weight:\s*/i, "W·").replace(/^Muscle:\s*/i, "M·").replace(/^Chest:\s*/i, "Ch·").replace(/^Breasts:\s*/i, "Br·").replace(/^Butt:\s*/i, "Bu·").replace(/^Hip:\s*/i, "Hp·").replace(/^Thigh:\s*/i, "Th·").replace(/^Belly:\s*/i, "Be·");
            const num = Number(v);
            return `${shortK} ${num > 0 ? "+" : ""}${num}`;
          });
        return {
          idx: idx + 1,
          count: item.count,
          sampleKey: item.sampleKey,
          sliders: item.sliders,
          summary: topTraits.join(" · ") || `${Object.keys(item.sliders).length} sliders`,
        };
      });
  }

  const UNIPOLAR_GROUPS = new Set(["muscle", "belly"]);
  const UNIPOLAR_KEYS = new Set(["breasts:plastic", "butt:shape", "thigh:upperwidth"]);
  let applyShapeTimer = null;

  function applyExactBodyShape(sliders, label) {
    clearTimeout(applyShapeTimer);
    const keepY = window.scrollY;
    const lockY = () => { if (Math.abs(window.scrollY - keepY) > 8) window.scrollTo({ top: keepY, behavior: "instant" }); };
    const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

    const checkInputs = Array.from(document.querySelectorAll('.ns-sliders-table .cl-sl input[type="range"]:not([disabled])'));
    if (!checkInputs.length) {
      showToast("Open Experimental options in Sliders first");
      return 0;
    }

    // Step 1: Always clear staged sliders AND reset to neutral so switching presets never stacks arms/muscles!
    const clearBtn = document.querySelector('.ns-sliders-table button[data-act="cl-sl-clear"]:not([disabled])');
    const resetBtn = document.querySelector('.ns-sliders-table button[data-act="cl-sl-reset"]:not([disabled])');
    if (clearBtn) clearBtn.click();
    if (resetBtn) resetBtn.click();

    // Step 2: Single-pass update (cancelled automatically if user clicks another preset quickly!)
    applyShapeTimer = setTimeout(() => {
      applyShapeTimer = null;
      const inputs = Array.from(document.querySelectorAll('.ns-sliders-table .cl-sl input[type="range"]:not([disabled])'));
      const wanted = new Map();
      for (const [rawK, rawV] of Object.entries(sliders || {})) {
        wanted.set(norm(rawK), Number(rawV));
      }

      let applied = 0;
      let lastChanged = null;
      for (const inp of inputs) {
        const row = inp.closest(".cl-sl");
        const rawLabel = (row?.querySelector("label")?.textContent || "").trim();
        const details = inp.closest("details.cl-sl-grp");
        const rawGroup = (details?.querySelector("summary.cl-sl-g > span")?.textContent || details?.querySelector("summary")?.textContent || "").trim();
        const exactKey = norm(`${rawGroup}:${rawLabel}`);
        if (!wanted.has(exactKey)) continue;

        const targetAmt = wanted.get(exactKey);
        const min = Number(inp.min !== "" ? inp.min : 0);
        const max = Number(inp.max !== "" ? inp.max : 20);
        const isUnipolar = UNIPOLAR_GROUPS.has(norm(rawGroup)) || UNIPOLAR_KEYS.has(`${norm(rawGroup)}:${norm(rawLabel)}`);
        const targetIdx = isUnipolar
          ? Math.max(min, Math.min(max, Math.round(min + (max - min) * Math.max(0, targetAmt))))
          : Math.max(min, Math.min(max, Math.round((min + max) / 2 + ((max - min) / 2) * targetAmt)));

        if (Number(inp.value) !== targetIdx) {
          inp.value = String(targetIdx);
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          lastChanged = inp;
          applied += 1;
        }
      }
      if (lastChanged) lastChanged.dispatchEvent(new Event("change", { bubbles: true }));
      lockY();
      setTimeout(lockY, 150);
      showToast(`Applied ${label} (${applied} sliders)`);
    }, (clearBtn || resetBtn) ? 160 : 10);
    return 1;
  }

  async function ensureDb() {
    if (state.db || state.loadingDb) return;
    state.loadingDb = true;
    try {
      const [dbRes, bsRes, hairRes] = await Promise.all([
        fetch("./xeno-db.json"),
        fetch("./bodyshapes.json").catch(() => null),
        fetch("./api/charlooks/hairs").catch(() => null),
      ]);
      state.db = await dbRes.json();
      if (bsRes && bsRes.ok) {
        const rawBs = await bsRes.json();
        state.bodyShapes = {
          female: buildUniqueBodyList(rawBs.lucia),
          male: buildUniqueBodyList(rawBs.jason),
        };
      } else {
        state.bodyShapes = { female: [], male: [] };
      }
      if (hairRes && hairRes.ok) {
        const rawHairs = await hairRes.json();
        const buildHairMap = (arr) => {
          const map = new Map();
          for (const h of arr || []) {
            if (!h?.kit || !Array.isArray(h.looks) || !h.looks.length) continue;
            // Prefer a non-bare look entry so the 3D hair renders cleanly
            const best = h.looks.find((l) => !l[3]) || h.looks[0];
            if (best && best[0]) map.set(String(h.kit).toLowerCase(), String(best[0]));
          }
          return map;
        };
        const buildHairList = (arr, xenoArr) => {
          const xByKit = new Map((xenoArr || []).map((x) => [x.hashId.slice(0, 8).toLowerCase(), x]));
          return (arr || []).filter((h) => h?.kit && Array.isArray(h.looks) && h.looks.length).map((h) => {
            const kit = String(h.kit).toLowerCase();
            const best = h.looks.find((l) => !l[3]) || h.looks[0];
            const xm = xByKit.get(kit);
            return {
              kit,
              npcId: String(best[0]),
              colorA: best[1] || "",
              colorB: best[2] || "",
              kind: h.kind || "hair",
              texture: h.texture || "",
              length: h.length || 0,
              name: xm ? xm.name : `${h.kind || "hair"} · ${kit.slice(0, 4)}`,
              hashId: xm ? xm.hashId : kit,
              hasXenoThumb: !!xm,
              lookCount: h.looks.length,
            };
          }).sort((a, b) => (b.hasXenoThumb ? 1 : 0) - (a.hasXenoThumb ? 1 : 0) || b.lookCount - a.lookCount);
        };
        state.hairMap = {
          female: buildHairMap(rawHairs.lucia),
          male: buildHairMap(rawHairs.jason),
        };
        state.hair3dList = {
          female: buildHairList(rawHairs.lucia, state.db?.hair?.female),
          male: buildHairList(rawHairs.jason, state.db?.hair?.male),
        };
      } else {
        state.hairMap = { female: new Map(), male: new Map() };
        state.hair3dList = { female: [], male: [] };
      }
    } catch (e) {
      console.error("Failed to load xeno-db.json", e);
    } finally {
      state.loadingDb = false;
    }
    render();
  }

  function sendToViceLab({ part, hash, label }) {
    state.lastHash = hash;
    navigator.clipboard?.writeText(hash).catch(() => {});
    const keepY = window.scrollY;
    const lockScroll = () => {
      if (Math.abs(window.scrollY - keepY) > 8) {
        window.scrollTo({ top: keepY, behavior: "instant" });
      }
    };

    const prev = document.getElementById("xb-preview");
    const prevImg = document.getElementById("xb-prev-img");
    const prevName = document.getElementById("xb-prev-name");
    const prevHash = document.getElementById("xb-prev-hash");
    const prevNote = document.getElementById("xb-prev-note");
    if (prev && prevImg && prevName && prevHash && prevNote) {
      prev.style.display = "flex";
      prevImg.src = `${THUMB_BASE}${hash}.webp`;
      prevName.textContent = label || hash;
      prevHash.textContent = `${hash}  ·  0x${hash.slice(0, 8).toUpperCase()}`;
      prevNote.textContent = "Matching in ViceLab 3D…";
    }

    const fold = document.getElementById("ns-hash");
    if (fold && !fold.open) fold.open = true;
    const sel = document.querySelector("select[data-ah-part]");
    const form = document.querySelector("form[data-ah-form]");
    if (!sel || !form) {
      if (prevNote) prevNote.textContent = "Copied hash (open Character & Body)";
      showToast(`Copied ${hash}`);
      return;
    }
    const mapped = part || "head";
    // Direct LIVE 3D hair swap inside Character & Body using ViceLab's own /api/charlooks/hairs manifest!
    if (mapped === "hair") {
      const kit = hash.slice(0, 8).toLowerCase();
      const nhBtn = document.querySelector(`button[data-act="nh-use"][data-kit="${kit}"], li.nh-card[data-nh="${kit}"] button[data-act="nh-use"]`);
      if (nhBtn) {
        nhBtn.click();
        lockScroll();
        setTimeout(lockScroll, 150);
        if (prevNote) prevNote.textContent = `✓ 3D Hair switched → ${label} (0x${kit.toUpperCase()})`;
        showToast(`3D Hair: ${label} (face & body kept)`);
        return;
      }
      const npcId = state.hairMap?.[state.gender]?.get(kit);
      if (npcId) {
        const who = state.gender === "male" ? "jason" : "lucia";
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.dataset.act = "ns-use";
        trigger.dataset.one = "hair";
        trigger.dataset.who = who;
        trigger.dataset.id = npcId;
        trigger.style.display = "none";
        document.body.appendChild(trigger);
        trigger.click();
        trigger.remove();
        lockScroll();
        setTimeout(lockScroll, 150);
        setTimeout(lockScroll, 420);
        if (prevNote) prevNote.textContent = `✓ 3D Hair switched → ${label} (0x${kit.toUpperCase()}, face & body kept)`;
        showToast(`3D Hair: ${label} (face & body kept)`);
        return;
      }
    }
    if (Array.from(sel.options).some((o) => o.value === mapped)) {
      sel.value = mapped;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setTimeout(() => {
      const inp2 = document.querySelector("input[data-ah-hash]");
      const form2 = document.querySelector("form[data-ah-form]");
      if (!inp2 || !form2) return;
      inp2.value = `0x${hash.slice(0, 8).toUpperCase()}`;
      inp2.dispatchEvent(new Event("input", { bubbles: true }));
      inp2.dispatchEvent(new Event("change", { bubbles: true }));
      form2.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      let tries = 0;
      let triggeredPreview = false;
      const trySwap3D = (resolvedName, partType) => {
        if (triggeredPreview || !resolvedName) return;
        const cleanName = resolvedName.split(":")[0].trim();
        const searchBox = document.querySelector("input[data-ns-q]");
        if (!searchBox || !cleanName) return;
        triggeredPreview = true;
        searchBox.value = cleanName;
        searchBox.dispatchEvent(new Event("input", { bubbles: true }));
        setTimeout(() => {
          const allBtns = Array.from(document.querySelectorAll('button[data-act="ns-use"]:not([disabled])'));
          // ViceLab's exact data-one values: 'face', 'hair', 'body' (NOT 'head'!)
          const targetPart = partType === "hair" ? "hair" : (partType === "body" ? "body" : "face");
          const matched = allBtns.filter((b) => (b.getAttribute("aria-label") || "").toLowerCase().includes(cleanName.toLowerCase()));
          if (!matched.length) {
            // Do NOT blindly click an unrelated already-active card; clear search & report honestly!
            searchBox.value = "";
            searchBox.dispatchEvent(new Event("input", { bubbles: true }));
            lockScroll();
            if (prevNote) prevNote.textContent = `✓ Added ${partType === "hair" ? "hair" : "hash"} (${cleanName}) to Save · no 3D card match`;
            showToast(`Added ${label} to Save (written on export)`);
            return;
          }
          // Strict part-only click: Face only clicks "head", Hair only clicks "hair" — NEVER overwrite other parts!
          const pickBtn = matched.find((b) => b.dataset.one === targetPart);
          if (pickBtn) {
            pickBtn.click();
            lockScroll();
            setTimeout(lockScroll, 180);
            if (prevNote) prevNote.textContent = `✓ ${targetPart === "hair" ? "Hair" : "Face"} switched → ${cleanName} (other parts kept)`;
            showToast(`${targetPart === "hair" ? "Hair" : "Face"}: ${cleanName}`);
          } else {
            if (prevNote) prevNote.textContent = `✓ Added ${partType} hash (${cleanName}) · other parts kept`;
            showToast(`Added ${label} to Save (other parts kept)`);
          }
        }, 420);
      };

      const poll = setInterval(() => {
        tries += 1;
        const resB = document.querySelector(".ah-res-h b:not(.is-unknown)");
        const resolvedName = resB ? resB.textContent.trim() : "";
        const addBtn = document.querySelector('button[data-act="ns-ah-add"]:not([disabled])');
        if (addBtn) {
          addBtn.click();
          lockScroll();
          setTimeout(lockScroll, 120);
          setTimeout(lockScroll, 450);
          clearInterval(poll);
          if (resolvedName) {
            if (prevNote) prevNote.textContent = `✓ Matched: ${resolvedName} — switching 3D…`;
            trySwap3D(resolvedName, mapped);
          } else {
            if (prevNote) prevNote.textContent = "✓ Added to ViceLab Custom hash";
            showToast(`Added ${label} to ViceLab!`);
          }
          return;
        }
        if (tries >= 12) {
          clearInterval(poll);
          lockScroll();
          if (resolvedName) trySwap3D(resolvedName, mapped);
          else if (prevNote) prevNote.textContent = "Hash sent & copied · No 3D match in ViceLab";
        }
      }, 200);
    }, 80);
  }

  function buildPanelInner() {
    return `
      <div class="xb-head">
        <div>
          <h2 class="xb-title">Faces &amp; Parts — XENO DB (Unified View)</h2>
          <div class="xb-sub">1,486 Faces · 600 Hair · 332 Colours · Skin · 51 Body Parts</div>
        </div>
        <button class="xb-btn" id="xb-close" type="button" style="display:none">Close ×</button>
      </div>
      <div class="xb-status" id="xb-status"></div>
      <div id="xb-preview" style="display:none;margin:8px 12px 0;padding:8px;border-radius:10px;background:#161c2a;border:1px solid #ec4899;gap:10px;align-items:center">
        <img id="xb-prev-img" alt="" referrerpolicy="no-referrer" style="width:58px;height:58px;border-radius:8px;object-fit:cover;background:#0f1420;flex-shrink:0">
        <div style="min-width:0;flex:1">
          <div id="xb-prev-name" style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div>
          <div id="xb-prev-hash" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:#7dd3fc"></div>
          <div id="xb-prev-note" style="font-size:10.5px;color:#94a3b8;margin-top:2px"></div>
        </div>
      </div>
      <div class="xb-bar">
        <span class="xb-hash" id="xb-gender-badge" style="font-size:11px;padding:4px 9px;border-radius:999px;background:rgba(236,72,153,0.16);border:1px solid rgba(236,72,153,0.4);color:#fbcfe8">Female · Lucia</span>
        <div class="xb-seg">
          <button type="button" data-xt="faces" class="${state.tab === "faces" ? "active" : ""}">Faces</button>
          <button type="button" data-xt="hair" class="${state.tab === "hair" ? "active" : ""}">Hair</button>
          <button type="button" data-xt="body" class="${state.tab === "body" ? "active" : ""}">Body</button>
          <button type="button" data-xt="skintone" class="${state.tab === "skintone" ? "active" : ""}">Skin tone</button>
          <button type="button" data-xt="brows" class="${state.tab === "brows" ? "active" : ""}">Brows &amp; Lashes</button>
          <button type="button" data-xt="sliders" class="${state.tab === "sliders" ? "active" : ""}">Sliders</button>
          <button type="button" data-xt="mymodel" class="${state.tab === "mymodel" ? "active" : ""}">My Model</button>
        </div>
      </div>
      <div class="xb-bar" id="xb-tools"></div>
      <div class="xb-body" id="xb-body"><div style="color:#94a3b8;font-size:12px">Loading XENO DB…</div></div>
      <div id="xb-skintone-pane"></div>
      <div id="xb-brows-pane"></div>
      <div id="xb-hairc-pane"></div>
      <div id="xb-sliders-pane"></div>
      <div class="xb-foot" id="xb-foot"></div>
    `;
  }

  function wirePanel(host) {
    const closeBtn = host.querySelector("#xb-close");
    if (closeBtn) {
      closeBtn.onclick = () => {
        state.drawerOpen = false;
        host.classList.remove("open");
      };
    }
    host.querySelectorAll("[data-xg]").forEach((b) => {
      b.onclick = () => {
        state.gender = b.dataset.xg;
        state.page = 1;
        host.querySelectorAll("[data-xg]").forEach((x) => x.classList.toggle("active", x === b));
        render();
      };
    });
    host.querySelectorAll("[data-xt]").forEach((b) => {
      b.onclick = () => {
        state.tab = b.dataset.xt;
        state.page = 1;
        state.search = "";
        host.querySelectorAll("[data-xt]").forEach((x) => x.classList.toggle("active", x === b));
        render();
      };
    });
  }

  function ensureHostMounted() {
    let fab = document.getElementById("xeno-fab");
    if (!fab) {
      fab = document.createElement("button");
      fab.id = "xeno-fab";
      fab.type = "button";
      fab.textContent = "Faces · XENO DB";
      fab.onclick = () => {
        const h = document.getElementById("xeno-inline-host");
        if (!h) return;
        state.drawerOpen = !state.drawerOpen;
        h.classList.toggle("open", state.drawerOpen);
        ensureDb();
      };
      document.body.appendChild(fab);
    }

    const previewEl = document.querySelector(".ns-preview");
    const studioRow = previewEl ? previewEl.closest(".ns-studio-row") : null;
    const whoTop = document.querySelector(".ns-who-top");
    const ws = document.querySelector(".ns-workspace");
    // Move "Put back the look..." (data-act="ns-own" / "ns-restore") cleanly to the VERY TOP of .ns-workspace!
    if (ws || whoTop) {
      const restoreBtn = document.querySelector('.ns-picker-row button[data-act="ns-own"], .ns-picker-row button[data-act="ns-restore"]');
      if (restoreBtn) {
        const restoreBar = restoreBtn.closest(".row, .ns-restore, .cl-back, p") || restoreBtn;
        const backNote = document.querySelector(".ns-picker-row .cl-back-note");
        let topReset = document.getElementById("xb-top-reset");
        if (!topReset) {
          topReset = document.createElement("div");
          topReset.id = "xb-top-reset";
          topReset.className = "xb-top-reset";
          (ws || whoTop).insertAdjacentElement(ws ? "afterbegin" : "beforebegin", topReset);
        }
        if (!topReset.contains(restoreBar)) topReset.appendChild(restoreBar);
        if (backNote && !topReset.contains(backNote)) topReset.appendChild(backNote);
      }
    }
    const anchorEl = studioRow || previewEl;
    let host = document.getElementById("xeno-inline-host");
    if (!host) {
      host = document.createElement("section");
      host.id = "xeno-inline-host";
      host.innerHTML = buildPanelInner();
      wirePanel(host);
    }

    if (previewEl) {
      // Studio 2-column layout: sticky 3D Preview (left) + unified tabbed panel (right) — ZERO dead space!
      fab.classList.add("xb-hidden");
      host.classList.remove("xb-is-drawer", "open");
      const closeBtn = host.querySelector("#xb-close");
      if (closeBtn) closeBtn.style.display = "none";

      if (studioRow) {
        studioRow.classList.add("xb-studio-grid");
        if (host.parentElement !== studioRow) {
          studioRow.appendChild(host);
        }
      } else if (host.previousElementSibling !== previewEl) {
        previewEl.insertAdjacentElement("afterend", host);
      }

      // Move ViceLab's real .ns-sliders-table into Sliders pane, and extract its Skin tone block into the Skin tone tab!
      const slidersPane = host.querySelector("#xb-sliders-pane");
      const skinPane = host.querySelector("#xb-skintone-pane");
      const browsPane = host.querySelector("#xb-brows-pane");
      const haircPane = host.querySelector("#xb-hairc-pane");
      const sliderTable = document.querySelector(".ns-sliders-table");
      if (slidersPane && sliderTable && !slidersPane.contains(sliderTable)) {
        const sliderWrap = sliderTable.closest(".group, details, section") || sliderTable;
        if (sliderWrap.tagName === "DETAILS") sliderWrap.open = true;
        slidersPane.appendChild(sliderWrap);
      }
      if (skinPane && slidersPane) {
        const toneGrid = slidersPane.querySelector(".ns-tone-grid");
        const toneBlock = toneGrid ? (toneGrid.closest("details, .group, .ns-tone, .ns-tones, section") || toneGrid.parentElement) : null;
        if (toneBlock && !skinPane.contains(toneBlock) && toneBlock !== slidersPane) {
          if (toneBlock.tagName === "DETAILS") toneBlock.open = true;
          skinPane.appendChild(toneBlock);
        }
      }
      if (browsPane && slidersPane) {
        const browsBlock = Array.from(slidersPane.querySelectorAll("details, .group, section")).find((el) => {
          if (el.querySelector(".ns-sliders-table") || el.querySelector('input[type="range"]')) return false;
          const head = (el.querySelector("summary, h3, h4")?.textContent || "").toLowerCase();
          return head.includes("brows") && head.includes("lashes");
        });
        if (browsBlock && !browsPane.contains(browsBlock) && browsBlock !== slidersPane) {
          if (browsBlock.tagName === "DETAILS") browsBlock.open = true;
          browsPane.appendChild(browsBlock);
        }
      }
      if (haircPane && slidersPane) {
        const haircBlock = slidersPane.querySelector("#ns-hairc-box");
        if (haircBlock && !haircPane.contains(haircBlock)) {
          if (haircBlock.tagName === "DETAILS") haircBlock.open = true;
          haircPane.appendChild(haircBlock);
        }
      }

      if (!state.db && !state.loadingDb) ensureDb();
      else if (state.db) {
        const changed = syncGenderFromViceLab(host);
        if (!host.dataset.rendered || changed) render();
      }
    } else {
      // Outside Character & Body: behave as optional drawer
      fab.classList.remove("xb-hidden");
      host.classList.add("xb-is-drawer");
      host.classList.toggle("open", state.drawerOpen);
      const closeBtn = host.querySelector("#xb-close");
      if (closeBtn) closeBtn.style.display = "";
      if (host.parentElement !== document.body) document.body.appendChild(host);
    }
  }

  function syncGenderFromViceLab(host) {
    const activeWhoBtn = document.querySelector('.ns-who[aria-pressed="true"], .ns-who.active, button[data-who][aria-pressed="true"]');
    const el = activeWhoBtn || document.querySelector("form[data-ah-form][data-who], input[data-ns-q][data-who], select[data-ah-part][data-who]");
    const who = (el?.dataset?.who || "").toLowerCase();
    const auto = who === "jason" ? "male" : (who === "lucia" ? "female" : null);
    if (!auto) return false;

    const badge = (host || document).querySelector("#xb-gender-badge");
    if (badge) {
      const nextText = auto === "male" ? "Male · Jason" : "Female · Lucia";
      if (badge.textContent !== nextText) {
        badge.textContent = nextText;
        if (auto === "male") {
          badge.style.background = "rgba(56,189,248,0.16)";
          badge.style.borderColor = "rgba(56,189,248,0.45)";
          badge.style.color = "#bae6fd";
        } else {
          badge.style.background = "rgba(236,72,153,0.16)";
          badge.style.borderColor = "rgba(236,72,153,0.45)";
          badge.style.color = "#fbcfe8";
        }
      }
    }

    if (auto === state.gender && who === state.lastAutoWho) return false;
    state.lastAutoWho = who;
    const changed = auto !== state.gender;
    state.gender = auto;
    if (changed) {
      state.page = 1;
      state.search = "";
    }
    return changed;
  }

  function updateStatus() {
    const el = document.getElementById("xb-status");
    if (!el) return;
    const linked = !!document.querySelector("form[data-ah-form]");
    el.className = linked ? "xb-status ok" : "xb-status";
    el.innerHTML = linked
      ? `● <strong>Studio Mode</strong> — เลือก <strong>Faces / Hair / Body / Sliders</strong> แล้ว <strong>3D Preview ฝั่งซ้ายเปลี่ยนทันที</strong>`
      : `Open <strong>Character &amp; Body</strong> to auto-switch the live 3D Preview.`;
  }

  function renderPager(total) {
    const foot = document.getElementById("xb-foot");
    if (!foot) return;
    const pages = Math.max(1, Math.ceil(total / state.pageSize));
    const p = Math.min(Math.max(1, state.page), pages);
    const start = total ? (p - 1) * state.pageSize + 1 : 0;
    const end = Math.min(p * state.pageSize, total);
    foot.innerHTML = `
      <span>${start}–${end} / ${total} · P.${p}/${pages}</span>
      <div style="display:flex;gap:5px;align-items:center">
        <select id="xb-psize" style="width:62px;background:#0b0e15;border:1px solid #2f3b56;color:#eef2ff;border-radius:6px;padding:3px 6px;font-size:11px">
          ${[60, 80, 90, 120].map((sz) => `<option value="${sz}" ${state.pageSize === sz ? "selected" : ""}>${sz}</option>`).join("")}
        </select>
        <button class="xb-btn" id="xb-prev" ${p <= 1 ? "disabled" : ""}>‹ Prev</button>
        <button class="xb-btn primary" id="xb-next" ${p >= pages ? "disabled" : ""}>Next ›</button>
      </div>
    `;
    foot.querySelector("#xb-psize").onchange = (e) => { state.pageSize = Number(e.target.value); state.page = 1; render(); };
    foot.querySelector("#xb-prev").onclick = () => { state.page = Math.max(1, p - 1); render(); };
    foot.querySelector("#xb-next").onclick = () => { state.page = Math.min(pages, p + 1); render(); };
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function parseAnyRgb(str) {
    if (!str) return null;
    const h = hexToRgb(str);
    if (h) return h;
    const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }

  function applySkinToViceLab(hex, label) {
    const target = hexToRgb(hex);
    if (!target) return false;
    const btns = Array.from(document.querySelectorAll(".ns-tone-grid button:not([disabled])"));
    if (!btns.length) return false;
    let best = null;
    let bestDist = Infinity;
    for (const btn of btns) {
      const swatch = btn.querySelector("[style*='background'], .ns-tone-sw") || btn;
      const bg = swatch.style?.backgroundColor || swatch.style?.background || getComputedStyle(swatch).backgroundColor;
      const rgb = parseAnyRgb(bg);
      if (!rgb) continue;
      const d = Math.hypot(target[0] - rgb[0], target[1] - rgb[1], target[2] - rgb[2]);
      if (d < bestDist) { bestDist = d; best = btn; }
    }
    if (!best) return false;
    best.click();
    showToast(`Applied skin shade ${label} (${hex}) → 3D Preview!`);
    return true;
  }

  function render() {
    const host = document.getElementById("xeno-inline-host");
    if (!host || !state.db) return;
    syncGenderFromViceLab(host);
    host.dataset.rendered = "1";
    host.classList.toggle("xb-mode-sliders", state.tab === "sliders");
    host.classList.toggle("xb-mode-skintone", state.tab === "skintone");
    host.classList.toggle("xb-mode-brows", state.tab === "brows");
    host.classList.toggle("xb-mode-hairc", state.tab === "hair" && state.hairSub === "colours");
    updateStatus();
    const g = state.gender;
    const tools = host.querySelector("#xb-tools");
    const body = host.querySelector("#xb-body");
    const foot = host.querySelector("#xb-foot");

    if (state.tab === "skintone") {
      tools.innerHTML = `<span style="font-size:11px;color:#94a3b8">ViceLab Skin tone (115 shades + ΔE match to face) — updates 3D Preview live.</span>`;
      enhanceViceLabCards();
      return;
    }

    if (state.tab === "brows") {
      tools.innerHTML = `<span style="font-size:11px;color:#94a3b8">ViceLab Brows &amp; Lashes — updates 3D Preview live.</span>`;
      enhanceViceLabCards();
      return;
    }

    if (state.tab === "sliders") {
      tools.innerHTML = `<span style="font-size:11px;color:#94a3b8">Body sliders right beside the 3D Preview.</span>`;
      enhanceViceLabCards();
      return;
    }

    if (state.tab === "mymodel") {
      const store = loadMyModels();
      const slots = store[g];
      const used = slots.filter(Boolean).length;
      const gLabel = g === "male" ? "Male · Jason" : "Female · Lucia";
      tools.innerHTML = `<span style="font-size:11.5px;color:#cbd5e1"><strong>My Model (${gLabel})</strong> — Saved <strong>${used}/${MY_MODEL_SLOTS}</strong> · Load to preview &amp; edit, then press <strong>Save edits</strong> to apply to your game save.</span>`;
      body.innerHTML = `<div class="xb-mymodel-grid">${slots.map((m, idx) => {
        if (!m) {
          return `
            <div class="xb-mm-card is-empty" data-mm-slot="${idx}">
              <div class="xb-mm-slot-tag">Slot ${idx + 1}</div>
              <div class="xb-mm-empty-txt">Empty slot</div>
              <input type="text" class="xb-input xb-mm-name-inp" data-mm-name="${idx}" placeholder="${g === "male" ? "Male" : "Female"} Model ${idx + 1}" maxlength="32">
              <button type="button" class="xb-btn primary" data-mm-save="${idx}">+ Save current model</button>
            </div>`;
        }
        const safeName = (m.name || `Model ${idx + 1}`).replace(/"/g, "&quot;");
        const dt = m.savedAt ? new Date(m.savedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
        const badges = [];
        if (m.face?.label) badges.push(`Face: ${m.face.label}`);
        if (m.hair?.label) badges.push(`Hair: ${m.hair.label}`);
        if (m.skinTone?.hex) badges.push(`Skin: ${m.skinTone.hex}`);
        if (m.bodyLabel) badges.push(m.bodyLabel);
        else if (m.sliderCount) badges.push(`${m.sliderCount} sliders`);
        return `
          <div class="xb-mm-card" data-mm-slot="${idx}">
            <div class="xb-mm-top">
              <div class="xb-mm-thumb">${m.thumb ? `<img src="${m.thumb}" alt="${safeName}">` : `<span>#${idx + 1}</span>`}</div>
              <div class="xb-mm-meta">
                <div class="xb-mm-slot-tag">Slot ${idx + 1} · ${dt}</div>
                <input type="text" class="xb-input xb-mm-name-inp" data-mm-rename="${idx}" value="${safeName}" maxlength="32" aria-label="Model name">
                <div class="xb-mm-badges">${badges.map((b) => `<span>${b.replace(/</g, "&lt;")}</span>`).join("") || "<span>Saved look</span>"}</div>
              </div>
            </div>
            <div class="xb-mm-actions">
              <button type="button" class="xb-btn primary" data-mm-load="${idx}">Load &amp; Apply</button>
              <button type="button" class="xb-btn" data-mm-save="${idx}">Overwrite</button>
              <button type="button" class="xb-btn xb-btn-del" data-mm-del="${idx}">Delete</button>
            </div>
          </div>`;
      }).join("")}</div>`;
      foot.innerHTML = `<span>Stored locally in browser (5 Female + 5 Male slots) · Never overwrites your save until you click Save edits.</span>`;

      body.querySelectorAll("[data-mm-save]").forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.mmSave);
          const nameEl = body.querySelector(`[data-mm-name="${idx}"], [data-mm-rename="${idx}"]`);
          const data = loadMyModels();
          const snap = readCurrentModelSnapshot(idx, nameEl?.value);
          data[g][idx] = snap;
          if (saveMyModels(data)) {
            showToast(`Saved "${snap.name}" to ${gLabel} Slot ${idx + 1}`);
            render();
          }
        };
      });
      body.querySelectorAll("[data-mm-load]").forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.mmLoad);
          const data = loadMyModels();
          const model = data[g][idx];
          if (!model) return;
          applySavedModel(model);
        };
      });
      body.querySelectorAll("[data-mm-del]").forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.mmDel);
          const data = loadMyModels();
          const oldName = data[g][idx]?.name || `Slot ${idx + 1}`;
          data[g][idx] = null;
          saveMyModels(data);
          showToast(`Cleared "${oldName}"`);
          render();
        };
      });
      body.querySelectorAll("[data-mm-rename]").forEach((inp) => {
        inp.onchange = () => {
          const idx = Number(inp.dataset.mmRename);
          const data = loadMyModels();
          if (!data[g][idx]) return;
          data[g][idx].name = inp.value.trim() || `Model ${idx + 1}`;
          saveMyModels(data);
        };
      });
      return;
    }

    if (state.tab === "faces") {
      let list = state.db.faces[g] || [];
      if (state.faceFilter === "named") list = list.filter((x) => !/^face\s+\d+$/i.test(x.name));
      const q = state.search.trim().toLowerCase();
      if (q) list = list.filter((x) => x.name.toLowerCase().includes(q) || x.hashId.includes(q));
      const shown = list.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
      tools.innerHTML = `<input class="xb-input" id="xb-search" placeholder="Search face name / hash…" value="${state.search}"><button class="xb-btn ${state.faceFilter === "all" ? "active" : ""}" data-ff="all">All</button><button class="xb-btn ${state.faceFilter === "named" ? "active" : ""}" data-ff="named">Named</button>`;
      body.innerHTML = `<div class="xb-grid xb-grid-compact">${shown.map((x) => `
        <button type="button" class="xb-card ${state.lastHash === x.hashId ? "active" : ""}" data-h="${x.hashId}" data-n="${x.name.replace(/"/g, "&quot;")}" data-p="head" title="${x.name.replace(/"/g, "&quot;")} (${x.hashId.slice(0, 8)})">
          ${thumbHtml(x.hashId, x.name)}
          <div class="xb-name">${x.name}</div>
          <div class="xb-hash">${x.hashId.slice(0, 8)}</div>
        </button>`).join("")}</div>`;
      renderPager(list.length);
      tools.querySelector("#xb-search").oninput = (e) => { state.search = e.target.value; state.page = 1; const pos = e.target.selectionStart; render(); const i = document.getElementById("xb-search"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } };
      tools.querySelectorAll("[data-ff]").forEach((b) => { b.onclick = () => { state.faceFilter = b.dataset.ff; state.page = 1; render(); }; });
    } else if (state.tab === "hair") {
      const list3dAll = state.hair3dList?.[g] || [];
      const saved3dMap = loadHair3dThumbs();
      const capturedCount = list3dAll.filter((x) => !!saved3dMap[`${g}:${x.kit}`]).length;
      tools.innerHTML = `
        <button class="xb-btn ${state.hairSub === "styles" ? "active" : ""}" data-hs="styles">Styles (${list3dAll.length})</button>
        <button class="xb-btn ${state.hairSub === "colours" ? "active" : ""}" data-hs="colours">Colours</button>
        ${state.hairSub === "styles" ? `<input class="xb-input" id="xb-search" placeholder="Search kind/name/hash…" value="${state.search}"><button class="xb-btn" id="xb-snap-hair" type="button" title="Capture tilted 3D head+hair onto the active card">Snap 3D</button><button class="xb-btn primary" id="xb-snap-all" type="button" title="Auto-capture tilted 3D head+hair portrait for ALL hairstyles">${hairBatchRunning ? `Stop (${capturedCount}/${list3dAll.length})` : capturedCount >= list3dAll.length ? `All ${list3dAll.length} ✓` : `Capture All (${capturedCount}/${list3dAll.length})`}</button>` : ""}
      `;
      tools.querySelectorAll("[data-hs]").forEach((b) => { b.onclick = () => { state.hairSub = b.dataset.hs; state.page = 1; render(); }; });
      if (state.hairSub === "styles") {
        const q = state.search.trim().toLowerCase();
        let list = list3dAll;
        if (q) list = list.filter((x) => x.name.toLowerCase().includes(q) || x.kind.toLowerCase().includes(q) || x.texture.toLowerCase().includes(q) || x.kit.includes(q));
        const shown = list.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
        const saved3d = loadHair3dThumbs();
        body.innerHTML = `<div class="xb-grid xb-grid-compact">${shown.map((x) => {
          const fallbackDots = `<div class="xb-thumb-fb" style="flex-direction:column;gap:4px"><div style="display:flex;gap:4px;justify-content:center"><span style="width:16px;height:16px;border-radius:50%;background:${x.colorA || "#334155"};border:1px solid rgba(255,255,255,0.25)"></span>${x.colorB ? `<span style="width:16px;height:16px;border-radius:50%;background:${x.colorB};border:1px solid rgba(255,255,255,0.25)"></span>` : ""}</div><span style="text-transform:capitalize">${x.kind}</span></div>`;
          const liveSnap = saved3d[`${g}:${x.kit}`];
          const src = liveSnap || (x.hasXenoThumb ? `${THUMB_BASE}${x.hashId}.webp` : "");
          const thumb = src
            ? `<div class="xb-thumb${liveSnap ? " is-live3d" : ""}"><img src="${src}" alt="${x.name.replace(/"/g, "&quot;")}" loading="lazy" referrerpolicy="no-referrer">${fallbackDots}</div>`
            : `<div class="xb-thumb broken">${fallbackDots}</div>`;
          return `
          <button type="button" class="xb-card ${state.lastHash === x.hashId ? "active" : ""}" data-h3d="${x.npcId}" data-kit="${x.kit}" data-h="${x.hashId}" data-n="${x.name.replace(/"/g, "&quot;")}" title="${x.name.replace(/"/g, "&quot;")} (${x.kit})">
            ${thumb}
            <div class="xb-name" style="text-transform:capitalize">${x.name}</div>
          </button>`;
        }).join("")}</div>`;
        renderPager(list.length);
        tools.querySelector("#xb-search").oninput = (e) => { state.search = e.target.value; state.page = 1; const pos = e.target.selectionStart; render(); const i = document.getElementById("xb-search"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } };
        const snapBtn = tools.querySelector("#xb-snap-hair");
        if (snapBtn) {
          snapBtn.onclick = () => {
            const kit = state.current.hair?.kit;
            if (!kit) { showToast("Select a hairstyle first"); return; }
            const url = captureHeadSquareFrom3D();
            if (!url) { showToast("3D preview not ready yet"); return; }
            saveHair3dThumb(g, kit, url);
            updateHairCardImg(kit, url);
            showToast(`Updated tilted 3D card for "${state.current.hair.label}"`);
          };
        }
        const snapAllBtn = tools.querySelector("#xb-snap-all");
        if (snapAllBtn) {
          snapAllBtn.onclick = () => { void runHairBatchCapture(g); };
        }
      } else {
        enhanceViceLabCards();
        return;
      }
    } else if (state.tab === "skin") {
      const sk = state.db.skin[g];
      const sec = (t, arr) => `<div style="font-size:11.5px;font-weight:700;margin:8px 0 6px;color:#cbd5e1">${t}</div><div class="xb-swatches">${arr.map((s) => `<button type="button" class="xb-sw" data-skinhex="${s.hex}" data-label="${s.label}"><div class="xb-sw-box" style="background:${s.hex}"></div><div class="xb-name">Shade ${s.index}</div><div class="xb-hash">${s.hex}</div></button>`).join("")}</div>`;
      tools.innerHTML = `<span style="font-size:11px;color:#94a3b8">คลิกเฉดสีผิวเพื่อปรับ <strong>3D Preview</strong> ทันที!</span>`;
      body.innerHTML = sec("Skin Tone", sk.skinTone) + sec("Body Only", sk.bodyOnly) + sec("Legs Only", sk.legsOnly);
      foot.innerHTML = `<span>Click swatch to apply closest shade in 3D Preview</span>`;
    } else {
      const bs = state.db.bodySliders?.[g] || { gameCharacterBodies: [], presets: [] };
      const uniqueBodies = state.bodyShapes?.[g] || [];
      const list = state.db.bodyParts[g] || [];
      const presets = (bs.presets || []).map((p) => (typeof p === "string" ? p : p.name));
      const shownBodies = uniqueBodies.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
      tools.innerHTML = `<span style="font-size:11px;color:#94a3b8">Presets (${bs.gameCharacterBodies.length}) · Unique Game Bodies (${uniqueBodies.length})</span>`;
      body.innerHTML = `
        <div style="font-size:11.5px;font-weight:700;margin:2px 0 6px;color:#e2e8f0">Game Character Bodies (${bs.gameCharacterBodies.length})</div>
        <div class="xb-grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr));margin-bottom:10px">
          ${bs.gameCharacterBodies.map((b) => `
            <button type="button" class="xb-card" data-charbody="${b.name.replace(/"/g, "&quot;")}">
              <div class="xb-name">${b.name}</div>
              <div class="xb-hash">${b.usageCount} NPCs</div>
            </button>`).join("")}
        </div>
        <div style="font-size:11.5px;font-weight:700;margin:8px 0 6px;color:#e2e8f0">Shape Presets (${presets.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
          ${presets.map((p) => `<button type="button" class="xb-btn" data-shape="${p}">${p}</button>`).join("")}
        </div>
        <div style="font-size:11.5px;font-weight:700;margin:10px 0 6px;color:#e2e8f0">All Unique Game Bodies (${uniqueBodies.length}) — from bodyshapes.json</div>
        <div class="xb-grid" style="grid-template-columns:repeat(auto-fill,minmax(145px,1fr));margin-bottom:10px">
          ${shownBodies.map((ub) => `
            <button type="button" class="xb-card ${state.lastBodyIdx === ub.idx ? "active" : ""}" data-ubody="${ub.idx}">
              <div class="xb-name">Body #${ub.idx} · ${ub.count} NPCs</div>
              <div style="font-size:10px;color:#fbcfe8;line-height:1.25">${ub.summary}</div>
              <div class="xb-hash" style="font-size:9px;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ub.sampleKey}</div>
            </button>`).join("")}
        </div>
        <details style="margin-top:8px;border-top:1px solid #263046;padding-top:8px">
          <summary style="cursor:pointer;font-size:11px;color:#94a3b8">Special / Monsters / Retro 2002 (${list.length})</summary>
          <div class="xb-grid" style="margin-top:8px">${list.map((x) => `
            <button type="button" class="xb-card" data-h="${x.hashId}" data-n="${x.name.replace(/"/g, "&quot;")}" data-p="piece">
              ${thumbHtml(x.hashId, x.name)}
              <div class="xb-name">${x.name}</div>
              <div class="xb-hash">${x.category}</div>
            </button>`).join("")}</div>
        </details>
      `;
      if (uniqueBodies.length) renderPager(uniqueBodies.length);
      else foot.innerHTML = `<span>Click a character body to apply its real 3D body</span>`;
    }

    body.querySelectorAll(".xb-thumb img").forEach((img) => {
      img.addEventListener("error", () => img.parentElement.classList.add("broken"), { once: true });
    });
    body.querySelectorAll("[data-h3d]").forEach((el) => {
      el.onclick = () => {
        const npcId = el.dataset.h3d;
        const kit = el.dataset.kit;
        const label = el.dataset.n;
        const keepY = window.scrollY;
        const lockY = () => { if (Math.abs(window.scrollY - keepY) > 8) window.scrollTo({ top: keepY, behavior: "instant" }); };
        state.lastHash = el.dataset.h;
        state.current.hair = { npcId, kit, hash: el.dataset.h, label, hasXenoThumb: !!el.querySelector("img[src*='xenoking']") };
        const who = state.gender === "male" ? "jason" : "lucia";
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.dataset.act = "ns-use";
        trigger.dataset.one = "hair";
        trigger.dataset.who = who;
        trigger.dataset.id = npcId;
        trigger.style.display = "none";
        document.body.appendChild(trigger);
        trigger.click();
        trigger.remove();
        lockY();
        setTimeout(lockY, 150);
        setTimeout(lockY, 420);
        // Auto-capture live tilted 3D head+hair snapshot onto this hairstyle card once rendered!
        clearTimeout(hairSnapTimer);
        hairSnapTimer = setTimeout(() => {
          if (hairBatchRunning || state.current.hair?.kit !== kit) return;
          const url = captureHeadSquareFrom3D();
          if (!url) return;
          saveHair3dThumb(g, kit, url);
          updateHairCardImg(kit, url);
        }, 2200);
        showToast(`3D Hair: ${label} (0x${kit.toUpperCase()}, face & body kept)`);
        body.querySelectorAll(".xb-card").forEach((c) => c.classList.toggle("active", c === el));
      };
    });
    body.querySelectorAll("[data-h]").forEach((el) => {
      if (el.dataset.h3d !== undefined) return;
      el.onclick = () => {
        if (el.dataset.p === "head") state.current.face = { hash: el.dataset.h, label: el.dataset.n };
        sendToViceLab({ part: el.dataset.p, hash: el.dataset.h, label: el.dataset.n });
        body.querySelectorAll(".xb-card").forEach((c) => c.classList.toggle("active", c === el));
      };
    });
    body.querySelectorAll("[data-ubody]").forEach((el) => {
      el.onclick = () => {
        const idx = Number(el.dataset.ubody);
        const ub = (state.bodyShapes?.[g] || []).find((x) => x.idx === idx);
        if (!ub) return;
        state.lastBodyIdx = idx;
        state.current.body = { idx, label: `Body #${ub.idx} (${ub.count} NPCs)` };
        applyExactBodyShape(ub.sliders, `Body #${ub.idx} (${ub.count} NPCs)`);
        body.querySelectorAll("[data-ubody]").forEach((c) => c.classList.toggle("active", c === el));
      };
    });
    body.querySelectorAll("[data-charbody]").forEach((el) => {
      el.onclick = () => {
        const name = el.dataset.charbody;
        const keepY = window.scrollY;
        const lockY = () => { if (Math.abs(window.scrollY - keepY) > 8) window.scrollTo({ top: keepY, behavior: "instant" }); };
        const searchBox = document.querySelector("input[data-ns-q]");
        if (!searchBox) {
          showToast(`Selected body: ${name} (open Character & Body)`);
          return;
        }
        searchBox.value = name;
        searchBox.dispatchEvent(new Event("input", { bubbles: true }));
        // Clear any previously staged sliders first so old Weight/Belly values don't double-stack on the new body!
        const resetSl = document.querySelector('.ns-sliders-table button[data-act="cl-sl-clear"]:not([disabled]), .ns-sliders-table button[data-act="cl-sl-reset"]:not([disabled])');
        if (resetSl) resetSl.click();

        setTimeout(() => {
          const allBtns = Array.from(document.querySelectorAll('button[data-act="ns-use"]:not([disabled])'));
          const matched = allBtns.filter((b) => (b.getAttribute("aria-label") || "").toLowerCase().includes(name.toLowerCase()));
          const pool = matched.length ? matched : allBtns;
          const pick = pool.find((b) => b.dataset.one === "body");
          if (pick) {
            pick.click();
            lockY();
            setTimeout(lockY, 180);
            setTimeout(lockY, 450);
            showToast(`Applied body only → ${name} (sliders reset, face kept)`);
          } else {
            showToast(`No body-only button for "${name}" (face kept)`);
          }
        }, 420);
        body.querySelectorAll("[data-charbody]").forEach((c) => c.classList.toggle("active", c === el));
      };
    });
    const SHAPE_MAP = {
      "Slim": { "Weight: back": -0.4, "Weight: belly": -0.4, "Weight: butt": -0.4, "Weight: calf": -0.2, "Weight: chest": -0.2, "Weight: forearm": -0.2, "Weight: hip": -0.4, "Weight: neck": -0.2, "Weight: obliques": -0.4, "Weight: shoulder": -0.2, "Weight: thigh": -0.4, "Weight: upper arm": -0.2 },
      "Very slim": { "Weight: back": -0.8, "Weight: belly": -0.8, "Weight: butt": -0.6, "Weight: calf": -0.6, "Weight: chest": -0.6, "Weight: forearm": -0.6, "Weight: hip": -0.6, "Weight: neck": -0.6, "Weight: obliques": -0.8, "Weight: shoulder": -0.6, "Weight: thigh": -0.8, "Weight: upper arm": -0.6 },
      "Heavy": { "Weight: back": 0.4, "Weight: belly": 0.6, "Weight: butt": 0.4, "Weight: calf": 0.4, "Weight: chest": 0.4, "Weight: forearm": 0.4, "Weight: hip": 0.6, "Weight: neck": 0.4, "Weight: obliques": 0.6, "Weight: shoulder": 0.2, "Weight: thigh": 0.6, "Weight: upper arm": 0.4 },
      "Huge": { "Weight: back": 0.8, "Weight: belly": 0.8, "Weight: butt": 0.8, "Weight: calf": 0.8, "Weight: chest": 0.6, "Weight: forearm": 0.8, "Weight: hip": 0.8, "Weight: neck": 0.6, "Weight: obliques": 0.8, "Weight: shoulder": 0.6, "Weight: thigh": 0.8, "Weight: upper arm": 0.8, "Muscle: back": 0.4, "Muscle: chest": 0.4, "Muscle: shoulder": 0.4 },
      "Athletic": { "Weight: belly": -0.2, "Weight: obliques": -0.2, "Muscle: back": 0.4, "Muscle: belly": 0.4, "Muscle: biceps": 0.4, "Muscle: butt": 0.4, "Muscle: calf": 0.4, "Muscle: chest": 0.4, "Muscle: forearm": 0.4, "Muscle: shoulder": 0.4, "Muscle: thigh": 0.4, "Muscle: triceps": 0.4, "Muscle: upper arm": 0.4 },
      "Bodybuilder": { "Weight: belly": -0.2, "Muscle: back": 0.8, "Muscle: belly": 0.6, "Muscle: biceps": 0.8, "Muscle: butt": 0.6, "Muscle: calf": 0.6, "Muscle: chest": 0.8, "Muscle: forearm": 0.6, "Muscle: hip": 0.4, "Muscle: neck": 0.6, "Muscle: obliques": 0.6, "Muscle: shoulder": 0.8, "Muscle: thigh": 0.8, "Muscle: triceps": 0.8, "Muscle: upper arm": 0.8 },
      "Max muscle": { "Muscle: back": 1.0, "Muscle: belly": 1.0, "Muscle: biceps": 1.0, "Muscle: butt": 1.0, "Muscle: calf": 1.0, "Muscle: chest": 1.0, "Muscle: forearm": 1.0, "Muscle: hip": 1.0, "Muscle: neck": 1.0, "Muscle: obliques": 1.0, "Muscle: shoulder": 1.0, "Muscle: thigh": 1.0, "Muscle: triceps": 1.0, "Muscle: upper arm": 1.0 },
      "Strongman": { "Weight: back": 0.6, "Weight: belly": 0.6, "Weight: chest": 0.6, "Weight: neck": 0.6, "Weight: obliques": 0.6, "Weight: shoulder": 0.6, "Weight: thigh": 0.6, "Weight: upper arm": 0.6, "Muscle: back": 0.8, "Muscle: biceps": 0.8, "Muscle: chest": 0.8, "Muscle: forearm": 0.8, "Muscle: neck": 0.8, "Muscle: shoulder": 0.8, "Muscle: thigh": 0.8, "Muscle: triceps": 0.8, "Muscle: upper arm": 0.8 },
    };
    body.querySelectorAll("[data-shape]").forEach((el) => {
      el.onclick = () => {
        const preset = SHAPE_MAP[el.dataset.shape];
        if (!preset) return;
        state.current.body = { idx: -1, label: `Preset: ${el.dataset.shape}` };
        applyExactBodyShape(preset, `Preset "${el.dataset.shape}"`);
        body.querySelectorAll("[data-shape]").forEach((b) => b.classList.toggle("active", b === el));
      };
    });
    body.querySelectorAll("[data-skinhex]").forEach((el) => {
      el.onclick = () => {
        const hex = el.dataset.skinhex;
        const label = el.dataset.label;
        navigator.clipboard?.writeText(hex).catch(() => {});
        const ok = applySkinToViceLab(hex, label);
        if (!ok) showToast(`Copied ${label}: ${hex} (no skin swatches visible)`);
        body.querySelectorAll(".xb-sw").forEach((c) => c.classList.toggle("active", c === el));
      };
    });
    body.querySelectorAll("[data-hairhex]").forEach((el) => {
      el.onclick = () => {
        const hex = el.dataset.hairhex;
        const label = el.dataset.label;
        const copyVal = el.dataset.copy;
        const keepY = window.scrollY;
        const lockY = () => { if (Math.abs(window.scrollY - keepY) > 8) window.scrollTo({ top: keepY, behavior: "instant" }); };
        navigator.clipboard?.writeText(copyVal).catch(() => {});
        body.querySelectorAll(".xb-sw").forEach((c) => c.classList.toggle("active", c === el));
        const target = hexToRgb(hex);
        if (!target) { showToast(`Copied ${label}: ${copyVal}`); return; }
        // Target ViceLab's REAL Hair colour buttons (#ns-hairc-box button[data-act="ns-haircolour"]) via --tone hex!
        const btns = Array.from(document.querySelectorAll('#ns-hairc-box button[data-act="ns-haircolour"]:not([disabled]), button.ns-hairc:not([disabled])'));
        let best = null, bestD = Infinity;
        for (const b of btns) {
          const tone = b.style?.getPropertyValue("--tone") || b.getAttribute("style") || "";
          const m = tone.match(/#[0-9a-fA-F]{6}/);
          const rgb = m ? hexToRgb(m[0]) : null;
          if (!rgb) continue;
          const d = Math.hypot(target[0] - rgb[0], target[1] - rgb[1], target[2] - rgb[2]);
          if (d < bestD) { bestD = d; best = b; }
        }
        if (best) {
          best.click();
          lockY();
          setTimeout(lockY, 150);
          showToast(`3D Hair colour: ${label} (${hex})`);
        } else {
          showToast(`Copied ${label}: ${copyVal} (open Experimental options)`);
        }
      };
    });
    body.querySelectorAll("[data-copy]").forEach((el) => {
      if (el.dataset.hairhex !== undefined) return;
      el.onclick = () => {
        navigator.clipboard?.writeText(el.dataset.copy).catch(() => {});
        showToast(`Copied ${el.dataset.label}: ${el.dataset.copy}`);
      };
    });
    enhanceViceLabCards();
  }

  function enhanceViceLabCards() {
    if (!state.db) return;
    const g = state.gender;
    const tones = state.db.skin?.[g]?.skinTone || [];
    const bodies = state.db.bodySliders?.[g]?.gameCharacterBodies || [];
    const faces = state.db.faces?.[g] || [];
    document.querySelectorAll(".ns-card").forEach((card) => {
      if (card.dataset.xbEnhanced === g) return;
      card.dataset.xbEnhanced = g;
      card.querySelector(".xb-card-meta")?.remove();

      const nameEl = card.querySelector(".ns-card-n");
      const rawName = (nameEl?.textContent || "").trim();
      const baseName = rawName.replace(/\s*\([FM]\)\s*$/i, "").replace(/…$/, "").trim().toLowerCase();

      const skinText = card.querySelector(".ns-card-skin")?.textContent || card.textContent || "";
      const hexMatch = skinText.match(/#[0-9a-fA-F]{6}/);
      let shadeInfo = "";
      if (hexMatch && tones.length) {
        const rgb = hexToRgb(hexMatch[0]);
        if (rgb) {
          let best = null, bestD = Infinity;
          for (const t of tones) {
            const tr = hexToRgb(t.hex);
            if (!tr) continue;
            const d = Math.hypot(rgb[0] - tr[0], rgb[1] - tr[1], rgb[2] - tr[2]);
            if (d < bestD) { bestD = d; best = t; }
          }
          if (best) shadeInfo = `XENO Skin ${best.index} (${best.hex})`;
        }
      }

      const bodyMatch = baseName ? bodies.find((b) => b.name.toLowerCase().includes(baseName) || baseName.includes(b.name.toLowerCase())) : null;
      const faceMatch = baseName ? faces.find((f) => f.name.toLowerCase() === baseName || (baseName.length >= 4 && f.name.toLowerCase().includes(baseName))) : null;

      const meta = document.createElement("div");
      meta.className = "xb-card-meta";
      meta.style.cssText = "margin-top:6px;padding-top:5px;border-top:1px dashed rgba(56,189,248,0.28);font-size:10px;color:#7dd3fc;display:flex;flex-wrap:wrap;gap:4px;align-items:center";
      const parts = [];
      if (shadeInfo) parts.push(`<span style="background:rgba(56,189,248,0.12);padding:2px 6px;border-radius:999px">${shadeInfo}</span>`);
      if (bodyMatch) parts.push(`<span style="background:rgba(236,72,153,0.16);color:#fbcfe8;padding:2px 6px;border-radius:999px">Body: ${bodyMatch.usageCount} NPCs</span>`);
      if (faceMatch) parts.push(`<span style="background:rgba(34,197,94,0.14);color:#bbf7d0;padding:2px 6px;border-radius:999px">ID: ${faceMatch.hashId.slice(0, 8)}</span>`);
      if (!parts.length) return;
      meta.innerHTML = parts.join("");
      const txtWrap = card.querySelector(".ns-card-txt") || card;
      txtWrap.appendChild(meta);
    });
  }

  let obsTimer = null;
  let selfMutating = false;
  const obs = new MutationObserver((mutations) => {
    if (selfMutating) return;
    const relevant = mutations.some((m) => {
      const target = m.target;
      if (!target || target.nodeType !== 1) return false;
      if (target.closest?.("#xeno-inline-host, #xb-toast, .xb-card-meta")) return false;
      return true;
    });
    if (!relevant) return;
    clearTimeout(obsTimer);
    obsTimer = setTimeout(() => {
      selfMutating = true;
      try {
        ensureHostMounted();
        enhanceViceLabCards();
      } finally {
        setTimeout(() => { selfMutating = false; }, 50);
      }
    }, 220);
  });

  function start() {
    ensureHostMounted();
    obs.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
