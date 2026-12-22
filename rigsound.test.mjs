import assert from 'node:assert';
import { synth, rigEvents, GAIN } from './rigsound.js';

let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const kind of Object.keys(GAIN)) for (const wood of [true, false]) {
  const y = synth(kind, 1, wood, 48000, rnd);
  assert(y.every(Number.isFinite), kind);
  assert(Math.abs(Math.max(...y.map(Math.abs)) - 1) < 1e-4, kind + ' peak');
  assert(y.at(-1) === 0, kind + ' ends silent');
  assert(y.length < 48000 * 1.4 && GAIN[kind] < 0.3);
}

// five minutes of each situation
function run(state) {
  const n = {}, ev = rigEvents((k) => { n[k] = (n[k] || 0) + 1; }, rnd);
  for (let i = 0; i < 6000; i++) ev(0.05, typeof state === 'function' ? state(i * 0.05) : state);
  return n;
}
const base = { aws: 7, awa: 0.8, heel: 0.25, speed: 3, sheet: 0.5, jibFurl: 0, mainFrac: 1, boom: 0.3, mainFlap: 0, jibFlap: 0, slamHit: 0 };
const sailing = run((t) => ({ ...base, heel: 0.25 + 0.05 * Math.sin(t * 1.3) }));
const n = (r) => (r.creak || 0) + (r.rope || 0);
assert(n(sailing) > 4 && n(sailing) < 30, 'steady sailing is mostly quiet ' + JSON.stringify(sailing));
const puffs = run((t) => ({ ...base, aws: t % 30 < 15 ? 6 : 11, heel: t % 30 < 15 ? 0.15 : 0.32 }));
assert(n(puffs) > 2 * n(sailing) && n(puffs) < 60, 'puffs make it creak ' + JSON.stringify(puffs));
assert(!sailing.tap && !sailing.click && !sailing.boom && !sailing.snap && !sailing.groan);
const moored = run({ ...base, speed: 0, heel: 0, aws: 5, mainFrac: 0, jibFurl: 1 });
assert(moored.tap > 60 && moored.tap < 400 && n(moored) < 20, JSON.stringify(moored));
assert.deepStrictEqual(run({ ...base, aws: 0, speed: 0, heel: 0 }).tap, undefined);
assert(run((t) => ({ ...base, awa: 2.8, boom: t % 20 < 10 ? 1 : -1 })).boom === 29);
assert(run((t) => ({ ...base, mainFlap: t % 10 < 3 ? 1 : 0 })).snap === 30);
const trim = run((t) => ({ ...base, sheet: t < 2 ? 0.9 - 0.35 * t : 0.2 }));
assert(trim.click > 30 && trim.click < 50, JSON.stringify(trim));
console.log('ok rigsound: per 5 min', JSON.stringify({ sailing, puffs, moored }));
