// remote.js - lightweight models of other players' yachts, driven by net.peers snapshots.
// createRemotes(scene, ocean, net) -> { update(dt, t, camera), pos(id) -> Vector3|null (cockpit, world), list() -> [{id,name,boat,x,z,heading}] }
// State keys (see main.js sendState): x z h hl p v | mt mf ma (main theta/flap/alpha) jt jf ja | st sf sa (spin) | mh (mainH) jF sF
// Rig numbers below are copied from yacht.js C0 (sloop) / ENDEAVOUR (keep in sync if the boats change); paint colours come from yacht.js LOOKS.
// Per boat: ~14 draw calls (hull x5 materials, trim, dark, foil, mast+rig, boom, 3 sails, label). Only the sail grids are per-peer.
import * as THREE from 'three';
import { nameMaterial, sailCloth, sailOff, SAIL_REST, teakTexture, mergeGeos, LOOKS } from './yacht.js';
import { createNavLights } from './navlights.js';
import { crewStatic } from './crew.js';

const SLOOP = {
  loa: 10, z0: -4.75, z1: 4.85, B: 1.62, bowP: 1.9, sB: 0.62, fb: 0.95, shB: 0.24, shS: 0.03, yb0: -0.5,
  hull: 0xf5f5f1, deck: 0xd9c9a3, mastZ: -0.6, mastTop: 14.4, mastR: 0.1, boomY: 1.95, boomLen: 4.2, boomOff: 2.15, boomR: 0.055,
  mainLuff0: 2.1, mainLuffH: 11.8, mainFoot: 4.15, roach: 0.5, jy0: 1.35, jdy: 10.4, jz0: -4.7, jdz: 3.95, jfoot: 3.85, jroach: 0.1,
  tack: [0, 1.2, -5.8], head: [0, 12.6, -0.8], bulge: 1, chord: 7.4, sail: 0xf6f1e6, spin: [[0.85, 0.1, 0.12], [0.96, 0.95, 0.92]], cockpitZ: 3, label: 15,
  // paint / deck / rig / appendage tables
  cv: [0.2, 0.12], rail: 0.09, sole: 0.45, cp: [1.8, 4.3], crownK: 0.04, hk: 1, cable: 0.014, ll: 0.62, spr: [5.5, 9.5], sw: 0.85, stayF: -4.8, stayA: 4.8,
  roof: { z0: -2.9, z1: 0.9, H: 0.5, w: 1.0, wedge: 0.42, ports: [[-2.0, -1.45], [-1.3, -0.75], [-0.6, -0.05]] }, winch: true,
  keel: [[-1.75, -0.1], [0.35, -0.1], [-0.15, -1.85], [-1.1, -1.85]], kt: 0.11, bulb: [0.2, 4.5, -1.95, -0.62],
  win: [[-2.3, -1.3, 0.43, 0.075], [-0.95, 0.05, 0.43, 0.075], [0.4, 1.4, 0.43, 0.075]], rudder: [[4.33, -0.09], [4.83, -0.09], [4.72, -1.25], [4.36, -1.25]], rt: 0.1, twin: 0, k: 1, panel: 1.2, panelS: 1.1,
};
const ENDEAVOUR = {
  loa: 39.6, z0: -19.8, z1: 19.4, B: 3.0, bowP: 1.6, sB: 0.5, fb: 1.22, shB: 0.55, shS: 0.12, yb0: -1.45,
  hull: 0x0c1a3a, deck: 0xc9b58a, mastZ: -2.6, mastTop: 51, mastR: 0.35, boomY: 3, boomLen: 20, boomOff: 10.05, boomR: 0.18,
  mainLuff0: 3.2, mainLuffH: 45.5, mainFoot: 19.5, roach: 1.0, jy0: 2.2, jdy: 34.3, jz0: -18.6, jdz: 15.7, jfoot: 8.2, jroach: 0.6, jrise: 4.5, stayTop: 36.8,
  tack: [0, 2, -24], head: [0, 47.5, -3.5], bulge: 4, chord: 29, sail: 0xf1ead6, spin: [[0.93, 0.89, 0.78], [0.80, 0.68, 0.40]], cockpitZ: 12, label: 52,
  classicWheel: true, cv: [0.62, 0.5], rail: 0.22, sole: 0.5, cp: [9.5, 16.5], crownK: 0.04, hk: 2, cable: 0.035, ll: 0.75, spr: [15, 27, 38], sw: 3.2, stayF: -18.6, stayA: 19.4,
  roof: { z0: 1.5, z1: 8.3, H: 0.6, w: 1.7, wedge: 0.8, ports: [], flush: true, sky: [[-9.0, 1.0, 1.0, 0.3], [1.4, 1.4, 2.6, 0.4], [6.4, 2.0, 3.4, 0.45], [9.8, 0.9, 0.9, 0.3]] }, winch: false,
  stay: { y0: 2.4, dy: 25, z0: -13.2, dz: 10.2, foot: 9.6, roach: 0.4 },   // 1934 cutter rig (mirrors yacht.js), no lifelines
  keel: [[-13, -0.7], [-5.5, -4.35], [0, -4.2], [3.5, -3.8], [8, -1.9], [9.5, -0.7]], kt: 0.3, bulb: null,
  rudder: [[14.1, 0.6], [16.5, 0.6], [15.9, -3.2], [14.4, -3.2]], rt: 0.2, twin: 0, k: 3, panel: 1.7, panelS: 1.7,
};
// Hanse 460 (numbers mirror yacht.js HANSE460): swept shrouds, no backstay (stayA null), twin rudders at +-twin
const HANSE = {
  loa: 14, z0: -6.9, z1: 6.85, B: 2.24, bowP: 1.7, sB: 0.58, fb: 1.2, shB: 0.22, shS: 0.04, yb0: -0.55,
  hull: 0xf4f4f0, deck: 0xb9a37a, mastZ: -1.0, mastTop: 21, mastR: 0.13, boomY: 3.0, boomLen: 6.1, boomOff: 3.0, boomR: 0.08,
  mainLuff0: 3.15, mainLuffH: 17, mainFoot: 5.9, roach: 1.4, jy0: 1.6, jdy: 17, jz0: -6.0, jdz: 4.5, jfoot: 4.9, jroach: 0.2,
  tack: [0, 1.55, -8.5], head: [0, 19.8, -1.6], bulge: 1.6, chord: 11.4, sail: 0xf2efe6, spin: [[0.1, 0.33, 0.62], [0.95, 0.95, 0.92]], cockpitZ: 4.4, label: 22,
  cv: [0.28, 0.2], rail: 0.1, sole: 0.55, cp: [1.45, 5.85], crownK: 0.04, hk: 1.35, cable: 0.016, ll: 0.68, spr: [7.4, 13.4], sw: 1.15, stayF: -6.1, stayA: null,
  roof: { z0: -4.2, z1: 1.45, H: 0.45, w: 1.35, wedge: 0.55, ports: [[-3.3, -1.95], [-1.75, -0.3], [-0.1, 1.0]] }, winch: false,
  keel: [[-2.6, -0.45], [-1.9, -2.15], [-1.05, -2.15], [-0.7, -0.45]], kt: 0.17, bulb: [0.19, 6.3, -2.0, -1.3],
  win: [[-4.1, -2.5, 0.56, 0.1], [-1.3, 1.5, 0.56, 0.1], [2.6, 3.8, 0.54, 0.09]], rudder: [[6.1, -0.2], [6.75, -0.2], [6.6, -1.45], [6.2, -1.45]], rt: 0.09, twin: 0.92, k: 1.35, panel: 1.5, panelS: 1.4,
};
const BOATS = { sloop: SLOOP, endeavour: ENDEAVOUR, hanse460: HANSE };
const DELAY = 0.15, TIMEOUT = 10, MAIN_NU = 6, MAIN_NV = 10, JIB_NU = 5, JIB_NV = 8, SP_NU = 6, SP_NV = 10, WL = 0.08;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpA = (a, b, k) => a + wrapPi(b - a) * k;
const lerp = (a, b, k) => a + (b - a) * k;

