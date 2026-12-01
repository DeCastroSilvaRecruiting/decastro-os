// character.js — realistic, skinned people for the estate.
// Matthew and Lizzie are built in Blender with MPFB 2 (MakeHuman, CC0 assets): photographic skin, eyes, hair cards,
// tailored clothes and a 53-bone game-engine rig. Their five actions (idle, walk, talk, wave, phone) are keyed in
// Blender and exported in the .glb. Here they are skinned on the CPU (about 20k vertices each), so the renderer's
// shaders stay unchanged, and the clips are blended per bone: walk over idle, then talk, phone and wave on the
// bones they move.
// Until a character's file has loaded (or if it cannot load) the original procedural avatar stands in.
import { Mesh, mt, hex } from './gl.js';
import { parseGLB, accessor, imageSource, textureImage } from './models.js';
import { AVATAR_HEIGHT } from './avatar.js';

const FILES = { matthew: 'assets/models/char-matthew.glb', lizzie: 'assets/models/char-lizzie.glb' };
const cache = new Map();

// ---- quaternion / matrix helpers (column-major 4x4)
const qslerp = (a, b, t, o) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  let k0 = 1 - t, k1 = t * s;
  if (d < 0.9995) { const th = Math.acos(d), sn = Math.sin(th); k0 = Math.sin((1 - t) * th) / sn; k1 = (Math.sin(t * th) / sn) * s; }
  for (let i = 0; i < 4; i++) o[i] = a[i] * k0 + b[i] * k1;
  const L = Math.hypot(o[0], o[1], o[2], o[3]) || 1; for (let i = 0; i < 4; i++) o[i] /= L;
  return o;
};
function compose(t, q, s, o) {
  const [x, y, z, w] = q, xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  o[0] = (1 - 2 * (yy + zz)) * s[0]; o[1] = 2 * (xy + wz) * s[0]; o[2] = 2 * (xz - wy) * s[0]; o[3] = 0;
  o[4] = 2 * (xy - wz) * s[1]; o[5] = (1 - 2 * (xx + zz)) * s[1]; o[6] = 2 * (yz + wx) * s[1]; o[7] = 0;
  o[8] = 2 * (xz + wy) * s[2]; o[9] = 2 * (yz - wx) * s[2]; o[10] = (1 - 2 * (xx + yy)) * s[2]; o[11] = 0;
  o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1; return o;
}
function mul(a, b, o) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
const I4 = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** Which of the app's surface shadings each exported material uses (names are set by the Blender export). */
function surface(name = '') {
  const n = name.toLowerCase();
  if (n.includes('skin')) return { kind: 15, rough: 0.55 };
  if (n.includes('eyes')) return { kind: 0, rough: 0.08 };
  if (n.includes('hair')) return { kind: 23, rough: 0.55, cutout: true };
  if (n.includes('shoes')) return { kind: 0, rough: 0.42 };
  return { kind: 16, rough: 0.85 };
}

