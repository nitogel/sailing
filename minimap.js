// minimap.js - Navionics-style chart minimap (bottom-right).
// API: createMinimap(groundHeight, places [{x,z,name,kind town|land|sea}]) -> { update(dt, {x,z,heading,speed,windDir,windSpeed,windAt(x,z)->{x,z} m/s toward,marks,trail,peers[{x,z,heading,name,sog,lost}],
//   cogVel{x,z},aws,awa,tws,twd(from),nextMark{x,z,type},optTwaUp,optTwaDown}), toggle(), toggleVectors(), setZoom(rangeMeters), toggleSize() }
// Conventions: world x = east, -z = north; heading h -> direction (sin h, -cos h) in (x,z); windDir = direction wind comes FROM.
// Modes: 0 hidden, 1 north-up, 2 heading-up (default). toggle() cycles 0 -> 1 -> 2 -> 0.
// Ranges (half-width of view, m): 60 .. 8000, default 1500. setZoom(+1|-1) steps in/out, setZoom(m) sets meters.

const EXT = 7000, RES = 16, N = (2 * EXT / RES) | 0;           // bake covers +-7 km at 16 m/px
const BUDGET_MS = 6;                                            // bake time per update() call
const RANGES = [60, 150, 300, 500, 1500, 4000, 8000];
const TRAIL_N = 300, TRAIL_DT = 2;
const FRAME_DT = 1 / 30;
const MAG = '#C0399B';
const FONT = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';

// band 0 land, 1: 0-2 m, 2: 2-5, 3: 5-10, 4: 10-20, 5: >20 m deep
const WATER = [null, [0x7F, 0xC4, 0xEE], [0x9D, 0xD3, 0xF3], [0xBF, 0xE2, 0xF7], [0xDC, 0xEF, 0xFB], [255, 255, 255]];
const LAND = [0xF3, 0xE2, 0xA1], LAND_HI = [0xEE, 0xD9, 0x8A], COAST = [0x8A, 0x7A, 0x3A], CONTOUR = [0x6F, 0xA3, 0xC8];
// vectors: colours (Navionics-ish on the light chart)
const COL_COG = '#14246B', COL_TW = '#0B7A85', COL_AW = '#F08A00', COL_PORT = '#D33', COL_STBD = '#1E9E4A';
const AIS_CPA = 150, AIS_TCPA = 6 * 60, AIS_VEC = 6 * 60;   // AIS: dangerous if CPA < 150 m within 6 min; 6-min COG vector
const OPT_UP = 43 * Math.PI / 180, OPT_DN = 145 * Math.PI / 180, COG_MIN = 0.2 * 0.514444, COG_MIN_SEC = 180, KN = 1 / 0.514444;

// ---- pure maths (exported for tests). Angles in rad, compass: h -> (sin h, -cos h) in (x,z).
export const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const cogOf = (vx, vz) => Math.atan2(vx, -vz);                 // compass course over ground
export const awFrom = (heading, awa) => heading + awa;               // world bearing the apparent wind comes FROM
// bearing (from the mark) of the layline on the given tack: q=+1 port tack (boat heads twd+opt), -1 starboard
export const laylineBearing = (twd, opt, q) => twd + q * opt + Math.PI;
// 0 none, 1 on layline (+-3 deg), 2 overstood (upwind marks only: boat outside the laylines' cone)
export function laylineStatus(bx, bz, mx, mz, twd, opt, up) {
  const dx = bx - mx, dz = bz - mz;
  if (dx * dx + dz * dz < 25) return 0;
  const A = Math.abs(wrapPi(Math.atan2(dx, -dz) - twd)), line = Math.PI - opt;
  if (Math.abs(A - line) < 0.052) return 1;
  return up && A < line ? 2 : 0;
}
const deg3 = (a) => { const d = Math.round(((a * 180 / Math.PI) % 360 + 360) % 360) % 360; return (d < 10 ? '00' : d < 100 ? '0' : '') + d; };
const mmss = (t) => { t = Math.round(t); return (t / 60 | 0) + ':' + (t % 60 < 10 ? '0' : '') + t % 60; };

