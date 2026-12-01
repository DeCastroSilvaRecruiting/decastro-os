// world-displays.js — live game data shown in the world itself: a noticeboard beside every workshop door and the
// screen of Matthew's phone. They all read one 1024 × 1024 canvas (16 tiles of 256 px), uploaded as the renderer's
// display texture while you are outdoors (material kind 30). Tile i belongs to GW.PLACES[i]; tile 15 is the phone.
import { Mesh, hex, mt, V } from './gl.js';

/** Box of size s at c, turned by rot about y (local x runs along (cos rot, sin rot)). */
function box(m, c, sx, sy, sz, rot, o) {
  const ca = Math.cos(rot), sa = Math.sin(rot), R = (p) => [p[0] * ca - p[2] * sa, p[1], p[0] * sa + p[2] * ca], h = [sx / 2, sy / 2, sz / 2], mul = (a) => a.map((x, i) => x * h[i]);
  for (const [n, u, v] of [[[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]]) {
    const N = mul(n), U = mul(u), W = mul(v), nn = R(n);
    const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => m.vert(V.add(c, R(V.add(N, V.add(V.mul(U, a), V.mul(W, b))))), nn, o.col, o.mat, [-9, -9]));
    m.quad(ids[0], ids[1], ids[2], ids[3]);
  }
}

const TILE = 256;
const tileUV = (i) => { const cx = i % 4, cy = Math.floor(i / 4), x0 = cx * TILE, y0 = cy * TILE; return [x0 / 1024, 1 - (y0 + TILE) / 1024, (x0 + TILE) / 1024, 1 - y0 / 1024]; };
export const PHONE_TILE = 15;

/** A timber-framed noticeboard beside each door, its face turned towards the lane. */
export function buildBoards(R, places, toXYZ) {
  R.removeTag('boards');
  const m = new Mesh(), timber = { col: hex('#5a4330'), mat: mt(0.7, 0, 0, 17) }, frame = { col: hex('#2b2118'), mat: mt(0.6, 0, 0, 17) };
  places.forEach((pl, i) => {
    if (i >= PHONE_TILE) return;
    const off = (0.5 / pl.doorR) * (180 / Math.PI), at = toXYZ(pl.deg + off, pl.doorR + 0.28);
    const out = V.norm([at[0], 0, at[2]]), right = [out[2], 0, -out[0]], c = [at[0], at[1] + 0.33, at[2]];
    const W = 0.17, H = 0.11, yaw = Math.atan2(right[2], right[0]);
    for (const s of [-1, 1]) box(m, [c[0] + right[0] * s * (W + 0.012), at[1] + 0.2, c[2] + right[2] * s * (W + 0.012)], 0.022, 0.4, 0.022, yaw, timber);
    box(m, [c[0] - out[0] * 0.006, c[1], c[2] - out[2] * 0.006], W * 2 + 0.03, H * 2 + 0.03, 0.012, yaw, frame);
    box(m, [c[0] - out[0] * 0.006, c[1] + H + 0.03, c[2] - out[2] * 0.006], W * 2 + 0.07, 0.016, 0.045, yaw, timber);   // little roof
    const uv = tileUV(i), f = (sx, sy) => V.add(V.add(V.add(c, V.mul(out, 0.002)), V.mul(right, sx * W)), [0, sy * H, 0]);
    const ids = [[-1, -1, uv[0], uv[1]], [1, -1, uv[2], uv[1]], [1, 1, uv[2], uv[3]], [-1, 1, uv[0], uv[3]]].map(([sx, sy, u, v]) => m.vert(f(sx, sy), out, hex('#ffffff'), mt(0.25, 0, 1.15, 30), [u, v]));
    m.quad(ids[0], ids[1], ids[2], ids[3]);
  });
  R.addGroup(m, { pass: 'opaque', shadow: true, tag: 'boards' });
}

const font = (w, s) => `${w} ${s}px Inter, "Segoe UI", system-ui, sans-serif`;
function wrap(x, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/), lines = []; let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; if (lines.length === maxLines) break; } else cur = t; }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = `${lines[maxLines - 1].replace(/.{2}$/, '')}…`;
  return lines;
}

/**
 * boards: [{ title, accent, needs, worst, next, xp }] in GW.PLACES order; phone: { next, where, level, p, needsTotal, xp }.
 */
