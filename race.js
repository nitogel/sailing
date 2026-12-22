import * as THREE from 'three';

// Windward-leeward race: buoys, committee boat, start sequence, mark roundings, penalties, HUD.
// API: createRace({ scene, ocean, islands, yacht, wind, laps = 2 }) -> { setup(), update(dt, t, camera), state, config }
//   setup() = key B: (re)lays the course from the boat position + mean wind and starts the 3:00 countdown.
// World: compass heading h -> forward (sin h, -cos h); wind.dir blows TOWARD (sin d, -cos d). Upwind u = -that.
// Geometry (pure, unit-tested) is at the top; scene/HUD code below.

const TAU = Math.PI * 2;
export const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- pure geometry ----------
// Signed distance of (x,z) from the line along the upwind direction (>0 = course side, <0 = pre-start side).
export const sideOf = (x, z, cx, cz, ux, uz) => (x - cx) * ux + (z - cz) * uz;

// +1: segment crossed the line pre-start -> course side; -1: course -> pre-start; 0: none (or outside the line's ends).
export function crossDir(x0, z0, x1, z1, cx, cz, ux, uz, half) {
  const s0 = sideOf(x0, z0, cx, cz, ux, uz), s1 = sideOf(x1, z1, cx, cz, ux, uz);
  const up = s0 <= 0 && s1 > 0, dn = s0 > 0 && s1 <= 0;
  if (!up && !dn) return 0;
  const k = s0 / (s0 - s1);
  const lat = (x0 + (x1 - x0) * k - cx) * -uz + (z0 + (z1 - z0) * k - cz) * ux; // along the line
  return Math.abs(lat) <= half ? (up ? 1 : -1) : 0;
}
export const isOCS = (bowX, bowZ, cx, cz, ux, uz) => sideOf(bowX, bowZ, cx, cz, ux, uz) > 0;

// distance from point to segment (for hull-vs-buoy contact)
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const k = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * k, pz - az - dz * k);
}

// Cumulative signed sweep of the compass bearing mark->boat while within R metres.
// dir -1: leave mark to PORT (counter-clockwise seen from above, bearing decreases); +1 starboard; 0 either.
export class RoundTracker {
  constructor(dir, R = 60, thr = 2.8) { this.dir = dir; this.R = R; this.thr = thr; this.reset(); }
  reset() { this.acc = 0; this.prev = NaN; }
  update(mx, mz, px, pz) {
    const dx = px - mx, dz = pz - mz, d = Math.hypot(dx, dz);
    if (d > this.R * 1.5) { this.reset(); return false; }
    if (d > this.R) { this.prev = NaN; return false; }
    const a = Math.atan2(dx, -dz);
    if (!Number.isNaN(this.prev)) this.acc += wrapPi(a - this.prev);
    this.prev = a;
    return this.dir < 0 ? this.acc <= -this.thr : this.dir > 0 ? this.acc >= this.thr : Math.abs(this.acc) >= this.thr;
  }
}

// Accumulates heading change; true once ~345 deg of turning (either way) is done.
export class TurnTracker {
  constructor(thr = 6.0) { this.thr = thr; this.reset(); }
  reset() { this.cum = 0; this.prev = NaN; }
  update(h) {
    if (!Number.isNaN(this.prev)) this.cum += wrapPi(h - this.prev);
    this.prev = h;
    return Math.abs(this.cum) >= this.thr;
  }
}

