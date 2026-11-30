// Art Studio — the queue for artwork made with ChatGPT on a normal subscription (no API credits).
// Each slot shows its prompt, a button to open ChatGPT, and an upload that commits the image to the site repo.
import * as store from '../store.js';
import { esc, icon, toast, copyText } from '../ui.js';
import { ART_SLOTS, ART_STYLE } from '../art.js';
import * as WB from '../world-build.js';

let status = {};          // file -> 'mine' | 'placeholder' | 'empty'
let placeholderSizes = null;
let checking = false;
const previews = {};
let layout = null, liveModels = new Set();      // file -> data URL of an image just uploaded (shown until the site republishes)
const SITE_REPO = () => (store.get().settings.art && store.get().settings.art.repo) || `${store.get().settings.github.owner || 'DeCastroSilvaRecruiting'}/decastro-os`;
const square = (f) => /^(matthew|lizzie)\.png$/.test(f);
const fullPrompt = (s) => `${s.prompt}. ${ART_STYLE}. ${square(s.file) ? 'Square image, 1:1. If I attach a photo, base the likeness on it.' : 'Wide landscape banner, about 12:5 (for example 1536x640), subject centred with space at the top and bottom.'} Give me a PNG.`;

async function check() {
  if (checking) return; checking = true;
  try {
    try { layout = layout || await (await fetch('assets/models/world-layout.json', { cache: 'no-cache' })).json(); } catch { layout = { markers: [] }; }
    try { liveModels = new Set(((await (await fetch(`assets/models/manifest.json?t=${Date.now()}`, { cache: 'no-store' })).json()).models || []).filter((m) => !m.hide).map((m) => m.name)); } catch { liveModels = new Set(); }
    if (!placeholderSizes) { try { placeholderSizes = (await (await fetch(`assets/art/placeholders.json?t=${Date.now()}`, { cache: 'no-store' })).json()).sizes || {}; } catch { placeholderSizes = {}; } }
    await Promise.all(ART_SLOTS.map(async (s) => {
      try {
        const r = await fetch(`assets/art/${s.file}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
        if (!r.ok) { status[s.file] = 'empty'; return; }
        const len = +r.headers.get('content-length');
        status[s.file] = len && placeholderSizes[s.file] === len ? 'placeholder' : 'mine';
      } catch { status[s.file] = 'empty'; }
    }));
  } finally { checking = false; }
  const box = document.getElementById('art-studio');
  if (box) box.innerHTML = studioHTML();
}

const BADGE = { mine: ['green', 'Your art'], placeholder: ['gold', 'Claude placeholder'], empty: ['', 'Empty'] };
function card(s, big = false) {
  const st = status[s.file] || 'checking';
  const [tone, label] = BADGE[st] || ['', 'Checking…'];
  return `<div class="card art-card ${big ? 'art-next' : ''}">
    <div class="art-thumb ${square(s.file) ? 'sq' : ''}">${previews[s.file] ? `<img src="${previews[s.file]}" alt="${esc(s.where)}">` : st !== 'empty' ? `<img src="assets/art/${s.file}?v=${Date.now() % 100000}" alt="${esc(s.where)}" decoding="async">` : `<div class="art-empty">${icon('spark')}</div>`}</div>
    ${previews[s.file] ? '<div class="small muted" style="margin-top:6px">Uploaded. It shows in the Tower and the game once the site republishes, usually within 2 minutes.</div>' : ''}
    <div class="card-head" style="margin-top:10px"><h3>${esc(s.where)}</h3><div class="right"><span class="badge ${tone}">${label}</span></div></div>
    <div class="small muted"><code>${esc(s.file)}</code> · ${esc(s.size)}</div>
    <details style="margin:8px 0"><summary class="small">Prompt</summary><p class="small" style="margin:6px 0 0;white-space:pre-wrap">${esc(fullPrompt(s))}</p></details>
    <div class="row" style="gap:6px;flex-wrap:wrap">
      <button class="btn sm ${big ? 'primary' : ''}" data-act="copyPrompt" data-file="${s.file}">${icon('copy')} Copy prompt</button>
      <a class="btn sm" href="https://chatgpt.com/" target="_blank" rel="noopener">Open ChatGPT ${icon('arrow')}</a>
      <label class="btn sm">${icon('upload')} Upload<input type="file" accept="image/*" data-change="uploadArt" data-file="${s.file}" hidden></label>
    </div></div>`;
}

// ---------------------------------------------------------------- the real-world build queue
const worldState = () => (store.get().settings.art && store.get().settings.art.world) || {};
function worldRows() {
  const ws = worldState();
  return WB.worldParts(layout).map((p) => ({ p, st: WB.stageOf(p, status[p.art], liveModels, ws[p.key]), log: (ws[p.key] && ws[p.key].log) || [] }));
}
function nextWorld(rows) {
  const order = { build: 0, art: 1, refine: 2 };
  return rows.slice().sort((a, b) => (order[a.st.stage] - order[b.st.stage]) || ((a.st.pass || 0) - (b.st.pass || 0)))[0];
}
function stepChips(st, pass) {
  const done = { art: st.stage !== 'art', build: st.stage === 'refine' };
  return `<div class="wb-steps"><span class="wb-step ${done.art ? 'done' : st.stage === 'art' ? 'now' : ''}">1 · Concept art</span><span class="wb-step ${done.build ? 'done' : st.stage === 'build' ? 'now' : ''}">2 · 3D build</span><span class="wb-step ${st.stage === 'refine' ? 'now' : ''}">3 · Refine${st.stage === 'refine' ? ` · pass ${pass + 1}` : ''}</span></div>`;
}
function worldCard(r, big = false) {
  const { p, st } = r, pass = st.pass || 0;
  const what = st.stage === 'art' ? `Make the concept art in ChatGPT (slot ${p.art})` : st.stage === 'build' ? 'Build it in 3D with Claude in your Blender' : `Refine: ${WB.PASSES[Math.min(pass, WB.PASSES.length - 1)].title}`;
  const prompt = st.stage === 'art' ? null : WB.buildPrompt(p, st.stage === 'build' ? -1 : pass);
  const thumb = status[p.art] === 'mine' ? `<img src="${previews[p.art] || `assets/art/${p.art}?v=${Date.now() % 100000}`}" alt="" style="width:100%;border-radius:8px;display:block;margin-bottom:8px">` : '';
  return `<div class="card ${big ? 'art-next' : ''}">${big ? thumb : ''}
    <div class="card-head"><h3>${esc(p.title)}</h3><div class="right"><span class="badge ${st.stage === 'refine' ? 'green' : st.stage === 'build' ? 'gold' : ''}">${st.stage === 'refine' ? 'Live' : st.stage === 'build' ? 'Ready to build' : 'Needs art'}</span></div></div>
    ${stepChips(st, pass)}
    <p class="small" style="margin:8px 0"><b>Next:</b> ${esc(what)}</p>
    ${prompt ? `<details style="margin:0 0 8px"><summary class="small">Prompt for Claude</summary><p class="small" style="margin:6px 0 0;white-space:pre-wrap">${esc(prompt)}</p></details>` : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap">
      ${st.stage === 'art' ? `<button class="btn sm ${big ? 'primary' : ''}" data-act="copyPrompt" data-file="${p.art}">${icon('copy')} Copy ChatGPT prompt</button><a class="btn sm" href="https://chatgpt.com/" target="_blank" rel="noopener">Open ChatGPT ${icon('arrow')}</a>`
        : `<button class="btn sm ${big ? 'primary' : ''}" data-act="copyWorld" data-key="${p.key}">${icon('copy')} Copy prompt for Claude</button><a class="btn sm" href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude ${icon('arrow')}</a>`}
      ${st.stage === 'refine' ? `<button class="btn sm ghost" data-act="worldPassDone" data-key="${p.key}">${icon('check')} Pass done, next</button>` : ''}
    </div>
    ${r.log.length ? `<div class="small muted" style="margin-top:6px">${r.log.length} pass${r.log.length === 1 ? '' : 'es'} done · last ${esc(r.log[r.log.length - 1].date)}</div>` : ''}</div>`;
}
function worldHTML() {
  const rows = worldRows(), next = nextWorld(rows);
  const n = (k) => rows.filter((r) => r.st.stage === k).length;
  return `<h2 class="mt" style="font-size:18px">Real-world build</h2>
    <p class="small muted" style="margin:0 0 10px">Each part of the 3D world goes from concept art (ChatGPT) to a 3D build (Claude in your Blender) to refinement passes that never run out. Paste the prompt into a Claude chat that is linked to your computer with Blender open. When Claude publishes, the part shows as Live here and in the Nature Farm.</p>
    <div class="grid g3"><div class="card kpi"><div class="label">Live in 3D</div><div class="value gold">${n('refine')}/${rows.length}</div></div><div class="card kpi"><div class="label">Ready to build</div><div class="value">${n('build')}</div><div class="delta">concept art done</div></div><div class="card kpi"><div class="label">Need concept art</div><div class="value">${n('art')}</div></div></div>
    ${next ? `<div class="grid g2 mt">${worldCard(next, true)}<div class="card"><div class="card-head"><h3>How to run a build</h3></div><ol class="small" style="margin:0;padding-left:18px">
      <li style="margin-bottom:6px">Open Blender on your laptop, with the De Castro OS Bridge add-on 1.2 or later.</li>
      <li style="margin-bottom:6px">Tap <b>Copy prompt for Claude</b>, open a Claude chat linked to that computer, paste and send.</li>
      <li style="margin-bottom:6px">Claude builds in your Blender, checks it, and publishes. Watch it happen in Blender if you like.</li>
      <li>Refresh here: the part moves on. For refinements, tap <b>Pass done, next</b> to get the next prompt.</li></ol>
      <p class="small muted" style="margin:10px 0 0">Concept art steers every build, so get the picture right first. A new venture island appears here as soon as it has art.</p></div></div>` : ''}
    <details class="mt"><summary class="small"><b>All parts of the world</b> (${rows.length})</summary><div class="grid g3 mt">${rows.map((r) => worldCard(r)).join('')}</div></details>`;
}

function studioHTML() {
  const counts = { mine: 0, placeholder: 0, empty: 0 };
  ART_SLOTS.forEach((s) => { if (status[s.file]) counts[status[s.file]]++; });
  const order = { empty: 0, placeholder: 1, mine: 2 };
  const queue = ART_SLOTS.slice().sort((a, b) => (order[status[a.file]] ?? 1) - (order[status[b.file]] ?? 1));
  const next = queue.find((s) => status[s.file] !== 'mine');
  const can = store.ghConfigured();
  return `
    <div class="grid g3"><div class="card kpi hero"><div class="label">Your art</div><div class="value gold">${counts.mine}/${ART_SLOTS.length}</div><div class="delta">made in ChatGPT and uploaded</div></div>
      <div class="card kpi"><div class="label">Placeholders</div><div class="value">${counts.placeholder}</div><div class="delta">drawn by Claude, ready to replace</div></div>
      <div class="card kpi"><div class="label">Empty</div><div class="value">${counts.empty}</div><div class="delta">hidden in the app until filled</div></div></div>
    ${can ? '' : `<div class="callout gold small mt">Uploads from here need the GitHub token in <a href="#/settings">Settings &amp; Sync</a> with access to <b>${esc(SITE_REPO())}</b> (Contents: read and write). Until then, use <a href="https://github.com/${esc(SITE_REPO())}/upload/main/assets/art" target="_blank" rel="noopener">Upload on GitHub</a> and name the file exactly as shown.</div>`}
    ${worldHTML()}
    ${next ? `<h2 class="mt" style="font-size:18px">Next concept art</h2><div class="grid g2">${card(next, true)}<div class="card"><div class="card-head"><h3>How to do one</h3></div><ol class="small" style="margin:0;padding-left:18px">
      <li style="margin-bottom:6px">Tap <b>Copy prompt</b>, then <b>Open ChatGPT</b> and paste it. For the portraits, attach your photo too.</li>
      <li style="margin-bottom:6px">Ask for changes until you like it, then save the image.</li>
      <li style="margin-bottom:6px">Tap <b>Upload</b> on the slot and choose the image. It is resized and committed to your site for you.</li>
      <li>The site republishes in a few minutes; the art then appears in the Tower and the game.</li></ol>
      <p class="small muted" style="margin:10px 0 0">This uses your normal ChatGPT plan, no API credits. Your photos stay in ChatGPT: only the finished artwork is uploaded, and the site repository is public.</p></div></div>` : '<div class="callout green mt">Every slot has your own art. New slots will appear here as the world grows.</div>'}
    <div class="callout small mt">Making art in Blender? The <a href="https://github.com/DeCastroSilvaRecruiting/decastro-os/tree/main/blender" target="_blank" rel="noopener">De Castro OS Bridge add-on</a> renders each slot at the right size and publishes it here, and exports 3D models into the farm world.</div>
    <h2 class="mt" style="font-size:18px">All slots</h2>
    <div class="grid g3">${queue.map((s) => card(s)).join('')}</div>`;
}

/** Fit any image to the slot's shape (cover), export PNG and commit it with the GitHub contents API. */
async function uploadArt(file, slot) {
  const s = ART_SLOTS.find((x) => x.file === slot);
  const [w, h] = s.size.split('x').map(Number);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const k = Math.max(w / img.width, h / img.height), dw = img.width * k, dh = img.height * k;
  c.getContext('2d').drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const dataUrl = c.toDataURL('image/png'), b64 = dataUrl.split(',')[1];
  const g = store.get().settings.github, repo = SITE_REPO();
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${g.token}`, 'X-GitHub-Api-Version': '2022-11-28' };
  const url = `https://api.github.com/repos/${repo}/contents/assets/art/${slot}`;
  const cur = await fetch(`${url}?ref=main&t=${Date.now()}`, { headers, cache: 'no-store' });
  const sha = cur.ok ? (await cur.json()).sha : undefined;
  const r = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ message: `art: ${slot} from the Art Studio`, content: b64, branch: 'main', ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.json().catch(() => ({}))).message || r.statusText}`);
  previews[slot] = dataUrl;
}

export default {
  title: 'Art Studio',
  render() {
    setTimeout(check, 0);
    return `<div class="page-head"><div><div class="eyebrow">Build</div><h1>Art Studio</h1>
      <p>Your queue of artwork for the Tower world: title art, portraits of you and Lizzie, every workshop and every venture island. Make each piece in ChatGPT with the prompt here, upload it, and it appears in the app.</p></div>
      <div class="actions"><button class="btn" data-act="copyStyle">${icon('copy')} Copy house style</button><button class="btn" data-act="recheck">${icon('sync')} Refresh</button><a class="btn primary" href="https://chatgpt.com/" target="_blank" rel="noopener">Open ChatGPT ${icon('arrow')}</a></div></div>
      <div id="art-studio">${studioHTML()}</div>`;
  },
  actions: {
    copyPrompt(el) { const s = ART_SLOTS.find((x) => x.file === el.dataset.file); copyText(fullPrompt(s)); toast('Prompt copied: paste it into ChatGPT', 'ok'); },
    copyStyle() { copyText(`For every image in this chat use this style: ${ART_STYLE}.`); toast('House style copied', 'ok'); },
    recheck() { placeholderSizes = null; check(); },
    copyWorld(el) {
      const r = worldRows().find((x) => x.p.key === el.dataset.key); if (!r) return;
      copyText(WB.buildPrompt(r.p, r.st.stage === 'build' ? -1 : r.st.pass || 0));
      toast('Prompt copied: paste it into a Claude chat linked to your computer', 'ok');
    },
    worldPassDone(el) {
      const k = el.dataset.key;
      store.update((s) => { s.settings.art ||= {}; const w = (s.settings.art.world ||= {}); const e = (w[k] ||= { pass: 0, log: [] }); e.log.push({ date: new Date().toISOString().slice(0, 10), pass: e.pass }); e.pass += 1; }, { render: false });
      const box = document.getElementById('art-studio'); if (box) box.innerHTML = studioHTML();
      toast('Logged. The next refinement prompt is ready', 'ok');
    },
    async uploadArt(el) {
      const f = el.files && el.files[0], slot = el.dataset.file; if (!f) return;
      if (!store.ghConfigured()) { toast('Add your GitHub token in Settings & Sync first, or use Upload on GitHub', 'error'); window.open(`https://github.com/${SITE_REPO()}/upload/main/assets/art`, '_blank', 'noopener'); return; }
      toast(`Uploading ${slot}…`, 'ok');
      try { await uploadArt(f, slot); status[slot] = 'mine'; toast('Uploaded. Showing it here now; the rest of the app updates within about 2 minutes.', 'ok'); const box = document.getElementById('art-studio'); if (box) box.innerHTML = studioHTML(); }
      catch (e) { toast(`Upload failed: ${e.message}. Check that the token can write to ${SITE_REPO()}.`, 'error'); }
    },
  },
};