const band = (h) => h >= 0 ? 0 : h > -2 ? 1 : h > -5 ? 2 : h > -10 ? 3 : h > -20 ? 4 : 5;

// wind barb at the origin, staff toward -y (rotate the frame so -y is where the wind comes from): pennant 50 kn, barb 10,
// half barb 5, calm = circle. Feathers on the right of the staff (northern hemisphere).
export function barb(ctx, kn) {
  let n = Math.round(kn / 5), y = -15;
  ctx.beginPath();
  if (!n) { ctx.arc(0, 0, 3, 0, 6.2832); ctx.stroke(); return; }
  ctx.moveTo(0, 0); ctx.lineTo(0, y);
  for (; n >= 10; n -= 10, y += 4.5) { ctx.moveTo(0, y); ctx.lineTo(6.5, y - 1.5); ctx.lineTo(0, y + 3.5); }
  if (n === 1 && y === -15) y += 3;                                 // a lone half barb sits in from the tip
  for (; n >= 2; n -= 2, y += 3) { ctx.moveTo(0, y); ctx.lineTo(6.5, y - 2.5); }
  if (n) { ctx.moveTo(0, y); ctx.lineTo(3.25, y - 1.25); }
  ctx.stroke(); ctx.fill();                                         // the fill only finds the pennants (the rest has no area)
}

// Chart labels that would pile up: most important first (lowest p), one that would touch a placed box is dropped.
// Boxes are centre x, y and half sizes w, h; `taken` is extended, so a later call avoids the earlier labels too.
export function placeLabels(items, taken = []) {
  return items.sort((a, b) => a.p - b.p).filter((a) => !taken.some((b) => Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h) && taken.push(a));
}

