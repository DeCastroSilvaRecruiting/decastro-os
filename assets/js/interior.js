// Walk-in studios: the inside of every workshop and Venture HQ, built off-stage and drawn on its own when you go in.
// Every office shares a shell (polished reflective floor, linear ceiling light, a live data wall, a glass wall onto the
// valley) and gets its own fit-out: wall treatment, furniture, a signature centrepiece, decorative displays and point
// lights. Everything is in avatar scale (an avatar stands about 0.75 tall; the room is about 17 m × 12 m).
import { Mesh, box, sphere, frustum, tube, circlePts, hex, mt, V, TAU, rng } from './gl.js';

export const ORIGIN = [0, 0, 90];
export const ROOM = { w: 7, d: 5, h: 1.45 };
const O = (x, y, z) => [ORIGIN[0] + x, ORIGIN[1] + y, ORIGIN[2] + z];
const XZ = (x, z) => [ORIGIN[0] + x, ORIGIN[2] + z];
const col = (h, a) => (a === undefined ? hex(h) : [...hex(h), a]);
const S = (h, rough = 0.7, metal = 0, emis = 0, kind = 0, a) => ({ col: col(h, a), mat: mt(rough, metal, emis, kind) });
/** Box of size s at c, turned by rot about y (built here so turned boxes keep their proportions). */
function bx(m, c, s, o, rot = 0) {
  if (!rot) return box(m, c, s[0], s[1], s[2], 0, o);
  const ca = Math.cos(rot), sa = Math.sin(rot), R = (p) => [p[0] * ca - p[2] * sa, p[1], p[0] * sa + p[2] * ca], h = s.map((x) => x / 2), mul = (a) => a.map((x, i) => x * h[i]);
  for (const [n, u, v] of [[[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]]) {
    const N = mul(n), U = mul(u), W = mul(v), nn = R(n);
    const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => m.vert(V.add(c, R(V.add(N, V.add(V.mul(U, a), V.mul(W, b))))), nn, o.col, o.mat, [i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0]));
    m.quad(ids[0], ids[1], ids[2], ids[3]);
  }
}
/** A cabinet or cubby open at the front (+z): back, sides, top and bottom. */
function openBox(m, c, s, o, t = 0.015) {
  bx(m, [c[0], c[1], c[2] - s[2] / 2 + t / 2], [s[0], s[1], t], o);
  for (const k of [-1, 1]) { bx(m, [c[0] + k * (s[0] / 2 - t / 2), c[1], c[2]], [t, s[1], s[2]], o); bx(m, [c[0], c[1] + k * (s[1] / 2 - t / 2), c[2]], [s[0], t, s[2]], o); }
}
const merge = (m, src) => { const off = m.n; for (const v of src.v) m.v.push(v); for (const ix of src.idx) m.idx.push(ix + off); m.n += src.n; };

/** Texture atlas regions (1024 × 1280 canvas; uv v runs bottom-up). Rows 1024–1280 hold 16 book spines. */
const AH = 1280, px = (x0, y0, x1, y1) => [x0 / 1024, 1 - y1 / AH, x1 / 1024, 1 - y0 / AH];
const spineUV = (i) => px(i * 64, 1024, i * 64 + 64, 1280);
export const UV = { main: px(0, 0, 1024, 384), deco: px(0, 384, 1024, 768), decoL: px(0, 384, 512, 768), decoR: px(512, 384, 1024, 768), mon: px(0, 768, 512, 1024), mon2: px(512, 768, 1024, 1024) };

/** The eleven offices: palette, wall treatments, centrepiece and what their decorative displays show. */
export const OFFICES = {
  hq: { accent: '#e2c477', floor: '#17140f', wall: '#211d18', flank: 'fins', fin: '#6e4b33', left: 'boards', center: 'boardroom', deco: 'pipeline', light: 'warm' },
  wiki: { accent: '#6fa0d8', floor: '#1a1612', wall: '#231d18', flank: 'books', left: 'library', center: 'reading', deco: 'library', light: 'warm' },
  claude: { accent: '#d97757', floor: '#121417', wall: '#16191d', flank: 'racks', left: 'terminals', center: 'core', deco: 'terminal', light: 'cool' },
  math: { accent: '#9b8cff', floor: '#14151b', wall: '#1b1c24', flank: 'boards', left: 'chalk', center: 'surface', deco: 'formulas', light: 'cool' },
  legal: { accent: '#a18ad6', floor: '#1b1611', wall: '#2a2018', flank: 'panelling', left: 'lawbooks', center: 'roundtable', deco: 'entities', light: 'warm' },
  treasury: { accent: '#4fb286', floor: '#121615', wall: '#18201d', flank: 'gold', left: 'vault', center: 'tiers', deco: 'tiers', light: 'neutral' },
  finance: { accent: '#3fbf9f', floor: '#131618', wall: '#1d2127', flank: 'fins', fin: '#5a4030', left: 'desks', center: 'holo', deco: 'ledger', light: 'neutral' },
  investments: { accent: '#57c785', floor: '#101315', wall: '#15191c', flank: 'videowall', left: 'tradingpod', center: 'spiral', deco: 'candles', light: 'cool' },
  property: { accent: '#d9a86c', floor: '#191714', wall: '#24211d', flank: 'blueprints', left: 'drafting', center: 'citymodel', deco: 'blueprint', light: 'warm' },
  procure: { accent: '#e39a4f', floor: '#151515', wall: '#1c1d1f', flank: 'pallets', left: 'container', center: 'routes', deco: 'worldmap', light: 'neutral' },
  commerce: { accent: '#ff9f43', floor: '#141416', wall: '#1c1c20', flank: 'cubbies', left: 'packing', center: 'parcel', deco: 'products', light: 'neutral' },
};
const LIGHT = { warm: [2.4, 1.6, 0.95], neutral: [2.0, 1.85, 1.6], cool: [1.6, 1.8, 2.2] };

/** A flat quad with chosen uvs. ax runs right, ay runs up (both half-extents); n is the facing normal. */
function panel(m, c, ax, ay, n, o, uv = [0, 0, 1, 1]) {
  const P = (sx, sy) => V.add(V.add(c, V.mul(ax, sx)), V.mul(ay, sy));
  const ids = [[-1, -1, uv[0], uv[1]], [1, -1, uv[2], uv[1]], [1, 1, uv[2], uv[3]], [-1, 1, uv[0], uv[3]]].map(([x, y, u, v]) => m.vert(P(x, y), n, o.col, o.mat, [u, v]));
  m.quad(ids[0], ids[1], ids[2], ids[3]);
}
/** Mark every vertex added since `from` as spinning about a pivot (material kind 13: uv holds the pivot, colour alpha the speed). */
function spin(m, from, pivot, speed) { for (let i = from; i < m.n; i++) { const k = i * 16; m.v[k + 9] = 0.1 + speed; m.v[k + 14] = pivot[0]; m.v[k + 15] = pivot[2]; } }
/** An office chair at absolute x/z; yaw turns it (0 = facing −x). */
function chair(m, x, z, yaw, fabric = '#2b2f36') {
  frustum(m, x, z, 0.02, 0.02, 8, 0.04, 0.22, 0, S('#1b1d20', 0.3, 0.8));
  bx(m, [x, 0.235, z], [0.22, 0.04, 0.22], S(fabric, 0.85, 0, 0, 16), yaw);
  bx(m, [x + Math.cos(yaw) * 0.1, 0.38, z + Math.sin(yaw) * 0.1], [0.03, 0.26, 0.2], S(fabric, 0.85, 0, 0, 16), yaw);
  for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; bx(m, [x + Math.cos(a) * 0.08, 0.025, z + Math.sin(a) * 0.08], [0.16, 0.015, 0.02], S('#1b1d20', 0.3, 0.8), a); }
}
/** A bookcase against a wall at room-relative cx/cz, `along` the x wall (back) or the z wall (left). */
function bookcase(m, cx, cz, width, along, rnd, palette, frameCol = '#2a1e15') {
  const H = 1.4, D = 0.18, shelves = [0.06, 0.29, 0.52, 0.75, 0.98, 1.21];
  const put = (u, y, v, s, o) => (along === 'x' ? bx(m, O(cx + u, y, cz + v), s, o) : bx(m, O(cx + v, y, cz + u), [s[2], s[1], s[0]], o));
  put(0, H / 2, -D / 2 + 0.01, [width, H, 0.02], S(frameCol, 0.7, 0, 0, 17));
  for (const u of [-width / 2, width / 2]) put(u, H / 2, 0, [0.03, H, D], S(frameCol, 0.6, 0, 0, 17));
  for (let u = -width / 2 + 0.6; u < width / 2 - 0.1; u += 0.6) put(u, H / 2, 0, [0.02, H, D], S(frameCol, 0.6, 0, 0, 17));
  for (const y of shelves) put(0, y, 0, [width, 0.02, D], S(frameCol, 0.6, 0, 0, 17));
  for (const y of shelves.slice(0, -1)) {
    let u = -width / 2 + 0.03;
    while (u < width / 2 - 0.05) {
      const bw = 0.018 + rnd() * 0.022, bh = 0.12 + rnd() * 0.07;
      put(u + bw / 2, y + 0.01 + bh / 2, 0.005, [bw, bh, D * (0.7 + rnd() * 0.2)], S(palette[Math.floor(rnd() * palette.length)], 0.8, 0, 0, 16));
      u += bw + (rnd() < 0.08 ? 0.05 : 0.002);
    }
  }
}

/**
 * Build the studio for one office. info = { k, pillars: [{ h, on }], stages: [{ name, count }] }. Returns its groups,
 * camera target and bounds, avatar spots and point lights.
 */
