// Multifunction instrument row (B&G / Raymarine style), bottom-centre. Plain ES module, no deps.
// createInstruments() -> { update(dt, data), toggle() }
//
// data (all optional; missing / non-finite fields show "—"). Angles rad, speeds m/s, distances m.
//   x, z            boat world position
//   heading         compass heading (rad)
//   speed           speed through water (m/s)
//   cogVel          {x, z} ground velocity (m/s)  -> SOG / COG
//   windDir         direction wind blows TOWARD (rad)           [minimap shape, unused here]
//   windSpeed       mean wind (m/s)
//   aws, awa        apparent wind speed (m/s) / angle rel. bow (rad, + = from starboard)
//   tws             true wind speed (m/s)
//   twd             true wind direction wind comes FROM (rad) = heading + T.twa
//   nextMark        {x, z, type} | null   (race next target; used for RACE page bearing/distance)
//   optTwaUp, optTwaDown   target true wind angles (rad, 0..PI)
//   T               yacht.telemetry (speed heading heel pitch aws awa tws twa vmg leeway rudder
//                   mainReef jibFurl spin spinCollapsed ...). Rad / m/s.
//   depth           water depth in metres, positive (= -groundHeight(x,z)); null/undefined = unknown
//   race            { state: 'setup'|'countdown'|'racing'|'finished', timeText: '1:23.4'|'-0:45', legText: 'Start'|'2/5' } | null
//   engine          { on, running, rpm, throttle (-0.6..1) }
//   (extra keys such as marks/trail/windSpeed are ignored)

import { tr } from './i18n.js';

const KN = 1.943844, D2R = Math.PI / 180, TAU = Math.PI * 2, NM = 1852;
const W = 150, H = 110;
const KEY = 'instruments.pages.v1';
const SHALLOW = 5, DEPTH_CAP = 60; // islands.js seabed is -60 m, so open sea reads a flat 60 -> shown ">60"
const C = { bg0: '#0b1216', bg1: '#02060a', fg: '#eef5fb', dim: '#7f8e94', cy: '#5cc8ff', am: '#ffb454', red: '#ff4d4d', gr: '#3ddc84' };
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace';

const ok = v => typeof v === 'number' && Number.isFinite(v);
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const deg360 = r => ((r / D2R) % 360 + 360) % 360;
const fmt = (v, d = 1) => (ok(v) ? v.toFixed(d) : '—');
const kn = v => (ok(v) ? v * KN : NaN);
const b3 = r => (ok(r) ? String(Math.round(deg360(r)) % 360).padStart(3, '0') : '—');
const hms = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