export function createMinimap(groundHeight, places = []) {
  const rank = ['land', 'sea', 'town'], names = [...places].sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind));
  // ---------------------------------------------------------------- DOM
  const panel = document.createElement('div'); panel.id = 'minimap';
  panel.style.cssText = 'position:relative;border-radius:10px;overflow:hidden;' +
    'border:1px solid rgba(20,30,40,.75);background:#fff;' +
    'user-select:none;pointer-events:none;line-height:0;';
  const cv = document.createElement('canvas');
  cv.style.cssText = 'width:100%;height:100%;display:block;';
  panel.style.transition = 'width .25s ease,height .25s ease';
  const btn = document.createElement('button');
  btn.tabIndex = -1; btn.title = 'Maximise / minimise chart';
  btn.style.cssText = 'position:absolute;top:4px;right:4px;width:22px;height:22px;padding:0;margin:0;' +
    'pointer-events:auto;cursor:pointer;border:1px solid rgba(20,30,40,.6);border-radius:5px;' +
    'background:rgba(255,255,255,.88);color:#14212b;font:14px/20px sans-serif;text-align:center;';
  btn.textContent = '\u2922';
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // keep keyboard focus on the game
  btn.addEventListener('click', () => api.toggleSize());
  panel.appendChild(cv); panel.appendChild(btn);
  document.body.appendChild(panel);
  const ctx = cv.getContext('2d');
  const mq = window.matchMedia ? window.matchMedia('(max-width: 700px), (max-height: 500px)') : null;
  let S = 220, dpr = 1, base = 220, big = false, fs = 1, fMain = FONT, fSnd = '', fBold = '', fData = '';
  const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  function resize() { // backing store only; the bake canvas is untouched
    base = mq && mq.matches ? 130 : 220;
    S = big ? Math.max(base, Math.round(Math.min(innerHeight * 0.7, innerWidth * 0.7, 720))) : base;
    fs = big ? 1.25 : 1;
    fMain = 10 * fs + 'px ' + MONO; fSnd = 9 * fs + 'px ' + MONO; fData = fSnd; fBold = 'bold ' + fSnd;
    dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(S * dpr); cv.height = Math.round(S * dpr);
    panel.style.width = S + 'px'; panel.style.height = S + 'px';
    acc = 1; // force redraw
  }
  window.addEventListener('resize', resize);

  // ---------------------------------------------------------------- terrain bake (time-sliced)
  const bake = document.createElement('canvas'); bake.width = N; bake.height = N;
  const bctx = bake.getContext('2d');
  const img = bctx.createImageData(N, N);
  const px = img.data;
  const H = new Float32Array(N * N);
  let rowH = 0, rowC = 0, baked = false;
  const soundings = []; // {x, z, t}

  function colorRow(y) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x, h = H[i], b = band(h);
      let c;
      if (b === 0) c = h > 120 ? LAND_HI : LAND; else c = WATER[b];
      // line where a neighbour is in a deeper-numbered band (marks the shallower/land side, 1 px)
      let line = false;
      if ((x < N - 1 && band(H[i + 1]) > b) || (x > 0 && band(H[i - 1]) > b) ||
          (y < N - 1 && band(H[i + N]) > b) || (y > 0 && band(H[i - N]) > b)) line = true;
      if (line && b < 5) c = b === 0 ? COAST : (b >= 2 ? CONTOUR : c); // band1->2 edge is the 2 m contour
      if (line && b === 1) c = CONTOUR;
      const o = i * 4;
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
  }

  function bakeStep() {
    const t0 = performance.now();
    const startC = rowC;
    while (rowC < N && performance.now() - t0 < BUDGET_MS) {
      if (rowH < N) { // heights first, one row ahead of colouring
        const z = -EXT + (rowH + 0.5) * RES, o = rowH * N;
        for (let x = 0; x < N; x++) H[o + x] = groundHeight(-EXT + (x + 0.5) * RES, z);
        rowH++;
        if (rowH - 1 > rowC) { colorRow(rowC); rowC++; }
        else if (rowH === N) { colorRow(rowC); rowC++; }
      } else { colorRow(rowC); rowC++; }
    }
    if (rowC > startC) bctx.putImageData(img, 0, 0, 0, startC, N, rowC - startC);
    if (rowC >= N) {
      baked = true;
      // soundings: one per 24x24 px cell (~384 m), jittered, shallow water only
      for (let cy = 0; cy < N; cy += 24) for (let cx = 0; cx < N; cx += 24) {
        const jx = cx + 4 + ((cx * 7 + cy * 13) % 16), jy = cy + 4 + ((cx * 11 + cy * 5) % 16);
        if (jx >= N || jy >= N) continue;
        const d = -H[jy * N + jx];
        if (d >= 1 && d < 30) soundings.push({ x: -EXT + jx * RES, z: -EXT + jy * RES, t: String(Math.round(d)) });
      }
      // ponytail: heights kept in H (3 MB); fine, free it if memory matters
    }
  }

  // ---------------------------------------------------------------- state
  let vec = true, mode = 2, range = 1500, acc = 1, T = 0, trailT = 0;
  const trail = new Float32Array(TRAIL_N * 2);
  let tHead = 0, tCount = 0;

  function text(str, x, y, color, align) {
    ctx.font = fMain; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color || '#1d2a36'; ctx.fillText(str, x, y);
  }
  // arrow pointing "up" (-y) from y=tail to y=tip in the current (rotated) frame
  function arrow(tail, tip, col, w, hd) {
    ctx.beginPath(); ctx.moveTo(0, tail); ctx.lineTo(0, tip + hd * 0.6); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, tip); ctx.lineTo(-hd * 0.6, tip + hd); ctx.lineTo(hd * 0.6, tip + hd); ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
  }
  const fmt = (m) => m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : Math.round(m) + ' m';

  // ---------------------------------------------------------------- draw
  function draw(s) {
    const half = S / 2, k = (base / 2) / range;    // same m/px at both sizes
    const rs = range * S / base;                      // range actually visible (half-width, m)
    const bx = s.x, bz = s.z, h = s.heading || 0;
    const rot = mode === 2 ? h : 0;
    const tags = [], townNames = [], symbols = [];   // labels, queued in screen coords from the chart centre
    function tag(list, p, lines, x, y, color, font = fMain, halo = 3) {
      ctx.font = font;
      list.push({ p, lines, x, y, color, font, halo, w: Math.max(...lines.map((t) => ctx.measureText(t).width)) / 2 + 2, h: lines.length * 5 * fs });
    }
    const cr = Math.cos(-rot), sr = Math.sin(-rot);   // screen = R(-rot) * ((x-bx)k, (z-bz)k)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);

    // ---- rotated map layer
    ctx.save();
    ctx.translate(half, half); ctx.rotate(-rot);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bake, (-EXT - bx) * k, (-EXT - bz) * k, N * RES * k, N * RES * k);

    // grid
    const g = range <= 150 ? 20 : range <= 300 ? 50 : range <= 500 ? 100 : range <= 1500 ? 500 : 1000, R = rs * 1.5;
    ctx.beginPath(); ctx.strokeStyle = 'rgba(50,80,110,.22)'; ctx.lineWidth = 0.7;
    for (let gx = Math.ceil((bx - R) / g) * g; gx <= bx + R; gx += g) { ctx.moveTo((gx - bx) * k, -R * k); ctx.lineTo((gx - bx) * k, R * k); }
    for (let gz = Math.ceil((bz - R) / g) * g; gz <= bz + R; gz += g) { ctx.moveTo(-R * k, (gz - bz) * k); ctx.lineTo(R * k, (gz - bz) * k); }
    ctx.stroke();

    // names, upright whatever way the chart is turned. Coarse view: islands and channels; close view: towns too
    if (range >= 500) {
      const c = Math.cos(rot), q = Math.sin(rot);
      for (const p of names) {   // islands first, then channels, then towns
        const X = (p.x - bx) * k, Y = (p.z - bz) * k, sx = X * c + Y * q, sy = Y * c - X * q;
        if (Math.max(Math.abs(sx), Math.abs(sy)) > half) continue;
        tag(townNames, 0, [p.name], sx, sy, p.kind === 'sea' ? '#3f7fae' : p.kind === 'town' ? '#5b4a1c' : '#3a2f10',
          (p.kind === 'sea' ? 'italic ' : '') + (p.kind === 'town' ? 8.5 : 10) * fs + 'px ' + MONO, 2.5);
      }
    }

    // trail (4 chunks, older = fainter)
    if (s.trail !== false && tCount > 1) {
      ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
      const chunks = 4, per = Math.ceil(tCount / chunks);
      for (let c = 0; c < chunks; c++) {
        const a = c * per, b = Math.min(tCount - 1, (c + 1) * per);
        if (a >= b) break;
        ctx.beginPath(); ctx.strokeStyle = MAG; ctx.globalAlpha = 0.2 + 0.8 * (c + 1) / chunks;
        for (let j = a; j <= b; j++) {
          const idx = ((tHead - tCount + j + TRAIL_N * 2) % TRAIL_N) * 2;
          const X = (trail[idx] - bx) * k, Y = (trail[idx + 1] - bz) * k;
          j === a ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y);
        }
        ctx.lineTo(0, 0); // connect to the boat
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // soundings (upright text), only at the closer zooms
    if (range <= 1500 && soundings.length) {
      ctx.font = fSnd; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#5f7686';
      const lim = rs * 1.45;
      for (let i = 0; i < soundings.length; i++) {
        const q = soundings[i], dx = q.x - bx, dz = q.z - bz;
        if (dx > lim || dx < -lim || dz > lim || dz < -lim) continue;
        const X = dx * k, Y = dz * k;
        ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.fillText(q.t, 0, 0); ctx.restore();
      }
    }
    // wind barbs, one per ~55 px on a grid fixed to the water (they scroll with the chart)
    if (vec && s.windAt) {
      const wg = 55 / k;
      ctx.strokeStyle = ctx.fillStyle = COL_TW; ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.globalAlpha = 0.75;
      for (let gx = (Math.floor((bx - R) / wg) + 0.5) * wg; gx <= bx + R; gx += wg)
        for (let gz = (Math.floor((bz - R) / wg) + 0.5) * wg; gz <= bz + R; gz += wg) {
          const w = s.windAt(gx, gz);
          ctx.save(); ctx.translate((gx - bx) * k, (gz - bz) * k); ctx.rotate(Math.atan2(-w.x, w.z)); barb(ctx, Math.hypot(w.x, w.z) * KN); ctx.restore();
        }
    }
    ctx.restore();

    // ---- screen-space overlays
    ctx.save(); ctx.translate(half, half);
    const lim = half - 8;
    const marks = s.marks;
    let committee = null, pin = null;
    const sp = [0, 0];
    const toScreen = (wx, wz) => { const mx = (wx - bx) * k, mz = (wz - bz) * k; sp[0] = mx * cr - mz * sr; sp[1] = mx * sr + mz * cr; };

    const nm = vec ? s.nextMark : null, haveTW = vec && s.twd !== undefined;
    let lay = 0;
    if (nm && haveTW && (nm.type === 'mark' || nm.type === 'gate')) { // laylines: dashed, faint; red port tack / green starboard
      const up = nm.type === 'mark', opt = up ? (s.optTwaUp || OPT_UP) : (s.optTwaDown || OPT_DN), L = S * 1.6;
      toScreen(nm.x, nm.z); const lx = sp[0], ly = sp[1];
      ctx.setLineDash([6, 4]); ctx.lineWidth = 1.2; ctx.globalAlpha = 0.55;
      for (let q = -1; q <= 1; q += 2) {
        const a = laylineBearing(s.twd, opt, q) - rot;
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.sin(a) * L, ly - Math.cos(a) * L);
        ctx.strokeStyle = q > 0 ? COL_PORT : COL_STBD; ctx.stroke();
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      lay = laylineStatus(bx, bz, nm.x, nm.z, s.twd, opt, up);
    }
    const cvx = s.cogVel ? s.cogVel.x : Math.sin(h) * (s.speed || 0), cvz = s.cogVel ? s.cogVel.z : -Math.cos(h) * (s.speed || 0);
    const sog = Math.hypot(cvx, cvz);

    if (marks && marks.length) {
      for (let i = 0; i < marks.length; i++) { const m = marks[i]; if (m.kind === 'committee' && !committee) committee = m; else if (m.kind === 'pin' && !pin) pin = m; }
      if (committee && pin) {
        toScreen(committee.x, committee.z); const ax = sp[0], ay = sp[1];
        toScreen(pin.x, pin.z);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(sp[0], sp[1]);
        ctx.strokeStyle = '#222'; ctx.lineWidth = 1.2; ctx.setLineDash([6, 3]); ctx.stroke(); ctx.setLineDash([]);
      }
      for (let i = 0; i < marks.length; i++) {
        const m = marks[i];
        toScreen(m.x, m.z);
        let X = sp[0], Y = sp[1];
        const out = Math.abs(X) > lim || Math.abs(Y) > lim;
        if (m.next) { // dashed magenta route + distance
          const d = Math.hypot(m.x - bx, m.z - bz);
          let ex = X, ey = Y;
          if (out) { const f = lim / Math.max(Math.abs(X), Math.abs(Y)); ex *= f; ey *= f; }
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ex, ey);
          ctx.strokeStyle = MAG; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
          if (vec && d > 1) {
            const vm = (cvx * (m.x - bx) + cvz * (m.z - bz)) / d;   // speed made good toward this mark
            tag(tags, 1, [deg3(Math.atan2(m.x - bx, -(m.z - bz))) + '\u00B0 ' + fmt(d), 'ETA ' + (vm > 0.3 && d / vm < 5999 ? mmss(d / vm) : '--')], ex * 0.5, ey * 0.5 - 9, MAG);
          } else tag(tags, 1, [fmt(d)], ex * 0.5, ey * 0.5 - 8, MAG);
        }
        if (m.kind === 'lighthouse') { // chart symbol: magenta light flare + black star, not clamped to the border
          if (out) continue;
          ctx.save(); ctx.translate(X, Y);
          ctx.save(); ctx.rotate(0.6);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(5, -9, 0, -16); ctx.quadraticCurveTo(-5, -9, 0, 0);
          ctx.fillStyle = MAG; ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1; ctx.restore();
          ctx.rotate(-rot);
          ctx.beginPath();
          for (let j = 0; j < 10; j++) { const a = j * Math.PI / 5, r = j % 2 ? 2 : 4.5; ctx.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
          ctx.closePath(); ctx.fillStyle = '#111'; ctx.fill();
          ctx.restore();
          symbols.push({ x: X, y: Y, w: 5, h: 5 });
          if (m.label) tag(tags, 5, [m.label], X, Y + 12, '#1d2a36');
          continue;
        }
        if (out && m.kind === 'light') continue;
        if (out) { // clamp to border as arrow
          const f = lim / Math.max(Math.abs(X), Math.abs(Y)); X *= f; Y *= f;
          ctx.save(); ctx.translate(X, Y); ctx.rotate(Math.atan2(X, -Y));
          ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(-5, 5); ctx.lineTo(5, 5); ctx.closePath();
          ctx.fillStyle = m.kind === 'pin' ? '#FFE02E' : '#FF8A1F'; ctx.fill();
          ctx.strokeStyle = '#222'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
          continue;
        }
        ctx.save(); ctx.translate(X, Y);
        if (m.next) { // pulse halo
          const p = 0.5 + 0.5 * Math.sin(T * 5);
          ctx.beginPath(); ctx.arc(0, 0, 7 + 6 * p, 0, 6.2832);
          ctx.strokeStyle = MAG; ctx.globalAlpha = 0.9 - 0.6 * p; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
        }
        ctx.lineWidth = 1; ctx.strokeStyle = '#222';
        if (m.kind === 'committee') { // small boat: hull triangle + mast line
          ctx.rotate(-rot);
          ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(-4, 5); ctx.lineTo(4, 5); ctx.closePath();
          ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, 3); ctx.stroke();
        } else if (m.kind === 'gate') {
          ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(5, 0); ctx.lineTo(0, 5); ctx.lineTo(-5, 0); ctx.closePath();
          ctx.fillStyle = '#FF8A1F'; ctx.fill(); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, 6.2832);
          ctx.fillStyle = m.color || (m.kind === 'pin' ? '#FFE02E' : '#FF8A1F'); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
        symbols.push({ x: X, y: Y, w: 5, h: 5 });
        if (m.label) tag(tags, m.next ? 2 : m.kind === 'light' ? 5 : 3, [m.label], X, Y + 12, '#1d2a36');
      }
    }

    // boat: dark hull, heading line, speed vector (bow direction in screen = h - rot)
    if (vec) { // wind arrows (screen frame rotated to the world bearing they come from)
      if (haveTW) { ctx.save(); ctx.rotate(s.twd - rot); arrow(-44, -12, COL_TW, 1.8, 6); ctx.restore(); }
      if (s.awa !== undefined) { ctx.save(); ctx.rotate(awFrom(h, s.awa) - rot); arrow(-32, -12, COL_AW, 1.8, 5); ctx.restore(); }
      if (sog >= COG_MIN) { // COG predictor: 3 min, tick per minute, arrowhead
        const c = cogOf(cvx, cvz) - rot, L = Math.min(half * 1.35, sog * COG_MIN_SEC * k), tk = sog * 60 * k;
        ctx.save(); ctx.rotate(c);
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, -L); ctx.strokeStyle = COL_COG; ctx.lineWidth = 2.2; ctx.stroke();
        ctx.beginPath(); for (let j = 1; j * tk < L - 5; j++) { ctx.moveTo(-3.5, -j * tk); ctx.lineTo(3.5, -j * tk); }
        ctx.lineWidth = 1.5; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -L - 4); ctx.lineTo(-4, -L + 5); ctx.lineTo(4, -L + 5); ctx.closePath(); ctx.fillStyle = COL_COG; ctx.fill();
        ctx.restore();
      }
    }
    if (s.peers) for (const q of s.peers) { // other players as AIS targets (IEC 62288 style)
      toScreen(q.x, q.z); const X = sp[0], Y = sp[1]; if (Math.abs(X) > lim || Math.abs(Y) > lim) continue;
      // CPA / TCPA from relative motion (target vs own boat), straight-line prediction
      const vx = Math.sin(q.heading) * (q.sog || 0), vz = -Math.cos(q.heading) * (q.sog || 0);
      const rx = q.x - s.x, rz = q.z - s.z, wx = vx - cvx, wz = vz - cvz, w2 = wx * wx + wz * wz;
      const tc = w2 > 1e-6 ? -(rx * wx + rz * wz) / w2 : 0, cpa = Math.hypot(rx + wx * Math.max(0, tc), rz + wz * Math.max(0, tc));
      const danger = cpa < AIS_CPA && tc > 0 && tc < AIS_TCPA, lost = q.lost, col = danger ? '#E0241B' : lost ? '#8a949c' : '#1E9E4A';
      ctx.save(); ctx.translate(X, Y);
      if (!lost && (q.sog || 0) >= COG_MIN) { // COG/SOG vector: 6 minutes ahead (dashed when long)
        const L = Math.min(half * 1.5, q.sog * AIS_VEC * k); ctx.save(); ctx.rotate(q.heading - rot);
        ctx.setLineDash(L > 60 ? [5, 3] : []); ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, -7 - L); ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
      }
      ctx.rotate(q.heading - rot);
      ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(-5, 6); ctx.closePath();   // target triangle, apex = heading
      ctx.fillStyle = danger ? 'rgba(224,36,27,.35)' : 'rgba(30,158,74,.25)'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, -14); ctx.stroke();                      // heading line
      if (lost) { ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.moveTo(6, -6); ctx.lineTo(-6, 6); ctx.stroke(); }
      ctx.restore();
      if (big || danger) {
        const d = Math.hypot(rx, rz), info = (q.name || 'AIS') + '  ' + ((q.sog || 0) * KN).toFixed(1) + 'kn  ' + (d < 1852 ? Math.round(d) + 'm' : (d / 1852).toFixed(1) + 'nm');
        tag(tags, danger ? 0 : 4, [info], X, Y - 14, danger ? '#b0160f' : '#155f31');
        if (danger) tag(tags, 0, ['CPA ' + Math.round(cpa) + 'm  TCPA ' + Math.floor(tc / 60) + ':' + String(Math.round(tc % 60)).padStart(2, '0')], X, Y + 18, '#b0160f');
      }
    }
    ctx.save(); ctx.rotate(h - rot);
    if (vec) { ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, -S * 1.2); ctx.strokeStyle = '#000'; ctx.lineWidth = 0.8; ctx.stroke(); }
    else {
    const sv = Math.min(half * 0.8, (s.speed || 0) * 30 * k); // 30 s of travel
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, -7 - Math.max(sv, 10));
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.bezierCurveTo(5, -2, 4.5, 5, 3.5, 8); ctx.lineTo(-3.5, 8);
    ctx.bezierCurveTo(-4.5, 5, -5, -2, 0, -8); ctx.closePath();
    ctx.fillStyle = '#1a1a1a'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();

    // labels: targets and marks first, then place names, which also keep off the symbols and own boat
    const taken = [], shown = placeLabels(tags, taken);
    taken.push(...symbols, { x: 0, y: 0, w: 5, h: 8 });
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.8)';
    for (const t of [...placeLabels(townNames, taken), ...shown]) {
      ctx.font = t.font; ctx.lineWidth = t.halo; ctx.fillStyle = t.color;
      for (let i = 0; i < t.lines.length; i++) { const y = t.y + (i - (t.lines.length - 1) / 2) * 10 * fs; ctx.strokeText(t.lines[i], t.x, y); ctx.fillText(t.lines[i], t.x, y); }
    }
    ctx.restore();

    // ---- fixed HUD bits (top-left N, top-right wind, bottom-left scale)
    ctx.save();
    // north indicator
    ctx.translate(22, 22);
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, 6.2832); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fill();
    ctx.strokeStyle = '#444'; ctx.lineWidth = 1; ctx.stroke();
    ctx.rotate(-rot);
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(-3, -7); ctx.lineTo(3, -7); ctx.closePath(); ctx.fillStyle = '#c0392b'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(-2.5, 8); ctx.lineTo(2.5, 8); ctx.closePath(); ctx.fillStyle = '#777'; ctx.fill();
    ctx.rotate(rot);
    ctx.font = fBold; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111'; ctx.fillText('N', -Math.sin(rot) * 3.5, -Math.cos(rot) * 3.5);
    ctx.restore();

    // wind arrow: points downwind (wind comes FROM windDir)
    if (s.windDir !== undefined) {
      ctx.save(); ctx.translate(S - 48, 22); // left of the size button
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, 6.2832); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fill();
      ctx.strokeStyle = '#444'; ctx.lineWidth = 1; ctx.stroke();
      ctx.rotate(s.windDir + Math.PI - rot);
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(0, -6); ctx.strokeStyle = '#4a4f55'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(-5, -3); ctx.lineTo(5, -3); ctx.closePath(); ctx.fillStyle = '#4a4f55'; ctx.fill();
      ctx.restore();
    }

    if (vec && S > 150) { // data block under N, compact; skipped on the small phone chart (instruments show the same)
      const hh = deg3(h), rows = ['HDG ' + hh + '\u00B0', 'COG ' + (sog >= COG_MIN ? deg3(cogOf(cvx, cvz)) : '---') + '\u00B0', 'SOG ' + (sog * KN).toFixed(1) + 'kn'];
      if (haveTW) rows.push('TWD ' + deg3(s.twd) + '\u00B0', 'TWS ' + ((s.tws || 0) * KN).toFixed(1) + 'kn');
      const lh = 10 * fs;
      ctx.font = fData; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.strokeStyle = 'rgba(40,60,80,.35)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.rect(5.5, 40.5, 62 * fs, rows.length * lh + 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#16212b';
      for (let i = 0; i < rows.length; i++) ctx.fillText(rows[i], 9, 48 + i * lh);
    }
    if (vec) {
      if (lay) text(lay === 2 ? 'OVERSTOOD' : 'on layline', S - 8, S - 12, lay === 2 ? COL_PORT : COL_STBD, 'right');
    }

    // scale bar
    const steps = [50, 100, 200, 500, 1000, 2000];
    let len = steps[0];
    for (let i = 0; i < steps.length; i++) if (steps[i] * k <= 80 * fs) len = steps[i];
    const wpx = len * k;
    ctx.save(); ctx.translate(10, S - 12);
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(0, 0); ctx.lineTo(wpx, 0); ctx.lineTo(wpx, -3);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke();
    text(fmt(len), wpx / 2, -9, '#111');
    ctx.restore();

    if (big) text('© OpenStreetMap contributors, EMODnet, Mapzen', S / 2, S - 4 * fs, '#555');
    if (!baked) text('charting ' + Math.round(100 * rowC / N) + '%', S / 2, S - 12, '#555');
  }

  // ---------------------------------------------------------------- public
  resize();
  const api = {
    update(dt, s) {
      T += dt;
      if (!baked) bakeStep();
      trailT += dt;
      if (trailT >= TRAIL_DT) { // ring buffer, sampled even while hidden
        trailT = 0;
        trail[tHead * 2] = s.x; trail[tHead * 2 + 1] = s.z;
        tHead = (tHead + 1) % TRAIL_N; if (tCount < TRAIL_N) tCount++;
      }
      if (!mode) return;
      acc += dt;
      if (acc < FRAME_DT) return;
      acc = 0;
      draw(s);
    },
    toggleVectors() { vec = !vec; acc = 1; return vec; },
    toggle() {
      mode = (mode + 1) % 3;
      panel.style.display = mode ? '' : 'none';
      acc = 1;
      return mode;
    },
    setZoom(r) {
      const i = RANGES.indexOf(range);
      range = Math.abs(r) > 1 ? r : RANGES[Math.max(0, Math.min(RANGES.length - 1, i - (r || 1)))];   // +1 = zoom in
      acc = 1;
      return range;
    },
    toggleSize() {
      big = !big; panel.classList.toggle('big', big); btn.textContent = big ? '\u2921' : '\u2922';
      resize();
      return big;
    },
  };
  return api;
}
