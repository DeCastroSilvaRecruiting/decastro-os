// Walk-in studios: the inside of every workshop and Venture HQ, built off-stage and drawn on its own when you go in.
// One high-tech studio layout, tinted by the building's group colour: polished floor, linear ceiling light, a timber
// fin wall around a live data wall, a holo-table showing the whole estate, work desks with monitors and a glass wall
// looking out over the valley. Everything is in avatar scale (an avatar stands about 0.75 tall).
import { Mesh, box, sphere, frustum, tube, circlePts, hex, mt, V, TAU } from './gl.js';

/** Where the studio sits (far from the estate, never drawn with it) and its inner size. */
export const ORIGIN = [0, 0, 90];
export const ROOM = { w: 7, d: 5, h: 1.45 };
const O = (x, y, z) => [ORIGIN[0] + x, ORIGIN[1] + y, ORIGIN[2] + z];
const col = (h, a) => (a === undefined ? hex(h) : [...hex(h), a]);

/** A flat quad with chosen uvs (the screen's image, or part of it). p0 is bottom-left; ax runs right, ay runs up. */
function panel(m, c, ax, ay, n, o, uv = [0, 0, 1, 1]) {
  const P = (sx, sy) => V.add(V.add(c, V.mul(ax, sx)), V.mul(ay, sy));
  const ids = [[-1, -1, uv[0], uv[1]], [1, -1, uv[2], uv[1]], [1, 1, uv[2], uv[3]], [-1, 1, uv[0], uv[3]]].map(([x, y, u, v]) => m.vert(P(x, y), n, o.col, o.mat, [u, v]));
  m.quad(ids[0], ids[1], ids[2], ids[3]);
}
/** Mark every vertex added since `from` as spinning about a pivot (material kind 13: uv holds the pivot, colour alpha the speed). */
function spin(m, from, pivot, speed) { for (let i = from; i < m.n; i++) { const k = i * 16; m.v[k + 9] = 0.1 + speed; m.v[k + 14] = pivot[0]; m.v[k + 15] = pivot[2]; } }

/**
 * Build the studio for one building. `info` = { accent, pillars: [{ h, on }] } where pillars are the holo-table's
 * workshop columns (height from what needs you there; `on` marks this building). Returns the groups and the spots.
 */
