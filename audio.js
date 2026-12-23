// audio.js - the mixing desk: one AudioContext for every sound of the game world (radio, VHF and voice chat keep their own).
//   source -> [place in 3D] -> bed (steps back for a slam or a voice) or straight -> its bus (wind / water / yacht: mute buttons; signal: race horns)
//   -> glue compressor -> limiter -> out, with an echo of the hills on the side, stronger near land (setSpace).
// The listener is the camera and sits at the origin: positions go through the camera's inverse matrix, so nothing moves the WebAudio listener.
// Usage: attach(camera); whenReady(() => { const set = loop('rush', 'water', { at: true }); set(level, { pos }); shot('slam1', 'water', { pos }); })
import { bake, LOOPS } from './soundbake.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const KINDS = ['wind', 'water', 'yacht', 'signal'];
export let ctx = null, desk = null;   // desk: the nodes, for measuring
let bank = null, cam = null, offline = false, hushed = false, space = 0.15, live = 0;
const muted = {}, recorded = {}, waiting = [], last = {}, P = [0, 0, 0];

// Recordings (sounds/, cut by tools/clips.mjs) that take the place of a baked sound: seconds of the loop, or how many equal slots of one-shots.
export const CLIPS = { rush: 24, gurgle: 19, lap: 20, sea: 36, clink: 34, rain: 26, deck: 21, idle: 76 * 0.13112, load: 512 * 30 / 2200, flog: 8, slam1: 5, slam2: 5, slam3: 5, splash: 3, horn: 0.43785 };
const LEAD = 0.1;   // a loop file starts this much before the loop, see tools/clips.mjs

// ---- the sound bank: baked in a worker while the game loads, recordings laid over it. A file that does not come leaves the baked sound ----
async function clip(name) {
  const r = await fetch(new URL(`./sounds/${name}.${name === 'flog' ? 'wav' : 'mp3'}`, import.meta.url), { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw r.status;
  const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await r.arrayBuffer()); if (LOOPS[name]) return b;
  return Array.from({ length: CLIPS[name] }, (_, i) => { const n = Math.floor(b.length / CLIPS[name]), s = new AudioBuffer({ length: n, sampleRate: b.sampleRate }); s.copyToChannel(b.getChannelData(0).subarray(i * n, i * n + n), 0); return s; });
}
function load() {
  const clips = Promise.allSettled(Object.keys(CLIPS).map((n) => clip(n).then((b) => [n, b])));
  let b = {};
  const add = (name, { sr, ch }) => { const buf = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: sr }); ch.forEach((c, i) => buf.copyToChannel(c, i)); if (LOOPS[name]) b[name] = buf; else (b[name] ||= []).push(buf); };
  const done = async () => { for (const c of await clips) if (c.value) { b[c.value[0]] = c.value[1]; recorded[c.value[0]] = true; } bank = b; begin(); }, here = () => { b = {}; bake(add); done(); };   // here: a browser without module workers, ~3 s on the main thread
  try {
    const w = new Worker(new URL('./soundbake.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { if (data) add(...data); else { w.terminate(); done(); } };
    w.onerror = (e) => { e.preventDefault(); w.terminate(); if (!bank) here(); };
  } catch { here(); }
}
function begin() { if (desk && bank) while (waiting.length) waiting.shift()(); }
export function whenReady(fn) { waiting.push(fn); begin(); }   // runs once the player has touched the page and the bank is there

if (typeof window !== 'undefined') {
  load();
  for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, () => start(), true);   // browsers allow sound only after a gesture; later ones wake it after an interruption
}
export const attach = (camera) => { cam = camera; };

const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
export const filter = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
function press(threshold, knee, ratio, attack, release) { const c = ctx.createDynamicsCompressor(); Object.entries({ threshold, knee, ratio, attack, release }).forEach(([k, v]) => { c[k].value = v; }); return c; }

