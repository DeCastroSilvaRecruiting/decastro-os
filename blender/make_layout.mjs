// Writes assets/models/world-layout.json: the app's key world positions, so the Blender add-on can drop
// matching markers into your scene and you model in the right place. Run: node blender/make_layout.mjs
import { writeFileSync } from 'node:fs';
import * as T from '../assets/js/farm-scene.js';
import { BRIDGE_END, ISLAND_DIST } from '../assets/js/world-islands.js';
const round = (p) => p.map((v) => Math.round(v * 1000) / 1000);
const markers = [];
for (const st of T.FLOW) markers.push({ name: `stage-${st}`, label: `${T.STAGE_NAME[st] || st} (${st})`, pos: round(T.stageCenter(st)), kind: 'stage' });
markers.push({ name: 'vault', label: 'Seed store / vault', pos: round(T.VAULT_C), kind: 'building' });
for (const d of T.ALL_DEFS) markers.push({ name: `module-${d.k}`, label: d.label || d.k, pos: round(T.polar(d.deg, d.r)), kind: 'module', group: d.group, deg: d.deg,
  // the app turns each building to face this way (radians about the vertical): front = +z rotated by this angle
  turn: Math.round((Math.atan2(T.polar(d.deg, d.r)[0], T.polar(d.deg, d.r)[2]) + (d.group === 'operations' ? Math.PI : 0)) * 10000) / 10000 });
markers.push({ name: 'farmhouse', label: 'Farmhouse (front faces +z)', pos: [0, 0, 2.55], kind: 'building' });
markers.push({ name: 'pond', label: 'Pond', pos: [-10, 0, 3.5], kind: 'water', radii: [2.5, 1.6] });
markers.push({ name: 'greenhouse', label: 'Greenhouse', pos: [-3.8, 0, 2.4], kind: 'building' });
for (const [i, deg] of [96, 136, 176, 216, 256, 292].entries()) markers.push({ name: `island-${i + 1}`, label: `Venture island ${i + 1}`, pos: round(T.polar(deg, ISLAND_DIST)), kind: 'island', deg, radius: 4.1 });
const layout = { version: 1, units: 'metres (1 app unit = 1 Blender metre); app Y-up = Blender Z-up', origin: 'estate centre at 0,0,0', rings: { modules: 5.7, lane: 7.62, operations: 7.5 }, islandDistance: ISLAND_DIST ?? null, bridgeEnd: BRIDGE_END ?? null, markers };
writeFileSync(new URL('../assets/models/world-layout.json', import.meta.url), JSON.stringify(layout, null, 2) + '\n');
console.log(`world-layout.json: ${markers.length} markers`);