// ---- shared geometry / materials per boat type (built once, never per peer) ----
// hull section: s 0 stem .. 1 transom -> [half-beam, sheer y, keel-line y]
const profile = (D) => (s) => {
  const B = s < D.sB ? D.B * Math.pow(Math.max(s, 0) / D.sB, 1 / D.bowP) : D.B * (1 - 0.28 * Math.pow((s - D.sB) / (1 - D.sB), 2));
  const yd = D.fb + D.shB * Math.pow(1 - s, 2.2) - D.shS * s;
  const yb = D.yb0 * Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * s)), 0.6) * (s > 0.85 ? 1 - (s - 0.85) * 3 : 1);
  return [B, yd, yb];
};
// Lofted hull in 5 material groups: 0 antifouling, 1 boot stripe, 2 topsides, 3 cove stripe, 4 teak (deck + cockpit well).
// Rings are cut at fixed heights (waterline bands, cove below the sheer) instead of equal angles, like the local boat.
function hullGeometry(D) {
  const NS = 40, dz = D.z1 - D.z0, prof = profile(D), pos = [], zones = [[], [], [], [], []];
  const levels = (yb, yd) => {
    const l0 = Math.max(WL - 0.035, yb + 0.02), h0 = l0 + 0.07, cl = yd - D.cv[0], a = [];
    for (let m = 0; m <= 5; m++) a.push(yb + (l0 - yb) * (1 - Math.cos(m / 5 * Math.PI / 2)));
    a.push(h0); for (let q = 1; q <= 3; q++) a.push(h0 + (cl - h0) * q / 3); a.push(yd - D.cv[1], yd);
    for (let k = 1; k < a.length; k++) a[k] = clamp(a[k], a[k - 1], yd);
    return a;
  };
  const K = 12, W = 2 * K - 1, zoneOf = (ks) => ks < 5 ? 0 : ks === 5 ? 1 : ks === 9 ? 3 : 2;
  const ringPt = (s, yb, yd, B, ys, p) => {
    const k = p <= K - 1 ? K - 1 - p : p - (K - 1), y = ys[k], a = Math.acos(clamp(1 - (y - yb) / Math.max(yd - yb, 1e-6), -1, 1));
    return [(p < K - 1 ? -1 : 1) * B * Math.sin(a), y];
  };
  for (let i = 0; i <= NS; i++) {
    const s = i / NS, [B, yd, yb] = prof(s), ys = levels(yb, yd), z = D.z0 + s * dz;
    for (let p = 0; p < W; p++) { const [x, y] = ringPt(s, yb, yd, B, ys, p); pos.push(x, y, z); }
  }
  for (let i = 0; i < NS; i++) for (let p = 0; p < W - 1; p++) {
    const a = i * W + p, b = a + 1, c = a + W, d = c + 1, ks = p < K - 1 ? K - 2 - p : p - (K - 1);
    zones[zoneOf(ks)].push(a, b, c, b, d, c);
  }
  // transom: duplicated end ring + centre fan
  const tr = pos.length / 3, base = NS * W;
  for (let p = 0; p < W; p++) pos.push(pos[(base + p) * 3], pos[(base + p) * 3 + 1], pos[(base + p) * 3 + 2]);
  { const [, yd, yb] = prof(1); pos.push(0, (yd + yb) / 2, D.z1); const ci = pos.length / 3 - 1; for (let p = 0; p < W; p++) zones[2].push(ci, tr + p, tr + (p + 1) % W); }   // the last one closes it along the deck edge
  // deck: 5 columns (-1 -.6 0 .6 1), slight crown; cockpit well cut between u = -.6 .. .6
  const U = [-1, -0.6, 0, 0.6, 1], iA = Math.round((D.cp[0] - D.z0) / dz * NS), iB = Math.round((D.cp[1] - D.z0) / dz * NS), ds = pos.length / 3;
  const top = (i, u) => { const s = i / NS, [B, yd] = prof(s); return [u * B, yd + D.crownK * B * (1 - u * u), D.z0 + s * dz]; };
  const sole = (i, u) => { const s = i / NS, [B, yd] = prof(s); return [u * B, yd - D.sole, D.z0 + s * dz]; };
  for (let i = 0; i <= NS; i++) for (const u of U) pos.push(...top(i, u));
  for (let i = 0; i < NS; i++) for (let j = 0; j < 4; j++) {
    if (i >= iA && i < iB && (j === 1 || j === 2)) continue;
    const a = ds + i * 5 + j, c = a + 5; zones[4].push(a, c, a + 1, a + 1, c, c + 1);
  }
  const quad = (a, b, c, d) => { const o = pos.length / 3; pos.push(...a, ...b, ...c, ...d); zones[4].push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (let i = iA; i < iB; i++) {
    for (const u of [-0.6, 0.6]) quad(top(i, u), top(i + 1, u), sole(i + 1, u), sole(i, u));
    quad(sole(i, -0.6), sole(i + 1, -0.6), sole(i + 1, 0.6), sole(i, 0.6));
  }
  for (const i of [iA, iB]) for (const [u0, u1] of [[-0.6, 0], [0, 0.6]]) quad(top(i, u0), top(i, u1), sole(i, u1), sole(i, u0));
  const g = new THREE.BufferGeometry(), idx = [].concat(...zones);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  let o = 0; zones.forEach((z, gi) => { g.addGroup(o, z.length, gi); o += z.length; });
  g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, uv = new Float32Array(P.count * 2);   // metre-scale planar UVs for the teak
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
    if (ay >= ax && ay >= az) { uv[i * 2] = P.getX(i); uv[i * 2 + 1] = P.getZ(i); } else if (ax >= az) { uv[i * 2] = P.getZ(i); uv[i * 2 + 1] = P.getY(i); } else { uv[i * 2] = P.getX(i); uv[i * 2 + 1] = P.getY(i); }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
const V3 = THREE.Vector3;
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1)));
const rod = (a, b, r) => {
  const d = new V3(...b).sub(new V3(...a)), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, 4);
  return g.applyMatrix4(new THREE.Matrix4().compose(new V3(...a).add(new V3(...b)).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(1, 1, 1)));
};
const indexed = (g) => (g.setIndex([...Array(g.attributes.position.count).keys()]), g);
// foil: polygon of [z, y] extruded across x (thickness t)
const foilPoly = (pts, t) => {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: t, bevelEnabled: false });
  g.translate(0, 0, -t / 2); g.rotateY(-Math.PI / 2); return indexed(g);
};
// toerail + coachroof (painted trim) and dark details (ports, hatch, winches, wheel); both merged to one mesh each
function deckParts(D) {
  const prof = profile(D), dz = D.z1 - D.z0, sOf = (z) => clamp((z - D.z0) / dz, 0, 1), ydAt = (z) => prof(sOf(z))[1], Bat = (z) => prof(sOf(z))[0];
  const trim = [], dark = [], NS = 40;
  for (const sx of [-1, 1]) {   // toerail: outer wall + top cap along the sheer
    const p = [], ix = [];
    for (let i = 0; i <= NS; i++) {
      const s = i / NS, [B, yd] = prof(s), z = D.z0 + s * dz;
      p.push(sx * Math.max(0, B - 0.02), yd, z, sx * Math.max(0, B - 0.02), yd + D.rail, z, sx * Math.max(0, B - 0.1), yd + D.rail, z);
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j, c = a + 3; ix.push(a, c, a + 1, a + 1, c, c + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); trim.push(g);
  }
  const R = D.roof;
  if (R.flush) for (const [z, w, l, h] of R.sky) {   // varnished skylights (trim = mahogany on the J) with dark glass lids
    const y = ydAt(z); trim.push(place(new THREE.BoxGeometry(w, h, l), 0, y + h / 2, z));
    for (const sx of [-1, 1]) dark.push(place(new THREE.BoxGeometry(w * 0.5, 0.03, l * 0.88), sx * w * 0.23, y + h + 0.045 * w, z, 0, 0, sx * 0.35));
  }
  else {
  const len = R.z1 - R.z0, zc = (R.z0 + R.z1) / 2, f = 1 - R.wedge / R.w, by = Math.min(ydAt(R.z0), ydAt(R.z1)) - 0.03;
  const roof = new THREE.BoxGeometry(2 * R.w, R.H, len); roof.translate(0, R.H / 2, 0);
  const rp = roof.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    let x = rp.getX(i), y = rp.getY(i); const z = rp.getZ(i);
    if (y > 0) x *= 0.7; if (z < 0) { x *= f; if (y > 0) y -= R.H * 0.45; }
    rp.setXYZ(i, x, y, z);
  }
  roof.computeVertexNormals(); place(roof, 0, by, zc); trim.push(roof);
  const wAt = (z) => R.w * (f + (1 - f) * (z - R.z0) / len), hAt = (z) => R.H * (1 - 0.45 * (1 - (z - R.z0) / len));
  for (const [a, b] of R.ports) for (const sx of [-1, 1]) {
    const z = (a + b) / 2, w = wAt(z), h = hAt(z);
    dark.push(place(new THREE.BoxGeometry(0.02, h * 0.3, b - a), sx * (w * 0.85 + 0.012), by + h * 0.55, z, 0, 0, sx * Math.atan(0.3 * w / h)));
  }
  dark.push(place(new THREE.BoxGeometry(R.w * 0.9, 0.03, len * 0.16), 0, by + R.H + 0.015, R.z1 - len * 0.2));   // companionway hatch
  }
  for (const [z0, z1, d, h] of D.win ?? []) for (const sx of [-1, 1]) {   // hull windows, laid on the lofted skin
    const p = [], ix = []; for (let i = 0; i <= 12; i++) { const t = i / 6 - 1, z = (z0 + z1) / 2 + t * (z1 - z0) / 2, [B, yd, yb] = prof(sOf(z)), e = Math.sqrt(Math.max(0, 1 - Math.max(0, (Math.abs(t) - 0.85) / 0.15) ** 2)); for (const v of [-1, 1]) { const y = yd - d + v * h * e; p.push(sx * (B * Math.sin(Math.acos(clamp(1 - (y - yb) / (yd - yb), -1, 1))) + 0.012), y, z); } }
    for (let i = 0; i < 12; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); dark.push(g); }
  const canvas = [];
  if (!R.flush) {   // sprayhood over the companionway, windows in front
    const zf = R.z1 - 1.0 * D.hk, za = R.z1 + 0.42 * D.hk, y0 = Math.min(ydAt(R.z0), ydAt(R.z1)) + R.H - 0.08, y1 = ydAt(za) + 0.12, top = Math.min(D.boomY - D.boomR - 0.1, y0 + 0.7), W0 = R.w * 0.62, W1 = 0.6 * Bat(za) + 0.03;
    const hood = (t, a, o = 0) => { const e = Math.sin(Math.min(1, t * 1.15) * Math.PI / 2) ** 0.75, w = W0 + (W1 - W0) * Math.min(1, t * 1.25), b = y0 + (y1 - y0) * t * t, c = Math.cos(a); return [-Math.sign(c) * Math.abs(c) ** 0.5 * (w + o), b + ((top - b) * e + 0.03 + o) * Math.sin(a) ** 0.62, zf + (za - zf) * t]; };
    const grid = (nu, nv, f) => { const p = [], ix = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
    canvas.push(grid(16, 7, (u, v) => hood(v, u * Math.PI))); for (const [a, b] of [[0.32, 0.98], [1.08, 2.06], [2.16, 2.82]]) dark.push(grid(5, 3, (u, v) => hood(0.24 + 0.44 * v, a + (b - a) * u, 0.012)));
  }
  const cz = D.cp[1] - 0.5 * D.hk, sy = ydAt(cz) - D.sole;
  dark.push(place(new THREE.CylinderGeometry(0.1 * D.hk, 0.12 * D.hk, 0.5 * D.hk, 10), 0, sy + 0.25 * D.hk, cz));    // pedestal
  if (D.classicWheel) {   // wooden spoked wheel (trim = mahogany on the J)
    const r = 0.38 * D.hk, y = sy + 0.75 * D.hk, z = cz - 0.05 * D.hk, w = [new THREE.TorusGeometry(r, 0.03 * D.hk, 6, 20)];
    for (let k = 0; k < 4; k++) { const g = new THREE.CylinderGeometry(0.012 * D.hk, 0.012 * D.hk, 2 * r + 0.3 * D.hk, 5); g.rotateZ(k * Math.PI / 4); w.push(g); }
    trim.push(place(mergeGeos(w), 0, y, z, -0.35));
  } else dark.push(place(new THREE.TorusGeometry(0.3 * D.hk, 0.02 * D.hk, 6, 16), 0, sy + 0.75 * D.hk, cz - 0.05 * D.hk, -0.35));   // wheel
  if (D.winch) for (const sx of [-1, 1]) dark.push(place(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 10), sx * Bat(D.cp[0] + 0.5) * 0.82, ydAt(D.cp[0] + 0.5) + 0.06, D.cp[0] + 0.5));
  return { trim: mergeGeos(trim), dark: mergeGeos(dark), canvas: canvas.length ? mergeGeos(canvas) : null };
}
// stanchions + two lifelines per side, closed by a bow pulpit and stern pushpit (merged into the alu mast mesh)
function lifelines(D) {
  const prof = profile(D), out = [], N = Math.round(D.loa / 2.2), r = 0.012 * Math.sqrt(D.k), w = 0.006 * Math.sqrt(D.k);
  const pt = (sx, s, h) => { const [B, yd] = prof(s); return [sx * Math.max(0, B - 0.1 * Math.sqrt(D.k)), yd + h, D.z0 + s * (D.z1 - D.z0)]; };
  const st = Array.from({ length: N + 1 }, (_, i) => 0.08 + 0.89 * i / N);
  for (const sx of [-1, 1]) {
    for (const s of st) out.push(rod(pt(sx, s, 0), pt(sx, s, D.ll), r));
    for (const h of [D.ll, D.ll / 2]) for (let i = 0; i < N; i++) out.push(rod(pt(sx, st[i], h), pt(sx, st[i + 1], h), i === 0 || i === N - 1 ? r : w));
  }
  for (const h of [D.ll, D.ll / 2]) {
    const f = pt(1, st[0], h), a = pt(1, st[N], h);
    out.push(rod([-f[0], f[1], f[2]], [0, f[1], f[2] - 0.25 * D.k], r), rod([0, f[1], f[2] - 0.25 * D.k], f, r), rod([-a[0], a[1], a[2]], a, r));
  }
  return mergeGeos(out);
}
// static mast + standing rigging (alu): forestay, backstay, spreaders, cap / lower shrouds
function mastRig(D) {
  const prof = profile(D), dz = D.z1 - D.z0, ydAt = (z) => prof(clamp((z - D.z0) / dz, 0, 1))[1], mz = D.mastZ, yh = D.mastTop * 0.94, r = D.cable, [s0, s1] = D.spr, sw = D.sw;
  const mast = new THREE.CylinderGeometry(D.mastR * 0.5, D.mastR, D.mastTop - 1.2, 8); mast.translate(0, (D.mastTop - 1.2) / 2 + 1.2, mz);
  const L = [mast, rod([0, D.stayTop ?? yh, mz], [0, ydAt(D.stayF), D.stayF], r), rod([0, yh, mz], [0, ydAt(D.stayA), D.stayA], r)];
  const bch = profile(D)(clamp((mz - D.z0) / dz, 0, 1))[0] - 0.12, dY = ydAt(mz);
  for (const sx of [-1, 1]) L.push(rod([sx * bch, dY, mz], [sx * sw, s0, mz], r), rod([sx * sw, s0, mz], [sx * sw * 0.8, s1, mz], r), rod([sx * sw * 0.8, s1, mz], [0, yh, mz], r),
    rod([0, s0, mz], [sx * sw, s0, mz], r * 1.6), rod([0, s1, mz], [sx * sw * 0.8, s1, mz], r * 1.6), ...(D.spr[2] ? [rod([0, D.spr[2], mz], [sx * sw * 0.55, D.spr[2], mz], r * 1.6)] : []));
  if (D.stay) { const S = D.stay; L.push(rod([0, S.y0 - 0.05 * S.dy, S.z0 - 0.05 * S.dz], [0, S.y0 + 1.03 * S.dy, S.z0 + 1.03 * S.dz], r)); }   // inner forestay
  return mergeGeos(L);
}
const TYPES = {};
const crewMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, alphaHash: true });   // each boat's copy fades to change sides
function type(id) {
  if (TYPES[id]) return TYPES[id];
  const D = BOATS[id], Lk = LOOKS[id], DS = THREE.DoubleSide;
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, side: DS, ...o });
  const phys = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, side: DS, ...o });
  const tex = teakTexture(Lk.deck === 'pale');
  const boom = new THREE.CylinderGeometry(D.boomR, D.boomR, D.boomLen, 8); boom.rotateX(Math.PI / 2); boom.translate(0, 0, D.boomOff);
  const foils = [foilPoly(D.keel, D.kt), ...(D.twin ? [-D.twin, D.twin] : [0]).map(x => place(foilPoly(D.rudder, D.rt), x, 0, 0))];
  if (D.bulb) { const [r, k, y, z] = D.bulb, b = new THREE.SphereGeometry(r, 12, 8); b.scale(1, 1, k); b.computeVertexNormals(); foils.push(place(b, 0, y, z)); }
  const dp = deckParts(D), cloth = (H, panel) => sailCloth(std(Lk.sail, { roughness: Lk.cloth.rough }), { H, panel, battens: 0, k: D.k, crease: true, ...Lk.cloth });
  const jibH = Math.hypot(D.jdy, D.jdz), spinH = Math.hypot(D.head[0] - D.tack[0], D.head[1] - D.tack[1], D.head[2] - D.tack[2]);
  const sole = profile(D)(clamp((D.cp[1] - 0.6 - D.z0) / (D.z1 - D.z0), 0, 1)), wheelY = sole[1] - D.sole + 0.75 * D.hk;   // where deckParts puts the wheel
  return TYPES[id] = {
    crew: () => crewStatic({ floor: sole[1] - D.sole, seat: sole[1] - D.sole + 0.32, well: 0.6 * sole[0], sitZ: D.cp[0] + 0.5 * D.hk + 0.2, wheelY, wheelZ: D.cp[1] - 0.55 * D.hk, R: (D.classicWheel ? 0.38 : 0.3) * D.hk, big: id === 'endeavour' }),
    D, hull: hullGeometry(D), mast: mergeGeos([mastRig(D), ...(D.ll ? [lifelines(D)] : [])]), boom, foil: mergeGeos(foils), trim: dp.trim, dark: dp.dark, canvas: dp.canvas, canvasMat: std(Lk.canvas ?? D.sail, { roughness: 0.92 }),
    get stowed() {   // moored: mainsail flaked in its bag on the boom, jib rolled on the forestay, boom
      const bag = new THREE.CylinderGeometry(0.15 * D.hk, 0.2 * D.hk, D.mainFoot, 12, 14), p = bag.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.1 * Math.sin(p.getY(i) * 6 + p.getX(i) * 9); p.setX(i, p.getX(i) * k * 0.75); p.setZ(i, p.getZ(i) * k); } bag.rotateX(-Math.PI / 2); bag.computeVertexNormals(); bag.translate(0, D.boomY + 0.16 * D.hk, D.mastZ + 0.15 + D.mainFoot / 2);
      return mergeGeos([bag, rod([0, D.jy0, D.jz0], [0, D.jy0 + D.jdy * 0.97, D.jz0 + D.jdz * 0.97], 0.042 * D.hk), rod([0, D.boomY - 0.04, D.mastZ], [0, D.boomY - 0.04, D.mastZ + D.boomLen], D.boomR)]);
    },
    mats: [std(Lk.anti, { roughness: 0.8 }), phys(Lk.boot, { roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.08 }),
      phys(Lk.hull, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }), phys(Lk.cove, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 }),
      std(tex ? 0xffffff : 0x9a6a3a, { map: tex, roughness: 0.75 })],
    trimMat: phys(Lk.trim, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }), darkMat: phys(0x0b121a, { roughness: 0.08, metalness: 0.2, clearcoat: 1 }),
    foilMat: std(Lk.foil, { roughness: 0.55 }), alu: Lk.spar ? std(Lk.spar, { roughness: 0.45 }) : std(0xb8bcc2, { metalness: 0.6, roughness: 0.4 }),
    main: cloth(D.mainLuffH, D.panel), jib: cloth(jibH, D.panel), stay: D.stay ? cloth(Math.hypot(D.stay.dy, D.stay.dz), D.panel) : null,
    spin: sailCloth(std(0xffffff, { vertexColors: true, roughness: 0.62 }), { H: spinH, panel: D.panelS, battens: 0, k: D.k }),
  };
}
function gridMesh(nu, nv, mat, colors) {
  const g = new THREE.BufferGeometry(), n = (nu + 1) * (nv + 1), ix = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));   // sailcloth: (metres from luff, cloth height)
  g.setAttribute('sl', new THREE.BufferAttribute(new Float32Array(n), 1));       // local chord length
  for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const a = v * (nu + 1) + u, c = a + nu + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); }
  g.setIndex(ix);
  if (colors) {
    const col = new Float32Array(n * 3);
    for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) { // radial panels
      const c = colors[(u >> 1) & 1], o = (v * (nu + 1) + u) * 3; col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2];
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m;
}
const _d = { ...SAIL_REST };
// fill a sail grid like Yacht._shapeSail: luff(v,out), chord(v), hm(v) = cloth height; theta = sheet angle about +Y, camber from alpha
function shape(m, nu, nv, luff, chord, hm, theta, alpha, flap, t, phase, P, rise, stop = -Infinity) {   // stop: z of the shrouds, the cloth stays aft of them
  const pos = m.geometry.attributes.position, uv = m.geometry.attributes.uv, sl = m.geometry.attributes.sl, s = clamp(alpha / 0.2, -1, 1) * (1 - flap);
  const dx = Math.sin(theta), dz = Math.cos(theta); _d.flap = flap; _d.ph = t * 11;
  for (let j = 0; j <= nv; j++) {
    const v = j / nv; luff(v, P); const len = chord(v), h = hm(v);
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, k = j * (nu + 1) + i, off = sailOff(u, v, len, _d, s, 0.13, phase);
      uv.setXY(k, len * u, h); sl.setX(k, len);
      pos.setXYZ(k, P.x + dx * len * u + dz * off, P.y + (rise ? rise(v) * u : 0), i ? Math.max(stop, P.z + dz * len * u - dx * off) : P.z);
    }
  }
  pos.needsUpdate = uv.needsUpdate = sl.needsUpdate = true; m.geometry.computeVertexNormals();
}