export function start(given) {
  if (ctx) { if (!offline && ctx.state !== 'running') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  offline = !!given; ctx = given || (AC ? new AC() : null); if (!ctx) return;
  const out = gain(0, ctx.destination), limit = press(-4, 0, 20, 0.001, 0.12), glue = press(-12, 10, 2, 0.03, 0.25), low = filter('highpass', 30), mix = gain(0.45, low);   // under 30 Hz only the headroom goes; the beds stay ~12 dB under full, so blows have room to stand out
  low.connect(glue); glue.connect(limit); limit.connect(out);
  out.gain.setTargetAtTime(hushed ? 0 : 1, ctx.currentTime, offline ? 0.01 : 0.6);
  const echo = ctx.createConvolver(), back = gain(space, mix); echo.buffer = hills(); echo.connect(back);
  desk = { out, limit, mix, back };
  for (const k of KINDS) { const v = muted[k] ? 0 : 1, dry = gain(v, mix); desk[k] = { dry, wet: gain(v, echo), bed: gain(1, dry) }; }
  begin();
}
// what comes back outdoors: a few smeared returns off slopes and walls, then a dull tail
function hills() {
  const sr = ctx.sampleRate, n = Math.round(sr * 2.8), b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c), taps = [[0.09, 0.8], [0.17, 0.5], [0.31, 0.7], [0.55, 0.4], [0.9, 0.25]].map(([t, a]) => [t * (1 + 0.07 * c), a]);
    for (let i = 0, l = 0; i < n; i++) {
      const t = i / sr; let e = 0.35 * Math.exp(-2.4 * t) * (1 - Math.exp(-t * 40));
      for (const [at, a] of taps) if (t > at) e += a * Math.exp(-(t - at) * 45);
      l += ((Math.random() * 2 - 1) - l) * (0.05 + 0.4 * Math.exp(-1.6 * t)); d[i] = l * e * Math.min(1, (n - i) / (sr * 0.2));
    }
  }
  return b;
}

export function setMuted(kind, m) { m = !!m; if (!!muted[kind] === m) return; muted[kind] = m; if (desk) for (const g of [desk[kind].dry, desk[kind].wet]) g.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05); }
export function hush(on) { if (hushed === !!on) return; hushed = !!on; if (desk) { desk.out.gain.cancelScheduledValues(ctx.currentTime); desk.out.gain.setTargetAtTime(hushed ? 0 : 1, ctx.currentTime, 0.06); } }   // photo mode: a paused world is silent
export function setSpace(k) { space = k; if (desk) to(desk.back.gain, k, 0.8); }
// the beds step back to `level` for `hold` seconds, so a slam or a voice stands out without being louder
export function duck(level, hold = 0.15) {
  if (!desk) return; const t = ctx.currentTime;
  for (const k of KINDS) { const g = desk[k].bed.gain; g.cancelScheduledValues(t); g.setTargetAtTime(level, t, 0.02); g.setTargetAtTime(1, t + hold, 0.35); }
}
// a parameter glides to v; changes of under 1 % are left out, they would only fill the automation queue
function to(param, v, tau) { if (Math.abs(v - (param.was ?? 1e9)) <= Math.abs(v) * 0.01) return; param.was = v; param.setTargetAtTime(v, ctx.currentTime, tau); }

// world position -> P, as the camera hears it (x right, y up, -z ahead); returns the distance
function hear(v) {
  if (!cam) { P[0] = 0; P[1] = 0; P[2] = -1; return 1; }
  const e = cam.matrixWorldInverse.elements;
  for (let i = 0; i < 3; i++) P[i] = e[i] * v.x + e[4 + i] * v.y + e[8 + i] * v.z + e[12 + i];
  return Math.hypot(P[0], P[1], P[2]);
}
const phone = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
function panner(ref, hrtf) { const p = ctx.createPanner(); p.panningModel = hrtf && !phone ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1; return p; }