export function drawWorldAtlas(canvas, { boards, phone }) {
  if (canvas.width !== 1024) { canvas.width = 1024; canvas.height = 1024; }
  const x = canvas.getContext('2d'), sev = { 3: '#ff5a52', 2: '#ffb547', 1: '#7fb2ff', 0: '#4fe39a' };
  x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  boards.forEach((b, i) => {
    if (i >= PHONE_TILE) return;
    const ox = (i % 4) * TILE, oy = Math.floor(i / 4) * TILE;
    const g = x.createLinearGradient(ox, oy, ox, oy + TILE); g.addColorStop(0, '#101820'); g.addColorStop(1, '#0a1016');
    x.fillStyle = g; x.fillRect(ox, oy, TILE, TILE); x.fillStyle = b.accent; x.fillRect(ox, oy, TILE, 10);
    x.fillStyle = '#f3efe6'; x.font = font(700, 26); wrap(x, b.title, TILE - 28, 2).forEach((l, j) => x.fillText(l, ox + 14, oy + 44 + j * 28));
    const n = b.needs, col = n ? sev[b.worst] || '#ffb547' : '#4fe39a';
    x.fillStyle = col; x.beginPath(); x.arc(ox + 34, oy + 128, 20, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#0a1016'; x.font = font(800, 24); x.textAlign = 'center'; x.fillText(String(n), ox + 34, oy + 137); x.textAlign = 'left';
    x.fillStyle = '#c7d0da'; x.font = font(600, 19); x.fillText(n ? (n === 1 ? 'needs you' : 'need you') : 'all clear', ox + 64, oy + 135);
    x.fillStyle = '#8fa1b5'; x.font = font(600, 14); x.fillText(b.next ? 'NEXT' : '', ox + 14, oy + 180);
    x.fillStyle = '#e6e2da'; x.font = font(500, 18); wrap(x, b.next || 'Step inside to plan the next move.', TILE - 28, 2).forEach((l, j) => x.fillText(l, ox + 14, oy + (b.next ? 204 : 190) + j * 22));
    x.fillStyle = b.accent; x.font = font(700, 16); x.textAlign = 'right'; x.fillText(b.xp ? `${b.xp.toLocaleString()} XP` : '', ox + TILE - 14, oy + 44 + 60); x.textAlign = 'left';
  });
  // phone
  const ox = 3 * TILE, oy = 3 * TILE, p = phone || {};
  const g = x.createLinearGradient(ox, oy, ox + TILE, oy + TILE); g.addColorStop(0, '#13202e'); g.addColorStop(1, '#0b1118');
  x.fillStyle = g; x.fillRect(ox, oy, TILE, TILE);
  x.fillStyle = '#e2c477'; x.font = font(800, 18); x.fillText('DE CASTRO', ox + 16, oy + 34);
  x.fillStyle = '#8fa1b5'; x.font = font(600, 15); x.textAlign = 'right'; x.fillText(p.level ? `LV ${p.level}` : '', ox + TILE - 16, oy + 34); x.textAlign = 'left';
  x.fillStyle = 'rgba(255,255,255,.1)'; x.fillRect(ox + 16, oy + 46, TILE - 32, 8); x.fillStyle = '#e2c477'; x.fillRect(ox + 16, oy + 46, (TILE - 32) * Math.max(0.03, Math.min(1, p.p || 0)), 8);
  x.fillStyle = '#8fa1b5'; x.font = font(700, 14); x.fillText('NEXT MISSION', ox + 16, oy + 86);
  x.fillStyle = '#f3efe6'; x.font = font(600, 21); wrap(x, p.next || 'Walk to a workshop and step inside.', TILE - 32, 3).forEach((l, j) => x.fillText(l, ox + 16, oy + 114 + j * 25));
  x.fillStyle = '#e2c477'; x.font = font(600, 15); x.fillText(p.where ? `at ${p.where}` : '', ox + 16, oy + 200);
  x.fillStyle = p.needsTotal ? '#ffb547' : '#4fe39a'; x.font = font(700, 16); x.fillText(p.needsTotal ? `${p.needsTotal} things need you` : 'All clear', ox + 16, oy + 232);
}
