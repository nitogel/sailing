// Fixed-mount marine VHF with simulated traffic. Panel sits under the car radio (#radio), same width/style.
// Keys: U power, , / . channel -/+  (panel buttons: CH, 16/9, DW, SQL, VOL).
//
// API: const vhf = createVHF();  vhf.update(dt, state);  vhf.power();  vhf.setChannel(n)  (n = 6..77, or 23/'wx' for weather)
// state (read every frame, same object may be reused):
//   windDirFrom  rad, compass direction the wind blows FROM (main.js: wind.dir + Math.PI)
//   windSpeed    m/s            bft  0..12         bftName  string
//   heading      rad            speed  m/s         (heading/speed currently unused, reserved)
//   vesselName   'Sloop' | 'Endeavour'             aground  bool
//   race         { state: 'setup'|'countdown'|'racing'|'finished', timeText, legText, nextType: 'start'|'mark'|'gate'|'finish',
//                  ocs?: bool (optional: true while the player is over the line early) }
//   places       [island names]  (e.g. islands.islands.map(i => i.name)); 'the lighthouse' is added automatically
// Voice: Web Speech API can't be routed into WebAudio, so speech plays natively and the radio character is a WebAudio
// "bed" around it: squelch-tail bursts, band-passed crackling static under the voice, hiss when squelch is open.

import { tr, localize } from './i18n.js';
import { duck } from './audio.js';
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem('vhf.' + k); localStorage.setItem('vhf.' + k, v); } catch {} };
const R = Math.random, pick = a => a[(R() * a.length) | 0], rnd = (a, b) => a + R() * (b - a);
const CH = [[6, 'INTERSHIP SAFETY'], [8, 'INTERSHIP'], [9, 'CALL/LEISURE'], [10, 'COAST GUARD OPS'], [12, 'PORT OPS'], [13, 'BRIDGE-BRIDGE'],
  [14, 'PORT OPS 2'], [16, 'DISTRESS/CALL'], [67, 'SAR WORKING'], [68, 'YACHT WORKING'], [69, 'YACHT WORKING'], [71, 'YACHT WORKING'],
  [72, 'RACE CTRL'], [73, 'INTERSHIP'], [74, 'PORT/MARINA'], [77, 'INTERSHIP'], [23, 'WEATHER']];
const WXI = CH.length - 1, I16 = 7, I9 = 2;
const GAP = { 16: [40, 100], 9: [35, 90], 68: [25, 70], 69: [35, 90], 72: [30, 90], 77: [70, 160], 12: [50, 120], 14: [60, 150], 74: [90, 200],
  6: [180, 400], 71: [200, 500], 13: [200, 500], 10: [200, 500], 8: [300, 700], 67: [400, 900], 73: [300, 700] };
const CG = 'Island Coast Guard', MBC = 'Marina Bay Control', IPC = 'Island Port Control', RC = 'Race Committee';
const YACHTS = ['Sea Breeze', 'Blue Heron', 'Wind Dancer', 'Morning Star', 'Sandpiper', 'Sea Fox', 'Northern Light', 'Kestrel', 'Mistral', 'Lazy Daisy',
  'Albatross', 'Sundowner', 'Stormy Petrel', 'Silver Gull', 'Pelican', 'Tern', 'Cormorant', 'Harbour Lady', 'Second Wind', 'Red Admiral'];
const W = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const dg = n => String(n).split('').map(c => W[+c]).join(' ');
const P16 = ['north', 'north north-east', 'north-east', 'east north-east', 'east', 'east south-east', 'south-east', 'south south-east', 'south',
  'south south-west', 'south-west', 'west south-west', 'west', 'west north-west', 'north-west', 'north north-west'];
const SEA = ['calm', 'calm', 'smooth', 'slight', 'slight to moderate', 'moderate', 'rough', 'very rough', 'high', 'high', 'very high', 'phenomenal', 'phenomenal'];
const THR = [300, 240, 180, 120, 60, 30, 10];
const CALL = ['Five minutes.', 'Four minutes.', 'Three minutes, warning signal.', 'Two minutes, preparatory signal.', 'One minute. One minute to the start.',
  'Thirty seconds.', 'Ten seconds. Five, four, three, two, one.'];