// Course layout. d = wind.dir (blows toward); rot rotates the whole course about the boat; s scales distances.
export function layoutCourse(bx, bz, d, s = 1, rot = 0, o = {}) {
  const dd = d + rot, wx = Math.sin(dd), wz = -Math.cos(dd), ux = -wx, uz = -wz; // downwind / upwind
  const px = uz, pz = -ux;  // unit "along the line" = (cos dd, sin dd) = to PORT when facing upwind
  const W = (o.width ?? 175) * s, cx = bx + wx * (o.lineDist ?? 150) * s, cz = bz + wz * (o.lineDist ?? 150) * s;
  const P = (x, z, k, l) => ({ x: x + ux * k + px * l, z: z + uz * k + pz * l });
  const wm = P(cx, cz, (o.upDist ?? 800) * s, 0), gd = -(o.gateDown ?? 50) * s, gw = (o.gate ?? 60) * s / 2;
  return {
    ux, uz, cx, cz, half: W / 2, heading: Math.atan2(ux, -uz), // heading = compass direction pointing upwind
    pin: P(cx, cz, 0, W / 2), com: P(cx, cz, 0, -W / 2),      // pin = port end, committee boat = starboard end
    wind: wm, off: P(wm.x, wm.z, 0, 60 * s),
    g1: P(cx, cz, gd, gw), g2: P(cx, cz, gd, -gw),
  };
}
const nearestSea = (islands, c, lim) => {
  const pts = [c.pin, c.com, c.wind, c.off, c.g1, c.g2];
  for (let i = 1; i < 4; i++) pts.push({ x: c.cx + (c.wind.x - c.cx) * i / 4, z: c.cz + (c.wind.z - c.cz) * i / 4 });
  return pts.every(p => islands.groundHeight(p.x, p.z) <= lim);
};
export function fitCourse(isShallow, bx, bz, d, o) {
  for (const s of [1, 0.75, 0.55, 0.4])
    for (const r of [0, 20, -20, 45, -45, 75, -75, 110, -110, 150, -150, 180]) {
      const c = layoutCourse(bx, bz, d, s, r * Math.PI / 180, o);
      if (!isShallow(c)) { c.scale = s; c.rot = r; return c; }
    }
  return null;
}

