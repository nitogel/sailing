// rigsound.js - the boat's own noises: creaking wood and rope, halyards on the mast, winch pawls, the boom on a gybe,
// a sail snapping full, the hull groaning on a slam. No assets and no loops: every sound is synthesised when it happens,
// as excitation impulses rung through a few damped resonators (modes), so no two are the same.
// Usage: const rs = createRigSound(); rs.start(audioContext) on a user gesture; rs.update(dt, {...}) ~20 times a second.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

// peak level of each sound at strength 1 (the wind body is ~0.1 rms at 20 kn; these stay transient and under it)
export const GAIN = { creak: 0.09, rope: 0.06, tap: 0.06, click: 0.045, boom: 0.22, snap: 0.14, groan: 0.13 };

// ---- synthesis (pure: unit-tested in node) ----
// modes: [Hz, decay s, level]. wood = Endeavour: timber and wire on steel, longer and lower; else a glass hull and alloy: drier.
const MODES = {
  creak: { wood: [[190, 0.05, 1], [430, 0.035, 0.8], [910, 0.022, 0.6], [1730, 0.012, 0.3]], grp: [[620, 0.012, 1], [1350, 0.008, 0.7], [2550, 0.005, 0.4]] },
  rope: { wood: [[520, 0.012, 1], [1150, 0.008, 0.8], [2300, 0.005, 0.5]], grp: [[760, 0.008, 1], [1600, 0.006, 0.8], [3100, 0.004, 0.5]] },
  tap: { wood: [[880, 0.11, 1], [1480, 0.08, 0.7], [2390, 0.05, 0.4]], grp: [[1870, 0.06, 1], [3060, 0.04, 0.6], [4720, 0.025, 0.35]] },   // steel mast / alloy tube
  click: { wood: [[1700, 0.006, 1], [3400, 0.004, 0.6]], grp: [[2600, 0.004, 1], [4300, 0.003, 0.7]] },
  boom: { wood: [[58, 0.22, 1], [121, 0.15, 0.7], [247, 0.09, 0.4], [690, 0.05, 0.15]], grp: [[82, 0.13, 1], [176, 0.09, 0.6], [520, 0.04, 0.2], [1900, 0.03, 0.1]] },
  snap: { wood: [[110, 0.05, 0.6], [900, 0.012, 1], [2100, 0.008, 0.8]], grp: [[140, 0.04, 0.6], [1300, 0.01, 1], [3200, 0.007, 0.8]] },
  groan: { wood: [[72, 0.12, 1], [133, 0.09, 0.8], [260, 0.05, 0.5], [610, 0.025, 0.2]], grp: [[104, 0.06, 1], [215, 0.045, 0.6], [480, 0.02, 0.25]] },
};

// -> Float32Array, peak 1
export function synth(kind, strength, wood, sr, rnd = Math.random) {
  const stick = kind === 'creak' || kind === 'rope' || kind === 'groan';
  const dur = stick ? (kind === 'groan' ? 0.5 + 0.7 * strength : kind === 'rope' ? 0.12 + 0.3 * rnd() : 0.2 + 0.55 * rnd() * (wood ? 1 : 0.6))
    : kind === 'boom' ? 0.7 : kind === 'tap' ? 0.35 : kind === 'snap' ? 0.2 : 0.04;
  const n = Math.ceil(sr * (dur + 0.12)), x = new Float32Array(n), y = new Float32Array(n);
  // excitation
  if (stick) {   // stick-slip: a jittery train of little releases whose rate glides as the load comes on and off
    const r0 = (kind === 'groan' ? 16 : kind === 'rope' ? 80 : 32) * (0.7 + 0.8 * rnd()), r1 = r0 * (0.5 + 1.8 * rnd());
    for (let s = 0; s < dur;) {
      const k = s / dur, env = Math.sin(Math.PI * k) ** 0.7;
      x[Math.floor(s * sr)] += env * (0.3 + rnd() * 0.7);
      s += (0.75 + 0.5 * rnd()) / (r0 + (r1 - r0) * k * k);
    }
  } else {       // a blow: one sample, plus a short burst of noise for the contact
    const hit = kind === 'snap' ? 0.012 : kind === 'boom' ? 0.01 : 0.0015;
    x[0] = 1;
    for (let i = 0; i < sr * hit; i++) x[i] += (rnd() * 2 - 1) * 0.5 * (1 - i / (sr * hit));
  }
  // resonators: two-pole, each mode detuned a few percent so no two sounds ring alike
  for (const [f0, tau, lvl] of MODES[kind][wood ? 'wood' : 'grp']) {
    const f = f0 * (0.93 + 0.14 * rnd()), r = Math.exp(-1 / (tau * sr)), c = 2 * r * Math.cos(2 * Math.PI * f / sr), g = lvl * Math.sin(2 * Math.PI * f / sr);
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) { const v = c * a - r * r * b + x[i] * g; b = a; a = v; y[i] += v; }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(y[i]));
  const fade = Math.floor(sr * 0.02);
  for (let i = 0; i < n; i++) y[i] *= (peak ? 1 / peak : 0) * Math.min(1, (n - 1 - i) / fade);
  return y;
}

