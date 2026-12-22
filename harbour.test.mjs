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
// direction reversals of a heading: it has swung one way and now comes 5 degrees back
const swings = () => { let h = null, a = 0, ext = 0, way = 0; const c = { n: 0, see(x) {
  if (h !== null) a += Math.atan2(Math.sin(x - h), Math.cos(x - h)) * 180 / Math.PI; h = x;
  if (!way) { if (Math.abs(a - ext) > 5) { way = Math.sign(a - ext); ext = a; } } else if ((a - ext) * way > 0) ext = a; else if ((ext - a) * way > 5) { c.n++; way = -way; ext = a; }
} }; return c; };
// you lie still across a route, or sail across it at any angle and speed
const cases = [];
for (const [loa, beam] of [[10, 3.2], [14, 4.5], [39.6, 6]]) for (const k of [1, 2, 3, 4]) cases.push({ loa, beam, k, v: 0, angle: 90 });
for (const [loa, beam] of [[14, 4.5], [39.6, 6]]) for (const k of [3, 4]) for (const v of [1.5, 3, 5]) for (const angle of [0, 30, 90, 135, 180, -45, -90]) cases.push({ loa, beam, k, v, angle });
let wags = 0;
for (const { loa, beam, k, v, angle } of cases) {
  const r = routes[k], gapMin = loa / 2 + 6, name = `boat ${k}, you ${loa} m at ${v} m/s, ${angle} deg`;
  let t0 = 0; for (; t0 < r.total; t0 += 1) { r.at(t0, o); r.at(t0 + 45, p); if (!inMarinaZone(p.x, p.z) && !inMarinaZone(o.x, o.z) && o.v > 1 && p.v > 1) break; }
  assert(t0 < r.total, 'no open water on route ' + k);
  const meet = { ...r.at(t0 + 45, p) }, h = v ? meet.h + angle * Math.PI / 180 : meet.h + Math.PI / 2, ux = Math.sin(h), uz = -Math.cos(h), s = giveWayState(), route = {};
  let least = Infinity, shoved = 0, was = null, side = 0, flips = 0, bow = swings(), line = swings(), fastest = 0, off = 0, apart = false;
  for (let t = 0; t < 180; t += dt) {
    const d = v * (t - 45), me = { x: meet.x + ux * d, z: meet.z + uz * d, h, loa, beam };
    if (v && t > 45 && ground(me.x, me.z) > -1.5) break;   // you have run aground: the encounter is over
    giveWay(s, r, t0 + t, dt, me, 3, ground, inMarinaZone);
    apart ||= Math.hypot(s.x - me.x, s.z - me.z) > gapMin + 2; if (apart) least = Math.min(least, Math.hypot(s.x - me.x, s.z - me.z));   // (a few start on top of you)
    off = Math.max(off, Math.hypot(s.ox, s.oz));
    if (was) {
      shoved = Math.max(shoved, Math.hypot(s.x - was.x, s.z - was.z) - Math.max(s.o.v, was.v) * dt);
      const turn = Math.atan2(Math.sin(s.h - was.h), Math.cos(s.h - was.h)) / dt, own = Math.atan2(Math.sin(s.o.h - was.route), Math.cos(s.o.h - was.route)) / dt;
      fastest = Math.max(fastest, (Math.abs(turn) - Math.max(0, Math.abs(own) - 0.44)) * 180 / Math.PI);
      // while she is off her route: how often the bow swings back, and how often the route itself does
      bow.see(s.bend);
    }
    was = { x: s.x, z: s.z, v: s.o.v, h: s.h, route: s.o.h };
    if (s.side && side && s.side !== side) flips++; side = s.side;   // one side until clear (one rethink allowed, when stopped)
    assert(ground(s.x, s.z) < -1.2, `${name}: over land at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`);
  }
  if (process.env.V) console.log(name, 'gap', least.toFixed(1), 'jump', shoved.toFixed(3), 'turns', bow.n - line.n, 'deg/s', fastest.toFixed(0), 'off', off.toFixed(0), 'late', s.lag.toFixed(0), 'left', Math.hypot(s.ox, s.oz).toFixed(1), flips);
  else {
    // known limits: a 39.6 m yacht at 10 kn closing fast is on the boat before she can get clear; lying still on the taxi's U-turn she waits
    assert(least > (loa > 30 && v === 5 && angle === -45 ? 5 : gapMin - 1.5), `${name}: passes ${least.toFixed(1)} m off`);
    assert(shoved < 0.05, `${name}: jumps ${shoved.toFixed(2)} m in a frame`);
    assert(fastest < 25.5, `${name}: bow swings ${fastest.toFixed(0)} deg/s`);
    // aim: 2 (out and straighten, back and straighten). On a bending route she often makes the step in two goes: 4, at worst 10.
    assert(bow.n <= 10, `${name}: bow wags (${bow.n} reversals)`); if (bow.n > 4) wags++;
    assert(flips <= 1, `${name}: changes side`);
    assert(off < 100, `${name}: pushed ${off.toFixed(0)} m off the route`);
    assert(v || (loa > 30 && k === 1) || (Math.hypot(s.ox, s.oz) < 0.5 && s.lag < 60), `${name}: does not get back (${Math.hypot(s.ox, s.oz).toFixed(1)} m, ${s.lag.toFixed(0)} s late)`);
  }
}
assert(wags <= 8, `${wags} encounters with more than 4 reversals of the bow`);
// a boat lying at her stop stays put when you sail at her: with no way on she could only slide sideways
for (const r of routes) {
  let t0 = 0; for (; t0 < r.total; t0++) { r.at(t0, o); r.at(t0 + 60, p); if (o.v === 0 && p.v === 0) break; }
  if (t0 === r.total || inMarinaZone(o.x, o.z)) continue;
  const at = { ...o }, s = giveWayState(); let moved = 0;
  for (let t = 0; t < 60; t += dt) { giveWay(s, r, t0 + t, dt, { x: at.x + 4 * (t - 30), z: at.z, h: Math.PI / 2, loa: 14, beam: 4.5 }, 3, ground, inMarinaZone); moved = Math.max(moved, Math.hypot(s.x - at.x, s.z - at.z)); }
  assert(moved < 0.1, `a resting boat slides ${moved.toFixed(1)} m`);
}
console.log('harbour ok');