export function buildInterior(R, info) {
  R.removeTag('interior');
  const cfg = OFFICES[info.k] || OFFICES.finance, accent = cfg.accent, A = (rough = 0.4, emis = 2.2) => S(accent, rough, 0, emis, 11);
  const rnd = rng(info.k.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7));
  const groups = [], lights = [];
  const add = (m, o = {}) => { const g = R.addGroup(m, { pass: 'opaque', shadow: true, tag: 'interior', center: O(0, 0.6, 0), ...o }); if (g) groups.push(g); return g; };
  const lamp = (p, k = 1, c = LIGHT[cfg.light], r = 2.4) => lights.push({ p: O(...p), c: c.map((x) => x * k), r });
  const accentLight = (k) => hex(accent).map((x) => x * k);
  const { w, d, h } = ROOM, hw = w / 2, hd = d / 2;
  const solid = new Mesh(), glow = new Mesh(), shadeless = new Mesh(), screens = new Mesh(), additive = new Mesh(), glassM = new Mesh();

  // ---------------- shell
  const floor = new Mesh();
  panel(floor, O(0, 0, 0), [hw + 0.1, 0, 0], [0, 0, -hd - 0.1], [0, 1, 0], S(cfg.floor, 0.1, 0.2, 0, 31, 0.78));
  bx(shadeless, O(0, h + 0.03, 0), [w + 0.2, 0.06, d + 0.2], S('#16181c', 0.92));
  bx(shadeless, O(0, h / 2, -hd - 0.03), [w + 0.2, h, 0.06], S(cfg.wall, 0.85, 0, 0, 18));
  bx(shadeless, O(-hw - 0.03, h / 2, 0), [0.06, h, d], S(cfg.wall, 0.85, 0, 0, 18));
  bx(shadeless, O(0, h / 2, hd + 0.03), [w + 0.2, h, 0.06], S(cfg.wall, 0.85, 0, 0, 18));
  bx(shadeless, O(0, 0.025, -hd + 0.01), [w, 0.05, 0.02], S('#0d0f12', 0.4, 0.6));
  bx(shadeless, O(-hw + 0.01, 0.025, 0), [0.02, 0.05, d], S('#0d0f12', 0.4, 0.6));
  bx(shadeless, O(hw + 0.01, 0.05, 0), [0.08, 0.1, d], S('#0f1114', 0.35, 0.7));
  bx(shadeless, O(hw + 0.01, h - 0.06, 0), [0.08, 0.12, d], S('#0f1114', 0.35, 0.7));
  // ceiling: coffer ribs, linear light, accent coves, floor inlay lines
  for (const z of [-1.6, -0.55, 0.5, 1.55]) {
    bx(glow, O(-0.2, h - 0.004, z), [w - 1.2, 0.012, 0.045], S('#fff6ea', 0.4, 0, 1.9, 11));
    bx(shadeless, O(-0.2, h - 0.002, z), [w - 1.1, 0.01, 0.1], S('#0b0c0e', 0.3, 0.8));
  }
  for (let x = -hw + 0.5; x < hw; x += 1) bx(shadeless, O(x, h - 0.02, 0), [0.03, 0.04, d], S('#121418', 0.6, 0.4));
  bx(glow, O(-hw + 0.03, h - 0.09, 0), [0.02, 0.02, d - 0.2], A());
  bx(glow, O(0, h - 0.09, -hd + 0.03), [w - 0.2, 0.02, 0.02], A());
  for (const z of [-2.1, 2.1]) bx(glow, O(-0.3, 0.002, z), [w - 1.4, 0.005, 0.016], A(0.4, 1.4));
  // data wall
  bx(shadeless, O(0, 0.79, -hd + 0.035), [3.0, 1.17, 0.05], S('#0a0b0d', 0.28, 0.7));
  for (const x of [-1.56, 1.56]) bx(glow, O(x, 0.79, -hd + 0.07), [0.018, 1.2, 0.02], A());
  panel(screens, O(0, 0.79, -hd + 0.062), [1.44, 0, 0], [0, 0.54, 0], [0, 0, 1], S('#ffffff', 0.2, 0, 1.5, 30), UV.main);
  lamp([0, 0.8, -hd + 0.5], 0.5, accentLight(2.4), 1.8);
  // glass wall onto the valley, a terrace and trees outside
  for (let z = -hd; z <= hd + 0.01; z += 1.25) bx(shadeless, O(hw + 0.01, h / 2, z), [0.05, h, 0.04], S('#0f1114', 0.3, 0.8));
  panel(glassM, O(hw + 0.02, h / 2, 0), [0, 0, -hd], [0, h / 2, 0], [-1, 0, 0], S('#a8c4d8', 0.05, 0, 0, 3, 0.08));
  bx(solid, O(hw + 1.2, -0.04, 0), [2.2, 0.08, d + 3], S('#8c8274', 0.9, 0, 0, 18));
  for (const [x, z, s] of [[hw + 2.4, -2.2, 1.2], [hw + 3.1, 0.4, 1.5], [hw + 2.6, 2.6, 1.1], [hw + 4.6, -0.9, 1.8], [hw + 5.2, 2.2, 1.4], [hw + 6.5, 0.8, 2.2]]) {
    frustum(solid, ...XZ(x, z), 0.05 * s, 0.035 * s, 8, -0.05, 0.8 * s, 0, S('#4a3b2c', 0.9, 0, 0, 17));
    sphere(solid, O(x, 1.0 * s, z), 0.42 * s, 12, S('#35552c', 0.85, 0, 0, 22));
    sphere(solid, O(x + 0.2 * s, 1.2 * s, z - 0.1 * s), 0.3 * s, 10, S('#426633', 0.85, 0, 0, 22));
  }
  for (const [x, z, s] of [[hw - 0.35, -hd + 0.35, 1], [hw - 0.35, hd - 0.35, 0.9]]) {
    frustum(solid, ...XZ(x, z), 0.13 * s, 0.16 * s, 16, 0, 0.3 * s, 0, { ...S('#e8e3da', 0.6, 0, 0, 18), capTop: true });
    sphere(solid, O(x, 0.5 * s, z), 0.2 * s, 10, S('#3f6b35', 0.8, 0, 0, 22));
    sphere(solid, O(x + 0.06, 0.66 * s, z - 0.04), 0.15 * s, 10, S('#4d7d3e', 0.8, 0, 0, 22));
  }

  // ---------------- back-wall flanks either side of the data wall
  const flanks = [[-3.4, -1.65], [1.65, 3.4]];
  const F = {
    fins() { for (let x = -hw + 0.18; x <= hw - 0.15; x += 0.17) if (Math.abs(x) > 1.62) bx(solid, O(x, h / 2, -hd + 0.06), [0.06, h - 0.02, 0.1], S(cfg.fin || '#6e4b33', 0.7, 0, 0, 17)); },
    books() {
      for (const [a, b] of flanks) { bookcase(solid, (a + b) / 2, -hd + 0.1, b - a, 'x', rnd, ['#6b2d2d', '#2d4a6b', '#3d5a3a', '#8a6d3b', '#4a3b5c', '#a35a3b', '#d6cdb8', '#22313f']); lamp([(a + b) / 2, 1.1, -hd + 0.7], 0.45); }
    },
    racks() {
      for (const [a, b] of flanks) for (let x = a + 0.17; x < b - 0.1; x += 0.36) {
        bx(solid, O(x, 0.62, -hd + 0.2), [0.32, 1.24, 0.34], S('#0d0f12', 0.35, 0.7));
        bx(shadeless, O(x, 0.62, -hd + 0.372), [0.29, 1.18, 0.005], S('#1a1d22', 0.5, 0.6));
        for (let y = 0.1; y < 1.18; y += 0.06) {
          bx(glow, O(x - 0.1, y, -hd + 0.378), [0.012, 0.008, 0.004], S(rnd() < 0.7 ? '#5fe08a' : accent, 0.4, 0, 2.6, 11));
          bx(glow, O(x - 0.07 + rnd() * 0.06, y, -hd + 0.378), [0.01, 0.008, 0.004], S('#ffb547', 0.4, 0, 2.5, 12));
          bx(shadeless, O(x + 0.06, y, -hd + 0.376), [0.13, 0.03, 0.004], S('#23272d', 0.4, 0.6));
        }
      }
      lamp([-2.5, 0.5, -hd + 0.8], 0.6, accentLight(2), 1.6); lamp([2.5, 0.5, -hd + 0.8], 0.6, accentLight(2), 1.6);
    },
    boards() {
      for (const [a, b] of flanks) {
        const cx = (a + b) / 2, ww = (b - a) / 2 - 0.05;
        bx(shadeless, O(cx, 0.8, -hd + 0.03), [ww * 2 + 0.06, 1.0, 0.03], S('#14161b', 0.5, 0.3));
        panel(screens, O(cx, 0.8, -hd + 0.05), [ww, 0, 0], [0, 0.46, 0], [0, 0, 1], S('#ffffff', 0.15, 0, 0.9, 30), a < 0 ? UV.decoL : UV.decoR);
        panel(glassM, O(cx, 0.8, -hd + 0.08), [ww + 0.02, 0, 0], [0, 0.48, 0], [0, 0, 1], S('#dfe8f0', 0.05, 0, 0, 3, 0.04));
      }
    },
    panelling() {
      for (const [a, b] of flanks) for (let x = a + 0.22; x < b; x += 0.44) {
        bx(solid, O(x, 0.72, -hd + 0.04), [0.42, 1.36, 0.05], S('#4a3020', 0.55, 0, 0, 17));
        bx(solid, O(x, 0.95, -hd + 0.07), [0.32, 0.5, 0.02], S('#56382a', 0.5, 0, 0, 17));
        bx(solid, O(x, 0.35, -hd + 0.07), [0.32, 0.4, 0.02], S('#56382a', 0.5, 0, 0, 17));
      }
      for (const x of [-2.5, 2.5]) { bx(solid, O(x, 1.12, -hd + 0.1), [0.04, 0.08, 0.06], S('#b08a4a', 0.25, 1)); sphere(glow, O(x, 1.19, -hd + 0.12), 0.03, 8, S('#ffd9a0', 0.4, 0, 3, 11)); lamp([x, 1.15, -hd + 0.35], 0.6); }
    },
    gold() {
      for (const [a, b] of flanks) for (let x = a + 0.3; x < b - 0.1; x += 0.58) {
        openBox(solid, O(x, 0.62, -hd + 0.16), [0.54, 1.24, 0.3], S('#101412', 0.4, 0.6), 0.02);
        for (const y of [0.25, 0.55, 0.85]) {
          bx(solid, O(x, y - 0.01, -hd + 0.18), [0.48, 0.015, 0.24], S('#1f2622', 0.4, 0.5));
          for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) bx(solid, O(x - 0.15 + i * 0.1, y + 0.012 + j * 0.026, -hd + 0.18 + (j ? 0.02 : -0.02)), [0.085, 0.024, 0.045], S('#d4af37', 0.22, 1));
          bx(glow, O(x, y + 0.27, -hd + 0.31), [0.46, 0.006, 0.01], S('#fff1c9', 0.4, 0, 2.6, 11));
        }
        panel(glassM, O(x, 0.62, -hd + 0.315), [0.26, 0, 0], [0, 0.6, 0], [0, 0, 1], S('#cfe3da', 0.05, 0, 0, 3, 0.06));
      }
      lamp([-2.5, 0.7, -hd + 0.7], 0.6, [2.4, 1.9, 1.0]); lamp([2.5, 0.7, -hd + 0.7], 0.6, [2.4, 1.9, 1.0]);
    },
    videowall() {
      const dv = UV.deco[3] - UV.deco[1];
      for (const [a, b] of flanks) {
        const cols = 3, cw = (b - a) / cols;
        for (let i = 0; i < cols; i++) for (let j = 0; j < 2; j++) {
          const cx = a + cw * (i + 0.5), cy = 0.5 + j * 0.5, u0 = (a < 0 ? 0 : 0.5) + (i / cols) * 0.5;
          bx(shadeless, O(cx, cy, -hd + 0.04), [cw - 0.01, 0.49, 0.03], S('#08090b', 0.3, 0.6));
          panel(screens, O(cx, cy, -hd + 0.057), [cw / 2 - 0.02, 0, 0], [0, 0.235, 0], [0, 0, 1], S('#ffffff', 0.2, 0, 1.3, 30), [u0, UV.deco[1] + (j * dv) / 2, u0 + 0.5 / cols, UV.deco[1] + ((j + 1) * dv) / 2]);
        }
      }
      lamp([-2.5, 0.7, -hd + 0.6], 0.5, accentLight(1.6), 1.6); lamp([2.5, 0.7, -hd + 0.6], 0.5, accentLight(1.6), 1.6);
    },
    blueprints() {
      for (const [a, b] of flanks) {
        const cx = (a + b) / 2;
        bx(solid, O(cx, 0.8, -hd + 0.04), [b - a - 0.1, 0.96, 0.04], S('#d9d4c9', 0.8, 0, 0, 18));
        panel(screens, O(cx, 0.8, -hd + 0.062), [(b - a) / 2 - 0.12, 0, 0], [0, 0.42, 0], [0, 0, 1], S('#ffffff', 0.5, 0, 0.75, 30), a < 0 ? UV.decoL : UV.decoR);
        lamp([cx, 1.25, -hd + 0.5], 0.5);
      }
    },
    pallets() {
      for (const [a, b] of flanks) {
        for (const x of [a + 0.05, (a + b) / 2, b - 0.05]) for (const z of [-hd + 0.06, -hd + 0.46]) bx(solid, O(x, 0.66, z), [0.04, 1.32, 0.04], S('#e0632a', 0.5, 0.4));
        for (const y of [0.04, 0.46, 0.88, 1.28]) for (const z of [-hd + 0.06, -hd + 0.46]) bx(solid, O((a + b) / 2, y, z), [b - a, 0.05, 0.03], S('#2f5fa0', 0.5, 0.4));
        for (const y of [0.07, 0.49, 0.91]) for (let x = a + 0.15; x < b - 0.1; x += 0.29) {
          bx(solid, O(x, y + 0.01, -hd + 0.26), [0.27, 0.025, 0.36], S('#a07a50', 0.9, 0, 0, 17));
          const n = 1 + Math.floor(rnd() * 3);
          for (let i = 0; i < n; i++) { const bw = 0.1 + rnd() * 0.08, bh = 0.08 + rnd() * 0.12; bx(solid, O(x - 0.07 + rnd() * 0.12, y + 0.025 + bh / 2 + (i > 1 ? 0.12 : 0), -hd + 0.2 + rnd() * 0.12), [bw, bh, bw], S(rnd() < 0.8 ? '#b78b5a' : '#c9a27a', 0.9, 0, 0, 16)); }
        }
      }
      lamp([-2.5, 1.2, -hd + 0.8], 0.6); lamp([2.5, 1.2, -hd + 0.8], 0.6);
    },
    cubbies() {
      for (const [a, b] of flanks) for (let x = a + 0.15; x < b - 0.1; x += 0.29) for (let y = 0.1; y < 1.3; y += 0.3) {
        openBox(solid, O(x, y + 0.13, -hd + 0.14), [0.28, 0.29, 0.26], S('#eceae4', 0.6, 0, 0, 18));
        bx(glow, O(x, y + 0.13, -hd + 0.03), [0.24, 0.25, 0.004], S('#fff4e0', 0.4, 0, 0.9, 11));
        const pc = ['#e94f37', '#2e86ab', '#f6c85f', '#1b998b', '#7d5ba6', '#222222', '#f0ece2'][Math.floor(rnd() * 7)];
        const pw = 0.12 + rnd() * 0.06, ph = 0.1 + rnd() * 0.08;
        bx(solid, O(x, y + 0.035 + ph / 2, -hd + 0.17), [pw, ph, 0.1], S(pc, 0.5, 0.1));
      }
      lamp([-2.5, 0.8, -hd + 0.8], 0.5); lamp([2.5, 0.8, -hd + 0.8], 0.5);
    },
  };

  // ---------------- left wall (x ≈ −3.5)
  const L = {
    desks() {
      for (const z of [-1.15, 0.85]) {
        const x = -hw + 0.55;
        bx(solid, O(x, 0.355, z), [0.62, 0.025, 1.3], S('#c2a17a', 0.55, 0, 0, 17));
        for (const dz of [-0.6, 0.6]) bx(solid, O(x, 0.17, z + dz), [0.56, 0.34, 0.025], S('#16181b', 0.3, 0.8));
        for (const dz of [-0.33, 0.33]) {
          bx(solid, O(x - 0.16, 0.41, z + dz), [0.05, 0.09, 0.03], S('#1a1c1f', 0.3, 0.8));
          bx(shadeless, O(x - 0.165, 0.53, z + dz), [0.02, 0.2, 0.42], S('#0b0c0e', 0.3, 0.6));
          panel(screens, O(x - 0.153, 0.53, z + dz), [0, 0, -0.195], [0, 0.088, 0], [1, 0, 0], S('#ffffff', 0.2, 0, 1.3, 30), dz < 0 ? UV.mon : UV.mon2);
          chair(solid, ...XZ(x + 0.48, z + dz), 0);
        }
        lamp([x + 0.1, 0.7, z], 0.45);
      }
    },
    terminals() {
      for (const z of [-1.2, 0.9]) {
        const x = -hw + 0.5;
        bx(solid, O(x, 0.355, z), [0.56, 0.025, 1.2], S('#1b1e22', 0.4, 0.6));
        for (const dz of [-0.55, 0.55]) bx(solid, O(x, 0.17, z + dz), [0.5, 0.34, 0.025], S('#111316', 0.3, 0.8));
        for (const [dz, rot] of [[-0.34, -0.35], [0, 0], [0.34, 0.35]]) {
          const zz = z + dz, xx = x - 0.13 + Math.abs(dz) * 0.25, nrm = [Math.cos(rot), 0, Math.sin(rot)];
          bx(shadeless, O(xx, 0.53, zz), [0.02, 0.2, 0.32], S('#0b0c0e', 0.3, 0.6), rot);
          panel(screens, V.add(O(xx, 0.53, zz), V.mul(nrm, 0.012)), [Math.sin(rot) * 0.15, 0, -Math.cos(rot) * 0.15], [0, 0.088, 0], nrm, S('#ffffff', 0.2, 0, 1.3, 30), dz === 0 ? UV.mon2 : UV.decoL);
        }
        chair(solid, ...XZ(x + 0.45, z), 0, '#3a2a24');
        lamp([x + 0.15, 0.6, z], 0.4, accentLight(1.6), 1.4);
      }
    },
    boards() {   // frosted glass boards covered in sticky notes
      for (const z of [-1.4, 0, 1.4]) {
        bx(shadeless, O(-hw + 0.04, 0.75, z), [0.02, 0.95, 1.25], S('#e8ecef', 0.3, 0, 0, 18));
        for (let i = 0; i < 18; i++) bx(solid, O(-hw + 0.055, 0.42 + rnd() * 0.7, z - 0.52 + rnd() * 1.04), [0.004, 0.07, 0.07], S(['#ffd36e', '#ff9aa2', '#a0e7a0', '#9ad0ff'][i % 4], 0.9), (rnd() - 0.5) * 0.2);
      }
      lamp([-hw + 0.6, 1.0, 0], 0.7, LIGHT.neutral, 2.6);
    },
    library() {
      bookcase(solid, -hw + 0.1, 0, 4.6, 'z', rnd, ['#6b2d2d', '#2d4a6b', '#3d5a3a', '#8a6d3b', '#4a3b5c', '#d6cdb8', '#22313f', '#7a3e1d']);
      for (const z of [0.9, 1.1]) bx(solid, O(-hw + 0.32, 0.72, z), [0.02, 1.46, 0.02], S('#3a2a1c', 0.6, 0, 0, 17));
      for (let y = 0.15; y < 1.4; y += 0.16) bx(solid, O(-hw + 0.32, y, 1.0), [0.015, 0.015, 0.2], S('#3a2a1c', 0.6, 0, 0, 17));
      bx(solid, O(-hw + 0.3, 1.42, 0), [0.02, 0.02, 4.6], S('#b08a4a', 0.3, 1));
      for (const z of [-1.5, 0, 1.5]) lamp([-hw + 0.7, 1.15, z], 0.5);
      // a lit display shelf of the wiki's latest articles: real titles on the spines
      bx(solid, O(-hw + 0.3, 0.6, -0.15), [0.14, 0.02, 1.3], S('#3a2a1c', 0.5, 0, 0, 17));
      bx(glow, O(-hw + 0.3, 0.77, -0.15), [0.1, 0.006, 1.26], S('#ffe9c4', 0.4, 0, 1.6, 11));
      for (let i = 0; i < 14; i++) {
        const z = -0.78 + i * 0.09, bh = 0.15 + (i % 3) * 0.008;
        bx(solid, O(-hw + 0.28, 0.61 + bh / 2, z), [0.1, bh, 0.075], S(['#6b2d2d', '#2d4a6b', '#3d5a3a', '#8a6d3b', '#4a3b5c', '#22313f'][i % 6], 0.7, 0, 0, 16));
        panel(screens, O(-hw + 0.331, 0.61 + bh / 2, z), [0, 0, -0.035], [0, bh / 2 - 0.006, 0], [1, 0, 0], S('#ffffff', 0.6, 0, 0.55, 30), spineUV(i));
      }
      lamp([-hw + 0.7, 0.85, -0.15], 0.45, [2.6, 1.9, 1.1], 1.4);
    },
    lawbooks() {
      bookcase(solid, -hw + 0.1, 0, 4.4, 'z', rnd, ['#5a1f1f', '#4a1a1a', '#1f2f4a', '#2a2a2a', '#5a4a2a', '#6b2d2d'], '#3a2416');
      for (const z of [-1.4, 1.4]) { sphere(glow, O(-hw + 0.35, 1.25, z), 0.03, 8, S('#ffd9a0', 0.4, 0, 3, 11)); lamp([-hw + 0.6, 1.15, z], 0.55); }
    },
    vault() {
      const c = O(-hw + 0.05, 0.68, 0), door = new Mesh();
      frustum(door, 0, 0, 0.6, 0.6, 48, -0.04, 0.06, 0, { ...S('#8d969c', 0.28, 1), capTop: true });
      frustum(door, 0, 0, 0.5, 0.5, 48, 0.06, 0.09, 0, { ...S('#b5bdc2', 0.22, 1), capTop: true });
      frustum(door, 0, 0, 0.12, 0.12, 24, 0.09, 0.16, 0, { ...S('#d0d6da', 0.2, 1), capTop: true });
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; bx(door, [Math.cos(a) * 0.2, 0.15, Math.sin(a) * 0.2], [0.3, 0.025, 0.025], S('#d0d6da', 0.2, 1), a); }
      for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; frustum(door, Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.025, 0.025, 8, 0.06, 0.1, 0, { ...S('#6f777c', 0.3, 1), capTop: true }); }
      // built facing +y: turn it to face +x (into the room) and hang it on the wall
      for (let i = 0; i < door.n; i++) { const k = i * 16, [x, y, z, nx, ny, nz] = door.v.slice(k, k + 6); door.v.splice(k, 6, c[0] + y, c[1] + x, c[2] + z, ny, nx, nz); }
      merge(solid, door);
      bx(solid, O(-hw + 0.02, 0.68, 0), [0.03, 1.36, 1.5], S('#2b3330', 0.5, 0.6));
      tube(glow, circlePts(0.64, 0, 64).map(([x, , z]) => [c[0] + 0.02, c[1] + x, c[2] + z]), 0.006, 6, A());
      lamp([-hw + 0.6, 1.1, 0], 0.8, LIGHT.neutral, 2.2);
    },
    tradingpod() {
      const x = -hw + 0.6;
      bx(solid, O(x, 0.355, 0), [0.7, 0.025, 2.2], S('#1b1e22', 0.4, 0.6));
      for (const dz of [-1.0, 1.0]) bx(solid, O(x, 0.17, dz), [0.6, 0.34, 0.025], S('#111316', 0.3, 0.8));
      for (let i = -2; i <= 2; i++) for (const j of [0, 1]) {
        const zz = i * 0.38, yy = 0.5 + j * 0.2, rot = -i * 0.12, nrm = [Math.cos(rot), 0, Math.sin(rot)];
        bx(shadeless, O(x - 0.2, yy, zz), [0.02, 0.19, 0.37], S('#08090b', 0.3, 0.6), rot);
        panel(screens, V.add(O(x - 0.2, yy, zz), V.mul(nrm, 0.012)), [Math.sin(rot) * 0.175, 0, -Math.cos(rot) * 0.175], [0, 0.085, 0], nrm, S('#ffffff', 0.2, 0, 1.25, 30), (i + j) % 2 ? UV.mon : UV.decoL);
      }
      for (const dz of [-0.6, 0, 0.6]) chair(solid, ...XZ(x + 0.5, dz), 0);
      lamp([x + 0.2, 0.7, 0], 0.6, accentLight(1.4), 2.0);
    },
    drafting() {
      for (const z of [-1.3, 0, 1.3]) {
        const x = -hw + 0.55;
        for (const dz of [-0.35, 0.35]) bx(solid, O(x, 0.2, z + dz), [0.03, 0.4, 0.03], S('#202225', 0.4, 0.7));
        bx(solid, O(x, 0.42, z), [0.33, 0.02, 0.9], S('#d8d2c4', 0.8), 0);
        panel(screens, O(x, 0.44, z), [0, 0, -0.42], [-0.15, 0.02, 0], V.norm([0.13, 0.99, 0]), S('#ffffff', 0.6, 0, 0.55, 30), UV.decoR);
        chair(solid, ...XZ(x + 0.45, z), 0, '#40342a');
        bx(solid, O(x + 0.1, 0.55, z + 0.4), [0.02, 0.3, 0.02], S('#202225', 0.4, 0.7)); sphere(glow, O(x + 0.05, 0.7, z + 0.4), 0.03, 8, S('#fff1d6', 0.4, 0, 3, 11));
        lamp([x + 0.05, 0.66, z + 0.3], 0.35);
      }
    },
    container() {
      const x = -hw + 0.42, len = 3.2;
      bx(solid, O(x, 0.5, 0), [0.8, 1.0, len], S('#a8432a', 0.6, 0.5));
      for (let z = -len / 2 + 0.05; z < len / 2; z += 0.1) bx(solid, O(x + 0.405, 0.5, z), [0.012, 0.94, 0.05], S('#b84d31', 0.6, 0.5));
      for (const z of [-0.12, 0.12]) bx(solid, O(x + 0.42, 0.5, z), [0.015, 0.9, 0.012], S('#7a7f84', 0.4, 0.9));
      bx(solid, O(x, 1.01, 0), [0.82, 0.02, len + 0.02], S('#7a2e1d', 0.6, 0.5));
      for (let i = 0; i < 6; i++) bx(solid, O(x + 0.55 + rnd() * 0.2, 0.06 + (i % 3) * 0.12, -1.3 + Math.floor(i / 3) * 2.3), [0.2, 0.12, 0.2], S('#b78b5a', 0.9, 0, 0, 16));
      lamp([x + 0.8, 1.1, 0], 0.7);
    },
    packing() {
      const x = -hw + 0.55;
      bx(solid, O(x, 0.33, -0.6), [0.5, 0.03, 1.5], S('#d0c7b6', 0.7, 0, 0, 17));
      for (const dz of [-1.3, 0.1]) bx(solid, O(x, 0.16, dz), [0.45, 0.32, 0.03], S('#1b1d20', 0.4, 0.7));
      bx(solid, O(x, 0.28, 1.4), [0.36, 0.04, 1.6], S('#24272b', 0.4, 0.7));
      for (let z = 0.65; z < 2.2; z += 0.06) bx(solid, O(x, 0.305, z), [0.34, 0.016, 0.016], S('#9aa0a6', 0.3, 0.9));
      for (const z of [0.9, 1.5, 2.0]) bx(solid, O(x, 0.36, z), [0.2, 0.1, 0.16], S('#b78b5a', 0.9, 0, 0, 16));
      for (const z of [-1.0, -0.4]) bx(solid, O(x, 0.39, z), [0.22, 0.09, 0.18], S('#c9a27a', 0.9, 0, 0, 16));
      bx(solid, O(x - 0.15, 0.52, -0.6), [0.02, 0.36, 1.4], S('#2a2d31', 0.4, 0.6));
      lamp([x + 0.15, 0.8, -0.6], 0.6); lamp([x + 0.15, 0.8, 1.4], 0.5);
    },
    chalk() {
      bx(shadeless, O(-hw + 0.03, 0.78, 0), [0.03, 1.0, 3.8], S('#1d2420', 0.9));
      panel(screens, O(-hw + 0.05, 0.78, 0), [0, 0, 1.85], [0, 0.46, 0], [1, 0, 0], S('#ffffff', 0.85, 0, 0.6, 30), UV.deco);
      bx(solid, O(-hw + 0.08, 0.3, 0), [0.06, 0.02, 3.8], S('#6b4a33', 0.6, 0, 0, 17));
      lamp([-hw + 0.8, 1.15, -1], 0.5); lamp([-hw + 0.8, 1.15, 1], 0.5);
    },
  };

  // ---------------- centrepieces (around T0)
  const T0 = O(0.35, 0, 0.55);
  const pedestal = (r = 0.62) => {
    frustum(solid, T0[0], T0[2], 0.2, 0.13, 24, 0, 0.3, 0, { ...S('#111316', 0.25, 0.85), capTop: true });
    frustum(solid, T0[0], T0[2], r, r, 48, 0.3, 0.33, 0, { ...S('#0d0f12', 0.2, 0.8), capTop: true });
    tube(glow, circlePts(r, 0.332, 64, T0[0], T0[2]), 0.008, 6, A(0.4, 2.6));
  };
  const beam = (r0 = 0.55, r1 = 0.42, y0 = 0.34, y1 = 0.95, c = '#4fc3ff') => frustum(additive, T0[0], T0[2], r0, r1, 40, y0, y1, 0, S(c, 0, 0, 0.3, 8));
  const holoMat = (c, e = 1.4) => S(c, 0.5, 0, e, 13);
  const C = {
    holo() {
      pedestal(); beam();
      (info.pillars || []).forEach((p, i, all) => { const a = (i / all.length) * TAU, ph = 0.04 + Math.min(0.32, p.h), from = additive.n; bx(additive, [T0[0] + Math.cos(a) * 0.38, 0.345 + ph / 2, T0[2] + Math.sin(a) * 0.38], [0.05, ph, 0.05], { col: col(p.on ? '#ffd37a' : accent, 0), mat: mt(0.5, 0, p.on ? 2.4 : 1.2, 13) }, a); spin(additive, from, T0, 0.18); });
      { const from = additive.n; sphere(additive, [T0[0], 0.55, T0[2]], 0.09, 10, holoMat('#9fe6ff')); spin(additive, from, T0, 0.5); }
      for (const [rad, y] of [[0.5, 0.37], [0.3, 0.62], [0.22, 0.8]]) { const from = additive.n; tube(additive, circlePts(rad, y, 72, T0[0], T0[2]), 0.004, 4, holoMat('#7fd8ff', 1.6)); spin(additive, from, T0, 0.25); }
      lamp([0.35, 0.7, 0.55], 0.6, [0.6, 1.4, 2.0], 1.8);
    },
    boardroom() {
      const cx = T0[0], cz = T0[2];
      for (const dx of [-0.75, 0.75]) frustum(solid, cx + dx, cz, 0.42, 0.42, 40, 0.34, 0.37, 0, { ...S('#3b2618', 0.35, 0, 0, 17), capTop: true });
      bx(solid, [cx, 0.355, cz], [1.5, 0.03, 0.84], S('#3b2618', 0.35, 0, 0, 17));
      for (const dx of [-0.75, 0.75]) frustum(solid, cx + dx, cz, 0.08, 0.1, 16, 0, 0.34, 0, S('#141414', 0.3, 0.8));
      for (const dx of [-0.9, -0.3, 0.3, 0.9]) for (const s of [-1, 1]) chair(solid, cx + dx, cz + s * 0.62, s > 0 ? Math.PI / 2 : -Math.PI / 2, '#5b3a29');
      chair(solid, cx - 1.42, cz, Math.PI, '#5b3a29');
      // the venture pipeline as a holographic stair of rings, one per stage; gold where ventures sit
      (info.stages || []).forEach((st, i) => { const from = additive.n; tube(additive, circlePts(0.08 + i * 0.028, 0.42 + i * 0.07, 48, cx, cz), 0.004 + Math.min(0.01, st.count * 0.002), 4, holoMat(st.count ? '#ffd37a' : '#8fb8d8', st.count ? 2.2 : 0.9)); spin(additive, from, [cx, 0, cz], 0.2 + i * 0.05); });
      for (const dx of [-0.6, 0, 0.6]) { tube(shadeless, [[cx + dx, h, cz], [cx + dx, 0.95, cz]], 0.003, 4, S('#222222', 0.4, 0.8)); sphere(glow, [cx + dx, 0.92, cz], 0.05, 12, S('#ffe2b0', 0.4, 0, 2.8, 11)); lights.push({ p: [cx + dx, 0.85, cz], c: [2.6, 1.8, 1.0].map((v) => v * 0.55), r: 1.6 }); }
    },
    reading() {
      bx(solid, O(0.35, 0.004, 0.55), [1.9, 0.008, 1.5], S('#4a3428', 1, 0, 0, 16));
      for (const [dx, dz, yaw] of [[-0.45, 0.35, 2.5], [0.55, 0.45, 0.6]]) {
        const x = T0[0] + dx, z = T0[2] + dz, c = Math.cos(yaw), s = Math.sin(yaw);
        bx(solid, [x, 0.13, z], [0.36, 0.12, 0.36], S('#5a3424', 0.55, 0, 0, 16), yaw);
        bx(solid, [x + c * 0.16, 0.3, z + s * 0.16], [0.06, 0.28, 0.36], S('#5a3424', 0.55, 0, 0, 16), yaw);
        for (const k of [-1, 1]) bx(solid, [x - s * k * 0.17, 0.22, z + c * k * 0.17], [0.34, 0.1, 0.05], S('#5a3424', 0.55, 0, 0, 16), yaw);
      }
      frustum(solid, T0[0], T0[2], 0.16, 0.16, 24, 0.17, 0.19, 0, { ...S('#3a2a1c', 0.4, 0, 0, 17), capTop: true });
      frustum(solid, T0[0], T0[2], 0.03, 0.03, 8, 0, 0.17, 0, S('#b08a4a', 0.3, 1));
      const g = [T0[0] - 0.9, 0, T0[2] - 0.6];   // a holographic globe of knowledge
      frustum(solid, g[0], g[2], 0.12, 0.08, 20, 0, 0.42, 0, { ...S('#2a1e15', 0.5, 0, 0, 17), capTop: true });
      for (let i = 0; i < 6; i++) { const from = additive.n, a = (i / 6) * Math.PI; tube(additive, circlePts(0.18, 0, 48).map(([x, , z]) => [g[0] + x * Math.cos(a), 0.65 + z, g[2] + x * Math.sin(a)]), 0.003, 4, holoMat('#9fd0ff', 1.4)); spin(additive, from, g, 0.2); }
      for (const y of [-0.12, 0, 0.12]) tube(additive, circlePts(Math.sqrt(0.0324 - y * y), 0.65 + y, 48, g[0], g[2]), 0.003, 4, holoMat('#9fd0ff', 1.2));
      bx(solid, [T0[0] + 0.85, 0.35, T0[2] - 0.05], [0.02, 0.7, 0.02], S('#b08a4a', 0.3, 1)); frustum(solid, T0[0] + 0.85, T0[2] - 0.05, 0.1, 0.06, 20, 0.62, 0.75, 0, S('#efe3c8', 0.9, 0, 0.6, 16));
      lamp([1.2, 0.62, 0.5], 0.9, [2.6, 1.7, 0.9], 2.0); lamp([-0.55, 0.7, -0.05], 0.4, [0.8, 1.4, 2.4], 1.4);
    },
    core() {
      pedestal(0.5);
      frustum(glassM, T0[0], T0[2], 0.3, 0.3, 40, 0.33, 1.2, 0, S('#cfe0ee', 0.05, 0, 0, 3, 0.07));
      { const from = additive.n; sphere(additive, [T0[0], 0.76, T0[2]], 0.13, 16, holoMat(accent, 2.6)); spin(additive, from, T0, 0.3); }
      for (const [r, tilt, sp] of [[0.2, 0.5, 0.6], [0.24, -0.7, 0.4], [0.27, 1.2, 0.8]]) {
        const from = additive.n;
        tube(additive, circlePts(r, 0, 64).map(([x, , z]) => [T0[0] + x, 0.76 + z * Math.sin(tilt), T0[2] + z * Math.cos(tilt)]), 0.004, 4, holoMat('#ffd0b8', 1.6));
        spin(additive, from, T0, sp);
      }
      lamp([0.35, 0.8, 0.55], 1, accentLight(2.6), 2.2);
    },
    surface() {
      pedestal(0.6); beam(0.55, 0.5, 0.34, 0.7, '#5a4fb0');
      const n = 11;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const u = (i / (n - 1)) * 2 - 1, v = (j / (n - 1)) * 2 - 1; if (u * u + v * v > 1.05) continue;
        const z = 0.5 + 0.5 * Math.sin(u * 3) * Math.cos(v * 2.4), hgt = 0.03 + z * 0.22, from = additive.n;
        bx(additive, [T0[0] + u * 0.42, 0.345 + hgt / 2, T0[2] + v * 0.42], [0.024, hgt, 0.024], { col: col(z > 0.75 ? '#ffd37a' : '#b9a8ff', 0), mat: mt(0.5, 0, 0.35 + 0.55 * z, 13) });
        spin(additive, from, T0, 0.08);
      }
      lamp([0.35, 0.8, 0.55], 0.7, [1.4, 1.2, 2.6], 2.0);
    },
    roundtable() {
      frustum(solid, T0[0], T0[2], 0.6, 0.6, 48, 0.34, 0.37, 0, { ...S('#3a2416', 0.3, 0, 0, 17), capTop: true });
      frustum(solid, T0[0], T0[2], 0.5, 0.5, 48, 0.37, 0.372, 0, { ...S('#1f3a2a', 0.9, 0, 0, 16), capTop: true });
      frustum(solid, T0[0], T0[2], 0.12, 0.18, 20, 0, 0.34, 0, S('#2a1a10', 0.4, 0, 0, 17));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.3; chair(solid, T0[0] + Math.cos(a) * 0.8, T0[2] + Math.sin(a) * 0.8, a, '#4a2a22'); }
      const sx = T0[0], sz = T0[2], brass = S('#b08a4a', 0.25, 1);   // scales of justice
      frustum(solid, sx, sz, 0.05, 0.05, 16, 0.372, 0.39, 0, { ...brass, capTop: true });
      bx(solid, [sx, 0.5, sz], [0.012, 0.22, 0.012], brass); bx(solid, [sx, 0.6, sz], [0.26, 0.01, 0.01], brass);
      for (const k of [-1, 1]) { bx(solid, [sx + k * 0.13, 0.54, sz], [0.003, 0.12, 0.003], brass); frustum(solid, sx + k * 0.13, sz, 0.035, 0.05, 16, 0.47, 0.49, 0, brass); }
      sphere(glow, O(0.35, 1.25, 0.55), 0.07, 14, S('#ffe2b0', 0.4, 0, 2.6, 11));
      lamp([0.35, 0.95, 0.55], 0.9, [2.6, 1.8, 1.0], 2.0);
    },
    tiers() {
      pedestal(0.62); beam(0.55, 0.45, 0.34, 0.95, '#2f9a6a');
      ['#4fe39a', '#7fd8ff', '#ffd37a', '#c9a7ff'].forEach((c, i) => { const from = additive.n, r = 0.46 - i * 0.09, y = 0.42 + i * 0.13; frustum(additive, T0[0], T0[2], r, r, 48, y, y + 0.012, 0, { ...holoMat(c, 0.18), capTop: true }); tube(additive, circlePts(r, y + 0.012, 64, T0[0], T0[2]), 0.004, 4, holoMat(c, 1.3)); spin(additive, from, T0, 0.15 + i * 0.1); });
      lamp([0.35, 0.8, 0.55], 0.7, [1.2, 2.2, 1.6], 2.0);
    },
    spiral() {
      pedestal(0.55);
      const pts = []; for (let i = 0; i <= 120; i++) { const t = i / 120, a = t * TAU * 3, r = 0.06 + 0.34 * Math.pow(t, 1.6); pts.push([T0[0] + Math.cos(a) * r, 0.36 + t * 0.62, T0[2] + Math.sin(a) * r]); }
      const from = additive.n; tube(additive, pts, 0.006, 5, holoMat(accent, 2.2)); for (let i = 10; i <= 120; i += 10) sphere(additive, pts[i], 0.012 + i * 0.00012, 8, holoMat('#e8fff0', 2.6)); spin(additive, from, T0, 0.25);
      lamp([0.35, 0.8, 0.55], 0.7, [1.0, 2.4, 1.4], 2.0);
    },
    citymodel() {
      bx(solid, [T0[0], 0.17, T0[2]], [1.5, 0.34, 1.0], S('#e9e5dc', 0.6, 0, 0, 18));
      bx(solid, [T0[0], 0.345, T0[2]], [1.42, 0.01, 0.92], S('#7b8f6a', 0.9, 0, 0, 21));
      for (let i = 0; i < 34; i++) {
        const x = T0[0] - 0.62 + rnd() * 1.24, z = T0[2] - 0.38 + rnd() * 0.76; if (Math.abs(z - T0[2]) < 0.06) continue;
        const bw = 0.06 + rnd() * 0.08, bh = 0.04 + Math.pow(rnd(), 2) * 0.32;
        bx(solid, [x, 0.35 + bh / 2, z], [bw, bh, bw * (0.7 + rnd() * 0.6)], S('#f4f1ea', 0.5));
        if (bh > 0.1) bx(glow, [x, 0.35 + bh * 0.6, z + bw * 0.36], [bw * 0.7, bh * 0.5, 0.002], S('#ffe4b0', 0.4, 0, 0.9, 11));
      }
      bx(solid, [T0[0], 0.352, T0[2]], [1.42, 0.004, 0.05], S('#3a3d42', 0.8));
      for (let i = 0; i < 8; i++) sphere(solid, [T0[0] - 0.65 + rnd() * 1.3, 0.38, T0[2] - 0.4 + rnd() * 0.8], 0.025, 8, S('#4d7d3e', 0.8, 0, 0, 22));
      for (const dx of [-0.45, 0.45]) { tube(shadeless, [[T0[0] + dx, h, T0[2]], [T0[0] + dx, 1.03, T0[2]]], 0.003, 4, S('#222222', 0.4, 0.8)); sphere(glow, [T0[0] + dx, 1.0, T0[2]], 0.05, 12, S('#fff1d6', 0.4, 0, 2.6, 11)); lights.push({ p: [T0[0] + dx, 0.95, T0[2]], c: [2.4, 1.9, 1.3].map((v) => v * 0.6), r: 1.6 }); }
    },
    routes() {
      pedestal(0.62);
      panel(screens, [T0[0], 0.334, T0[2]], [0.58, 0, 0], [0, 0, -0.38], [0, 1, 0], S('#ffffff', 0.2, 0, 1.2, 30), UV.decoR);
      const at = (lon, lat) => [T0[0] - 0.58 + (lon / 140) * 1.16, T0[2] - 0.38 + ((60 - lat) / 70) * 0.76];   // same projection as the map
      const hub = at(55.0, 25.0);   // Jebel Ali, Dubai
      for (const [lon, lat] of [[114.1, 22.5], [121.5, 31.2], [121.6, 29.9], [103.8, 1.3], [72.9, 19.0]]) {
        const a = at(lon, lat), m = [(a[0] + hub[0]) / 2, 0.6, (a[1] + hub[1]) / 2], pts = [];
        for (let i = 0; i <= 24; i++) { const t = i / 24, u = 1 - t; pts.push([u * u * a[0] + 2 * u * t * m[0] + t * t * hub[0], u * u * 0.34 + 2 * u * t * m[1] + t * t * 0.34, u * u * a[1] + 2 * u * t * m[2] + t * t * hub[1]]); }
        tube(additive, pts, 0.004, 4, holoMat('#ffb86b', 2)); sphere(additive, [a[0], 0.345, a[1]], 0.012, 8, holoMat('#ffd37a', 2.4));
      }
      sphere(additive, [hub[0], 0.35, hub[1]], 0.02, 10, holoMat('#ffffff', 3));
      lamp([0.35, 0.8, 0.55], 0.6, [2.4, 1.6, 0.8], 2.0);
    },
    parcel() {
      pedestal(0.5); beam(0.45, 0.35, 0.34, 0.95, '#ffb86b');
      { const from = additive.n; bx(additive, [T0[0], 0.66, T0[2]], [0.2, 0.16, 0.2], holoMat('#ffb86b', 0.55)); bx(additive, [T0[0], 0.745, T0[2]], [0.21, 0.01, 0.05], holoMat('#ffffff', 2)); spin(additive, from, T0, 0.4); }
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, from = additive.n; bx(additive, [T0[0] + Math.cos(a) * 0.32, 0.5 + (i % 2) * 0.12, T0[2] + Math.sin(a) * 0.32], [0.06, 0.05, 0.06], holoMat(['#ffd37a', '#7fd8ff', '#ff8fa3'][i % 3], 0.9)); spin(additive, from, T0, 0.25); }
      lamp([0.35, 0.8, 0.55], 0.7, [2.4, 1.5, 0.7], 2.0);
    },
  };

  (F[cfg.flank] || F.fins)();
  (L[cfg.left] || L.desks)();
  (C[cfg.center] || C.holo)();
  if (!['boardroom', 'citymodel'].includes(cfg.center)) {   // lounge by the glass
    const sx = hw - 0.55;
    bx(solid, O(sx, 0.11, 0.6), [0.42, 0.14, 1.5], S('#cfc6b6', 0.95, 0, 0, 16));
    bx(solid, O(sx + 0.16, 0.25, 0.6), [0.1, 0.18, 1.5], S('#cfc6b6', 0.95, 0, 0, 16));
    for (const z of [-0.12, 1.32]) bx(solid, O(sx, 0.2, z), [0.42, 0.14, 0.08], S('#c7bdab', 0.95, 0, 0, 16));
    bx(solid, O(sx - 0.55, 0.12, 0.6), [0.38, 0.03, 0.7], S('#2a2018', 0.35, 0, 0, 17));
    bx(solid, O(sx - 0.55, 0.06, 0.6), [0.3, 0.1, 0.6], S('#141518', 0.3, 0.8));
  }
  lamp([-1.5, 1.25, 0.3], 0.5, LIGHT[cfg.light], 3.2); lamp([1.8, 1.25, 0.3], 0.5, LIGHT[cfg.light], 3.2);

  add(solid); add(shadeless, { shadow: false }); add(glow, { shadow: false }); add(screens, { shadow: false });
  add(additive, { pass: 'additive', shadow: false }); add(glassM, { pass: 'glass', shadow: false });
  // Mirror the room beneath the floor (y → −y); the see-through floor shows it as a reflection.
  const MIRROR = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * ORIGIN[1], 0, 1];
  const mirrored = groups.filter((g) => g.pass !== 'glass').map((g) => { const c = { ...g, shadow: false, model: new Float32Array(MIRROR) }; R.groups.push(c); return c; });
  const floorG = R.addGroup(floor, { pass: 'glass', shadow: false, tag: 'interior', center: O(0, 0, 0) });
  groups.push(...mirrored, floorG);
  return {
    groups, lights: lights.slice(0, 8), office: cfg,
    center: O(0, 0.55, 0.3), target: O(-0.2, 0.5, -0.1), view: { yaw: 0.78, pitch: 0.3, dist: 3.4 },
    spots: { active: O(-0.95, 0, 1.15), other: O(-0.45, 0, 1.6), screen: O(0, 0.8, -hd) },
    bounds: { min: O(-hw + 0.15, 0.08, -hd + 0.15), max: O(hw - 0.12, h - 0.08, hd - 0.15) },
  };
}

