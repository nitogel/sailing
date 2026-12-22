// HUD layout, run after main.js has built the UI: moves the panels the modules made into the grid regions of
// index.html, wires the icon dock, and on phones adds the menu drawer and hold-buttons for rudder and sheet.
// (Nodes are moved, so their listeners keep working.)
import './main.js';   // main.js uses top-level await: without this import we would run before the panels exist
import { BAY } from './anchorage.js';

const $ = id => document.getElementById(id);
const phone = matchMedia('(max-width: 700px), (max-height: 500px)').matches;   // ponytail: decided once at load; rotating across the breakpoint needs a reload
const icon = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

for (const id of ['radio', 'vhf', 'marina', 'anchor']) $('side').insertBefore($(id), $('help'));
for (const id of ['compass', 'instruments', 'minimap']) $('bottom').appendChild($(id));
for (const id of ['hint', 'marToast']) if ($(id)) $('tc').appendChild($(id));
$('dock').prepend($('micBtn'));

// ---- dock: each button shows / hides its panel ----
const HIDE = { soundp: 'shut', profile: 'shut', radio: 'shut', vhf: 'shut', marina: 'col', anchor: 'col', help: 'collapsed' };
const open = load('hud.open', {}), isOpen = id => !$(id).classList.contains(HIDE[id]), show = (id, on) => $(id).classList.toggle(HIDE[id], !on);
for (const b of $('dock').querySelectorAll('[data-panel]')) {
  const id = b.dataset.panel, p = $(id);
  const paint = () => {
    b.setAttribute('aria-expanded', isOpen(id));
    if (id === 'radio' || id === 'vhf') { b.classList.toggle('live', !p.classList.contains('off')); b.classList.toggle('rx', !!p.querySelector('.rx.on')); }
  };
  if (id !== 'help') show(id, !!open[id]);   // help remembers itself (main.js)
  new MutationObserver(paint).observe(p, { attributes: true, attributeFilter: ['class'], subtree: true }); paint();
  b.addEventListener('pointerdown', e => e.stopPropagation());
  b.addEventListener('click', e => {
    if (id === 'help') p.querySelector('.hhead').click();
    else { open[id] = !isOpen(id); show(id, open[id]); save('hud.open', open); }
    if (isOpen(id)) p.scrollIntoView({ block: 'nearest' });
    if (e.detail) b.blur();   // pointer: give the keys back to the helm; keyboard: keep the focus
  });
}
for (const id of ['soundp', 'profile', 'radio', 'vhf']) $(id).querySelector('.mh')?.addEventListener('click', () => { open[id] = false; show(id, false); save('hud.open', open); });

// radio / VHF hotkeys: peek at the set for a few seconds if it is closed
const PEEK = { KeyK: 'radio', BracketLeft: 'radio', BracketRight: 'radio', Semicolon: 'radio', Quote: 'radio', KeyU: 'vhf', Comma: 'vhf', Period: 'vhf' }, peek = {};
addEventListener('keydown', e => {
  const id = PEEK[e.code];
  if (!id || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || (isOpen(id) && !peek[id])) return;
  show(id, true); clearTimeout(peek[id]); peek[id] = setTimeout(() => { peek[id] = 0; show(id, !!open[id]); }, 4000);
});

// marina and anchor panels come up by themselves where they matter, and leave again (only what we opened)
const was = {}, auto = {};
setInterval(() => {
  const g = window.game, p = g.yacht.pos;
  const now = { marina: !!g.marina.state.moored || (p.x > 320 && p.x < 480 && p.z > -530 && p.z < -300), anchor: g.anchor.tackle.L > 0 || Math.hypot(p.x - BAY.x, p.z - BAY.z) < BAY.R };
  for (const id in now) {
    if (now[id] === !!was[id]) continue;
    was[id] = now[id];
    if (now[id]) { if (!isOpen(id)) { show(id, true); auto[id] = true; } }
    else if (auto[id]) { auto[id] = false; show(id, !!open[id]); }
  }
}, 500);

// ---- size the bottom row so compass, instruments and chart sit side by side, else instruments go underneath ----
const INS = 972, CMP = 200, MAP = 220;   // natural widths, px
function fit() {
  if (phone) return;
  const W = innerWidth, stack = W <= 1100, k = Math.min(1, (W - 56) / (CMP + INS + MAP)), r = document.documentElement.style;
  document.body.classList.toggle('stack', stack);
  r.setProperty('--ki', stack ? Math.min(1, (W - 32) / INS) : k);
  r.setProperty('--kc', stack ? (innerHeight < 900 ? 0.8 : 1) : k);
}
addEventListener('resize', fit); fit();

