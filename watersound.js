// Procedural water-along-the-hull sound: rush/hiss, bow-wave chuckle, bow slaps, low-speed lapping. No assets.
// Usage: const ws = createWaterSound(); ws.start() on a user gesture; ws.update(dt, { speed, crest, slamHit, slam, heel, camDist }) per frame.
//   speed m/s; crest 0..1.5 and slamHit 0..1 (one-frame impulse) come from createBowWave().update(); camDist in boat-lengths/10 (i.e. metres / (LOA/10)).
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

// ---- tuning constants ----
export const TUNE = {
  master: 0.4,                  // bus gain (wind master is 0.55; water sits under it)
  rushGain: 0.5, rushExp: 1.5, rushRef: 4,  // body level at rushRef m/s ~ (v/ref)^exp
  rushLP: [250, 2800],          // body lowpass Hz at ~0 -> 8 m/s
  hissGain: 0.16, hissBP: [1800, 5200],
  lapFloor: 0.012,              // faint lapping noise at rest
  chuckleGain: 0.22, chuckleBP: [420, 1100], chuckleLfo: [6, 13], chuckleDepth: 0.85,
  slapGain: 0.7, slapCool: 0.15, slapHz: [350, 1500],
  plopGain: 0.28, plopEvery: [0.7, 2.6], plopUntil: 2.5, // m/s: plops fade out by here
  distRef: 3, distFall: 14,     // camDist attenuation: 1/(1 + (d-ref)/fall), floor distMin
  distMin: 0.15, distLPFar: 1500, // Hz lowpass at max distance
};