// ---- drawing helpers (g is a 150x110 CSS-px context) ----
function cap(g, name, unit) {
  g.textBaseline = 'top'; g.textAlign = 'left'; g.fillStyle = C.dim; g.font = `600 10px ${MONO}`; g.fillText(tr(name), 8, 6);   // cap() and small() translate what they draw
  if (unit) { g.textAlign = 'right'; g.fillText(tr(unit), W - 8, 6); }
}
function big(g, s, x, y, size, col = C.fg, align = 'center') {
  g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = col; g.font = `700 ${size}px ${MONO}`; g.fillText(s, x, y);
}
function small(g, s, x, y, col = C.dim, align = 'left', size = 11) {
  g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = col; g.font = `600 ${size}px ${MONO}`; g.fillText(tr(s), x, y);
}
function spark(g, arr, x, y, w, h, col, lo, hi, wrapRef) { // line chart of ring-array samples (NaN gaps skipped)
  const v = arr.filter(ok); if (v.length < 2) { small(g, 'collecting…', x + w / 2, y + h / 2, C.dim, 'center', 10); return; }
  if (lo == null) lo = Math.min(...v);
  if (hi == null) hi = Math.max(...v);
  if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, w, h);
  g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath();
  let pen = false, prev = 0;
  arr.forEach((val, i) => {
    if (!ok(val)) { pen = false; return; }
    const px = x + i / (arr.length - 1) * w, py = y + h - (val - lo) / (hi - lo) * h;
    if (wrapRef && pen && Math.abs(val - prev) > 180) pen = false; // don't draw across 0/360
    pen ? g.lineTo(px, py) : g.moveTo(px, py); pen = true; prev = val;
  });
  g.stroke();
  return [lo, hi];
}
function arrowIn(g, cx, cy, R, a, len, col, wd) { // arrow at rim angle a (clockwise from bow) pointing at centre
  const ux = Math.sin(a), uy = -Math.cos(a), hx = cx + ux * (R - len), hy = cy + uy * (R - len), px = -uy, py = ux;
  g.strokeStyle = g.fillStyle = col; g.lineWidth = wd; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx + ux * R, cy + uy * R); g.lineTo(hx, hy); g.stroke();
  g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx - ux * -6 + px * 3.5, hy - uy * -6 + py * 3.5);
  g.lineTo(hx - ux * -6 - px * 3.5, hy - uy * -6 - py * 3.5); g.closePath(); g.fill();
}
function boat(g, cx, cy, s, col = 'rgba(255,255,255,.85)') { // bow-up silhouette, length ~ 2.2*s
  g.fillStyle = col; g.beginPath(); g.moveTo(cx, cy - s);
  g.bezierCurveTo(cx + .5 * s, cy - .3 * s, cx + .45 * s, cy + .7 * s, cx + .35 * s, cy + s);
  g.lineTo(cx - .35 * s, cy + s); g.bezierCurveTo(cx - .45 * s, cy + .7 * s, cx - .5 * s, cy - .3 * s, cx, cy - s); g.fill();
}
function bar(g, frac, x, y, w, h, col, centered) { // frac 0..1 or -1..1 when centered
  g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x, y, w, h);
  g.fillStyle = col;
  if (centered) { const f = Math.max(-1, Math.min(1, frac)); g.fillRect(x + w / 2 + Math.min(0, f) * w / 2, y, Math.abs(f) * w / 2, h); g.fillStyle = C.fg; g.fillRect(x + w / 2 - .5, y - 2, 1, h + 4); }
  else g.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
}
const side = a => tr(a >= 0 ? 'S|side' : 'P|side'); // starboard / port

