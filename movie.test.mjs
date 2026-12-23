// node movie.test.mjs
import assert from 'node:assert/strict';
import { createMovie, IDLE, SHOTS } from './movie.js';

const LOA = 10, D = 0.1, boat = (h = 0, v = 0) => ({ x: 0, z: 0, h, vx: Math.sin(h) * v, vz: -Math.cos(h) * v });
const make = (o = {}) => createMovie({ loa: LOA, busy: () => false, blocked: () => 0, ...o });
const run = (m, b, sec, each = () => {}) => { let p = null; for (let i = 0; i < Math.round(sec / D); i++) { b.x += b.vx * D; b.z += b.vz * D; p = m.update(D, b); each(p); } return p; };

{ // starts after IDLE seconds without input, ends with the first one, and the wait starts over
  const m = make(), b = boat();
  assert.equal(run(m, b, IDLE - 1), null, 'not yet'); assert.equal(m.touch(), false);
  assert.equal(run(m, b, IDLE - 1), null, 'an input starts the wait over');
  assert.ok(run(m, b, 2) && m.on, 'on'); assert.equal(m.shot, 0, 'the flight round her comes first');
  assert.equal(m.touch(), true, 'the input that ends it knows'); assert.ok(!m.on && run(m, b, IDLE - 1) === null);
}
{ // a race or a dialog: not now, and one that comes up ends it
  let busy = true; const m = make({ busy: () => busy }), b = boat();
  assert.equal(run(m, b, 3 * IDLE), null); busy = false; assert.ok(run(m, b, IDLE + 1)); busy = true; assert.equal(run(m, b, D), null); assert.ok(!m.on);
}
{ // half an hour under way: every shot comes up, never twice in a row, the camera keeps off the boat and moves smoothly between the cuts
  const m = make(), b = boat(1, 4), seen = new Set(); let last = -1, px, pz, cuts = 0;
  run(m, b, 1800, p => {
    if (!p) return;
    const x = p.x - b.x, z = p.z - b.z, r = Math.hypot(x, z, p.y);
    assert.ok(r > 0.7 * LOA && r < 8 * LOA && p.y > 0, `shot ${m.shot}: ${r.toFixed(1)} m off`);
    if (p.cut) { assert.notEqual(m.shot, last); last = m.shot; seen.add(last); cuts++; } else assert.ok(Math.hypot(x - px, z - pz) < 1, 'smooth');
    px = x; pz = z;
  });
  assert.equal(seen.size, SHOTS.length); assert.ok(cuts > 100);
}
{ // az counts from the bow: heading east (90 deg), the low bow shot is east of her
  const m = make(), b = boat(Math.PI / 2); let east = 0, all = 0;
  run(m, b, 600, p => { if (p && m.shot === 1) { all++; east += p.x > b.x; } }); assert.ok(all > 0 && east === all);
}
{ // land to the east hides her from there: the camera stays west. Land all round: still a picture
  const b = boat(), m = make({ blocked: x => Math.max(0, x) }); let last = -1; run(m, b, 600, p => { if (!p) return; assert.ok(p.x < 0.01); if (p.cut) { assert.notEqual(m.shot, last, 'the other side before the same shot again'); last = m.shot; } });
  assert.ok(run(make({ blocked: () => 5 }), boat(), 120));
}
{ // she turns onto the waiting camera: cut away before she runs it down
  const m = make(), b = boat(0, 4); let near = Infinity;
  run(m, b, 900, p => { if (!p || !SHOTS[m.shot].fixed) return; const a = Math.atan2(p.x - b.x, -(p.z - b.z)); b.vx = Math.sin(a) * 4; b.vz = -Math.cos(a) * 4; near = Math.min(near, Math.hypot(p.x - b.x, p.z - b.z)); });
  assert.ok(near > 0.4 * LOA && near < LOA, `${near}`);
}
console.log('movie ok');
