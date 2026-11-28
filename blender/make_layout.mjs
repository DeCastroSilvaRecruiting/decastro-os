// Writes assets/models/world-layout.json: the app's key world positions, so the Blender add-on can drop
// matching markers into your scene and you model in the right place. Run: node blender/make_layout.mjs
import { writeFileSync } from 'node:fs';
import * as T from '../assets/js/farm-scene.js';
import { BRIDGE_END, ISLAND_DIST } from '../assets/js/world-islands.js';
const round = (p) => p.map((v) => Math.round(v * 1000) / 1000);
const markers = [];
for (const st of T.FLOW) markers.push({ name: `stage-${st}`, label: `${T.STAGE_NAME[st] || st} (${st})`, pos: round(T.stageCenter(st)), kind: 'stage' });
markers.push({ name: 'vault', label: 'Seed store / vault', pos: round(T.VAULT_C), kind: 'building' });
for (const d of T.ALL_DEFS) markers.push({ name: `module-${d.k}`, label: d.name || d.label || d.k, pos: round(T.polar(d.deg, d.r)), kind: 'module' });
const layout = { version: 1, units: 'metres (1 app unit = 1 Blender metre); app Y-up = Blender Z-up', origin: 'farmhouse at 0,0,0', islandDistance: ISLAND_DIST ?? null, bridgeEnd: BRIDGE_END ?? null, markers };
writeFileSync(new URL('../assets/models/world-layout.json', import.meta.url), JSON.stringify(layout, null, 2) + '\n');
console.log(`world-layout.json: ${markers.length} markers`);