// ---- pages: draw(g, d, s) where s = derived state (sog, cog, history, trip, flash) ----
const PAGES = [
  { id: 'wind', name: 'WIND', draw(g, d, s) {
    cap(g, 'WIND', 'kn');
    const cx = 46, cy = 62, R = 40, T = d.T || {};
    const awa = ok(d.awa) ? d.awa : T.awa, tws = ok(d.tws) ? d.tws : T.tws, aws = ok(d.aws) ? d.aws : T.aws;
    // close-hauled sectors (AWA 20..60 deg) red port / green starboard
    g.lineWidth = 5; g.lineCap = 'butt';
    for (const [sg, col] of [[-1, C.red], [1, C.gr]]) {
      g.strokeStyle = col; g.globalAlpha = .75; g.beginPath();
      const a0 = (sg > 0 ? 20 : -60) * D2R - Math.PI / 2, a1 = (sg > 0 ? 60 : -20) * D2R - Math.PI / 2;
      g.arc(cx, cy, R - 2.5, a0, a1); g.stroke(); g.globalAlpha = 1;
    }
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
    for (let a = 0; a < 360; a += 30) { const r = a * D2R, u = Math.sin(r), v = -Math.cos(r), l = a % 90 === 0 ? 7 : 4;
      g.beginPath(); g.moveTo(cx + u * (R - 5 - l + 4), cy + v * (R - 5 - l + 4)); g.lineTo(cx + u * (R - 5 + 4), cy + v * (R - 5 + 4)); g.strokeStyle = 'rgba(255,255,255,.4)'; g.stroke(); }
    boat(g, cx, cy + 2, 17);
    if (ok(T.twa)) arrowIn(g, cx, cy, R + 1, T.twa, 30, C.cy, 2.5);
    if (ok(awa)) arrowIn(g, cx, cy, R + 1, awa, 26, C.am, 2.5);
    small(g, ok(awa) ? Math.abs(Math.round(awa / D2R)) + '°' + side(awa) : '—', 144, 26, C.am, 'right');
    small(g, 'AWS', 96, 44, C.am); big(g, fmt(kn(aws)), 144, 62, 22, C.fg, 'right');
    small(g, 'TWS', 96, 82, C.cy); big(g, fmt(kn(tws)), 144, 100, 22, C.fg, 'right');
  } },
  { id: 'twind', name: 'TRUE WIND', draw(g, d, s) {
    cap(g, 'TRUE WIND', 'kn  ° from');
    big(g, fmt(kn(d.tws)), 8, 34, 24, C.fg, 'left'); big(g, b3(d.twd) + '°', W - 8, 34, 24, C.cy, 'right');
    small(g, 'TWS', 8, 55, C.dim); small(g, 'TWD', W - 8, 55, C.dim, 'right');
    spark(g, s.hTws, 8, 64, 62, 38, C.fg); spark(g, s.hTwd, 80, 64, 62, 38, C.cy, undefined, undefined, true);
    small(g, '5 min', 39, 106, C.dim, 'center', 8); small(g, '5 min', 111, 106, C.dim, 'center', 8);
  } },
  { id: 'stw', name: 'BOAT SPEED', draw(g, d, s) {
    cap(g, 'STW', 'kn');
    big(g, fmt(kn(d.speed ?? d.T?.speed)), W / 2, 44, 46);
    small(g, 'SOG', 8, 72, C.dim); small(g, fmt(s.sog * KN) + ' ' + tr('kn'), W - 8, 72, C.am, 'right', 13);
    spark(g, s.hSpd, 8, 82, W - 16, 22, C.cy, 0);
  } },
  { id: 'hdg', name: 'HEADING', draw(g, d, s) {
    cap(g, 'HDG', '°M');
    const h = d.heading ?? d.T?.heading;
    big(g, b3(h), W / 2, 36, 40);
    if (ok(h)) { // tape, 80 deg across
      const y = 70, pp = W / 80;
      g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, y - 4, W, 30);
      g.strokeStyle = C.fg; g.fillStyle = C.fg; g.lineWidth = 1; g.font = `600 10px ${MONO}`; g.textAlign = 'center'; g.textBaseline = 'top';
      const d0 = deg360(h);
      for (let a = Math.floor((d0 - 40) / 5) * 5; a <= d0 + 40; a += 5) {
        const x = W / 2 + (a - d0) * pp, aa = ((a % 360) + 360) % 360, major = aa % 10 === 0;
        g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x, y - 4 + (major ? 9 : 5)); g.stroke();
        if (aa % 30 === 0) g.fillText(({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' })[aa] || String(aa / 10), x, y + 7);
      }
      if (ok(s.cog)) { const dx = wrapPi(s.cog - h) / D2R * pp; if (Math.abs(dx) < W / 2 - 3) { g.fillStyle = C.am; g.beginPath(); const x = W / 2 + dx; g.moveTo(x, y - 4); g.lineTo(x - 4, y - 11); g.lineTo(x + 4, y - 11); g.fill(); } }
      g.fillStyle = C.red; g.beginPath(); g.moveTo(W / 2, y - 4); g.lineTo(W / 2 - 4, y - 11); g.lineTo(W / 2 + 4, y - 11); g.fill();
    }
    small(g, 'COG', 8, 102, C.dim); small(g, ok(s.cog) ? b3(s.cog) + '°' : '—', W - 8, 102, C.am, 'right', 13);
  } },
  { id: 'depth', name: 'DEPTH', draw(g, d, s) {
    const dp = d.depth, ok_ = ok(dp), alarm = ok_ && dp < Math.max(SHALLOW, (d.draft ?? 0) + 1);
    cap(g, 'DEPTH', 'm');
    if (alarm && s.flash) { g.fillStyle = 'rgba(255,40,40,.35)'; g.fillRect(0, 0, W, H); }
    big(g, !ok_ ? '—' : dp >= DEPTH_CAP - 0.05 ? `>${DEPTH_CAP}` : dp.toFixed(dp < 10 ? 1 : 0), W / 2, 42, 42, alarm ? C.red : C.fg);
    if (alarm) small(g, s.flash ? 'SHALLOW' : '', W / 2, 70, C.red, 'center', 12);
    spark(g, s.hDepth, 8, 78, W - 16, 26, C.cy);
  } },
  { id: 'vmg', name: 'VMG', draw(g, d, s) {
    cap(g, 'VMG', 'kn');
    const T = d.T || {}, twa = T.twa;
    big(g, fmt(kn(Math.abs(T.vmg))), 8, 36, 34, C.fg, 'left');
    if (!ok(twa)) { small(g, 'TWA —', 8, 66); return; }
    const up = Math.abs(twa) < Math.PI / 2, tgt = up ? d.optTwaUp : d.optTwaDown;
    small(g, 'TWA', 8, 66, C.dim); small(g, Math.abs(Math.round(twa / D2R)) + '°' + side(twa), W - 8, 66, C.cy, 'right', 13);
    small(g, up ? 'TGT UP' : 'TGT DN', 8, 84, C.dim);
    small(g, ok(tgt) ? Math.round(tgt / D2R) + '°' : '—', W - 8, 84, C.am, 'right', 13);
    if (ok(tgt)) { const e = Math.abs(twa) - tgt; // + = too wide / bearing away of target
      small(g, 'ERR', 8, 101, C.dim); small(g, (e >= 0 ? '+' : '') + Math.round(e / D2R) + '°', W - 8, 101, Math.abs(e) < 4 * D2R ? C.gr : C.am, 'right', 13); }
    // ponytail: polar % skipped, yacht.js exposes no polar / target boat speed
  } },
  { id: 'heel', name: 'HEEL / TRIM', draw(g, d) {
    const T = d.T || {}; cap(g, 'HEEL', '°');
    const cx = 44, cy = 58, R = 36;
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R, Math.PI, 0); g.stroke();
    for (let a = -45; a <= 45; a += 15) { const r = a * D2R; g.beginPath(); g.moveTo(cx + Math.sin(r) * (R - 4), cy - Math.cos(r) * (R - 4)); g.lineTo(cx + Math.sin(r) * R, cy - Math.cos(r) * R); g.stroke(); }
    if (ok(T.heel)) { // stern view: hull rotates, + = to starboard (right)
      g.save(); g.translate(cx, cy); g.rotate(T.heel);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.moveTo(-20, -4); g.lineTo(20, -4); g.lineTo(11, 8); g.lineTo(-11, 8); g.fill();
      g.fillRect(-1, -34, 2, 30); g.fillStyle = C.cy; g.beginPath(); g.moveTo(0, 8); g.lineTo(-2, 22); g.lineTo(2, 22); g.fill(); g.restore();
    }
    big(g, ok(T.heel) ? Math.abs(Math.round(T.heel / D2R)) + side(T.heel) : '—', 118, 28, 24);
    small(g, 'PITCH', 92, 50, C.dim); small(g, ok(T.pitch) ? (T.pitch >= 0 ? '+' : '') + (T.pitch / D2R).toFixed(1) + '°' : '—', 144, 64, C.cy, 'right', 13);
    small(g, 'LEEWAY', 92, 80, C.dim); small(g, ok(T.leeway) ? Math.abs(T.leeway / D2R).toFixed(1) + '°' + side(T.leeway) : '—', 144, 94, C.am, 'right', 13);
    small(g, 'Heel +S / −P', 8, 102, C.dim, 'left', 9);
  } },
  { id: 'rudder', name: 'RUDDER', draw(g, d) {
    const r = d.T?.rudder; cap(g, 'RUDDER', '°');
    big(g, ok(r) ? Math.abs(Math.round(r / D2R)) + '°' + (Math.round(r / D2R) === 0 ? '' : side(r)) : '—', W / 2, 46, 40, C.fg);
    const MAX = 35 * D2R; // controls.rudder*35 in main.js HUD
    if (ok(r)) bar(g, r / MAX, 12, 84, W - 24, 10, r < 0 ? C.red : C.gr, true);
    small(g, 'P|side', 8, 99, C.red, 'left', 9); small(g, 'S|side', W - 8, 99, C.gr, 'right', 9);
  } },
  { id: 'sails', name: 'SAILS / ENGINE', draw(g, d) {
    const T = d.T || {}, e = d.engine || {}; cap(g, 'SAILS / ENG');
    const reef = [tr('Full'), tr('Reef 1'), tr('Reef 2'), tr('Down')][Math.max(0, Math.min(3, Math.round(T.mainReef)))] ?? '—';
    const sp = !ok(T.spin) ? '—' : T.spin < 0.005 ? 'down' : T.spin < 0.995 ? 'hoist' : T.spinCollapsed > 0.5 ? 'collapse' : 'drawing';
    const row = (y, k, v, col = C.fg) => { small(g, k, 8, y, C.dim); small(g, v, W - 8, y, col, 'right', 12); };
    row(24, 'MAIN', ok(T.mainReef) ? reef + (ok(T.vang) ? ' ' + tr('vang {0}%', Math.round(T.vang * 100)) : '') : '—'); const jc = T.jibCar, car = !ok(jc) ? '' : ' ' + (Math.abs(jc) < 0.05 ? tr('car mid') : tr(jc < 0 ? 'car F{0}' : 'car A{0}', Math.round(Math.abs(jc) * 5)));
    row(41, 'JIB|ins', ok(T.jibFurl) ? Math.round(T.jibFurl * 100) + '%' + car : '—');
    row(58, 'SPIN', sp, sp === 'collapse' ? C.am : C.fg);
    row(77, 'ENGINE', e.on == null ? '—' : !e.on ? 'OFF' : !e.running ? 'STARTING' : Math.round(e.rpm / 10) * 10 + ' ' + tr('rpm'), e.on ? C.gr : C.fg);
    const th = e.throttle; row(94, 'THROTTLE', ok(th) ? tr(th > 0.005 ? 'F|gear' : th < -0.005 ? 'R|gear' : 'N|gear') + ' ' + Math.abs(Math.round(th * 100)) + '%' : '—');
  } },
  { id: 'race', name: 'RACE', draw(g, d, s) {
    cap(g, 'RACE'); const r = d.race, m = d.nextMark, p = ok(d.x) && ok(d.z);
    if (!r || r.state === 'setup') { big(g, '—', W / 2, 52, 40, C.dim); small(g, 'no race (B)', W / 2, 90, C.dim, 'center'); return; }
    small(g, r.state === 'countdown' ? 'START' : r.state === 'finished' ? 'FINISH' : 'TIME', 8, 24, C.am);
    big(g, r.timeText || '—', W / 2, 46, r.timeText && r.timeText.length > 6 ? 28 : 34, r.state === 'countdown' ? C.am : C.fg);
    small(g, r.legText ? tr('LEG {0}', r.legText) : '', W - 8, 24, C.dim, 'right');
    if (m && p) {
      const dx = m.x - d.x, dz = m.z - d.z, dist = Math.hypot(dx, dz), brg = Math.atan2(dx, -dz);
      small(g, 'BRG', 8, 76, C.dim); small(g, b3(brg) + '°', W - 8, 76, C.cy, 'right', 14);
      small(g, 'DTM', 8, 96, C.dim); small(g, dist >= 1852 ? (dist / NM).toFixed(2) + ' ' + tr('nm') : Math.round(dist) + ' ' + tr('m'), W - 8, 96, C.fg, 'right', 14);
    } else small(g, r.state === 'finished' ? 'finished' : '—', W / 2, 86, C.dim, 'center');
  } },
  { id: 'trip', name: 'TRIP / LOG', draw(g, d, s) {
    cap(g, 'TRIP', 'nm');
    big(g, (s.dist / NM).toFixed(2), W / 2, 36, 34);
    const row = (y, k, v) => { small(g, k, 8, y, C.dim); small(g, v, W - 8, y, C.fg, 'right', 12); };
    row(66, 'TIME', hms(s.time)); row(82, 'AVG', (s.time > 1 ? s.dist / s.time * KN : 0).toFixed(1) + ' ' + tr('kn')); row(98, 'MAX', (s.max * KN).toFixed(1) + ' ' + tr('kn'));
  } },
];
const DEFAULTS = ['wind', 'stw', 'hdg', 'depth'];