// ---------- scene ----------
const MIN_DEPTH = -8, E = 1.2;
const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const hms = s => { const m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0'); };

export function createRace({ scene, ocean, islands, yacht, wind, laps = 2 }) {
  const cfg = { ups: laps };            // number of windward roundings (2 = up, down, up)
  const loa = yacht.dims?.loa ?? 10, dB = (yacht.dims?.beam ?? 3.24) / 2 - 1.62;   // sloop: BOW 4.7, STERN -1, mark radius 2.6; scaled with the boat
  const BOW = 0.47 * loa, STERN = -0.1 * loa, HIT = 2.6 + dB;
  const $ = id => document.getElementById(id), el = { st: $('rState'), nx: $('rNext'), leg: $('rLeg'), tm: $('rTime'), msg: $('rMsg'), res: $('rRes'), best: $('rBest'), mark: $('raceMark') };
  const shown = {};
  const setT = (k, v) => { if (shown[k] !== v) { shown[k] = v; el[k].textContent = v; } };

  // shared geometry / materials
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 });
  const M = { orange: mat(0xff5a00), yellow: mat(0xffd400), white: mat(0xf4f4f0), dark: mat(0x333a40), navy: mat(0x1d3557), rope: mat(0x2b2b2b),
    flagO: new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.8, side: THREE.DoubleSide }),
    flagY: new THREE.MeshStandardMaterial({ color: 0xffe14a, roughness: 0.8, side: THREE.DoubleSide }) };
  const G = {
    body: new THREE.CylinderGeometry(0.6, 0.6, 1.5, 20), cap: new THREE.CylinderGeometry(0.2, 0.6, 0.3, 20),
    band: new THREE.CylinderGeometry(0.615, 0.615, 0.3, 20), whip: new THREE.CylinderGeometry(0.012, 0.02, 1.4, 6),
    flag: new THREE.PlaneGeometry(0.4, 0.28).translate(0.2, 0, 0), line: new THREE.CylinderGeometry(0.012, 0.012, 6, 4),
  };
  const boardCv = document.createElement('canvas'); boardCv.width = 256; boardCv.height = 176;
  const boardTex = new THREE.CanvasTexture(boardCv); boardTex.colorSpace = THREE.SRGBColorSpace;
  function drawBoard() { const g = boardCv.getContext('2d');
    g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, 256, 176); g.fillStyle = '#ff5a00'; g.fillRect(0, 0, 256, 34);
    g.fillStyle = '#111'; g.font = 'bold 80px sans-serif'; g.textAlign = 'center'; g.fillText('W/L', 128, 120); g.font = 'bold 30px sans-serif'; g.fillText('x' + cfg.ups, 128, 164);
    boardTex.needsUpdate = true; }
  drawBoard();

  function buoy(body, flag, scale, bandMat = M.white) {
    const g = new THREE.Group(), s = new THREE.Group(); s.scale.setScalar(scale); g.add(s);
    const m = (geo, mt, y) => { const o = new THREE.Mesh(geo, mt); o.position.y = y; s.add(o); return o; };
    m(G.body, body, 0.25); m(G.cap, body, 1.15); m(G.band, bandMat, 0.45); m(G.whip, M.dark, 2.0); m(G.line, M.rope, -3.5);
    const fp = new THREE.Group(); fp.position.y = 2.6; s.add(fp); fp.add(new THREE.Mesh(G.flag, flag));
    return { g, flag: fp };
  }
  function committeeBoat() {
    const g = new THREE.Group(), sh = new THREE.Shape();
    sh.moveTo(-1.4, -4.2); sh.lineTo(1.4, -4.2); sh.lineTo(1.6, 0.5); sh.lineTo(0, 5); sh.lineTo(-1.6, 0.5); sh.closePath();
    const hg = new THREE.ExtrudeGeometry(sh, { depth: 1.0, bevelEnabled: false }); hg.rotateX(-Math.PI / 2); hg.translate(0, -0.4, 0);
    const add = (geo, mt, x, y, z) => { const o = new THREE.Mesh(geo, mt); o.position.set(x, y, z); g.add(o); return o; };
    add(hg, M.white); add(new THREE.BoxGeometry(2.0, 1.1, 2.2), M.white, 0, 1.15, 0.8); add(new THREE.BoxGeometry(2.05, 0.25, 2.25), M.navy, 0, 0.7, 0.8);
    add(new THREE.CylinderGeometry(0.04, 0.05, 3.5, 6), M.dark, 0, 3.45, 0.8);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.75).translate(0.55, 0, 0), M.flagO); fl.rotation.y = Math.PI / 2; fl.position.set(0, 4.9, 0.85); g.add(fl);
    add(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6), M.dark, 0, 1.5, 3.1);
    const bd = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), new THREE.MeshBasicMaterial({ map: boardTex, side: THREE.DoubleSide })); bd.position.set(0, 2.9, 3.1); g.add(bd);
    add(G.line, M.rope, 0, -3.4, -4);
    return { g, flag: fl };
  }

  // ---- state (preallocated scratch) ----
  let course = null, grp = null, floaters = [], legs = [], legIdx = 0, state = 'setup', cd = 0, raceT = 0, ocs = false, finishT = 0, hasPrev = false;
  let params = null, shared = false, srvState = 'idle', seq = 0, startAt = 0, onEvent = null, clockNow = Date.now, lastKey = '', sentT = -9, hornIdx = 0, penalty = false, msgWarn = false, hudT = 0, markX = -1, markY = -1, legLen = 0;
  let bxP = 0, bzP = 0, wind0 = 0, tgtX = 0, tgtZ = 0, tgtF = null;
  const pen = new TurnTracker(), UP = new THREE.Vector3(0, 1, 0), qT = new THREE.Quaternion(), qY = new THREE.Quaternion(), vP = new THREE.Vector3();
  const HORNS = [120, 60, 30, 10, 0];   // horn at 3:00 (course laid) + these
  let line = null;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.25, depthTest: false, depthWrite: false, fog: false }));
  ring.renderOrder = 5; ring.visible = false; scene.add(ring);

  const bestKey = () => 'yachtRaceBest_' + cfg.ups;
  const getBest = () => { try { return parseFloat(localStorage.getItem(bestKey())) || 0; } catch { return 0; } };
  function showBest() { const b = getBest(); setT('best', b ? hms(b) : '--'); }
  function msg(t, warn = false) { setT('msg', t); if (msgWarn !== warn) { msgWarn = warn; el.msg.style.color = warn ? '#ffb454' : ''; } }

  // ---- audio ----
  let ac = null;
  function horn(dur = 0.6) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      const t0 = ac.currentTime, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o.frequency.value = 196; f.type = 'lowpass'; f.frequency.value = 900;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.3, t0 + 0.04); g.gain.setValueAtTime(0.3, t0 + dur - 0.08); g.gain.linearRampToValueAtTime(0, t0 + dur);
      o.connect(f); f.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.05);
    } catch { /* no audio */ }
  }

  // ---- floaters ----
  function floater(obj, x, z, o = {}) {
    const f = { obj, ax: x, az: z, ox: 0, oz: 0, y: ocean.getHeight(x, z, 0), nx: 0, ny: 1, nz: 0, yaw: o.yaw || 0, kT: o.kT ?? 2.0, kY: o.kY ?? 6, ph: Math.random() * 6.28,
      flag: o.flag, flagBase: o.flagBase || 0, R: o.R ?? HIT, push: o.push ?? true, yOff: o.yOff || 0 };
    obj.position.set(x, f.y, z); grp.add(obj); floaters.push(f); return f;
  }
  function stepFloater(f, t, dt) {
    const x = f.ax + f.ox, z = f.az + f.oz, h = ocean.getHeight(x, z, t);
    const tx = -(ocean.getHeight(x + E, z, t) - h) / E, tz = -(ocean.getHeight(x, z + E, t) - h) / E;
    const k = 1 - Math.exp(-dt * f.kT), ky = 1 - Math.exp(-dt * f.kY);
    f.nx += (tx - f.nx) * k; f.nz += (tz - f.nz) * k; f.ny = 1;
    const l = Math.hypot(f.nx, 1, f.nz); // normalise (f.ny stays 1 before)
    qT.setFromUnitVectors(UP, vP.set(f.nx / l, 1 / l, f.nz / l));
    qY.setFromAxisAngle(UP, -(f.yaw + (f.push ? 0 : Math.sin(t * 0.25 + f.ph) * 0.06)));
    f.y += (h - f.y) * ky;
    f.obj.position.set(x, f.y + f.yOff + Math.sin(t * 1.7 + f.ph) * 0.03, z);
    f.obj.quaternion.copy(qT).multiply(qY);
    if (f.flag) f.flag.rotation.y = f.flagBase + Math.sin(t * 7 + f.ph) * 0.12;
    const m = Math.exp(-dt * 0.12); f.ox *= m; f.oz *= m; // mooring pulls it back
  }

  // ---- setup ----
  // Course params {bx,bz,d,s,rot,laps} fully determine the course (layoutCourse is pure) -> same buoys on every client.
  function plan() { // deep-water / island-checked params from the boat position + mean wind, or null
    const p = yacht.group.position, d = wind.baseDir ?? wind.dir;
    const c = fitCourse(c => !nearestSea(islands, c, MIN_DEPTH), p.x, p.z, d);
    return c ? { bx: p.x, bz: p.z, d, s: c.scale, rot: c.rot, laps: cfg.ups } : null;
  }
  function clear(text) { if (grp) { scene.remove(grp); grp.traverse(o => { if (o.isLine) o.geometry.dispose(); }); } course = null; grp = null; floaters = []; line = null; ring.visible = false; el.mark.style.opacity = 0; state = 'setup'; msg(text, true); setT('st', 'SETUP'); }
  function build(pr) { // lay buoys + legs from params; leaves state 'setup'
    if (grp) { scene.remove(grp); grp.traverse(o => { if (o.isLine) o.geometry.dispose(); }); }
    floaters = []; line = null; hasPrev = false; penalty = false; pen.reset(); ocs = false; params = pr;
    if (cfg.ups !== pr.laps) { cfg.ups = pr.laps; drawBoard(); }
    const d = pr.d; wind0 = d;
    course = layoutCourse(pr.bx, pr.bz, d, pr.s, pr.rot * Math.PI / 180); course.scale = pr.s; course.rot = pr.rot;
    const c = course; grp = new THREE.Group(); scene.add(grp);
    const fb = Math.PI / 2 - d;
    const mk = (pos, body, flag, sc, band) => { const b = buoy(body, flag, sc, band); return floater(b.g, pos.x, pos.z, { flag: b.flag, flagBase: fb, kT: 2.4, kY: 7 }); };
    c.fWind = mk(c.wind, M.orange, M.flagO, 2.4, M.white); c.fOff = mk(c.off, M.orange, M.flagO, 1.7); // ponytail: ~2x real size so marks read from far away
    c.fG1 = mk(c.g1, M.yellow, M.flagY, 1.9); c.fG2 = mk(c.g2, M.yellow, M.flagY, 1.9);
    c.fPin = mk(c.pin, M.orange, M.flagO, 1.4);
    const cb = committeeBoat(); c.fCom = floater(cb.g, c.com.x, c.com.z, { yaw: c.heading, flag: cb.flag, flagBase: Math.PI / 2, kT: 0.9, kY: 2.5, R: 3.5 + dB, push: false });
    // faint start line between the flag mast and the pin
    const lg = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })); line.frustumCulled = false; grp.add(line);
    legs = [{ type: 'start', name: 'Start line' }];
    for (let i = 1; i <= cfg.ups; i++) { legs.push({ type: 'mark', name: 'Windward mark (to port)', tr: new RoundTracker(-1) }); if (i < cfg.ups) legs.push({ type: 'gate', name: 'Leeward gate', tr: new RoundTracker(0), tr2: new RoundTracker(0) }); }
    legs.push({ type: 'finish', name: 'Finish line' });
    const ln = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), ctr = { x: c.cx, z: c.cz };
    legLen = 0; let at = ctr; for (const l of legs) { const q = l.type === 'mark' ? c.wind : l.type === 'gate' ? { x: (c.g1.x + c.g2.x) / 2, z: (c.g1.z + c.g2.z) / 2 } : ctr; if (l.type !== 'start') { legLen += ln(at, q); at = q; } }
    legIdx = 0; hornIdx = 0; cd = 180; raceT = 0; finishT = 0; state = 'setup'; lastKey = '';
    stepAll(0, 0); // place immediately
    showBest(); el.res.parentElement.style.display = 'none';
  }
  function setup(start = true) { // local (single-player) race. start=false: just lay the course (on load), B starts the countdown
    shared = false; seq = 0;
    const pr = plan();
    if (!pr) return clear('No deep water for a course here - sail away from the islands, press B');
    build(pr);
    if (!start) { msg('Course laid. Press B to start the countdown'); return; }
    state = 'countdown'; horn();
    msg(`Class flag up. Course: ${course.scale < 1 ? 'shortened, ' : ''}${course.rot ? 'rotated ' + course.rot + ' deg. ' : ''}Sail to the downwind side of the line.`);
  }
  // Shared race: r = server snapshot ({id,state,course,startAt,by,e}) or null/idle. Time comes from clockNow() (server-synced) vs startAt.
  function apply(r) {
    srvState = r?.state || 'idle';
    if (!r || r.state === 'idle') {
      if (shared) { shared = false; seq = 0; if (state !== 'setup') { state = 'setup'; penalty = false; ocs = false; legIdx = 0; msg('Race over - press B to call a new race'); showBest(); el.res.parentElement.style.display = 'none'; } }
      return;
    }
    shared = true; startAt = r.startAt;
    if (r.id !== seq) { // new race: rebuild the identical course, resume the countdown / race clock
      seq = r.id; build(r.course);
      const e = (clockNow() - startAt) / 1000;
      if (r.state === 'countdown' || e < 0) {
        state = 'countdown'; cd = -e; while (hornIdx < HORNS.length && HORNS[hornIdx] >= cd) hornIdx++;
        if (cd > 175) horn();
        msg(`Race called by ${r.by}. Class flag up - be on the downwind side of the line.`);
      } else if (r.state === 'racing') { state = 'racing'; raceT = e; msg('Race in progress - cross the line to start (late start)'); }
      else { state = 'finished'; finishT = 0; msg('Race is over'); }
    }
    if (r.state === 'finished' && state !== 'finished') { state = 'finished'; finishT = 0; msg('Race ended'); }
  }
  function stepAll(dt, t) { for (const f of floaters) stepFloater(f, t, dt || 1); }

  // ---- per-frame ----
  function updateTarget() {
    const c = course, l = legs[legIdx], p = yacht.group.position;
    tgtF = null;
    if (l.type === 'mark') { tgtX = c.wind.x; tgtZ = c.wind.z; tgtF = c.fWind; }
    else if (l.type === 'gate') {
      const a = Math.hypot(c.g1.x - p.x, c.g1.z - p.z), b = Math.hypot(c.g2.x - p.x, c.g2.z - p.z);
      if (a < b) { tgtX = c.g1.x; tgtZ = c.g1.z; tgtF = c.fG1; } else { tgtX = c.g2.x; tgtZ = c.g2.z; tgtF = c.fG2; }
    } else { tgtX = c.cx; tgtZ = c.cz; tgtF = c.fCom; }
  }
  function advance(text) { legIdx++; for (const l of legs) { l.tr?.reset(); l.tr2?.reset(); } msg(text); }

  function update(dt, t, camera) {
    if (!course || !grp) { hudTick(dt, camera); return; }
    const c = course, T = yacht.telemetry, p = yacht.group.position, h = T.heading || 0, fx = Math.sin(h), fz = -Math.cos(h);
    for (const f of floaters) stepFloater(f, t, dt);
    const pa = c.fPin.obj.position, pb = c.fCom.obj.position, pos = line.geometry.attributes.position;
    pos.setXYZ(0, pa.x, pa.y + 1.0, pa.z); pos.setXYZ(1, pb.x, pb.y + 1.0, pb.z); pos.needsUpdate = true;

    const bx = p.x + fx * BOW, bz = p.z + fz * BOW;
    if (!hasPrev) { bxP = bx; bzP = bz; hasPrev = true; }

    // collisions: hull centreline segment vs each obstacle
    if (state === 'countdown' || state === 'racing') for (const f of floaters) {
      const ox = f.ax + f.ox, oz = f.az + f.oz;
      if (segDist(ox, oz, p.x + fx * STERN, p.z + fz * STERN, bx, bz) < f.R) {
        if (f.push) { const dx = ox - p.x, dz = oz - p.z, l = Math.hypot(dx, dz) || 1; f.ox += dx / l * 0.5; f.oz += dz / l * 0.5; const r = Math.hypot(f.ox, f.oz); if (r > 6) { f.ox *= 6 / r; f.oz *= 6 / r; } }
        if (!penalty) { penalty = true; pen.reset(); msg('Touched mark - do a 360 turn', true); horn(0.25); }
      }
    }
    if (penalty && pen.update(h)) { penalty = false; msg('Penalty turn complete'); }

    if (state === 'countdown') {
      if (shared) cd = (startAt - clockNow()) / 1000; else cd -= dt;
      while (hornIdx < HORNS.length && cd <= HORNS[hornIdx]) { horn(HORNS[hornIdx] === 0 ? 1.1 : HORNS[hornIdx] <= 30 ? 0.3 : 0.6); if (HORNS[hornIdx] === 120) msg('Prep flag up'); if (HORNS[hornIdx] === 60) msg('One minute'); if (HORNS[hornIdx] === 30) msg('30 seconds'); hornIdx++; }
      if (cd <= 0) {
        state = 'racing'; raceT = -cd; legIdx = 0;
        if (isOCS(bx, bz, c.cx, c.cz, c.ux, c.uz)) { ocs = true; msg('OCS - return', true); } else msg('Start! Cross the line and head upwind');
      }
    } else if (state === 'racing') {
      if (shared) raceT = (clockNow() - startAt) / 1000; else raceT += dt;
      const l = legs[legIdx];
      if (l.type === 'start') {
        const x = crossDir(bxP, bzP, bx, bz, c.cx, c.cz, c.ux, c.uz, c.half);
        if (ocs) { if (x === -1) { ocs = false; msg('Cleared - now cross the line to start'); } }
        else if (x === 1) advance('Started - go upwind, leave the windward mark to port');
      } else if (l.type === 'mark') {
        if (l.tr.update(c.wind.x, c.wind.z, p.x, p.z)) advance(legIdx === legs.length - 2 ? 'Windward mark rounded - to the finish' : 'Windward mark rounded - run to the gate');
      } else if (l.type === 'gate') {
        const a = l.tr.update(c.g1.x, c.g1.z, p.x, p.z), b = l.tr2.update(c.g2.x, c.g2.z, p.x, p.z);
        if (a || b) advance('Gate rounded - back upwind');
      } else if (crossDir(bxP, bzP, bx, bz, c.cx, c.cz, c.ux, c.uz, c.half) === -1) {
        if (penalty) msg('Finish not counted - do your 360 turn first', true);
        else {
          state = 'finished'; finishT = raceT; const best = getBest(), nb = !best || finishT < best;
          if (nb) { try { localStorage.setItem(bestKey(), String(finishT)); } catch { /* ignore */ } }
          msg(nb ? 'Finished - new best time!' : 'Finished!'); horn(1.1);
          el.res.parentElement.style.display = ''; setT('res', `${hms(finishT)}  VMG ${(legLen / finishT * 1.943844).toFixed(1)} kn`); showBest();
          if (shared && onEvent) { onEvent({ op: 'progress', legIdx, ocs: false, penalty: false }); onEvent({ op: 'finish', ms: Math.round(finishT * 1000) }); }
        }
      }
      if (shared && state === 'racing' && onEvent && (legIdx > 0 || ocs)) { // report changes (+ a 5 s refresh in case one got rate-limited)
        const k = legIdx + ',' + ocs + ',' + penalty;
        if (k !== lastKey || t - sentT > 5) { lastKey = k; sentT = t; onEvent({ op: 'progress', legIdx, ocs, penalty }); }
      }
    }
    bxP = bx; bzP = bz;
    hudTick(dt, camera);
  }

  function hudTick(dt, camera) {
    if (!course) { setT('st', 'SETUP'); if (!shown.msg) msg('Press B to set up a race'); el.mark.style.opacity = 0; return; }
    const p = yacht.group.position;
    if (state === 'finished') { ring.visible = false; el.mark.style.opacity = 0; setT('st', finishT ? 'FINISHED' : 'RACE OVER'); setT('tm', finishT ? hms(finishT) : '--'); return; }
    updateTarget();
    const dx = tgtX - p.x, dz = tgtZ - p.z, dist = Math.hypot(dx, dz);
    const tt = performance.now() / 1000;
    // ring + screen marker
    const r = 5 + dist * 0.012, k = 0.5 + 0.5 * Math.sin(tt * 3);
    ring.visible = true; ring.scale.setScalar(r * (0.85 + 0.25 * k)); ring.material.opacity = 0.12 + 0.18 * (1 - k);
    ring.position.set(tgtF.ax, tgtF.y + 0.2, tgtF.az);
    vP.set(tgtX, tgtF.y + 4, tgtZ).project(camera);
    if (vP.z < 1 && dist > 25) {
      const x = Math.min(innerWidth - 40, Math.max(40, (vP.x * 0.5 + 0.5) * innerWidth)), y = Math.min(innerHeight - 40, Math.max(60, (-vP.y * 0.5 + 0.5) * innerHeight));
      if (Math.abs(x - markX) > 0.5 || Math.abs(y - markY) > 0.5) { markX = x; markY = y; el.mark.style.transform = `translate(${x | 0}px,${y | 0}px) translate(-50%,-100%)`; }
      el.mark.style.opacity = 1;
      const txt = dist >= 1000 ? (dist / 1000).toFixed(2) + ' km' : Math.round(dist) + ' m'; if (el.mark.textContent !== txt) el.mark.textContent = txt;
    } else el.mark.style.opacity = 0;
    hudT -= dt; if (hudT > 0) return; hudT = 0.1;
    const bearing = ((Math.atan2(dx, -dz) * 180 / Math.PI) % 360 + 360) % 360;
    if (state === 'countdown') { setT('st', 'COUNTDOWN ' + mmss(cd)); setT('tm', '-' + mmss(cd)); }
    else if (state === 'setup') { setT('st', 'SETUP - press B'); setT('tm', '--'); }
    else { setT('st', ocs ? 'RACING - OCS' : penalty ? 'RACING - PENALTY' : 'RACING'); setT('tm', hms(raceT)); }
    setT('nx', `${legs[legIdx].name}  ${Math.round(dist)} m  ${String(Math.round(bearing) % 360).padStart(3, '0')}°`);
    setT('leg', legIdx === 0 ? 'Start' : `${legIdx}/${legs.length - 1}`);
  }

  showBest();
  setup(false); // buoys visible from the start
  function distTo(li, x, z) { // distance from (x,z) to the target of leg li (gate = nearer buoy, lines = centre); Infinity if no course
    const c = course, l = legs[li]; if (!c || !l) return Infinity;
    const q = l.type === 'mark' ? c.wind : l.type === 'gate' ? (Math.hypot(c.g1.x - x, c.g1.z - z) < Math.hypot(c.g2.x - x, c.g2.z - z) ? c.g1 : c.g2) : { x: c.cx, z: c.cz };
    return Math.hypot(q.x - x, q.z - z);
  }
  return { setup, plan, apply, distTo, note: msg, update,
    set onEvent(f) { onEvent = f; }, set clockNow(f) { clockNow = f; }, get shared() { return shared; }, get serverState() { return srvState; },
    get params() { return params; }, get legCount() { return legs.length - 1; }, get state() { return state; }, get course() { return course; }, get nextType() { return legs[legIdx]?.type; }, get ocs() { return ocs; }, config: cfg };
}
