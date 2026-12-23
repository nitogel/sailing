import assert from 'node:assert';
import { bake, LOOPS, SHOTS } from './soundbake.js';
import { nearestLand } from './ambience.js';
import { CLIPS } from './audio.js';
import { readFileSync } from 'node:fs';

const seen = {}; let mb = 0; const t0 = performance.now();
bake((name, { sr, ch }) => {
  seen[name] = (seen[name] || 0) + 1;
  const n = ch[0].length, def = LOOPS[name] || SHOTS[name]; let peak = 0, sq = 0, step = 0; mb += n * ch.length * 4 / 1e6;
  assert.strictEqual(ch.length, def[2]); assert.strictEqual(n, Math.round(def[0] * def[1]));
  assert(sr >= 22050, 'old Safari takes nothing lower');
  for (const c of ch) for (let i = 0; i < n; i++) { assert(Number.isFinite(c[i]), name); peak = Math.max(peak, Math.abs(c[i])); sq += c[i] ** 2; if (i) step += (c[i] - c[i - 1]) ** 2; }
  const rms = 10 * Math.log10(sq / n / ch.length), typical = Math.sqrt(step / n / ch.length);
  if (LOOPS[name]) {
    assert(rms > -24 && rms < -19.9, `${name} level ${rms.toFixed(1)} dB`); assert(peak < 1.41, name + ' peak');
    for (const c of ch) assert(Math.abs(c[0] - c[n - 1]) < 6 * typical, name + ' clicks where the loop closes');
  } else {
    assert(Math.abs(peak - 0.9) < 0.01, name + ' peak'); for (const c of ch) assert(Math.abs(c[n - 1]) < 1e-6, name + ' ends silent');
  }
});
for (const n in LOOPS) assert.strictEqual(seen[n], 1);
for (const n in SHOTS) assert.strictEqual(seen[n], SHOTS[n][3]);
assert(mb < 80, 'the bank takes ' + mb.toFixed(0) + ' MB');

// the recordings laid over the bank: each has a sound to stand in for, and its file is there
let kb = 0;
for (const n in CLIPS) {
  assert(LOOPS[n] || SHOTS[n], n + ' stands in for nothing'); const f = readFileSync(new URL(`./sounds/${n}.${n === 'flog' ? 'wav' : 'mp3'}`, import.meta.url)); kb += f.length / 1000;
  if (LOOPS[n]) assert(f.length * 8 / (CLIPS[n] + 0.4) > 50000, n + '.mp3 is shorter than its loop');
  else if (n === 'flog') assert(Math.abs((f.length - 44) / 2 / 44100 / CLIPS[n] - 0.5) < 0.01, n + '.wav: slots of 0.5 s');
  else assert(f.length * 8 / (CLIPS[n] * 2.4) > 50000, n + '.mp3: slots of 2.4 s');
}
assert(kb < 5000, 'recordings take ' + kb.toFixed(0) + ' kB');

// the shore: land east of x = 100
const l = nearestLand((x) => (x > 100 ? 5 : -20), 0, 0);
assert(l && l.x > 100 && l.d <= 130 && Math.abs(l.z) < 90, JSON.stringify(l));
assert.strictEqual(nearestLand(() => -20, 0, 0), null);
console.log(`ok soundbake: ${Object.keys(seen).length} sounds, ${mb.toFixed(0)} MB, ${Object.keys(CLIPS).length} of them recorded (${kb.toFixed(0)} kB), ${((performance.now() - t0) / 1000).toFixed(1)} s`);
