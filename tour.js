// tour.js - "what is what" help: points at every element on the screen and says what it is for.
//   const tour = createTour({ telltale, race, keys });   // telltale() -> screen point or null; race() / keys() open the other two helps
//   tour.open(); tour.first()   // first(): only for somebody who has not seen it yet
// Where there is room every label shows at once, each placed as near its element as it fits. On a phone (or a small window) they come one at a time.

import { tr } from './i18n.js';

// ---- layout maths. Rects are {x, y, w, h}, lines [x1, y1, x2, y2]
const hits = (a, b, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
const crosses = (l, r, m = 3) => { const n = Math.ceil(Math.hypot(l[2] - l[0], l[3] - l[1]) / 5);
  for (let i = 0; i <= n; i++) if (hits({ x: l[0] + (l[2] - l[0]) * i / n, y: l[1] + (l[3] - l[1]) * i / n, w: 0, h: 0 }, r, m)) return true; return false; };
const near = (a, aw, b, bw) => { const lo = Math.max(a, b), hi = Math.min(a + aw, b + bw); return hi >= lo ? [(lo + hi) / 2, (lo + hi) / 2] : a > b ? [a, b + bw] : [a + aw, b]; };
export const link = (a, b) => { const [x1, x2] = near(a.x, a.w, b.x, b.w), [y1, y2] = near(a.y, a.h, b.y, b.h); return [x1, y1, x2, y2]; };   // shortest line between two rects
// nearest free spot in a W x H screen for a w x h label about target t; null if there is none
export function place(w, h, t, rects, lines, W, H, gap = 20) {
  const spots = [];
  for (let y = 8; y <= H - h - 8; y += 8) for (let x = 8; x <= W - w - 8; x += 8) {
    const r = { x, y, w, h }, l = link(t, r), d = Math.hypot(l[2] - l[0], l[3] - l[1]);
    if (d >= gap && d < 340) spots.push({ ...r, line: l, cost: d + 0.15 * Math.hypot(x + w / 2 - t.x - t.w / 2, y + h / 2 - t.y - t.h / 2) });
  }
  return spots.sort((a, b) => a.cost - b.cost).find(s => !rects.some(r => hits(s, r, 8) || (r !== t && crosses(s.line, r))) && !lines.some(l => crosses(l, s, 6))) || null;
}
// a spot for every label: [{w, h, r: target}] -> spots in the same order, or null. When one is boxed in by the others, start again with it first.
export function layout(labels, taken, W, H) {
  const area = i => labels[i].r.w * labels[i].r.h, order = [...labels.keys()].sort((a, b) => area(a) - area(b));   // small elements have the fewest places
  for (let tries = 0; tries < 12; tries++) {
    const rects = [...taken], lines = [], out = [];
    const bad = order.find(i => { const { w, h, r } = labels[i], s = place(w, h, r, rects, lines, W, H); if (!s) return true; out[i] = s; rects.push(s); lines.push(s.line); });
    if (bad === undefined) return out;
    order.splice(order.indexOf(bad), 1); order.unshift(bad);
  }
  return null;
}

// ---- what to point at: [selector or function -> point, title, text]. Whatever is not on the screen is left out.
const k = s => `<kbd>${s}</kbd>`;
const items = (m, telltale) => [   // in the order a beginner needs them
  ['.tc[data-tc^="Rudder"]', 'Rudder', 'Hold to steer left or right.'],
  ['.tc[data-tc^="Steer"]', 'Tilt', 'Steer by turning the phone like a wheel.'],
  ['.tc[data-tc^="Sheet"], .tc[data-tc^="Ease"]', 'Sheets', 'IN pulls the sails in, EASE lets them out. Sail towards the wind: pull in. Away from it: let out.'],
  [telltale, 'Telltales', tr('Ribbons that show the wind on the sail. Streaming straight back: good. Lifting or drooping: use {0} or steer a little.', m ? tr('IN / EASE') : `${k('W')} ${k('S')}`)],
  ['#instruments .ins', 'Instruments', m ? 'Wind and boat speed. On the wind dial, orange is the wind you feel: you cannot sail straight into it. Tap a display to change it.'
    : 'Wind, boat speed, heading, depth. On the wind dial, orange is the wind you feel: you cannot sail straight into it. Click a display to change it.'],
  ['#hud', 'Status', 'Wind strength, time, players online. SHEET is how far the sails are let out.'],
  ['#race', 'Races', 'Shows the way to the start. CALL RACE starts one for everybody online.'],
  ['#raceMark', 'Next mark', 'The way to the start line or the next buoy, and how far.'],
  ['#minimap', 'Chart', m ? 'You, the race marks and the depths. ⤢ makes it big.' : 'You, the race marks and the depths. ⤢ makes it big, + and − zoom.'],
  ['#compass', 'Compass', 'The way your bow points.'],
  ['#sailp', 'Sails', 'Make the mainsail smaller in strong wind, roll the jib away, hoist the spinnaker. STOW takes everything down.'],
  ['.tc[data-tc^="Sail"]', 'Sails and engine', 'Swaps the displays for the sail buttons and the engine lever.'],
  ['#thr', 'Engine', 'Tap the top to start it. Lever up: ahead, down: astern.'],
  ['#auxp', 'Lights and horn', 'Hold HORN to sound it.'],
  ['#watch', 'Day and night', 'Sun by day, moon by night. A whole day takes 48 minutes.'],
  ['#dock', 'Buttons', [...document.querySelectorAll('#dock button')].map(b => `<span class="r">${b.querySelector('svg')?.outerHTML || ''}${tr(DOCK[b.id || b.dataset.panel])}</span>`).join('')],
  ['#tr > #micBtn', 'Microphone', 'Talk to the boats near you.'],
  ['#mBtn', 'Menu', 'Races, reset, wind, sound, radio, marina, anchor, your name and yacht, photos and this help.'],
];
const DOCK = { windp: 'Wind: strength and direction', micBtn: 'Microphone: talk to boats near you', soundp: 'Sounds on and off', radio: 'Music radio', vhf: 'VHF: talk to everybody', marina: 'Marina: berths, lines, fenders', anchor: 'Anchor',
  profile: 'Your name and yacht', photoBtn: 'Photo mode', helpBtn: 'This help' };

const CSS = `#tour{position:fixed;inset:0;z-index:55;display:none;color:var(--fg);cursor:pointer;user-select:none;-webkit-user-select:none}
#tour.open{display:block}
#tour>svg{position:absolute;inset:0;width:100%;height:100%}
#tour .dim{fill:rgba(4,9,16,.6);fill-rule:evenodd} #tour .ln{fill:none;stroke:var(--acc);stroke-width:1.5}
#tour .tip{position:absolute;left:0;top:0;width:max-content;max-width:196px;box-sizing:border-box;padding:7px 11px 8px;background:rgba(9,15,23,.95);border:1px solid var(--acc);border-radius:8px;font-size:12px;line-height:1.4;color:var(--dim)}
#tour .tip b{display:block;color:var(--fg);font-size:13px;font-weight:600}
#tour .tip.wide{max-width:min(334px,calc(100vw - 16px));padding:12px 16px 14px;font-size:13px;cursor:auto} #tour .tip.wide b{font-size:15px;margin-bottom:3px}
#tour .tip:has(.r){max-width:none} #tour .r{display:flex;align-items:center;gap:7px;line-height:1.7;white-space:nowrap} #tour .r svg{width:15px;height:15px;color:var(--fg)}
#tour .btns{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:10px} #tour .btns i{flex:1;font-style:normal;font-size:11px}
#tour button{font-size:11px;letter-spacing:.08em;padding:7px 11px;border-radius:6px;border:1px solid var(--line);background:rgba(255,255,255,.07);cursor:pointer}
#tour button.go{background:var(--acc);border-color:var(--acc);color:#06202e;font-weight:600}
body.m #tour button{min-height:44px;padding:0 16px}`;

export function createTour({ telltale, race, keys }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const ov = document.createElement('div'); ov.id = 'tour'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', tr('What is on the screen')); document.body.appendChild(ov);
  let on = false, step = -1, list = [], shown = [];   // step -1: everything at once (or the welcome card on a phone)
  const phone = () => document.body.classList.contains('m');

  const rectOf = target => {   // around everything visible that matches
    if (typeof target === 'function') { const p = target(); return p && { x: p.x - 16, y: p.y - 16, w: 32, h: 32 }; }
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (const e of document.querySelectorAll(target)) { const r = e.getBoundingClientRect(); if (!r.width || getComputedStyle(e).opacity < 0.3) continue;
      a = Math.min(a, r.left); b = Math.min(b, r.top); c = Math.max(c, r.right); d = Math.max(d, r.bottom); }
    return c > a && c > 0 && a < innerWidth ? { x: a - 3, y: b - 3, w: c - a + 6, h: d - b + 6 } : null;
  };
  const tip = (title, text, btns = '') => { const e = document.createElement('div'); e.className = 'tip' + (btns ? ' wide' : ''); e.innerHTML = `<b>${tr(title)}</b>${tr(text)}${btns && `<div class="btns">${btns}</div>`}`; ov.appendChild(e); return e; };
  const put = (e, s) => { e.style.transform = `translate(${s.x}px,${s.y}px)`; };
  const box = r => { const q = Math.min(9, r.w / 2, r.h / 2), a = `a${q} ${q} 0 0 1 `; return `M${r.x + q} ${r.y}h${r.w - 2 * q}${a}${q} ${q}v${r.h - 2 * q}${a}${-q} ${q}h${2 * q - r.w}${a}${-q} ${-q}v${2 * q - r.h}${a}${q} ${-q}z`; };

  const WELCOME = () => phone() ? 'Hold the arrows to steer. IN pulls the sails in, EASE lets them out. Drag to look around.'
    : tr('Steer with {0} {1}. Pull the sails in with {2}, let them out with {3}. Drag to look around, scroll to zoom.', k('A'), k('D'), k('W'), k('S'));
  const MORE = () => `<button data-do="race">${tr('HOW TO RACE')}</button>${phone() ? '' : `<button data-do="keys">${tr('ALL KEYS')}</button>`}`;

  function build() {
    ov.innerHTML = '<svg aria-hidden="true"><path class="dim"/><path class="ln"/></svg>'; shown = [];
    const W = innerWidth, H = innerHeight;
    list = items(phone(), telltale).map(([target, title, text]) => ({ target, title, text, r: rectOf(target) })).filter(i => i.r);
    if (step < 0 && !phone()) {   // all at once
      const rects = list.map(i => i.r);
      for (const p of document.querySelectorAll('#side > .panel, #warn')) { const r = rectOf('#' + p.id); if (r) rects.push(r); }
      const card = tip('Welcome aboard', WELCOME(), `<button class="go" data-do="close">${tr('SET OFF')}</button>` + MORE()), top = { x: W / 2, y: 0, w: 0, h: 0 };
      const at = place(card.offsetWidth, card.offsetHeight, top, rects, [], W, H, 0);
      if (at) {
        const tips = list.map(i => tip(i.title, i.text)), spots = layout(list.map((i, n) => ({ w: tips[n].offsetWidth, h: tips[n].offsetHeight, r: i.r })), [...rects, at], W, H);
        if (spots) { put(card, at); spots.forEach((s, n) => { put(tips[n], s); shown.push({ target: list[n].target, s }); }); return; }
      }
      ov.querySelectorAll('.tip').forEach(e => e.remove());
    }
    if (step < 0) { const e = tip('Welcome aboard', WELCOME(), `<button class="go" data-do="next">${tr('SHOW ME')}</button><button data-do="close">${tr('SKIP')}</button>`); put(e, { x: (W - e.offsetWidth) / 2, y: (H - e.offsetHeight) / 2 }); return; }
    const i = list[Math.min(step, list.length - 1)], last = step >= list.length - 1;
    const e = tip(i.title, i.text, `<i>${step + 1} / ${list.length}</i>` + (last ? `<button data-do="race">${tr('HOW TO RACE')}</button><button class="go" data-do="close">${tr('DONE')}</button>` : `<button data-do="close">${tr('SKIP')}</button><button class="go" data-do="next">${tr('NEXT')}</button>`));
    const s = place(e.offsetWidth, e.offsetHeight, i.r, [i.r], [], W, H) || { x: (W - e.offsetWidth) / 2, y: (H - e.offsetHeight) / 2, w: e.offsetWidth, h: e.offsetHeight };
    put(e, s); shown.push({ target: i.target, s });
  }
  function draw() {   // every frame: the boat and the mark move under the labels
    if (!on) return;
    let holes = '', lines = '';
    for (const i of shown) { const r = rectOf(i.target); if (!r) continue; const l = link(r, i.s), b = box(r); holes += b; lines += `${b}M${l[0]} ${l[1]}L${l[2]} ${l[3]}`; }
    ov.querySelector('.dim').setAttribute('d', `M0 0H${innerWidth}V${innerHeight}H0Z${holes}`); ov.querySelector('.ln').setAttribute('d', lines);
    requestAnimationFrame(draw);
  }
  const show = n => { step = n; build(); ov.querySelector('.go').focus({ preventScroll: true }); };
  const close = () => { on = false; ov.classList.remove('open'); ov.innerHTML = ''; };
  const open = () => {
    try { localStorage.setItem('hint.seen', '1'); } catch {}
    if (on) return;
    document.body.classList.remove('nohud'); if (document.body.classList.contains('more')) document.getElementById('mBtn').click();   // the phone's drawer would cover it all
    dispatchEvent(new Event('blur'));   // main.js releases held keys
    on = true; ov.classList.add('open'); show(-1); draw();
  };
  const DO = { close, next: () => show(step + 1), race: () => { close(); race(); }, keys: () => { close(); keys(); } };
  ov.addEventListener('pointerdown', e => e.stopPropagation());
  ov.addEventListener('click', e => { const b = e.target.closest('button'); if (b) DO[b.dataset.do](); else if (!e.target.closest('.wide')) step < 0 ? close() : step < list.length - 1 ? DO.next() : close(); });
  for (const t of ['keydown', 'keyup']) addEventListener(t, e => {   // the boat gets no keys meanwhile; Tab, Enter and Space work the buttons
    if (!on || e.metaKey || e.ctrlKey) return;
    e.stopImmediatePropagation();
    if (t === 'keydown' && e.code === 'Escape') close();
  }, true);
  let late = 0; addEventListener('resize', () => { clearTimeout(late); late = setTimeout(() => { if (on) show(step); }, 200); });   // after the panels have settled
  return { open, first() { let seen = false; try { seen = !!localStorage.getItem('hint.seen'); } catch {} if (!seen) open(); } };
}
