// horn.js - the hand-held gas horn a yacht carries (hold to sound), and the race committee's. The hills answer.
import * as audio from './audio.js';

// starts a horn, returns the function that ends it; dur (s) ends it by itself, to the sample
export function blow(kind, pos, { dur = 0, level = 2, ref = 30, wet = 0.6, rate = 1 } = {}) {
  if (!audio.audible(kind)) return () => {};
  const ctx = audio.ctx, t = ctx.currentTime, s = audio.held('horn'), env = ctx.createGain();
  s.playbackRate.value = rate; s.connect(env); env.connect(audio.point(kind, pos, { ref, wet })); env.gain.setValueAtTime(level, t); s.start(t);
  let over = false;
  const end = (at = ctx.currentTime) => { if (over) return; over = true; env.gain.setTargetAtTime(0, at, 0.025); s.stop(at + 0.3); };
  if (dur) end(t + dur);
  return end;
}

export function createHorn(where) {   // where() -> world position
  let off = null;
  return { set(on) { if (!on === !off) return; if (on) off = blow('yacht', where()); else { off(); off = null; } } };
}