export function buildInterior(R, info) {
  R.removeTag('interior');
  const accent = info.accent || '#e2c477', A = (a) => col(accent, a);
  const groups = [];
  const add = (m, o = {}) => { const g = R.addGroup(m, { pass: 'opaque', shadow: true, tag: 'interior', center: O(0, 0.6, 0), ...o }); if (g) groups.push(g); return g; };
  const { w, d, h } = ROOM, hw = w / 2, hd = d / 2;

  // ---- shell: polished floor, ceiling, walls (the shell does not cast shadows so the key light reaches the room)
  // The floor is drawn last and slightly see-through over a mirrored copy of the room: real reflections.
  const floor = new Mesh();
  panel(floor, O(0, 0, 0), [hw + 0.1, 0, 0], [0, 0, -hd - 0.1], [0, 1, 0], { col: col('#15181d', 0.8), mat: mt(0.12, 0.2, 0, 31) });
  const floorG = R.addGroup(floor, { pass: 'glass', shadow: false, tag: 'interior', center: O(0, 0, 0) });
  const shell = new Mesh();
  box(shell, O(0, h + 0.03, 0), w + 0.2, 0.06, d + 0.2, 0, { col: col('#181b20'), mat: mt(0.92, 0, 0, 0) });
  box(shell, O(0, h / 2, -hd - 0.03), w + 0.2, h, 0.06, 0, { col: col('#1d2127'), mat: mt(0.85, 0, 0, 0) });
  box(shell, O(-hw - 0.03, h / 2, 0), 0.06, h, d, 0, { col: col('#20242a'), mat: mt(0.88, 0, 0, 0) });
  box(shell, O(0, h / 2, hd + 0.03), w + 0.2, h, 0.06, 0, { col: col('#1d2127'), mat: mt(0.85, 0, 0, 0) });
  // skirting and the window wall's sill and head
  box(shell, O(0, 0.025, -hd + 0.01), w, 0.05, 0.02, 0, { col: col('#0d0f12'), mat: mt(0.4, 0.6, 0, 0) });
  box(shell, O(hw + 0.01, 0.05, 0), 0.08, 0.1, d, 0, { col: col('#0f1114'), mat: mt(0.35, 0.7, 0, 0) });
  box(shell, O(hw + 0.01, h - 0.06, 0), 0.08, 0.12, d, 0, { col: col('#0f1114'), mat: mt(0.35, 0.7, 0, 0) });
  add(shell, { shadow: false });

  // ---- light: linear ceiling strips, accent coves, floor inlays (emissive; the bloom pass makes them glow)
  const light = new Mesh();
  for (const z of [-1.6, -0.55, 0.5, 1.55]) {
    box(light, O(-0.2, h - 0.004, z), w - 1.2, 0.012, 0.05, 0, { col: col('#fff8ee'), mat: mt(0.4, 0, 3.2, 11) });
    box(light, O(-0.2, h - 0.002, z), w - 1.1, 0.008, 0.11, 0, { col: col('#0b0c0e'), mat: mt(0.3, 0.8, 0, 0) });
  }
  box(light, O(-hw + 0.03, h - 0.09, 0), 0.02, 0.02, d - 0.2, 0, { col: A(), mat: mt(0.4, 0, 2.4, 11) });
  box(light, O(0, h - 0.09, -hd + 0.03), w - 0.2, 0.02, 0.02, 0, { col: A(), mat: mt(0.4, 0, 2.4, 11) });
  for (const z of [-2.05, 2.05]) box(light, O(-0.3, 0.002, z), w - 1.4, 0.005, 0.018, 0, { col: A(), mat: mt(0.4, 0, 1.6, 11) });
  add(light, { shadow: false });

  // ---- data wall: timber fins either side of a large live screen
  const wall = new Mesh();
  for (let x = -hw + 0.18; x <= hw - 0.15; x += 0.17) {
    if (Math.abs(x) < 1.62) continue;
    box(wall, O(x, h / 2, -hd + 0.06), 0.06, h - 0.02, 0.1, 0, { col: col('#6e4b33'), mat: mt(0.7, 0, 0, 17) });
  }
  box(wall, O(0, 0.79, -hd + 0.035), 3.0, 1.17, 0.05, 0, { col: col('#0a0b0d'), mat: mt(0.28, 0.7, 0, 0) });
  for (const x of [-1.56, 1.56]) box(wall, O(x, 0.79, -hd + 0.07), 0.018, 1.2, 0.02, 0, { col: A(), mat: mt(0.4, 0, 2.2, 11) });
  add(wall, { shadow: false });
  const screen = new Mesh();
  panel(screen, O(0, 0.79, -hd + 0.062), [1.44, 0, 0], [0, 0.54, 0], [0, 0, 1], { col: col('#ffffff'), mat: mt(0.2, 0, 1.55, 30) });
  add(screen, { shadow: false });

  // ---- holo-table: the estate in miniature, one glowing column per workshop
  const T0 = O(0.35, 0, 0.55), table = new Mesh();
  frustum(table, T0[0], T0[2], 0.2, 0.13, 24, 0, 0.3, 0, { col: col('#111316'), mat: mt(0.25, 0.85, 0, 0), capTop: true });
  frustum(table, T0[0], T0[2], 0.62, 0.62, 48, 0.3, 0.33, 0, { col: col('#0d0f12'), mat: mt(0.2, 0.8, 0, 0), capTop: true });
  tube(table, circlePts(0.62, 0.332, 64, T0[0], T0[2]), 0.008, 6, { col: A(), mat: mt(0.4, 0, 2.6, 11) });
  add(table);
  const holo = new Mesh();
  const pil = info.pillars || [];
  pil.forEach((p, i) => {
    const a = (i / Math.max(1, pil.length)) * TAU, r = 0.38, from = holo.n, ph = 0.04 + Math.min(0.32, p.h);
    box(holo, [T0[0] + Math.cos(a) * r, 0.345 + ph / 2, T0[2] + Math.sin(a) * r], 0.05, ph, 0.05, -a, { col: col(p.on ? '#ffd37a' : accent, 0), mat: mt(0.5, 0, p.on ? 2.4 : 1.2, 13) });
    spin(holo, from, T0, 0.18);
  });
  { const from = holo.n; sphere(holo, [T0[0], 0.55, T0[2]], 0.09, 10, { col: col('#9fe6ff'), mat: mt(0.5, 0, 1.4, 13) }); spin(holo, from, T0, 0.5); }
  for (const [rad, y] of [[0.5, 0.37], [0.3, 0.62], [0.22, 0.8]]) { const from = holo.n; tube(holo, circlePts(rad, y, 72, T0[0], T0[2]), 0.004, 4, { col: col('#7fd8ff'), mat: mt(0.5, 0, 1.6, 13) }); spin(holo, from, T0, rad < 0.4 ? -0.3 + 0.6 : 0.25); }
  add(holo, { pass: 'additive', shadow: false });
  const beam = new Mesh();
  frustum(beam, T0[0], T0[2], 0.55, 0.42, 40, 0.34, 0.95, 0, { col: col('#4fc3ff'), mat: mt(0, 0, 0.32, 8) });
  add(beam, { pass: 'additive', shadow: false });

  // ---- work desks with monitors along the solid wall
  const desks = new Mesh(), mon = new Mesh();
  for (const z of [-1.15, 0.85]) {
    const x = -hw + 0.55;
    box(desks, O(x, 0.355, z), 0.62, 0.025, 1.3, 0, { col: col('#c2a17a'), mat: mt(0.55, 0, 0, 17) });
    for (const dz of [-0.6, 0.6]) box(desks, O(x, 0.17, z + dz), 0.56, 0.34, 0.025, 0, { col: col('#16181b'), mat: mt(0.3, 0.8, 0, 0) });
    for (const dz of [-0.33, 0.33]) {
      box(desks, O(x - 0.16, 0.41, z + dz), 0.05, 0.09, 0.03, 0, { col: col('#1a1c1f'), mat: mt(0.3, 0.8, 0, 0) });
      box(desks, O(x - 0.165, 0.53, z + dz), 0.02, 0.2, 0.42, 0, { col: col('#0b0c0e'), mat: mt(0.3, 0.6, 0, 0) });
      panel(mon, O(x - 0.153, 0.53, z + dz), [0, 0, -0.195], [0, 0.088, 0], [1, 0, 0], { col: col('#ffffff'), mat: mt(0.2, 0, 1.3, 30) }, dz < 0 ? [0.52, 0.04, 0.98, 0.5] : [0.02, 0.04, 0.5, 0.5]);
    }
    // task chairs
    for (const dz of [-0.33, 0.33]) {
      const cx = x + 0.48, cz = z + dz;
      frustum(desks, ...[cx, cz], 0.02, 0.02, 8, 0.04, 0.22, 0, { col: col('#1b1d20'), mat: mt(0.3, 0.8, 0, 0) });
      box(desks, [cx, 0.235, cz], 0.22, 0.04, 0.22, 0, { col: col('#2b2f36'), mat: mt(0.8, 0, 0, 16) });
      box(desks, [cx + 0.1, 0.38, cz], 0.03, 0.26, 0.2, 0, { col: col('#2b2f36'), mat: mt(0.8, 0, 0, 16) });
      for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; box(desks, [cx + Math.cos(a) * 0.08, 0.025, cz + Math.sin(a) * 0.08], 0.16, 0.015, 0.02, -a, { col: col('#1b1d20'), mat: mt(0.3, 0.8, 0, 0) }); }
    }
  }
  add(desks); add(mon, { shadow: false });

  // ---- lounge by the glass: sofa, low table, rug, planters
  const lounge = new Mesh();
  const sx = hw - 0.55;
  box(lounge, O(sx, 0.11, 0.6), 0.42, 0.14, 1.5, 0, { col: col('#cfc6b6'), mat: mt(0.95, 0, 0, 16) });
  box(lounge, O(sx + 0.16, 0.25, 0.6), 0.1, 0.18, 1.5, 0, { col: col('#cfc6b6'), mat: mt(0.95, 0, 0, 16) });
  for (const z of [-0.12, 1.32]) box(lounge, O(sx, 0.2, z), 0.42, 0.14, 0.08, 0, { col: col('#c7bdab'), mat: mt(0.95, 0, 0, 16) });
  box(lounge, O(sx - 0.55, 0.12, 0.6), 0.38, 0.03, 0.7, 0, { col: col('#2a2018'), mat: mt(0.35, 0, 0, 17) });
  box(lounge, O(sx - 0.55, 0.06, 0.6), 0.3, 0.1, 0.6, 0, { col: col('#141518'), mat: mt(0.3, 0.8, 0, 0) });
  box(lounge, O(0.4, 0.003, 0.55), 2.4, 0.006, 1.9, 0, { col: col('#3a3631'), mat: mt(1, 0, 0, 16) });
  for (const [x, z, s] of [[hw - 0.35, -hd + 0.35, 1], [-hw + 0.35, hd - 0.35, 0.85], [hw - 0.35, hd - 0.35, 0.9]]) {
    frustum(lounge, ...O(x, 0, z).filter((_, i) => i !== 1), 0.13 * s, 0.16 * s, 16, 0, 0.3 * s, 0, { col: col('#e8e3da'), mat: mt(0.6, 0, 0, 18), capTop: true });
    sphere(lounge, O(x, 0.5 * s, z), 0.2 * s, 10, { col: col('#3f6b35'), mat: mt(0.8, 0, 0, 22) });
    sphere(lounge, O(x + 0.06, 0.66 * s, z - 0.04), 0.15 * s, 10, { col: col('#4d7d3e'), mat: mt(0.8, 0, 0, 22) });
  }
  add(lounge);

  // ---- the glass wall and the view: mullions, glazing, a terrace and trees outside
  const frame = new Mesh();
  for (let z = -hd; z <= hd + 0.01; z += 1.25) box(frame, O(hw + 0.01, h / 2, z), 0.05, h, 0.04, 0, { col: col('#0f1114'), mat: mt(0.3, 0.8, 0, 0) });
  add(frame, { shadow: false });
  const glass = new Mesh();
  panel(glass, O(hw + 0.02, h / 2, 0), [0, 0, -hd], [0, h / 2, 0], [-1, 0, 0], { col: col('#a8c4d8', 0.08), mat: mt(0.05, 0, 0, 3) });
  add(glass, { pass: 'glass', shadow: false });
  const view = new Mesh();
  box(view, O(hw + 1.2, -0.04, 0), 2.2, 0.08, d + 3, 0, { col: col('#8c8274'), mat: mt(0.9, 0, 0, 18) });
  for (const [x, z, s] of [[hw + 2.4, -2.2, 1.2], [hw + 3.1, 0.4, 1.5], [hw + 2.6, 2.6, 1.1], [hw + 4.6, -0.9, 1.8], [hw + 5.2, 2.2, 1.4]]) {
    frustum(view, ...O(x, 0, z).filter((_, i) => i !== 1), 0.05 * s, 0.035 * s, 8, -0.05, 0.8 * s, 0, { col: col('#4a3b2c'), mat: mt(0.9, 0, 0, 17) });
    sphere(view, O(x, 1.0 * s, z), 0.42 * s, 12, { col: col('#35552c'), mat: mt(0.85, 0, 0, 22) });
    sphere(view, O(x + 0.2 * s, 1.2 * s, z - 0.1 * s), 0.3 * s, 10, { col: col('#426633'), mat: mt(0.85, 0, 0, 22) });
  }
  add(view);

  // Mirror every solid and glowing part beneath the floor (y → −y); the glass floor shows it as a soft reflection.
  const MIRROR = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * ORIGIN[1], 0, 1];
  const mirrored = groups.filter((g) => g.pass !== 'glass').map((g) => { const c = { ...g, shadow: false, model: new Float32Array(MIRROR) }; R.groups.push(c); return c; });
  groups.push(...mirrored, floorG);
  return {
    groups,
    center: O(0, 0.55, 0.3),
    target: O(0.1, 0.5, 0.1),
    spots: { active: O(-0.7, 0, 0.95), other: O(1.35, 0, 0.85), screen: O(0, 0.8, -hd) },
    bounds: { min: O(-hw + 0.15, 0.08, -hd + 0.15), max: O(hw - 0.12, h - 0.08, hd - 0.15) },
  };
}

