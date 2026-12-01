// The Tower — the venture pipeline as a living, high-tech building, rendered in real time with WebGL2.
// Six stage floors rise from a seed vault in the soil to a lotus crown; every other module of the empire is a
// pavilion around the base, joined to the floors it powers by glowing sky-bridges. Layers show what needs you,
// what is done and how far the empire has come; the sky follows your local clock.
import * as store from '../store.js';
import * as K from '../knowledge.js';
import { esc, icon, compact, fnum, toast, confirmBox, copyText, today, fmtDate, uid, openForm } from '../ui.js';
import { realisticAvatar } from '../character.js';
import { recordMesh, grassPatch, groundState } from '../grass.js';
import { addAvatar, DEFAULT_AVATARS, SKIN, HAIR, HAIR_STYLES, FACIAL, TOPS, ACCESSORIES } from '../avatar.js';
import * as GW from '../game-world.js';
import * as WI from '../world-islands.js';
import { artImg } from '../art.js';
import { PERSONAS, personaPortrait } from '../personas.js';
import { RUBRIC } from '../seed.js';
import { FLOW, STAGE_INFO, readiness, nextStage, prevStage } from '../gates.js';
import { Renderer, skyAt, M, V, TAU, Mesh, box, sphere, hex, mt } from '../gl.js';
import * as T from '../farm-scene.js';
import { addModels } from '../models.js';
import { buildInterior, drawScreen, OFFICES } from '../interior.js';
import * as OFF from '../office.js';
import { buildBoards, drawWorldAtlas } from '../world-displays.js';
import { ESTATE_TOUR } from '../farm-tour.js';
import { game, LEVELS } from '../empire-game.js';
import { fxWarning, procureAlerts } from '../procure-data.js';

const { STAGE_COLOR, STAGE_NAME, GROUPS, SEV_COLOR } = T;
const MODULES = T.ALL_DEFS;
export const LAYERS = [['pipeline', 'Pipeline'], ['attention', 'Needs you'], ['progress', 'Done'], ['game', 'Empire']];
const SKIES = [['live', 'Live sky'], ['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night']];
let discovery = null;
let interior = null;   // { k, scene, cam, only, canvas, drawn } while inside a workshop or HQ studio
let studioKeep = null; // { k, at }: the studio you are in, so a page redraw puts you back in the room
/** Outdoor figure scale: people stand about a door's height beside the Cape Dutch buildings (interiors use full scale). */
const FIG = 0.42;

// ---------- Model ----------
const CAM0 = { base: 0.85, pitch: 0.85, zoom: 1, zoomT: 1, ty: 0.5, auto: false, swayAmp: 0.8, phase: 0 };
let cam = { ...CAM0, tt: [0, 0.5, 0], tc: [0, 0.5, 0] };
let selected = { kind: 'core', id: null };
let loop = null;
let wikiCount = 0;
let ptab = 'needs';
let curSc = null;
const tw = () => store.get().settings.tower || { sky: 'live', layer: 'pipeline' };
// ---------- game state (survives re-renders) ----------
const gameRT = { chars: {}, trail: [], at: null, wtab: 'learn', planV: null, arrivedAt: -10 };
const isPlay = () => !!tw().play;
const gs = () => store.get().settings.game || {};
const activeId = () => (gs().active === 'lizzie' ? 'lizzie' : 'matthew');
const otherId = () => (activeId() === 'matthew' ? 'lizzie' : 'matthew');
const avatarCfg = (id) => ({ ...DEFAULT_AVATARS[id], ...((gs().avatars || {})[id] || {}) });
let wikiArticles = [];
let characterView = false;
let tourIndex = null;
let scenicMode=false, cameraJourney=null;

function ensureChars() {
  for (const [id, deg] of [['matthew', 92], ['lizzie', 97]]) if (!gameRT.chars[id]) { const pos = GW.toXYZ(deg, GW.ringR(deg)); gameRT.chars[id] = { pos, yaw: Math.atan2(pos[0], pos[2]), path: [], goal: null, walk: 0, phase: 0, waveAt: 0 }; }
}

function gameCtx(s) {
  return { today: today(), deadlines: store.deadlines(14), wealth: store.wealth(), wikiCount, fxWarning: fxWarning(s), procureAlerts: procureAlerts(s), toBase: store.toBase };
}

function buildScene(s) {
  const ventures = [], perStage = {};
  for (const v of s.ventures) {
    const st = FLOW.includes(v.stage) ? v.stage : 'Parked';
    const n = (perStage[st] = (perStage[st] || 0) + 1) - 1;
    let pos;
    const center = T.stageCenter(st);
    pos = [center[0] + (n % 4 - 1.5) * 0.28, 0.55 + Math.floor(n / 4) * 0.14, center[2]];
    ventures.push({ kind: 'venture', id: v.id, v, stage: st, pos, score: store.ventureScore(v, RUBRIC), ready: readiness(v), color: STAGE_COLOR[st] });
  }
  const modules = MODULES.map((m) => ({ ...m, kind: 'module', id: m.k, color: GROUPS[m.group].color, base: T.polar(m.deg, m.r) }));
  const G = game(s, gameCtx(s));
  const sc = { ventures, modules, modIdx: Object.fromEntries(modules.map((m) => [m.k, m])), core: { kind: 'core', id: 'core' }, G };
  sc.stat = (o) => (o.kind === 'module' ? G.module(o.id) : o.kind === 'venture' ? G.venture(o.id) : o.kind === 'stage' ? G.stage(o.id, ventures.filter((x) => x.stage === o.id).map((x) => x.id)) : { needs: G.attention, done: G.events, xp: G.xp });
  return sc;
}

/** Links specific to one venture: which modules it touches right now. */
function ventureLinks(sc, vn) {
  const v = vn.v, s = store.get(), out = [];
  const add = (k, why) => { if (sc.modIdx[k]) out.push({ from: vn, to: sc.modIdx[k], why }); };
  if (s.queue.some((q) => q.venture === v.id)) add('claude', 'Research commissioned');
  if (v.entity) add('legal', `Entity: ${v.entity}`);
  if (v.entity && s.journal.some((j) => j.entity === v.entity)) add('finance', 'Books open');
  if (s.decisions.some((d) => `${d.title} ${d.context || ''}`.toLowerCase().includes(v.name.toLowerCase()))) add('math', 'Decision logged');
  if (+v.capitalRequired > 0) add('treasury', `Needs ${compact(+v.capitalRequired, store.base())}`);
  const rf = (s.rfqs || []).filter((r) => r.venture === v.id).length, po = (s.orders || []).filter((o) => o.venture === v.id).length;
  if (rf || po) add('procure', [rf && `${rf} request${rf === 1 ? '' : 's'}`, po && `${po} order${po === 1 ? '' : 's'}`].filter(Boolean).join(' · '));
  if (v.id === 'v_amazon' && (s.products || []).length) add('commerce', `${s.products.length} product lead${s.products.length === 1 ? '' : 's'}`);
  return out;
}

/** Which elements carry a beacon in the current layer, and how urgent each is. */
function beaconItems(sc, layer) {
  if (layer !== 'attention' && layer !== 'progress') return [];
  const out = [], maxSev = (arr) => arr.reduce((a, n) => Math.max(a, n.sev), 0);
  for (const m of sc.modules) {
    const st = sc.G.module(m.k);
    if (layer === 'attention' && st.needs.length) out.push({ kind: 'module', id: m.k, sev: maxSev(st.needs) });
    if (layer === 'progress' && st.done.length) out.push({ kind: 'module', id: m.k, sev: 0 });
  }
  for (const stg of ['Parked', ...FLOW]) {
    const st = sc.stat({ kind: 'stage', id: stg });
    if (layer === 'attention' && st.needs.length) out.push({ kind: 'stage', id: stg, sev: maxSev(st.needs) });
    if (layer === 'progress' && st.done.length) out.push({ kind: 'stage', id: stg, sev: 0 });
  }
  for (const vn of sc.ventures) {
    const st = sc.G.venture(vn.id);
    if (layer === 'attention' && st.needs.length) out.push({ kind: 'venture', id: vn.id, sev: maxSev(st.needs), pos: vn.pos });
    if (layer === 'progress' && st.done.length) out.push({ kind: 'venture', id: vn.id, sev: 0, pos: vn.pos });
  }
  return out;
}

const localHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; };
const skyHour = (mode) => (mode === 'day' ? 12.5 : mode === 'dusk' ? 17.55 : mode === 'night' ? 22 : localHour());

// ---------- ray picking ----------
function raySphere(o, d, c, r) { const oc = V.sub(o, c), b = V.dot(oc, d), cc = V.dot(oc, oc) - r * r, h = b * b - cc; if (h < 0) return null; const t = -b - Math.sqrt(h); return t > 0 ? t : (-b + Math.sqrt(h) > 0 ? -b + Math.sqrt(h) : null); }
function rayCyl(o, d, cx, cz, r, y0, y1) {
  const ox = o[0] - cx, oz = o[2] - cz, a = d[0] * d[0] + d[2] * d[2]; if (a < 1e-9) return null;
  const b = 2 * (ox * d[0] + oz * d[2]), c = ox * ox + oz * oz - r * r, disc = b * b - 4 * a * c; if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) { if (t <= 0) continue; const y = o[1] + d[1] * t; if (y >= y0 && y <= y1) return t; }
  return null;
}