function labelSprite(text) {
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 40;   // 20 letters
  const c = cv.getContext('2d'); c.font = '600 22px ui-monospace, Menlo, Consolas, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 4; c.strokeStyle = 'rgba(8,16,28,.8)'; c.strokeText(text, 160, 21); c.fillStyle = '#fff'; c.fillText(text, 160, 21);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthWrite: false, transparent: true, fog: false }));
  sp.scale.set(0.03 * 8, 0.03, 1); sp.center.set(0.5, 0); sp.renderOrder = 10; return sp;
}

function buildBoat(id, name) {
  const T = type(id), D = T.D, P = new THREE.Vector3();
  const root = new THREE.Group(), hull = new THREE.Mesh(T.hull, T.mats);
  const mast = new THREE.Mesh(T.mast, T.alu), trim = new THREE.Mesh(T.trim, T.trimMat), dark = new THREE.Mesh(T.dark, T.darkMat), foil = new THREE.Mesh(T.foil, T.foilMat);
  const pivot = new THREE.Group(); pivot.position.set(0, D.boomY, D.mastZ);
  pivot.add(new THREE.Mesh(T.boom, T.alu));
  const main = gridMesh(MAIN_NU, MAIN_NV, T.main), jib = gridMesh(JIB_NU, JIB_NV, T.jib), spin = gridMesh(SP_NU, SP_NV, T.spin, D.spin);
  const stay = T.stay ? gridMesh(JIB_NU, JIB_NV, T.stay) : null;
  if (T.canvas) root.add(new THREE.Mesh(T.canvas, T.canvasMat));
  root.add(hull, trim, dark, foil, mast, pivot, main, jib, spin); if (stay) root.add(stay);
  const label = labelSprite(name); label.position.set(0, D.label, 0); root.add(label);
  const crew = new THREE.Mesh(T.crewGeo ||= T.crew(), crewMat.clone()); crew.userData.thinWater = false; root.add(crew);
  const prof = profile(D), sOf = (z) => clamp((z - D.z0) / (D.z1 - D.z0), 0, 1);   // nav lights (masthead steaming light needs engine state, which isn't in net state: skipped)
  const nav = createNavLights({ id, bowZ: D.z0, sternZ: D.z1, beam: (z) => prof(sOf(z))[0], sheerY: (z) => prof(sOf(z))[1] + D.rail }); root.add(nav.group);
  const [tb, ty] = prof(1), nw = Math.min(1.75 * (D.loa / 10) ** 0.6, tb * 1.5), stern = new THREE.Mesh(new THREE.PlaneGeometry(nw, nw / 8), nameMaterial(id === 'endeavour', name));   // the player's name on the transom
  stern.position.set(0, ty - (id === 'endeavour' ? 0.35 : 0.2 * D.k), D.z1 + 0.02); stern.layers.set(3); root.add(stern);
  root.userData = { T, nav, label, stern, crew, boom: pivot, main, jib, spin, stay, P, name };
  return root;
}
function poseSails(r, s, t) {
  const { T, boom, main, jib, spin, stay, P } = r.userData, D = T.D, mh = clamp(s.mh, 0, 1), jF = clamp(s.jF, 0, 1), sF = clamp(s.sF, 0, 1);
  boom.rotation.y = s.mt;
  if (Math.abs(s.mt) > 0.04) r.userData.side = s.mt > 0 ? -1 : 1;   // helmsman and sitter to windward
  main.visible = mh > 0.06;
  if (main.visible) shape(main, MAIN_NU, MAIN_NV, (v, o) => o.set(0, D.mainLuff0 + v * D.mainLuffH * mh, D.mastZ),
    (v) => { const w = 1 - mh + v * mh; return D.mainFoot * (1 - w) + D.roach * Math.sin(Math.PI * w) * (1 - w * 0.5) * 0.9; },
    (v) => (1 - mh + v * mh) * D.mainLuffH, s.mt, s.ma, s.mf, t, 0, P, null, D.mastZ + D.cable * 1.6 + 0.02);
  jib.visible = jF < 0.97;
  if (jib.visible) shape(jib, JIB_NU, JIB_NV, (v, o) => o.set(0, D.jy0 + v * D.jdy, D.jz0 + v * D.jdz),
    (v) => (D.jfoot * (1 - v) + D.jroach * Math.sin(Math.PI * v)) * (1 - jF),
    (v) => v * Math.hypot(D.jdy, D.jdz), s.jt, s.ja, s.jf, t, 2.1, P, D.jrise ? (v) => D.jrise * (1 - v) * (1 - jF) : null);
  if (stay) { const S = D.stay; stay.visible = jib.visible;
    if (stay.visible) shape(stay, JIB_NU, JIB_NV, (v, o) => o.set(0, S.y0 + v * S.dy, S.z0 + v * S.dz), (v) => (S.foot * (1 - v) + S.roach * Math.sin(Math.PI * v)) * (1 - jF),
      (v) => v * Math.hypot(S.dy, S.dz), s.jt, s.ja, s.jf, t, 3.2, P); }
  spin.visible = sF > 0.02;
  if (spin.visible) { const [tx, ty, tz] = D.tack, [hx, hy, hz] = D.head;
    shape(spin, SP_NU, SP_NV, (v, o) => { const k = v * sF; o.set(tx + (hx - tx) * k, ty + (hy - ty) * k, tz + (hz - tz) * k - D.bulge * Math.sin(Math.PI * k) * sF); },
      (v) => D.chord * Math.pow(Math.sin(Math.PI * (0.06 + 0.88 * v)), 0.8) * sF,
      (v) => v * Math.hypot(hx - tx, hy - ty, hz - tz), s.st, s.sa, s.sf, t, 4.3, P); }
}

