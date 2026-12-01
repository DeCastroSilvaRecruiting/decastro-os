// models.js — the Blender bridge, app side.
// Loads .glb files exported from Blender (via blender/decastro_bridge.py) into the custom WebGL renderer.
// assets/models/manifest.json lists each model and where it sits in the world:
//   { "version": 1, "models": [ { "name": "farmhouse", "file": "farmhouse.glb", "pos": [x,y,z], "rotY": deg, "scale": 1,
//       "pass": "opaque" | "glass", "shadow": true, "hide": false,
//       "hides": ["terrain", "planting", "pond", "hills"],   built-in farm parts this model stands in for
//       "replaces": "module-treasury" | "vault" | "stage-Idea",
//       "island": "farm" | "atelier" | "course" | "port" | "generic" } ] }   an island model: pos/rotY are relative to the
//   island centre with +z facing the estate, and a copy stands on every island of that theme, wherever it sits.   a built-in building it replaces: the original is hidden
//   and the model takes over its highlights, so it still lights up when selected.
// Positions are app world units (1 unit = 1 Blender metre; Blender's Z-up is converted to the app's Y-up on export).
// Colours come from each material's base colour, vertex colours, or the base-colour texture sampled per vertex,
// so models keep the app's flat-shaded, painted look. Roughness, metallic and emission carry over.
import { Mesh, mt } from './gl.js';
import { FLOW } from './tower-scene.js';

const toSRGB = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

/** Parse a GLB container → { json, bin }. */
export function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a .glb file');
  let off = 12, json = null, bin = null;
  while (off < dv.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const chunk = buf.slice(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin };
}

export function accessor(g, i) {
  const a = g.json.accessors[i], bv = g.json.bufferViews[a.bufferView ?? -1];
  const n = SIZE[a.type], T = COMP[a.componentType];
  const out = new Float32Array(a.count * n);
  if (!bv) return out; // sparse/empty accessors read as zeros
  const stride = bv.byteStride || n * T.BYTES_PER_ELEMENT, base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(g.bin), get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  const norm = a.normalized ? NORM[a.componentType] : 0;
  for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) {
    let v = dv[get](base + k * stride + j * T.BYTES_PER_ELEMENT, true);
    if (norm) v = Math.max(v / norm, -1);
    out[k * n + j] = v;
  }
  return out;
}

// ---- 4x4 column-major maths for node transforms
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q, xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [(1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0, 2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0, 2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
}
const nodeMatrix = (n) => (n.matrix ? n.matrix.slice() : trs(n.translation, n.rotation, n.scale));
const xp = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
function xn(m, n) { // normal: inverse-transpose of the 3x3 (via cofactors), then normalise
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const r = [(e * i - f * h) * n[0] + (c * h - b * i) * n[1] + (b * f - c * e) * n[2], (f * g - d * i) * n[0] + (a * i - c * g) * n[1] + (c * d - a * f) * n[2], (d * h - e * g) * n[0] + (b * g - a * h) * n[1] + (a * e - b * d) * n[2]];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const L = Math.hypot(...r) || 1, sg = det < 0 ? -1 : 1; return [(r[0] / L) * sg, (r[1] / L) * sg, (r[2] / L) * sg];
}

/** Decode the base-colour textures of a glTF into pixel samplers (sRGB 0..1). Browser only. */
async function textureSamplers(g) {
  const out = {};
  if (typeof createImageBitmap === 'undefined' || !g.json.textures) return out;
  await Promise.all(g.json.textures.map(async (t, ti) => {
    const im = g.json.images?.[imageSource(g, ti)]; if (!im || im.bufferView == null) return;
    const bv = g.json.bufferViews[im.bufferView];
    try {
      const bmp = await createImageBitmap(new Blob([g.bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: im.mimeType || 'image/png' }));
      const W = Math.min(bmp.width, 1024), H = Math.min(bmp.height, 1024);
      const cv = new OffscreenCanvas(W, H), cx = cv.getContext('2d'); cx.drawImage(bmp, 0, 0, W, H);
      const px = cx.getImageData(0, 0, W, H).data;
      out[ti] = (u, v) => { const x = Math.min(W - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * W))), y = Math.min(H - 1, Math.max(0, Math.floor((((v % 1) + 1) % 1) * H))); const k = (y * W + x) * 4; return [px[k] / 255, px[k + 1] / 255, px[k + 2] / 255, px[k + 3] / 255]; };
    } catch { /* keep the flat base colour */ }
  }));
  return out;
}

