// node lee.test.mjs - wind shadow and sheltered water: an island in an open sea, then the real map
import assert from 'node:assert/strict';
import { createLee, sailShadow, shelter } from './lee.js';

const isle = (x, z) => (Math.hypot(x, z) < 200 ? 60 : -60), L = createLee(isle), N = 0, E = Math.PI / 2;   // 60 m high, 400 m across; dir = the way the wind blows
L.update(0, N, 10, 2);
assert(L.wind(0, 1500) < 0.01 && L.wave(0, 1500) > 0.99, 'nothing changes upwind of it');
assert(L.wind(0, -300) > 0.35, 'close behind it the wind is weak');
assert(L.wind(0, -300) > L.wind(0, -800) && L.wind(0, -800) > L.wind(0, -2000), 'and comes back with distance');
assert(L.wind(0, -2500) < 0.05 && L.wind(1000, -300) < 0.02, 'far off and to the side it is whole');
assert(L.wave(0, -300) < 0.75 && L.wave(0, -300) < L.wave(0, -1500), 'the sea is lower behind it and grows again');
for (let i = 0; i < 400; i++) L.update(0.1, E, 10, 2);
assert(L.wind(300, 0) > 0.35 && L.wind(0, -300) < 0.05, 'the shadow turns with the wind');
for (const [x, z] of [[-1e5, 0], [1e5, 1e5], [NaN, 0]]) if (x === x) assert(L.wind(x, z) >= 0 && L.wave(x, z) <= 1, 'off the map');

const boat = [{ x: 0, z: 0, ux: 0, uz: 1, h: 14 }];
assert(sailShadow(boat, 0, 20) > 0.25 && sailShadow(boat, 0, -5) === 0 && sailShadow(boat, 40, 20) < 0.01 && sailShadow(boat, 0, 200) < 0.05);

// sheltered waves at 24 kn (the eight of water.js): as high as the shelter says, but short; the open sea stays as it is, and nothing loops
{ const lam = [124, 70, 41, 24, 14.8, 9, 6.4, 4.8], K = lam.map((l) => 2 * Math.PI / l), A = [0.892, 0.454, 0.239, 0.125, 0.07, 0.038, 0.026, 0.018], out = [], rms = (a) => Math.hypot(...a), mean = (a) => a.reduce((s, v, i) => s + v * v * lam[i], 0) / rms(a) ** 2;
  shelter(K, A, 1, 1, out); assert(out.every((v, i) => Math.abs(v - A[i]) < 1e-6), 'open sea unchanged');
  shelter(K, A, 0.15, 0.15, out); assert(Math.abs(rms(out) / rms(A) - 0.15) < 1e-3 && mean(out) < 15, `behind land: height ${rms(out) / rms(A)}, length ${mean(out)}`);
  shelter(K, A, 1, 0.08, out); assert(Math.abs(rms(out) / rms(A) - 0.08) < 1e-3 && mean(out) > 90, 'a harbour wall only makes the swell lower');
  for (const k of [1, 3]) for (let r = 0; r <= 1; r += 0.01) { shelter(K, A.map((a) => a * k), r, r, out); assert(out.every(Number.isFinite) && out.reduce((s, a, i) => s + a * K[i], 0) < 0.951, `r ${r}`); } }

const R = createLee(), t0 = performance.now(); R.update(0, Math.PI / 4, 7, 1); const ms = performance.now() - t0;
assert(R.wind(0, 0) < 0.1 && R.wave(0, 0) > 0.75, `the start is in open water: wind lost ${R.wind(0, 0).toFixed(2)}, waves ${R.wave(0, 0).toFixed(2)}`);
let lo = 1, hi = 0; for (const v of R.data) { lo = Math.min(lo, v); hi = Math.max(hi, v); } assert(lo === 0 && hi === 255);
console.log(`lee ok; one sweep of the real map ${ms.toFixed(1)} ms, ${R.W} x ${R.H}`);