// ---- what makes a noise, and when (pure) ----
// update(dt, s): s = { aws m/s, awa rad, heel rad, speed m/s, sheet 0..1, jibFurl 0..1, mainFrac 0..1, boom rad, mainFlap, jibFlap 0..1, slamHit 0..1 }
export function rigEvents(play, rnd = Math.random) {
  let heel0 = null, load0 = 0, heelS = 0, loadS = 0, sheet0 = 0, furl0 = 0, side = 0, luffT = 0, creakT = 2, tapT = 1, groanT = 0, boomT = 0, travel = 0;
  return (dt, s) => {
    const aws = num(s.aws), heel = num(s.heel), speed = num(s.speed), sheet = num(s.sheet), furl = num(s.jibFurl), main = num(s.mainFrac, 1);
    const load = clamp(aws * aws / 150, 0, 1) * (0.6 * main + 0.4 * (1 - furl));   // sail force on the gear
    if (heel0 === null) { heel0 = heelS = heel; load0 = loadS = load; sheet0 = sheet; furl0 = furl; }
    // creaks: the gear complains when heel or load really change (a puff, a turn), not at every wave; rarely otherwise
    const lp = Math.min(1, dt / 2); heelS += (heel - heelS) * lp; loadS += (load - loadS) * lp;
    creakT -= dt;
    if (creakT <= 0) {
      const d = Math.abs(heelS - heel0), l = Math.abs(loadS - load0);
      if (d > 0.07 || l > 0.22 || rnd() < dt * (0.01 + 0.03 * load)) {
        play(rnd() < 0.35 + 0.3 * load ? 'rope' : 'creak', clamp(0.25 + load * 0.4 + d * 3 + l, 0, 1) * (0.5 + 0.5 * rnd()));
        heel0 = heelS; load0 = loadS; creakT = 3 + 5 * rnd();
      }
    }
    // halyards tap the mast when nothing holds them quiet: moored, or head to wind with the sails shaking
    tapT -= dt;
    if (tapT <= 0) {
      const slack = speed < 0.8 || Math.max(num(s.mainFlap), num(s.jibFlap)) > 0.6;
      if (slack && aws > 2.5) {
        play('tap', clamp(0.2 + aws / 16, 0, 1) * (0.4 + 0.6 * rnd()));
        tapT = rnd() < 0.35 ? 0.12 + 0.1 * rnd() : (0.5 + 5 * rnd() * rnd()) * clamp(8 / aws, 0.4, 2);   // often twice in a row
      } else tapT = 1;
    }
    // winch pawls: one click per notch of sheet or furling line hauled; easing runs quieter
    const ds = sheet - sheet0, df = furl - furl0; sheet0 = sheet; furl0 = furl;
    travel += Math.abs(ds) + Math.abs(df);
    if (travel >= 0.016) { const n = Math.min(3, Math.floor(travel / 0.016)); travel %= 0.016; for (let i = 0; i < n; i++) play('click', (ds < 0 || df > 0 ? 1 : 0.45) * (0.6 + 0.4 * rnd()), i * 0.03); }
    // the boom coming across: hard downwind (a gybe), a knock in a tack
    boomT -= dt;
    const b = num(s.boom), now = b > 0.12 ? 1 : b < -0.12 ? -1 : 0;
    if (now) {
      if (side && now !== side && boomT <= 0 && main > 0.05 && aws > 1.5) {
        const gybe = Math.abs(num(s.awa)) > 1.75;
        play('boom', clamp((gybe ? 0.5 : 0.12) + aws / (gybe ? 20 : 60), 0, 1)); boomT = 1.5;
      }
      side = now;
    }
    // a sail that was shaking and fills: snap
    const flap = Math.max(num(s.mainFlap) * (main > 0.05 ? 1 : 0), num(s.jibFlap) * (furl < 0.9 ? 1 : 0));
    if (flap > 0.6) luffT = Math.min(luffT + dt, 1);
    else if (flap < 0.25) { if (luffT > 0.5 && aws > 4) play('snap', clamp(aws / 14, 0.25, 1)); luffT = 0; }
    groanT -= dt;
    if (num(s.slamHit) > 0.25 && groanT <= 0) { play('groan', clamp(num(s.slamHit), 0, 1)); groanT = 3 + 3 * rnd(); }
  };
}

export function createRigSound(wood = typeof location !== 'undefined' && new URLSearchParams(location.search).get('boat') === 'endeavour') {
  let ctx = null, out = null, muted = false;
  function play(kind, strength, delay = 0) {
    const data = synth(kind, strength, wood, ctx.sampleRate), buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.getChannelData(0).set(data);
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf;
    g.gain.value = GAIN[kind] * (0.3 + 0.7 * strength);
    s.connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = (Math.random() - 0.5) * 0.8; g.connect(p); p.connect(out); } else g.connect(out);
    s.start(ctx.currentTime + delay);
  }
  const events = rigEvents(play);
  return {
    start(shared) {
      if (!ctx) {
        ctx = shared; if (!ctx) return;
        out = ctx.createGain(); out.gain.value = muted ? 0 : 1; out.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    },
    setMuted(m) { if (muted === !!m) return; muted = !!m; if (out) out.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.05); },
    get muted() { return muted; },
    update(dt, s) { if (ctx && !muted && ctx.state === 'running') events(clamp(num(dt), 0, 0.25), s); },
  };
}