// an endless sound. at: it has a place (pass pos to the setter), full level within `ref` metres; else it is all around, `pan` turns it
export function loop(name, kind, { at = false, pan = false, ref = 8, wet = 0 } = {}) {
  const s = ctx.createBufferSource(), lp = filter('lowpass', 20000, 0.5), g = gain(0), p = at ? panner(ref, false) : pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  s.buffer = bank[name]; s.loop = true; s.connect(lp); lp.connect(g); if (p) g.connect(p);
  (p || g).connect(desk[kind].bed); if (wet) { const w = gain(wet, desk[kind].wet); (p || g).connect(w); }
  const from = recorded[name] ? LEAD : 0, sec = recorded[name] ? CLIPS[name] : s.buffer.duration; if (from) { s.loopStart = from; s.loopEnd = from + sec; }
  s.start(0, from + Math.random() * sec);
  let on = false, moved = 0;
  return (level, { pos, rate, cut, pan: turn } = {}, tau = 0.12) => {
    if (!(level > 1e-3)) { if (on) { on = false; to(g.gain, 0, tau); } return; }
    if (pos) { const d = hear(pos), t = on ? 0.05 : 0.001;
      if (moved++ === 0 || !on) { p.positionX.value = P[0]; p.positionY.value = P[1]; p.positionZ.value = P[2]; p.positionX.was = P[0]; p.positionY.was = P[1]; p.positionZ.was = P[2]; }
      else { to(p.positionX, P[0], t); to(p.positionY, P[1], t); to(p.positionZ, P[2], t); }
      cut = Math.min(cut || 20000, 22000 / (1 + d / 150)); }   // the air keeps the highs
    on = true; to(g.gain, level, tau);
    if (rate) to(s.playbackRate, rate, tau); if (cut) to(lp.frequency, clamp(cut, 60, 20000), tau); if (turn !== undefined && p && p.pan) to(p.pan, turn, tau);
  };
}
// a sound that begins and then holds for as long as it is wanted: its source, not started and not plugged in
export function held(name) { const s = ctx.createBufferSource(); s.buffer = bank[name]; s.loop = true; if (recorded[name]) { s.loopStart = 0.3; s.loopEnd = 0.3 + CLIPS[name]; } return s; }
// somewhere to plug a sound made on the spot: returns its input node
export function point(kind, pos, { ref = 8, wet = 0.15 } = {}) {
  const d = pos ? hear(pos) : 0, i = gain(1);
  if (pos) { const p = panner(ref, true); p.positionX.value = P[0]; p.positionY.value = P[1]; p.positionZ.value = P[2]; i.connect(p); p.connect(desk[kind].dry); } else i.connect(desk[kind].dry);
  if (wet) i.connect(gain(wet * Math.sqrt(ref / Math.max(ref, d)), desk[kind].wet));   // far things are more echo than sound
  return i;
}
export const audible = (kind) => !!(desk && bank && !hushed && !muted[kind] && (offline || ctx.state === 'running'));
// a sound that happens once: a name from the bank (never the same variant twice running) or an AudioBuffer
export function shot(what, kind, { gain: level = 1, pos, ref = 8, rate = 1, wet = 0.15, delay = 0, cut = 20000 } = {}) {
  if (!audible(kind) || live > 40 || !(level > 0.003)) return;
  const d = pos ? hear(pos) : 0; if (d > ref * 80) return;
  let buf = what;
  if (typeof what === 'string') { const v = bank[what]; let i = Math.floor(Math.random() * v.length); if (i === last[what] && v.length > 1) i = (i + 1) % v.length; last[what] = i; buf = v[i]; }
  const s = ctx.createBufferSource(), lp = filter('lowpass', clamp(Math.min(cut, 22000 / (1 + d / 150)), 60, 20000), 0.5), g = gain(level);
  s.buffer = buf; s.playbackRate.value = rate * (0.95 + 0.1 * Math.random()); s.connect(lp); lp.connect(g); g.connect(point(kind, pos, { ref, wet }));
  live++; s.onended = () => { live--; }; s.start(ctx.currentTime + delay);
}
