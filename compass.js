// Marine steering compass HUD (bulkhead style, bottom-centre).
// createCompass() -> { update(dt, {heading, heel, pitch, turnRate?}), toggle() }
const TAU = Math.PI * 2;

// Shortest signed angle difference b - a, in (-PI, PI].
export function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU; else if (d <= -Math.PI) d += TAU;
  return d;
}

// Pure damped spring on a circle. s = {a (unwrapped rad), v (rad/s)}; mutated in place.
// wn = natural freq (rad/s), zeta = damping ratio (<1 gives slight overshoot).
// Fixed sub-steps keep it stable for any frame dt.
export function stepSpring(s, target, dt, wn = 7, zeta = 0.7) {
  if (!(dt > 0)) return s;
  dt = Math.min(dt, 0.25);
  const n = Math.ceil(dt / (1 / 120)), h = dt / n;
  for (let i = 0; i < n; i++) {
    const err = angleDiff(s.a, target);           // shortest path across 359->1
    s.v += (wn * wn * err - 2 * zeta * wn * s.v) * h;
    s.a += s.v * h;
  }
  if (s.a > 1e6 || s.a < -1e6) s.a = ((s.a % TAU) + TAU) % TAU; // keep float precision
  return s;
}

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export function createCompass() {
  const wrap = document.createElement('div'); wrap.id = 'compass';
  wrap.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:5;' +
    'pointer-events:none;user-select:none;display:flex;flex-direction:column;align-items:center;gap:4px;' +
    'font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;';
  const cv = document.createElement('canvas');
  const out = document.createElement('div');
  out.style.cssText = 'padding:3px 12px;font-size:13px;letter-spacing:.08em;color:var(--fg,#eaf2fa);' +
    'background:var(--glass,rgba(14,24,38,.45));border:1px solid var(--line,rgba(255,255,255,.16));border-radius:10px;' +
    'backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);';
  wrap.append(cv, out);
  document.body.appendChild(wrap);
  const ctx = cv.getContext('2d');

  let S = 0, dpr = 1, card = null, under = null, over = null, visible = true;
  const st = { a: 0, v: 0 };
  let first = true, t = 0, lastHdg = -1;

  function build() {
    S = innerWidth < 640 ? 160 : 200;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    const P = Math.round(S * dpr);
    cv.width = P; cv.height = P; cv.style.width = cv.style.height = S + 'px';
    const c = P / 2, R = c;                       // work in device px for the offscreen layers
    // --- static layer under card: bezel back + dark well
    under = mk(P, P);
    let g = under.getContext('2d');
    g.fillStyle = '#050607'; g.beginPath(); g.arc(c, c, R * 0.995, 0, TAU); g.fill();
    // --- card (rotated each frame)
    card = mk(P, P);
    g = card.getContext('2d');
    const cr = R * 0.86;
    g.translate(c, c);
    let rg = g.createRadialGradient(0, -cr * .3, cr * .1, 0, 0, cr);
    rg.addColorStop(0, '#2a2e33'); rg.addColorStop(1, '#101215');
    g.fillStyle = rg; g.beginPath(); g.arc(0, 0, cr, 0, TAU); g.fill();
    g.strokeStyle = '#d8dde2'; g.fillStyle = '#e9edf0';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 5) {
      const big = d % 10 === 0, len = d % 30 === 0 ? 0.1 : big ? 0.07 : 0.04;
      g.save(); g.rotate(d * Math.PI / 180);
      g.lineWidth = (big ? 1.4 : 1) * dpr;
      g.beginPath(); g.moveTo(0, -cr * 0.97); g.lineTo(0, -cr * (0.97 - len)); g.stroke();
      if (d % 30 === 0 && d % 90 !== 0) {         // tens: 3, 6, 12 ... 33
        g.font = `${Math.round(cr * 0.15)}px ui-monospace,Menlo,monospace`;
        g.fillText(String(d / 10), 0, -cr * 0.74);
      }
      g.restore();
    }
    const L = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];
    for (const [s, d] of L) {
      g.save(); g.rotate(d * Math.PI / 180);
      const card4 = s.length === 1;
      g.font = `bold ${Math.round(cr * (card4 ? 0.26 : 0.13))}px ui-monospace,Menlo,monospace`;
      g.fillStyle = s === 'N' ? '#ff3b30' : card4 ? '#ffffff' : '#aeb7bf';
      g.fillText(s, 0, -cr * (card4 ? 0.5 : 0.52));
      g.restore();
    }
    g.fillStyle = '#ff3b30';                      // north arrow
    g.beginPath(); g.moveTo(0, -cr * 0.36); g.lineTo(-cr * .05, -cr * .27); g.lineTo(cr * .05, -cr * .27); g.fill();
    g.fillStyle = '#888'; g.beginPath(); g.arc(0, 0, cr * 0.03, 0, TAU); g.fill();
    // --- static layer over card: bezel ring, lubber marks, glass
    over = mk(P, P);
    g = over.getContext('2d');
    g.translate(c, c);
    g.beginPath(); g.arc(0, 0, R * 0.995, 0, TAU); g.arc(0, 0, R * 0.9, 0, TAU, true);
    rg = g.createRadialGradient(0, -R * .5, R * .2, 0, 0, R);
    rg.addColorStop(0, '#2b2d30'); rg.addColorStop(1, '#0a0a0b');
    g.fillStyle = rg; g.fill('evenodd');
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = dpr;
    g.beginPath(); g.arc(0, 0, R * 0.9, 0, TAU); g.stroke();
    for (let d = 45; d < 360; d += 90) {          // 45-degree lubber marks
      g.save(); g.rotate(d * Math.PI / 180);
      g.fillStyle = '#e9edf0'; g.fillRect(-1.2 * dpr, -R * 0.99, 2.4 * dpr, R * 0.07); g.restore();
    }
    for (const d of [90, 180, 270]) {
      g.save(); g.rotate(d * Math.PI / 180);
      g.fillStyle = '#e9edf0'; g.fillRect(-1.5 * dpr, -R * 0.99, 3 * dpr, R * 0.07); g.restore();
    }
    g.fillStyle = '#ff2d20';                      // fixed red lubber line (top)
    g.fillRect(-2 * dpr, -R * 0.99, 4 * dpr, R * 0.2);
    g.beginPath(); g.arc(0, 0, R * 0.9, 0, TAU); g.clip();   // glass dome
    rg = g.createRadialGradient(-R * .3, -R * .45, R * .05, 0, 0, R * .9);
    rg.addColorStop(0, 'rgba(255,255,255,.22)'); rg.addColorStop(.35, 'rgba(255,255,255,.05)');
    rg.addColorStop(1, 'rgba(0,0,0,.28)');
    g.fillStyle = rg; g.fillRect(-R, -R, 2 * R, 2 * R);
    g.fillStyle = 'rgba(255,255,255,.10)';        // crescent reflection
    g.beginPath(); g.ellipse(-R * .1, -R * .55, R * .55, R * .22, -0.25, 0, TAU); g.fill();
  }
  build();
  addEventListener('resize', build);

  function update(dt, { heading = 0, heel = 0, pitch = 0, turnRate = 0 } = {}) {
    if (!visible) return;
    if (!Number.isFinite(heading)) heading = 0;
    if (!Number.isFinite(heel)) heel = 0;
    if (!Number.isFinite(pitch)) pitch = 0;
    if (!Number.isFinite(turnRate)) turnRate = 0;
    const h = ((heading % TAU) + TAU) % TAU;
    if (first) { st.a = h; st.v = 0; first = false; }
    stepSpring(st, h, dt);
    t += dt > 0 ? Math.min(dt, 0.25) : 0;

    const ex = Math.min(1, Math.abs(heel) + Math.abs(pitch) + Math.abs(turnRate) * 0.3); // sea-state excitation
    const wob = Math.sin(t * 3.1) * 0.6 + Math.sin(t * 5.3 + 1) * 0.4;
    const wob2 = Math.sin(t * 2.3 + 2) * 0.6 + Math.sin(t * 4.1) * 0.4;
    const ang = st.a + wob * (0.004 + 0.06 * ex);                 // jiggle in waves
    const r = S * 0.43;
    const ox = Math.max(-1, Math.min(1, heel)) * r * 0.22 + wob2 * ex * 1.2;
    const oy = Math.max(-1, Math.min(1, pitch)) * r * 0.22 + wob * ex * 1.2;
    const sx = Math.cos(Math.min(heel * 0.6, 0.6)), sy = Math.cos(Math.min(pitch * 0.6, 0.6));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(under, 0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.45, 0, TAU); ctx.clip();
    ctx.translate(S / 2 + ox, S / 2 + oy);
    ctx.scale(sx, sy);
    ctx.rotate(-ang);                              // card turns opposite to heading
    ctx.drawImage(card, -S / 2, -S / 2, S, S);
    ctx.restore();
    ctx.drawImage(over, 0, 0, S, S);

    const d = Math.round(h * 180 / Math.PI) % 360;
    if (d !== lastHdg) { lastHdg = d; out.textContent = 'HDG ' + String(d).padStart(3, '0') + '°'; }
  }

  function toggle() {
    visible = !visible;
    wrap.style.display = visible ? 'flex' : 'none';
    if (visible) first = true;
  }

  return { update, toggle };
}