/** The image behind a glTF texture, decoded at full size (up to 2048), for the GPU. Browser only. */
export const imageSource = (g, ti) => { const t = g.json.textures?.[ti]; return t ? t.source ?? t.extensions?.EXT_texture_webp?.source ?? t.extensions?.KHR_texture_basisu?.source : undefined; };
export async function textureImage(g, src) {
  const im = src != null ? g.json.images?.[src] : null;
  if (!im || im.bufferView == null || typeof createImageBitmap === 'undefined') return null;
  const bv = g.json.bufferViews[im.bufferView];
  try {
    const bmp = await createImageBitmap(new Blob([g.bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: im.mimeType || 'image/png' }), { colorSpaceConversion: 'none' });
    if (bmp.width <= 2048 && bmp.height <= 2048) return bmp;
    const k = 2048 / Math.max(bmp.width, bmp.height), cv = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); return cv;
  } catch { return null; }
}

/**
 * glTF → app Mesh (one mesh per pass). Returns { opaque: Mesh, glass: Mesh, bounds, image }.
 * Baked models carry one base-colour texture (an atlas): it goes to the GPU as `image` and is sampled per pixel.
 * Any other textures are sampled per vertex, as before.
 */
export async function gltfToMeshes(g, { extraMatrix = I4() } = {}) {
  const samplers = await textureSamplers(g);
  // Blender writes one texture per material even when they all share one atlas image, so count images, not textures.
  const texUse = new Map();
  for (const m of g.json.meshes || []) for (const p of m.primitives) { const ti = g.json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture?.index; const src = ti != null ? imageSource(g, ti) : undefined; if (src != null) texUse.set(src, (texUse.get(src) || 0) + 1); }
  const atlasSource = [...texUse.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const image = atlasSource != null ? await textureImage(g, atlasSource) : null;
  const opaque = new Mesh(), glass = new Mesh(), foliage = new Mesh();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const scene = g.json.scenes?.[g.json.scene ?? 0] || { nodes: (g.json.nodes || []).map((_, i) => i) };
  const visit = (ni, parent) => {
    const n = g.json.nodes[ni], m = mul(parent, nodeMatrix(n));
    if (n.mesh != null) for (const p of g.json.meshes[n.mesh].primitives) addPrimitive(p, m);
    for (const c of n.children || []) visit(c, m);
  };
  const addPrimitive = (p, m) => {
    if (p.mode != null && p.mode !== 4) return; // triangles only
    const mat = p.material != null ? g.json.materials[p.material] : {};
    const pbr = mat.pbrMetallicRoughness || {};
    const bc = pbr.baseColorFactor || [1, 1, 1, 1];
    const emis = mat.emissiveFactor ? Math.max(...mat.emissiveFactor) * (mat.extensions?.KHR_materials_emissive_strength?.emissive_strength || 1) : 0;
    const rough = pbr.roughnessFactor ?? 1, metal = pbr.metallicFactor ?? (pbr.roughnessFactor === undefined ? 0 : 1);
    const blend = mat.alphaMode === 'BLEND' || bc[3] < 0.99;
    const kindOf = surfaceKind(mat.name), target = blend ? glass : kindOf === 7 ? foliage : opaque;
    const pos = accessor(g, p.attributes.POSITION), count = pos.length / 3;
    const nor = p.attributes.NORMAL != null ? accessor(g, p.attributes.NORMAL) : null;
    const uv = p.attributes.TEXCOORD_0 != null ? accessor(g, p.attributes.TEXCOORD_0) : null;
    const colA = p.attributes.COLOR_0 != null ? g.json.accessors[p.attributes.COLOR_0] : null, col = colA ? accessor(g, p.attributes.COLOR_0) : null, cn = colA ? SIZE[colA.type] : 0;
    const onGPU = !!image && pbr.baseColorTexture && imageSource(g, pbr.baseColorTexture.index) === atlasSource && !!uv;
    const tex = pbr.baseColorTexture && !onGPU ? samplers[pbr.baseColorTexture.index] : null;
    const UV = (k) => (onGPU ? [uv[k * 2], uv[k * 2 + 1]] : image ? [-9, -9] : uv ? [uv[k * 2], uv[k * 2 + 1]] : [0, 0]);
    const idx = p.indices != null ? accessor(g, p.indices) : Float32Array.from({ length: count }, (_, i) => i);
    const matv = mt(Math.min(1, Math.max(0.04, rough)), Math.min(1, metal), Math.min(1.5, emis), surfaceKind(mat.name));
    const base = target.n, flat = !nor;
    const P = (k) => xp(m, [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]);
    const colour = (k) => {
      let c = [bc[0], bc[1], bc[2], bc[3]].map((x, i) => (i < 3 ? toSRGB(x) : x));
      if (col) c = c.map((x, i) => (i < 3 ? x * toSRGB(col[k * cn + i]) : cn === 4 ? x * col[k * cn + 3] : x));
      if (tex && uv) { const t = tex(uv[k * 2], uv[k * 2 + 1]); c = [c[0] * t[0], c[1] * t[1], c[2] * t[2], c[3] * t[3]]; }
      return c;
    };
    if (flat) { // no normals: emit one face normal per triangle
      for (let t = 0; t < idx.length; t += 3) {
        const a = P(idx[t]), b = P(idx[t + 1]), c = P(idx[t + 2]);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const L = Math.hypot(...nn) || 1; nn = nn.map((x) => x / L);
        const ids = [idx[t], idx[t + 1], idx[t + 2]].map((k, j) => target.vert([a, b, c][j], nn, colour(k), matv, UV(k)));
        target.tri(...ids); [a, b, c].forEach((q) => q.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
      }
      return;
    }
    for (let k = 0; k < count; k++) {
      const q = P(k); q.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); });
      target.vert(q, xn(m, [nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]]), colour(k), matv, UV(k));
    }
    for (let t = 0; t < idx.length; t += 3) target.tri(base + idx[t], base + idx[t + 1], base + idx[t + 2]);
  };
  for (const ni of scene.nodes || []) visit(ni, extraMatrix);
  return { opaque, glass, foliage, bounds: { min, max }, image };
}

