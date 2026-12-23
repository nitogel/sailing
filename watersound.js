// watersound.js - the boat in the water: foam and chuckle at the bow, along the lee side and in the wake, each in its own place and surging as
// the bow digs in; ripples at rest; the open sea around; slams with their spray. Sounds from soundbake.js, played through audio.js.
// Usage: const ws = createWaterSound({ aboard, loa, beam, bowZ, sternZ }); ws.update(dt, {...}) ~20 times a second.
//   aboard(x, y, z): boat frame -> world. speed m/s; crest, immersion m, slamHit from createBowWave().update(); hs m, the waves here; aws m/s.
import * as audio from './audio.js';
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

// loops are baked at -20 dB: level 1 = that, at `ref` metres
export const TUNE = { bow: 1.15, chuckle: 0.9, side: 0.6, wake: 0.75, boil: 0.6, lap: 0.75, sea: 0.5, roar: 0.6, slam: 3, spray: 1.1 };

export function createWaterSound({ aboard, loa, beam, bowZ, sternZ }) {
  const K = loa / 10, ref = 9 * K ** 0.6, deep = K ** -0.12, slap = deep * Math.max(1, K ** -0.2);   // a bigger hull is heard from farther off, and lower; a dinghy slaps where a yacht booms
  let N = null, slamT = 0, surge = 1;
  audio.whenReady(() => {
    const at = { at: true, ref, wet: 0.05 }, L = (n) => audio.loop(n, 'water', at);
    N = { bow: L('rush'), chuckle: L('gurgle'), side: L('rush'), wake: L('rush'), boil: L('gurgle'), lap: L('lap'), sea: audio.loop('sea', 'water'), roar: audio.loop('roar', 'water') };
  });
  function update(dt, s) {
    if (!N) return;
    const P = TUNE, v = clamp(num(s.speed), 0, 16), hs = clamp(num(s.hs), 0, 14), kn = num(s.aws) * 1.944, heel = clamp(num(s.heel), -1, 1), crest = clamp(num(s.crest), 0, 1.5);
    const way = Math.min(2.4, (v / 4) ** 1.4) * sm(0.25, 1.1, v), fast = clamp(v / 9, 0, 1);
    surge += (clamp(1 + 3.6 * num(s.immersion) / Math.sqrt(K), 0.25, 2.3) - surge) * Math.min(1, dt * 7);   // the bow goes down: louder and brighter
    const bow = aboard(0, 0.2, bowZ + 0.06 * loa), lee = aboard((heel >= 0 ? 1 : -1) * beam * 0.5, 0, 0.02 * loa), stern = aboard(0, 0, sternZ + 0.05 * loa);
    N.bow(P.bow * way * surge, { pos: bow, rate: deep * (0.88 + 0.2 * fast + 0.06 * surge), cut: 1500 + 9000 * fast + 3500 * surge });
    N.chuckle(P.chuckle * sm(0.5, 2, v) * (0.35 + 0.65 * crest) * surge * (1 - 0.45 * fast), { pos: bow, rate: deep * (0.9 + 0.15 * surge) });
    N.side(P.side * way * (0.45 + 1.4 * Math.abs(heel)), { pos: lee, rate: deep * (0.8 + 0.2 * fast), cut: 1100 + 7000 * fast });
    N.wake(P.wake * way, { pos: stern, rate: deep * (0.68 + 0.2 * fast), cut: 1400 + 7000 * fast });
    N.boil(P.boil * sm(0.7, 2.8, v) * (1 - 0.5 * fast), { pos: stern, rate: deep * 0.78 });
    N.lap(P.lap * (1 - sm(0.8, 2.6, v)) * (0.35 + 0.65 * sm(0.02, 0.5, hs)), { pos: aboard((heel >= 0 ? -1 : 1) * beam * 0.42, 0, 0.18 * loa), rate: deep });
    N.sea(P.sea * (0.05 + 0.4 * sm(0.15, 1.6, hs) + 0.75 * sm(1.4, 7, hs)), { rate: 1 - 0.22 * sm(1, 8, hs), cut: 2500 + 9000 * sm(0.3, 4, hs) }, 0.8);
    N.roar(P.roar * (0.9 * sm(4, 12, v) + 0.3 * way * Math.max(0, surge - 0.8) + 0.75 * sm(1.6, 8, hs)), { rate: deep }, 0.25);

    // the bow landing: how hard picks the recording, not just the level. 0.25 is a ripple that only just counts as a hit (most do, in light wind): next to nothing
    slamT -= dt; const hit = clamp((num(s.slamHit) - 0.25) / 0.75, 0, 1);
    if (hit > 0 && slamT <= 0) {
      slamT = 0.35 + 0.5 * hit;
      audio.shot(hit > 0.66 ? 'slam3' : hit > 0.33 ? 'slam2' : 'slam1', 'water', { gain: P.slam * (0.05 + hit ** 1.3), pos: bow, ref, rate: slap * (1.06 - 0.12 * hit), wet: 0.12 });
      if (hit > 0.3) audio.duck(1 - 0.6 * hit, 0.15 + 0.3 * hit);
      if (hit > 0.35 && kn > 14) audio.shot('spray', 'water', { gain: P.spray * hit * sm(12, 30, kn), pos: aboard((heel >= 0 ? -1 : 1) * beam * 0.25, 0.1 * loa, 0.12 * loa), ref, delay: 0.35 + 0.35 * Math.random() + 0.02 * loa, wet: 0.03 });   // what it threw up comes down on deck
    }
  }
  return { update };
}
