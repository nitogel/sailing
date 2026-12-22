// Phone layout (portrait or landscape): secondary panels go into a ☰ drawer, the bottom row shrinks,
// and hold-buttons for rudder and sheet stand in for A/D and W/S. Runs after main.js has built the UI.
// ponytail: decided once at load; rotating across the breakpoint needs a reload.
if (matchMedia('(max-width: 700px), (max-height: 500px)').matches) {
  const $ = id => document.getElementById(id);
  document.body.classList.add('m');
  const st = document.createElement('style');
  st.textContent = `
body.m #micBtn, body.m .sndBtn, body.m #mBtn { top: 8px; }
#mBtn { position: fixed; right: 8px; width: 40px; height: 40px; border-radius: 50%; z-index: 31; border: 2px solid #4d6; background: #1a1c20; color: #eaf2fa; font-size: 18px; padding: 0; }
#drawer { position: fixed; top: 56px; left: 8px; right: 8px; bottom: 8px; z-index: 30; overflow-y: auto; display: none; -webkit-overflow-scrolling: touch; }
body.more #drawer { display: block; }
body.m #hint { top: 56px; bottom: auto; width: max-content; max-width: calc(100vw - 32px); box-sizing: border-box; }
#drawer > * { position: static !important; transform: none !important; width: auto !important; max-width: 420px; margin: 0 auto 8px; box-sizing: border-box; }
body.m #instruments { left: 50% !important; bottom: 4px !important; transform: translateX(-50%) scale(.55) !important; transform-origin: 50% 100% !important; }
body.m #instruments .ins:nth-of-type(n+3) { display: none; }
body.m #compass { left: 8px !important; bottom: 84px !important; transform: scale(.45); transform-origin: 0 100%; }
@media (orientation: landscape) { body.m #compass { transform: scale(.37); } }   /* compass is 200px there, 160px in portrait */
body.m #minimap { right: 8px !important; bottom: 84px !important; }
.tc { position: fixed; z-index: 20; width: 64px; height: 56px; border-radius: 12px; border: 1px solid rgba(255,255,255,.25); background: rgba(14,24,38,.55); color: #eaf2fa;
  font: 600 13px ui-monospace, Menlo, monospace; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.tc:active { background: rgba(92,200,255,.35); }
.tc.on { background: rgba(92,200,255,.45); border-color: #5cf; }
.tc.l0 { left: 8px; bottom: 344px !important; }
@media (orientation: landscape) { .tc.l0 { left: 112px; bottom: 148px !important; } }
.tc.l1 { left: 8px; } .tc.l2 { left: 80px; } .tc.r1 { right: 80px; } .tc.r2 { right: 8px; }
.tc { bottom: 280px; }
@media (orientation: landscape) { .tc { bottom: 84px; } .tc.l1 { left: 112px; } .tc.l2 { left: 184px; } .tc.r1 { right: 218px; } .tc.r2 { right: 146px; } }`;
  document.head.appendChild(st);

  // ☰ drawer with the secondary panels (nodes are moved, so their listeners keep working)
  const drawer = document.createElement('div'); drawer.id = 'drawer';
  for (const id of ['race', 'hud', 'marina', 'anchor', 'vhf', 'radio', 'help']) if ($(id)) drawer.appendChild($(id));
  const mb = document.createElement('button'); mb.id = 'mBtn'; mb.textContent = '☰'; mb.title = 'Panels';
  mb.addEventListener('pointerdown', e => e.stopPropagation());
  mb.onclick = () => { mb.textContent = document.body.classList.toggle('more') ? '✕' : '☰'; };
  document.body.append(drawer, mb);

  // first-visit hint: touch wording, and up top so it doesn't cover the instruments (keep its HOW TO RACE button + listener)
  const hint = $('hint');
  if (hint) { while (hint.firstChild?.tagName !== 'BUTTON') hint.firstChild.remove(); hint.prepend('New here? ◀ ▶ steer, IN / EASE trims the sails, ☰ opens panels, or '); }

  // mic + sound buttons in one row at the top-left
  [$('micBtn'), ...document.querySelectorAll('.sndBtn')].forEach((b, i) => { if (b) b.style.left = (8 + i * 48) + 'px'; });

  // hold-buttons: press = keydown, release = keyup, so main.js's key loop does the rest
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
  for (const [label, code, cls] of [['◀', 'KeyA', 'l1'], ['▶', 'KeyD', 'l2'], ['IN', 'KeyW', 'r1'], ['EASE', 'KeyS', 'r2']]) {
    const b = document.createElement('button'); b.className = 'tc ' + cls; b.textContent = label;
    b.title = code === 'KeyA' || code === 'KeyD' ? 'Rudder (hold)' : 'Sheet (hold)';
    let on = false;
    const up = () => { if (on) { on = false; key('keyup', code); } };
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); on = true; key('keydown', code); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, up);
    b.addEventListener('contextmenu', e => e.preventDefault());
    document.body.appendChild(b);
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
  const tb = document.createElement('button'); tb.className = 'tc l0'; tb.textContent = 'TILT'; tb.title = 'Steer by tilting the phone';
  tb.addEventListener('pointerdown', e => e.stopPropagation());
  tb.onclick = async () => {
    if (tb.classList.contains('on')) { removeEventListener('devicemotion', onMotion); window.tiltSteer = null; tb.classList.remove('on'); return; }
    if (typeof DeviceMotionEvent?.requestPermission === 'function' && await DeviceMotionEvent.requestPermission().catch(() => 'denied') !== 'granted') return; // iOS asks once, needs this tap
    a0 = null; sm = 0; addEventListener('devicemotion', onMotion); tb.classList.add('on');
  };
  addEventListener('orientationchange', () => { a0 = null; });
  document.body.appendChild(tb);
}
