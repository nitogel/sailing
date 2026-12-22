// node harbour.test.mjs: the small boats stay in water and clear of the harbour's walls and each other; walkers stay on their lanes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapHeight } from './map.js';
import { ROUTES, buildRoute, LANES, laneAt, laneLength } from './harbourpaths.js';

// marina.js needs three, but its layout part (dredging, walls, pontoons) is pure: run just that
const src = readFileSync(new URL('./marina.js', import.meta.url), 'utf8');
const layout = src.slice(src.indexOf('const KN '), src.indexOf('// ---------------------------------------------------------------- scene part')).replace(/^export /gm, '');
const { marinaGround, inMarinaZone, obst } = new Function('bayCalm', layout + 'return { marinaGround, inMarinaZone, obst };')(() => 1);

const routes = ROUTES.map(buildRoute), o = {}, p = {};
for (const [k, r] of routes.entries()) {
  for (let t = 0; t < r.total; t += 0.5) {
    r.at(t, o);
    for (const b of obst) assert(Math.max(b.x0 - o.x, o.x - b.x1, b.z0 - o.z, o.z - b.z1) > 1.3, `route ${k} hits a wall or pontoon at ${o.x.toFixed(1)}, ${o.z.toFixed(1)}`);
    // groundHeight = the map bent by up to 6.5 m, then the harbour's dredging: check that whole neighbourhood
    for (const dx of [-7, 0, 7]) for (const dz of [-7, 0, 7]) { const h = inMarinaZone(o.x, o.z) ? marinaGround(o.x, o.z, mapHeight(o.x + dx, o.z + dz)) : mapHeight(o.x + dx, o.z + dz);
      assert(h < -1.2, `route ${k} aground at ${o.x.toFixed(0)}, ${o.z.toFixed(0)} (${h.toFixed(1)})`); }
    r.at(t + 0.5, p); assert(Math.hypot(p.x - o.x, p.z - o.z) < 4, `route ${k} jumps at t=${t}`);
  }
}
for (let t = 0; t < 1440; t += 1) for (let i = 0; i < routes.length; i++) for (let j = i + 1; j < routes.length; j++) {
  routes[i].at(t, o); routes[j].at(t, p); assert(Math.hypot(p.x - o.x, p.z - o.z) > 4, `boats ${i} and ${j} overlap at t=${t}: ${o.x.toFixed(0)}, ${o.z.toFixed(0)}`);
}
// furniture and buildings on the promenade [x0, z0, x1, z1]
const solid = [[446, -386, 449, -382], [442.2, -387.7, 443.8, -386.3], [442.2, -381.7, 443.8, -380.3], [453.52, -396.7, 453.68, -396.5], [456, -509, 470, -466], [455, -412.5, 470, -397.5]];
for (let z = -496; z <= -356; z += 14) solid.push([446.5, z - 0.2, 446.9, z + 0.2]);
for (let z = -489; z < -352; z += 14) solid.push([444.35, z - 0.9, 444.85, z + 0.9]);
for (let z = -492; z < -350; z += 14) solid.push([445.35, z + 2.45, 447.45, z + 4.55]);
for (const l of LANES) for (let d = 0; d < laneLength(l); d += 0.2) for (const side of l.pairs ? [-0.25, 0.25] : [0]) {
  laneAt(l, d, side, o); for (const b of solid) assert(Math.max(b[0] - o.x, o.x - b[2], b[1] - o.z, o.z - b[3]) > 0.15, `walker in furniture at ${o.x.toFixed(2)}, ${o.z.toFixed(2)}`);
  laneAt(l, d + 0.2, side, p); assert(Math.hypot(p.x - o.x, p.z - o.z) < 0.45, 'walker jumps');
}
console.log('harbour ok');
