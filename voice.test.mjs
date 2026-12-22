import assert from 'node:assert';
import { mulawEncode, mulawDecode, makeDownsampler, scheduleFrame, LEAD, MAX_LAG } from './voice.js';
let worst = 0;
for (let i = -1000; i <= 1000; i++) { const x = i / 1000, y = mulawDecode(mulawEncode(x)); worst = Math.max(worst, Math.abs(x - y) / Math.max(Math.abs(x), 0.02)); assert(Math.abs(x - y) < 0.03, `x=${x} y=${y}`); }
assert(worst < 0.1, 'relative error ' + worst);
assert.equal(mulawEncode(0) & 0x7f, 0x7f); assert(Math.abs(mulawDecode(mulawEncode(1))) > 0.95); assert(mulawDecode(mulawEncode(-0.5)) < -0.45);
for (let b = 0; b < 256; b++) assert(mulawEncode(mulawDecode(b)) === b || mulawDecode(b) === 0, 'idempotent ' + b);
let d = makeDownsampler(48000, 16000); assert.deepEqual(d(Float32Array.from([1, 2, 3, 4, 5, 6])), [2, 5]);
d = makeDownsampler(44100, 8000); let n = 0; for (let k = 0; k < 10; k++) n += d(new Float32Array(4410)).length; assert(Math.abs(n - 8000) <= 1, 'count ' + n);
d = makeDownsampler(48000, 8000); const o = d(new Float32Array(480).fill(0.5)); assert(o.length === 80 && o.every(v => v === 0.5));
// burst after a 500 ms stall: 13 frames land at once; latency must stay capped, not grow by the stall
{ let t = 0, played = 0; const now = 10;
  for (let i = 0; i < 13; i++) { const a = scheduleFrame(t, now, 0.04); if (a >= 0) { played++; t = a + 0.04; } }
  assert(t - now <= MAX_LAG + 1e-9, 'lag ' + (t - now)); assert(played >= 3 && played < 13, 'played ' + played); }
assert.equal(scheduleFrame(0, 5, 0.04), 5 + LEAD);       // underrun resyncs
assert.equal(scheduleFrame(5.12, 5, 0.04), 5.12);         // normal flow keeps queueing
console.log('voice tests ok');
