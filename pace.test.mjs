// node pace.test.mjs
import assert from 'node:assert/strict';
import { createPace } from './pace.js';

const fps = (hz, cap, stamp = (t) => t) => { const p = createPace(cap); let n = 0; for (let i = 1; i <= hz * 10; i++) n += p.due(stamp(i * 1000 / hz)); return n / 10; };
for (const stamp of [(t) => t, Math.round]) {   // Firefox rounds timestamps to 1 ms
  for (const hz of [50, 60, 72, 75, 85, 90]) assert.ok(Math.abs(fps(hz, 60, stamp) - hz) < 1, `${hz} Hz: every refresh`);
  for (const [hz, want] of [[100, 50], [120, 60], [144, 72], [180, 60], [240, 60]]) assert.ok(Math.abs(fps(hz, 60, stamp) - want) < 1, `${hz} Hz -> ${want}, got ${fps(hz, 60, stamp)}`);
  for (const hz of [60, 90, 120]) assert.ok(Math.abs(fps(hz, 30, stamp) - 30) < 1, `phone ${hz} Hz -> 30`);
}

const slow = (frames, cap = 60) => { const p = createPace(cap); return frames.some((s) => p.slow(s)); };
const run = (s, sec) => Array(Math.ceil(sec / s)).fill(s);
assert.ok(!slow(run(1 / 60, 20)) && !slow(run(1 / 50, 20)), 'keeps up');
assert.ok(slow(run(1 / 30, 5)), '30 fps is slow');
assert.ok(slow(run(1 / 8, 5)), 'so is 8 fps');
assert.ok(!slow([...run(1 / 60, 3), 1.5, ...run(1 / 60, 3)]), 'one hitch is not');
assert.ok(!slow(run(1 / 30, 20), 30), 'a phone at its cap keeps up');
console.log('pace ok');
