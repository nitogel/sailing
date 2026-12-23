import * as THREE from 'three';
import * as audio from './audio.js';

// Dolphin pods: one InstancedMesh (procedural body + bend in the vertex shader), the water they throw (spray.js, foam in water.js) and their voices.
//   const d = createDolphins({ scene, ocean, yacht, spray, groundHeight });
//   d.update(dt, t)  per frame;  d.start() on a user gesture;  d.setMuted(b);  d.spawn(n?) / d.dismiss(now?) for debugging.
// Everything (meshes, materials) is created here, once, so the main.js shader warm-up covers it.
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
export function createDolphins({ scene, ocean, yacht, spray, groundHeight }) {
  const mesh = new THREE.InstancedMesh(buildGeometry(), makeMaterial(), MAXN);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.visible = false; mesh.count = 0; mesh.name = 'dolphins';
  const bend = new Float32Array(MAXN * 2), bendA = new THREE.InstancedBufferAttribute(bend, 2).setUsage(THREE.DynamicDrawUsage);
  mesh.geometry.setAttribute('aBend', bendA);
  scene.add(mesh);

  // ---- water: drops and torn sheets of the shared spray, and foam left on the sea (ocean.splash) ----
  // n bits of water thrown from a ring around (x, z), wid across the track: up / out in m/s, fwd = the share of the dolphin's own speed they keep; big = size of the sheets (0: drops only).
  // Thrown water comes in fingers: a dozen drops share one direction and string out along it, fine at the tip, with a thin torn sheet at the root.
  function toss(d, x, y, z, n, up, out, fwd, wid, big = 1) {
    const s = Math.sin(d.h), c = Math.cos(d.h); let ox = 0, oz = 0, u = 0, o = 0;
    n = Math.floor(n * spray.rate + Math.random());
    for (let i = 0; i < n; i++) {
      if (i % 12 === 0) { const a = Math.random() * 6.283, lat = Math.sin(a), along = 0.6 * Math.cos(a); ox = c * lat + s * along; oz = s * lat - c * along; u = up * (0.3 + 0.7 * Math.random() ** 1.4); o = out * rnd(0.4, 1); }
      const sheet = big > 0 && Math.random() < 0.07, q = sheet ? rnd(0.3, 0.75) : rnd(0.25, 1.05), f = fwd * rnd(0.85, 1.1), j = 0.09 * u, w = wid + rnd(-0.06, 0.06);
      spray.emit(x + ox * w, y + rnd(0, 0.06), z + oz * w, d.vx * f + ox * o * q + rnd(-j, j), u * q, d.vz * f + oz * o * q + rnd(-j, j),
        sheet ? rnd(0.25, 0.6) * big : (0.005 + 0.024 * Math.random() ** 3) * (1.3 - 0.5 * q), sheet ? rnd(0.35, 0.75) : rnd(0.6, 1.6), sheet ? rnd(0.2, 0.42) : rnd(0.55, 0.95), sheet);
    }
  }
  // Water comes off where the body cuts the surface, for as long as it does: dragged up with it on the way out, pushed aside on the way in.
  function water(d, wh, v, t, dt) {
    const k = d.leap ? 1 : 0.55, sp = Math.sin(d.pitch), half = L / 2 * d.scale, vy = d.vyS;
    const s = Math.abs(sp) > 0.12 ? (wh - d.y) / sp : 0, u = s / half;               // where along the body, -1 tail .. 1 nose
    if (Math.abs(vy) > 1.4 && Math.abs(u) < 1 && Math.abs(wh - d.y) < half) {
      const x = d.x + Math.sin(d.h) * Math.cos(d.pitch) * s, z = d.z - Math.cos(d.h) * Math.cos(d.pitch) * s, h = ocean.getHeight(x, z, t), girth = Math.sqrt(1 - u * u);
      toss(d, x, h, z, dt * (vy > 0 ? 1000 : 450) * k * girth * Math.min(1, Math.abs(vy) / 5), vy > 0 ? 0.75 * vy : 0.55 * -vy, vy > 0 ? 0.9 : 2.2 * k + 0.4, vy > 0 ? 0.6 : 0.35, 0.22 * d.scale, k);
      ocean.splash(x, z, 0.75, 0.7 * k * girth);
    } else if (d.air && vy > -1 && Math.random() < dt * 90 * k * Math.exp(-3 * d.arcT)) {   // streaming off the flukes in the air
      const x = d.x - Math.sin(d.h) * Math.cos(d.pitch) * half, z = d.z + Math.cos(d.h) * Math.cos(d.pitch) * half;
      toss(d, x, d.y - sp * half, z, 3, 0.4, 0.4, 0.75, 0.25 * d.scale, 0.5);
    } else if (!d.air && d.y + 0.2 * d.scale > wh && v > 3) {                          // a fast back slicing through: a thin veil off the forehead
      const x = d.x + Math.sin(d.h) * 0.6 * d.scale, z = d.z - Math.cos(d.h) * 0.6 * d.scale;
      toss(d, x, ocean.getHeight(x, z, t), z, dt * 160 * smooth(3, 9, v), 0.12 * v + 0.4, 0.9, 0.55, 0.16 * d.scale, 0);
      ocean.splash(d.x, d.z, 0.6, 0.35 * smooth(3, 9, v));
    }
    if (d.hole < 0.8) {   // it has fallen through: the shoulders throw a crown aside, the hole behind it closes and shoots up a jet, the foam boils outward
      const a = d.hole; d.hole += dt; const y = ocean.getHeight(d.hx, d.hz, t);
      if (a < 0.15) toss(d, d.hx + d.vx * a * 0.5, y, d.hz + d.vz * a * 0.5, dt * 1900 * k, 5 * k, 3.4 * k, 0.35, 0.3 * d.scale, 1.1 * k);
      if (a > 0.14 && a < 0.32) toss(d, d.hx, y, d.hz, dt * 1000 * k, 5.6 * k, 0.55, 0.12, 0.15, 0.9 * k);
      ocean.splash(d.hx, d.hz, (0.7 + 1.3 * a) * (0.6 + 0.4 * k), k ** 0.5);
    }
  }

  // ---- sound ----
  // no whistles or clicks: those are under water. k 0..1: a leap lands much louder, and a little deeper, than a back slips in
  const sndSplash = (x, y, z, k) => audio.shot('splash', 'water', { pos: { x, y, z }, ref: 9, gain: 3 * k ** 1.3, rate: 1.1 - 0.2 * k });
  const sndPuff = (x, y, z) => audio.shot('puff', 'water', { pos: { x, y, z }, ref: 8, gain: 0.45 });

  // ---- dolphins ----
  const D = Array.from({ length: MAXN }, () => ({}));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Pv = new THREE.Vector3(), Sv = new THREE.Vector3();
  let state = 'idle', n = 0, nextPod = rnd(120, 300), podT = 0, escortEnd = 0, leaveT = 0;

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
      d.air = false; d.arcT = 0; d.v0 = 0; d.nextArc = rnd(2, 9); d.roll = 0; d.leap = false; d.hole = 9; d.blow = 0;
      d.lx = 0; d.lz = 0; d.shallow = false;
    }
    mesh.visible = true; mesh.count = n; state = 'approach'; podT = 0;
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
        if (d.arcT > 0.15 && yr < 0) { d.air = false; d.recov = 1.5; d.nextArc = d.leap ? rnd(7, 16) : rnd(2.5, 7); d.hole = 0; d.hx = d.x; d.hz = d.z; sndSplash(d.x, wh, d.z, d.leap ? 1 : 0.5); }
      } else {
        d.divePh += dt * d.diveRate;
        const dive = 0.5 + 0.5 * Math.sin(d.divePh); d.recov = Math.max(0, d.recov - dt);
        const ty = wh - 0.1 - 0.65 * dive * dive * d.diveAmp - 0.7 * Math.min(1, d.recov);
        d.y += (ty - d.y) * (1 - Math.exp(-7 * dt));
        if (dive < 0.08 && !d.puffed) { d.puffed = true; if (Math.random() < 0.5) { d.blow = 0.22; sndPuff(d.x, d.y, d.z); } }
        else if (dive > 0.4) d.puffed = false;
        const vy = (d.y - d.yP) / dt; d.vyS += (vy - d.vyS) * (1 - Math.exp(-6 * dt));
        d.pitch += (clamp(Math.atan2(d.vyS, Math.max(v, 2)), -0.8, 0.8) - d.pitch) * (1 - Math.exp(-5 * dt));
        d.nextArc -= dt;
        if (d.nextArc <= 0 && state !== 'leave' || d.nextArc <= -6) {
          d.leap = Math.random() < 0.3;
          const H = d.leap ? Math.min(3.5, 1.2 + 1.3 * Math.random() + 0.12 * v) : 0.35 + 0.55 * Math.random() + 0.04 * v;
          d.v0 = Math.sqrt(2 * G * H); d.air = true; d.arcT = 0; d.y = wh - 0.25; d.nextArc = 9;
          sndSplash(d.x, wh, d.z, d.leap ? 0.4 : 0.2);   // it leaves the water far quieter than it falls back
        }
      }
      if (d.blow > 0) {                                        // the breath: a quick bushy jet of fine mist from the blowhole, ~0.5 m behind the nose
        d.blow -= dt; const bx = d.x + Math.sin(d.h) * 0.75 * d.scale, bz = d.z - Math.cos(d.h) * 0.75 * d.scale;
        for (let q = Math.floor(dt * 900 * spray.rate + Math.random()); q > 0; q--) { const u = 4.4 * Math.random() ** 0.6;
          spray.emit(bx, d.y + 0.23 * d.scale, bz, d.vx * 0.7 + rnd(-0.16, 0.16) * u, u, d.vz * 0.7 + rnd(-0.16, 0.16) * u, rnd(0.002, 0.007), rnd(0.3, 0.9), rnd(0.4, 0.8), false); }
      }
      water(d, wh, v, t, dt);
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
  }
  return { update, spawn, dismiss, mesh, get state() { return state; }, get count() { return n; }, get list() { return D.slice(0, n); } };
}
