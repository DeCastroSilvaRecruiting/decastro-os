// grass.js — living grass around the player in third-person play.
// The renderer reports every static and model mesh it is given (Renderer.onMesh). From those, a ground map is kept:
//   · height: the top of the terrain surfaces (meadow / valley / island ground), so blades sit on the ground;
//   · mask: the footprint of anything else that reaches the ground (paths, paving, stoeps, water, walls, beds),
//     so no grass grows through it.
// A patch of tufts (five blades each, one triangle per blade; about 60k triangles) is grown around the player, fading out towards its
// edge, and regrown as the player walks. Positions are hashed per world cell, so a regrown patch matches the old one.
import { groundBlocked } from './game-world.js';

const RES = 0.125, HALF = 32, N = Math.round((HALF * 2) / RES);
const height = new Float32Array(N * N).fill(-1e9), mask = new Uint8Array(N * N), pale = new Uint8Array(N * N);
const TERRAIN = new Set([33, 21, 14]), IGNORE = new Set([7, 22, 30, 27, 26, 3, 9]);
export const groundState = { version: 0 };

const cellOf = (x, z) => [Math.floor((x + HALF) / RES), Math.floor((z + HALF) / RES)];

function raster(ax, az, ay, bx, bz, by, cx, cz, cy, fn) {
  const minX = Math.max(0, Math.floor((Math.min(ax, bx, cx) + HALF) / RES)), maxX = Math.min(N - 1, Math.floor((Math.max(ax, bx, cx) + HALF) / RES));
  const minZ = Math.max(0, Math.floor((Math.min(az, bz, cz) + HALF) / RES)), maxZ = Math.min(N - 1, Math.floor((Math.max(az, bz, cz) + HALF) / RES));
  if (minX > maxX || minZ > maxZ) return;
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-12) { // edge-on (a wall): mark the cells along its base line
    for (const [px, pz] of [[ax, az], [bx, bz], [cx, cz], [(ax + bx) / 2, (az + bz) / 2], [(bx + cx) / 2, (bz + cz) / 2], [(ax + cx) / 2, (az + cz) / 2]]) {
      const [i, j] = cellOf(px, pz); if (i >= 0 && j >= 0 && i < N && j < N) fn(j * N + i, NaN);
    }
    return;
  }
  for (let j = minZ; j <= maxZ; j++) for (let i = minX; i <= maxX; i++) {
    const px = -HALF + (i + 0.5) * RES, pz = -HALF + (j + 0.5) * RES;
    const w1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, w2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d, w3 = 1 - w1 - w2;
    if (w1 < -0.02 || w2 < -0.02 || w3 < -0.02) continue;
    fn(j * N + i, w1 * ay + w2 * by + w3 * cy);
  }
}

/** Record a mesh's ground contact. `m` is a gl.js Mesh (or { v, idx }) with 16-float vertices; `model` a placement. */
export function recordMesh(m, model) {
  const v = m.v, idx = m.idx; if (!v || !idx || !idx.length) return;
  const T = model && model.length === 16 ? model : null;
  const P = (k) => { const x = v[k], y = v[k + 1], z = v[k + 2]; return T ? [T[0] * x + T[4] * y + T[8] * z + T[12], T[1] * x + T[5] * y + T[9] * z + T[13], T[2] * x + T[6] * y + T[10] * z + T[14]] : [x, y, z]; };
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const ka = idx[t] * 16, kind = Math.round(v[ka + 13]);
    if (IGNORE.has(kind)) continue;
    const a = P(ka), b = P(idx[t + 1] * 16), c = P(idx[t + 2] * 16);
    if (TERRAIN.has(kind)) {
      // tracks and bare ground are painted into the terrain's vertex colours: only green ground grows grass
      const r = (v[ka + 6] + v[idx[t + 1] * 16 + 6] + v[idx[t + 2] * 16 + 6]) / 3, g = (v[ka + 7] + v[idx[t + 1] * 16 + 7] + v[idx[t + 2] * 16 + 7]) / 3, bl = (v[ka + 8] + v[idx[t + 1] * 16 + 8] + v[idx[t + 2] * 16 + 8]) / 3;
      const bare = g - (r + bl) / 2 < 0.035 || r > g;
      raster(a[0], a[2], a[1], b[0], b[2], b[1], c[0], c[2], c[1], (cell, y) => { if (y === y && y > height[cell]) { height[cell] = y; pale[cell] = bare ? 1 : 0; } });
    } else if (Math.min(a[1], b[1], c[1]) < 0.3) {
      raster(a[0], a[2], a[1], b[0], b[2], b[1], c[0], c[2], c[1], (cell) => { mask[cell] = 1; });
    }
  }
  groundState.version++;
}

