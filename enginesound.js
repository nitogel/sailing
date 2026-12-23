// enginesound.js - the diesel, heard at its exhaust: starter motor, then two recordings (idling, under load) crossfaded by the throttle and played at the speed of the engine.
import * as audio from './audio.js';
export const TUNE = { idle: 0.42, load: 0.6, starter: 0.35 };   // it sits under the water on purpose: the engine box is closed

export function createEngineSound({ aboard, exhaust: [y, z], loa }) {
  let N = null; const ref = 8 * (loa / 10) ** 0.6;
  audio.whenReady(() => { const L = (n) => audio.loop(n, 'yacht', { at: true, ref, wet: 0.08 }); N = { idle: L('idle'), load: L('load'), starter: L('starter') }; });
  return { update(T) {   // yacht.telemetry
    if (!N) return;
    const rpm = T.rpm || 0, thr = Math.abs(T.throttle || 0), on = T.engineRunning ? 1 : 0, pos = aboard(0, y, z), x = on * Math.min(1, thr * 1.5), spin = Math.min(1, rpm / 500);
    N.idle(TUNE.idle * on * spin * Math.sqrt(1 - 0.85 * x), { pos, rate: Math.max(0.4, rpm / 900) }, 0.1);
    N.load(TUNE.load * spin * Math.sqrt(x) * (0.5 + 0.5 * thr), { pos, rate: Math.max(0.25, rpm / 2200), cut: 900 + 5000 * thr }, 0.1);
    N.starter(T.engineOn && !on ? TUNE.starter : 0, { pos, rate: 0.7 + rpm / 900 }, 0.05);
  } };
}