export { buildBoat, poseSails, type as boatParts };   // start-screen miniatures (main.js)

export function createRemotes(scene, ocean, net) {
  const boats = new Map();                 // id -> {root, buf:[{t,s}], lastTs, seen, cur, pos, name, boat}
  // hidden templates: compiled by main's shader warm-up, so a peer joining never triggers a shader compile
  for (const id of Object.keys(BOATS)) { const r = buildBoat(id, 'template'); r.visible = false; scene.add(r); r.userData.tmpl = true; }
  const wp = () => performance.now() / 1000;

  function add(p) {
    const root = buildBoat(BOATS[p.boat] ? p.boat : 'sloop', p.name);
    root.visible = false; scene.add(root);
    const b = { root, buf: [], lastTs: 0, name: p.name, boat: p.boat, cur: null, pos: new THREE.Vector3(), has: false };
    boats.set(p.id, b); return b;
  }
  function remove(id) {
    const b = boats.get(id); if (!b) return;
    scene.remove(b.root);
    const u = b.root.userData; u.label.material.map.dispose(); u.label.material.dispose();
    u.stern.material.alphaMap.dispose(); u.stern.material.dispose();
    for (const m of [u.main, u.jib, u.spin, u.stay, u.stern]) m?.geometry.dispose();
    u.nav.dispose(); u.crew.material.dispose();
    boats.delete(id);
  }
  const ANG = new Set(['h', 'mt', 'jt', 'st']);
  const lerpState = (a, c, k) => { const o = {}; for (const key in c) o[key] = (ANG.has(key) ? lerpA : lerp)(a[key] ?? c[key], c[key], k); return o; };
  function update(dt, t, camera, dark = 0) {
    const now = wp();
    for (const id of [...boats.keys()]) if (!net.peers.has(id)) remove(id);
    for (const [id, p] of net.peers) {
      let b = boats.get(id) || add(p);
      if (p.name !== b.name) { // renamed: rebuild the label, repaint the transom
        const u = b.root.userData; u.stern.material.userData.set(p.name); b.root.remove(u.label); u.label.material.map.dispose(); u.label.material.dispose();
        u.label = labelSprite(p.name); u.label.position.set(0, u.T.D.label, 0); b.root.add(u.label); b.name = p.name;
      }
      if (p.s && p.ts !== b.lastTs) { b.lastTs = p.ts; b.buf.push({ t: p.ts, s: p.s }); if (b.buf.length > 20) b.buf.shift(); }
      if (!b.buf.length) continue;
      if (now - b.lastTs > TIMEOUT) { b.root.visible = false; b.has = false; if (now - b.lastTs > TIMEOUT + 1) b.buf.length = 0; continue; }
      const rt = now - DELAY; let i = b.buf.length - 1;
      while (i > 0 && b.buf[i - 1].t > rt) i--;           // first snapshot at/after rt is buf[i] ... bracket (i-1, i)
      let s;
      if (b.buf[i].t <= rt || i === 0) s = b.buf[i].s;
      else { const a = b.buf[i - 1], c = b.buf[i]; s = lerpState(a.s, c.s, clamp((rt - a.t) / (c.t - a.t || 1), 0, 1)); }
      const root = b.root, D = root.userData.T.D;
      root.visible = true; b.has = true;
      const y = ocean.getHeight(s.x, s.z, t);
      root.position.set(s.x, Number.isFinite(y) ? y : 0, s.z);
      root.rotation.set(s.p, -s.h, -s.hl, 'YXZ');
      poseSails(root, s, t);
      b.pos.set(0, 1.5 + D.fb, D.cockpitZ).applyEuler(root.rotation).add(root.position);
      const d = root.position.distanceTo(camera ? camera.position : root.position);
      root.userData.nav.update(camera, dark, false);
      const crew = root.userData.crew, side = root.userData.side ?? 1, across = crew.scale.x !== side;
      crew.visible = d < 350;
      crew.material.opacity = clamp(crew.material.opacity + (across ? -dt : dt) * 2.5, 0, 1);
      if (!crew.material.opacity) crew.scale.x = side;
      const lab = root.userData.label; lab.material.opacity = clamp(1 - (d - 1500) / 3500, 0, 1); lab.visible = lab.material.opacity > 0.02;
    }
  }
  return {
    update,
    pos: (id) => { const b = boats.get(id); return b && b.has ? b.pos : null; },
    list: () => [...boats].filter(([, b]) => b.has).map(([id, b]) => ({ id, name: b.name, boat: b.boat, x: b.root.position.x, z: b.root.position.z, heading: -b.root.rotation.y })),
  };
}
