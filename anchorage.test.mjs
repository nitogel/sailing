import assert from 'node:assert/strict';
import { BAY, bayGround, bayCalm, chainSpread, liftFactor, Tackle, TACKLE } from './anchorage.js';
const near = (a, b, e, m) => assert(Math.abs(a - b) <= e, `${m}: ${a} vs ${b}`);
// catenary: slack = straight down; more pull = further out, no jump where the last link lifts, never past the taut line
near(chainSpread(0, 30, 6, 12), 24, 1e-6, 'slack');
{ const Hl = 12 * (900 - 36) / 12; near(chainSpread(Hl - 0.01, 30, 6, 12), chainSpread(Hl + 0.01, 30, 6, 12), 1e-3, 'lift-off'); }
for (let H = 0, p = 0; H < 1e5; H = H * 1.3 + 5) { const x = chainSpread(H, 30, 6, 12); assert(x >= p - 1e-9 && x <= Math.sqrt(864) + 1e-6, 'spread at ' + H); p = x; }
near(liftFactor(11.5), 0.77, 0.02, '5:1'); near(liftFactor(19.5), 0.53, 0.03, '3:1'); near(liftFactor(30), 0.35, 0.02, '2:1');
// bay: beach at the head, 4-12 m of water inside, untouched far away, sheltered
const at = (u) => bayGround(BAY.x + BAY.ax * u, BAY.z + BAY.az * u, 50);
assert(at(-170) > 0 && at(-70) < -4 && at(0) > -13 && at(0) < -9); assert.equal(bayGround(0, 0, -60), -60);
assert(bayCalm(BAY.x, BAY.z) < 0.25 && bayCalm(0, 0) === 1);
// a boat pushed astern with constant force (engine, wind) on a given scope: how far does the anchor drag?
function pull(id, mass, F, scope, slack = 1, ramp = 20, secs = 300) {   // slack = m of loose chain at the start, ramp = seconds to full load
  const T = new Tackle(TACKLE[id], mass, () => -6), b = { x: BAY.x, y: 1.2, z: BAY.z }; let v = 0;
  T.L = 7.3; T.step(b, 1 / 60); const x0 = T.x; T.L = 7.2 * scope; b.x += Math.sqrt(T.L ** 2 - 7.2 ** 2) - slack;
  for (let i = 0; i < secs * 60; i++) { v += (F * Math.min(1, i / 60 / ramp) - T.H - 0.05 * mass * v) / mass / 60; b.x += v / 60; T.step(b, 1 / 60); assert(Number.isFinite(b.x + T.H + T.V)); }
  const p = T.point(T.L, []); near(p[1], T.h, 0.05, 'chain ends on the seabed'); if (T.H) near(p[0], T.X, 0.6, 'chain ends at the anchor');
  return { T, d: T.x - x0 };
}
for (const [id, m, F] of [['optimist', 95, 60], ['sloop', 4500, 1150], ['hanse460', 11500, 2450], ['gipsymoth', 11400, 2160], ['maiden', 21800, 6000], ['australia2', 21800, 3900], ['comanche', 33500, 7000], ['endeavour', 143000, 13700], ['bluenose', 258000, 21600]]) {
  const good = pull(id, m, F, 6), bad = pull(id, m, F, 2);
  assert(good.d < 8 && good.T.drag < 0.01, `${id} 6:1 holds, dragged ${good.d}`); near(good.T.H, F, F * 0.05, id + ' balance');
  assert(bad.d > 20, `${id} 2:1 drags, only ${bad.d}`);
}
assert(pull('sloop', 4500, 1150, 6, 35, 1).d > 2 * pull('sloop', 4500, 1150, 6).d, 'full astern into slack chain drags much further');
{ const { T } = pull('sloop', 4500, 1150, 6); const b = { x: T.x, y: 1.2, z: T.z };   // motor up over it and heave in: comes off the seabed, then stows
  let broke = false; for (let i = 0; i < 6000 && T.L; i++) { T.winch(-1, 1 / 60); T.step(b, 1 / 60); broke ||= !T.down; } assert(broke && T.L === 0 && !T.down); }
// paused (dt = 0, photo mode): nothing may turn into NaN
{ const { T } = pull('sloop', 4500, 1150, 6); const b = { x: T.x + T.X, y: 1.2, z: T.z }; T.winch(1, 0); T.step(b, 0); T.step(b, 0);
  assert([T.drag, T.set, T.cap, T.H, T.L].every(Number.isFinite), 'paused'); }
console.log('anchorage ok');
