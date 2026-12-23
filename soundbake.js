// soundbake.js - the game's sounds, synthesised once at load. audio.js lays real recordings (sounds/) over some of them. Pure: it runs in a worker,
// soundbake.test.mjs in node. Water is thousands of ringing air bubbles, as in the sea (Minnaert: a bubble of radius r rings at 3 / r Hz);
// wind is turbulence over wires; sails, hull, engine and drops are blows on damped resonators; thunder is a bolt heard piece by piece.
// bake(emit): emit(name, { sr, ch: [Float32Array, ...] }) for every sound. LOOPS join end to start without a seam, SHOTS come in variants.
const TAU = Math.PI * 2;
const prng = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const logr = (r, a, b) => a * (b / a) ** r();   // evenly spread over the octaves
const bump = (u) => Math.sin(Math.PI * u) ** 2;

// ---- building blocks. Everything writes round the end of the buffer, so a loop has no seam; one-shots are long enough not to wrap ----
// a smooth random curve round the loop, in octaves from `hz` up: mean 0, mostly within -1..1. exp(k * turb) is how gusts and surges are spread
function turb(r, sec, hz, oct = 4, roll = 0.72) {
  const w = []; let s = 0;
  for (let o = 0; o < oct; o++) { const k = Float32Array.from({ length: Math.max(3, Math.round(sec * hz * 2 ** o)) }, () => r() * 2 - 1), a = roll ** o; w.push([k, a]); s += a * a; }
  s = 1.6 / Math.sqrt(s);
  return (u) => { let v = 0; for (const [k, a] of w) { const x = u * k.length, i = Math.floor(x), f = x - i, e = f * f * (3 - 2 * f); v += a * (k[i % k.length] * (1 - e) + k[(i + 1) % k.length] * e); } return v * s; };
}
// filtered noise ('lp' 'bp' 'hp'; f Hz and g level may be functions of the phase 0..1): the whole loop, or a burst of `dur` s at `at`
function noise(out, sr, r, type, f, q, g, at = 0, dur = 0) {
  const n = out.length, m = dur ? Math.min(n, Math.ceil(dur * sr)) : n, o = Math.floor(at * sr), w = Float32Array.from({ length: m }, () => r() * 2 - 1);
  const F = typeof f === 'function', G = typeof g === 'function', k = 1 / q, lp = type === 'lp', bp = type === 'bp';
  let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0, lv = dur ? 0 : G ? g(0) : g, to = lv;
  for (let i = dur ? 0 : -(sr >> 2); i < m; i++) {   // a loop starts with a run-in, so its filter is where it was at the end
    const j = i < 0 ? i + m : i;
    if (!(i & 15)) { const u = j / m, t = Math.tan(Math.PI * Math.min(0.45, (F ? f(u) : f) / sr)); a1 = 1 / (1 + t * (t + k)); a2 = t * a1; a3 = t * a2; to = G ? g(u) : g; }
    lv += (to - lv) * 0.06;
    const v3 = w[j] - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    if (i >= 0) out[(o + i) % n] += lv * (lp ? v2 : bp ? v1 * k : w[j] - k * v1 - v2);
  }
}
// a damped sine; `rise` bends it: + up, - down (at most an octave), in its own decay time
function ping(out, sr, at, f, tau, amp, rise = 0) {
  const n = out.length, m = Math.min(n, Math.ceil(sr * tau * 6)), k = Math.exp(-1 / (tau * sr)), o = Math.floor(at * sr), w0 = TAU * f / sr, dw = w0 * rise / (tau * sr);
  for (let i = 0, ph = 0, w = w0, e = amp; i < m; i++) { out[(o + i) % n] += Math.sin(ph) * e; ph += w; w = Math.max(w0 / 2, w + dw); e *= k; }
}
const bubble = (out, sr, at, f, amp, rise = 0) => ping(out, sr, at, f, 1 / (0.0433 * f + 0.0072 * (f / 3) ** 1.5), amp, rise);   // damping of a bubble: heat, sound and viscosity
const strike = (out, sr, r, at, modes, amp) => { for (const [f, tau, l] of modes) ping(out, sr, at, f * (0.96 + 0.08 * r()), tau, amp * l); };
// a steady tone with soft ends, from f0 to f1
function tone(out, sr, at, dur, f0, f1, amp) {
  const m = Math.ceil(dur * sr), o = Math.floor(at * sr);
  for (let i = 0, ph = 0; i < m; i++) { const u = i / m; ph += TAU * (f0 + (f1 - f0) * u) / sr; out[(o + i) % out.length] += Math.sin(ph) * amp * Math.sqrt(bump(u)); }
}
// two-pole resonators driven by x: modes [Hz, decay s, level], each a few percent off so no two sounds ring alike (rigsound.js uses it live)
export function ring(x, modes, sr, r) {
  const n = x.length, y = new Float32Array(n);
  for (const [f0, tau, lvl] of modes) {
    const f = f0 * (0.93 + 0.14 * r()), d = Math.exp(-1 / (tau * sr)), c = 2 * d * Math.cos(TAU * f / sr), g = lvl * Math.sin(TAU * f / sr);
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) { const v = c * a - d * d * b + x[i] * g; b = a; a = v; y[i] += v; }
  }
  return y;
}

