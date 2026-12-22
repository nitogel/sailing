// Voice chat: open-mic "shout" (kind 1, 16 kHz, 3D positional) + VHF ch16 push-to-talk (kind 2, 8 kHz, radio-filtered).
// Codec: G.711 mu-law, 8 bit, no framing header (rate implied by kind). Frames ~40 ms.
// API: const voice = createVoice({ net, camera, getPeerPos, vhf });
//   voice.update(dt)  call every frame     voice.speaking(id) -> bool (also true for own id while sending)
//   voice.muted / voice.setMuted(b)         voice.ptt(down)   (keys: O = PTT, ` = mute toggle; also wired to the VHF PTT button)
// ponytail: fixed VAD threshold, fixed-size jitter buffer (stale frames dropped, see scheduleFrame), no echo cancel beyond the browser's.

const BIAS = 0x84, CLIP = 32635;
export function mulawEncode(x) {
  let s = Math.round(Math.max(-1, Math.min(1, x)) * 32767); const sign = s < 0 ? 0x80 : 0; if (s < 0) s = -s;
  if (s > CLIP) s = CLIP; s += BIAS;
  let e = 7; for (let m = 0x4000; (s & m) === 0 && e > 0; e--, m >>= 1);
  return ~(sign | (e << 4) | ((s >> (e + 3)) & 15)) & 255;
}
export function mulawDecode(b) {
  b = ~b & 255; const s = (((b & 15) << 3) + BIAS << ((b >> 4) & 7)) - BIAS; return (b & 0x80 ? -s : s) / 32768;
}
// box-average decimator (cheap lowpass), fractional ratio ok; push(Float32Array) -> number[] of output samples
export function makeDownsampler(inRate, outRate) {
  const r = inRate / outRate; let ph = 0, acc = 0, n = 0;
  return x => { const o = []; for (let i = 0; i < x.length; i++) { acc += x[i]; n++; if (++ph >= r) { ph -= r; o.push(acc / n); acc = 0; n = 0; } } return o; };
}

const RATE = { 1: 16000, 2: 8000 }, FRAME_S = 0.04, VAD_RMS = 0.015, HANG = 0.3, SPEAK_MS = 300, MAXD = 500;

// Where to start a frame of length dur given the queue head t, or -1 to drop it. TCP delivers late frames in a
// burst after a stall; skipping the ones that would keep us > MAX_LAG behind live is the WebRTC "skip the lost frame".
export const LEAD = 0.1, MAX_LAG = 0.25;
export function scheduleFrame(t, now, dur) {
  if (t < now) return now + LEAD;          // underrun / first frame: rebuild the jitter buffer
  return t + dur > now + MAX_LAG ? -1 : t;  // backlog: drop instead of piling latency up
}

