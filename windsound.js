// Procedural on-deck wind / rigging / sail sound. No assets. Inputs in SI (aws/tws/speed in m/s, angles in rad).
// Usage: const ws = createWindSound(); ws.start(existingCtx?) on a user gesture; ws.update(dt, {...}) per frame.
const KN = 1.943844;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

// ---- tuning constants ----
export const TUNE = {
  master: 0.55,                 // bus gain before compressor (engine sound sits at ~0.1..0.3)
  bodyGain: 0.5,                // wind body level at 20 kn (scaled by (kn/20)^1.7)
  bodyExp: 1.7,                 // loudness ~ AWS^bodyExp
  bodyLP: [180, 2600],          // brown-noise lowpass cutoff Hz: 5 kn -> 30+ kn
  hissGain: 0.22, hissBP: [900, 4200],
  gustHz: [0.1, 0.5], gustDepth: 0.35,
  buffetFrom: 12, buffetFull: 32, buffetHz: [2, 12], // kn
  whistleFrom: 18, whistleFull: 40, whistleGain: 0.07,
  whistleBase: [420, 780, 1250], whistleQ: [30, 45, 60],
  crackFrom: 0.2, crackRate: [3, 8], crackGain: 0.55,
  rustleGain: 0.1,
  tapGain: 0.12, tapUntil: 12,  // kn: slaps only in light air
  panMax: 0.7,
};