// ---------- Renderer ----------
function start(canvas, overlay, panel) {
  if (loop) loop.stop();
  const stage = canvas.parentElement;
  let R;
  try { R = new Renderer(canvas); } catch (e) {
    // A busy GPU can time out compiling the shaders once; try again on a fresh canvas before giving up.
    if (!canvas.dataset.retried) { const c2 = canvas.cloneNode(); c2.dataset.retried = '1'; canvas.replaceWith(c2); setTimeout(() => { if (c2.isConnected) start(c2, overlay, panel); }, 600); return; }
    console.warn('The Nature Farm needs WebGL2:', e);
    overlay.remove(); canvas.remove();
    stage.insertAdjacentHTML('afterbegin', `<div class="eng-fallback"><b>The 3D farm needs WebGL 2.</b><br><span class="small muted">Your browser or device could not start it. Everything else on this page still works: the empire level, what needs you, the gates and the readiness table.</span></div>`);
    GW.setIslands(WI.islandSlots(store.get()));
    let sc0 = buildScene(store.get()); curSc = sc0; panel.innerHTML = panelHTML(sc0);
    loop = { stop(){cameraJourney=null;tourIndex=null;scenicMode=false;}, refresh() { sc0 = buildScene(store.get()); curSc = sc0; panel.innerHTML = panelHTML(sc0); }, select(s) { selected = s; panel.innerHTML = panelHTML(sc0); }, setLayer() { panel.innerHTML = panelHTML(sc0); }, panel() { panel.innerHTML = panelHTML(sc0); },
      walkTo(k) { gameRT.at = k; panel.innerHTML = panelHTML(sc0); }, setPlay() { panel.innerHTML = panelHTML(sc0); } };
    return;
  }
  interior = null;
  // the ground map for grass: every static and model mesh reports where it meets the ground
  R.onMesh = (m, o) => { if (o.tag === 'static' || o.tag === 'model') recordMesh(m); };
  const reg = T.buildStatic(R);
  const discoveryMarkers = GW.PLACES.map(place => {
    const position = GW.toXYZ(place.deg, place.doorR);
    const mesh = new Mesh();
    sphere(mesh, [position[0], .55, position[2]], .14, 8,
      {col:hex(place.k === 'hq' ? '#ffbe55' : '#58cfff'), mat:mt(.28,.15,.9,0)});
    const group = R.addGroup(mesh, {pass:'opaque', shadow:false, tag:'discovery'});
    group.hidden = true;
    return {place, position, group};
  });
  const discoveryButton = document.createElement('button');
  discoveryButton.className = 'btn sm';
  discoveryButton.dataset.act = 'startDiscovery';
  discoveryButton.textContent = 'Estate Discovery';
  canvas.parentElement.querySelector('.farm-camera-tools')?.append(discoveryButton);
  const discoveryStatus = document.createElement('div');
  discoveryStatus.className = 'farm-discovery-status';
  discoveryStatus.setAttribute('role', 'status');
  canvas.parentElement.append(discoveryStatus);
  const doorButton = document.createElement('button');
  doorButton.className = 'btn primary farm-door-btn'; doorButton.hidden = true;
  canvas.parentElement.append(doorButton);
  doorButton.addEventListener('click', (e) => { e.stopPropagation(); doorButton.blur(); if (interior) leaveStudio(); else if (gameRT.at && GW.WORKSHOPS[gameRT.at]) enterStudio(gameRT.at); });
  buildBoards(R, GW.PLACES.slice(0, 15), GW.toXYZ);
  const worldCanvas = document.createElement('canvas'); let worldDrawn = -1e9, worldKey = '';
  const worldData = () => {
    const boards = GW.PLACES.slice(0, 15).map((pl) => {
      const st = placeStat(sc, pl.k), open = tasksAt(pl.k).filter((x) => !x.done), needs = st.needs || [];
      return { title: (GW.WORKSHOPS[pl.k]?.title || pl.label).split(' · ')[0], accent: accentOf(pl.k), needs: needs.length, worst: needs.reduce((m, n) => Math.max(m, n.sev || 0), 0), next: open[0]?.text || needs[0]?.text || '', xp: Math.round(st.xp || 0) };
    });
    const all = GW.PLACES.slice(0, 15).flatMap((pl) => (placeStat(sc, pl.k).needs || []).map((n) => ({ ...n, k: pl.k })));
    const top = all.sort((a, b) => (b.sev || 0) - (a.sev || 0))[0], firstTask = GW.PLACES.map((pl) => ({ pl, x: tasksAt(pl.k).find((y) => !y.done) })).find((o) => o.x);
    const nxt = top ? { text: top.text, k: top.k } : firstTask ? { text: firstTask.x.text, k: firstTask.pl.k } : null;
    const lv = sc.G.level;
    return { boards, phone: { next: nxt?.text, where: nxt ? (GW.WORKSHOPS[nxt.k]?.title || '').split(' · ')[0] : '', level: lv.n, p: lv.p, needsTotal: all.length } };
  };
  const officeEl = document.createElement('div'); officeEl.className = 'office-console'; officeEl.hidden = true;
  canvas.parentElement.append(officeEl);
  const drawConsole = () => {
    if (!interior) { officeEl.hidden = true; return; }
    const k = interior.k, W0 = GW.WORKSHOPS[k], arts = (W0?.domain ? wikiArticles.filter((a) => a.domain === W0.domain) : wikiArticles.slice().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || ''))));
    const narrow = canvas.parentElement.clientWidth < 640;
    officeEl.hidden = false; officeEl.classList.toggle('folded', !OFF.ui.open); officeEl.classList.toggle('narrow', narrow); doorButton.classList.toggle('narrow', narrow); officeEl.style.setProperty('--acc', accentOf(k));
    const keepScroll = officeEl.querySelector('.oc-body')?.scrollTop || 0;
    officeEl.innerHTML = OFF.consoleHTML(k, { sc, stat: placeStat(sc, k), tasks: tasksAt(k), accent: accentOf(k), articles: arts, level: sc.G.level });
    const b = officeEl.querySelector('.oc-body'); if (b) b.scrollTop = keepScroll;
  };
  const updateDoor = () => {
    const k = interior ? interior.k : isPlay() && !characterView && gameRT.at && GW.WORKSHOPS[gameRT.at] && !gameRT.chars[activeId()].path.length ? gameRT.at : null;
    const label = !k ? '' : interior ? '← Step outside' : `Enter ${GW.WORKSHOPS[k].title.split(' · ')[0]} →`;
    if (doorButton.textContent !== label) doorButton.textContent = label;
    if (doorButton.hidden !== !k) doorButton.hidden = !k;
    doorButton.classList.toggle('inside', !!interior);
  };
  const ambient=T.buildAmbient(R),motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
  // Farmhouse and its ground-level entrance are part of the farm scene.
  const slots = T.buildDistricts(R, store.get()); GW.setIslands(slots);
  // Blender models (assets/models/manifest.json) load in the background and join the world when ready.
  // The finished estate is shown only once the Blender models are in, so the placeholder world never flashes up first.
  const veil = document.createElement('div'); veil.className = 'farm-veil';
  veil.innerHTML = '<div class="farm-veil-inner"><div class="farm-veil-ring"></div><div class="eyebrow">DE CASTRO ESTATE</div><div class="farm-veil-text">Preparing the estate…</div><div class="farm-veil-bar"><i></i></div></div>';
  if (!studioKeep) canvas.parentElement.append(veil);
  let revealed = false;
  const reveal = () => { if (revealed) return; revealed = true; veil.classList.add('gone'); setTimeout(() => veil.remove(), 800); };
  setTimeout(reveal, 20000);
  addModels(R, { reg, islands: slots, progress: (n, total) => { const b = veil.querySelector('.farm-veil-bar i'); if (b) b.style.width = `${Math.round((n / Math.max(1, total)) * 100)}%`; } })
    .then((rep) => { window.__dcModels = rep; rep.filter((x) => !x.ok).forEach((x) => console.warn(`Model ${x.name} did not load: ${x.error}`)); requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(reveal))); })
    .catch((e) => { console.error('Models:', e); reveal(); });
  ensureChars();
  // Realistic MPFB people take over from the stylised avatars as soon as their files load.
  const avs = { matthew: realisticAvatar(R, 'matthew', 'avatar', addAvatar(R, avatarCfg('matthew'), 'avatar'), avatarCfg('matthew')), lizzie: realisticAvatar(R, 'lizzie', 'avatar', addAvatar(R, avatarCfg('lizzie'), 'avatar'), avatarCfg('lizzie')) };
  const studioMesh=new Mesh();box(studioMesh,[0,-.01,0],12,.02,12,0,{col:hex('#c5bfaf'),mat:mt(.94,0,0,18)});
  const studioFloor=R.addGroup(studioMesh,{pass:'opaque',shadow:false,tag:'studio'});
  window.__dcTower = { cam: () => cam, select: (x) => loop?.select(x), sc: () => curSc, R, game: gameRT, walk: (k) => loop?.walkTo(k) };
  const ctx = overlay.getContext('2d');
  const root = document.documentElement;
  let sc = buildScene(store.get()), refs = null, vp = new Float32Array(16), view = new Float32Array(16);
  curSc = sc;
  let W = 0, H = 0, dpr = 1, colW = 168, hits = [], hover = null, running = true, lastInteract = 0;
  let light = false, env = skyAt(skyHour(tw().sky)), theme = { text: '#e8e6e0', muted: '#8b93a0' };
  let perks = T.buildPerks(R, sc.G.level.n), perkLevel = sc.G.level.n, beacons = [];
  const t0 = performance.now(); let last = t0;
  const drag = { on: false, x: 0, y: 0, moved: 0, pinch: 0 };
  const pointers = new Map();
  // Third-person play: WASD / arrows move the player relative to the camera, Shift runs, drag looks around.
  const held = new Set();
  const MOVE = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
  const tp = { dist: 1.5, moving: false };
  const thirdPerson = () => isPlay() && !characterView && !interior;
  // Adaptive resolution: hold the frame rate on modest GPUs by trading a little sharpness.
  const perf = { scale: 1, acc: 0, n: 0, at: 0 };
  const grass = { g: null, c: [1e9, 0, 1e9], ver: -1, at: 0 };

  function readTheme() {
    light = root.dataset.theme === 'light';
    const cs = getComputedStyle(root);
    theme = { text: cs.getPropertyValue('--text').trim() || (light ? '#1a1a1a' : '#e8e6e0'), muted: cs.getPropertyValue('--muted').trim() || '#8b93a0' };
  }
  readTheme();

  function resize() {
    const r = stage.getBoundingClientRect();
    W = Math.max(2, r.width); H = Math.max(2, r.height); dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    colW = isPlay() || scenicMode ? 0 : W < 620 ? 112 : 168;
    R.resize(W, H, (R.softwareRenderer ? Math.min(dpr,.85) : dpr) * perf.scale);
    overlay.width = Math.floor(W * dpr); overlay.height = Math.floor(H * dpr);
  }
  const ro = new ResizeObserver(resize); ro.observe(stage); resize();

  function rebuildDynamic() {
    const vn = selected.kind === 'venture' ? sc.ventures.find((x) => x.id === selected.id) : null;
    const links = vn ? ventureLinks(sc, vn).map((L) => ({ from: L.from, to: { k: L.to.k }, why: L.why, mod: L.to })) : [];
    refs = T.buildVentures(R, sc, links);
    refs.linkMeta = links;
    beacons = T.buildBeacons(R, beaconItems(sc, tw().layer));
    if (sc.G.level.n !== perkLevel) { perks = T.buildPerks(R, sc.G.level.n); perkLevel = sc.G.level.n; }
  }
  rebuildDynamic();

  const ease = (g, dim, hl, k) => { if (!g) return; g.dim += (dim - g.dim) * k; g.hl += (hl - g.hl) * k; };

  function stepChars(dt, t) {
    const act = gameRT.chars[activeId()], fol = gameRT.chars[otherId()];
    // follower trails the active character, then stands beside it
    const lastT = gameRT.trail[gameRT.trail.length - 1];
    if (!lastT || V.len(V.sub(act.pos, lastT)) > 0.06) { gameRT.trail.push(act.pos.slice()); if (gameRT.trail.length > 80) gameRT.trail.shift(); }
    const gap = V.len([act.pos[0] - fol.pos[0], 0, act.pos[2] - fol.pos[2]]);
    if (act.path.length && gap > 0.34 && gameRT.trail.length > 6) { fol.path = [gameRT.trail[gameRT.trail.length - 6]]; fol.goal = null; }
    else if (!act.path.length && !fol.path.length && gap > 0.42) { const q = GW.toPolar(act.pos), side = q.r > 5.2 ? GW.toXYZ(q.deg + 2.0, q.r) : GW.toXYZ(q.deg, Math.min(5.0, q.r + 0.2)); fol.path = [side]; fol.goal = { faceTo: act }; }
    for (const id of ['matthew', 'lizzie']) {
      const c = gameRT.chars[id];
      if (c.path.length) {
        const tg = c.path[0], dx = tg[0] - c.pos[0], dz = tg[2] - c.pos[2], dist = Math.hypot(dx, dz), end = c.path[c.path.length - 1], far = Math.hypot(end[0] - c.pos[0], end[2] - c.pos[2]), sp = (id === activeId() ? 1.25 : 1.45) * (1 + Math.min(1.6, far / 5)) * dt;
        if (dist <= sp) { c.pos = tg.slice(); c.path.shift(); } else { c.pos = [c.pos[0] + (dx / dist) * sp, c.pos[1] + (tg[1] - c.pos[1]) * Math.min(1, sp / dist), c.pos[2] + (dz / dist) * sp]; }
        if (dist > 1e-4) { let d = Math.atan2(dx, dz) - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.yaw += d * Math.min(1, dt * 10); }
        c.phase += Math.min(dist, sp) * 17 / FIG; c.walk += (1 - c.walk) * Math.min(1, dt * 8);
        if (!c.path.length) arrive(id, c, t);
      } else c.walk += (0 - c.walk) * Math.min(1, dt * 6);
      if (!c.path.length && c.faceYaw != null) { let d = c.faceYaw - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.yaw += d * Math.min(1, dt * 6); }
    }
  }
  function arrive(id, c, t) {
    const g = c.goal; c.goal = null;
    if (!g) { c.faceYaw = null; return; }
    if (g.faceTo) { c.faceYaw = Math.atan2(g.faceTo.pos[0] - c.pos[0], g.faceTo.pos[2] - c.pos[2]); return; }
    const centre = g.k === 'hq' ? [0, 0, 0] : g.island ? T.polar(g.deg, WI.ISLAND_DIST + 1) : T.polar(g.deg, (MODULES.find((m) => m.k === g.k) || {}).r || 5.7);
    c.faceYaw = Math.atan2(centre[0] - c.pos[0], centre[2] - c.pos[2]);
    if (id === activeId() && GW.WORKSHOPS[g.k]) toast(`At ${GW.WORKSHOPS[g.k].title.split(' · ')[0]}: tap Enter or the building to go inside`, 'info');
    if (id === activeId()) { c.waveAt = t; gameRT.at = g.k; gameRT.wtab = 'learn'; selected = { kind: 'core', id: null }; panel.innerHTML = panelHTML(sc); }
  }
  function walkTo(k, spot) {
    tourIndex=null; if (interior) leaveStudio();
    const c = gameRT.chars[activeId()], place = k ? GW.placeOf(k) : null;
    if (k && !place) return;
    characterView=false;cam.zoomT=.1;cam.pitch=.3;
    c.path = GW.route(c.pos, place || spot); if(!c.path.length){toast('Choose a clear spot on the farm or a workshop entrance.','info');return;} c.goal = place; c.faceYaw = null;
    gameRT.at = null; selected = { kind: 'core', id: null }; panel.innerHTML = panelHTML(sc);
  }

  // ---------- walk-in studios ----------
  const accentOf = (k) => OFFICES[k]?.accent || GROUPS[GW.placeOf(k)?.group]?.color || '#6fa0d8';
  const stageCounts = () => FLOW.map((name) => ({ name, count: sc.ventures.filter((x) => x.stage === name).length }));
  function screenData(k) {
    const W0 = GW.WORKSHOPS[k] || { title: 'Venture HQ', theme: '', lessons: [] }, st = placeStat(sc, k), learned = gs().learned || {}, now = new Date(), weeks = Array(8).fill(0);
    for (const e of st.done || []) { if (!e.date) continue; const ago = Math.floor((now - new Date(e.date)) / (7 * 864e5)); if (ago >= 0 && ago < 8) weeks[7 - ago]++; }
    return { accent: accentOf(k), kind: k === 'hq' ? 'Venture HQ' : 'Workshop studio', title: W0.title, theme: W0.theme || '',
      clock: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), date: now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase(),
      level: sc.G.level, needs: st.needs || [], done: (st.done || []).length, xp: Math.round(st.xp || 0), tasks: tasksAt(k).filter((x) => !x.done).length,
      lessons: [(W0.lessons || []).filter(([id]) => learned[`${k}.${id}`]).length, (W0.lessons || []).length], weeks,
      deco: OFFICES[k]?.deco, stages: stageCounts(), articles: wikiArticles.slice().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || ''))).map((a) => a.title).slice(0, 14),
      entities: (store.get().entities || []).map((e) => e.name).filter(Boolean).slice(0, 4) };
  }
  function enterStudio(k) {
    if (!GW.WORKSHOPS[k]) return;
    tourIndex = null; characterView = false; cameraJourney = null;
    const pillars = GW.PLACES.filter((p) => p.k !== 'hq').map((p) => ({ h: placeStat(sc, p.k).needs.length * 0.06, on: p.k === k }));
    const scene = buildInterior(R, { k, pillars, stages: stageCounts() });
    interior = { k, scene, canvas: document.createElement('canvas'), drawn: -1e9, cam: { yaw: scene.view.yaw, pitch: scene.view.pitch, dist: scene.view.dist, distT: scene.view.dist } };
    interior.only = new Set([...scene.groups, ...avs.matthew.groups, ...avs.lizzie.groups]);
    interior.fx = [];
    gameRT.at = k; studioKeep = { k, at: Date.now() }; panel.innerHTML = panelHTML(sc); drawConsole(); reveal();
  }
  function leaveStudio() { if (!interior) return; interior = null; studioKeep = null; R.removeTag('interior'); panel.innerHTML = panelHTML(sc); drawConsole(); }
  function officeAct(op, el) {
    if (!interior) return;
    const r = OFF.act(op, el, interior.k);
    if (r && (r.xp || r.msg) && !['tab', 'fold'].includes(op)) { refresh(); interior.drawn = -1e9; }
    if (r?.xp) interior.fx.push({ text: `+${r.xp} XP`, sub: r.msg, t0: performance.now(), big: !!r.big });
    if (r?.msg) toast(r.xp ? `${r.msg}: +${r.xp} XP` : r.msg, r.bad ? 'warn' : 'ok');
    drawConsole();
  }
  function driveKeys(dt) {
    let ix = 0, iz = 0;
    for (const code of held) { const m = MOVE[code]; if (m === 'f') iz += 1; else if (m === 'b') iz -= 1; else if (m === 'r') ix += 1; else if (m === 'l') ix -= 1; }
    const c = gameRT.chars[activeId()];
    tp.moving = !!(ix || iz);
    if (!tp.moving) return;
    const fx = -Math.cos(cam.base), fz = -Math.sin(cam.base), rx = -fz, rz = fx;
    let dx = fx * iz + rx * ix, dz = fz * iz + rx * 0 + rz * ix; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const run = held.has('Shift'), sp = (run ? 1.9 : 0.95) * dt;
    if (c.path.length) { c.path = []; c.goal = null; }
    c.faceYaw = null; cameraJourney = null; tourIndex = null;
    let nx = c.pos[0] + dx * sp, nz = c.pos[2] + dz * sp;
    if (GW.groundBlocked(nx, nz)) {               // slide along whatever is in the way
      if (!GW.groundBlocked(nx, c.pos[2])) nz = c.pos[2];
      else if (!GW.groundBlocked(c.pos[0], nz)) nx = c.pos[0];
      else { nx = c.pos[0]; nz = c.pos[2]; }
    }
    const moved = Math.hypot(nx - c.pos[0], nz - c.pos[2]);
    c.pos = [nx, GW.yAt(Math.hypot(nx, nz)), nz];
    let d = Math.atan2(dx, dz) - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.yaw += d * Math.min(1, dt * 12);
    c.walk += (1 - c.walk) * Math.min(1, dt * 10); c.phase += moved * 17 / FIG;
    // the nearest doorway within reach becomes the place you can enter
    let best = null, bd = 0.75;
    for (const pl of [...GW.PLACES, ...GW.islands()]) { const q = GW.toXYZ(pl.deg, pl.doorR), dd = Math.hypot(q[0] - nx, q[2] - nz); if (dd < bd) { bd = dd; best = pl; } }
    const k = best ? best.k : null;
    if (k !== gameRT.at) { gameRT.at = k; if (k) { gameRT.wtab = 'learn'; selected = { kind: 'core', id: null }; } panel.innerHTML = panelHTML(sc); }
    lastInteract = performance.now();
  }
  const onKeyUp = (e) => { held.delete(e.code); if (e.key === 'Shift') held.delete('Shift'); };
  const clearKeys = () => held.clear();
  const onKey = (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if (!typing && thirdPerson() && (MOVE[e.code] || e.key === 'Shift')) {
      if (e.key === 'Shift') held.add('Shift'); else { held.add(e.code); e.preventDefault(); }
      if (!tp.hinted) { tp.hinted = true; }
      return;
    }
    if (e.key === 'Escape' && interior && !typing) leaveStudio();
    else if ((e.key === 'e' || e.key === 'E' || e.key === 'Enter') && !interior && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName || '') && isPlay() && gameRT.at && GW.WORKSHOPS[gameRT.at]) enterStudio(gameRT.at);
  };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', clearKeys);
  function renderInterior(now, t, dt) {
    const I = interior, S = I.scene;
    if (now - I.drawn > 1000) { I.drawn = now; drawScreen(I.canvas, screenData(I.k)); R.setScreen(I.canvas); }
    const face = (p) => Math.atan2(S.spots.screen[0] - p[0], S.spots.screen[2] - p[2]);
    avs[activeId()].pose(S.spots.active, face(S.spots.active), { t, talk: 0.5 + 0.5 * Math.sin(t * 0.7) > 0.8 ? 1 : 0 });
    avs[otherId()].pose(S.spots.other, face(S.spots.other) + 0.5, { t });
    const ic = I.cam; ic.dist += (ic.distT - ic.dist) * (1 - Math.exp(-dt * 0.008));
    const cp = Math.cos(ic.pitch), dir = [cp * Math.cos(ic.yaw), Math.sin(ic.pitch), cp * Math.sin(ic.yaw)];
    let reach = ic.dist;   // keep the camera inside the walls
    for (let i = 0; i < 3; i++) { if (dir[i] > 1e-4) reach = Math.min(reach, (S.bounds.max[i] - S.target[i]) / dir[i]); else if (dir[i] < -1e-4) reach = Math.min(reach, (S.bounds.min[i] - S.target[i]) / dir[i]); }
    const eye = V.add(S.target, V.mul(dir, Math.max(0.25, reach)));
    view = M.look(eye, S.target, [0, 1, 0]);
    const proj = M.persp((56 * Math.PI) / 180, W / H, 0.03, 60);
    const pulse = (I.fx || []).reduce((m, f) => Math.max(m, 1 - (now - f.t0) / 700), 0);
    const e = skyAt(skyHour(tw().sky));
    Object.assign(e, { cloud: 0, groundY: -0.06, islandR: 0, uSand: [0.28, 0.34, 0.22], uFog: 0, uSunDir: V.norm([0.35, 1, 0.25]), uSunCol: [1.7, 1.66, 1.58], uAmbSky: [0.2, 0.22, 0.27], uAmbGnd: [0.07, 0.07, 0.08], bloom: 0.7, bloomThresh: 1.0, exposure: 1.0, grade: [1.0, 1.0, 1.03] });
    try { vp = R.render({ view, proj, eye, t, motionTime: motionPreference.matches ? 0 : t, env: e, sunTarget: S.center, shadowRadius: 4.2, only: I.only, lights: pulse > 0 ? S.lights.map((L) => ({ ...L, c: L.c.map((x) => x * (1 + pulse * 1.4)) })) : S.lights }); } catch (err) { console.error(err); stop(); return; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); hits = [];
    const title = (GW.WORKSHOPS[I.k]?.title || 'Studio').split(' · ')[0], msg = `Inside ${title} · drag to look around · Esc to step outside`;
    I.fx = (I.fx || []).filter((f) => now - f.t0 < 2200);
    for (const f of I.fx) {
      const u = (now - f.t0) / 2200, a = u < 0.15 ? u / 0.15 : 1 - Math.max(0, (u - 0.55) / 0.45), y = H * 0.42 - u * 70;
      ctx.globalAlpha = Math.max(0, a); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `800 ${f.big ? 46 : 34}px Inter, system-ui, sans-serif`; ctx.fillStyle = '#ffe39a'; ctx.shadowColor = 'rgba(255,200,80,0.8)'; ctx.shadowBlur = 24;
      ctx.fillText(f.text, W * 0.36, y); ctx.shadowBlur = 0;
      if (f.sub) { ctx.font = '600 14px Inter, system-ui, sans-serif'; ctx.fillStyle = '#f3efe6'; ctx.fillText(f.sub, W * 0.36, y + (f.big ? 36 : 28)); }
      ctx.globalAlpha = 1;
    }
    ctx.font = '600 11.5px Inter, system-ui, sans-serif'; const tw0 = ctx.measureText(msg).width + 24;
    ctx.fillStyle = 'rgba(10,14,20,0.72)'; ctx.beginPath(); ctx.roundRect?.((W - tw0) / 2, 62, tw0, 26, 13); ctx.fill();
    ctx.fillStyle = '#e8e6e0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(msg, W / 2, 75);
    overlay.style.cursor = drag.on ? 'grabbing' : 'grab';
  }

  function frame(now) {
    if (!running) return;
    if (!canvas.isConnected) { stop(); return; }
    const elapsed=Math.max(0,now-last);
    if (document.visibilityState === 'visible' && now - t0 > 6000 && elapsed < 250) {
      perf.acc += elapsed; perf.n++;
      if (now - perf.at > 2500 && perf.n > 20) {
        const avg = perf.acc / perf.n, before = perf.scale;
        if (avg > 30) perf.scale = Math.max(0.6, perf.scale - 0.1); else if (avg < 17) perf.scale = Math.min(1, perf.scale + 0.1);
        if (perf.scale !== before) resize();
        perf.acc = 0; perf.n = 0; perf.at = now;
      }
    }const dt = Math.min(64,elapsed); last = now; const t = Math.max(0, now - t0) / 1000, k = 1 - Math.exp(-dt * 0.008);
    if ((root.dataset.theme === 'light') !== light) readTheme();
    env = skyAt(skyHour(tw().sky)); env.groundY = -0.32; env.islandR = 0; env.uSand = [0.28, 0.34, 0.22]; env.bloom *= 0.35;
    const layer = tw().layer;

    ambient.animate(motionPreference.matches?0:t);
    // ---- characters
    const P = isPlay();
    // Substeps preserve walking speed on slower renderers without jumping after tab suspension.
    let simulation=Math.min(elapsed/1000,.5);
    while(simulation>0.000001){const step=Math.min(simulation,.04);stepChars(step,t);simulation-=step;}
    if (thirdPerson()) driveKeys(Math.min(elapsed / 1000, 0.1)); else tp.moving = false;
    for (const id of ['matthew', 'lizzie']) {
      const c = gameRT.chars[id], wave = Math.max(0, 1 - Math.abs(t - c.waveAt - 0.9) / 0.9) * (c.waveAt ? 1 : 0);
      // standing still for a moment outdoors, the player checks the phone (it shows the next mission)
      c.idleT = c.path.length || c.walk > 0.05 ? 0 : (c.idleT || 0) + Math.min(elapsed, 100) / 1000;
      const wantPhone = id === activeId() && !characterView && !interior && c.idleT > 1.6 && wave < 0.01 ? 1 : 0;
      c.phoneA = (c.phoneA || 0) + (wantPhone - (c.phoneA || 0)) * Math.min(1, elapsed * 0.004);
      avs[id].pose(c.pos, c.yaw, { walk: c.walk, phase: c.phase, wave: Math.min(1, wave * 1.6), t, scale: characterView ? 1 : FIG, phone: c.phoneA, skin: !characterView || id === activeId() });
    }
    if (P) {
      const a = gameRT.chars[activeId()].pos;
      cam.tt = [a[0], a[1] + (characterView ? 0.38 : 0.38 * FIG + 0.03), a[2]];
      if (thirdPerson()) {
        cam.tt = [a[0], a[1] + 0.3 * FIG + 0.06, a[2]];
        // walking forward swings the camera in behind the player
        const c = gameRT.chars[activeId()];
        if (tp.moving && !drag.on && (held.has('KeyW') || held.has('ArrowUp'))) { const behind = Math.atan2(-Math.cos(c.yaw), -Math.sin(c.yaw)); let d = behind - cam.base; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.base += d * (1 - Math.exp(-dt * 0.0022)); }
      } else if (!characterView && !drag.on && now - lastInteract > 2500) { const ar = GW.toPolar(a).r, want = Math.atan2(a[2], a[0]) + (ar > WI.RIM + 1 ? Math.PI + 0.35 : ar < 5.2 ? 0.55 : 0.12); let d = want - cam.base; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.base += d * (1 - Math.exp(-dt * 0.0016)); }
    }
    // grass grows around the player in third-person play
    if (thirdPerson()) {
      const a = gameRT.chars[activeId()].pos;
      if (Math.hypot(a[0] - grass.c[0], a[2] - grass.c[2]) > 0.8 || (grass.ver !== groundState.version && now - grass.at > 1500)) {
        R.removeTag('grass'); grass.c = a.slice(); grass.ver = groundState.version; grass.at = now;
        const patch = grassPatch(a, { radius: perf.scale < 0.85 ? 2.1 : 2.6, density: perf.scale < 0.85 ? 450 : 700 });
        grass.g = patch.empty ? null : R.addGroup(patch, { pass: 'foliage', shadow: false, tag: 'grass' });
      }
      if (grass.g) grass.g.hidden = false;
    } else if (grass.g) grass.g.hidden = true;
    updateDoor();
    if (interior) { worldDrawn = -1e9; worldKey = ''; renderInterior(now, t, dt); requestAnimationFrame(frame); return; }
    if (now - worldDrawn > 2000) { worldDrawn = now; try { const wd = worldData(), key = JSON.stringify(wd); if (key !== worldKey) { worldKey = key; drawWorldAtlas(worldCanvas, wd); R.setScreen(worldCanvas); } } catch (err) { console.warn('World displays:', err); } }
    if(characterView){
      env=skyAt(10);env.bloom=.08;env.groundY=-99;env.islandR=0;env.uAmbSky=[.5,.5,.46];env.uAmbGnd=[.25,.22,.18];env.uSunCol=[1.5,1.4,1.2];env.uSunDir=V.norm([-.4,.8,1]);
      const p=gameRT.chars[activeId()].pos;studioFloor.model[12]=p[0];studioFloor.model[13]=p[1]-.001;studioFloor.model[14]=p[2];
    }
    if(cameraJourney){
      const j=cameraJourney,u=motionPreference.matches?1:Math.min(1,(now-j.at)/1400),e=1-Math.pow(1-u,3);
      cam.base=j.from.base+(j.to.base-j.from.base)*e;cam.pitch=j.from.pitch+(j.to.pitch-j.from.pitch)*e;cam.zoom=cam.zoomT=j.from.zoom+(j.to.zoom-j.from.zoom)*e;
      cam.tt=cam.tc=j.from.target.map((v,i)=>v+(j.to.target[i]-v)*e);if(u===1)cameraJourney=null;
    }
    if (P && discovery && !characterView) {
      const player = gameRT.chars[activeId()].pos;
      for (const {place, position} of discoveryMarkers) {
        if (Math.hypot(player[0] - position[0], player[2] - position[2]) > .68) continue;
        if (place.k !== 'hq') discovery.visited.add(place.k);
        else if (discovery.visited.size === discoveryMarkers.length - 1) discovery.complete = true;
      }
    }
    const countFound = discovery?.visited.size ?? 0;
    const totalMarkers = discoveryMarkers.length - 1;
    for (const {place, group} of discoveryMarkers) {
      group.hidden = !P || !discovery || discovery.complete || characterView ||
        (place.k === 'hq' ? countFound !== totalMarkers : discovery.visited.has(place.k));
      if (!group.hidden) group.model[13] = motionPreference.matches ? 0 : Math.sin(now / 430) * .09;
    }
    if (discoveryStatus) {
      const message = !discovery || !P || characterView || interior ? '' : discovery.complete
        ? 'Estate Discovery complete. All landmarks visited.'
        : countFound === totalMarkers ? 'All landmarks visited. Follow the gold beacon back to Venture HQ.'
        : `Estate Discovery · ${countFound}/${totalMarkers} · Walk to the blue beacons.`;
      if (discoveryStatus.textContent !== message) discoveryStatus.textContent = message;
    }

    // ---- camera
    if (cam.auto && !P && !drag.on && now - lastInteract > 3500) cam.phase += dt * 0.00022;
    cam.zoom += (cam.zoomT - cam.zoom) * (1 - Math.exp(-dt * 0.005));
    for (let i = 0; i < 3; i++) cam.tc[i] += (cam.tt[i] - cam.tc[i]) * (1 - Math.exp(-dt * 0.005));
    const yaw = cam.base + Math.sin(cam.phase) * cam.swayAmp * (cam.auto && !P ? 1 : 0);
    const fov = ((characterView ? 24 : thirdPerson() ? 48 : 34) * Math.PI) / 180, aspEff = Math.max(0.3, (W - colW) / H);
    const fit = Math.max(21 / (2 * Math.tan(fov / 2)), 23 / (2 * Math.tan(fov / 2) * aspEff));
    const tpv = thirdPerson() && !cameraJourney, dist = tpv ? tp.dist : fit * cam.zoom, cp = Math.cos(cam.pitch), eye = [cam.tc[0] + dist * cp * Math.cos(yaw), cam.tc[1] + dist * Math.sin(cam.pitch), cam.tc[2] + dist * cp * Math.sin(yaw)];
    view = M.look(eye, cam.tc, [0, 1, 0]);
    const proj = M.shiftX(M.persp(fov, W / H, tpv ? 0.12 : 0.5, 220), -colW / W);

    // ---- focus state and uniforms
    const sel = selected;
    const selVenture = sel.kind === 'venture' ? sc.ventures.find((x) => x.id === sel.id) : null;
    const focusMod = sel.kind === 'module' ? sc.modIdx[sel.id] : null;
    const focusStage = sel.kind === 'stage' ? sel.id : null;
    const vlinks = selVenture ? ventureLinks(sc, selVenture) : [];
    const any = !!(focusMod || focusStage || selVenture);
    const isSel = (o) => sel.kind === o.kind && sel.id === o.id;
    const isHov = (o) => hover && hover.kind === o.kind && hover.id === o.id;
    const hlOf = (o) => (isSel(o) ? 1 : isHov(o) ? 0.55 : 0);
    const flagged = new Set(beacons.map((b) => `${b.kind}:${b.id}`));
    const layerDim = (kind, id) => ((layer === 'attention' || layer === 'progress') && !any ? (flagged.has(`${kind}:${id}`) ? 1 : 0.5) : 1);
    const floorFocus = (st) => (focusStage ? (focusStage === st ? 1 : 0.35) : focusMod ? (focusMod.feeds.includes(st) ? 1 : 0.35) : selVenture ? (selVenture.stage === st ? 1 : 0.4) : layerDim('stage', st));
    const modLit = (m) => (!any ? layerDim('module', m.k) > 0.6 : focusMod === m || (focusStage && m.feeds.includes(focusStage)) || (selVenture && vlinks.some((L) => L.to === m)));
    const count = (st) => sc.ventures.filter((x) => x.stage === st).length;

    FLOW.forEach((st, i) => { const o = { kind: 'stage', id: st }, d = floorFocus(st), h = hlOf(o), occ = count(st) > 0 ? 0.9 : 0.1; for (const g of reg.floors[i]) { ease(g, d, h, k); g.occ += (occ - g.occ) * k; } });
    if (reg.exo) ease(reg.exo, any ? 0.8 : 1, 0, k);
    for (const g of reg.crown) ease(g, floorFocus('Scale'), hlOf({ kind: 'stage', id: 'Scale' }), k);
    const vo = { kind: 'stage', id: 'Parked' }; for (const g of reg.vault) ease(g, focusStage && focusStage !== 'Parked' ? 0.5 : 1, hlOf(vo), k);
    for (const m of sc.modules) for (const g of reg.modules[m.k] || []) ease(g, modLit(m) ? 1 : 0.35, hlOf(m), k);
    for (const b of reg.bridges) { const m = sc.modIdx[b.m], on = (focusMod && focusMod === m) || (focusStage && focusStage === b.st); ease(b.g, on ? 1 : any ? 0.12 : 0.55, on ? 1 : 0, k); }
    for (const my of reg.myc) { const on = focusMod && (focusMod.k === my.from || focusMod.k === my.to); ease(my.g, on ? 1 : any ? 0.2 : 0.6, on ? 1 : 0, k); }
    for (const vn of sc.ventures) { const g = refs.pods[vn.id]; if (g) ease(g, focusMod || (focusStage && vn.stage !== focusStage) ? 0.5 : layerDim('venture', vn.id) > 0.6 ? 1 : 0.55, hlOf(vn), k); }
    for (const l of refs.links) ease(l.g, 1, 0.3, k);
    for (const b of beacons) { const sp = b.sev >= 3 ? 5 : b.sev === 2 ? 3 : 1.6, amp = b.sev >= 3 ? 0.45 : b.sev === 2 ? 0.3 : 0.15; for (const g of b.groups) { g.dim = 1 - amp + amp * Math.sin(t * sp); g.hl = isSel(b) ? 1 : 0; } }
    if (perks.skyline) perks.skyline.occ = Math.min(1, 0.22 + 0.1 * sc.G.level.n);

    try { vp = R.render({ view, proj, eye, t, motionTime:motionPreference.matches?0:t, env, sunTarget: characterView?[gameRT.chars[activeId()].pos[0],gameRT.chars[activeId()].pos[1]+.4,gameRT.chars[activeId()].pos[2]]:[0,3,0], shadowRadius:characterView?1.6:27, only:characterView?new Set([...avs[activeId()].groups,studioFloor]):null, focus: P && !characterView ? [gameRT.chars[activeId()].pos[0], gameRT.chars[activeId()].pos[1] + 0.3, gameRT.chars[activeId()].pos[2]] : null }); } catch (e) { console.error(e); stop(); return; }
    drawOverlay(t, view, { any, isSel, isHov, floorFocus, modLit, count, focusMod, focusStage, selVenture, vlinks, layer, play: P });
    overlay.style.cursor = hover || P ? 'pointer' : drag.on ? 'grabbing' : 'grab';
    requestAnimationFrame(frame);
  }

  // ---------- 2D overlay: labels, stage column, HUD ----------
  function fitText(s, max) { if (ctx.measureText(s).width <= max) return s; let n = s.length; while (n > 3 && ctx.measureText(s.slice(0, n) + '…').width > max) n--; return s.slice(0, n) + '…'; }
  function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function pill(text, x, y, { size = 11, weight = 600, alpha = 1, hit = null } = {}) {
    ctx.globalAlpha = alpha; ctx.font = `${weight} ${size}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 14; ctx.fillStyle = light ? 'rgba(255,255,255,0.8)' : 'rgba(8,13,22,0.7)'; rrect(x - w / 2, y - size * 0.95, w, size * 1.9, 6); ctx.fill();
    ctx.strokeStyle = light ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = theme.text; ctx.fillText(text, x, y); ctx.globalAlpha = 1;
    if (hit) hits.push({ o: { kind: hit.kind, id: hit.id }, test: (px, py) => Math.abs(px - x) < w / 2 && Math.abs(py - y) < size });
    return w;
  }
  function badge(x, y, text, color, pulse = 0) {
    ctx.font = '700 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = Math.max(16, ctx.measureText(text).width + 9);
    if (pulse) { ctx.globalAlpha = 0.35 * pulse; ctx.fillStyle = color; rrect(x - w / 2 - 3, y - 11, w + 6, 22, 11); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.fillStyle = color; rrect(x - w / 2, y - 8, w, 16, 8); ctx.fill();
    ctx.fillStyle = '#0b0f16'; ctx.fillText(text, x, y + 0.5);
  }
  const sevOf = (arr) => arr.reduce((a, n) => Math.max(a, n.sev), 0);
  function layerBadge(o, x, y, t, layer) {
    if (layer === 'pipeline') return;
    const st = sc.stat(o);
    if (layer === 'attention' && st.needs.length) { const sv = sevOf(st.needs); badge(x, y, String(st.needs.length), SEV_COLOR[sv], sv >= 3 ? 0.5 + 0.5 * Math.sin(t * 5) : 0); }
    else if (layer === 'progress' && st.done.length) badge(x, y, `✓ ${st.done.length}`, SEV_COLOR[0]);
    else if (layer === 'game' && st.xp) badge(x, y, `${fnum(st.xp, 0)} XP`, '#e2c477');
  }
  function drawOverlay(t, view, F) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); hits = [];
    const P = (p) => M.project(vp, p, W, H);
    // module names — nudged apart so they never pile up, with leaders back to their pavilions
    {
      const items = [];
      ctx.font = `600 ${W < 620 ? 10 : 11.5}px Inter, system-ui, sans-serif`;
      for (const m of sc.modules) { if(characterView)break; if(!tw().labels && !F.isHov(m) && !F.isSel(m))continue; if (cam.zoom > 1.7 && !F.play) break; const a = P([m.base[0], T.modTopY(m) + 0.9, m.base[2]]); if (!a) continue; items.push({ m, ax: a.x, ay: a.y, x: a.x, y: a.y, w: ctx.measureText(m.label).width + 14 + (F.layer !== 'pipeline' ? 26 : 0), h: 22 }); }
      for (let it = 0; it < 60; it++) for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j], ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x), oy = a.h + 3 - Math.abs(a.y - b.y);
        if (ox > 0 && oy > 0) { const d = (a.y <= b.y ? 1 : -1) * oy / 2; a.y -= d; b.y += d; }
      }
      for (const a of items) {
        a.x = Math.max(a.w / 2 + 6, Math.min(W - colW - 8 - a.w / 2, a.x)); a.y = Math.max(122, Math.min(H - 54, a.y));
        const moved = Math.hypot(a.x - a.ax, a.y - a.ay) > 10;
        if (moved) { ctx.strokeStyle = a.m.color; ctx.globalAlpha = 0.5; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.ax, a.ay + 6); ctx.lineTo(a.x, a.y + 4); ctx.stroke(); ctx.fillStyle = a.m.color; ctx.beginPath(); ctx.arc(a.ax, a.ay + 6, 2.4, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
        const pw = pill(a.m.label, a.x - (F.layer !== 'pipeline' ? 12 : 0), a.y, { size: W < 620 ? 10 : 11.5, alpha: F.modLit(a.m) ? 1 : 0.45, hit: a.m });
        layerBadge(a.m, a.x - 12 + pw / 2 + 14, a.y, t, F.layer);
      }
    }
    // venture link captions and pod badges
    for (const L of F.vlinks) { const a = P(L.from.pos), b = P([L.to.base[0], T.modBodyTop(L.to) + 0.2, L.to.base[2]]); if (a && b) pill(L.why, (a.x + b.x) / 2, (a.y + b.y) / 2 - 10, { size: 10, weight: 500 }); }
    // venture islands
    for (const isle of GW.islands()) {
      if(!tw().labels && !F.isSel({kind:'venture',id:isle.id}) && !F.isHov({kind:'venture',id:isle.id}))continue;
      if (F.play && Math.hypot(gameRT.chars[activeId()].pos[0] - isle.c[0], gameRT.chars[activeId()].pos[2] - isle.c[2]) < WI.ISLAND_RAD + 0.5) continue;
      const q = P([isle.c[0], 2.6, isle.c[2]]); if (!q || q.x < 40 || q.x > W - colW - 20 || q.y < 135 || q.y > H-55) continue;
      const th = WI.THEMES[isle.theme];
      pill(isle.label, q.x, q.y, { size: W < 620 ? 10 : 11.5, hit: F.play ? { kind: 'place', id: isle.k } : { kind: 'venture', id: isle.id } });
      ctx.font = '600 9.5px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = th.color; ctx.fillText(`${th.title.toUpperCase()} · ${isle.level < 0 ? 'PARKED' : WI.BUILD_STEPS[isle.level].toUpperCase()}`, q.x, q.y + 17);
    }
    if (F.play && !characterView) drawMinimap(t);
    // play mode: Venture HQ sign and name tags
    if (F.play) {
      const hp = GW.toXYZ(GW.HQ.deg, 3.45), a = P([hp[0], 1.15, hp[2]]);
      if (a && !characterView) { pill('Venture HQ', a.x, a.y, { size: W < 620 ? 10 : 11.5, hit: { kind: 'place', id: 'hq' } }); }
      for (const id of ['matthew', 'lizzie']) {
        if(characterView)continue;
        const c = gameRT.chars[id], q = P([c.pos[0], c.pos[1] + 0.8 * FIG + 0.05, c.pos[2]]); if (!q) continue;
        const on = id === activeId();
        ctx.font = `${on ? 700 : 600} 11px Inter, system-ui, sans-serif`; const nm = avatarCfg(id).name, w = ctx.measureText(nm).width + 18;
        ctx.fillStyle = on ? 'rgba(226,196,119,0.95)' : 'rgba(8,13,22,0.72)'; rrect(q.x - w / 2, q.y - 10, w, 20, 10); ctx.fill();
        ctx.fillStyle = on ? '#11151c' : '#e8e6e0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(nm, q.x, q.y + 0.5);
        ctx.beginPath(); ctx.moveTo(q.x - 5, q.y + 10); ctx.lineTo(q.x + 5, q.y + 10); ctx.lineTo(q.x, q.y + 15); ctx.closePath(); ctx.fillStyle = on ? 'rgba(226,196,119,0.95)' : 'rgba(8,13,22,0.72)'; ctx.fill();
        hits.push({ o: { kind: 'char', id }, test: (px, py) => Math.abs(px - q.x) < w / 2 && Math.abs(py - q.y) < 11 });
      }
      if (gameRT.chars[activeId()].path.length) { const dst = gameRT.chars[activeId()].path[gameRT.chars[activeId()].path.length - 1], d = P(dst); if (d) { ctx.strokeStyle = '#e2c477'; ctx.lineWidth = 2; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 6); ctx.beginPath(); ctx.ellipse(d.x, d.y, 12, 5, 0, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; } }
    }
    // stage column
    const right = [view[0], view[4], view[8]], order = F.play || scenicMode ? [] : ['Parked', ...FLOW], colX = W - colW + 4, rows = [];
    for (const st of order) {
      const vs = sc.ventures.filter((x) => x.stage === st), midY = T.stageMidY(st), rr = st === 'Parked' ? 1.1 : T.rad(midY) + 0.7;
      const center = T.stageCenter(st), a = P(center), e = P([center[0] + right[0] * rr, midY, center[2] + right[2] * rr]); if (!a || !e) continue;
      rows.push({ st, vs, desired: H - 35 - (order.indexOf(st) * (H - 80) / 7), h: 20 + vs.length * 14, edge: e });
    }
    if (!F.play) { const g = ctx.createLinearGradient(colX - 30, 0, colX + 40, 0); g.addColorStop(0, 'rgba(6,10,18,0)'); g.addColorStop(1, light ? 'rgba(255,255,255,0.5)' : env.uNight < 0.3 ? 'rgba(8,13,22,0.4)' : 'rgba(6,10,18,0.62)'); ctx.fillStyle = g; ctx.fillRect(colX - 30, 0, W - colX + 30, H); }
    let yPrev = H - 8;
    for (const rw of rows) { rw.y = Math.min(rw.desired, yPrev - rw.h + 8); yPrev = rw.y - 12; }
    const shift = rows.length ? Math.max(0, 16 - (rows[rows.length - 1].y - 8)) : 0; if (shift) rows.forEach((rw) => { rw.y += shift; });
    for (const rw of rows) {
      const st = rw.st, col = STAGE_COLOR[st], o = { kind: 'stage', id: st }, on = F.isSel(o) || F.isHov(o), ff = st === 'Parked' ? 1 : F.floorFocus(st), al = Math.max(0.5, ff);
      ctx.strokeStyle = col; ctx.globalAlpha = (on ? 0.85 : 0.3) * al; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(rw.edge.x, rw.edge.y); ctx.lineTo(colX - 8, rw.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = al; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(colX - 4, rw.y, on ? 3.5 : 2.5, 0, TAU); ctx.fill();
      const head = `${st === 'Parked' ? '' : String(FLOW.indexOf(st) + 1).padStart(2, '0') + '  '}${st === 'Parked' ? 'SEED STORE' : st.toUpperCase()}`;
      ctx.font = '700 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.fillText(head, colX + 4, rw.y);
      const hw = ctx.measureText(head).width; ctx.font = '500 10px Inter, system-ui, sans-serif'; ctx.fillStyle = theme.muted;
      if (W >= 620 && F.layer === 'pipeline') ctx.fillText(st === 'Parked' ? 'parked' : STAGE_NAME[st], colX + 4 + hw + 6, rw.y);
      ctx.globalAlpha = 1;
      if (F.layer !== 'pipeline') { const sv = sc.stat(o); if ((F.layer === 'attention' && sv.needs.length) || (F.layer === 'progress' && sv.done.length) || (F.layer === 'game' && sv.xp)) layerBadge(o, Math.min(W - 24, colX + 4 + hw + 22), rw.y, t, F.layer); }
      hits.push({ o, test: (x, y) => x >= colX - 8 && x <= W - 2 && Math.abs(y - rw.y) < 9 });
      rw.vs.forEach((vn, i) => {
        const y = rw.y + 15 + i * 14, ov = { kind: 'venture', id: vn.id }, s2 = F.isSel(vn) || F.isHov(vn);
        const needs = F.layer === 'attention' ? sc.G.venture(vn.id).needs : [];
        ctx.globalAlpha = al; ctx.fillStyle = needs.length ? SEV_COLOR[sevOf(needs)] : '#e2c477'; ctx.beginPath(); ctx.arc(colX + 8, y, s2 ? 3.2 : 2.4, 0, TAU); ctx.fill();
        ctx.font = `${s2 ? 700 : 500} 11px Inter, system-ui, sans-serif`; ctx.fillStyle = s2 ? theme.text : theme.muted; ctx.fillText(fitText(vn.v.name, W - colX - 28), colX + 16, y); ctx.globalAlpha = 1;
        hits.push({ o: ov, test: (x, yy) => x >= colX && x <= W - 2 && Math.abs(yy - y) < 7 });
      });
    }
    // Compact level indicator; detailed progress lives in the side panel.
    if(!characterView&&!scenicMode) {
      const G = sc.G, lv = G.level, x = 18, y = 66, w = Math.min(190, W - colW - 40), h = 42;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.82)' : 'rgba(8,13,22,0.72)'; rrect(x, y, w, h, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(226,196,119,0.45)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#e2c477'; ctx.font = '800 15px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(String(lv.n), x + 12, y + 15);
      ctx.fillStyle = theme.text; ctx.font = '700 11px Inter, system-ui, sans-serif'; ctx.fillText(fitText(`LEVEL ${lv.n} · ${lv.title.toUpperCase()}`, w - 40), x + 30, y + 15);
      const bx = x + 12, bw = w - 24, by = y + 30;
      ctx.fillStyle = light ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.12)'; rrect(bx, by - 3, bw, 6, 3); ctx.fill();
      const g2 = ctx.createLinearGradient(bx, 0, bx + bw, 0); g2.addColorStop(0, '#c9a54c'); g2.addColorStop(1, '#ffe39a'); ctx.fillStyle = g2; rrect(bx, by - 3, Math.max(6, bw * lv.p), 6, 3); ctx.fill();
      ctx.font = '500 10px Inter, system-ui, sans-serif'; ctx.fillStyle = theme.muted;

      hits.push({ o: { kind: 'core', id: null, game: true }, test: (px, py) => px >= x && px <= x + w && py >= y && py <= y + h });
    }

  }

  function drawMinimap(t) {
    const R0 = W < 620 ? 50 : 66, cx = W - R0 - 16, cy = 16 + R0 + 4, k = R0 / 26.5, to = (p) => [cx + p[0] * k, cy + p[2] * k];
    ctx.fillStyle = 'rgba(8,13,22,0.72)'; ctx.beginPath(); ctx.arc(cx, cy, R0 + 6, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(226,196,119,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(79,140,70,0.85)'; ctx.beginPath(); ctx.arc(cx, cy, 8.4*k,0,TAU); ctx.fill();
    ctx.strokeStyle='#c7bc9b';ctx.lineWidth=2;ctx.beginPath();ctx.arc(cx,cy,7.62*k,0,TAU);ctx.stroke();ctx.fillStyle='#698d91';ctx.beginPath();ctx.ellipse(cx-10*k,cy+3.5*k,2.5*k,1.6*k,0,0,TAU);ctx.fill();ctx.fillStyle='#bc9963';ctx.fillRect(cx-2.7*k,cy-2.7*k,5.4*k,3.5*k);
    for (const isle of GW.islands()) {
      const a = to(T.polar(isle.deg, 8.4)), b = to(T.polar(isle.deg, WI.BRIDGE_END)), c = to(isle.c), th = WI.THEMES[isle.theme];
      ctx.strokeStyle = th.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.fillStyle = isle.theme === 'farm' ? '#c8a46a' : isle.theme === 'port' ? '#8d96a0' : '#4f8c46'; ctx.beginPath(); ctx.arc(c[0], c[1], WI.ISLAND_RAD * k, 0, TAU); ctx.fill();
      ctx.strokeStyle = th.color; ctx.stroke();
      hits.push({ o: { kind: 'place', id: isle.k }, test: (px, py) => Math.hypot(px - c[0], py - c[1]) < WI.ISLAND_RAD * k + 3 });
    }
    for (const m of sc.modules) { const p = to(m.base); ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(p[0], p[1], 2.2, 0, TAU); ctx.fill(); hits.push({ o: { kind: 'place', id: m.k }, test: (px, py) => Math.hypot(px - p[0], py - p[1]) < 5 }); }
    const hq = to(GW.toXYZ(GW.HQ.deg, 3.6)); ctx.fillStyle = '#ffe39a'; ctx.fillRect(hq[0] - 2.5, hq[1] - 2.5, 5, 5); hits.push({ o: { kind: 'place', id: 'hq' }, test: (px, py) => Math.hypot(px - hq[0], py - hq[1]) < 6 });
    for (const id of [otherId(), activeId()]) { const c = gameRT.chars[id], p = to(c.pos), on = id === activeId(); ctx.fillStyle = on ? '#ffe39a' : '#f4f4f2'; ctx.beginPath(); ctx.arc(p[0], p[1], on ? 3.6 + Math.sin(t * 5) * 0.8 : 2.6, 0, TAU); ctx.fill(); if (on) { ctx.strokeStyle = '#11151c'; ctx.lineWidth = 1; ctx.stroke(); } }
    ctx.font = '700 9px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#e2c477'; ctx.fillText('WORLD MAP', cx, cy + R0 + 16);
    ctx.textAlign = 'left';
  }

  // ---------- picking ----------
  function ray(x, y) {
    const nx = (x / W) * 2 - 1, ny = 1 - (y / H) * 2, inv = M.inv(vp);
    const un = (z) => { const w = inv[3] * nx + inv[7] * ny + inv[11] * z + inv[15]; return [(inv[0] * nx + inv[4] * ny + inv[8] * z + inv[12]) / w, (inv[1] * nx + inv[5] * ny + inv[9] * z + inv[13]) / w, (inv[2] * nx + inv[6] * ny + inv[10] * z + inv[14]) / w]; };
    const a = un(-1), b = un(1); return { a, d: V.norm(V.sub(b, a)) };
  }
  function ground(x, y) { const { a, d } = ray(x, y); if (d[1] > -1e-4) return null; const tt = -a[1] / d[1]; return V.add(a, V.mul(d, tt)); }
  function pick(x, y) {
    for (const h of hits) if (h.test(x, y)) return h.o;
    const { a, d } = ray(x, y);
    let pod = null, podT = Infinity;
    for (const vn of sc.ventures) { const tt = raySphere(a, d, vn.pos, 0.2 + 0.14 * (vn.score / 100) + 0.22); if (tt && tt < podT) { podT = tt; pod = vn; } }
    if (pod) return { kind: 'venture', id: pod.id };
    let best = null, bt = Infinity;
    const consider = (tt, o) => { if (tt && tt < bt) { bt = tt; best = o; } };
    for (const m of sc.modules) consider(rayCyl(a, d, m.base[0], m.base[2], m.group === 'operations' ? 0.95 : 1.25, 0, T.modTopY(m) + 0.3), { kind: 'module', id: m.k });
    for (const isle of GW.islands()) consider(rayCyl(a, d, isle.c[0], isle.c[2], WI.ISLAND_RAD, -0.5, 1.6), isPlay() ? { kind: 'place', id: isle.k } : { kind: 'venture', id: isle.id });
    consider(rayCyl(a,d,0,2.55,1.2,0,1.8),isPlay()?{kind:'place',id:'hq'}:{kind:'core',id:null});
    FLOW.forEach(st => { const p = T.stageCenter(st); consider(rayCyl(a, d, p[0], p[2], 0.82, 0, 0.9), { kind: 'stage', id: st }); });
    const vt = raySphere(a, d, T.VAULT_C, T.VAULT_R * 1.05);
    if (vt) consider(vt, { kind: 'stage', id: 'Parked' });
    return best;
  }
  const local = (e) => { const r = overlay.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  overlay.addEventListener('pointerdown', (e) => { cameraJourney=null; overlay.setPointerCapture(e.pointerId); pointers.set(e.pointerId, local(e)); drag.on = true; const p = local(e); drag.x = p.x; drag.y = p.y; drag.moved = 0; lastInteract = performance.now(); if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag.pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
  overlay.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (drag.on && pointers.size === 2) { const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (drag.pinch) { if (interior) interior.cam.distT = Math.max(0.6, Math.min(4, interior.cam.distT * (drag.pinch / d))); else cam.zoomT = clampZ(cam.zoomT * (drag.pinch / d)); } drag.pinch = d; drag.moved += 10; return; }
    if (drag.on && interior) { const dx = p.x - drag.x, dy = p.y - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); interior.cam.yaw -= dx * 0.006; interior.cam.pitch = Math.max(-0.3, Math.min(0.95, interior.cam.pitch + dy * 0.005)); drag.x = p.x; drag.y = p.y; return; }
    if (interior) return;
    if (drag.on) { const dx = p.x - drag.x, dy = p.y - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); cam.base -= dx * 0.006; cam.pitch = Math.max(0.04, Math.min(1.35, cam.pitch + dy * 0.005)); drag.x = p.x; drag.y = p.y; lastInteract = performance.now(); }
    else hover = pick(p.x, p.y);
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (!drag.on) return;
    if (pointers.size === 0) {
      drag.on = false;
      if (drag.moved < 6 && !interior) {
        const p = local(e), h = pick(p.x, p.y);
        if (isPlay()) {
          if (h && (h.kind === 'module' || h.kind === 'place') && h.id === gameRT.at && GW.WORKSHOPS[h.id] && !gameRT.chars[activeId()].path.length) enterStudio(h.id);
          else if (h && (h.kind === 'module' || h.kind === 'place')) walkTo(h.id);
          else if (h && h.kind === 'stage') walkTo('hq');
          else if (h && h.kind === 'char') { if (h.id !== activeId()) { store.update((s) => { s.settings.game = { ...(s.settings.game || {}), active: h.id }; }, { render: false }); gameRT.at = null; panel.innerHTML = panelHTML(sc); toast(`Playing as ${avatarCfg(h.id).name}`, 'ok'); } }
          else if (h && h.kind === 'venture') select(h);
          else { const gp = ground(p.x, p.y), spot = gp && GW.spotFromGround(gp); if (spot && spot.k) walkTo(spot.k); else if (spot) walkTo(null, spot); }
        } else select(h && h.kind !== 'char' && h.kind !== 'place' ? h : h && h.kind === 'place' ? { kind: 'stage', id: 'Idea' } : { kind: 'core', id: null });
      }
    }
    drag.pinch = 0;
  };
  overlay.addEventListener('pointerup', end); overlay.addEventListener('pointercancel', end);
  overlay.addEventListener('pointerleave', () => { hover = null; });
  overlay.addEventListener('wheel', (e) => { cameraJourney=null; e.preventDefault(); if (interior) interior.cam.distT = Math.max(0.6, Math.min(4, interior.cam.distT * (1 + Math.sign(e.deltaY) * 0.09))); else if (thirdPerson()) tp.dist = Math.max(0.7, Math.min(5, tp.dist * (1 + Math.sign(e.deltaY) * 0.09))); else cam.zoomT = clampZ(cam.zoomT * (1 + Math.sign(e.deltaY) * 0.09)); lastInteract = performance.now(); }, { passive: false });

  function focusFor(s) {
    if (s.kind === 'stage') { cam.tt = T.stageCenter(s.id); cam.zoomT = s.id === 'Parked' ? 0.55 : 0.6; }
    else if (s.kind === 'module') { const m = sc.modIdx[s.id]; cam.tt = [m.base[0] * 0.55, 1.6, m.base[2] * 0.55]; cam.zoomT = 0.62; }
    else if (s.kind === 'venture') { const vn = sc.ventures.find((x) => x.id === s.id); cam.tt = vn ? [vn.pos[0] * 0.4, vn.pos[1], vn.pos[2] * 0.4] : [0, 0.5, 0]; cam.zoomT = 0.55; }
    else { cam.tt = [0, 0.5, 0]; cam.zoomT = 1; }
  }
  function select(s) { tourIndex=null; selected = { kind: s.kind, id: s.id }; ptab = 'needs'; if (!isPlay()) focusFor(s); rebuildDynamic(); panel.innerHTML = panelHTML(sc); }
  function refresh() { sc = buildScene(store.get()); curSc = sc; rebuildDynamic(); panel.innerHTML = panelHTML(sc); levelCheck(sc); }
  function setLayer() { rebuildDynamic(); panel.innerHTML = panelHTML(sc); }
  function stop() { running = false; window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', clearKeys); interior = null; officeEl.remove(); cameraJourney=null;tourIndex=null;scenicMode=false;ro.disconnect(); R.dispose(); }
  function setPlay(on) {
    if (interior) leaveStudio();
    tourIndex=null;scenicMode=false;cameraJourney=null;characterView=false;
    resize();
    if (on) { cam.zoomT = 0.1; cam.pitch = 0.3; cam.auto = false; toast('WASD or arrow keys to walk · Shift to run · drag to look around · E to go inside', 'info'); } else { cam.tt = [0, 0.5, 0]; cam.zoomT = 1; cam.pitch = CAM0.pitch; gameRT.at = null; }
    selected = { kind: 'core', id: null }; panel.innerHTML = panelHTML(sc);
  }
  loop = { stop, refresh, select, setLayer, walkTo, setPlay, enterStudio, leaveStudio, office: officeAct, setScenic(on){scenicMode=on;resize();}, panel() { panel.innerHTML = panelHTML(sc); } };
  if (studioKeep && Date.now() - studioKeep.at < 15 * 60e3 && isPlay()) enterStudio(studioKeep.k); else studioKeep = null;
  if(isPlay()){cam.zoomT=characterView?.047:Math.min(cam.zoomT,.12);cam.zoom=cam.zoomT;cam.pitch=characterView?.16:.3;}else if(selected.kind==='core'&&(tw().camera||'scenic')==='scenic'&&tourIndex===null){scenicMode=true;cam={...CAM0,base:.85,pitch:.28,zoom:.85,zoomT:.85,tt:[0,1.1,0],tc:[0,1.1,0]};resize();}else focusFor(selected);
  panel.innerHTML = panelHTML(sc);
  levelCheck(sc);
  requestAnimationFrame(frame);
}
const clampZ = (z) => Math.max(isPlay() ? 0.045 : 0.32, Math.min(isPlay() ? 0.9 : 2.8, z));

/** Celebrate a level reached since the owner last looked. */
function levelCheck(sc) {
  const seen = +(tw().seenLevel || 0), n = sc.G.level.n;
  if (n > seen) {
    store.update((s) => { s.settings.tower = { ...(s.settings.tower || {}), seenLevel: n }; }, { render: false });
    if (seen) toast(`Level ${n}: ${sc.G.level.title}. ${sc.G.level.perk}`, 'ok');
  }
}

// ---------- Side panel ----------
const modLabel = (k) => (k === 'ventures' ? 'Venture Engine' : MODULES.find((m) => m.k === k)?.label || k);
const modColor = (k) => (k === 'ventures' ? '#c9a54c' : GROUPS[MODULES.find((m) => m.k === k)?.group]?.color || '#888');
const chip = (txt, color) => `<span class="badge" style="color:${color};border-color:${color}55;background:${color}18">${esc(txt)}</span>`;
const SEV_LABEL = { 3: 'Act now', 2: 'Soon', 1: 'Worth doing' };

function gateList(g) {
  return `<div class="eng-gates">${g.map((x) => `<a class="eng-gate ${x.ok ? 'ok' : ''}" href="${x.href}">
    <span class="tick">${x.ok ? '✓' : ''}</span><span class="grow"><span>${esc(x.label)}</span>${x.hint && !x.ok ? `<span class="small muted" style="display:block">${esc(x.hint)}</span>` : ''}</span>
    ${chip(modLabel(x.module), modColor(x.module))}</a>`).join('')}</div>`;
}

/** "Needs you" and "Done" for any element, with the XP each earns. */
function statusHTML(st, { emptyNeeds = 'Nothing needs you here right now.', emptyDone = 'Nothing recorded here yet. Done work shows up the moment it is in the app.' } = {}) {
  const needs = st.needs || [], done = st.done || [];
  const tab = (k, l, n) => `<button class="eng-tab ${ptab === k ? 'on' : ''}" data-act="ptab" data-tab="${k}">${l}<span class="n">${n}</span></button>`;
  const list = ptab === 'done'
    ? (done.length ? `<div class="eng-feed">${done.slice(0, 12).map((e) => `<a class="eng-row" href="${esc(e.href || '#/engine')}"><span class="eng-dot" style="background:${SEV_COLOR[0]}"></span><span class="grow"><span>${esc(e.text)}</span><span class="small muted" style="display:block">${e.date ? fmtDate(e.date) : 'undated'}</span></span><span class="eng-xp">+${e.xp}</span></a>`).join('')}${done.length > 12 ? `<div class="small muted" style="padding:6px 2px">and ${done.length - 12} more</div>` : ''}</div>` : `<p class="small muted">${emptyDone}</p>`)
    : (needs.length ? `<div class="eng-feed">${needs.slice(0, 10).map((n) => `<a class="eng-row" href="${esc(n.href || '#/engine')}"><span class="eng-dot" style="background:${SEV_COLOR[n.sev]}"></span><span class="grow"><span>${esc(n.text)}</span><span class="small muted" style="display:block">${SEV_LABEL[n.sev] || ''}</span></span>${n.xp ? `<span class="eng-xp">+${n.xp}</span>` : ''}</a>`).join('')}</div>` : `<p class="small muted">${emptyNeeds}</p>`);
  return `<div class="eng-status"><div class="eng-tabs">${tab('needs', 'Needs you', needs.length)}${tab('done', 'Done', done.length)}${st.xp ? `<span class="eng-xp right">${fnum(st.xp, 0)} XP earned</span>` : ''}</div>${list}</div>`;
}

function moduleStats(k) {
  const s = store.get(), b = store.base(), w = store.wealth();
  switch (k) {
    case 'wiki': return `${wikiCount} articles in the knowledge base`;
    case 'claude': return `${s.queue.filter((q) => ['queued', 'in-progress'].includes(q.status)).length} in progress · ${s.queue.filter((q) => q.status === 'done').length} done · ${s.queue.filter((q) => q.status === 'proposed').length} proposed`;
    case 'math': return `${s.decisions.length} decisions logged · 8 calculators`;
    case 'legal': return `${s.entities.length} entities (${s.entities.filter((e) => e.status === 'Active').length} active) · ${s.contracts.length} contracts`;
    case 'treasury': return `Strategic cash ${compact(w.byTier.Strategic || 0, b)} · runway ${Number.isFinite(w.runway) ? fnum(w.runway, 1) + ' mo' : '—'}`;
    case 'finance': return `${s.journal.length} journal entries across ${new Set(s.journal.map((j) => j.entity)).size} entities`;
    case 'investments': return `${s.holdings.length} holdings · ${compact(w.invest, b)}`;
    case 'property': return `${s.properties.length} properties · equity ${compact(w.propEquity, b)}`;
    case 'procure': return `${(s.catalog || []).length} items · ${(s.rfqs || []).filter((r) => ['Draft', 'Open', 'Comparing'].includes(r.status)).length} open requests · ${(s.orders || []).filter((o) => ['Sent', 'Confirmed', 'In production', 'Shipped', 'Customs'].includes(o.status)).length} open orders · ${(s.suppliers || []).length} suppliers`;
    case 'commerce': return `${(s.products || []).length} product leads · ${(s.suppliers || []).length} suppliers on file`;
    default: return '';
  }
}

function empireHTML(sc, full) {
  const G = sc.G, lv = G.level, nextMs = G.milestones.filter((m) => !m.done).sort((a, b) => b.p - a.p);
  return `<div class="eng-empire">
      <div class="row" style="gap:12px;align-items:center"><div class="eng-lvl">${lv.n}</div><div class="grow"><div class="eyebrow" style="color:#e2c477">Empire level</div><h2 style="margin:0">${esc(lv.title)}</h2></div>
        <div style="text-align:right"><div class="eng-big">${fnum(G.xp, 0)}</div><div class="small muted">XP</div></div></div>
      <div class="bar-track mt"><div class="bar-fill" style="width:${Math.round(lv.p * 100)}%;background:linear-gradient(90deg,#c9a54c,#ffe39a)"></div></div>
      <div class="small muted" style="margin-top:5px">${lv.next ? `${fnum(lv.next - G.xp, 0)} XP to <b style="color:var(--text)">${esc(lv.nextTitle)}</b>: ${esc(lv.nextPerk)}` : 'Top level reached. The tower is complete.'}</div>
      <div class="calc-out" style="margin-top:10px"><div class="o"><div class="l">Streak</div><div class="v">${G.streak.weeks} wk</div></div><div class="o"><div class="l">This week</div><div class="v">+${fnum(G.weekXP, 0)}</div></div><div class="o"><div class="l">Milestones</div><div class="v">${G.milestones.filter((m) => m.done).length}/${G.milestones.length}</div></div></div>
      ${!G.streak.activeThisWeek && G.streak.weeks ? '<div class="callout gold small" style="margin-top:8px">Record one real action this week to keep your streak.</div>' : ''}
    </div>
    <h4 class="eng-sub">Orders of the day</h4>
    ${G.quests.length ? `<div class="eng-feed">${G.quests.map((n) => `<a class="eng-row" href="${esc(n.href || '#/engine')}"><span class="eng-dot" style="background:${SEV_COLOR[n.sev]}"></span><span class="grow small">${esc(n.text)}</span>${n.xp ? `<span class="eng-xp">+${n.xp}</span>` : ''}</a>`).join('')}</div>` : '<p class="small muted">No open orders. Pick the next gate of your most promising venture.</p>'}
    <h4 class="eng-sub">Next milestones</h4>
    <div class="eng-ms">${(full ? G.milestones : nextMs.slice(0, 4)).map((m) => `<div class="eng-m ${m.done ? 'done' : ''}"><div class="row" style="gap:8px"><span class="tick">${m.done ? '✓' : ''}</span><b class="grow small">${esc(m.title)}</b><span class="eng-xp">+${m.xp}</span></div><div class="small muted" style="margin:2px 0 5px 24px">${esc(m.desc)}</div>${m.done ? '' : `<div class="bar-track" style="margin-left:24px;height:4px"><div class="bar-fill" style="width:${Math.round(m.p * 100)}%;background:#c9a54c"></div></div>`}</div>`).join('')}</div>
    ${full ? '' : `<button class="btn sm ghost" data-act="allMilestones" style="margin-top:6px">All ${G.milestones.length} milestones</button>`}
    <h4 class="eng-sub">Recent activity</h4>
    ${G.events.filter((e) => e.date).length ? `<div class="eng-feed">${G.events.filter((e) => e.date).slice(0, 6).map((e) => `<a class="eng-row" href="${esc(e.href || '#/engine')}"><span class="eng-dot" style="background:${SEV_COLOR[0]}"></span><span class="grow small">${esc(e.text)}<span class="muted" style="display:block">${fmtDate(e.date)}</span></span><span class="eng-xp">+${e.xp}</span></a>`).join('')}</div>` : '<p class="small muted">Your first recorded action starts the feed.</p>'}
    <details class="small muted" style="margin-top:10px"><summary>How XP works</summary><p style="margin-top:6px">XP comes only from things recorded in the app with a date or a status: a venture rising a floor (100 XP per floor number), a playbook step, an answered research question, a logged or reviewed decision, a ledger entry, an obligation met, a supplier chosen, goods received, an idea promoted. Milestones add a bonus. Nothing can be ticked just for points, so the level is a fair read of real progress.</p>
      <p>${LEVELS.map((l, i) => `${i + 1}. ${l.title} (${fnum(l.at, 0)})`).join(' · ')}</p></details>`;
}

let showAllMs = false;
function panelHTML(sc) {
  const sel = selected, layer = tw().layer;
  if(tourIndex!==null&&!isPlay())return tourPanelHTML();
  if (isPlay() && sel.kind !== 'venture') return gameRT.at ? workshopHTML(sc, gameRT.at) : playHomeHTML(sc);
  if (sel.kind === 'venture') {
    const vn = sc.ventures.find((x) => x.id === sel.id);
    if (!vn) { selected = { kind: 'core', id: null }; return panelHTML(sc); }
    const v = vn.v, nxt = nextStage(v.stage), prv = prevStage(v.stage), rd = vn.ready;
    const links = ventureLinks(sc, vn);
    const hasDiligence = store.get().queue.some((q) => q.venture === v.id);
    return `<div class="eng-head"><div class="eyebrow" style="color:${STAGE_COLOR[v.stage]}">${esc(v.stage)} · ${esc(STAGE_NAME[v.stage] || '')}${nxt ? ` → ${nxt}` : ''}</div><h2>${esc(v.name)}</h2><p class="small muted">${esc(v.summary)}</p></div>
      <div class="row"><span class="score-ring" style="font-size:26px">${vn.score}</span><span class="muted small">/100 score</span>
        <span class="right badge ${rd.pct >= 1 ? 'green' : 'gold'}">${rd.met}/${rd.total} gates</span></div>
      ${statusHTML(sc.stat(vn), { emptyNeeds: 'Nothing urgent. Work the next gate below.' })}
      ${v.stage === 'Parked' ? `<p class="small muted">${esc(STAGE_INFO.Parked)}</p>` : nxt ? `<h4 class="eng-sub">To rise into ${nxt} <span class="muted">· +${100 * (FLOW.indexOf(nxt) + 1)} XP</span></h4>${gateList(rd.gates)}` : `<h4 class="eng-sub">At the canopy</h4>${gateList(rd.gates)}`}
      <div class="eng-actions">
        ${isPlay() ? `<button class="btn sm" data-act="leavePlace">← Back to the game</button>` : ''}
        ${nxt && v.stage !== 'Parked' ? `<button class="btn ${rd.pct >= 1 ? 'primary' : ''}" data-act="advance" data-id="${v.id}">${icon('arrow')} Advance to ${nxt}</button>` : ''}
        ${v.stage === 'Parked' ? `<button class="btn primary" data-act="revive" data-id="${v.id}">Revive to Idea</button>` : ''}
        ${prv && v.stage !== 'Parked' ? `<button class="btn sm ghost" data-act="back" data-id="${v.id}">Back to ${prv}</button>` : ''}
        <a class="btn sm" href="#/ventures/${v.id}">Open venture</a>
        ${!hasDiligence ? `<button class="btn sm" data-act="diligence" data-id="${v.id}">${icon('spark')} Commission diligence</button>` : ''}
        ${v.stage !== 'Parked' ? `<button class="btn sm ghost danger" data-act="park" data-id="${v.id}">Park</button>` : ''}
      </div>
      <h4 class="eng-sub">Connected tools</h4>
      ${links.length ? `<div class="list">${links.map((L) => `<a class="list-item" href="${L.to.href}">${chip(L.to.label, L.to.color)}<span class="small grow">${esc(L.why)}</span></a>`).join('')}</div>` : '<p class="small muted">No pavilions connected yet. The gates above show which tools to use next.</p>'}
      ${(v.history || []).length ? `<h4 class="eng-sub">Journey</h4><div class="small muted">${v.history.slice(-6).reverse().map((h) => `<div>${esc(h.date)} · ${esc(h.from)} → <b style="color:var(--text)">${esc(h.to)}</b></div>`).join('')}</div>` : ''}`;
  }
  if (sel.kind === 'module') {
    const m = sc.modIdx[sel.id];
    if (!m) { selected = { kind: 'core', id: null }; return panelHTML(sc); }
    const g = GROUPS[m.group];
    return `<div class="eng-head"><div class="eyebrow" style="color:${g.color}">${g.label} ${m.group === 'operations' ? 'outpost' : 'pavilion'}</div><h2>${esc(m.label)}</h2></div>
      <p>${esc(m.role)}</p>
      <div class="callout small">${esc(moduleStats(m.k))}</div>
      ${statusHTML(sc.stat(m))}
      ${m.feeds.length ? `<h4 class="eng-sub">${m.group === 'operations' ? 'Supports these growth beds' : 'Supports these growth beds'}</h4><div class="row">${m.feeds.map((st) => `<button class="btn sm" data-act="pickStage" data-id="${st}" style="color:${STAGE_COLOR[st]}">${st}</button>`).join('')}</div>` : ''}
      ${(m.also || []).length ? `<h4 class="eng-sub">Feeds</h4><div class="row">${m.also.map((o) => sc.modIdx[o] ? `<button class="btn sm" data-act="pickModule" data-id="${o}">${esc(sc.modIdx[o].label)}</button>` : '').join('')}</div>` : ''}
      ${gateUses(sc, m.k)}
      <div class="eng-actions"><a class="btn primary" href="${m.href}">Open ${esc(m.label)} ${icon('arrow')}</a></div>`;
  }
  if (sel.kind === 'stage') {
    const st = sel.id;
    const vs = sc.ventures.filter((x) => x.stage === st);
    const feeders = sc.modules.filter((m) => m.feeds.includes(st));
    return `<div class="eng-head"><div class="eyebrow" style="color:${STAGE_COLOR[st]}">${st === 'Parked' ? 'Seed store' : `Growing bed ${FLOW.indexOf(st) + 1} of 6`} · ${esc(STAGE_NAME[st])}</div><h2>${esc(st)}</h2></div>
      <p>${esc(STAGE_INFO[st])}</p>
      ${statusHTML(sc.stat({ kind: 'stage', id: st }), { emptyDone: st === 'Parked' ? 'No ventures parked yet. Parking a failed idea is a win: +20 XP.' : `No venture has risen to ${st} yet: +${100 * (FLOW.indexOf(st) + 1)} XP when one does.` })}
      ${feeders.length ? `<h4 class="eng-sub">Powered by</h4><div class="row">${feeders.map((m) => `<button class="btn sm" data-act="pickModule" data-id="${m.k}" style="color:${m.color}">${esc(m.label)}</button>`).join('')}</div>` : ''}
      <h4 class="eng-sub">Ventures ${st === 'Parked' ? 'in the seed store' : 'in this garden bed'}</h4>
      ${vs.length ? `<div class="list">${vs.map((x) => `<a class="list-item" data-act="pickVenture" data-id="${x.id}" style="cursor:pointer"><b class="grow">${esc(x.v.name)}</b><span class="badge ${x.ready.pct >= 1 ? 'green' : ''}">${x.ready.met}/${x.ready.total}</span></a>`).join('')}</div>` : '<p class="small muted">None yet.</p>'}
      ${st === 'Idea' ? `<div class="eng-actions"><a class="btn primary" href="#/ventures" data-act="newVenture">${icon('plus')} Plant a new idea</a></div>` : ''}`;
  }
  if(!layer||layer==='pipeline')return estateWelcomeHTML(sc);
  // core / overview
  const live = sc.ventures.filter((x) => x.stage !== 'Parked');
  const readyNow = live.filter((x) => x.ready.pct >= 1 && nextStage(x.stage));
  return `${empireHTML(sc, showAllMs)}
    ${readyNow.length ? `<h4 class="eng-sub">Ready to rise</h4><div class="list">${readyNow.map((x) => `<a class="list-item" data-act="pickVenture" data-id="${x.id}" style="cursor:pointer"><b class="grow">${esc(x.v.name)}</b>${chip(x.v.stage + ' → ' + nextStage(x.v.stage), STAGE_COLOR[nextStage(x.v.stage)])}</a>`).join('')}</div>` : ''}
    <h4 class="eng-sub">Reading the farm</h4>
    <div class="small muted eng-legend">
      <div><b style="color:var(--text)">Layers.</b> ${layer === 'attention' ? 'Needs you: red beacons need action now, amber soon, blue are worth doing.' : layer === 'progress' ? 'Done: green rings mark everything with recorded work, with the count beside each label.' : layer === 'game' ? 'Empire: the XP each part of the tower has earned you.' : 'Pipeline: the six planted growth beds. Switch layers at the bottom left of the view.'}</div>
      <div><span class="lg-dot" style="background:#e2c477"></span>Planted markers represent ventures. The ring shows readiness for the next stage.</div>
      <div><span class="lg-dot" style="background:${GROUPS.knowledge.color}"></span>Reading cottages: Knowledge. <span class="lg-dot" style="background:${GROUPS.capital.color};margin-left:6px"></span>Farmhouses: Capital. <span class="lg-dot" style="background:${GROUPS.governance.color};margin-left:6px"></span>Stone cottages: Governance. <span class="lg-dot" style="background:${GROUPS.operations.color};margin-left:6px"></span>Timber barns: Operations.</div>
      <div>Orchards grow as your level increases. The farm has a vineyard, greenhouse, pond and neighbouring venture plots. The sky follows your clock unless you fix it.</div>
      <div style="margin-top:6px">Drag to orbit · scroll or pinch to zoom · click a garden bed, venture marker, farm building or level card.</div>
    </div>`;
}


// ---------- Game panels ----------
const placeStat = (sc, k) => (k === 'hq' ? { needs: sc.G.attention.filter((n) => n.k === 'ventures' || n.k === 'core'), done: sc.G.events.filter((e) => e.k === 'ventures'), xp: sc.G.events.filter((e) => e.k === 'ventures').reduce((a, e) => a + e.xp, 0) } : sc.stat({ kind: 'module', id: k }));
const questPlace = (n) => (n.venture && GW.placeOf(`v:${n.venture}`) ? `v:${n.venture}` : n.k === 'ventures' || n.k === 'core' || !GW.placeOf(n.k) ? 'hq' : n.k);
function liveVentures() { return store.get().ventures.filter((v) => v.stage !== 'Parked'); }
function tasksAt(k) {
  const s = store.get(), out = [];
  (s.gameTasks || []).filter((x) => (x.ws || 'hq') === k).forEach((x) => out.push({ ...x, src: 'g' }));
  s.ventures.forEach((v) => (v.tasks || []).forEach((x) => { if ((x.ws || (k === 'hq' ? 'hq' : '')) === k) out.push({ ...x, src: v.id, vname: v.name }); }));
  return out.sort((a, b) => (a.done - b.done) || String(a.due || '9').localeCompare(String(b.due || '9')));
}

function frameTourStop(i){
 const stop=ESTATE_TOUR[i];tourIndex=i;
 const target={base:cam.base+Math.atan2(Math.sin(stop.yaw-cam.base),Math.cos(stop.yaw-cam.base)),pitch:stop.pitch,zoom:stop.zoom,target:stop.target.slice()};
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){cam.base=target.base;cam.pitch=target.pitch;cam.zoom=cam.zoomT=target.zoom;cam.tt=cam.tc=target.target;cameraJourney=null;}
 else cameraJourney={at:performance.now(),from:{base:cam.base,pitch:cam.pitch,zoom:cam.zoom,target:cam.tc.slice()},to:target};
 loop?.panel();
}
function tourPanelHTML(){
 const stop=ESTATE_TOUR[tourIndex];
 return `<div class="estate-tour"><div class="eyebrow">A WALK AROUND THE ESTATE · ${tourIndex+1} / ${ESTATE_TOUR.length}</div><h2>${esc(stop.title)}</h2><p>${esc(stop.note)}</p><div class="tour-progress">${ESTATE_TOUR.map((_,i)=>`<button data-act="tourStop" data-id="${i}" aria-label="Tour stop ${i+1}" aria-current="${i===tourIndex?'step':'false'}"></button>`).join('')}</div><div class="tour-actions"><button class="btn" data-act="tourPrevious" ${tourIndex===0?'disabled':''}>Previous</button><button class="btn primary" data-act="tourNext">${tourIndex===ESTATE_TOUR.length-1?'Start again':'Next stop'} ${icon('arrow')}</button></div><button class="btn tour-walk" data-act="tourWalk">Walk here</button><button class="btn ghost" data-act="estateView">Return to estate view</button><p class="small muted">Drag to look around. The tour moves only when you choose a stop.</p></div>`;
}
function estateWelcomeHTML(sc){
 const live=sc.ventures.filter(v=>v.stage!=='Parked'),urgent=sc.G.attention.filter(n=>n.sev>=2);
 return `<div class="eng-head"><div class="eyebrow">WELCOME TO YOUR ESTATE</div><h2>Good things<br>grow with care.</h2><p>Choose who to explore with, then follow a path to your next piece of work.</p></div>
 <button class="btn estate-tour-start" data-act="startTour">Take a look around ${icon('arrow')}</button><div class="estate-people">${['matthew','lizzie'].map(id=>{const p=PERSONAS.find(p=>p.id===id);return `<button class="estate-person" data-act="exploreAs" data-id="${id}">${personaPortrait(p)}<span><strong>${esc(avatarCfg(id).name)}</strong><small>Explore the farm ${icon('arrow')}</small></span></button>`;}).join('')}</div>
 <div class="estate-summary"><div><b>${live.length}</b><span>Growing ventures</span></div><div><b>${sc.G.level.n}</b><span>Estate level</span></div></div>
 ${urgent.length?`<button class="estate-attention" data-act="showAttention"><span class="sync-dot"></span><span>${urgent.length} things need your attention</span>${icon('arrow')}</button>`:'<p class="small muted">Everything is in hand. Take a look around.</p>'}
 <h4 class="eng-sub">A place for your next step</h4><div class="estate-destinations">${[['hq','Venture farmhouse','Shape a plan'],['wiki','Learning cottage','Find something worth knowing'],['procure','Operations barn','Bring the plan to life']].map(([id,name,note])=>`<button data-act="goto" data-id="${id}"><span><b>${name}</b><small>${note}</small></span>${icon('arrow')}</button>`).join('')}</div>
 <button class="btn sm ghost" data-act="showProgress">Progress & milestones ${icon('arrow')}</button>`;
}
function playHomeHTML(sc) {
  const act = activeId(), c = gameRT.chars[act], walking = c && c.path.length && c.goal;
  if(characterView){
    const a=avatarCfg(act),other=act==='matthew'?'lizzie':'matthew',p=PERSONAS.find(p=>p.id===act);
    return `<div class="character-studio"><div class="eyebrow">CHARACTER STUDIO</div><h2>${esc(a.name)}</h2><p>Meet your guide around the estate.</p>${personaPortrait(p)}<div class="character-controls"><button class="btn primary" data-act="wardrobe" data-id="${act}">Open wardrobe</button><button class="btn" data-act="inspectChar" data-id="${other}">View ${esc(avatarCfg(other).name)}</button><button class="btn ghost character-return" data-act="inspectChar" data-id="${act}">Return to the farm ${icon('arrow')}</button></div><p class="small muted">Drag to look around · scroll or pinch to zoom · Escape to return.</p></div>`;
  }
  const card = (id) => { const a = avatarCfg(id), on = id === act; return `<div class="gm-char ${on ? 'on' : ''}"><div class="gm-face" style="background:${a.skin};border-color:${a.hair}">${personaPortrait(PERSONAS.find(p => p.id === id))}</div><div class="grow"><b>${esc(a.name)}</b><div class="small muted">${on ? 'You are playing' : 'Following along'}</div></div>${on ? '' : `<button class="btn sm" data-act="playAs" data-id="${id}">Play as</button>`}<button class="btn sm ghost" data-act="inspectChar" data-id="${id}">${characterView && on ? 'Back to farm' : 'Character view'}</button><button class="btn sm ghost" data-act="wardrobe" data-id="${id}">Wardrobe</button></div>`; };
  return `<div class="eng-head"><div class="eyebrow" style="color:#e2c477">Nature Farm · explore</div><h2>${walking ? `Walking to ${esc(c.goal.label)}…` : 'Where to next?'}</h2><p class="small muted">Follow a path to a workshop, tap open ground to roam, or use the map to visit a venture plot. Garden beds track the stages of your ventures, from first seeds to a mature harvest.</p></div>
    <div class="gm-chars">${card('matthew')}${card('lizzie')}</div>
    <h4 class="eng-sub">Workshops</h4>
    <div class="gm-places">${GW.PLACES.map((p) => { const st = placeStat(sc, p.k), sv = st.needs.reduce((a, n) => Math.max(a, n.sev), 0), W = GW.WORKSHOPS[p.k]; return `<button class="gm-place" data-act="goto" data-id="${p.k}"><span class="gm-pin" style="background:${p.k === 'hq' ? '#e2c477' : GROUPS[p.group]?.color || '#888'}"></span><span class="grow"><b>${esc(W?.title || p.label)}</b></span>${st.needs.length ? `<span class="gm-n" style="background:${SEV_COLOR[sv]}">${st.needs.length}</span>` : ''}</button>`; }).join('')}</div>
    <h4 class="eng-sub">Venture plots</h4>
    <div class="gm-places">${GW.islands().map((p) => { const th = WI.THEMES[p.theme], n = sc.G.venture(p.id).needs.length; return `<button class="gm-place" data-act="goto" data-id="${p.k}"><span class="gm-pin" style="background:${th.color}"></span><span class="grow"><b>${esc(p.label)}</b><span class="small muted" style="display:block">${esc(th.title)} · ${p.level < 0 ? 'parked' : esc(WI.BUILD_STEPS[p.level].toLowerCase())}</span></span>${n ? `<span class="gm-n" style="background:${SEV_COLOR[2]}">${n}</span>` : ''}</button>`; }).join('') || '<p class="small muted">Plant a venture and its farm plot appears.</p>'}</div>
    <h4 class="eng-sub">Orders of the day</h4>
    ${sc.G.quests.length ? `<div class="eng-feed">${sc.G.quests.map((n) => `<button class="eng-row gm-btnrow" data-act="goto" data-id="${questPlace(n)}"><span class="eng-dot" style="background:${SEV_COLOR[n.sev]}"></span><span class="grow small">${esc(n.text)}</span>${n.xp ? `<span class="eng-xp">+${n.xp}</span>` : ''}</button>`).join('')}</div>` : '<p class="small muted">No open orders. Visit Venture HQ and write the next section of a plan.</p>'}
    ${empireHTML(sc, false).split('<h4 class="eng-sub">Orders of the day</h4>')[0]}`;
}

function districtHTML(sc, k) {
  const isle = GW.placeOf(k), v = isle && store.byId('ventures', isle.id), who = avatarCfg(activeId()).name;
  if (!v) { gameRT.at = null; return playHomeHTML(sc); }
  const th = WI.THEMES[isle.theme], lv = v.stage === 'Parked' ? -1 : FLOW.indexOf(v.stage), rd = readiness(v), nxt = nextStage(v.stage), st = sc.G.venture(v.id);
  if (!['build', 'plan', 'tasks', 'needs'].includes(gameRT.wtab)) gameRT.wtab = 'build';
  const tab = (id, l, n) => `<button class="eng-tab ${gameRT.wtab === id ? 'on' : ''}" data-act="wtab" data-tab="${id}">${l}${n != null ? `<span class="n">${n}</span>` : ''}</button>`;
  const tasks = (v.tasks || []).slice().sort((a, b) => (a.done - b.done) || String(a.due || '9').localeCompare(String(b.due || '9')));
  let body = '';
  if (gameRT.wtab === 'build') {
    body = `<div class="gm-steps">${WI.BUILD_STEPS.map((s, i) => `<div class="gm-step ${i <= lv ? 'done' : i === lv + 1 ? 'next' : ''}"><span class="tick">${i <= lv ? '✓' : i + 1}</span><span class="grow"><b>${esc(s)}</b><span class="small muted" style="display:block">${i <= lv ? `Built at ${FLOW[i]}` : `Unlocks when ${esc(v.name)} rises to ${FLOW[i]}`}</span></span></div>`).join('')}</div>
      ${v.stage === 'Parked' ? `<p class="small muted">${esc(STAGE_INFO.Parked)}</p><button class="btn primary" data-act="revive" data-id="${v.id}">Revive to Idea</button>` : nxt ? `<h4 class="eng-sub">To build the next stage <span class="muted">· +${100 * (FLOW.indexOf(nxt) + 1)} XP</span></h4>${gateList(rd.gates)}<div class="eng-actions"><button class="btn ${rd.pct >= 1 ? 'primary' : ''}" data-act="advance" data-id="${v.id}">${icon('arrow')} Rise to ${nxt}</button></div>` : '<p class="small muted">Fully built. This venture is at the canopy.</p>'}`;
  } else if (gameRT.wtab === 'plan') { gameRT.planV = v.id; body = planStudioHTML(); }
  else if (gameRT.wtab === 'tasks') {
    body = `<div class="row" style="margin:6px 0 10px"><button class="btn primary sm" data-act="gameTaskNew" data-ws="hq" data-venture="${v.id}">${icon('plus')} New task</button><span class="small muted right">+10 XP each when done</span></div>
      ${tasks.length ? tasks.slice(0, 20).map((x) => `<div class="check-item ${x.done ? 'done' : ''}"><input type="checkbox" ${x.done ? 'checked' : ''} data-change="gameTaskDone" data-id="${esc(x.id)}" data-src="${esc(v.id)}" aria-label="Done"><div class="txt">${esc(x.text)}<div class="small muted">${x.due ? `due ${fmtDate(x.due)}` : 'no date'}${x.done && x.doneOn ? ` · done ${fmtDate(x.doneOn)}` : ''}</div></div></div>`).join('') : '<p class="small muted">No tasks for this venture yet.</p>'}`;
  } else body = statusHTML(st);
  return `${artImg(`island-${isle.theme}.png`, 'art-banner', th.title)}<div class="eng-head"><div class="eyebrow" style="color:${th.color}">${esc(who)} is visiting · ${esc(th.title)}</div><h2>${esc(v.name)}</h2><p class="small muted">${esc(th.blurb)}</p></div>
    <div class="row" style="gap:8px;margin-bottom:8px;flex-wrap:wrap"><button class="btn sm ghost" data-act="leavePlace">← Leave</button><a class="btn sm ghost" href="#/ventures/${v.id}">Open the venture</a><span class="badge right" style="color:${STAGE_COLOR[v.stage]}">${esc(v.stage)} · ${rd.met}/${rd.total} gates</span></div>
    <div class="eng-tabs gm-tabs">${tab('build', 'Build', null)}${tab('plan', 'Plan', `${GW.planProgress(v).done}/${GW.PLAN.length}`)}${tab('tasks', 'Tasks', tasks.filter((x) => !x.done).length)}${tab('needs', 'Needs you', st.needs.length)}</div>
    <div class="gm-body">${body}</div>`;
}

function workshopHTML(sc, k) {
  if (String(k).startsWith('v:')) return districtHTML(sc, k);
  const W = GW.WORKSHOPS[k], place = GW.placeOf(k), who = avatarCfg(activeId()).name;
  if (!W) { gameRT.at = null; return playHomeHTML(sc); }
  const st = placeStat(sc, k), tasks = tasksAt(k), open = tasks.filter((x) => !x.done);
  const tab = (id, l, n) => `<button class="eng-tab ${gameRT.wtab === id ? 'on' : ''}" data-act="wtab" data-tab="${id}">${l}${n != null ? `<span class="n">${n}</span>` : ''}</button>`;
  const learned = gs().learned || {};
  let body = '';
  if (gameRT.wtab === 'learn') {
    const arts = (W.domain ? wikiArticles.filter((a) => a.domain === W.domain) : wikiArticles.slice().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))).slice(0, 5);
    body = `<div class="gm-lessons">${W.lessons.map(([id, title, text]) => { const key = `${k}.${id}`, done = learned[key]; return `<div class="gm-lesson ${done ? 'done' : ''}"><div class="row" style="gap:8px"><span class="tick">${done ? '✓' : ''}</span><b class="grow">${esc(title)}</b>${done ? `<span class="small muted">${fmtDate(done)}</span>` : `<span class="eng-xp">+${GW.LESSON_XP}</span>`}</div><p class="small" style="margin:6px 0 8px 24px">${esc(text)}</p>${done ? '' : `<button class="btn sm" style="margin-left:24px" data-act="learn" data-id="${key}">I've got this</button>`}</div>`; }).join('')}</div>
      <h4 class="eng-sub">From the wiki</h4>${arts.length ? `<div class="list">${arts.map((a) => `<a class="list-item" href="#/wiki/${esc(a.slug)}"><span class="grow small"><b>${esc(a.title)}</b>${a.summary ? `<span class="muted" style="display:block">${esc(a.summary.slice(0, 110))}${a.summary.length > 110 ? '…' : ''}</span>` : ''}</span></a>`).join('')}</div>` : `<p class="small muted">No articles here yet. <button class="btn sm" data-act="gameAsk" data-ws="${k}">Ask Claude to research this area</button></p>`}`;
  } else if (gameRT.wtab === 'do') {
    body = `${k === 'hq' ? planStudioHTML() : ''}
      <h4 class="eng-sub">${k === 'hq' ? 'Also at HQ' : 'Tools in this workshop'}</h4>
      <div class="gm-actions">${W.actions.map(([href, l]) => `<a class="btn" href="${href}">${esc(l)} ${icon('arrow')}</a>`).join('')}
        <button class="btn" data-act="gameTaskNew" data-ws="${k}">${icon('plus')} New task here</button>
        ${k !== 'hq' ? `<button class="btn" data-act="gameAsk" data-ws="${k}">${icon('spark')} Ask Claude</button>` : ''}</div>`;
  } else if (gameRT.wtab === 'tasks') {
    body = `<div class="row" style="margin:6px 0 10px"><button class="btn primary sm" data-act="gameTaskNew" data-ws="${k}">${icon('plus')} New task</button><span class="small muted right">+10 XP each when done</span></div>
      ${tasks.length ? tasks.slice(0, 20).map((x) => `<div class="check-item ${x.done ? 'done' : ''}"><input type="checkbox" ${x.done ? 'checked' : ''} data-change="gameTaskDone" data-id="${esc(x.id)}" data-src="${esc(x.src)}" aria-label="Done"><div class="txt">${esc(x.text)}<div class="small muted">${x.vname ? `${esc(x.vname)} · ` : ''}${x.due ? `due ${fmtDate(x.due)}` : 'no date'}${x.done && x.doneOn ? ` · done ${fmtDate(x.doneOn)}` : ''}</div></div></div>`).join('') : '<p class="small muted">No tasks in this workshop yet. Tasks with a date reach your Command Centre deadlines.</p>'}`;
  } else body = statusHTML(st);
  return `${artImg(`ws-${k}.png`, 'art-banner', W.title)}<div class="eng-head"><div class="eyebrow" style="color:#e2c477">${esc(who)} is in the workshop</div><h2>${esc(W.title)}</h2><p class="small muted">${esc(W.theme)}</p></div>
    <div class="row" style="gap:8px;margin-bottom:8px;flex-wrap:wrap">${interior?.k === k ? `<button class="btn sm primary" data-act="leaveStudio">Step outside</button>` : `<button class="btn sm primary" data-act="enterStudio" data-id="${k}">Enter the studio</button>`}<button class="btn sm ghost" data-act="leavePlace">← Leave</button>${k !== 'hq' && place ? `<a class="btn sm ghost" href="${MODULES.find((m) => m.k === k)?.href || '#/engine'}">Open the full module</a>` : ''}</div>
    <div class="eng-tabs gm-tabs">${tab('learn', 'Learn', W.lessons.filter(([id]) => !learned[`${k}.${id}`]).length || null)}${tab('do', k === 'hq' ? 'Plan Studio' : 'Do')}${tab('tasks', 'Tasks', open.length)}${tab('needs', 'Needs you', st.needs.length)}</div>
    <div class="gm-body">${body}</div>`;
}

function planStudioHTML() {
  const vs = liveVentures();
  if (!vs.length) return '<p class="small muted">Plant a venture first: the plan belongs to a venture.</p>';
  if (!vs.some((v) => v.id === gameRT.planV)) gameRT.planV = vs[0].id;
  const v = vs.find((x) => x.id === gameRT.planV), pr = GW.planProgress(v), p = v.plan || {};
  return `<div class="gm-plan">
    <div class="row" style="gap:8px;flex-wrap:wrap"><select class="pill-select" data-change="planVenture" aria-label="Venture">${vs.map((x) => `<option value="${x.id}" ${x.id === v.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><span class="small muted right">${pr.done}/${pr.total} sections</span></div>
    <div class="bar-track" style="margin:8px 0 10px"><div class="bar-fill" style="width:${Math.round(pr.pct * 100)}%;background:linear-gradient(90deg,#c9a54c,#ffe39a)"></div></div>
    ${GW.PLAN.map(([key, title, prompt]) => { const done = (p[key]?.text || '').trim().length >= 20; return `<button class="gm-sec ${done ? 'done' : ''}" data-act="planEdit" data-k="${key}"><span class="tick">${done ? '✓' : ''}</span><span class="grow"><b>${esc(title)}</b><span class="small muted" style="display:block">${esc(done ? p[key].text.slice(0, 90) + (p[key].text.length > 90 ? '…' : '') : prompt)}</span></span>${done ? '' : `<span class="eng-xp">+${GW.PLAN_XP}</span>`}</button>`; }).join('')}
    <div class="gm-actions" style="margin-top:10px"><button class="btn sm" data-act="planCopy">Copy plan</button><button class="btn sm" data-act="planAsk" ${pr.done ? '' : 'disabled'}>${icon('spark')} Ask Claude to critique</button><a class="btn sm ghost" href="#/ventures/${v.id}">Open venture</a></div></div>`;
}

const SWATCH = [['#1f3a5f', 'Navy'], ['#f4f4f2', 'White'], ['#1d1f24', 'Black'], ['#c9a54c', 'Gold'], ['#d9667a', 'Rose'], ['#7fb2e5', 'Sky blue'], ['#6b7a3a', 'Olive'], ['#7a2335', 'Burgundy'], ['#d8cbb0', 'Stone'], ['#8c939c', 'Grey'], ['#2f6e4a', 'Green'], ['#b8392e', 'Red'], ['#e9c46a', 'Sand'], ['#5b3a8e', 'Purple']];
function wardrobeForm(id) {
  const a = avatarCfg(id), opts = (arr) => arr.map(([v, l]) => ({ v, l })), sw = opts(SWATCH);
  const withCur = (list, cur) => (list.some((x) => x.v === cur) ? list : [{ v: cur, l: `Current (${cur})` }, ...list]);
  openForm({ title: `Wardrobe: ${a.name}`, wide: true, intro: '<p class="small muted" style="margin-top:0">Match the character to the real person. A photo helps Claude tune these exactly.</p>', values: a, fields: [
    { k: 'name', label: 'Name', required: true },
    { k: 'skin', label: 'Skin tone', type: 'select', options: withCur(SKIN.map((c, i) => ({ v: c, l: `Tone ${i + 1}` })), a.skin) },
    { k: 'hair', label: 'Hair colour', type: 'select', options: withCur(HAIR.map((c, i) => ({ v: c, l: ['Black', 'Dark brown', 'Brown', 'Chestnut', 'Light brown', 'Dark blonde', 'Blonde', 'Red', 'Grey'][i] })), a.hair) },
    { k: 'hairStyle', label: 'Hair style', type: 'select', options: opts(HAIR_STYLES) }, { k: 'facial', label: 'Facial hair', type: 'select', options: opts(FACIAL) },
    { k: 'top', label: 'Top', type: 'select', options: opts(TOPS) }, { k: 'topColor', label: 'Top colour', type: 'select', options: withCur(sw, a.topColor) },
    { k: 'bottomColor', label: 'Trousers or skirt colour', type: 'select', options: withCur(sw, a.bottomColor) }, { k: 'shoes', label: 'Shoes', type: 'select', options: withCur(sw, a.shoes) },
    { k: 'accessory', label: 'Accessory', type: 'select', options: opts(ACCESSORIES) }, { k: 'accent', label: 'Cap, visor or accent colour', type: 'select', options: withCur(sw, a.accent) },
  ], onSave: (d) => { store.update((s) => { s.settings.game = { ...(s.settings.game || {}) }; s.settings.game.avatars = { ...(s.settings.game.avatars || {}), [id]: { ...a, ...d } }; }); toast(`${d.name} updated`, 'ok'); } });
}

function gateUses(sc, k) {
  const uses = sc.ventures.flatMap((x) => x.ready.gates.filter((g) => g.module === k && !g.ok).map((g) => ({ x, g })));
  if (!uses.length) return '';
  return `<h4 class="eng-sub">Blocking right now</h4><div class="list">${uses.slice(0, 6).map(({ x, g }) => `<a class="list-item" href="${g.href}"><span class="grow small"><b>${esc(x.v.name)}</b>: ${esc(g.label)}</span></a>`).join('')}</div>`;
}

// ---------- View ----------
function moveStage(id, to) {
  store.update((s) => {
    const v = s.ventures.find((x) => x.id === id); if (!v) return;
    (v.history ||= []).push({ date: today(), from: v.stage, to });
    v.stage = to; v.updated = today();
  });
}
const setTower = (patch) => store.update((s) => { s.settings.tower = { ...(s.settings.tower || {}), ...patch }; }, { render: false });

export default {
  title: 'Nature Farm',
  async render(s) {
    try { const ix = await K.loadIndex(); wikiArticles = ix.articles || []; wikiCount = wikiArticles.length; } catch { wikiCount = 0; wikiArticles = []; }
    const live = s.ventures.filter((v) => v.stage !== 'Parked');
    const rows = live.map((v) => ({ v, r: readiness(v) })).sort((a, b) => FLOW.indexOf(b.v.stage) - FLOW.indexOf(a.v.stage) || b.r.pct - a.r.pct);
    const t = s.settings.tower || {};
    return `
    <header class="farm-masthead"><div><div class="eyebrow">DE CASTRO ESTATE · YOUR LIVING WORKSPACE</div><h1>The Nature Farm</h1><p>A place to think clearly, build patiently, and grow together.</p></div><a class="btn primary" href="#/ventures">${icon('plus')} New venture</a></header>
    <div class="eng-wrap">
      <div class="eng-stage card flush"><div class="farm-camera-tools" role="toolbar" aria-label="Farm camera"><button class="btn sm" data-act="estateView">Estate view</button><button class="btn sm" data-act="scenicView">Scenic view</button><button class="btn sm" data-act="exploreView">Explore on foot</button><button class="btn sm" data-act="toggleLabels" aria-pressed="${!!t.labels}">Place labels</button><button class="btn sm" data-act="fullScreen" aria-label="Toggle expanded farm view">${icon('expand')} Expand view</button></div><canvas id="eng-canvas" aria-hidden="true"></canvas><canvas id="eng-overlay" aria-label="Interactive 3D nature farm with planted stage beds, farmhouse workshops, orchards, vineyard and venture plots"></canvas>
        <div class="eng-layers" role="toolbar" aria-label="Farm progress layers"><button class="eng-layer eng-play ${t.play ? 'on' : ''}" data-act="playToggle">${t.play ? '■ Exit game' : '▶ Play'}</button>${LAYERS.map(([k, l]) => `<button class="eng-layer ${(t.layer || 'pipeline') === k ? 'on' : ''}" data-act="layer" data-id="${k}" aria-pressed="${(t.layer || 'pipeline') === k}">${l}</button>`).join('')}
          <select class="eng-sky" data-change="sky" aria-label="Sky">${SKIES.map(([k, l]) => `<option value="${k}" ${(t.sky || 'live') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <aside class="eng-panel card" id="eng-panel"></aside>
    </div>
    <div class="card flush mt"><div class="card-head"><h3>Growth readiness</h3><div class="right small muted">Gates met for each venture’s next growth stage</div></div>
      ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Venture</th><th>Stage</th><th>Next</th><th style="width:38%">Readiness</th><th class="num">Score</th></tr></thead><tbody>
      ${rows.map(({ v, r }) => `<tr class="click" data-act="pickVenture" data-id="${v.id}"><td><b>${esc(v.name)}</b></td><td><span class="badge" style="color:${STAGE_COLOR[v.stage]}">${esc(v.stage)}</span></td><td class="small muted">${esc(nextStage(v.stage) || '—')}</td>
        <td><div class="bar-track"><div class="bar-fill" style="width:${Math.round(r.pct * 100)}%;background:${r.pct >= 1 ? 'var(--green)' : STAGE_COLOR[v.stage]}"></div></div><div class="small muted" style="margin-top:3px">${r.met}/${r.total} · ${esc(r.gates.find((g) => !g.ok)?.label || 'All gates met')}</div></td>
        <td class="num"><span class="score-ring" style="font-size:16px">${store.ventureScore(v, RUBRIC)}</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No live ventures. Plant an idea to start the farm.</div>'}
    </div>`;
  },
  mount(el) {
    const canvas = el.querySelector('#eng-canvas'), overlay = el.querySelector('#eng-overlay'), panel = el.querySelector('#eng-panel');
    if (canvas && overlay && panel) start(canvas, overlay, panel);
  },
  actions: {
    startDiscovery() {
      discovery = {visited: new Set(), complete: false};
      setTower({play:true, sky:'dusk'});
      characterView = false;
      tourIndex = null;
      loop?.setPlay(true);
      const play = document.querySelector('.eng-play');
      if (play) { play.textContent = '■ Exit game'; play.classList.add('on'); }
    },
    exploreAs(el) {
      store.update(s=>{s.settings.game={...(s.settings.game||{}),active:el.dataset.id};},{render:false});
      setTower({play:true});characterView=false;selected={kind:'core',id:null};loop?.setPlay(true);
      const b=document.querySelector('.eng-play');if(b){b.textContent='■ Exit game';b.classList.add('on');}
    },
    showAttention(){document.querySelector('[data-act="layer"][data-id="attention"]')?.click();},
    showProgress(){document.querySelector('[data-act="layer"][data-id="game"]')?.click();},
    scenicView(){
      setTower({play:false,camera:'scenic'});loop?.setPlay(false);characterView=false;tourIndex=null;selected={kind:'core',id:null};
      cam={...CAM0,base:.85,pitch:.28,zoom:.85,zoomT:.85,tt:[0,1.1,0],tc:[0,1.1,0]};loop?.setScenic?.(true);loop?.panel();
      const b=document.querySelector('.eng-play');if(b){b.textContent='▶ Play';b.classList.remove('on');}
    },
    startTour(){
      setTower({play:false});loop?.setPlay(false);tourIndex=0;selected={kind:'core',id:null};
      loop?.setScenic?.(true);frameTourStop(0);
      const b=document.querySelector('.eng-play');if(b){b.textContent='▶ Play';b.classList.remove('on');}
    },
    tourStop(el){
      const i=Number(el.dataset.id);if(!Number.isInteger(i)||i<0||i>=ESTATE_TOUR.length)return;
      frameTourStop(i);
    },
    tourNext(){frameTourStop(((tourIndex??-1)+1)%ESTATE_TOUR.length);},
    tourPrevious(){if(tourIndex!==null&&tourIndex>0)frameTourStop(tourIndex-1);},
    tourWalk(){
      if(tourIndex===null)return;const stop=ESTATE_TOUR[tourIndex],p=GW.toPolar([stop.walk[0],0,stop.walk[1]]);
      setTower({play:true});loop?.setPlay(true);loop?.walkTo(null,{deg:p.deg,r:p.r});
      const b=document.querySelector('.eng-play');if(b){b.textContent='■ Exit game';b.classList.add('on');}
    },
    estateView() {
      setTower({play:false,camera:'estate'});characterView=false;selected={kind:'core',id:null};
      tourIndex=null;cam={...CAM0,tt:[0,.5,0],tc:[0,.5,0]};loop?.setPlay(false);
      const b=document.querySelector('.eng-play');if(b){b.textContent='▶ Play';b.classList.remove('on');}
    },
    exploreView() {
      setTower({play:true});characterView=false;loop?.setPlay(true);
      const b=document.querySelector('.eng-play');if(b){b.textContent='■ Exit game';b.classList.add('on');}
    },
    toggleLabels(el) {const on=!tw().labels;setTower({labels:on});el.setAttribute('aria-pressed',String(on));},
    fullScreen(el) {
      const wrap=document.querySelector('.eng-wrap');if(!wrap)return;
      const expanded=wrap.classList.toggle('farm-immersive');
      el.innerHTML=icon('expand')+(expanded?' Close expanded view':' Expand view');
      el.setAttribute('aria-pressed',String(expanded));
      if(expanded){wrap.tabIndex=-1;wrap.focus({preventScroll:true});}
    },
    resetCam() { cam = { ...CAM0, auto: cam.auto, tt: [0, 0.5, 0], tc: cam.tc }; },
    toggleSpin(el) {
      if (cam.auto) { cam.base += Math.sin(cam.phase) * cam.swayAmp; cam.auto = false; }
      else { cam.phase = 0; cam.auto = true; }
      el.textContent = cam.auto ? 'Pause rotation' : 'Rotate';
    },
    layer(el) {
      setTower({ layer: el.dataset.id });
      el.parentElement.querySelectorAll('.eng-layer').forEach((b) => { const on = b.dataset.id === el.dataset.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      if (el.dataset.id === 'game') selected = { kind: 'core', id: null };
      ptab = el.dataset.id === 'progress' ? 'done' : 'needs';
      loop?.setLayer();
    },
    sky(el) { setTower({ sky: el.value }); },
    playToggle(el) { const on = !isPlay(); setTower({ play: on }); el.textContent = on ? '■ Exit game' : '▶ Play'; el.classList.toggle('on', on); loop?.setPlay(on); if (on) toast('Tap a farm building to walk there', 'ok'); },
    goto(el) { if (!isPlay()) { setTower({ play: true }); loop?.setPlay(true); document.querySelector('.eng-play')?.classList.add('on'); } loop?.walkTo(el.dataset.id); },
    enterStudio(el) { if (!isPlay()) { setTower({ play: true }); loop?.setPlay(true); const b = document.querySelector('.eng-play'); if (b) { b.textContent = '■ Exit game'; b.classList.add('on'); } } loop?.enterStudio?.(el.dataset.id); },
    leaveStudio() { loop?.leaveStudio?.(); },
    oc(el) { loop?.office?.(el.dataset.op, el); },
    leavePlace() { loop?.leaveStudio?.(); gameRT.at = null; selected = { kind: 'core', id: null }; loop?.panel(); },
    wtab(el) { gameRT.wtab = el.dataset.tab; loop?.panel(); },
    playAs(el) { store.update((s) => { s.settings.game = { ...(s.settings.game || {}), active: el.dataset.id }; }, { render: false }); gameRT.at = null; loop?.panel(); toast(`Playing as ${avatarCfg(el.dataset.id).name}`, 'ok'); },
    inspectChar(el) {
      const same=activeId()===el.dataset.id;
      characterView=!(characterView&&same);
      store.update(s=>{s.settings.game={...(s.settings.game||{}),active:el.dataset.id};},{render:false});
      cam.zoomT=characterView?.047:.1;cam.zoom=cam.zoomT;cam.pitch=characterView?.16:.3;cam.auto=false;
      const c=gameRT.chars[el.dataset.id];if(characterView&&c){cam.base=Math.PI/2-c.yaw;cam.tt=[c.pos[0],c.pos[1]+.38,c.pos[2]];cam.tc=cam.tt.slice();}
      gameRT.at=null;loop?.panel();
    },
    wardrobe(el) { wardrobeForm(el.dataset.id); },
    learn(el) { const id = el.dataset.id; store.update((s) => { s.settings.game = { ...(s.settings.game || {}) }; s.settings.game.learned = { ...(s.settings.game.learned || {}), [id]: today() }; }, { render: false }); toast(`Lesson learned: +${GW.LESSON_XP} XP`, 'ok'); loop?.refresh(); },
    gameTaskNew(el) {
      const ws = el.dataset.ws || gameRT.at || 'hq';
      openForm({ title: `New task · ${GW.WORKSHOPS[ws]?.title || 'Workshop'}`, values: { ws, venture: el.dataset.venture || (ws === 'hq' ? gameRT.planV || '' : '') }, fields: [
        { k: 'text', label: 'What needs doing?', required: true, full: true },
        { k: 'venture', label: 'Venture', type: 'select', options: () => [{ v: '', l: 'General (the empire)' }, ...liveVentures().map((v) => ({ v: v.id, l: v.name }))] },
        { k: 'due', label: 'Due date', type: 'date', hint: 'Dated tasks reach your deadlines' },
        { k: 'ws', label: 'Workshop', type: 'select', options: GW.PLACES.map((p) => ({ v: p.k, l: GW.WORKSHOPS[p.k]?.title || p.label })) },
      ], onSave: (d) => {
        store.update((s) => {
          const rec = { id: uid('t'), text: d.text, due: d.due || '', done: false, doneOn: '', ws: d.ws, created: today() };
          if (d.venture) { const v = s.ventures.find((x) => x.id === d.venture); (v.tasks ||= []).push(rec); v.updated = today(); } else (s.gameTasks ||= []).push(rec);
        }, { render: false });
        toast('Task created', 'ok'); gameRT.wtab = 'tasks'; loop?.refresh();
      } });
    },
    gameTaskDone(el) {
      store.update((s) => {
        const list = el.dataset.src === 'g' ? s.gameTasks : s.ventures.find((v) => v.id === el.dataset.src)?.tasks;
        const x = (list || []).find((y) => y.id === el.dataset.id); if (!x) return;
        x.done = el.checked; x.doneOn = el.checked ? today() : '';
      }, { render: false });
      if (el.checked) toast('Done: +10 XP', 'ok');
      loop?.refresh();
    },
    planVenture(el) { gameRT.planV = el.value; loop?.panel(); },
    planEdit(el) {
      const v = store.byId('ventures', gameRT.planV), key = el.dataset.k, sec = GW.PLAN.find((x) => x[0] === key), cur = (v.plan || {})[key] || {};
      openForm({ title: `${v.name}: ${sec[1]}`, wide: true, values: { text: cur.text || '' }, fields: [{ k: 'text', label: sec[2], type: 'textarea', full: true, hint: 'Twenty characters or more counts as written. Be specific: names, numbers, dates.' }],
        onSave: (d) => {
          const was = (cur.text || '').trim().length >= 20, now = (d.text || '').trim().length >= 20;
          store.update((s) => { const x = s.ventures.find((y) => y.id === v.id); x.plan = { ...(x.plan || {}), [key]: { text: d.text || '', on: cur.on || today() } }; x.updated = today(); }, { render: false });
          if (now && !was) toast(`Plan section written: +${GW.PLAN_XP} XP`, 'ok');
          loop?.refresh();
        } });
    },
    planCopy() { const v = store.byId('ventures', gameRT.planV); copyText(GW.planMarkdown(v)); toast('Plan copied as Markdown', 'ok'); },
    planAsk() {
      const v = store.byId('ventures', gameRT.planV);
      K.addToQueue({ type: 'review', title: `Plan review: ${v.name}`, question: `Critique this business plan as a sceptical investor would. For each section say what is strong, what is missing or unproven, and the cheapest test that would prove or disprove it. Check any market figures against current sources and cite them.

${GW.planMarkdown(v)}`, domain: 'Business & Ventures', venture: v.id, priority: 'Normal' });
      toast(K.mode() === 'connected' ? 'Sent to Claude' : 'Queued. Connect your vault so Claude can pick it up.', 'ok');
    },
    gameAsk(el) {
      const ws = el.dataset.ws, W = GW.WORKSHOPS[ws];
      openForm({ title: `Ask Claude · ${W?.title || ''}`, fields: [{ k: 'title', label: 'Your question', required: true, full: true, placeholder: 'Decision-shaped: what will the answer help you decide?' }, { k: 'question', label: 'Detail and the decision it informs', type: 'textarea' }],
        onSave: (d) => { K.addToQueue({ type: 'research', title: d.title, question: d.question || '', domain: W?.domain || 'Business & Ventures', venture: '', priority: 'Normal' }); toast(K.mode() === 'connected' ? 'Sent to Claude' : 'Queued. Connect your vault so Claude can pick it up.', 'ok'); } });
    },
    ptab(el) { ptab = el.dataset.tab; loop?.panel(); },
    allMilestones() { showAllMs = true; loop?.panel(); },
    pickVenture(el) { loop?.select({ kind: 'venture', id: el.dataset.id }); if (window.innerWidth < 1100) document.getElementById('eng-panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); },
    pickModule(el) { loop?.select({ kind: 'module', id: el.dataset.id }); },
    pickStage(el) { loop?.select({ kind: 'stage', id: el.dataset.id }); },
    newVenture(el, e) { e.preventDefault(); import('./ventures.js').then((m) => m.default.actions.new()); },
    async advance(el) {
      const v = store.byId('ventures', el.dataset.id); const nxt = nextStage(v.stage); if (!nxt) return;
      const r = readiness(v);
      if (r.pct < 1 && !(await confirmBox(`${v.name} has met ${r.met} of ${r.total} gates for ${nxt}. Advance anyway? Skipping gates is how capital gets lost.`, `Advance to ${nxt}`))) return;
      selected = { kind: 'venture', id: v.id }; moveStage(v.id, nxt); toast(`${v.name} rose to ${nxt}: +${100 * (FLOW.indexOf(nxt) + 1)} XP`, 'ok');
    },
    back(el) { const v = store.byId('ventures', el.dataset.id); const p = prevStage(v.stage); if (p) { selected = { kind: 'venture', id: v.id }; moveStage(v.id, p); } },
    async park(el) { const v = store.byId('ventures', el.dataset.id); if (await confirmBox(`Park ${v.name}? It will rest in the seed vault on the farm until you revive it.`, 'Park')) { selected = { kind: 'venture', id: v.id }; moveStage(v.id, 'Parked'); } },
    revive(el) { selected = { kind: 'venture', id: el.dataset.id }; moveStage(el.dataset.id, 'Idea'); },
    diligence(el) {
      const v = store.byId('ventures', el.dataset.id);
      const item = K.addToQueue({ type: 'diligence', title: `Due diligence: ${v.name}`, question: `Assess ${v.name} (${v.summary}). Cover market size and demand evidence in the UAE/GCC, competitors and pricing benchmarks, regulatory and licensing requirements, unit economics benchmarks, capital required and key risks. Recommend the three riskiest assumptions to test first and the cheapest test for each.`, domain: 'Business & Ventures', venture: v.id, priority: 'High' });
      if (K.mode() !== 'connected') copyText(K.promptFor(item, store.get().ventures));
      toast('Diligence sent to Claude', 'ok');
    },
  },
};