const deg = r => ((Math.round(r * 180 / Math.PI) % 360) + 360) % 360;
const compass = r => P16[Math.round(deg(r) / 22.5) % 16];
const kn = ms => Math.round(ms * 1.943844);
const nm = S => S.vesselName || 'Sloop';
const place = S => { const p = S.places && S.places.length && R() < 0.8 ? pick(S.places) : 'the lighthouse'; return p.replace(/\s*\(.*\)/, ''); };
const two = () => { const a = pick(YACHTS); let b; do b = pick(YACHTS); while (b === a); return [a, b]; };
const est = t => t.length * 0.07;

const BOTS = false;   // simulated radio traffic (coast guard, other yachts, race control, weather). Off: only real players talk on 16.
// ---- procedural traffic: each returns [[speaker, text], ...] ----
const TOPICS = [
  (a, b) => [[a, `${b}, ${a}, any luck with the fishing out there? Over.`], [b, `${a}, ${b}, two mackerel and a small bass, nothing to boast about. Over.`], [a, `Roger, enough for supper. ${a}, out.`]],
  (a, b, S) => { const p = place(S); return [[a, `All stations, all stations, this is ${a}. Has anyone seen the dolphins near ${p}? Over.`],
    [b, `${a}, ${b}, affirm. A pod of six, about twenty minutes ago, heading north past ${place(S)}. Over.`], [a, `Thank you ${b}, we will go and look. ${a}, out.`]]; },
  (a, b, S) => [[a, `${b}, ${a}, how is the wind your side? Over.`], [b, `${a}, ${b}, ${kn(S.windSpeed)} knots from the ${compass(S.windDirFrom)}, a bit gusty. Over.`], [a, `Copy that, same here. ${a}, out.`]],
  (a, b, S) => [[a, `${b}, ${a}, are you anchoring at ${place(S)} tonight? Over.`], [b, `${a}, ${b}, negative, we are heading back to the marina before dark. Over.`], [a, `Roger. Fair winds. ${a}, out.`]],
  (a, b) => [[a, `${b}, ${a}, radio check, channel ${dg(pick([68, 69, 71, 77]))}. How do you read? Over.`], [b, `${a}, ${b}, loud and clear. How me? Over.`], [a, `Loud and clear. Thank you. ${a}, out.`]],
  (a, b) => [[a, `${b}, ${a}, are you joining the barbecue on the pontoon later? Over.`], [b, `${a}, ${b}, wouldn't miss it. We will bring the drinks. Over.`], [a, `Excellent. ${a}, out.`]],
  (a, b, S) => [[a, `${b}, ${a}, did you see the committee boat out by the start line? Over.`], [b, `${a}, ${b}, affirm. Looks like a windward-leeward course today. Over.`], [a, `Roger that. ${a}, out.`]],
  (a, b, S) => [[a, `${b}, ${a}, we have a tidy ${kn(S.windSpeed)} knots here, perfect for the spinnaker. Over.`], [b, `${a}, ${b}, not for us, we are reefing early. Over.`], [a, `Sensible. ${a}, out.`]],
];
const berth = (a, S) => [[a, `${MBC}, ${MBC}, this is ${a}, over.`], [MBC, `${a}, this is ${MBC}, go ahead.`],
  [a, `${MBC}, ${a}, ten metre sailing yacht, two persons on board, request a berth for one night. Over.`],
  [MBC, `${a}, ${MBC}, berth ${dg(1 + ((R() * 40) | 0))}, pontoon ${pick(['alpha', 'bravo', 'charlie', 'delta'])}. Report when alongside. Over.`], [a, `${MBC}, ${a}, understood, thank you. Out.`]];
