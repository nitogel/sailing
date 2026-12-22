// Ship's air horn: hold to sound. Two detuned brassy tones through a resonant filter.
export function createHorn() {
  let ctx, gain;
  function init() {
    ctx = new AudioContext();
    gain = ctx.createGain(); gain.gain.value = 0;
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 1800; bp.Q.value = 4;
    const shaper = ctx.createWaveShaper();
    const c = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; c[i] = Math.tanh(2.5 * x); }
    shaper.curve = c;
    for (const f of [311, 392, 313.5]) {   // Eb4 + G4 chord, slight beat
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = 0.18;
      o.connect(g).connect(shaper); o.start();
    }
    shaper.connect(bp).connect(gain).connect(ctx.destination);
  }
  return {
    set(on) {
      if (!ctx) init();
      if (ctx.state === 'suspended') ctx.resume();
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(on ? 0.5 : 0, t, on ? 0.03 : 0.08);
    },
  };
}