// desktop: with no race on the race panel is only a line and two buttons, so it sits under the status block
if (!phone) {
  const race = $('race'), place = () => { const idle = race.classList.contains('idle'); if (idle !== (race.parentElement.id === 'tl')) idle ? $('tl').appendChild(race) : $('warn').after(race); };
  new MutationObserver(place).observe(race, { attributes: true, attributeFilter: ['class'] }); place();
}

if (phone) {
  document.body.classList.add('m');
  const mb = document.createElement('button'), drawer = $('drawer'), race = $('race');
  mb.id = 'mBtn'; mb.title = 'Panels'; mb.setAttribute('aria-label', 'Panels'); mb.innerHTML = icon('menu');
  $('tr').append($('micBtn'), mb);
  drawer.append($('dock'), $('side'));
  mb.addEventListener('pointerdown', e => e.stopPropagation());
  mb.onclick = () => {
    const on = document.body.classList.toggle('more');
    mb.innerHTML = icon(on ? 'close' : 'menu'); mb.setAttribute('aria-expanded', on);
    if (on) drawer.insertBefore(race, $('side')); else $('warn').after(race);   // call / how-to / leaderboard live in the drawer
  };

  // first-visit hint: touch wording (keep its HOW TO RACE button + listener)
  const hint = $('hint');
  if (hint) { while (hint.firstChild?.tagName !== 'BUTTON') hint.firstChild.remove(); hint.prepend('New here? Arrows steer, IN / EASE trims the sails, the menu opens panels, or '); }

  // hold-buttons: press = keydown, release = keyup, so main.js's key loop does the rest
  const touch = document.createElement('div'), L = document.createElement('div'), R = document.createElement('div');
  touch.id = 'touch'; touch.append(L, R); $('bottom').appendChild(touch);
  const btn = (side, html, title) => { const b = document.createElement('button'); b.className = 'tc'; b.innerHTML = html; b.title = title; b.setAttribute('aria-label', title);
    b.addEventListener('pointerdown', e => e.stopPropagation()); side.appendChild(b); return b; };
  const tb = btn(L, 'TILT', 'Steer by tilting the phone');
  const ctl = btn(R, 'SAILS', 'Sail and engine controls');   // swaps them with the instruments: full-size, finger-friendly
  const setCtl = on => { document.body.classList.toggle('ctl', on); ctl.classList.toggle('on', on); ctl.setAttribute('aria-pressed', on); };
  ctl.onclick = () => { const on = !document.body.classList.contains('ctl'); setCtl(on); save('hud.ctl', on); };
  setCtl(load('hud.ctl', false));
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
  for (const [side, html, code, title] of [[L, icon('left'), 'KeyA', 'Rudder to port (hold)'], [L, icon('right'), 'KeyD', 'Rudder to starboard (hold)'], [R, 'IN', 'KeyW', 'Sheet in (hold)'], [R, 'EASE', 'KeyS', 'Ease the sheet (hold)']]) {
    const b = btn(side, html, title);
    let on = false;
    const up = () => { if (on) { on = false; key('keyup', code); } };
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); on = true; key('keydown', code); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, up);
    b.addEventListener('contextmenu', e => e.preventDefault());
  }

  // TILT: steer by rotating the phone like a wheel. Zeroed at the pose you hold when you switch it on (and on rotation).
  // Angle of gravity in the screen plane, relative to that zero: a 180° flip (iOS reports gravity inverted vs Android) cancels out.
  // ponytail: near-flat phones (gravity mostly along z) get twitchy; switch to a pitch-aware projection if players hold it flat.
  const FULL_LOCK = 30 * Math.PI / 180;   // phone rotation for full rudder; tune here
  let a0 = null, sm = 0;
  const onMotion = e => {
    const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
    const a = Math.atan2(g.x, g.y);
    if (a0 == null) a0 = a;
    const d = Math.atan2(Math.sin(a - a0), Math.cos(a - a0));   // wrap to ±π
    sm += (-d / FULL_LOCK - sm) * 0.3;                           // low-pass sensor jitter; clockwise = starboard
    window.tiltSteer = Math.max(-1, Math.min(1, sm));
  };
  // (tb is made above, in the touch row)
  tb.onclick = async () => {
    if (tb.classList.contains('on')) { removeEventListener('devicemotion', onMotion); window.tiltSteer = null; tb.classList.remove('on'); return; }
    if (typeof DeviceMotionEvent?.requestPermission === 'function' && await DeviceMotionEvent.requestPermission().catch(() => 'denied') !== 'granted') return; // iOS asks once, needs this tap
    a0 = null; sm = 0; addEventListener('devicemotion', onMotion); tb.classList.add('on');
  };
  addEventListener('orientationchange', () => { a0 = null; });
}