// ---------------------------------------------------------------- the display atlas
const font = (w, s, mono) => `${w} ${s}px ${mono ? '"JetBrains Mono", Consolas, monospace' : 'Inter, "Segoe UI", system-ui, sans-serif'}`;
function grid(x, x0, y0, w, h, step = 32, c = 'rgba(120,180,255,0.06)') { x.strokeStyle = c; x.lineWidth = 1; for (let i = x0; i <= x0 + w; i += step) { x.beginPath(); x.moveTo(i + 0.5, y0); x.lineTo(i + 0.5, y0 + h); x.stroke(); } for (let j = y0; j <= y0 + h; j += step) { x.beginPath(); x.moveTo(x0, j + 0.5); x.lineTo(x0 + w, j + 0.5); x.stroke(); } }
const clip = (x, t, max) => { let s = String(t ?? ''); if (x.measureText(s).width <= max) return s; while (s.length > 3 && x.measureText(`${s}…`).width > max) s = s.slice(0, -1); return `${s}…`; };

/** Wall displays for each office (canvas rows 384–768). Real app data where noted; everything else is illustration, without figures. */
const DECO = {
  candles(x, d, r) {
    x.fillStyle = '#05090c'; x.fillRect(0, 384, 1024, 384); grid(x, 0, 384, 1024, 384, 48, 'rgba(90,200,140,0.07)');
    for (const [y0, h0] of [[384, 192], [576, 192]]) {
      let p = 0.5; const pts = [];
      for (let i = 0; i < 64; i++) {
        const o = p; p = Math.min(0.92, Math.max(0.08, p + (r() - 0.47) * 0.09)); const hi = Math.max(o, p) + r() * 0.04, lo = Math.min(o, p) - r() * 0.04, cx = 10 + i * 15.8, Y = (v) => y0 + h0 - 14 - v * (h0 - 28);
        x.strokeStyle = x.fillStyle = p >= o ? '#3ddc84' : '#ff5d5d'; x.beginPath(); x.moveTo(cx, Y(hi)); x.lineTo(cx, Y(lo)); x.stroke(); x.fillRect(cx - 5, Y(Math.max(o, p)), 10, Math.max(2, Math.abs(Y(o) - Y(p)))); pts.push([cx, Y((o + p) / 2)]);
      }
      x.strokeStyle = '#ffd37a'; x.lineWidth = 2; x.beginPath(); pts.forEach(([a], i) => { const k = pts.slice(Math.max(0, i - 6), i + 1), yy = k.reduce((s, q) => s + q[1], 0) / k.length; i ? x.lineTo(a, yy) : x.moveTo(a, yy); }); x.stroke(); x.lineWidth = 1;
    }
  },
  formulas(x) {
    x.fillStyle = '#1a201d'; x.fillRect(0, 384, 1024, 384);
    x.fillStyle = 'rgba(240,240,230,0.88)'; x.font = font(400, 30);
    [['EV = Σ pᵢ · vᵢ', 40, 440], ['f* = (bp − q) / b', 40, 500], ['FV = PV · (1 + r)ⁿ', 40, 560], ['σ² = E[(X − μ)²]', 40, 620], ['P(A|B) = P(B|A) · P(A) / P(B)', 40, 690], ['Rule of 72: years ≈ 72 / r', 552, 440]].forEach(([t, a, b]) => x.fillText(t, a, b));
    x.strokeStyle = 'rgba(240,240,230,0.8)'; x.lineWidth = 2; x.beginPath(); for (let i = 0; i <= 200; i++) { const u = (i / 200) * 6 - 3, px0 = 580 + i * 2, py = 690 - Math.exp(-u * u / 2) * 190; i ? x.lineTo(px0, py) : x.moveTo(px0, py); } x.stroke();
    x.beginPath(); x.moveTo(580, 691); x.lineTo(980, 691); x.stroke(); x.font = font(400, 18); x.fillText('μ', 776, 715); x.fillText('−σ', 708, 715); x.fillText('+σ', 832, 715); x.lineWidth = 1;
  },
  blueprint(x) {
    x.fillStyle = '#123a6b'; x.fillRect(0, 384, 1024, 384); grid(x, 0, 384, 1024, 384, 24, 'rgba(255,255,255,0.08)');
    x.strokeStyle = 'rgba(255,255,255,0.85)';
    for (const ox of [40, 552]) {
      x.lineWidth = 3; x.strokeRect(ox, 420, 430, 300); x.lineWidth = 2;
      x.beginPath(); x.moveTo(ox + 180, 420); x.lineTo(ox + 180, 600); x.moveTo(ox, 600); x.lineTo(ox + 300, 600); x.moveTo(ox + 300, 600); x.lineTo(ox + 300, 720); x.stroke();
      x.beginPath(); x.arc(ox + 180, 560, 36, Math.PI * 1.5, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(ox + 300, 640, 36, Math.PI, Math.PI * 1.5); x.stroke();
      x.setLineDash([6, 6]); x.beginPath(); x.moveTo(ox, 405); x.lineTo(ox + 430, 405); x.stroke(); x.setLineDash([]);
      x.fillStyle = 'rgba(255,255,255,0.85)'; x.font = font(500, 14); x.fillText(ox < 300 ? 'GROUND FLOOR' : 'FIRST FLOOR', ox + 8, 742);
    }
    x.lineWidth = 1;
  },
  worldmap(x) {   // real port locations on a plain longitude/latitude grid
    x.fillStyle = '#0a1420'; x.fillRect(0, 384, 1024, 384);
    for (const ox of [0, 512]) {
      const P = (lon, lat) => [ox + (lon / 140) * 512, 384 + ((60 - lat) / 70) * 384];
      x.fillStyle = 'rgba(120,170,220,0.18)'; for (let lon = 0; lon <= 140; lon += 3) for (let lat = -10; lat <= 60; lat += 3) { const [a, b] = P(lon, lat); x.fillRect(a, b, 1.5, 1.5); }
      const hub = P(55.0, 25.0);
      for (const [n, lon, lat] of [['Shenzhen', 114.1, 22.5], ['Shanghai', 121.5, 31.2], ['Ningbo', 121.6, 29.9], ['Singapore', 103.8, 1.3], ['Mumbai', 72.9, 19.0]]) {
        const a = P(lon, lat); x.strokeStyle = 'rgba(255,184,107,0.85)'; x.lineWidth = 2; x.beginPath(); x.moveTo(a[0], a[1]); x.quadraticCurveTo((a[0] + hub[0]) / 2, Math.min(a[1], hub[1]) - 60, hub[0], hub[1]); x.stroke();
        x.fillStyle = '#ffd37a'; x.beginPath(); x.arc(a[0], a[1], 4, 0, TAU); x.fill(); x.fillStyle = '#c7d0da'; x.font = font(500, 13); x.fillText(n, a[0] + 7, a[1] - 6);
      }
      x.fillStyle = '#ffffff'; x.beginPath(); x.arc(hub[0], hub[1], 6, 0, TAU); x.fill(); x.font = font(600, 14); x.fillText('Jebel Ali', hub[0] - 30, hub[1] + 22);
    }
    x.lineWidth = 1;
  },
  terminal(x) {   // how Claude works the research queue (a description, not a live log)
    x.fillStyle = '#0b0d10'; x.fillRect(0, 384, 1024, 384);
    const lines = ['$ claude --vault decastro-vault', '> reading the research queue', '> searching primary sources first', '> dating every figure', '> cross-linking related articles', '> stating what is unverified', '> writing the article', '> rebuilding the wiki index', '> committing to the vault', '✓ ready for the next item'];
    x.font = font(500, 22, true); lines.forEach((t, i) => { x.fillStyle = i === lines.length - 1 ? '#5fe08a' : i ? '#d9d4c7' : '#d97757'; x.fillText(t, 36, 428 + i * 34); });
  },
  products(x) {
    x.fillStyle = '#101216'; x.fillRect(0, 384, 1024, 384);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { const cx = 24 + i * 125, cy = 404 + j * 178; x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(cx, cy, 112, 160); x.fillStyle = ['#e94f37', '#2e86ab', '#f6c85f', '#1b998b', '#7d5ba6', '#f0ece2'][(i + j * 3) % 6]; x.fillRect(cx + 26, cy + 22, 60, 70); x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(cx + 14, cy + 108, 84, 8); x.fillRect(cx + 14, cy + 124, 54, 8); x.fillStyle = '#ffb547'; for (let s = 0; s < 5; s++) x.fillRect(cx + 14 + s * 12, cy + 142, 8, 8); }
  },
  ledger(x) {
    x.fillStyle = '#0a1216'; x.fillRect(0, 384, 1024, 384); grid(x, 0, 384, 1024, 384, 32, 'rgba(63,191,159,0.06)');
    for (const ox of [40, 552]) {
      x.strokeStyle = 'rgba(220,230,235,0.8)'; x.lineWidth = 3; x.beginPath(); x.moveTo(ox, 470); x.lineTo(ox + 430, 470); x.moveTo(ox + 215, 470); x.lineTo(ox + 215, 730); x.stroke();
      x.fillStyle = '#e6e2da'; x.font = font(600, 22); x.fillText('Debit', ox + 70, 455); x.fillText('Credit', ox + 285, 455);
      x.fillStyle = 'rgba(255,255,255,0.18)'; for (let i = 0; i < 6; i++) { x.fillRect(ox + 20, 495 + i * 36, 120 + ((i * 37) % 60), 10); x.fillRect(ox + 235, 495 + i * 36, 100 + ((i * 53) % 70), 10); }
    }
    x.lineWidth = 1;
  },
  tiers(x) {   // the Treasury module's liquidity tiers, as a diagram
    x.fillStyle = '#08130f'; x.fillRect(0, 384, 1024, 384);
    [['Tier 1 · Operating cash', '#4fe39a'], ['Tier 2 · Reserve', '#7fd8ff'], ['Tier 3 · Strategic', '#ffd37a'], ['Tier 4 · Long-term', '#c9a7ff']].forEach(([t, c], i) => { for (const ox of [40, 552]) { const w = 430 - i * 70; x.globalAlpha = 0.85; x.fillStyle = c; x.fillRect(ox + (430 - w) / 2, 690 - i * 80, w, 60); x.globalAlpha = 1; x.fillStyle = '#071510'; x.font = font(600, 18); x.textAlign = 'center'; x.fillText(t, ox + 215, 726 - i * 80); x.textAlign = 'left'; } });
  },
  pipeline(x, d) {   // real: ventures at each stage
    x.fillStyle = '#0d0b08'; x.fillRect(0, 384, 1024, 384);
    const st = d.stages || [], mx = Math.max(1, ...st.map((s) => s.count));
    for (const ox of [30, 542]) st.forEach((s, i) => { const y = 410 + i * 56, bw = Math.max(4, (s.count / mx) * 280); x.fillStyle = '#a89a80'; x.font = font(600, 16); x.fillText(s.name.toUpperCase(), ox, y + 24); x.fillStyle = 'rgba(255,255,255,0.06)'; x.fillRect(ox + 150, y + 6, 280, 26); x.fillStyle = '#e2c477'; x.fillRect(ox + 150, y + 6, bw, 26); x.fillStyle = '#f3efe6'; x.font = font(600, 18); x.fillText(String(s.count), ox + 158 + bw, y + 26); });
  },
  library(x, d) {   // real: latest wiki article titles
    x.fillStyle = '#0d1218'; x.fillRect(0, 384, 1024, 384);
    const a = d.articles || [];
    for (const [ox, from] of [[36, 0], [548, 7]]) { x.fillStyle = '#6fa0d8'; x.font = font(700, 14); x.fillText(from ? 'MORE FROM THE WIKI' : 'LATEST IN THE WIKI', ox, 420); const list = a.slice(from, from + 7); list.forEach((t, i) => { x.fillStyle = '#e6e2da'; x.font = font(400, 19); x.fillText(clip(x, t, 440), ox, 460 + i * 42); }); if (!list.length) { x.fillStyle = '#8fa1b5'; x.font = font(400, 18); x.fillText('Articles appear here as Claude writes them.', ox, 460); } }
  },
  entities(x, d) {   // real: entity names from Legal & Entities
    x.fillStyle = '#120e14'; x.fillRect(0, 384, 1024, 384);
    const e = d.entities || [];
    for (const ox of [0, 512]) {
      x.strokeStyle = '#a18ad6'; x.lineWidth = 2; x.textAlign = 'center';
      x.fillStyle = 'rgba(161,138,214,0.15)'; x.fillRect(ox + 156, 420, 200, 56); x.strokeRect(ox + 156, 420, 200, 56);
      x.fillStyle = '#f3efe6'; x.font = font(600, 16); x.fillText(clip(x, e[0] || 'Your entities', 180), ox + 256, 454);
      e.slice(1, 4).forEach((n, i) => { const b0 = ox + 26 + i * 160; x.beginPath(); x.moveTo(ox + 256, 476); x.lineTo(b0 + 70, 560); x.stroke(); x.fillStyle = 'rgba(161,138,214,0.12)'; x.fillRect(b0, 560, 140, 50); x.strokeRect(b0, 560, 140, 50); x.fillStyle = '#e6e2da'; x.font = font(500, 14); x.fillText(clip(x, n, 126), b0 + 70, 591); });
      if (e.length < 2) { x.fillStyle = '#8fa1b5'; x.font = font(400, 16); x.fillText('Add entities in Legal & Entities to see the structure', ox + 256, 600); }
      x.textAlign = 'left';
    }
    x.lineWidth = 1;
  },
};

/** Draw the 1024 × 1024 display atlas: the live data wall (top), the office's wall displays, and two monitor screens. */
export function drawScreen(canvas, d) {
  if (canvas.width !== 1024 || canvas.height !== AH) { canvas.width = 1024; canvas.height = AH; }
  const x = canvas.getContext('2d'), W = 1024, H = 384;
  // ---- main data wall (real data)
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#07101c'); g.addColorStop(1, '#0d1a2b');
  x.fillStyle = g; x.fillRect(0, 0, W, H); grid(x, 0, 0, W, H);
  x.fillStyle = d.accent; x.fillRect(0, 0, W, 4); x.textBaseline = 'alphabetic';
  x.fillStyle = d.accent; x.font = font(700, 14); x.fillText(`DE CASTRO ESTATE  ·  ${d.kind.toUpperCase()}`, 34, 42);
  x.fillStyle = '#f3efe6'; x.font = font(600, 38); x.fillText(clip(x, d.title, 640), 32, 86);
  x.fillStyle = '#8fa1b5'; x.font = font(400, 15); x.fillText(clip(x, d.theme, 640), 34, 112);
  x.textAlign = 'right'; x.fillStyle = '#f3efe6'; x.font = font(300, 44); x.fillText(d.clock, W - 34, 76);
  x.fillStyle = '#8fa1b5'; x.font = font(500, 14); x.fillText(`${d.date}  ·  LEVEL ${d.level.n} ${String(d.level.title).toUpperCase()}`, W - 34, 102); x.textAlign = 'left';
  [['NEEDS YOU', d.needs.length, d.needs.length ? '#ffb547' : '#4fe39a'], ['DONE', d.done, '#4fe39a'], ['XP EARNED', d.xp, d.accent], ['OPEN TASKS', d.tasks, '#7fb2ff'], ['LESSONS', `${d.lessons[0]}/${d.lessons[1]}`, '#c9a7ff']].forEach(([l, v, c], i) => {
    const tx = 32 + i * 192, ty = 134; x.fillStyle = 'rgba(255,255,255,0.045)'; x.fillRect(tx, ty, 176, 78); x.fillStyle = c; x.fillRect(tx, ty, 3, 78);
    x.fillStyle = '#8fa1b5'; x.font = font(600, 12); x.fillText(l, tx + 16, ty + 24); x.fillStyle = '#f3efe6'; x.font = font(600, 34); x.fillText(typeof v === 'number' ? v.toLocaleString() : v, tx + 16, ty + 64);
  });
  x.fillStyle = '#8fa1b5'; x.font = font(600, 12); x.fillText('WHAT NEEDS YOU', 34, 244);
  const sev = { 3: '#ff4d4d', 2: '#ffb547', 1: '#7fb2ff', 0: '#4fe39a' }, items = d.needs.slice(0, 4);
  if (!items.length) { x.fillStyle = '#4fe39a'; x.font = font(500, 18); x.fillText('All clear. Nothing needs you here.', 34, 276); }
  items.forEach((n, i) => { const y = 272 + i * 27; x.fillStyle = sev[n.sev] || '#7fb2ff'; x.beginPath(); x.arc(42, y - 6, 5, 0, TAU); x.fill(); x.fillStyle = '#e6e2da'; x.font = font(400, 17); x.fillText(clip(x, n.text, 440), 56, y); });
  const chart = (cx, cy, cw, ch) => {
    x.fillStyle = '#8fa1b5'; x.font = font(600, 12); x.fillText('DONE · LAST 8 WEEKS', cx, cy + 14);
    const weeks = d.weeks, mx = Math.max(1, ...weeks), bw = cw / weeks.length;
    weeks.forEach((v, i) => { const bh = Math.max(3, (v / mx) * (ch - 34)), b0 = cx + i * bw + 6, by = cy + ch - bh, bg = x.createLinearGradient(0, by, 0, cy + ch); bg.addColorStop(0, d.accent); bg.addColorStop(1, 'rgba(255,255,255,0.05)'); x.fillStyle = bg; x.fillRect(b0, by, bw - 12, bh); x.fillStyle = '#c7d0da'; x.font = font(500, 12); x.textAlign = 'center'; x.fillText(String(v), b0 + (bw - 12) / 2, by - 6); x.textAlign = 'left'; });
    x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(cx, cy + ch, cw, 1);
  };
  chart(540, 230, 450, 130);
  // ---- the office's wall displays
  (DECO[d.deco] || DECO.ledger)(x, d, rng(7));
  // ---- monitors: this office at a glance, and its activity
  x.fillStyle = '#0a1018'; x.fillRect(0, 768, 1024, 256);
  x.fillStyle = d.accent; x.fillRect(0, 768, 1024, 3);
  x.fillStyle = '#f3efe6'; x.font = font(600, 26); x.fillText(clip(x, d.title, 460), 24, 812);
  [['Needs you', d.needs.length], ['Open tasks', d.tasks], ['XP earned', d.xp]].forEach(([l, v], i) => { x.fillStyle = '#8fa1b5'; x.font = font(500, 16); x.fillText(l, 24, 860 + i * 52); x.fillStyle = '#f3efe6'; x.font = font(600, 30); x.textAlign = 'right'; x.fillText(Number(v).toLocaleString(), 488, 864 + i * 52); x.textAlign = 'left'; });
  chart(536, 790, 460, 214);
  // ---- book spines: the wiki's latest titles, bottom to top
  const books = d.articles || [], tones = ['#6b2d2d', '#2d4a6b', '#3d5a3a', '#8a6d3b', '#4a3b5c', '#22313f'];
  for (let i = 0; i < 16; i++) {
    const ox = i * 64; x.fillStyle = tones[i % 6]; x.fillRect(ox, 1024, 64, 256);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(ox, 1024, 4, 256); x.fillRect(ox + 60, 1024, 4, 256);
    x.fillStyle = '#d9b56a'; x.fillRect(ox + 8, 1040, 48, 3); x.fillRect(ox + 8, 1260, 48, 3);
    const t = books[i] || 'De Castro Wiki';
    x.save(); x.translate(ox + 40, 1250); x.rotate(-Math.PI / 2); x.fillStyle = '#f1e6cf'; x.font = font(600, 21);
    x.fillText(clip(x, t, 200), 0, 0); x.restore();
  }
}
