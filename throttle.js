// Engine control at the end of the bottom instrument row: single-lever throttle (ahead / neutral / astern) + start/stop button.
// createThrottle(controls, togglePower) -> { update(T) }   controls.throttle is -0.6..1, controls.engineOn boolean.
import { tr } from './i18n.js';
const MIN = -0.6, MAX = 1, H = 122, SLOT_T = 34, SLOT_B = 112;             // px: slot top/bottom inside the panel
const yOf = v => SLOT_T + (MAX - v) / (MAX - MIN) * (SLOT_B - SLOT_T);
const vOf = y => MAX - (y - SLOT_T) / (SLOT_B - SLOT_T) * (MAX - MIN);

export function createThrottle(controls, togglePower, paddle) {   // paddle: she has no engine, the crew paddles
  const st = document.createElement('style');
  st.textContent = `#thr{pointer-events:auto;position:relative;width:78px;height:${H}px;border-radius:var(--r);background:var(--metal);border:1px solid var(--line);
    font:600 9px/1 system-ui,sans-serif;color:var(--dim);user-select:none;touch-action:none}
  #thr .pw{position:absolute;left:8px;top:7px;width:62px;height:20px;border-radius:5px;border:1px solid #39424c;background:#151a1f;color:var(--dim);font:inherit;white-space:nowrap;cursor:pointer;padding:0}
  #thr .pw.on{color:var(--acc);border-color:var(--acc)}#thr .pw.crank{color:#fd6;border-color:#8a6d2a}
  #thr .slot{position:absolute;left:31px;top:${SLOT_T}px;width:6px;height:${SLOT_B - SLOT_T}px;border-radius:3px;background:#05070a;box-shadow:inset 0 1px 2px #000}
  #thr .tick{position:absolute;left:41px;font-size:9px}#thr .n{color:#cfd6dd}
  #thr .h{position:absolute;left:16px;width:36px;height:14px;margin-top:-7px;border-radius:7px;background:linear-gradient(#e8ecef,#9aa3ab);border:1px solid #555;cursor:grab;box-shadow:0 2px 4px rgba(0,0,0,.6)}
  #thr .h.drag{cursor:grabbing}#thr .h.neu{background:linear-gradient(#ffe9a8,#c9a54a)}
  #thr .pct{position:absolute;left:4px;bottom:3px;width:70px;text-align:center;color:#cfd6dd}`;
  document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'thr'; el.title = tr(paddle ? 'Paddle: drag the lever for harder strokes (T / G keys, Space = stop)' : 'Engine: drag the lever (T / G keys, Space = neutral). Double-click = neutral.');
  el.innerHTML = `<button class="pw"></button><div class="slot"></div>
    <span class="tick" style="top:${yOf(MAX) - 4}px">${tr('AHD')}</span><span class="tick n" style="top:${yOf(0) - 4}px">${tr('N|gear')}</span><span class="tick" style="top:${yOf(MIN) - 11}px">${tr('AST')}</span>
    <div class="h"></div><div class="pct"></div>`;
  (document.getElementById('instruments') || document.body).appendChild(el);
  const pw = el.querySelector('.pw'), h = el.querySelector('.h'), pct = el.querySelector('.pct');
  pw.addEventListener('click', () => { togglePower(); pw.blur(); });

  // dragging anywhere on the panel (except the button) moves the lever; neutral has a small detent
  let drag = false;
  const set = e => { const r = el.getBoundingClientRect(); let v = vOf((e.clientY - r.top) * el.offsetHeight / r.height); v = Math.max(MIN, Math.min(MAX, v)); controls.throttle = Math.abs(v) < 0.06 ? 0 : v; };
  el.addEventListener('pointerdown', e => { if (e.target === pw) return; drag = true; el.setPointerCapture(e.pointerId); h.classList.add('drag'); set(e); e.preventDefault(); e.stopPropagation(); });
  el.addEventListener('pointermove', e => { if (drag) set(e); });
  const end = () => { drag = false; h.classList.remove('drag'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', () => { controls.throttle = 0; });
  el.addEventListener('wheel', e => { controls.throttle = Math.max(MIN, Math.min(MAX, controls.throttle - Math.sign(e.deltaY) * 0.05)); e.preventDefault(); }, { passive: false });

  let last = '';
  return {
    update(T) {
      const v = controls.throttle, on = controls.engineOn, run = !!T.engineRunning;
      h.style.top = yOf(v) + 'px'; h.classList.toggle('neu', Math.abs(v) < 0.005);
      const s = (on ? (run ? 'R' : 'C') : 'O') + Math.round(v * 100) + '|' + Math.round((T.rpm || 0) / 50);
      if (s === last) return; last = s;
      pw.className = 'pw' + (on ? (run ? ' on' : ' crank') : '');
      pw.textContent = paddle ? tr(on ? 'PADDLING' : 'PADDLE OFF') : !on ? tr('ENGINE OFF') : run ? tr('{0} RPM', Math.round((T.rpm || 0) / 50) * 50) : tr('STARTING…');
      pct.textContent = Math.abs(v) < 0.005 ? tr('NEUTRAL') : tr(v > 0 ? 'AHEAD {0}%' : 'ASTERN {0}%', Math.round(Math.abs(v) * 100));
    },
  };
}

// Sail buttons next to the throttle: main reef (cycles full / reef 1 / reef 2 / down), jib out/furl, boom vang, spinnaker, stow all.
// createSailPanel(controls, key) -> { update(T) }; key(code) fires the same action as the keyboard shortcut.
export function createSailPanel(controls, key, solo) {   // solo: one sail, no jib and no spinnaker
  const st = document.createElement('style');
  st.textContent = `#sailp{pointer-events:auto;width:132px;height:${H}px;border-radius:var(--r);background:var(--metal);border:1px solid var(--line);
    display:grid;grid-template-columns:1fr 1fr;gap:5px;padding:7px;box-sizing:border-box;user-select:none}
  #sailp button{border-radius:6px;border:1px solid #39424c;background:#151a1f;color:var(--dim);font:600 9px/1.25 system-ui,sans-serif;cursor:pointer;padding:0 2px}#sailp button:last-child{grid-column:1/-1}
  #sailp button b{display:block;font-size:11px;color:#cfd6dd}#sailp button.on{border-color:var(--acc)}#sailp button.on b{color:var(--acc)}#sailp button.mid b{color:#fd6}`;
  document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'sailp';
  const mk = (title, tip, fn) => { const b = document.createElement('button'); b.title = tr(tip); b.append(tr(title), document.createElement('b'));
    b.addEventListener('pointerdown', e => e.stopPropagation()); b.addEventListener('click', () => { fn(); b.blur(); }); el.appendChild(b); return b; };
  const main = mk('MAIN', 'Mainsail: full / reef 1 / reef 2 / down (key 1)', () => key('Digit1'));
  const jib = mk('JIB', 'Jib: unfurl / furl (hold 2 / 3 for partial)', () => { controls.jibFurl = controls.jibFurl < 0.5 ? 1 : 0; });
  const van = mk('VANG', 'Boom vang: eased / half / hard (Shift + W / S for anything between)', () => { controls.vang = controls.vang < 0.25 ? 0.5 : controls.vang < 0.75 ? 1 : 0; });
  const spi = mk('SPINNAKER', 'Spinnaker: hoist / douse (key P)', () => key('KeyP'));
  const stow = mk('ALL SAILS', 'Stow all sails / set them again (key 0)', () => key('Digit0'));
  jib.hidden = spi.hidden = !!solo;
  el.style.order = '-1';                                  // left end of the instrument row
  (document.getElementById('instruments') || document.body).appendChild(el);
  let last = '';
  const set = (b, txt, cls) => { b.lastChild.textContent = tr(txt); b.className = cls; };
  return {
    update(T) {
      const r = Math.round(T.mainReef ?? controls.mainReef), f = T.jibFurl ?? controls.jibFurl, sp = T.spin ?? 0, all = r >= 3 && f > 0.95 && sp < 0.01;
      const mt = ['FULL', 'REEF 1', 'REEF 2', 'DOWN'][r] || '—', jt = f < 0.02 ? 'OUT|jib' : f > 0.98 ? 'FURLED' : Math.round((1 - f) * 100) + '%';
      const stx = sp > 0.99 ? 'UP' : sp < 0.01 ? 'DOWN' : controls.spinnaker ? 'HOISTING' : 'DOUSING', vt = controls.vang < 0.02 ? 'EASED' : controls.vang > 0.98 ? 'HARD' : Math.round(controls.vang * 100) + '%', s = mt + jt + stx + all + vt;
      if (s === last) return; last = s;
      set(main, mt, r === 0 ? 'on' : r < 3 ? 'mid' : '');
      set(jib, jt, f < 0.02 ? 'on' : f > 0.98 ? '' : 'mid');
      set(spi, stx, sp > 0.99 ? 'on' : sp < 0.01 ? '' : 'mid');
      set(van, vt, controls.vang > 0.98 ? 'on' : controls.vang < 0.02 ? '' : 'mid');
      set(stow, all ? 'SET SAILS' : 'STOW', '');
    },
  };
}

// Nav lights on/off + horn (sounds while held), right of the throttle. createAuxPanel(getLights, setLights, horn) -> { update() }
export function createAuxPanel(getLights, setLights, horn) {
  const el = document.createElement('div'); el.id = 'auxp';
  el.style.cssText = 'pointer-events:auto;width:66px;height:122px;border-radius:var(--r);background:var(--metal);border:1px solid var(--line);display:grid;grid-template-rows:1fr 1fr;gap:5px;padding:7px;box-sizing:border-box;user-select:none;touch-action:none';
  const mk = (title, tip) => { const b = document.createElement('button'); b.title = tr(tip); b.append(tr(title), document.createElement('b'));
    b.style.cssText = 'border-radius:6px;border:1px solid #39424c;background:#151a1f;color:var(--dim);font:600 9px/1.25 system-ui,sans-serif;cursor:pointer;padding:2px';
    b.lastChild.style.cssText = 'display:block;font-size:11px;color:#cfd6dd'; b.addEventListener('pointerdown', e => e.stopPropagation()); el.appendChild(b); return b; };
  const lights = mk('LIGHTS', 'Navigation lights on / off');
  lights.addEventListener('click', () => { setLights(!getLights()); lights.blur(); });
  const hornB = mk('HORN', 'Hold to sound the horn (key H)'); hornB.lastChild.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-horn"/></svg>';
  const hOn = e => { e.preventDefault(); hornB.setPointerCapture?.(e.pointerId); horn(true); hornB.style.borderColor = '#8a6d2a'; };
  const hOff = () => { horn(false); hornB.style.borderColor = '#39424c'; };
  hornB.addEventListener('pointerdown', hOn); ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => hornB.addEventListener(ev, hOff));
  (document.getElementById('instruments') || document.body).appendChild(el);
  let last = null;
  return { update() { const on = getLights(); if (on === last) return; last = on;
    lights.lastChild.textContent = tr(on ? 'ON' : 'OFF'); lights.style.borderColor = on ? 'var(--acc)' : '#39424c'; lights.lastChild.style.color = on ? 'var(--acc)' : '#cfd6dd'; } };
}