const PORT = {
  12: S => { const [a] = two(); return pick([() => berth(a, S), () => [[a, `${MBC}, ${a}, request the fuel dock, ten minutes out. Over.`], [MBC, `${a}, ${MBC}, the fuel dock is occupied, stand by one five minutes. Over.`], [a, `Standing by. ${a}, out.`]],
    () => [[a, `${MBC}, ${a}, departing the marina for a day sail, heading ${compass(S.windDirFrom)}. Over.`], [MBC, `${a}, ${MBC}, roger, have a safe trip. Out.`]]])(); },
  14: S => pick([() => [[IPC, `All vessels, all vessels, this is ${IPC}. Island Ferry is departing the harbour in five minutes. Keep clear of the fairway. Out.`]],
    () => [[IPC, `All vessels, ${IPC}. Next high water at ${dg(14 + ((R() * 8) | 0))} ${dg(pick([0, 1, 2, 3, 4, 5]))} ${dg(pick([0, 5]))}, height one point four metres. Out.`]],
    () => { const [a] = two(); return [[a, `${IPC}, ${IPC}, this is ${a}, inbound from ${place(S)}, request entry. Over.`], [IPC, `${a}, ${IPC}, entry approved, keep to starboard of the channel. Over.`], [a, `Starboard side, ${a}, out.`]]; }])(),
  74: S => berth(pick(YACHTS), S),
};
const GEN = {
  6: () => { const [a, b] = two(); return [[a, `${b}, ${a}, I am on your port quarter, I will pass you starboard to starboard. Over.`], [b, `${a}, ${b}, understood, starboard to starboard. Out.`]]; },
  10: S => [[CG, `All stations, this is ${CG}. A patrol launch will be conducting a training exercise off ${place(S)} this afternoon. Keep a good lookout. Out.`]],
  13: S => { const [a] = two(); return [[a, `All vessels, all vessels, this is ${a}, passing ${place(S)} ${pick(['northbound', 'southbound', 'eastbound'])}. Request a safe pass. Over.`]]; },
  67: () => { const [a, b] = two(); return TOPICS[4](a, b); },
};
function move(S) { // call on 16/9, then switch to a working channel and chat there
  const [a, b] = two(), c = pick([68, 69, 71, 77, 6]);
  return { lines: [[a, `${b}, ${b}, this is ${a}, ${a}, over.`], [b, `${a}, this is ${b}. Switch to channel ${dg(c)}. Over.`], [a, `${b}, ${a}, switching to ${dg(c)}. Out.`]],
    fu: { ch: c, lines: pick(TOPICS)(a, b, S) } };
}
const WXTXT = S => {
  const from = deg(S.windDirFrom), k = kn(S.windSpeed), b = S.bft | 0, fc = wxFc(b), cn = compass(S.windDirFrom), c2 = P16[(Math.round(from / 22.5) + fc.turn * 2 + 16) % 16];
  const lo = Math.max(1, b + fc.d), hi = lo + 1;
  return `This is ${CG} with the weather bulletin for local waters. Wind ${cn}, ${dg(String(Math.round(from / 10) * 10 % 360).padStart(3, '0'))} degrees, ${k} knots. ` +
    `Force ${b}, ${S.bftName || ''}. Sea state ${SEA[Math.min(b, 12)]}. ${S.sky || 'Visibility good.'} ` +
    `Forecast. ${fc.turn > 0 ? 'Veering' : 'Backing'} ${c2}, ${W[Math.min(lo, 9)]} to ${W[Math.min(hi, 9)]} later. ${CG}, out.`;
};
const fc = { b: -1, turn: 1, d: 0 };
function wxFc(b) { if (fc.b !== b) { fc.b = b; fc.turn = R() < 0.5 ? -1 : 1; fc.d = pick([-1, 0, 0, 1]); } return fc; }