// ---- parts used more than once ----
const drop = (o, sr, r, at, amp) => { const f = logr(r, 480, 1500); ping(o, sr, at, f, 0.005, amp); ping(o, sr, at, f * 2.7, 0.0025, amp * 0.8); noise(o, sr, r, 'hp', 2500, 0.7, (u) => amp * 0.7 * (1 - u), at, 0.004); };   // a drop on a hard deck
function splashes(o, sr, r, s, at = 0) {   // water thrown up and falling back, s = 0..1 how much
  noise(o, sr, r, 'bp', (u) => 2700 - 1500 * u, 0.45, (u) => (0.6 + 0.4 * s) * Math.min(1, u / 0.07) * Math.exp(-3.6 * u) * (1 - u), at + 0.02, 0.6 + 1.2 * s);
  noise(o, sr, r, 'hp', 5200, 0.7, (u) => 0.2 * Math.min(1, u / 0.1) * Math.exp(-3 * u) * (1 - u), at + 0.04, 0.7 + 1.2 * s);
  for (let i = 0; i < 130 + 480 * s; i++) { const f = logr(r, 330, 3600), x = r() ** 1.4; bubble(o, sr, at + 0.04 + (0.45 + 1.2 * s) * x, f, 0.24 * (600 / f) ** 0.5 * r() * (1 - x) ** 1.3, r() < 0.3 ? 0.08 : 0); }
  for (let i = 0; i < 30 + 200 * s; i++) ping(o, sr, at + 0.35 + 0.25 * s + (0.35 + 0.9 * s) * r() * r(), logr(r, 1700, 6500), 0.0022, 0.12 * r() ** 2);   // the drops coming down again
}
function diesel(o, sr, r, rpm, load) {   // four cylinders, two firings a turn: a blow down the exhaust, the knock of the block, water spat out of the pipe
  const fire = 30 / rpm, n = Math.round(o.length / sr / fire), c = [1, 0.86, 1.06, 0.93];
  for (let i = 0; i < n; i++) {
    const at = (i + 0.03 * r()) * fire, a = c[i % 4] * (0.9 + 0.2 * r());
    ping(o, sr, at, 58 + 14 * load, 0.018, 0.9 * a); ping(o, sr, at, 121, 0.012, 0.5 * a); ping(o, sr, at, 214, 0.008, (0.2 + 0.3 * load) * a);
    strike(o, sr, r, at + 0.001, [[470, 0.006, 0.26], [905, 0.0045, 0.2], [1640, 0.003, 0.15], [2900, 0.0018, 0.09]], a * (1 - 0.35 * load));
    ping(o, sr, at + fire * 0.5, 3300, 0.0011, 0.05 * r());
    noise(o, sr, r, 'bp', 520 + 500 * r(), 0.7, (u) => (0.05 + 0.16 * r() * r()) * (1 - u) * Math.min(1, u * 8), at + 0.004, fire * 0.85);
  }
  noise(o, sr, r, 'lp', 260, 0.7, 0.1 + 0.1 * load);
}

