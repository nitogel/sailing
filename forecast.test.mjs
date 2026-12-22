import assert from 'node:assert/strict';
import { spell, weatherAt, squallAt, cell, cellIndex, strikeAt, STATES } from './forecast.js';
let fair = 0; const N = 40000, seen = new Set();
for (let n = 3e6; n < 3e6 + N; n++) { const s = spell(n); seen.add(s); fair += s === 'fair'; }
assert(fair / N > 0.68 && fair / N < 0.77, 'fair share ' + fair / N); assert.equal(seen.size, Object.keys(STATES).length);
for (let t = 1.8e12, p = weatherAt(t); t < 1.8e12 + 6e6; t += 1000) { const q = weatherAt(t); for (let i = 0; i < 5; i++) assert(Math.abs(q[i] - p[i]) < 0.02, 'jump at ' + t); p = [...q]; }
assert.deepEqual(weatherAt(5, 'fair'), [0, 0, 0, 0, 0]);
// squalls: bounded, continuous in space, silent when off, and the grid lookup misses no cell
let top = 0, p = 0;
for (let x = -9000; x < 9000; x += 5) { const s = squallAt(x, 300, 1.8e12, 0.8, 1); assert(s.gust >= 0 && s.gust <= 1 && Math.abs(s.shift) <= 0.262); assert(Math.abs(s.gust - p) < 0.05); p = s.gust; top = Math.max(top, s.gust); }
assert(top > 0.3); assert.equal(squallAt(0, 0, 1.8e12, 0.8, 0).gust, 0);
{ const [i, j] = cellIndex(0, 0, 1.8e12, 2.1), c = {}; let k = 0; while (!cell(i + k, j, 1.8e12, 2.1, c)) k++;
  assert(squallAt(c.x, c.z, 1.8e12, 2.1, 1).rain > 0.6); }
for (let t = 1.8e12, last = strikeAt(t).t; t < 1.8e12 + 1e6; t += 16000) { const s = strikeAt(t + 16000); assert(s.t - last >= 8000 && s.t - last <= 24000); last = s.t; }
console.log('forecast ok');