/** Blender material names (DC plaster, DC thatch, …) select the app's matching surface shading. */
const SURFACES = [[/leafcard|leaf card/i, 7], [/plaster|whitewash/i, 18], [/thatch/i, 32], [/timber|wood|bark/i, 17], [/paving|gravel/i, 20], [/stone/i, 2], [/leaves|foliage/i, 22], [/meadow|terrain/i, 33], [/water/i, 4], [/lamp|lantern/i, 27], [/glass|glazing/i, 26], [/tile/i, 19], [/fabric|linen/i, 16]];
export function surfaceKind(name) { if (!name) return 0; for (const [re, k] of SURFACES) if (re.test(name)) return k; return 0; }

/** Placement from a manifest entry: translate · rotateY(deg) · uniform scale. */
export function placement(e) {
  const a = ((e.rotY || 0) * Math.PI) / 180, s = e.scale ?? 1, c = Math.cos(a) * s, n = Math.sin(a) * s, p = e.pos || [0, 0, 0];
  return [c, 0, -n, 0, 0, s, 0, 0, n, 0, c, 0, p[0], p[1], p[2], 1];
}

let manifestCache = null;
export async function loadManifest(bust = false) {
  if (manifestCache && !bust) return manifestCache;
  try { const r = await fetch(`assets/models/manifest.json${bust ? `?t=${Date.now()}` : ''}`, { cache: bust ? 'no-store' : 'no-cache' }); manifestCache = r.ok ? await r.json() : { models: [] }; }
  catch { manifestCache = { models: [] }; }
  return manifestCache;
}

/** The built-in group list a "replaces" name points at (mutated in place so the scene's references stay valid). */
function targetList(reg, name) {
  if (!reg || !name) return null;
  if (name === 'vault' || name === 'farmhouse') return reg.vault;
  if (name.startsWith('module-')) return reg.modules?.[name.slice(7)] || null;
  if (name.startsWith('stage-')) { const i = FLOW.indexOf(name.slice(6)); return i >= 0 ? reg.floors?.[i] : null; }
  return null;
}