// ---- loops: name: [sample rate, seconds, channels, (ch, sr, r, sec) => fill]. Mono ones are placed in 3D, stereo ones are all around ----
export const LOOPS = {
  lap: [32000, 13, 1, ([o], sr, r, sec) => {   // ripples clucking under a still hull
    for (let t = 0; t < sec; t += 0.3 + 1.2 * r()) {
      const big = r() ** 2, w = 0.12 + 0.3 * big;
      for (let i = 0; i < 6 + 24 * big; i++) { const f = logr(r, 260, 1500) * (1 - 0.3 * big); bubble(o, sr, t + w * (r() + r()), f, (0.2 + 0.8 * r()) * (500 / f) ** 0.5, r() < 0.4 ? 0.04 + 0.1 * r() : 0); }
      noise(o, sr, r, 'bp', (u) => 450 + 900 * bump(u), 0.8, (u) => 0.16 * (0.3 + big) * bump(u), t, w * 2.4);
    }
    for (let i = 0; i < sec * 16; i++) bubble(o, sr, r() * sec, logr(r, 700, 3200), 0.12 * r());
  }],
  gurgle: [32000, 11, 1, ([o], sr, r, sec) => {   // the chuckle at the bow and under the transom
    const m = turb(r, sec, 1.1);
    for (let t = 0; t < sec;) { const u = t / sec, f = 270 * 11 ** (r() ** 1.35) * (0.7 + 0.6 * r()); bubble(o, sr, t, f, (400 / f) ** 0.4 * r() ** 2, r() < 0.25 ? 0.08 : 0); t -= Math.log(r() + 1e-9) / (190 * Math.exp(1.1 * m(u))); }
    noise(o, sr, r, 'bp', 850, 0.5, (u) => 0.07 * Math.exp(m(u)));
  }],
  rush: [44100, 12, 1, ([o], sr, r, sec) => {   // foam and water tearing along the topsides
    const m = turb(r, sec, 1.5, 5), hi = turb(r, sec, 3, 4), lo = turb(r, sec, 0.8, 4);
    for (let i = 0; i < sec * 1500; i++) { const t = r() * sec, f = 760 * 10 ** (r() ** 0.8) * (0.5 + 0.9 * r()); bubble(o, sr, t, f, 0.5 * (1200 / f) ** 0.6 * r() ** 3 * Math.exp(0.7 * m(t / sec))); }
    noise(o, sr, r, 'bp', (u) => 1500 * Math.exp(0.25 * m(u)), 0.45, (u) => 0.13 * Math.exp(0.6 * m(u)));
    noise(o, sr, r, 'hp', 4600, 0.6, (u) => 0.04 * Math.exp(0.8 * hi(u)));
    noise(o, sr, r, 'bp', 560, 0.5, (u) => 0.08 * Math.exp(0.6 * m(u))); noise(o, sr, r, 'lp', 380, 0.6, (u) => 0.22 * Math.exp(0.7 * lo(u)));
  }],
  roar: [22050, 14, 2, (ch, sr, r, sec) => {   // the weight of the water: speed felt through the hull, big seas
    const all = turb(r, sec, 0.3, 3);
    for (const o of ch) {
      const a = turb(r, sec, 0.7, 5), b = turb(r, sec, 1.1, 4);
      noise(o, sr, r, 'lp', 150, 0.7, (u) => 0.55 * Math.exp(0.7 * a(u) + 0.4 * all(u)));
      noise(o, sr, r, 'bp', 330, 0.6, (u) => 0.2 * Math.exp(0.8 * b(u) + 0.4 * all(u)));
      for (let i = 0; i < sec * 12; i++) bubble(o, sr, r() * sec, logr(r, 110, 420), 0.3 * r() ** 2);
    }
  }],
  sea: [44100, 20, 2, (ch, sr, r, sec) => {   // wavelets and small crests breaking, near and far, left and right
    for (const o of ch) { const m = turb(r, sec, 0.4, 5); noise(o, sr, r, 'bp', (u) => 520 * Math.exp(0.3 * m(u)), 0.4, (u) => 0.05 * Math.exp(0.7 * m(u))); }
    for (let i = 0; i < 34; i++) {
      const at = (i + r()) * sec / 34, dur = 1.2 + 2.2 * r(), a = 0.28 * r() ** 1.6 + 0.03, pan = r(), top = logr(r, 1300, 2900), g = (u) => a * (u < 0.3 ? bump(u / 0.6) : Math.exp(-4 * (u - 0.3)) * (1 - u) / 0.7);
      ch.forEach((o, c) => { const side = Math.sqrt(c ? pan : 1 - pan); noise(o, sr, r, 'bp', (u) => 500 + top * Math.min(1, u * 3) * (1 - 0.6 * u), 0.55, (u) => side * g(u), at, dur);
        for (let k = 0; k < 90; k++) { const u = 0.2 + 0.7 * r(); bubble(o, sr, at + u * dur, logr(r, 600, 5000), side * g(u) * 0.8 * r()); } });
    }
  }],
  surf: [32000, 27, 1, ([o], sr, r, sec) => {   // small waves on rock and pebbles: the heave, the break, stones rolling back
    const m = turb(r, sec, 0.5); noise(o, sr, r, 'bp', 750, 0.4, (u) => 0.05 * Math.exp(0.7 * m(u))); for (let i = 0; i < sec * 22; i++) bubble(o, sr, r() * sec, logr(r, 380, 2600), 0.14 * r() ** 2);
    for (let w = 0; w < 5; w++) {
      const at = (w + 0.5 * r()) * sec / 5, a = 0.6 + 0.6 * r();
      noise(o, sr, r, 'lp', 230, 0.7, (u) => 0.8 * a * bump(u), at, 2.6);
      noise(o, sr, r, 'bp', (u) => 420 + 1500 * bump(Math.min(1, u * 1.4)), 0.45, (u) => 0.5 * a * Math.min(1, u / 0.18) ** 2 * Math.exp(-3 * u) * (1 - u), at + 0.9, 3);
      noise(o, sr, r, 'bp', (u) => 2600 + 1800 * u, 0.5, (u) => 0.17 * a * bump(u ** 0.6), at + 1.3, 4);
      for (let i = 0; i < 700; i++) { const u = r(); ping(o, sr, at + 1.9 + 2.9 * u, logr(r, 1500, 6500), 0.001 + 0.003 * r(), 0.3 * a * bump(u) * r() ** 4); }
      for (let i = 0; i < 160; i++) bubble(o, sr, at + 1.1 + 2.5 * r(), logr(r, 400, 3000), 0.1 * a * r());
    }
  }],
  wind: [32000, 17, 2, (ch, sr, r, sec) => {   // each band surges by itself, and they surge together now and then: that is what tells wind from hiss
    const all = turb(r, sec, 0.22, 3);
    for (const o of ch) for (const [type, f, q, g, k, hz] of [['lp', 115, 0.6, 0.5, 0.85, 2], ['bp', 240, 0.5, 0.3, 0.6, 0.5], ['bp', 560, 0.6, 0.17, 0.75, 0.6], ['bp', 1250, 0.7, 0.085, 0.9, 0.8], ['bp', 2900, 0.7, 0.032, 1, 1.1]]) {
      const m = turb(r, sec, hz, 5); noise(o, sr, r, type, (u) => f * Math.exp(0.22 * m(u)), q, (u) => g * Math.exp(k * m(u) + 0.35 * all(u)));
    }
  }],
  air: [44100, 13, 2, (ch, sr, r, sec) => {   // the hiss in your ears
    for (const o of ch) { const a = turb(r, sec, 1.4, 5), b = turb(r, sec, 2.2, 4); noise(o, sr, r, 'hp', 2600, 0.6, (u) => 0.1 * Math.exp(0.8 * a(u))); noise(o, sr, r, 'bp', (u) => 4800 * Math.exp(0.2 * b(u)), 0.8, (u) => 0.12 * Math.exp(b(u))); }
  }],
  howl: [22050, 19, 2, ([l, right], sr, r, sec) => {   // wires singing at 12 m/s (0.2 v / d: 14 to 5 mm), each now and then. Played faster in more wind, the pitch follows it as it does aloft
    [171, 200, 240, 300, 343, 400, 480].forEach((f0, i) => {
      const o = new Float32Array(l.length), on = turb(r, sec, 0.3, 3), m = turb(r, sec, 0.4, 5), g = (u) => Math.max(0, on(u) + 0.35) ** 1.5 * (300 / f0) ** 0.3, f = (u) => f0 * (1 + 0.035 * m(u)), pan = (i * 0.37 + 0.2) % 1;
      noise(o, sr, r, 'bp', f, 42, g); noise(o, sr, r, 'bp', (u) => 2.01 * f(u), 40, (u) => 0.22 * g(u));
      for (let j = 0; j < o.length; j++) { l[j] += o[j] * Math.sqrt(1 - pan); right[j] += o[j] * Math.sqrt(pan); }
    });
  }],
  flutter: [32000, 9, 1, ([o], sr, r, sec) => {   // the leech of a sail shivering
    const m = turb(r, sec, 0.9, 3);
    for (let t = 0; t < sec - 0.03; t += (0.75 + 0.5 * r()) / 15) { const a = Math.exp(0.8 * m(t / sec)) * (0.6 + 0.6 * r()); noise(o, sr, r, 'bp', logr(r, 700, 1900), 0.7, (u) => a * Math.min(1, u * 8) * (1 - u) ** 2, t, 0.05); ping(o, sr, t, 95 + 60 * r(), 0.013, 0.13 * a); }
  }],
  rain: [44100, 11, 2, (ch, sr, r, sec) => {   // on the sea
    for (const o of ch) { const m = turb(r, sec, 0.5, 4); noise(o, sr, r, 'hp', 3600, 0.6, (u) => 0.12 * Math.exp(0.15 * m(u))); noise(o, sr, r, 'bp', 1400, 0.4, 0.05);
      for (let i = 0; i < sec * 300; i++) ping(o, sr, r() * sec, logr(r, 2200, 9500), 0.0013, 0.5 * r() ** 4);
      for (let i = 0; i < sec * 26; i++) bubble(o, sr, r() * sec, logr(r, 900, 2800), 0.18 * r() ** 2, 0.1); }
  }],
  deck: [44100, 9, 1, ([o], sr, r, sec) => { for (let i = 0; i < sec * 48; i++) drop(o, sr, r, r() * sec, r() ** 3); }],   // rain on the deck and the sprayhood
  cicada: [44100, 10, 2, (ch, sr, r, sec) => {   // Cicada orni, a pine wood full of them: bursts of clicks near 4.7 kHz, five or six a second
    for (let k = 0; k < 8; k++) {
      const n = Math.round(sec * (4.8 + 1.5 * r())), f = 4300 + 1100 * r(), a = 0.25 + 0.75 * r() ** 2, pan = r(), on = turb(r, sec, 0.2, 2);
      for (let i = 0; i < n; i++) { const g = a * Math.min(1, Math.max(0, on(i / n) * 2 + 1.4)); if (g > 0.02) for (let p = 0; p < 20; p++) { const e = g * bump((p + 1) / 22), at = (i + 0.027 * p) * sec / n;
        ch.forEach((o, c) => { const s = e * Math.sqrt(c ? pan : 1 - pan); ping(o, sr, at, f, 0.0018, s); ping(o, sr, at, f * 0.8, 0.0013, s * 0.4); }); } }
    }
  }],
  night: [32000, 19, 2, (ch, sr, r, sec) => {   // crickets, and two scops owls calling to each other: one short whistle every three seconds
    const at2 = (at, dur, f0, f1, a, pan) => ch.forEach((o, c) => tone(o, sr, at, dur, f0, f1, a * Math.sqrt(c ? pan : 1 - pan)));
    for (let k = 0; k < 7; k++) { const n = Math.round(sec / (0.4 + 0.35 * r())), f = 3900 + 1000 * r(), a = 0.12 + 0.5 * r() ** 2, pan = r(), np = 3 + (k & 1), on = turb(r, sec, 0.15, 2);
      for (let i = 0; i < n; i++) { const g = a * Math.min(1, Math.max(0, on(i / n) * 2 + 1.5)); if (g > 0.01) for (let p = 0; p < np; p++) at2((i + 0.08 * r()) * sec / n + p * 0.031, 0.018, f, f * 0.99, g * (0.6 + 0.4 * p / np), pan); } }
    for (const [n, f, a, pan, sh] of [[6, 1290, 0.42, 0.25, 0.1], [5, 1390, 0.17, 0.8, 0.5]]) for (let i = 0; i < n; i++) at2((i + sh + 0.05 * r()) * sec / n, 0.24, f * 1.03, f * 0.97, a, pan);
  }],
  clink: [32000, 17, 1, ([o], sr, r, sec) => {   // halyards on the masts of a harbour full of boats
    for (const [f, a] of [[930, 1], [1260, 0.6], [1510, 0.8], [1890, 0.4], [2230, 0.5]]) for (let t = 2 * r(); t < sec - 0.5; t += r() < 0.45 ? 0.14 + 0.12 * r() : 0.8 + 3.5 * r())
      strike(o, sr, r, t, [[f, 0.09, 1], [f * 1.63, 0.06, 0.6], [f * 2.55, 0.035, 0.4], [f * 4.1, 0.012, 0.3]], a * (0.25 + 0.75 * r()));
  }],
  idle: [22050, 128 * 30 / 900, 1, ([o], sr, r) => diesel(o, sr, r, 900, 0)],
  load: [22050, 256 * 30 / 2200, 1, ([o], sr, r) => diesel(o, sr, r, 2200, 1)],
  starter: [22050, 2, 1, ([o], sr, r) => {   // the starter motor, labouring at every compression
    for (let i = 0; i < o.length; i++) { const u = i / o.length, a = 0.55 + 0.45 * Math.cos(TAU * 13 * u), ph = TAU * 560 * u + 2.2 * Math.sin(TAU * 13 * u); o[i] = a * (0.4 * Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.18 * Math.sin(3 * ph) + 0.1 * Math.sin(5 * ph)); }
    noise(o, sr, r, 'bp', 1500, 0.8, (u) => 0.3 * (0.4 + 0.6 * bump(u * 13)));
  }],
  horn: [32000, 1, 1, ([o], sr) => { for (let h = 1; h < 20; h++) for (let i = 0, a = Math.exp(-(((h - 4) / 4) ** 2)); i < o.length; i++) o[i] += a * Math.sin(TAU * 412 * h * i / sr + h * h); }],   // a gas horn, one note
};