export function createWaterSound() {
  let ctx = null, N = null, muted = false;
  const api = { start, update, setMuted, get muted() { return muted; } };
  const R = { plop: 1, slap: 0, lfoT: 0 };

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
  function burst(g, peak, decay, now, attack = 0.004) {
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(peak, now + attack);
    g.gain.setTargetAtTime(0, now + attack + 0.002, decay);
  }

  function start(existing) {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    ctx = existing || (AC ? new AC() : null);
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const brown = noiseBuf('brown'), white = noiseBuf('white');
    // bus -> distance lowpass -> distance gain -> compressor -> mute -> destination
    const out = gain(muted ? 0 : 1), comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.005; comp.release.value = 0.25;
    const dist = gain(1), distLP = filt('lowpass', 20000, 0.5), bus = gain(TUNE.master);
    bus.connect(distLP); distLP.connect(dist); dist.connect(comp); comp.connect(out); out.connect(ctx.destination);
    // 1. rush: brown body + white hiss, plus the constant faint lapping floor
    const rushLP = filt('lowpass', 250, 0.7), rushG = gain(0); src(brown).connect(rushLP); rushLP.connect(rushG); rushG.connect(bus);
    const hissBP = filt('bandpass', 2000, 0.6), hissG = gain(0); src(white).connect(hissBP); hissBP.connect(hissG); hissG.connect(bus);
    const floorLP = filt('lowpass', 500, 0.7), floorG = gain(TUNE.lapFloor); src(brown).connect(floorLP); floorLP.connect(floorG); floorG.connect(bus);
    // 2. chuckle: band-passed noise, amplitude-modulated by two slow-ish LFOs (summed into the gain param)
    const chBP = filt('bandpass', 600, 3), chG = gain(0);
    src(white).connect(chBP); chBP.connect(chG); chG.connect(bus);
    const lfo = [0, 1].map((i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = i ? 8.7 : 6.3; const d = gain(0); o.connect(d); d.connect(chG.gain); o.start(); return { o, d }; });
    // 3. slaps: crack (bandpass) + thump (lowpass) + splash tail (highpass), shared noise
    const sn = src(white);
    const slBP = filt('bandpass', 800, 1.2), slG = gain(0), thLP = filt('lowpass', 180, 0.7), thG = gain(0), spHP = filt('highpass', 2500, 0.7), spG = gain(0);
    sn.connect(slBP); slBP.connect(slG); slG.connect(bus); sn.connect(thLP); thLP.connect(thG); thG.connect(bus); sn.connect(spHP); spHP.connect(spG); spG.connect(bus);
    // 4. plops: high-Q bandpass noise with a rising pitch sweep
    const plBP = filt('bandpass', 350, 9), plG = gain(0); src(white).connect(plBP); plBP.connect(plG); plG.connect(bus);
    N = { out, dist, distLP, rushLP, rushG, hissBP, hissG, chBP, chG, lfo, slBP, slG, thG, spG, plBP, plG };
  }

  function setMuted(m) {
    muted = !!m;
    if (N) N.out.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.05);
  }

  function update(dt, s) {
    if (!ctx || !N) return;
    dt = clamp(num(dt), 0, 0.25);
    const now = ctx.currentTime, P = TUNE, v = clamp(num(s.speed), 0, 30), k = v / P.rushRef;
    const crest = clamp(num(s.crest), 0, 1.5), heel = clamp(Math.abs(num(s.heel)) / 0.35, 0, 1), hit = num(s.slamHit);
    // distance attenuation
    const d = num(s.camDist, 3), att = clamp(1 / (1 + Math.max(0, d - P.distRef) / P.distFall), P.distMin, 1);
    N.dist.gain.setTargetAtTime(att, now, 0.1);
    N.distLP.frequency.setTargetAtTime(20000 * Math.pow(P.distLPFar / 20000, 1 - att), now, 0.2);
    // 1. rush: louder + brighter with speed, a bit more when heeled
    const hv = sm(0.3, 1.2, v), rush = P.rushGain * Math.pow(k, P.rushExp) * (1 + 0.3 * heel) * hv;
    N.rushG.gain.setTargetAtTime(rush, now, 0.2);
    N.rushLP.frequency.setTargetAtTime(P.rushLP[0] * Math.pow(P.rushLP[1] / P.rushLP[0], clamp(v / 8, 0, 1)), now, 0.25);
    N.hissG.gain.setTargetAtTime(P.hissGain * k * k * sm(1, 4, v), now, 0.25);
    N.hissBP.frequency.setTargetAtTime(P.hissBP[0] + (P.hissBP[1] - P.hissBP[0]) * clamp(v / 8, 0, 1), now, 0.3);
    // 2. chuckle follows crest height; LFO rate wanders, depth keeps it gurgly
    const ch = P.chuckleGain * clamp(crest, 0, 1.2) * sm(1, 2.5, v);
    N.chG.gain.setTargetAtTime(ch * (1 - P.chuckleDepth * 0.5), now, 0.1);
    N.chBP.frequency.setTargetAtTime(P.chuckleBP[0] + (P.chuckleBP[1] - P.chuckleBP[0]) * clamp(crest, 0, 1), now, 0.15);
    R.lfoT -= dt;
    if (R.lfoT <= 0) {
      R.lfoT = 0.4 + Math.random() * 0.8;
      for (let i = 0; i < 2; i++) N.lfo[i].o.frequency.setTargetAtTime(P.chuckleLfo[0] + Math.random() * (P.chuckleLfo[1] - P.chuckleLfo[0]) * (0.6 + 0.4 * crest), now, 0.2);
    }
    for (let i = 0; i < 2; i++) N.lfo[i].d.gain.setTargetAtTime(ch * P.chuckleDepth * 0.5, now, 0.1);
    // 3. slaps on bow slam (rate-limited, randomised)
    R.slap -= dt;
    if (hit > 0 && R.slap <= 0) {
      R.slap = P.slapCool;
      const a = P.slapGain * (0.35 + 0.65 * hit) * (0.75 + 0.5 * Math.random()), f = P.slapHz[0] + Math.random() * (P.slapHz[1] - P.slapHz[0]) * (0.5 + 0.5 * hit);
      N.slBP.frequency.setValueAtTime(f, now);
      burst(N.slG, a, 0.03 + 0.04 * Math.random(), now);
      burst(N.thG, a * 0.9, 0.05 + 0.04 * hit, now);
      burst(N.spG, a * 0.5, 0.08 + 0.12 * hit * Math.random(), now, 0.012);
    }
    // 4. lapping plops at low speed
    R.plop -= dt;
    if (R.plop <= 0) {
      R.plop = P.plopEvery[0] + Math.random() * (P.plopEvery[1] - P.plopEvery[0]);
      const calm = 1 - sm(P.plopUntil * 0.4, P.plopUntil, v);
      if (calm > 0.05 && Math.random() < 0.8) {
        const f = 220 + Math.random() * 380;
        N.plBP.frequency.cancelScheduledValues(now); N.plBP.frequency.setValueAtTime(f, now); N.plBP.frequency.exponentialRampToValueAtTime(f * 1.7, now + 0.09);
        burst(N.plG, P.plopGain * calm * (0.3 + 0.7 * Math.random()), 0.03 + 0.03 * Math.random(), now, 0.008);
      }
    }
  }
  return api;
}