export function createVHF() {
  let on = store('pwr') !== '0', sel = Math.max(0, CH.findIndex(c => c[0] === +store('ch'))), vol = +(store('vol') ?? 6), sql = +(store('sql') ?? 3), dw = store('dw') === '1', hi = true;
  if (!(vol >= 0 && vol <= 10)) vol = 6; if (!(sql >= 0 && sql <= 9)) sql = 3;
  if (store('ch') == null) sel = I16;
  let live = null, txOn = false, onPtt = null;   // live: name of a real player being received on 16 (or null)
  let prev = I9, stage = 0, now = 0, S = { places: [] }, dirty = true;
  const convs = [], T = CH.map(c => (GAP[c[0]] ? rnd(3, GAP[c[0]][1] * 0.6) : 1e9));
  const air = { ph: 0, t: 0, c: null, spDone: false, tok: 0, sig: 0, ch: -1 };   // ph: 0 idle, 1 head, 2 voice, 3 tail
  const ev = { sec: rnd(240, 600), pan: rnd(900, 1800), may: rnd(3000, 5400), groundAt: 0, groundN: 0, ag: false, wx: null };

  // ---- DOM ----
  const box = document.createElement('div');
  box.innerHTML = `
<style>
#vhf{pointer-events:auto;width:248px;box-sizing:border-box;padding:8px 10px 10px;border-radius:var(--r);
  background:var(--metal);border:1px solid var(--line);
  font:11px/1.2 ui-monospace,Menlo,monospace;color:#a9bac8;user-select:none}
#vhf .lcd{background:#9fb59b;border:1px solid #000;border-radius:3px;padding:4px 7px 5px;height:58px;overflow:hidden;color:#142214;
  box-shadow:inset 0 0 10px rgba(20,40,20,.55),0 0 8px rgba(150,200,140,.25)}
#vhf.off .lcd{background:#2d352c;color:#2d352c;box-shadow:inset 0 0 8px #000}
#vhf .ic{display:flex;gap:6px;font-size:9px;align-items:center;height:11px}
#vhf .ic b{opacity:.16}#vhf .ic b.on{opacity:1}
#vhf .sig{margin-left:auto;width:52px;height:6px;border:1px solid currentColor;opacity:.5}
#vhf .sig i{display:block;height:100%;width:0;background:currentColor}
#vhf .mid{display:flex;align-items:baseline;gap:8px;margin-top:2px;white-space:nowrap}
#vhf .big{font-size:32px;font-weight:bold;letter-spacing:1px;line-height:1.1;min-width:50px}
#vhf .nm{font-size:10px;overflow:hidden}
#vhf.off .ic,#vhf.off .mid{visibility:hidden}
#vhf .row{display:flex;gap:4px;margin-top:6px;align-items:center}
#vhf button{flex:1;min-height:26px;font:inherit;font-size:10px;color:#ccd;background:linear-gradient(#3a3e46,#24272d);border:1px solid #000;border-radius:3px;
  padding:3px 0;cursor:pointer;box-shadow:inset 0 1px 0 #555}
#vhf button:active,#vhf button.on{background:#1b1d22}#vhf button.on{color:var(--acc)}
#vhf .ptt{touch-action:none;color:#fc8}#vhf .ptt.on{color:#f66}
#vhf .pwr{color:#f66}#vhf:not(.off) .pwr{color:var(--acc)}
</style>
<div id="vhf" class="off">
  <div class="lcd"><div class="ic"><b class="tx">TX</b><b class="rx">RX</b><b class="pw">HI</b><b class="dw">DW</b><b class="sq"></b><span class="sig"><i></i></span></div>
  <div class="mid"><span class="big">16</span><span class="nm"></span></div></div>
  <div class="row"><button class="pwr" data-a="pwr" title="U" aria-label="VHF power"><svg class="ic" aria-hidden="true"><use href="#i-power"/></svg></button><button data-a="c-" title=",">CH▼</button><button data-a="c+" title=".">CH▲</button>
  <button data-a="169">16/9</button><button class="bdw" data-a="dw">DW</button></div>
  <div class="row"><button data-a="s-">SQL▼</button><button data-a="s+">SQL▲</button><button data-a="v-">VOL▼</button><button data-a="v+">VOL▲</button></div>
  <div class="row"><button class="ptt" title="hold O">PTT (hold O) - ch 16</button></div>
</div>`;
  localize(box); document.body.appendChild(box);
  const el = box.querySelector('#vhf'), $ = s => el.querySelector(s);

  // ---- audio ----
  let ctx = null, nz = null, hissG, crackG, bedG, out, ready = false, hissT = -1, crT = 0, duckT = 0;
  function initAudio() {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      ctx = ctx || new C(); if (ctx.state === 'suspended') ctx.resume();
      if (!nz) {
        out = ctx.createGain(); out.connect(ctx.destination);
        nz = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nz.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1;
        const chain = (g, hp, lp, q = 0.7) => { const s = ctx.createBufferSource(); s.buffer = nz; s.loop = true;
          const a = ctx.createBiquadFilter(); a.type = 'highpass'; a.frequency.value = hp; const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = lp; b.Q.value = q;
          const o = ctx.createGain(); o.gain.value = g; s.connect(a); a.connect(b); b.connect(o); o.connect(out); s.start(); return o; };
        hissG = chain(0, 300, 3200); bedG = chain(0, 500, 2600, 1.5); crackG = chain(0, 1200, 3000, 2);
      }
      ready = true; speechSynthesis.getVoices(); dirty = true;
    } catch { ready = false; }
  }
  const unlock = () => { if (!ready || ctx.state !== 'running') initAudio(); };
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
  function burst(dur, g) { // squelch "kssh": band-passed noise burst with fast decay
    if (!ready) return;
    const s = ctx.createBufferSource(); s.buffer = nz; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.6;
    const e = ctx.createGain(), t = ctx.currentTime; e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(e); e.connect(out); s.start(t, R()); s.stop(t + dur + 0.05);
  }
  let voices = null;
  const hash = s => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
  function speak(who, text) {
    const tok = ++air.tok; air.spDone = false;
    try {
      const ss = window.speechSynthesis; if (!ss) throw 0;
      voices = voices && voices.length ? voices : ss.getVoices().filter(v => /^en/i.test(v.lang));
      const u = new SpeechSynthesisUtterance(text), h = hash(who);
      if (voices.length) u.voice = voices[h % voices.length];
      u.lang = 'en-GB'; u.rate = 1.12; u.pitch = 0.75 + (h % 5) * 0.08; u.volume = Math.min(1, vol / 10);
      u.onend = u.onerror = () => { if (tok === air.tok) air.spDone = true; };
      ss.cancel(); ss.speak(u);
    } catch { /* no TTS: timer fallback ends the line */ }
  }
  const stopSpeech = () => { air.tok++; try { window.speechSynthesis && speechSynthesis.cancel(); } catch {} };
  function audio(dt) {
    if (!ready) return;
    const vg = on ? Math.pow(vol / 10, 1.6) : 0; if (Math.abs(out.gain.value - vg) > 0.001) out.gain.setTargetAtTime(vg, ctx.currentTime, 0.03);
    const rx = air.ph > 0 && air.ph < 3, h = !on ? 0 : rx ? 0.015 : sql === 0 ? 0.1 : 0;
    if (h !== hissT) { hissT = h; hissG.gain.setTargetAtTime(h, ctx.currentTime, 0.05); }
    const bed = air.ph === 2 ? 0.035 : 0; if (bedG.gain.value !== bed) bedG.gain.setTargetAtTime(bed, ctx.currentTime, 0.05);
    if (air.ph === 2 && vg > 0 && (duckT -= dt) <= 0) { duckT = 0.25; duck(0.62, 0.5); }   // the world steps back while somebody talks
    if (air.ph === 2 && (crT -= dt) <= 0) { crT = rnd(0.04, 0.14); crackG.gain.setTargetAtTime(R() < 0.35 ? rnd(0.04, 0.16) : 0.005, ctx.currentTime, 0.01); }
    else if (air.ph !== 2 && crackG.gain.value > 0) crackG.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  }

  // ---- traffic ----
  function spawn(ch, lines, o = {}) {
    if ((!BOTS && !o.rc) || convs.length > 12) return null;   // o.rc: race control is exempt from the BOTS gate
    const c = { ch, lines, i: 0, at: now + (o.delay || 0), prio: o.prio || 0, exp: o.exp || 0, sig: o.sig || 3 + ((R() * 7) | 0), fu: o.fu || null, wx: !!o.wx };
    convs.push(c); return c;
  }
  const idx = n => CH.findIndex(c => c[0] === n);
  const raceActive = () => S.race && (S.race.state === 'countdown' || S.race.state === 'racing');
  function generate(i) {
    const ch = CH[i][0];
    let g;
    if (ch === 16) {
      const r = R(), P = nm(S);
      if (r < 0.14) { // someone calls the player (who cannot answer)
        const o = pick([CG, MBC, pick(YACHTS)]);
        const t = o === CG ? pick([`${P}, ${P}, this is ${CG}, radio check, channel one six. Over.`, `${P}, ${P}, this is ${CG}. Be advised, wind in your area force ${S.bft | 0}, ${compass(S.windDirFrom)}. Over.`])
          : o === MBC ? `${P}, ${P}, this is ${MBC}. We have a berth free if you want to come in. Call us on channel one two. Over.`
            : `${P}, ${P}, this is ${o}. Lovely sailing, we are admiring you off ${place(S)}. Over.`;
        g = { lines: [[o, t], [o, `${P}, this is ${o}, no reply. Out.`]], dly: 12 };
      } else if (r < 0.75) g = move(S);
      else { const [a, b] = two(); g = { lines: [[a, `${b}, ${b}, this is ${a}, radio check, over.`], [b, `${a}, this is ${b}, loud and clear, over.`], [a, `Thank you. ${a}, out.`]] }; }
    } else if (ch === 9) g = R() < 0.7 ? move(S) : { lines: pick(TOPICS)(...two(), S) };
    else if (ch === 72) { if (raceActive()) return; g = { lines: pick(TOPICS)(...two(), S) }; }
    else if (PORT[ch]) g = { lines: PORT[ch](S) };
    else if (GEN[ch]) g = { lines: GEN[ch](S) };
    else g = { lines: pick(TOPICS)(...two(), S) };
    const c = spawn(ch, g.lines, { fu: g.fu });
    if (c && g.dly) c.dly = g.dly;
  }
  function say72(text, exp) {
    if (air.ph && air.ch === 72 && air.c.prio < 1) { stopSpeech(); air.ph = 0; advance(air.c, 0); } // race calls cut in on chatter
    spawn(72, [[RC, text]], { rc: true, prio: 1, exp: now + (exp || 8), sig: 8 });
  }
  const secs = t => { const p = t.indexOf(':'); return p < 0 ? 0 : (+t.slice(t[0] === '-' ? 1 : 0, p)) * 60 + (+t.slice(p + 1, p + 3) || 0); };
  let nfs = -1, rs = '', rl = '', rn = '', rt = '', fired = 0, ocsP = false;
  function raceTick() {
    const r = S.race; if (!r) return; const P = nm(S);
    if (r.state !== rs) {
      if (r.state === 'countdown') {
        fired = 0; const s = secs(r.timeText || ''); for (let k = 0; k < THR.length; k++) if (THR[k] >= s - 2) fired |= 1 << k;
        const by = r.by ? `Race called by ${r.by}, course ${String(r.bearing).padStart(3, '0')}. ` : '', left = s >= 150 ? `Warning signal in ${Math.round(s / 60)} minutes.` : s >= 60 ? `Start in ${Math.round(s / 60)} minutes.` : `Start in ${s} seconds.`;
        say72(`All stations, this is ${RC}. ${by}Course is windward-leeward, start line laid. Wind ${compass(S.windDirFrom)}, ${kn(S.windSpeed)} knots. ${left}`, 12);
        nfs = 0;
      } else if (r.state === 'racing' && rs === 'countdown') say72('Start! Start! The race has started.');
      else if (r.state === 'finished' && /:/.test(r.timeText || '')) { const s = secs(r.timeText || ''); say72(`${P}, finished. Elapsed time ${Math.floor(s / 60)} minutes ${s % 60} seconds. ${pick(['Well sailed.', 'Thank you, race officer.'])}`, 20); }
      rs = r.state; rl = r.legText;
    } else if (rs === 'countdown' && r.timeText !== rt) {
      rt = r.timeText; const s = secs(rt);
      for (let k = 0; k < THR.length; k++) if (!(fired & (1 << k)) && s <= THR[k]) { fired |= 1 << k; say72(CALL[k], 6); }
    } else if (rs === 'racing') {
      if (r.legText !== rl) {
        const t = rn === 'start' ? `${P}, you are started.` : rn === 'mark' ? `${P}, rounding windward mark.` : rn === 'gate' ? `${P}, rounding the leeward gate.` : '';
        if (t) say72(t, 10);
        rl = r.legText;
      }
      if (r.ocs && !ocsP) say72(`${P}, you were over the line early. Individual recall. Return and re-start.`, 10);
      ocsP = !!r.ocs;
    }
    const fin = r.finishers || [];   // shared race: announce the first three finishers (not ourselves: we get a personal call)
    if (nfs < 0 || fin.length < nfs) nfs = fin.length;       // first look / new race: don't replay old finishes
    while (nfs < fin.length) { const f = fin[nfs++], s = Math.round(f.ms / 1000); if (nfs <= 3 && !f.me) say72(`${f.n}, finished ${['first', 'second', 'third'][nfs - 1]}. Elapsed time ${Math.floor(s / 60)} minutes ${s % 60} seconds.`, 15); }
    rn = r.nextType;
  }
  const monitored = ch => on && (ch === CH[sel][0] || (dw && ch === 16));
  const heard = c => monitored(c.ch) && c.sig >= sql;
  const endConv = (i) => { const c = convs[i]; if (c.fu) spawn(c.fu.ch, c.fu.lines, { delay: rnd(4, 9) }); if (c === ev.wx) ev.wx = null; convs[i] = convs[convs.length - 1]; convs.pop(); };
  function advance(c, extra) { c.i++; c.at = now + extra + (c.dly && c.i === 1 ? c.dly : rnd(1.2, 3)); if (c.wx) c.at = now + extra + 2; }

  function update(dt, state) {
    if (state) S = state; dt = Math.min(dt, 0.25); now += dt;
    if (!S.places) S.places = [];
    // schedule background traffic (heard or not)
    for (let i = 0; i < CH.length; i++) if (T[i] <= now) { const g = GAP[CH[i][0]]; if (g) { T[i] = now + rnd(g[0], g[1]); generate(i); } }
    if (now > ev.sec) { ev.sec = now + rnd(480, 900); const w = 'Securité, securité, securité. All stations, all stations, all stations.';
      spawn(16, [[CG, `${w} This is ${CG}, ${CG}. ${pick(['Weather bulletin', 'Navigational warning', 'Gale warning'])} follows. Listen on channel two three. ${CG}, out.`]], { prio: 1, sig: 8 }); }
    if (now > ev.pan) { ev.pan = now + rnd(1500, 2700); const a = pick(YACHTS), p = place(S);
      spawn(16, [[a, `Pan-pan, pan-pan, pan-pan. All stations, all stations, all stations. This is ${a}, ${a}, ${a}. Position ${dg(1 + ((R() * 3) | 0))} miles ${pick(['north', 'south', 'east', 'west'])} of ${p}. ${pick(['Engine failure, drifting', 'Fouled propeller, unable to manoeuvre', 'Crew member injured, not life-threatening'])}. ${dg(2 + ((R() * 3) | 0))} persons on board. Request assistance. Over.`],
        [CG, `${a}, ${a}, this is ${CG}. Received your Pan-pan. Assistance is on the way. Stay on channel one six. Over.`]], { prio: 1, sig: 7 }); }
    if (now > ev.may) { ev.may = now + rnd(4000, 7000); const a = pick(YACHTS), p = place(S);
      spawn(16, [[CG, `Mayday relay, Mayday relay, Mayday relay. All stations, all stations, all stations. This is ${CG}. Yacht ${a} reports taking water near ${p}. All vessels in the area keep clear and maintain a listening watch. Out.`]], { prio: 2, sig: 8 });
      spawn(16, [[CG, `Mayday. All stations, all stations, all stations. This is ${CG}. Cancel Mayday relay. Yacht ${a} is safe and under tow. Seelonce feenee. Out.`]], { prio: 1, sig: 8, delay: rnd(90, 150) }); }
    // aground
    if (S.aground && !ev.ag) { ev.ag = true; ev.groundAt = now + 5; ev.groundN = 0; } else if (!S.aground) ev.ag = false;
    if (ev.ag && ev.groundN < 2 && now >= ev.groundAt) { const P = nm(S); ev.groundN++; ev.groundAt = now + 40;
      spawn(16, [[CG, ev.groundN === 1 ? `${P}, ${P}, ${P}, this is ${CG}. We observe you are not moving and may be aground. Do you require assistance? Over.`
        : `${P}, ${P}, this is ${CG}. Still no reply. If you are aground and need help, call Mayday or Pan-pan on channel one six. Over.`]], { prio: 2, sig: 9 }); }
    raceTick();
    // weather loop only when tuned to WX
    if (on && sel === WXI && !ev.wx) ev.wx = spawn(23, [[CG, WXTXT(S)]], { sig: 9, wx: true, delay: 0.8 });
    // air state machine
    if (live) { if (air.ph) { stopSpeech(); air.ph = 0; advance(air.c, 0); dirty = true; } }   // real voice ducks procedural traffic
    else if (air.ph === 0) {
      let best = null;
      for (let i = convs.length - 1; i >= 0; i--) {
        const c = convs[i];
        if (c.i >= c.lines.length) { if (c.at <= now) endConv(i); continue; }
        if (c.at > now) continue;
        if (c.exp && now > c.exp) { endConv(i); continue; }
        if (heard(c)) { if (!best || c.prio > best.prio) best = c; } else advance(c, est(c.lines[c.i][1]));
      }
      if (best) {
        const c = best; air.c = c; air.ph = 1; air.t = now + 0.3; air.ch = c.ch; air.sig = c.sig; dirty = true;
        if (ready && vol > 0) burst(0.18, 0.5);
      }
    } else if (!monitored(air.c.ch) || air.c.sig < sql) { stopSpeech(); air.ph = 0; advance(air.c, 0); dirty = true; }
    else if (air.ph === 1 && now >= air.t) {
      const l = air.c.lines[air.c.i]; air.ph = 2; air.t = now + est(l[1]) / 1.12 + 4; air.spDone = false;
      if (ready && vol > 0) speak(l[0], l[1]); else air.t = now + est(l[1]);
    } else if (air.ph === 2 && (air.spDone || now >= air.t)) {
      air.ph = 3; air.t = now + 0.35; stopSpeech(); if (ready && vol > 0) burst(0.28, 0.4);
    } else if (air.ph === 3 && now >= air.t) { air.ph = 0; advance(air.c, 0); dirty = true; }
    audio(dt);
    if (volT && performance.now() > volT) { volT = 0; dirty = true; }   // volume bar times out -> channel name again
    if (dirty) draw();
  }

  // ---- UI ----
  function draw() {
    dirty = false; el.classList.toggle('off', !on);
    const rx = (air.ph > 0 || !!live) && on, i = live ? I16 : rx ? idx(air.ch) : sel, c = CH[i];
    $('.big').textContent = c[0] === 23 ? 'WX' : String(c[0]).padStart(2, '0');
    $('.nm').textContent = volT ? 'VOL ' + '\u25AE'.repeat(vol) + '\u25AF'.repeat(10 - vol) + ' ' + vol : live ? live : tr(c[1]);
    const set = (s, v) => $(s).classList.toggle('on', v);
    set('.rx', rx); set('.tx', txOn); set('.dw', dw); set('.pw', true); $('.pw').textContent = hi ? 'HI' : 'LO'; $('.sq').textContent = 'SQL ' + sql; set('.sq', sql > 0); set('.bdw', dw);
    $('.sig i').style.width = rx ? (live ? 9 : air.sig) / 9 * 100 + '%' : '0';
  }
  let volT = 0;   // while set: the LCD name line shows the volume bar
  function setIdx(i) { sel = (i + CH.length) % CH.length; stage = 0; store('ch', CH[sel][0]); dirty = true; }
  const api = {
    update,
    power() { on = !on; store('pwr', on ? '1' : '0'); if (!on) { stopSpeech(); air.ph = 0; } unlock(); dirty = true; },
    state: () => ({ on, ch: CH[sel][0], dw, vol }),   // vol 0..10
    liveRx(name) { name = name || null; if (name !== live) { live = name; dirty = true; } },
    tx(b) { if (b !== txOn) { txOn = b; dirty = true; } },
    onPtt(fn) { onPtt = fn; },   // fn(down:boolean) from the panel PTT button
    setChannel(n) { const i = typeof n === 'string' ? WXI : idx(n); if (i >= 0) setIdx(i); },
  };
  const act = a => {
    if (a === 'pwr') return api.power();
    if (!on) return;
    if (a === 'c-') setIdx(sel - 1); else if (a === 'c+') setIdx(sel + 1);
    else if (a === '169') { if (sel === I16) { setIdx(I9); stage = 1; } else if (sel === I9 && stage === 1) setIdx(prev); else { prev = sel; setIdx(I16); } }
    else if (a === 'dw') { dw = !dw; store('dw', dw ? '1' : '0'); }
    else if (a === 's-' || a === 's+') { sql = Math.min(9, Math.max(0, sql + (a === 's+' ? 1 : -1))); store('sql', sql); }
    else if (a === 'v-' || a === 'v+') { vol = Math.min(10, Math.max(0, vol + (a === 'v+' ? 1 : -1))); store('vol', vol); volT = performance.now() + 2000; }
    dirty = true;
  };
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a));
  $('.pw').onclick = () => { hi = !hi; dirty = true; };
  const pb = $('.ptt'), pt = d => { pb.classList.toggle('on', d); onPtt && onPtt(d); };
  pb.addEventListener('pointerdown', e => { pb.setPointerCapture(e.pointerId); pt(true); });
  ['pointerup', 'pointercancel'].forEach(t => pb.addEventListener(t, () => pt(false)));
  el.addEventListener('mousedown', e => e.stopPropagation());   // don't orbit the camera when pressing buttons
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
    if (e.code === 'KeyU') act('pwr'); else if (e.code === 'Comma') act('c-'); else if (e.code === 'Period') act('c+');
  });
  draw();
  return api;
}