/** Draw the live data wall: title, clock, headline numbers, what needs you, and recent activity. 1024 × 384. */
export function drawScreen(canvas, d) {
  const W = (canvas.width = 1024), H = (canvas.height = 384), x = canvas.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#07101c'); g.addColorStop(1, '#0d1a2b');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(120,180,255,0.06)'; x.lineWidth = 1;
  for (let i = 0; i < W; i += 32) { x.beginPath(); x.moveTo(i + 0.5, 0); x.lineTo(i + 0.5, H); x.stroke(); }
  for (let j = 0; j < H; j += 32) { x.beginPath(); x.moveTo(0, j + 0.5); x.lineTo(W, j + 0.5); x.stroke(); }
  x.fillStyle = d.accent; x.fillRect(0, 0, W, 4);
  const font = (w, s) => `${w} ${s}px Inter, "Segoe UI", system-ui, sans-serif`;
  x.textBaseline = 'alphabetic';
  x.fillStyle = d.accent; x.font = font(700, 14); x.fillText(`DE CASTRO ESTATE  ·  ${d.kind.toUpperCase()}`, 34, 42);
  x.fillStyle = '#f3efe6'; x.font = font(600, 38); x.fillText(d.title, 32, 86);
  x.fillStyle = '#8fa1b5'; x.font = font(400, 15); x.fillText(d.theme.slice(0, 92), 34, 112);
  x.textAlign = 'right'; x.fillStyle = '#f3efe6'; x.font = font(300, 44); x.fillText(d.clock, W - 34, 76);
  x.fillStyle = '#8fa1b5'; x.font = font(500, 14); x.fillText(`${d.date}  ·  LEVEL ${d.level.n} ${d.level.title.toUpperCase()}`, W - 34, 102); x.textAlign = 'left';
  // headline tiles
  const tiles = [['NEEDS YOU', d.needs.length, d.needs.length ? '#ffb547' : '#4fe39a'], ['DONE', d.done, '#4fe39a'], ['XP EARNED', d.xp, d.accent], ['OPEN TASKS', d.tasks, '#7fb2ff'], ['LESSONS', `${d.lessons[0]}/${d.lessons[1]}`, '#c9a7ff']];
  tiles.forEach(([l, v, c], i) => {
    const tx = 32 + i * 192, ty = 134;
    x.fillStyle = 'rgba(255,255,255,0.045)'; x.fillRect(tx, ty, 176, 78); x.fillStyle = c; x.fillRect(tx, ty, 3, 78);
    x.fillStyle = '#8fa1b5'; x.font = font(600, 12); x.fillText(l, tx + 16, ty + 24);
    x.fillStyle = '#f3efe6'; x.font = font(600, 34); x.fillText(typeof v === 'number' ? v.toLocaleString() : v, tx + 16, ty + 64);
  });
  // what needs you (left) and activity chart (right; also shown on the desk monitors)
  x.fillStyle = '#8fa1b5'; x.font = font(600, 12); x.fillText('WHAT NEEDS YOU', 34, 244);
  const sev = { 3: '#ff4d4d', 2: '#ffb547', 1: '#7fb2ff', 0: '#4fe39a' };
  const items = d.needs.slice(0, 4);
  if (!items.length) { x.fillStyle = '#4fe39a'; x.font = font(500, 18); x.fillText('All clear. Nothing needs you here.', 34, 276); }
  items.forEach((n, i) => { const y = 272 + i * 27; x.fillStyle = sev[n.sev] || '#7fb2ff'; x.beginPath(); x.arc(42, y - 6, 5, 0, TAU); x.fill(); x.fillStyle = '#e6e2da'; x.font = font(400, 17); let t = n.text; while (x.measureText(t).width > 440 && t.length > 4) t = t.slice(0, -2); x.fillText(t === n.text ? t : `${t}…`, 56, y); });
  const cx = 540, cy = 230, cw = 450, ch = 130;
  x.fillStyle = '#8fa1b5'; x.font = font(600, 12); x.fillText('DONE · LAST 8 WEEKS', cx, cy + 14);
  const weeks = d.weeks, mx = Math.max(1, ...weeks), bw = cw / weeks.length;
  weeks.forEach((v, i) => {
    const bh = Math.max(3, (v / mx) * (ch - 34)), bx = cx + i * bw + 6, by = cy + ch - bh;
    const bg = x.createLinearGradient(0, by, 0, cy + ch); bg.addColorStop(0, d.accent); bg.addColorStop(1, 'rgba(255,255,255,0.05)');
    x.fillStyle = bg; x.fillRect(bx, by, bw - 12, bh);
    x.fillStyle = '#c7d0da'; x.font = font(500, 12); x.textAlign = 'center'; x.fillText(String(v), bx + (bw - 12) / 2, by - 6); x.textAlign = 'left';
  });
  x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(cx, cy + ch, cw, 1);
}