export function createInstruments() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  let pages = DEFAULTS.map(id => PAGES.findIndex(p => p.id === id));
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v) && v.length === 4) pages = v.map((id, i) => { const k = PAGES.findIndex(p => p.id === id); return k >= 0 ? k : pages[i]; }); } catch (e) { /* storage unavailable */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pages.map(i => PAGES[i].id))); } catch (e) { /* ignore */ } };

  // derived state (history sampled from update(), independent of which page is visible)
  const ring = n => new Array(n).fill(NaN);
  const push = (a, v) => { a.shift(); a.push(v); };
  const s = { sog: NaN, cog: NaN, dist: 0, time: 0, max: 0, flash: false, hTws: ring(150), hTwd: ring(150), hSpd: ring(120), hDepth: ring(120) };
  let acc2 = 0, acc1 = 0, accDraw = 1, accFlash = 0, visible = true, last = {};

  const style = document.createElement('style');
  style.textContent = `#instruments{pointer-events:auto;display:flex;gap:8px;user-select:none;-webkit-user-select:none}
#instruments .ins{position:relative;width:${W + 12}px;height:${H + 12}px;padding:6px;box-sizing:border-box;border-radius:var(--r);cursor:pointer;
background:var(--metal);border:1px solid var(--line);padding:5px}
#instruments canvas{display:block;width:${W}px;height:${H}px;border-radius:7px;box-shadow:inset 0 0 8px #000,0 0 0 1px #000}
#instruments .ins b{position:absolute;top:50%;margin-top:-10px;width:16px;height:20px;line-height:20px;text-align:center;font:600 11px ${MONO};color:#cfd8dc;
background:rgba(0,0,0,.55);border-radius:4px;opacity:0;transition:opacity .15s;z-index:1}
#instruments .ins b.l{left:8px}#instruments .ins b.r{right:8px}#instruments .ins:hover b{opacity:.85}#instruments .ins b:hover{opacity:1;color:#fff}`;
  document.head.appendChild(style);
  const root = document.createElement('div'); root.id = 'instruments'; document.body.appendChild(root);

  const cells = pages.map((_, i) => {
    const el = document.createElement('div'); el.className = 'ins';
    const cv = document.createElement('canvas'); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const l = document.createElement('b'); l.className = 'l'; l.textContent = '‹';
    const r = document.createElement('b'); r.className = 'r'; r.textContent = '›';
    el.append(cv, l, r); root.appendChild(el);
    const step = n => { pages[i] = (pages[i] + n + PAGES.length) % PAGES.length; save(); draw(i); };
    for (const t of ['mousedown', 'pointerdown', 'wheel', 'dblclick']) el.addEventListener(t, e => { e.stopPropagation(); if (t === 'wheel') e.preventDefault(); }, { passive: false });
    el.addEventListener('click', e => { e.stopPropagation(); step(e.target === l ? -1 : 1); });
    el.addEventListener('wheel', e => step(e.deltaY > 0 ? 1 : -1), { passive: false });
    return { cv, g: cv.getContext('2d') };
  });

  function draw(i) {
    const { cv, g } = cells[i], d = last;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, C.bg0); bg.addColorStop(1, C.bg1);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.save();
    try { PAGES[pages[i]].draw(g, d, s); } catch (e) { g.restore(); g.save(); big(g, '—', W / 2, H / 2, 30, C.dim); }
    g.restore();
    const gl = g.createLinearGradient(0, 0, W, H * .6); gl.addColorStop(0, 'rgba(255,255,255,.07)'); gl.addColorStop(.5, 'rgba(255,255,255,0)'); // glass sheen
    g.fillStyle = gl; g.fillRect(0, 0, W, H);
  }

  function update(dt, data) {
    if (!(dt > 0)) dt = 0; dt = Math.min(dt, 0.25);
    const d = data || {}; last = d; const T = d.T || {};
    const cv = d.cogVel;
    s.sog = cv && ok(cv.x) && ok(cv.z) ? Math.hypot(cv.x, cv.z) : NaN;
    s.cog = ok(s.sog) && s.sog > 0.3 ? Math.atan2(cv.x, -cv.z) : ok(d.heading ?? T.heading) ? (d.heading ?? T.heading) : NaN; // COG undefined when nearly stopped
    if (ok(s.sog)) { s.dist += s.sog * dt; s.max = Math.max(s.max, s.sog); }
    s.time += dt;
    acc1 += dt; acc2 += dt;
    if (acc1 >= 1) { acc1 = 0; push(s.hSpd, d.speed ?? T.speed); push(s.hDepth, ok(d.depth) ? Math.min(d.depth, DEPTH_CAP) : NaN); }
    if (acc2 >= 2) { acc2 = 0; push(s.hTws, kn(d.tws)); push(s.hTwd, ok(d.twd) ? deg360(d.twd) : NaN); }
    accFlash += dt; if (accFlash > 0.25) { accFlash = 0; s.flash = !s.flash; }
    accDraw += dt;
    if (visible && accDraw >= 0.1) { accDraw = 0; for (let i = 0; i < cells.length; i++) draw(i); }
  }
  function toggle() { visible = !visible; root.style.display = visible ? 'flex' : 'none'; accDraw = 1; }
  return { update, toggle };
}
