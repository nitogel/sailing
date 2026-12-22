// node harbour.test.mjs: the small boats stay in water and clear of the harbour's walls and each other; walkers stay on their lanes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapHeight } from './map.js';
import { ROUTES, buildRoute, giveWay, giveWayState, LANES, laneAt, laneLength } from './harbourpaths.js';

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
// giving way: you lie still across a route, or sail across it
const ground = (x, z) => inMarinaZone(x, z) ? marinaGround(x, z, mapHeight(x, z)) : mapHeight(x, z);
const dt = 1 / 60;
for (const [loa, beam] of [[10, 3.2], [14, 4.5], [39.6, 6]]) for (const k of [1, 2, 3, 4]) for (const kind of ['still', 'crossing']) {
  const r = routes[k], gapMin = loa / 2 + 6;
  let t0 = 0; for (; t0 < r.total; t0 += 1) { r.at(t0, o); r.at(t0 + 45, p); if (!inMarinaZone(p.x, p.z) && !inMarinaZone(o.x, o.z) && o.v > 1 && p.v > 1) break; }
  assert(t0 < r.total, 'no open water on route ' + k);
  const meet = { ...r.at(t0 + 45, p) }, ux = Math.cos(meet.h), uz = Math.sin(meet.h), v = kind === 'still' ? 0 : 3, s = giveWayState();
  let least = Infinity, shoved = 0, was = null, side = 0, flips = 0;
  for (let t = 0; t < 150; t += dt) {
    const d = v * (t - 45), me = { x: meet.x + ux * d, z: meet.z + uz * d, h: kind === 'still' ? meet.h + Math.PI / 2 : Math.atan2(ux, -uz), loa, beam };
    giveWay(s, r, t0 + t, dt, me, 3, ground, inMarinaZone);
    least = Math.min(least, Math.hypot(s.x - me.x, s.z - me.z));
    if (was) shoved = Math.max(shoved, Math.hypot(s.x - was.x, s.z - was.z) - Math.max(s.o.v, was.v) * dt);
    was = { x: s.x, z: s.z, v: s.o.v };
    if (s.side && side && s.side !== side) flips++; side = s.side;   // one side until clear (one rethink allowed, when stopped)
    assert(ground(s.x, s.z) < -1.2, `boat ${k} ${kind} (loa ${loa}): over land at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`);
  }
  assert(least > gapMin - 1, `boat ${k} ${kind} (loa ${loa}): passes ${least.toFixed(1)} m off`);
  assert(shoved < 0.05, `boat ${k} ${kind} (loa ${loa}): jumps ${shoved.toFixed(2)} m in a frame`);
  assert(flips <= 1, `boat ${k} ${kind} (loa ${loa}): changes side`);
  assert(Math.hypot(s.ox, s.oz) < 0.5 && s.lag < 60, `boat ${k} ${kind} (loa ${loa}): does not get back (${Math.hypot(s.ox, s.oz).toFixed(1)} m, ${s.lag.toFixed(0)} s late)`);
}
console.log('harbour ok');
