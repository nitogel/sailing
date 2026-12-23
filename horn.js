// horn.js - horns: the ship's own (hold to sound) and the race committee's. Brassy notes through a bell, with breath at the start; the hills answer.
import * as audio from './audio.js';

// starts a horn, returns the function that ends it; dur (s) ends it by itself, to the sample
export function blow(kind, pos, notes, { dur = 0, level = 0.5, ref = 30, wet = 0.6 } = {}) {
  if (!audio.desk || audio.ctx.state === 'closed') return () => {};
  const ctx = audio.ctx, t = ctx.currentTime, env = ctx.createGain(), drive = ctx.createWaveShaper(), bell = audio.filter('lowpass', 700, 1.2), body = audio.filter('peaking', notes[0] * 3, 1.4), nodes = [];
  drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(2.2 * (i / 128 - 1)));
  body.gain.value = 7; drive.connect(bell); bell.connect(body); body.connect(env); env.connect(audio.point(kind, pos, { ref, wet }));
  for (const f of notes) for (const d of [0.9985, 1.0015]) {   // each reed a little apart; it starts flat and settles, as the pressure comes up
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sawtooth'; g.gain.value = 0.42 / notes.length;
    o.frequency.setValueAtTime(f * d * 0.94, t); o.frequency.setTargetAtTime(f * d, t, 0.035); o.connect(g); g.connect(drive); o.start(t); nodes.push(o);
  }
  env.gain.setValueAtTime(0, t); env.gain.setTargetAtTime(level, t, 0.025);
  bell.frequency.setTargetAtTime(3000, t, 0.06);   // the bright edge comes after the note
  let over = false;
  const end = (at = ctx.currentTime) => { if (over) return; over = true; env.gain.setTargetAtTime(0, at, 0.06); bell.frequency.setTargetAtTime(500, at, 0.05); for (const o of nodes) { o.frequency.setTargetAtTime(o.frequency.value * 0.93, at, 0.1); o.stop(at + 0.5); } };
  if (dur) end(t + dur);
  return end;
}

export function createHorn(where) {   // where() -> world position
  let off = null;
  return { set(on) { if (!on === !off) return; if (on) off = blow('yacht', where(), [311, 392]); else { off(); off = null; } } };   // E flat + G
}