export function createWindSound() {
  let ctx = null, N = null, muted = false, t = 0;
  const api = { start, update, setMuted, get muted() { return muted; }, get ctx() { return ctx; } };
  // random-walk state (plain numbers, no per-frame allocation)
  const R = { gust: 0, gustT: 0, buf: 0, bufT: 0, crack: 0, tap: 2, wh: [0, 0, 0], whT: 0 };

  function noiseBuf(kind) {
    const len = ctx.sampleRate * 4, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let l = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w;
    }
    return b;
  }
  function src(buf) { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 3); return s; }
  function filt(type, f, q) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; }
  function gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; }

  function start(existing) {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    ctx = existing || (AC ? new AC() : null);
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const brown = noiseBuf('brown'), white = noiseBuf('white');
    // output chain: bus -> compressor -> mute -> destination
    const out = gain(muted ? 0 : 1), comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.2;
    const bus = gain(TUNE.master); bus.connect(comp); comp.connect(out); out.connect(ctx.destination);
    // wind chain (panned): body + hiss -> buffet gain -> panner -> bus
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const windIn = gain(1), buffet = gain(1);
    windIn.connect(buffet); if (pan) { buffet.connect(pan); pan.connect(bus); } else buffet.connect(bus);
    const bodyLP = filt('lowpass', 200, 0.7), bodyG = gain(0); src(brown).connect(bodyLP); bodyLP.connect(bodyG); bodyG.connect(windIn);
    const hissBP = filt('bandpass', 1500, 0.5), hissG = gain(0); src(white).connect(hissBP); hissBP.connect(hissG); hissG.connect(windIn);
    // whistles
    const wsrc = src(white), wf = [], wg = [];
    for (let i = 0; i < 3; i++) {
      const f = filt('bandpass', TUNE.whistleBase[i], TUNE.whistleQ[i]), g = gain(0);
      wsrc.connect(f); f.connect(g); g.connect(windIn); wf.push(f); wg.push(g);
    }
    // sails (unpanned)
    const ssrc = src(white);
    const crackBP = filt('bandpass', 1800, 0.8), crackG = gain(0), thumpLP = filt('lowpass', 260, 0.7), thumpG = gain(0);
    ssrc.connect(crackBP); crackBP.connect(crackG); crackG.connect(bus);
    ssrc.connect(thumpLP); thumpLP.connect(thumpG); thumpG.connect(bus);
    const rustBP = filt('bandpass', 3200, 0.7), rustG = gain(0); ssrc.connect(rustBP); rustBP.connect(rustG); rustG.connect(bus);
    // rope slap
    const tapBP = filt('bandpass', 1100, 6), tapG = gain(0); ssrc.connect(tapBP); tapBP.connect(tapG); tapG.connect(bus);
    N = { out, pan, bodyLP, bodyG, hissBP, hissG, buffet, wf, wg, crackBP, crackG, thumpG, rustG, tapBP, tapG };
  }

  function setMuted(m) {
    muted = !!m;
    if (N) N.out.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.05);
  }

  function burst(g, peak, decay, now) {
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.003);
    g.gain.setTargetAtTime(0, now + 0.004, decay);
  }

  function update(dt, s) {
    if (!ctx || !N) return;
    dt = clamp(num(dt), 0, 0.25); t += dt;
    const now = ctx.currentTime, P = TUNE;
    const kn = clamp(num(s.aws) * KN, 0, 80), gust01 = clamp(num(s.gust01), 0, 1), luff = clamp(num(s.luff), 0, 1);
    const area = clamp(num(s.mainFrac, 1), 0, 1) * 0.6 + clamp(1 - num(s.jibFurl), 0, 1) * 0.4;
    const k = kn / 20;

    // slow gust random walk (0.1-0.5 Hz retarget), on top of gust01
    R.gustT -= dt;
    if (R.gustT <= 0) { R.gust = Math.random(); R.gustT = 1 / (P.gustHz[0] + Math.random() * (P.gustHz[1] - P.gustHz[0])); }
    const gm = 1 + P.gustDepth * (R.gust - 0.5) * 2 * (0.3 + 0.7 * gust01) + 0.4 * gust01;

    // 1. wind body
    const body = P.bodyGain * Math.pow(k, P.bodyExp) * gm;
    N.bodyG.gain.setTargetAtTime(body, now, 0.15);
    const fc = P.bodyLP[0] * Math.pow(P.bodyLP[1] / P.bodyLP[0], clamp((kn - 5) / 30, 0, 1));
    N.bodyLP.frequency.setTargetAtTime(fc * (0.9 + 0.2 * R.gust), now, 0.2);
    N.hissG.gain.setTargetAtTime(P.hissGain * Math.pow(k, 2) * gm * sm(8, 30, kn), now, 0.2);
    N.hissBP.frequency.setTargetAtTime(P.hissBP[0] + (P.hissBP[1] - P.hissBP[0]) * clamp(kn / 40, 0, 1), now, 0.3);
    if (N.pan) {
      const rel = num(s.awa) - num(s.camYawRel);
      N.pan.pan.setTargetAtTime(clamp(Math.sin(rel) * P.panMax * sm(1, 8, kn / 1.5 + 2), -1, 1), now, 0.1);
    }

    // 2. buffeting: random amplitude flutter 2-12 Hz, depth grows above ~12 kn
    const bd = sm(P.buffetFrom, P.buffetFull, kn);
    R.bufT -= dt;
    if (R.bufT <= 0) {
      const hz = P.buffetHz[0] + Math.random() * (P.buffetHz[1] - P.buffetHz[0]) * (0.4 + 0.6 * bd);
      R.bufT = 0.5 / hz; R.buf = Math.random();
    }
    N.buffet.gain.setTargetAtTime(1 - 0.75 * bd * R.buf, now, 0.02);

    // 3. rigging whistle: f ~ v, drifting, fades in above ~18 kn, prominent in a gale
    const wl = sm(P.whistleFrom, P.whistleFull, kn);
    R.whT -= dt;
    if (R.whT <= 0) { R.whT = 1 + Math.random() * 2; R.wh[0] = Math.random(); R.wh[1] = Math.random(); R.wh[2] = Math.random(); }
    for (let i = 0; i < 3; i++) {
      const f = P.whistleBase[i] * clamp(kn / 25, 0.5, 2) * (0.96 + 0.08 * R.wh[i]);
      N.wf[i].frequency.setTargetAtTime(f, now, 0.4);
      // Q-boosted bandpass loses energy; gain scaled up with Q
      N.wg[i].gain.setTargetAtTime(P.whistleGain * wl * wl * (0.4 + 0.6 * R.wh[(i + 1) % 3]) * gm, now, 0.5);
    }

    // 4. sails
    const luffAmt = sm(P.crackFrom, 0.8, luff);
    N.rustG.gain.setTargetAtTime(P.rustleGain * Math.pow(k, 1.3) * area * (1 - luffAmt) * sm(2, 10, kn), now, 0.3);
    R.crack -= dt;
    if (luffAmt > 0.01 && kn > 2 && R.crack <= 0) {
      const rate = P.crackRate[0] + (P.crackRate[1] - P.crackRate[0]) * luff;
      R.crack = (1 / rate) * (0.4 + 1.2 * Math.random());
      const amp = P.crackGain * luff * k * k * area * (0.4 + 0.6 * Math.random());
      N.crackBP.frequency.setValueAtTime(1200 + Math.random() * 2200, now);
      burst(N.crackG, clamp(amp, 0, 1.2), 0.025 + 0.03 * Math.random(), now);
      burst(N.thumpG, clamp(amp * 0.8, 0, 1), 0.06, now);
    }

    // 5. halyard/shroud slaps: light air, roll-driven
    R.tap -= dt;
    if (R.tap <= 0) {
      R.tap = 0.8 + Math.random() * 3.5;
      const light = 1 - sm(P.tapUntil * 0.6, P.tapUntil, kn);
      const roll = clamp(Math.abs(num(s.heel)) / 0.15 + 0.3, 0, 1.5);
      if (light > 0.05 && Math.random() < 0.7) {
        N.tapBP.frequency.setValueAtTime(700 + Math.random() * 900, now);
        burst(N.tapG, P.tapGain * light * roll * (0.4 + 0.6 * Math.random()), 0.012, now);
      }
    }
  }
  return api;
}