/** Parse a character .glb into skeleton, clips and skinned parts (CPU data only; textures as images). */
async function loadCharacter(id) {
  if (cache.has(id)) return cache.get(id);
  const p = (async () => {
    const r = await fetch(FILES[id], { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const g = parseGLB(await r.arrayBuffer()), J = g.json;
    const skin = J.skins?.[0]; if (!skin) throw new Error('no skin');
    const nodes = J.nodes.map((n) => ({ name: n.name, t: n.translation || [0, 0, 0], r: n.rotation || [0, 0, 0, 1], s: n.scale || [1, 1, 1], kids: n.children || [], parent: -1 }));
    nodes.forEach((n, i) => n.kids.forEach((k) => (nodes[k].parent = i)));
    // evaluation order: parents before children
    const order = [], seen = new Set(), visit = (i) => { if (seen.has(i)) return; if (nodes[i].parent >= 0) visit(nodes[i].parent); seen.add(i); order.push(i); };
    nodes.forEach((_, i) => visit(i));
    const joints = skin.joints, ibm = accessor(g, skin.inverseBindMatrices);
    const byName = Object.fromEntries(nodes.map((n, i) => [n.name, i]));
    // clips: per animated node, rotation keys (translation/scale stay at rest)
    const clips = {};
    for (const a of J.animations || []) {
      const ch = {}; let dur = 0;
      for (const c of a.channels) {
        if (c.target.path !== 'rotation') continue;
        const s = a.samplers[c.sampler], times = accessor(g, s.input), vals = accessor(g, s.output);
        dur = Math.max(dur, times[times.length - 1]); ch[c.target.node] = { times, vals };
      }
      clips[a.name] = { ch, dur: dur || 1 };
    }
    // parts
    const parts = [];
    for (const [ni, n] of J.nodes.entries()) {
      if (n.mesh == null) continue;
      for (const prim of J.meshes[n.mesh].primitives) {
        const mat = J.materials?.[prim.material] || {}, sf = surface(mat.name);
        const pos = accessor(g, prim.attributes.POSITION), nor = accessor(g, prim.attributes.NORMAL);
        const uv = prim.attributes.TEXCOORD_0 != null ? accessor(g, prim.attributes.TEXCOORD_0) : null;
        const jt = accessor(g, prim.attributes.JOINTS_0), wt = accessor(g, prim.attributes.WEIGHTS_0);
        const idx = accessor(g, prim.indices), count = pos.length / 3;
        const ti = mat.pbrMetallicRoughness?.baseColorTexture?.index;
        const image = ti != null ? await textureImage(g, imageSource(g, ti)) : null;
        const bc = mat.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1];
        parts.push({ node: ni, name: mat.name || n.name, sf, pos, nor, uv, jt, wt, idx: Uint32Array.from(idx), count, image, col: bc.slice(0, 3).map((c) => Math.pow(c, 1 / 2.2)) });
      }
    }
    // height of the rest pose, for scaling to the app's avatar height
    let minY = Infinity, maxY = -Infinity;
    for (const pt of parts) for (let k = 1; k < pt.pos.length; k += 3) { minY = Math.min(minY, pt.pos[k]); maxY = Math.max(maxY, pt.pos[k]); }
    return { nodes, order, joints, ibm, clips, parts, byName, height: maxY - minY, floor: minY };
  })();
  cache.set(id, p);
  p.catch(() => cache.delete(id));
  return p;
}

// bones each overlay clip owns
const MASK = {
  talk: ['upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'head'],
  phone: ['upperarm_r', 'lowerarm_r', 'hand_r', 'neck_01', 'head'],
  wave: ['upperarm_r', 'lowerarm_r', 'hand_r', 'head'],
};

function sampleInto(clip, time, node, out) {
  const c = clip?.ch[node]; if (!c) return false;
  const T = c.times, n = T.length; let t = ((time % clip.dur) + clip.dur) % clip.dur;
  let i = 0; while (i < n - 2 && T[i + 1] < t) i++;
  const span = T[i + 1] - T[i] || 1, f = Math.min(1, Math.max(0, (t - T[i]) / span));
  return qslerp(c.vals.subarray(i * 4, i * 4 + 4), c.vals.subarray(i * 4 + 4, i * 4 + 8), f, out);
}

/**
 * Wrap a procedural avatar with its realistic counterpart. Same interface as addAvatar(): pose(), groups, dim, hl.
 * The realistic one takes over as soon as it has loaded.
 */
export function realisticAvatar(R, id, tag, fallback, cfg = {}) {
  const st = { ready: false, groups: [], skin: null, data: null, phone: null };
  const api = {
    get groups() { return [...fallback.groups, ...st.groups]; },
    get realistic() { return st.ready; },
    pose(pos, yaw, o = {}) { if (st.ready) poseReal(pos, yaw, o); else fallback.pose(pos, yaw, o); },
    set dim(v) { fallback.dim = v; for (const g of st.groups) g.dim = v; },
    set hl(v) { fallback.hl = v; for (const g of st.groups) g.hl = v; },
  };
  if (!FILES[id] || typeof fetch === 'undefined') return api;
  loadCharacter(id).then((C) => {
    if (!R.gl || R.disposed) return;
    const k = AVATAR_HEIGHT / C.height;
    const parts = C.parts.map((pt) => {
      const m = new Mesh(), mat = mt(pt.sf.rough, 0, 0, pt.sf.kind);
      // hair takes the wardrobe's hair colour (the textures are a mid-grey brown, so the tint is lifted to match)
      const col = pt.sf.kind === 23 && cfg.hair ? [...hex(cfg.hair).slice(0, 3).map((c) => Math.min(1, c * 2.4)), 1] : [...pt.col, 1];
      for (let v = 0; v < pt.count; v++) m.vert([pt.pos[v * 3], pt.pos[v * 3 + 1], pt.pos[v * 3 + 2]], [pt.nor[v * 3], pt.nor[v * 3 + 1], pt.nor[v * 3 + 2]], col, mat, pt.uv ? [pt.uv[v * 2], pt.uv[v * 2 + 1]] : [-9, -9]);
      m.v = Float32Array.from(m.v); m.idx = pt.idx;
      const grp = R.addGroup(m, { pass: 'opaque', shadow: true, tag, dynamic: true });
      if (grp) { grp.tex = pt.image && R.texture ? R.texture(pt.image) : null; grp.cutout = !!pt.sf.cutout && !!grp.tex; }
      return { pt, grp, buf: m.v };
    }).filter((p) => p.grp);
    // a phone held in the right hand; its screen shows the world display atlas (the player's next mission)
    const ph = new Mesh(), w = 0.036 / k, h = 0.074 / k, d = 0.008 / k, dark = hex('#16181b'), mb = mt(0.3, 0, 0, 0);
    const P = (x, y, z) => [x, y, z];
    const quad = (a, b, c, e, n, colr, mat, uvs) => { const ids = [a, b, c, e].map((p, i) => ph.vert(p, n, colr, mat, uvs ? uvs[i] : [-9, -9])); ph.quad(ids[0], ids[1], ids[2], ids[3]); };
    quad(P(-w, -h, -d), P(w, -h, -d), P(w, h, -d), P(-w, h, -d), [0, 0, -1], dark, mb);
    for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
      const a = ax === 0 ? [sg * w, -h, -d] : [-w, sg * h, -d], b = ax === 0 ? [sg * w, h, -d] : [w, sg * h, -d];
      quad(a, b, [b[0], b[1], d], [a[0], a[1], d], ax === 0 ? [sg, 0, 0] : [0, sg, 0], dark, mb);
    }
    const bz = 0.86;
    quad(P(-w * bz, -h * 0.9, d * 1.02), P(w * bz, -h * 0.9, d * 1.02), P(w * bz, h * 0.9, d * 1.02), P(-w * bz, h * 0.9, d * 1.02), [0, 0, 1], hex('#ffffff'), mt(0.2, 0, 1.25, 30), [[0.75, 0], [1, 0], [1, 0.25], [0.75, 0.25]]);
    quad(P(-w, -h, d), P(-w * bz, -h, d), P(-w * bz, h, d), P(-w, h, d), [0, 0, 1], dark, mb);
    quad(P(w * bz, -h, d), P(w, -h, d), P(w, h, d), P(w * bz, h, d), [0, 0, 1], dark, mb);
    const phoneG = R.addGroup(ph, { pass: 'opaque', shadow: true, tag });
    st.phone = phoneG; if (phoneG) phoneG.hidden = true;
    st.groups = [...parts.map((p) => p.grp), phoneG].filter(Boolean);
    st.C = C; st.parts = parts; st.k = k;
    st.local = C.nodes.map((n) => ({ r: Float32Array.from(n.r) }));
    st.world = C.nodes.map(() => I4()); st.skinM = C.joints.map(() => I4());
    st.tmp = I4(); st.q = new Float32Array(4);
    st.jIdx = { hand: C.byName.hand_r, mid: C.byName.middle_01_r, head: C.byName.head };
    st.maskSets = Object.fromEntries(Object.entries(MASK).map(([c, list]) => [c, new Set(list.map((b) => C.byName[b]).filter((x) => x != null))]));
    st.lastKey = '';
    st.ready = true;
    for (const g of fallback.groups) g.hidden = true;
    fallback.groups.length = 0; // the stand-in is gone for good; dim/hl/only sets now see the realistic groups
  }).catch((e) => console.warn(`Realistic ${id} unavailable, keeping the stylised avatar:`, e.message || e));

  function poseReal(pos, yaw, { walk = 0, phase = 0, wave = 0, t = 0, talk = 0, scale = 1, phone = 0, skin = true } = {}) {
    if (!skin) return;   // not on screen: keep the last pose and save the CPU
    const { C, parts, k } = st, cl = C.clips, q = st.q;
    const idle = cl.idle, wk = cl.walk;
    const walkT = (((phase / (Math.PI * 2)) % 1) + 1) % 1 * (wk?.dur || 1);
    const talkW = Math.min(1, talk) * (1 - walk), phoneW = phone * (1 - walk * 0.5), waveW = wave;
    for (const ni of C.order) {
      const L = st.local[ni].r, n = C.nodes[ni];
      if (!sampleInto(idle, t, ni, L)) L.set(n.r);
      if (walk > 0.001 && sampleInto(wk, walkT, ni, q)) qslerp(L, q, walk, L);
      if (talkW > 0.001 && st.maskSets.talk.has(ni) && sampleInto(cl.talk, t, ni, q)) qslerp(L, q, talkW, L);
      if (phoneW > 0.001 && st.maskSets.phone.has(ni) && sampleInto(cl.phone, t, ni, q)) qslerp(L, q, phoneW, L);
      if (waveW > 0.001 && st.maskSets.wave.has(ni) && sampleInto(cl.wave, t * 1.4, ni, q)) qslerp(L, q, waveW, L);
      compose(n.t, L, n.s, st.tmp);
      if (n.parent >= 0) mul(st.world[n.parent], st.tmp, st.world[ni]); else st.world[ni].set(st.tmp);
    }
    // skin matrices
    for (let j = 0; j < C.joints.length; j++) mul(st.world[C.joints[j]], C.ibm.subarray(j * 16, j * 16 + 16), st.skinM[j]);
    const bob = ((1 - Math.cos(phase * 2)) * 0.004 * walk) * scale * AVATAR_HEIGHT;
    const s = k * scale, c = Math.cos(yaw), sn = Math.sin(yaw);
    // model: translate · rotateY(yaw) · scale, feet on the ground
    const model = new Float32Array([c * s, 0, -sn * s, 0, 0, s, 0, 0, sn * s, 0, c * s, 0, pos[0], pos[1] + bob - C.floor * s, pos[2], 1]);
    for (const p of parts) {
      p.grp.model = model;
      const { pos: P0, nor: N0, jt, wt, count } = p.pt, B = p.buf, S = st.skinM;
      for (let v = 0; v < count; v++) {
        const x = P0[v * 3], y = P0[v * 3 + 1], z = P0[v * 3 + 2], nx = N0[v * 3], ny = N0[v * 3 + 1], nz = N0[v * 3 + 2];
        let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0;
        for (let i = 0; i < 4; i++) {
          const w = wt[v * 4 + i]; if (w <= 0) continue;
          const m = S[jt[v * 4 + i]];
          px += w * (m[0] * x + m[4] * y + m[8] * z + m[12]); py += w * (m[1] * x + m[5] * y + m[9] * z + m[13]); pz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
          qx += w * (m[0] * nx + m[4] * ny + m[8] * nz); qy += w * (m[1] * nx + m[5] * ny + m[9] * nz); qz += w * (m[2] * nx + m[6] * ny + m[10] * nz);
        }
        const o = v * 16, L = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1;
        B[o] = px; B[o + 1] = py; B[o + 2] = pz; B[o + 3] = qx / L; B[o + 4] = qy / L; B[o + 5] = qz / L;
      }
      R.updateGroup(p.grp, B);
    }
    // the phone: in the right palm, its screen turned towards the face
    if (st.phone) {
      st.phone.hidden = phone < 0.05;
      if (!st.phone.hidden) {
        const W = st.world, hp = W[st.jIdx.hand], mp = W[st.jIdx.mid], hd = W[st.jIdx.head];
        const at = (m) => [m[12], m[13], m[14]], H = at(hp), Mi = at(mp), Hd = at(hd);
        const up = norm(sub(Mi, H)), toFace = norm(sub(Hd, H)), x = norm(cross(up, toFace)), z = cross(x, up);
        const ctr = [H[0] + up[0] * 0.05 / k + z[0] * 0.02 / k, H[1] + up[1] * 0.05 / k + z[1] * 0.02 / k, H[2] + up[2] * 0.05 / k + z[2] * 0.02 / k];
        const local = new Float32Array([x[0], x[1], x[2], 0, up[0], up[1], up[2], 0, z[0], z[1], z[2], 0, ctr[0], ctr[1], ctr[2], 1]);
        st.phone.model = mul(model, local, new Float32Array(16));
      }
    }
  }
  return api;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const L = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