// ---- one-shots: name: [sample rate, seconds, channels, variants, (ch, sr, r, variant) => fill] ----
const slam = (s) => ([o], sr, r) => {   // the bow landing: a thump, the slap, then the water. All noise: anything tuned in here sounds like a drum
  noise(o, sr, r, 'bp', 95 - 30 * s, 0.7, (u) => (3 + 2 * s) * Math.min(1, u * 12) * Math.exp(-6 * u), 0, 0.3 + 0.3 * s);
  noise(o, sr, r, 'bp', (u) => 350 + 900 * Math.exp(-6 * u), 0.6, (u) => 1.8 * Math.min(1, u * 15) * Math.exp(-6 * u), 0, 0.2 + 0.2 * s);
  splashes(o, sr, r, s);
};
const thunder = (dist) => ([l, right], sr, r) => {   // ~7 km of crooked channel; every piece sends its own shock wave, which arrives when it arrives
  const lp = 260 + 5200 * Math.exp(-dist / 700), hits = [];
  let x = 0, y = 0, z = 0, dx = 0, dy = 0, first = 1e9;
  for (let i = 0; i < 1300; i++) { dx = 0.86 * dx + (r() - 0.5) * 1.5; dy = 0.86 * dy + (r() - 0.5) * 1.5; x += dx * 4.5; y += dy * 4.5; z += 3.6; const d = Math.hypot(dist + x, y, z), side = Math.hypot(dx, dy) + 0.15; hits.push([d / 343, side / d * (1 - i / 1300) ** 0.8, y / d]); first = Math.min(first, d / 343); }
  for (const [t, a, pan] of hits) { const T = Math.ceil(sr * (0.004 + 0.007 * r())), o = Math.floor((t - first) * sr); if (o + T < l.length) for (let i = 0; i < T; i++) { const v = a * (1 - 2 * i / T); l[o + i] += v * (0.6 - 0.5 * pan); right[o + i] += v * (0.6 + 0.5 * pan); } }
  const k = 1 - Math.exp(-TAU * lp / sr);
  for (const o of [l, right]) for (let i = 0, a = 0, b = 0; i < o.length; i++) { a += (o[i] - a) * k; b += (a - b) * k; o[i] = b; }
};
export const SHOTS = {
  slam1: [44100, 1.6, 1, 3, slam(0.15)], slam2: [44100, 2.2, 1, 3, slam(0.55)], slam3: [44100, 3, 1, 3, slam(1)],
  splash: [44100, 1.6, 1, 3, ([o], sr, r, v) => splashes(o, sr, r, 0.1 + 0.2 * v)],
  spray: [44100, 1.1, 1, 3, ([o], sr, r) => { noise(o, sr, r, 'hp', 2800, 0.6, (u) => 0.12 * bump(u ** 0.6), 0, 0.5); for (let i = 0; i < 110; i++) drop(o, sr, r, 0.03 + 0.8 * r() ** 1.6, r() ** 2); }],   // a sheet of it landing on deck
  flog: [44100, 0.5, 1, 6, ([o], sr, r) => {   // one flap of a loose sail: the whump, the crack, the ripples running off the leech
    ping(o, sr, 0, 82 + 24 * r(), 0.022, 0.4, -0.1); ping(o, sr, 0.002, 175, 0.013, 0.32);
    const top = logr(r, 1500, 3300); noise(o, sr, r, 'bp', (u) => 500 + top * Math.exp(-5 * u), 0.7, (u) => 2.4 * Math.min(1, u * 40) * Math.exp(-6 * u), 0, 0.1);
    let t = 0.03; for (let k = 0, n = 3 + 4 * r(); k < n; k++) { t += 0.022 + 0.024 * r(); const a = 1.3 * 0.72 ** k; noise(o, sr, r, 'bp', logr(r, 500, 2100), 0.8, (u) => a * Math.min(1, u * 6) * (1 - u) ** 2, t, 0.045); ping(o, sr, t, 85 + 70 * r(), 0.012, 0.16 * a); }
  }],
  bump: [32000, 0.6, 1, 3, ([o], sr, r) => { strike(o, sr, r, 0, [[66, 0.07, 1], [138, 0.05, 0.6], [310, 0.03, 0.35], [720, 0.012, 0.2]], 1); noise(o, sr, r, 'bp', 600, 0.6, (u) => 0.5 * Math.min(1, u * 30) * (1 - u) ** 3, 0, 0.16); }],   // hull against a quay
  puff: [44100, 0.6, 1, 3, ([o], sr, r) => { const f = 900 + 500 * r(); noise(o, sr, r, 'bp', (u) => f * (1.5 - 0.7 * u), 0.7, (u) => Math.min(1, u * 12) * Math.exp(-5 * u), 0, 0.3); noise(o, sr, r, 'hp', 4000, 0.7, (u) => 0.4 * Math.exp(-8 * u), 0, 0.2); noise(o, sr, r, 'bp', 500, 1, (u) => 0.18 * bump(u), 0.27, 0.3); }],   // a dolphin's breath: out, in
  gull: [32000, 2.2, 1, 5, ([o], sr, r) => {   // yellow-legged gull: a run of "kyow", each climbing fast and falling away
    let t = 0.01, base = 640 + 160 * r();
    for (let k = 0, n = 2 + Math.floor(4 * r()); k < n; k++, base *= 0.985) {
      const dur = (k ? 0.2 : 0.3) + 0.08 * r(), m = Math.ceil(dur * sr), o0 = Math.floor(t * sr); let ph = 0;
      for (let i = 0; i < m && o0 + i < o.length; i++) {
        const u = i / m, f = base * (1 + 0.85 * Math.sin(Math.PI * u ** 0.55) - 0.12 * u) * (1 + 0.012 * Math.sin(TAU * 31 * i / sr)); ph += TAU * f / sr; let v = 0;
        for (let h = 1; h < 9; h++) { const F = h * f; v += Math.sin(ph * h) * (Math.exp(-(((F - 1500) / 800) ** 2)) + 0.5 * Math.exp(-(((F - 3300) / 1000) ** 2)) + 0.05); }
        o[o0 + i] += v * Math.min(1, u * 14) * (1 - u) ** 0.6 * (1 + 0.3 * Math.sin(ph / 2));
      }
      t += dur + 0.05 + 0.05 * r();
    }
  }],
  thunder1: [32000, 10, 2, 2, thunder(260)], thunder2: [22050, 12, 2, 2, thunder(2600)],
};

