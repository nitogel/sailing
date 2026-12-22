// node crewpose.test.mjs
import assert from 'node:assert';
import { solve2, handOnWheel, stepFoot, boomSweep } from './crewpose.js';

const v = (x = 0, y = 0, z = 0) => ({ x, y, z }), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// IK: bone lengths hold for reachable, unreachable and degenerate targets, never NaN
for (const [t, p] of [[v(0.2, -0.3, -0.2), v(0, 0, 1)], [v(3, 0, 0), v(0, 0, 1)], [v(), v(0, 0, 1)], [v(0, -0.4, 0), v(0, 1, 0)], [v(0, 0.001, 0), v()]]) {
  const root = v(), j = v(), e = v();
  solve2(root, t, 0.3, 0.26, p, j, e);
  assert(Number.isFinite(j.x + j.y + j.z + e.x + e.y + e.z));
  assert(Math.abs(dist(root, j) - 0.3) < 1e-6, 'upper length');
  assert(Math.abs(dist(j, e) - 0.26) < 1e-6, 'lower length');
  const d = dist(root, t); if (d > 0.05 && d < 0.55) assert(dist(e, t) < 1e-6, 'reaches');
}

// hand over hand: the hand stays near its arc however the wheel spins, and comes back to holding
{
  const h = { g: 1.6, k: 1, from: 0, to: 0, a: 1.6, lift: 0 }; let regrips = 0, was = 1, prev = 1.6;
  for (let i = 0; i < 600; i++) {
    const w = 4.3 * Math.sin(i / 90);
    handOnWheel(h, w, 1.1, 2.1, true, 1 / 60);
    if (was >= 1 && h.k < 1) regrips++; was = h.k;
    assert(h.a > 0.8 && h.a < 2.4, 'in the arc'); assert(Math.abs(h.a - prev) < 0.3, 'no jumps'); prev = h.a;
  }
  assert(regrips > 6, 'regrips ' + regrips);
}

// feet: planted while close, one step to a far spot, arrives exactly
{
  const f = { x: 0, y: 0, z: 0, k: 1, from: v(), lift: 0 };
  stepFoot(f, 0.05, 0, 0, true, 0.1); assert.equal(f.x, 0);
  let max = 0; for (let i = 0; i < 40; i++) { stepFoot(f, 0.4, 0, 0, true, 1 / 60); max = Math.max(max, f.lift); }
  assert(Math.abs(f.x - 0.4) < 1e-9 && f.k >= 1 && max > 0.9);
}
// a target that jumps while the foot is in the air does not yank it
{
  const f = { x: 0, y: 0, z: 0, k: 1, from: v(), lift: 0 }; let prev = v();
  for (let i = 0; i < 60; i++) { stepFoot(f, i < 6 ? 0.3 : 0.9, 0, 0, true, 1 / 30); assert(dist(f, prev) < 0.12, 'foot jumps ' + dist(f, prev)); prev = v(f.x, f.y, f.z); }
  assert(Math.abs(f.x - 0.9) < 0.14);
}
// a fast boom cannot slip past somebody between the two ends of its sweep
assert.equal(boomSweep(0.1, -0.8, 0.9), 0.1); assert.equal(boomSweep(1.5, -0.8, 0.9), 0.9); assert.equal(boomSweep(-2, 0.9, -0.8), -0.8);
// he changes sides while the wheel spins: the arc slides round, and no hand moves more than 0.12 m in a 60 fps frame
{
  const R = 0.77, dt = 1 / 60, hands = [{ g: 0.9, k: 1, a: 0.9, lift: 0, from: 0, to: 0 }, { g: 0.2, k: 1, a: 0.2, lift: 0, from: 0, to: 0 }];
  let sw = 1, prev = null;
  for (let i = 0; i < 600; i++) {
    sw += Math.max(-4 * dt, Math.min(4 * dt, (Math.floor(i / 150) % 2 ? -1 : 1) - sw));
    const mid = Math.PI / 2 - sw * 1.1, w = 3 * Math.sin(i / 40);
    const at = hands.map((h, k) => { handOnWheel(h, w, k ? mid - 0.75 : mid - 0.08, k ? mid + 0.08 : mid + 0.75, hands[1 - k].k >= 1, dt, 0.17, 5 * dt / R); const r = R + 0.055 * h.lift; return v(Math.cos(h.a) * r, Math.sin(h.a) * r, 0.055 * h.lift); });
    if (prev) at.forEach((p, k) => assert(dist(p, prev[k]) < 0.12, `hand ${k} jumps ${dist(p, prev[k])}`));
    prev = at;
  }
}
console.log('crewpose ok');