export function groundAt(x, z) {
  const [i, j] = cellOf(x, z); if (i < 0 || j < 0 || i >= N || j >= N) return null;
  const c = j * N + i; if (mask[c] || pale[c]) return null;
  // stay clear of masked neighbours so paths keep clean edges
  if (mask[c - 1] || mask[c + 1] || mask[c - N] || mask[c + N]) return null;
  const h = height[c]; return h > -1e8 ? h : null;
}

const hash = (x, z) => { let h = (x * 374761393 + z * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };

/** Grow a patch of blades around `center`. Returns { v: Float32Array, idx: Uint32Array, n, empty } in gl.js layout. */
export function grassPatch(center, { radius = 2.6, density = 700 } = {}) {
  const CELL = 0.25, TUFT = 5, per = Math.round(density * CELL * CELL), maxBlades = Math.ceil(Math.PI * (radius + CELL) ** 2 * density) * TUFT;
  const v = new Float32Array(maxBlades * 3 * 16), idx = new Uint32Array(maxBlades * 3);
  let n = 0;
  const c0 = Math.floor((center[0] - radius) / CELL), c1 = Math.floor((center[0] + radius) / CELL);
  const r0 = Math.floor((center[2] - radius) / CELL), r1 = Math.floor((center[2] + radius) / CELL);
  const put = (o, x, y, z, nx, ny, nz, r, g, b, a) => { v[o] = x; v[o + 1] = y; v[o + 2] = z; v[o + 3] = nx; v[o + 4] = ny; v[o + 5] = nz; v[o + 6] = r; v[o + 7] = g; v[o + 8] = b; v[o + 9] = a; v[o + 10] = 0.9; v[o + 11] = 0; v[o + 12] = 0; v[o + 13] = 7; v[o + 14] = 0.5; v[o + 15] = 0.5; };
  for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
    let s = hash(cx, cz);
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const patchy = 0.55 + 0.45 * Math.sin(cx * 0.37 + cz * 0.23) * Math.cos(cz * 0.31 - cx * 0.17);   // thicker and thinner swathes
    for (let i = 0; i < per; i++) {
      const x = (cx + rnd()) * CELL, z = (cz + rnd()) * CELL, keep = rnd(), hr = rnd(), ang = rnd() * Math.PI * 2, lean = rnd(), tone = rnd();
      if (keep > patchy) continue;
      const d = Math.hypot(x - center[0], z - center[2]); if (d > radius) continue;
      if (n >= maxBlades) break;
      const y = groundAt(x, z); if (y == null || groundBlocked(x, z)) continue;
      const fade = 1 - Math.max(0, (d - radius * 0.6) / (radius * 0.4));
      const h = (0.014 + 0.022 * hr * hr) * (0.35 + 0.65 * fade); if (h < 0.006) continue;
      // a tuft: several blades from one root, splayed outwards
      const dry = tone > 0.86, rT = dry ? 0.62 : 0.30 + 0.16 * tone, gT = dry ? 0.58 : 0.47 + 0.14 * tone, bT = dry ? 0.30 : 0.13 + 0.05 * tone;
      for (let bl = 0; bl < TUFT && n < maxBlades; bl++) {
        const a2 = ang + bl * 2.39996, ca = Math.cos(a2), sa = Math.sin(a2), hb = h * (0.7 + 0.3 * ((bl * 0.618 + hr) % 1));
        const w = 0.003 + 0.002 * hr, ox = Math.cos(a2 + 1.57) * 0.006 * (bl ? 1 : 0), oz = Math.sin(a2 + 1.57) * 0.006 * (bl ? 1 : 0);
        const spl = 0.25 + lean * 0.4, lx = Math.cos(a2 + 1.57) * spl * hb + ox, lz = Math.sin(a2 + 1.57) * spl * hb + oz;
        const nx = -sa * 0.45, nz = ca * 0.45, ny = 0.89, bx = x + ox, bz = z + oz;
        const o = n * 48, y0 = y + 0.002;
        put(o, bx - ca * w, y0, bz - sa * w, nx, ny, nz, rT * 0.45, gT * 0.5, bT * 0.45, 0);
        put(o + 16, bx + ca * w, y0, bz + sa * w, nx, ny, nz, rT * 0.45, gT * 0.5, bT * 0.45, 0);
        put(o + 32, x + lx, y0 + hb, z + lz, nx, ny, nz, rT, gT, bT, 0.12);
        idx[n * 3] = n * 3; idx[n * 3 + 1] = n * 3 + 1; idx[n * 3 + 2] = n * 3 + 2;
        n++;
      }
    }
  }
  return { v: v.subarray(0, n * 48), idx: idx.subarray(0, n * 3), n: n * 3, empty: n === 0 };
}