/** Add every manifest model to the renderer under the tag "model". Returns a report per model. Never throws. */
/** Matrix placing an island model on one island: island centre, +z turned to face the estate, then its own placement. */
function islandMatrix(sl, e) {
  const th = Math.atan2(-Math.cos(sl.a), -Math.sin(sl.a)), c = Math.cos(th), n = Math.sin(th);
  const base = [c, 0, -n, 0, 0, 1, 0, 0, n, 0, c, 0, sl.c[0], 0, sl.c[2], 1], m = placement(e), o = new Array(16);
  for (let col = 0; col < 4; col++) for (let r = 0; r < 4; r++) { let t = 0; for (let k = 0; k < 4; k++) t += base[k * 4 + r] * m[col * 4 + k]; o[col * 4 + r] = t; }
  return o;
}

export async function addModels(R, { bust = false, reg = null, islands = [], progress = null } = {}) {
  const man = await loadManifest(bust), report = [];
  R.removeTag('model');
  const hides = new Set(), takeovers = [], list = man.models || [];
  // Download every model at once; build them in manifest order as they arrive.
  const fetches = list.map((e) => (e.hide ? null : fetch(`assets/models/${e.file}${bust ? `?t=${Date.now()}` : ''}`, { cache: bust ? 'no-store' : 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).catch((err) => err)));
  let done = 0;
  for (const [idx, e] of list.entries()) {
    progress?.(done, list.length);
    if (e.hide) { report.push({ name: e.name, ok: true, hidden: true }); done++; continue; }
    try {
      const buf = await fetches[idx]; done++;
      if (buf instanceof Error) throw buf;
      const g = parseGLB(buf);
      const spots = e.island ? (islands || []).filter((sl) => sl.theme === e.island) : [null];
      const gs = [];
      let verts = 0, bounds = null;
      for (const sl of spots) {
        const res = await gltfToMeshes(g, { extraMatrix: sl ? islandMatrix(sl, e) : placement(e) });
        const center = res.bounds.min.map((v, i) => (v + res.bounds.max[i]) / 2);
        const tex = res.image && R.texture ? R.texture(res.image) : null;
        const go = R.addGroup(res.opaque, { pass: e.pass || 'opaque', shadow: e.shadow !== false, tag: 'model', center }); if (go) go.tex = tex; gs.push(go);
        if (!res.glass.empty) { const gg = R.addGroup(res.glass, { pass: 'glass', tag: 'model', center }); if (gg) gg.tex = tex; gs.push(gg); }
        if (!res.foliage.empty) { const gf = R.addGroup(res.foliage, { pass: 'foliage', shadow: e.shadow !== false, tag: 'model', center }); if (gf) gf.tex = tex; gs.push(gf); }
        verts += res.opaque.n + res.glass.n + res.foliage.n; bounds = res.bounds;
      }
      if (e.island && spots.length) hides.add(`island-${e.island}`);
      const opaque = { n: verts }, glass = { n: 0 };
      (e.hides || []).forEach((h) => hides.add(h));
      if (e.replaces) takeovers.push({ name: e.replaces, groups: gs.filter(Boolean) });
      if (e.island && !spots.length) { report.push({ name: e.name, ok: true, waiting: `no ${e.island} island yet` }); continue; }
      report.push({ name: e.name, ok: true, verts: opaque.n + glass.n, bounds });
    } catch (err) { report.push({ name: e.name, ok: false, error: String(err.message || err) }); }
  }
  // Built-in parts stood in for by a model that loaded are hidden (also any rebuilt later, e.g. the hills on level-up).
  progress?.(list.length, list.length);
  R.hiddenParts = hides;
  for (const g of R.groups) if (g.part) g.hidden = hides.has(g.part);
  const cleared = new Set();
  for (const t of takeovers) {
    const list = targetList(reg, t.name); if (!list) continue;
    if (!cleared.has(list)) { for (const g of list) if (g.tag !== 'model') g.hidden = true; for (let i = list.length - 1; i >= 0; i--) if (list[i].tag === 'model' || list[i].hidden) list.splice(i, 1); cleared.add(list); }
    list.push(...t.groups);
  }
  return report;
}
