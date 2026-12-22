import * as THREE from 'three';

// Dolphin pods: one InstancedMesh (procedural body + bend in the vertex shader), a tiny splash pool and WebAudio.
//   const d = createDolphins({ scene, ocean, yacht, camera, groundHeight });
//   d.update(dt, t)  per frame;  d.start() on a user gesture;  d.setMuted(b);  d.spawn(n?) / d.dismiss(now?) for debugging.
// Everything (meshes, materials, points) is created here, once, so the main.js shader warm-up covers it.
// Local model space: nose at -Z (like the yacht), +Y up, 2.5 m long.
const MAXN = 7, G = 9.81, DEEP = -4, L = 2.5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- geometry
function buildGeometry() {
  const P = [], C = [], I = [];
  const cBack = new THREE.Color('#2a3947'), cFlank = new THREE.Color('#6c7b88'), cBelly = new THREE.Color('#d2d5d4'), cFin = new THREE.Color('#303f4c');
  // generic (nu+1) x nv(+1) grid; wrap = last column joins the first (closed ring)
  function grid(nu, nv, wrap, f) {
    const base = P.length / 3, cols = wrap ? nv : nv + 1, V = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i <= nu; i++) for (let j = 0; j < cols; j++) { f(i / nu, j / nv, V, col); P.push(V.x, V.y, V.z); C.push(col.r, col.g, col.b); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const j1 = wrap ? (j + 1) % nv : j + 1, a = base + i * cols + j, b = base + i * cols + j1, c = base + (i + 1) * cols + j, d = base + (i + 1) * cols + j1;
      I.push(a, c, b, b, c, d);
    }
  }
  // body: Catmull-Rom through (width, height, centre y) stations along the length
  const S = [0, .02, .06, .10, .15, .22, .32, .45, .58, .70, .80, .89, .96, 1];
  const W = [0, .022, .035, .05, .10, .16, .20, .205, .18, .14, .095, .06, .04, .015];
  const H = [0, .02, .03, .055, .13, .19, .225, .23, .20, .155, .11, .075, .06, .03];
  const Y = [-.05, -.05, -.05, -.03, -.02, 0, 0, 0, 0, 0, .01, .02, .03, .03];
  const cv = (k) => new THREE.CatmullRomCurve3(S.map((s, i) => new THREE.Vector3(s, [W, H, Y][k][i], 0)), false, 'catmullrom', 0.5);
  const cW = cv(0), cH = cv(1), cY = cv(2), pt = new THREE.Vector3();
  grid(72, 18, true, (u, v, V, col) => {
    const s = cW.getPoint(u, pt).x, w = Math.max(0, pt.y), h = Math.max(0, cH.getPoint(u, pt).y), yc = cY.getPoint(u, pt).y, th = v * Math.PI * 2, ny = Math.cos(th);
    V.set(w * Math.sin(th), yc + h * ny, (s - 0.5) * L);
    col.copy(cBelly).lerp(cFlank, smooth(-0.7, 0.3, ny)).lerp(cBack, smooth(0.25, 0.85, ny));
  });
  const fin = (col) => col.copy(cFin);
  // dorsal fin: swept-back curved blade, two lens-shaped sheets
  for (const sd of [-1, 1]) grid(10, 5, false, (u, v, V, col) => {
    const lead = -0.30 + 0.30 * Math.pow(u, 1.8), chord = 0.42 * Math.pow(1 - u, 0.8);
    V.set(sd * 0.024 * (1 - 0.6 * u) * Math.pow(Math.sin(Math.PI * v), 0.7), 0.19 + 0.28 * u, lead + chord * v); fin(col);
  });
  // pectoral flippers
  for (const sd of [-1, 1]) for (const ys of [-1, 1]) grid(8, 4, false, (u, v, V, col) => {
    const chord = 0.2 * Math.pow(1 - u, 0.6);
    V.set(sd * (0.15 + 0.36 * u), -0.10 - 0.17 * u + ys * 0.013 * Math.sin(Math.PI * v), -0.55 + 0.24 * u + chord * v); fin(col);
  });
  // tail flukes (horizontal)
  for (const ys of [-1, 1]) grid(16, 5, false, (u, v, V, col) => {
    const a = 2 * u - 1, aa = Math.abs(a), chord = 0.17 * Math.sqrt(Math.max(0, 1 - a * a)) * (0.5 + 0.8 * aa);
    V.set(a * 0.34, 0.03 + ys * 0.012 * (1 - 0.5 * aa) * Math.sin(Math.PI * v), 1.10 + 0.20 * Math.pow(aa, 1.4) + chord * v); fin(col);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I); g.computeVertexNormals();
  return g;
}

function makeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 1.2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aBend;')   // x = tail-beat phase, y = amplitude (m)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float zn = clamp((position.z + ${(L / 2).toFixed(2)}) / ${L.toFixed(2)}, 0.0, 1.0);
  transformed.y += aBend.y * zn * zn * sin(aBend.x - 4.0 * zn); }`);
  };
  m.customProgramCacheKey = () => 'dolphin-bend';
  return m;
}

// ---------------------------------------------------------------- module
export function createDolphins({ scene, ocean, yacht, camera, groundHeight }) {
  const mesh = new THREE.InstancedMesh(buildGeometry(), makeMaterial(), MAXN);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.visible = false; mesh.count = 0; mesh.name = 'dolphins';
  const bend = new Float32Array(MAXN * 2), bendA = new THREE.InstancedBufferAttribute(bend, 2).setUsage(THREE.DynamicDrawUsage);
  mesh.geometry.setAttribute('aBend', bendA);
  scene.add(mesh);

  // ---- splash / blow particles (own tiny pool; the shared spray has no public emit) ----
  const NP = 160, pp = new Float32Array(NP * 3).fill(-1e4), pv = new Float32Array(NP * 3), pAge = new Float32Array(NP).fill(9), pTtl = new Float32Array(NP).fill(1), pY0 = new Float32Array(NP);
  const pg = new THREE.BufferGeometry(); const pA = new THREE.BufferAttribute(pp, 3).setUsage(THREE.DynamicDrawUsage); pg.setAttribute('position', pA);
  const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ map: tex, size: 0.32, sizeAttenuation: true, transparent: true, opacity: 0.75, depthWrite: false, color: 0xffffff }));
  pts.frustumCulled = false; pts.visible = false; pts.renderOrder = 3; pts.name = 'dolphinSplash';
  scene.add(pts);
  let pCur = 0, pLive = 0;
  function emit(x, y, z, vx, vy, vz, ttl) {
    const i = pCur; pCur = (pCur + 1) % NP;
    pp[i * 3] = x; pp[i * 3 + 1] = y; pp[i * 3 + 2] = z; pv[i * 3] = vx; pv[i * 3 + 1] = vy; pv[i * 3 + 2] = vz; pAge[i] = 0; pTtl[i] = ttl; pY0[i] = y; pLive = NP; pts.visible = true;
  }
  function splash(x, y, z, k, vx, vz) {                       // k 0..1 strength
    const n = 8 + Math.floor(22 * k);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = rnd(0.3, 1.8) * (0.6 + k); emit(x + Math.cos(a) * 0.3, y, z + Math.sin(a) * 0.3, vx * 0.4 + Math.cos(a) * r, rnd(1.5, 4.5) * (0.6 + k), vz * 0.4 + Math.sin(a) * r, rnd(0.6, 1.3)); }
    sndSplash(x, y, z, k);
  }
  function stepParticles(dt) {
    let live = 0;
    for (let i = 0; i < NP; i++) {
      if (pAge[i] >= pTtl[i]) continue;
      pAge[i] += dt; const j = i * 3; pv[j + 1] -= G * dt;
      pp[j] += pv[j] * dt; pp[j + 1] += pv[j + 1] * dt; pp[j + 2] += pv[j + 2] * dt;
      if (pAge[i] >= pTtl[i] || (pv[j + 1] < 0 && pp[j + 1] < pY0[i] - 0.1)) { pAge[i] = pTtl[i]; pp[j + 1] = -1e4; } else live++;
    }
    pA.needsUpdate = true; pLive = live; if (!live) pts.visible = false;
  }

  // ---- sound (own AudioContext, started on first gesture) ----
  let ctx = null, master = null, noiseB = null, clickB = null, muted = false;
  const MASTER = 0.5, _fwd = new THREE.Vector3();
  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : MASTER; master.connect(ctx.destination);
    noiseB = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); let d = noiseB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    clickB = ctx.createBuffer(1, 400, ctx.sampleRate); d = clickB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 40) * (i & 1 ? 1 : 0.5);
  }
  function setMuted(b) { muted = !!b; if (master) master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.05); }
  const audible = (x, z) => ctx && !muted && ctx.state === 'running' && Math.hypot(x - camera.position.x, z - camera.position.z) < 300;
  function panner(x, y, z) {
    const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 8; p.rolloffFactor = 1.3;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    p.connect(master); return p;
  }
  function noiseSrc(p, type, f0, f1, peak, dec, t0) {
    const s = ctx.createBufferSource(); s.buffer = noiseB; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = 0.7;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dec * 2);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + 0.012); g.gain.setTargetAtTime(0, t0 + 0.02, dec);
    s.connect(f); f.connect(g); g.connect(p); s.start(t0, Math.random() * 0.5, dec * 6);
  }
  function sndSplash(x, y, z, k) { if (!audible(x, z)) return; noiseSrc(panner(x, y, z), 'bandpass', 3200, 600, 0.25 * k + 0.05, 0.12 + 0.12 * k, ctx.currentTime); }
  function sndPuff(x, y, z) { if (!audible(x, z)) return; noiseSrc(panner(x, y, z), 'bandpass', 2500, 1200, 0.09, 0.07, ctx.currentTime); }
  function sndWhistle(x, y, z) {
    if (!audible(x, z)) return; const p = panner(x, y, z); let t0 = ctx.currentTime + 0.02;
    for (let r = 1 + Math.floor(Math.random() * 3); r > 0; r--) {
      const dur = rnd(0.3, 0.9), f0 = rnd(2800, 5500), up = Math.random() < 0.7;
      for (const [mul, peak] of [[1, 0.05], [2, 0.012]]) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
        o.frequency.setValueAtTime(f0 * mul, t0); o.frequency.exponentialRampToValueAtTime(f0 * mul * (up ? rnd(1.4, 2.0) : rnd(0.55, 0.8)), t0 + dur * 0.65);
        o.frequency.exponentialRampToValueAtTime(f0 * mul * rnd(0.8, 1.3), t0 + dur);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + 0.06); g.gain.linearRampToValueAtTime(0, t0 + dur);
        o.connect(g); g.connect(p); o.start(t0); o.stop(t0 + dur + 0.05);
      }
      t0 += dur + rnd(0.1, 0.3);
    }
  }
  function sndClicks(x, y, z) {
    if (!audible(x, z)) return; const p = panner(x, y, z); let t = ctx.currentTime + 0.02, iv = rnd(0.05, 0.09);
    for (let n = Math.floor(rnd(10, 26)); n > 0; n--) {
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = clickB; s.playbackRate.value = rnd(0.8, 1.4); g.gain.value = rnd(0.08, 0.16);
      s.connect(g); g.connect(p); s.start(t); t += iv; iv = Math.max(0.012, iv * 0.92);
    }
  }

  // ---- dolphins ----
  const D = Array.from({ length: MAXN }, () => ({}));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Pv = new THREE.Vector3(), Sv = new THREE.Vector3();
  let state = 'idle', n = 0, nextPod = rnd(120, 300), podT = 0, escortEnd = 0, leaveT = 0, soundT = 5;

  function spawn(count) {
    if (state !== 'idle') return false;
    const B = yacht.group.position; let sx = 0, sz = 0, ok = false;
    for (let k = 0; k < 40 && !ok; k++) {
      const a = Math.random() * 6.283, r = rnd(150, 400); sx = B.x + Math.sin(a) * r; sz = B.z - Math.cos(a) * r;
      ok = groundHeight(sx, sz) < -8 && groundHeight((sx + B.x) / 2, (sz + B.z) / 2) < DEEP;
    }
    if (!ok) { nextPod = 15; return false; }
    n = clamp(count || 3 + Math.floor(Math.random() * 5), 1, MAXN);
    const toB = Math.atan2(B.x - sx, -(B.z - sz)), t = yacht.simT || 0;
    for (let i = 0; i < n; i++) {
      const d = D[i];
      d.x = sx + rnd(-7, 7); d.z = sz + rnd(-7, 7); if (groundHeight(d.x, d.z) > -6) { d.x = sx; d.z = sz; }
      d.vx = Math.sin(toB) * 8; d.vz = -Math.cos(toB) * 8; d.h = toB; d.pitch = 0; d.vyS = 0; d.y = ocean.getHeight(d.x, d.z, t) - 0.5; d.yP = d.y;
      d.scale = rnd(0.8, 1.1); d.ph = rnd(0, 6.28); d.ph2 = rnd(0, 6.28); d.ph3 = rnd(0, 6.28); d.bph = rnd(0, 6.28);
      d.side = Math.random() < 0.5 ? -1 : 1; d.s0 = rnd(0.8, 2.8);
      d.bow = Math.random() < 0.6; d.f0 = d.bow ? rnd(-1, 2.5) : rnd(-0.3, 0.3);   // bow-rider (m ahead of stem) or alongside (fraction of LOA)
      d.divePh = rnd(0, 6.28); d.diveRate = rnd(0.5, 0.85); d.diveAmp = rnd(0.4, 1); d.puffed = false; d.recov = 0;
      d.air = false; d.arcT = 0; d.v0 = 0; d.nextArc = rnd(2, 9); d.roll = 0;
      d.lx = 0; d.lz = 0; d.shallow = false;
    }
    mesh.visible = true; mesh.count = n; state = 'approach'; podT = 0; soundT = rnd(3, 6);
    return true;
  }
  function dismiss(now) {
    if (state === 'idle') return;
    if (now) { endPod(); return; }
    if (state !== 'leave') beginLeave();
  }
  function beginLeave() {
    state = 'leave'; leaveT = 0; const a = Math.random() * 6.283;
    for (let i = 0; i < n; i++) { const b = a + rnd(-0.5, 0.5); D[i].lx = Math.sin(b); D[i].lz = -Math.cos(b); }
  }
  function endPod() { state = 'idle'; n = 0; mesh.count = 0; mesh.visible = false; nextPod = rnd(120, 300); }

  function update(dt, t) {
    if (!(dt > 0)) return;
    if (pLive) stepParticles(dt);
    if (state === 'idle') { nextPod -= dt; if (nextPod <= 0) spawn(); return; }
    podT += dt;
    const B = yacht.group.position, T = yacht.telemetry, hd = T.heading || 0, bs = Math.hypot(yacht.vel.x, yacht.vel.z), LOA = yacht.dims.loa, hw = yacht.dims.beam / 2;
    const fx = Math.sin(hd), fz = -Math.cos(hd), rx = Math.cos(hd), rz = Math.sin(hd), slow = 1 - smooth(1.5, 5, bs);
    let minD = 1e9;
    for (let i = 0; i < n; i++) {
      const d = D[i];
      // ---- horizontal: chase a slot at the bow / beam (relative to the boat) on top of the boat's velocity ----
      let dx, dz, rel;
      if (state === 'leave') { dx = d.lx; dz = d.lz; rel = 9; }
      else {
        const f = (d.bow ? LOA * 0.5 : 0) + d.f0 * (d.bow ? 1 : LOA) + (1 + LOA * 0.04) * Math.sin(t * 0.37 + d.ph) + slow * (8 + LOA * 0.5) * (0.5 + 0.5 * Math.sin(t * 0.2 + d.ph2));
        const s = d.side * (hw + d.s0 + 0.5 * Math.sin(t * 0.5 + d.ph3) + slow * 4);
        const ex = B.x + fx * f + rx * s - d.x, ez = B.z + fz * f + rz * s - d.z, dist = Math.hypot(ex, ez) || 1;
        rel = Math.min(dist * 0.6, state === 'approach' ? 10 : 7); dx = ex / dist; dz = ez / dist;
      }
      let vx = dx * rel + (state === 'leave' ? 0 : yacht.vel.x), vz = dz * rel + (state === 'leave' ? 0 : yacht.vel.z);
      let sp = Math.hypot(vx, vz);
      if (sp > 12.5) { vx *= 12.5 / sp; vz *= 12.5 / sp; sp = 12.5; } else if (sp < 1.5) { vx += Math.sin(d.h) * 1.5; vz -= Math.cos(d.h) * 1.5; }
      // ---- land: look ahead, steer down the seabed gradient when shallower than 4 m ----
      const look = Math.max(10, sp * 3), lx = d.x + Math.sin(d.h) * look, lz = d.z - Math.cos(d.h) * look;
      if (groundHeight(lx, lz) > DEEP || groundHeight(d.x, d.z) > DEEP) {
        const gx = groundHeight(lx + 10, lz) - groundHeight(lx - 10, lz), gz = groundHeight(lx, lz + 10) - groundHeight(lx, lz - 10), gl = Math.hypot(gx, gz) || 1;
        vx = vx * 0.2 - gx / gl * 7; vz = vz * 0.2 - gz / gl * 7;
      }
      const k = 1 - Math.exp(-1.8 * dt);
      d.vx += (vx - d.vx) * k; d.vz += (vz - d.vz) * k;
      d.x += d.vx * dt; d.z += d.vz * dt;
      const v = Math.hypot(d.vx, d.vz);
      if (v > 0.3) d.h += wrapPi(Math.atan2(d.vx, -d.vz) - d.h) * (1 - Math.exp(-4 * dt));
      const dB = Math.hypot(d.x - B.x, d.z - B.z); if (dB < minD) minD = dB;

      // ---- vertical: ride the wave surface, dive/surface cycle, porpoise arcs ----
      const wh = ocean.getHeight(d.x, d.z, t);
      d.bph += dt * (5 + 1.6 * Math.min(v, 10)) * (d.air ? 0.5 : 1);
      if (d.air) {
        d.arcT += dt; const vy = d.v0 - G * d.arcT, yr = d.v0 * d.arcT - 0.5 * G * d.arcT * d.arcT;
        d.y = wh - 0.25 + yr; d.pitch = clamp(Math.atan2(vy, Math.max(v, 3)), -1.2, 1.2); d.vyS = vy;
        if (d.arcT > 0.15 && yr < 0) { d.air = false; d.recov = 1.5; d.nextArc = d.leap ? rnd(7, 16) : rnd(2.5, 7); splash(d.x, wh, d.z, d.leap ? 1 : 0.5, d.vx, d.vz); }
      } else {
        d.divePh += dt * d.diveRate;
        const dive = 0.5 + 0.5 * Math.sin(d.divePh); d.recov = Math.max(0, d.recov - dt);
        const ty = wh - 0.1 - 0.65 * dive * dive * d.diveAmp - 0.7 * Math.min(1, d.recov);
        d.y += (ty - d.y) * (1 - Math.exp(-7 * dt));
        if (dive < 0.08 && !d.puffed) { d.puffed = true; if (Math.random() < 0.5) { const c = Math.cos(d.h), s = Math.sin(d.h); const bx = d.x + s * 0.75 * d.scale, bz = d.z - c * 0.75 * d.scale;  // blowhole ~0.5 m behind the nose
          for (let q = 0; q < 7; q++) emit(bx, d.y + 0.23 * d.scale, bz, rnd(-0.4, 0.4) + d.vx * 0.5, rnd(1.5, 3), rnd(-0.4, 0.4) + d.vz * 0.5, rnd(0.35, 0.7)); sndPuff(bx, d.y, bz); } }
        else if (dive > 0.4) d.puffed = false;
        const vy = (d.y - d.yP) / dt; d.vyS += (vy - d.vyS) * (1 - Math.exp(-6 * dt));
        d.pitch += (clamp(Math.atan2(d.vyS, Math.max(v, 2)), -0.8, 0.8) - d.pitch) * (1 - Math.exp(-5 * dt));
        d.nextArc -= dt;
        if (d.nextArc <= 0 && state !== 'leave' || d.nextArc <= -6) {
          d.leap = Math.random() < 0.3;
          const H = d.leap ? Math.min(3.5, 1.2 + 1.3 * Math.random() + 0.12 * v) : 0.35 + 0.55 * Math.random() + 0.04 * v;
          d.v0 = Math.sqrt(2 * G * H); d.air = true; d.arcT = 0; d.y = wh - 0.25; d.nextArc = 9;
          splash(d.x, wh, d.z, d.leap ? 0.8 : 0.4, d.vx, d.vz);
        }
      }
      d.yP = d.y;

      // ---- instance transform ----
      d.roll = 0.1 * Math.sin(t * 0.7 + d.ph);
      Pv.set(d.x, d.y, d.z); E.set(d.pitch, -d.h, d.roll); Q.setFromEuler(E); Sv.setScalar(d.scale);
      mesh.setMatrixAt(i, M.compose(Pv, Q, Sv));
      bend[i * 2] = d.bph; bend[i * 2 + 1] = (d.air ? 0.1 : 0.12 + 0.02 * Math.min(v, 10)) * d.scale;
    }
    mesh.instanceMatrix.needsUpdate = true; bendA.needsUpdate = true;

    // ---- pod lifecycle ----
    if (state === 'approach') { if (minD < 25) { state = 'escort'; escortEnd = podT + rnd(45, 90); } else if (podT > 150) beginLeave(); }
    else if (state === 'escort') { if (podT > escortEnd) beginLeave(); }
    else { leaveT += dt; if (leaveT > 45 || minD > 320) endPod(); }
    if (ctx && state !== 'idle') {   // listener follows the camera
      const l = ctx.listener; camera.getWorldDirection(_fwd);
      if (l.positionX) { l.positionX.value = camera.position.x; l.positionY.value = camera.position.y; l.positionZ.value = camera.position.z; l.forwardX.value = _fwd.x; l.forwardY.value = _fwd.y; l.forwardZ.value = _fwd.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
    }
    if (state === 'escort' && (soundT -= dt) <= 0) {
      soundT = rnd(3, 9); const d = D[Math.floor(Math.random() * n)];
      if (Math.random() < 0.5) sndWhistle(d.x, d.y, d.z); else sndClicks(d.x, d.y, d.z);
    }
  }
  return { update, spawn, dismiss, start, setMuted, mesh, get state() { return state; }, get count() { return n; }, get list() { return D.slice(0, n); } };
}