export function createVoice({ net, camera, getPeerPos, vhf }) {
  let muted = true, pttOn = false, denied = false, level = 0, mineAt = 0;
  let ctx = null, master, radio, radioVol, hissG, noise, mic = null, micP = null, track = null;
  const spk = new Map(), rad = new Map(), heard = new Map();   // shout chains, radio chains, id -> last audio ms
  let rx = null;   // {id, t} current live ch16 reception
  const send = (k, b) => { try { net.sendAudio(k, b); } catch {} };

  // ---- mute button ----
  const box = document.createElement('div');
  box.innerHTML = `<style>
#micBtn{position:fixed;left:16px;top:142px;width:40px;height:40px;border-radius:50%;z-index:20;border:2px solid #555;background:#1a1c20;color:#9aa;
 font-size:18px;cursor:pointer;padding:0;user-select:none;position:fixed}
#micBtn.muted::after{content:"";position:absolute;left:6px;right:6px;top:50%;border-top:3px solid #f55;transform:rotate(-45deg)}
#micBtn.live{border-color:#4d6;color:#8f9}#micBtn.denied{border-color:#f55;color:#f55}
#micBtn.denied::before{content:"!";position:absolute;right:-3px;top:-5px;background:#f55;color:#fff;border-radius:50%;width:15px;height:15px;font:bold 11px/15px sans-serif}
</style><button id="micBtn" class="muted" title="Microphone (\`)">\u{1F399}</button>`;
  document.body.appendChild(box);
  const btn = box.querySelector('#micBtn');
  btn.addEventListener('mousedown', e => e.stopPropagation());
  btn.onclick = () => api.setMuted(!muted);
  const paint = () => {
    btn.className = denied ? 'denied' : muted ? 'muted' : 'live';
    btn.title = denied ? 'Microphone permission denied' : muted ? 'Mic muted - click or ` to talk to nearby boats' : 'Mic live (shout) - click or ` to mute';
  };

  // ---- audio context ----
  function ensureCtx() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
    ctx = new C(); master = ctx.createGain(); master.connect(ctx.destination);
    radio = ctx.createGain(); radioVol = ctx.createGain(); radio.connect(radioVol); radioVol.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.5;
    hissG = ctx.createGain(); hissG.gain.value = 0; s.connect(bp); bp.connect(hissG); hissG.connect(radio); s.start();
    return ctx;
  }
  const unlock = () => ensureCtx();
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);

  // ---- capture ----
  const want = () => !muted || pttOn;
  function ensureMic() {
    if (micP || denied) return micP;
    const c = ensureCtx(); if (!c || !navigator.mediaDevices) { denied = true; paint(); return null; }
    micP = (async () => {
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        await c.audioWorklet.addModule(new URL('./voice-worklet.js', import.meta.url));
        track = st.getAudioTracks()[0]; track.enabled = want();
        const src = c.createMediaStreamSource(st), node = new AudioWorkletNode(c, 'voice-capture'), mute = c.createGain(); mute.gain.value = 0;
        src.connect(node); node.connect(mute); mute.connect(c.destination);
        node.port.onmessage = e => onChunk(e.data); mic = node;
      } catch (e) { denied = true; muted = true; micP = null; console.warn('voice: mic unavailable', e); }
      paint();
    })();
    return micP;
  }
  let down = null, kind = 0, buf = [], vadT = 0;
  const flush = (all) => {
    const n = Math.round(RATE[kind] * FRAME_S);
    while (buf.length >= n || (all && buf.length)) { const part = buf.splice(0, n), b = new Uint8Array(part.length); for (let i = 0; i < part.length; i++) b[i] = mulawEncode(part[i]); send(kind, b); }
  };
  function onChunk(x) {
    if (!want()) { if (buf.length) flush(true); return; }
    let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i];
    const rms = Math.sqrt(e / x.length), dur = x.length / ctx.sampleRate; level = Math.max(rms, level * 0.9);
    vadT = rms > VAD_RMS ? HANG : vadT - dur;
    const k = pttOn ? 2 : (!muted && vadT > 0 ? 1 : 0);   // PTT: always send, no VAD
    if (k !== kind) { if (buf.length) flush(true); kind = k; down = k ? makeDownsampler(ctx.sampleRate, RATE[k]) : null; }
    if (!k) return;
    mineAt = performance.now(); for (const s of down(x)) buf.push(s); flush(false);
  }

  // ---- playback ----
  function chain(map, id, make) {
    let c = map.get(id); if (!c) { c = make(); c.t = 0; map.set(id, c); } c.seen = performance.now(); return c;
  }
  function play(c, bytes, rate) {
    const b = ctx.createBuffer(1, bytes.length, rate), d = b.getChannelData(0); for (let i = 0; i < bytes.length; i++) d[i] = mulawDecode(bytes[i]);
    const at = scheduleFrame(c.t, ctx.currentTime, b.duration); if (at < 0) return;
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(c.in); s.start(at); c.t = at + b.duration;
  }
  function onAudio(k, id, bytes) {
    if (!bytes || !bytes.length || id === net.id) return;
    if (k === 1 || k === 2) heard.set(id, performance.now());   // speaking indicator works even before audio is unlocked
    if (!ctx) return;
    if (k === 1) {
      if (!getPeerPos(id)) return;
      const c = chain(spk, id, () => {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
        const fade = ctx.createGain(), p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 8; p.rolloffFactor = 1.2; p.maxDistance = 10000;
        lp.connect(fade); fade.connect(p); p.connect(master); return { in: lp, lp, fade, p };
      });
      play(c, bytes, 16000);
    } else if (k === 2) {
      const v = vhf.state();
      if (pttOn || !v.on || !(v.ch === 16 || v.dw)) return;   // half-duplex; must be tuned to 16
      const c = chain(rad, id, () => {
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
        const ws = ctx.createWaveShaper(), cv = new Float32Array(257); for (let i = 0; i < 257; i++) cv[i] = Math.tanh((i / 128 - 1) * 2.5);
        ws.curve = cv; hp.connect(lp); lp.connect(ws); const g = ctx.createGain(); g.gain.value = 0.8; ws.connect(g); g.connect(radio); return { in: hp };
      });
      play(c, bytes, 8000);
      if (!rx) { burst(0.12, 0.25); }
      rx = { id, t: performance.now() }; vhf.liveRx((net.peers && net.peers.get(id)?.name) || 'Unknown');
    }
  }
  function burst(dur, g) {   // squelch "kssh"
    const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.6;
    const e = ctx.createGain(), t = ctx.currentTime; e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(e); e.connect(radio); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // ---- per-frame ----
  const P = (p, v) => { try { p.value = v; } catch {} };
  function update(dt) {
    const t = performance.now();
    if (!ctx) return;
    const m = camera.matrixWorld.elements, L = ctx.listener;
    if (L.positionX) { P(L.positionX, m[12]); P(L.positionY, m[13]); P(L.positionZ, m[14]); P(L.forwardX, -m[8]); P(L.forwardY, -m[9]); P(L.forwardZ, -m[10]); P(L.upX, m[4]); P(L.upY, m[5]); P(L.upZ, m[6]); }
    else { L.setPosition(m[12], m[13], m[14]); L.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]); }
    for (const [id, c] of spk) {
      if (t - c.seen > 10000) { try { c.lp.disconnect(); c.fade.disconnect(); c.p.disconnect(); } catch {} spk.delete(id); continue; }
      const q = getPeerPos(id); if (!q) continue;
      const d = Math.hypot(q.x - m[12], q.y - m[13], q.z - m[14]);
      P(c.p.positionX, q.x); P(c.p.positionY, q.y); P(c.p.positionZ, q.z);
      P(c.lp.frequency, Math.max(800, 7000 * Math.exp(-d / 200)));   // air absorption
      P(c.fade.gain, Math.min(1, Math.max(0, (MAXD - d) / 150)));      // inaudible by 500 m
    }
    for (const [id, c] of rad) if (t - c.seen > 10000) rad.delete(id);
    const v = vhf.state(); radioVol.gain.setTargetAtTime(v.on ? Math.pow(v.vol / 10, 1.6) : 0, ctx.currentTime, 0.03);
    if (rx && (t - rx.t > 250 || !v.on)) { rx = null; vhf.liveRx(null); if (v.on) burst(0.28, 0.4); }
    hissG.gain.setTargetAtTime(rx ? 0.02 : 0, ctx.currentTime, 0.05);
    for (const [id, ts] of heard) if (t - ts > 5000) heard.delete(id);
    if (track) track.enabled = want();
    level *= 0.9; const sp = !muted && t - mineAt < SPEAK_MS;
    btn.style.boxShadow = sp ? `0 0 ${6 + Math.min(level * 120, 18)}px #4f6` : '';
  }

  const api = {
    update,
    speaking: id => (id === net.id ? performance.now() - mineAt < SPEAK_MS : performance.now() - (heard.get(id) || -1e9) < SPEAK_MS),
    get muted() { return muted; },
    setMuted(b) {
      if (!b && denied) { paint(); return; }
      muted = !!b; paint();
      if (!muted) { const p = ensureMic(); if (p) p.then(paint); }
    },
    ptt(d) {
      d = !!d; if (d === pttOn) return; pttOn = d; vhf.tx(d); vhf.liveRx && d && rx && (rx = null, vhf.liveRx(null));
      if (d) { const p = ensureMic(); if (p) p.then(paint); }
    },
  };
  net.on && net.on('audio', onAudio);
  vhf.onPtt && vhf.onPtt(api.ptt);
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (e.code === 'KeyO') api.ptt(true); else if (e.code === 'Backquote') api.setMuted(!muted);
  });
  addEventListener('keyup', e => { if (e.code === 'KeyO') api.ptt(false); });
  addEventListener('blur', () => api.ptt(false));
  paint();
  return api;
}
