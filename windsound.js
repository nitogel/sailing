// windsound.js - the wind on deck: its body, the hiss in your ears, the rig starting to sing, and the sails: a shivering leech, then flogging.
// Sounds from soundbake.js, played through audio.js. Pitch and level follow the apparent wind as it is, so a gust is heard coming.
// Usage: const ws = createWindSound({ aboard, loa }); ws.update(dt, {...}) ~20 times a second. aws m/s, angles rad, sails = yacht.sails, set = share of each sail that is up.
import * as audio from './audio.js';
const KN = 1.943844;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

export const TUNE = { body: 0.7, bodyExp: 0.95, air: 0.36, howl: 0.5, flutter: 0.9, flog: 1.5, pan: 0.4 };

export function createWindSound({ aboard, loa }) {
  const K = loa / 10, ref = 11 * K ** 0.6, thick = K ** -0.22;   // thicker wires and bigger sails: lower
  let N = null, lull = 0, lullTo = 0, lullT = 0;
  const flap = { main: 0, jib: 0, spin: 0 };   // time to the next clap of each sail
  audio.whenReady(() => { const all = (n, wet) => audio.loop(n, 'wind', { pan: true, wet }); N = { body: all('wind', 0), air: all('air', 0), howl: all('howl', 0.25), flutter: audio.loop('flutter', 'wind', { at: true, ref, wet: 0.05 }) }; });
  function update(dt, s) {
    if (!N) return;
    const P = TUNE, aws = clamp(num(s.aws), 0, 42), kn = aws * KN, turn = P.pan * Math.sin(num(s.awa) - num(s.camYawRel)) * sm(2, 9, kn);
    if ((lullT -= dt) <= 0) { lullT = 1 + 4 * Math.random(); lullTo = Math.random() * 2 - 1; }   // the eddies too big for the recording
    lull += (lullTo - lull) * Math.min(1, dt * 0.9);
    const puff = 1 + 0.22 * lull;
    N.body(P.body * (kn / 20) ** P.bodyExp * puff, { rate: 0.78 + 0.011 * kn, cut: 420 * 22 ** clamp((kn * puff - 3) / 33, 0, 1), pan: turn });
    N.air(P.air * (kn / 32) ** 2 * puff ** 2 * sm(6, 20, kn), { rate: 0.9 + 0.006 * kn, pan: turn });
    N.howl(P.howl * sm(13, 44, kn) ** 1.25 * puff, { rate: clamp(aws * (1 + 0.04 * lull) / 12 * thick, 0.4, 2.4), pan: turn * 0.5 }, 0.2);

    // sails: `flap` 0..1 is how far each has let go
    let worst = 0, where = null;
    for (const k in flap) {
      const S = s.sails[k], up = clamp(num(s.set[k]), 0, 1), f = clamp(num(S.flap), 0, 1) * (up > 0.05 ? 1 : 0), th = num(S.theta);
      if (!f || aws < 1.2) { flap[k] = 0; continue; }
      const pos = k === 'main' ? aboard(0.24 * loa * Math.sin(th), 0.5 * loa, 0.24 * loa * Math.cos(th)) : aboard(0.14 * loa * Math.sign(th || 1), (k === 'jib' ? 0.35 : 0.6) * loa, (k === 'jib' ? -0.26 : -0.45) * loa);
      if (f * up > worst) { worst = f * up; where = pos; }
      if (f > 0.35 && (flap[k] -= dt) <= 0) {
        flap[k] = (0.55 + 0.9 * Math.random()) * K ** 0.3 / clamp(1 + 0.42 * aws, 1.5, 7);
        audio.shot('flog', 'wind', { gain: P.flog * f * up ** 0.7 * clamp((aws / 10) ** 1.5, 0.04, 2) * (0.45 + 0.75 * Math.random()), pos, ref, rate: K ** -0.22 * (k === 'jib' ? 1.12 : 1) * (0.88 + 0.24 * Math.random()), wet: 0.12, delay: Math.random() * 0.04 });
      }
    }
    N.flutter(P.flutter * sm(0.03, 0.45, worst) * (1 - 0.45 * sm(0.5, 1, worst)) * clamp((aws / 9) ** 1.3, 0, 1.8), { pos: where || undefined, rate: clamp(aws / 9, 0.6, 1.8) * K ** -0.2 });
  }
  return { update };
}