export function bake(emit) {
  const run = (name, [sr, sec, nch], fill, v, shot) => {
    const r = prng([...name].reduce((h, c) => h * 31 + c.charCodeAt(0) | 0, 7) + v), n = Math.round(sr * sec), ch = Array.from({ length: nch }, () => new Float32Array(n));
    fill(ch, sr, r, shot ? v : sec);
    let peak = 1e-9, sq = 0, dc = 0; for (const c of ch) for (let i = 0; i < n; i++) { peak = Math.max(peak, Math.abs(c[i])); sq += c[i] * c[i]; }
    const k = shot ? 0.9 / peak : Math.min(0.1 / Math.sqrt(sq / n / nch), 1.4 / peak), fade = sr * 0.05;   // loops all at -20 dB, so the levels in the game compare; one-shots at one peak
    for (const c of ch) for (let i = 0; i < n; i++) c[i] *= k * (shot ? Math.min(1, (n - 1 - i) / fade) : 1);
    emit(name, { sr, ch });
  };
  for (const [name, d] of Object.entries(LOOPS)) run(name, d, d[3], 0, false);
  for (const [name, d] of Object.entries(SHOTS)) for (let v = 0; v < d[3]; v++) run(name, d, d[4], v, true);
}

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) { bake((name, s) => postMessage([name, s], s.ch.map((c) => c.buffer))); postMessage(null); }
