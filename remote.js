// remote.js - lightweight models of other players' yachts, driven by net.peers snapshots.
// createRemotes(scene, ocean, net) -> { update(dt, t, camera), pos(id) -> Vector3|null (cockpit, world), list() -> [{id,name,boat,x,z,heading}] }
// State keys (see main.js sendState): x z h hl p v | mt mf ma (main theta/flap/alpha) jt jf ja | st sf sa (spin) | mh (mainH) jF sF
// Rig numbers of the first four yachts are copied from yacht.js (keep in sync if the boats change), the others are read from it (`mirror`); paint colours come from yacht.js LOOKS.
// Per boat: ~14 draw calls (hull x5 materials, trim, dark, foil, mast+rig, boom, 3 sails, label). Only the sail grids are per-peer.
import * as THREE from 'three';
import { nameMaterial, liveried, sailCloth, sailOff, SAIL_REST, teakTexture, mergeGeos, LOOKS, spec, BIMINI, biminiAt, sternCut, sternGrid } from './yacht.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNavLights } from './navlights.js';
import { crewStatic } from './crew.js';
import { shapeSpin, spinCloth } from './spinnaker.js';
import { buildPram, pramMaterials, sailArt, setHands, setSprit } from './optimist.js';

const SLOOP = {
  loa: 10, z0: -4.75, z1: 4.85, B: 1.62, bowP: 1.9, sB: 0.62, fb: 0.95, shB: 0.24, shS: 0.03, yb0: -0.5,
  hull: 0xf5f5f1, deck: 0xd9c9a3, mastZ: -0.6, mastTop: 14.4, mastR: 0.1, boomY: 1.95, boomLen: 4.2, boomOff: 2.15, boomR: 0.055,
  mainLuff0: 2.1, mainLuffH: 11.8, mainFoot: 4.15, roach: 0.5, jy0: 1.35, jdy: 10.4, jz0: -4.7, jdz: 3.95, jfoot: 3.85, jroach: 0.1,
  tack: [0, 1.4, -5.8], head: [0, 13.6, -1.0], bulge: 1, chord: 7.4, sail: 0xf6f1e6, cockpitZ: 3, label: 15,
  // paint / deck / rig / appendage tables
  cv: [0.2, 0.12], rail: 0.09, sole: 0.45, cp: [1.8, 4.3], crownK: 0.04, hk: 1, cable: 0.014, ll: 0.62, spr: [5.5, 9.5], sw: 0.85, stayF: -4.8, stayA: 4.8,
  roof: { z0: -2.9, z1: 0.9, H: 0.5, w: 1.0, wedge: 0.42, ports: [[-2.0, -1.45], [-1.3, -0.75], [-0.6, -0.05]] }, winch: true,
  keel: [[-1.75, -0.1], [0.35, -0.1], [-0.15, -1.85], [-1.1, -1.85]], kt: 0.11, bulb: [0.2, 4.5, -1.95, -0.62],
  win: [[-2.3, -1.3, 0.43, 0.075], [-0.95, 0.05, 0.43, 0.075], [0.4, 1.4, 0.43, 0.075]], rudder: [[4.33, -0.09], [4.83, -0.09], [4.72, -1.25], [4.36, -1.25]], rt: 0.1, k: 1, panel: 1.2, panelS: 1.1,
};
const ENDEAVOUR = {
  loa: 39.6, z0: -19.8, z1: 19.4, B: 3.0, bowP: 1.6, sB: 0.5, fb: 1.22, shB: 0.55, shS: 0.12, yb0: -1.45,
  hull: 0x0c1a3a, deck: 0xc9b58a, mastZ: -2.6, mastTop: 51, mastR: 0.35, boomY: 3, boomLen: 20, boomOff: 10.05, boomR: 0.18,
  mainLuff0: 3.2, mainLuffH: 45.5, mainFoot: 19.5, roach: 1.0, jy0: 2.2, jdy: 34.3, jz0: -18.6, jdz: 15.7, jfoot: 8.2, jroach: 0.6, jrise: 4.5, stayTop: 36.8,
  tack: [0, 2, -24], head: [0, 47.5, -3.5], bulge: 4, chord: 29, sail: 0xf1ead6, cockpitZ: 12, label: 52,
  classicWheel: true, cv: [0.62, 0.5], rail: 0.22, sole: 0.5, cp: [9.5, 16.5], crownK: 0.04, hk: 2, cable: 0.035, ll: 0.75, spr: [15, 27, 38], sw: 3.2, stayF: -18.6, stayA: 19.4,
  roof: { z0: 1.5, z1: 8.3, H: 0.6, w: 1.7, wedge: 0.8, ports: [], flush: true, sky: [[-9.0, 1.0, 1.0, 0.3], [1.4, 1.4, 2.6, 0.4], [6.4, 2.0, 3.4, 0.45], [9.8, 0.9, 0.9, 0.3]] }, winch: false,
  stay: { y0: 2.4, dy: 25, z0: -13.2, dz: 10.2, foot: 9.6, roach: 0.4 },   // 1934 cutter rig (mirrors yacht.js), no lifelines
  keel: [[-13, -0.7], [-5.5, -4.35], [0, -4.2], [3.5, -3.8], [8, -1.9], [9.5, -0.7]], kt: 0.3, bulb: null,
  rudder: [[14.1, 0.6], [16.5, 0.6], [15.9, -3.2], [14.4, -3.2]], rt: 0.2, k: 3, panel: 1.7, panelS: 1.7,
};
// Hanse 460 (numbers mirror yacht.js HANSE460): swept shrouds, split backstay, two wheels, one rudder
const HANSE = {
  loa: 14, z0: -6.95, z1: 6.92, B: 2.395, hb: (s) => 1 - Math.max(0, 1 - s / 0.71) ** 2.6, cut: 0.05, tr: 0.14, fb: 1.49, shB: -0.05, shS: 0.3, ov: 0.18,   // ov: the stem rakes aft going up
  yb: (s) => s < 0.54 ? 0.549 * ((0.54 - s) / 0.54) ** 1.54 - 0.726 : 0.846 * ((s - 0.54) / 0.46) ** 2 - 0.726,
  hull: 0xf4f4f0, deck: 0xb9a37a, mastZ: -1.2, mastTop: 22, mastR: 0.13, boomY: 2.85, boomLen: 6.1, boomOff: 3.05, boomR: 0.08,
  mainLuff0: 3.0, mainLuffH: 18.2, mainFoot: 6.0, roach: 1.0, jy0: 1.7, jdy: 16.4, jz0: -6.55, jdz: 5.15, jfoot: 4.8, jroach: 0.2, stayTop: 18.9,
  tack: [0, 1.7, -7.62], head: [0, 20.4, -1.6], bulge: 1.6, chord: 11.4, sail: 0xf2efe6, cockpitZ: 4.4, label: 22,
  cv: [0.225, 0.205], rail: 0.1, sole: 0.68, cp: [3.45, 6.57], crownK: 0.04, hk: 1.35, cable: 0.016, ll: 0.68, spr: [8.2, 14.0], sw: 1.2, stayF: -6.65, stayA: 6.7, staySplit: 6.2, sprit: 0.74,
  roof: { z0: -3.99, z1: 2.72, H: 0.5, w: 1.85, wedge: 1, ports: [[-1.45, 1.47]] }, bimini: BIMINI, winch: false, twinHelm: 0.92, helmZ: 5.85, hood: 0.55, seats: [4.15, 5.52, 0.55, 0.36],   // the L-shaped seats: aft edge of the short leg and of the long one, depth, inner x
  keel: [[-0.99, -0.55], [-0.89, -1.95], [0.47, -1.95], [0.46, -0.55]], kt: 0.17, bulb: [0.23, 4.8, -1.94, 0.07],
  winY: 0.76, win: [[-4.34, -3.46, 0, 0.11], [-1.3, 0.06, 0, 0.11], [0.12, 1.49, 0, 0.11], [4.06, 4.93, 0, 0.11]], rudder: [[5.76, 0.05], [6.54, 0.05], [6.77, -0.9], [6.84, -1.83], [6.54, -1.83], [6.12, -0.9]], rt: 0.1, k: 1.35, panel: 1.5, panelS: 1.4,
};
// Comanche (numbers mirror yacht.js COMANCHE). ponytail: her keel hangs straight down and her stern is closed; from another boat neither shows
const COMANCHE = {
  loa: 30.5, z0: -15.24, z1: 15.24, B: 3.9, hb: (s) => 1 - Math.max(0, 1 - s / 0.74) ** 1.9, cut: 0.03, tr: 0.02, fb: 2.2, shB: -0.3, shS: 0.8, ov: 0.35,
  yb: (s) => s < 0.5 ? 0.34 * ((0.5 - s) / 0.5) ** 1.8 - 0.42 : 0.42 * Math.max(0, (s - 0.55) / 0.45) ** 1.7 - 0.42,
  hull: 0x0d0f12, deck: 0xe3e6e8, mastZ: 0.9, mastTop: 47, mastR: 0.27, boomY: 3.5, boomLen: 14.4, boomOff: 7.3, boomR: 0.22,
  mainLuff0: 3.8, mainLuffH: 42.4, mainFoot: 13.9, roach: 1.7, topW: 4, jy0: 2.3, jdy: 39.5, jz0: -14.6, jdz: 14.1, jfoot: 14.4, jroach: 1.6, stayTop: 45.5,
  tack: [0, 2.15, -17.5], head: [0, 45.2, 0.3], bulge: 2.6, chord: 21, sail: 0x1b1d21, cockpitZ: 8, label: 49,
  cv: [0.2, 0.12], rail: 0.09, sole: 0.6, soleY: 0.85, cp: [4.45, 14.5], crownK: 0.02, hk: 1.35, cable: 0.026, ll: 0.66, spr: [12, 21, 30], sw: 2.5, stayF: -14.75, stayA: 15.05, staySplit: 43,
  roof: { flush: true, sky: [] }, winch: true, twinHelm: 1.8, helmZ: 12.3, racer: true, seatH: 0.25,
  keel: [[0.3, -0.3], [0.42, -6.1], [1.27, -6.1], [1.55, -0.3]], kt: 0.15, bulb: [0.36, 6.1, -6.1, 0.75], rudder: [[13.76, 0.45], [14.61, 0.45], [14.38, -3], [14.02, -3]], rt: 0.09, k: 2.4, panel: 2.6, panelS: 1.7,
};
// the same table made from the numbers in yacht.js. ponytail: no bow name, bulb or self-steering vane; add them here if anybody misses them
function mirror(id) {
  const { C, VH } = spec(id), R = C.rig, G = C.geo, K = G.keel, F = G.rudder, hw = G.lifelines ?? G.hw, vz = (i) => VH.z0 + i / VH.ns * (VH.z1 - VH.z0), S2 = R.mast2;
  const D = {
    ...VH, ...R, loa: C.dims.loa, ov: -VH.ov, sK: undefined, deck: LOOKS[id].deckCol, mastZ: C.mastZ, mastR: R.mastR[1], boomR: R.boomR[1], topW: R.head, sail: LOOKS[id].sail,
    hb: (s) => (1 - (1 - Math.min(1, s / VH.sB)) ** VH.bowP) * (s > VH.sB ? 1 - VH.sK * ((s - VH.sB) / (1 - VH.sB)) ** 1.5 : 1),
    yb: (s) => VH.yb0 + (s < VH.sF ? VH.kF * ((VH.sF - s) / VH.sF) ** VH.pF : 0) + (s > VH.sA ? VH.kA * ((s - VH.sA) / (1 - VH.sA)) ** VH.pA : 0),
    tack: C.spin.tack, head: C.spin.head, bulge: C.spin.bulge, chord: C.spin.chord, spritLen: C.spin.spritR && C.spin.spritLen, cockpitZ: G.helmZ, label: R.mastTop + 1.5,
    rail: G.bulwark ?? 0.1, soleY: VH.sole, seatH: G.twinHelm ? 0.25 : 0.32, cp: [vz(VH.cpA), vz(VH.cpB)], crownK: 0.04, hk: G.helmK, cable: R.cableR, ll: hw.HT,
    roof: { ...G.roof, w: G.roof.wmax }, trunks: G.trunks, hood: G.hood, winch: !!G.hw && G.hardware !== false, helmZ: G.helmZ, twinHelm: G.twinHelm, classicWheel: G.classicWheel, pedestals: G.pedestals, stripes: G.stripes,
    tiller: G.tiller && [VH.sole + G.helmY, G.helmZ + 0.14 * G.helmK, G.tiller],   // height and z of its end, length
    keel: [[K.z0[0], K.y0], [K.z0[0] + K.z0[1], K.y0 - K.depth], [K.z0[0] + K.z0[1] + K.c[0] + K.c[1], K.y0 - K.depth], [K.z0[0] + K.c[0], K.y0]], kt: 0.6 * K.t * (K.c[0] + K.c[1] / 2), bulb: null, wings: K.wings,
    rudder: [...F.st.map(([y, z]) => [F.pivot[2] + z, F.pivot[1] + y]), ...F.st.map(([y, z, c]) => [F.pivot[2] + z + c, F.pivot[1] + y]).reverse()], rt: 0.1 * G.helmK,
  };
  if (S2) D.mast2 = { ...D, ...S2, mastZ: S2.z, mastTop: S2.top, mastR: S2.r[1], boomR: S2.boomR[1], mainLuff0: S2.luff0, mainLuffH: S2.luffH, mainFoot: S2.foot, topW: S2.head, roach: 0, rise: S2.rise, topY: S2.topY, bare: true };
  return D;
}
// the Optimist is built from the same parts as your own (optimist.js): only her mast, boom and sail are made here
function pram() {
  const { C, VH } = spec('optimist'), R = C.rig, B = 0.54;
  return { ...VH, ...R, loa: C.dims.loa, B, hb: (s) => VH.pram.B(s) / B, yb: VH.pram.yb, fb: VH.pram.yd(1), shB: 0.04, shS: 0, rail: 0, mastZ: C.mastZ, mastR: R.mastR[1], boomR: R.boomR[1], leech: R.chord, sail: LOOKS.optimist.sail, cable: 0, cockpitZ: 0.3, label: R.mastTop + 1, pram: true };
}
const BOATS = { sloop: SLOOP, endeavour: ENDEAVOUR, hanse460: HANSE, comanche: COMANCHE, ...Object.fromEntries(['gipsymoth', 'maiden', 'australia2', 'bluenose'].map((id) => [id, mirror(id)])), optimist: pram() };
const DELAY = 0.15, TIMEOUT = 10, MAIN_NU = 6, MAIN_NV = 10, JIB_NU = 5, JIB_NV = 8, SP_NU = 14, SP_NV = 22, WL = 0.08;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpA = (a, b, k) => a + wrapPi(b - a) * k;
const lerp = (a, b, k) => a + (b - a) * k;

// ---- shared geometry / materials per boat type (built once, never per peer) ----
const soleY = (D, yd) => D.soleY ?? yd - D.sole;   // cockpit floor
// hull section: s 0 stem .. 1 transom -> [half-beam, sheer y, keel-line y]
const profile = (D) => (s) => {
  const B = D.hb ? D.B * D.hb(s) : s < D.sB ? D.B * Math.pow(Math.max(s, 0) / D.sB, 1 / D.bowP) : D.B * (1 - (D.sK ?? 0.28) * Math.pow((s - D.sB) / (1 - D.sB), 2));
  const yd = D.fb + D.shB * Math.pow(1 - s, 2.2) - D.shS * s;
  const yb = D.yb ? D.yb(s) : D.yb0 * Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * s)), 0.6) * (s > 0.85 ? 1 - (s - 0.85) * 3 : 1);
  return [B, yd, yb];
};
const rake = (D, s, f, u = 1) => (D.ov ?? 0) * Math.max(0, 1 - s / 0.25) ** 2 * f + (D.tr ?? 0) * Math.max(0, (s - 0.8) / 0.2) ** 2 * (1 - f) + (D.cut ? sternCut(D.cut, s, u) : 0);   // how far aft the stem leans at the share f of its height, and the flat transom, further aft at its foot
// Lofted hull in 5 material groups: 0 antifouling, 1 boot stripe, 2 topsides, 3 cove stripe, 4 teak (deck + cockpit well).
// Rings are cut at fixed heights (waterline bands, cove below the sheer) instead of equal angles, like the local boat.
function hullGeometry(D) {
  const NS = 40, dz = D.z1 - D.z0, prof = profile(D), pos = [], zones = [[], [], [], [], []];
  const levels = (yb, yd) => {
    const l0 = Math.max(WL - 0.035, yb + 0.02), h0 = Math.max(l0 + 0.07, D.boot ?? 0), cl = yd - D.cv[0], a = [];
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
    for (let p = 0; p < W; p++) { const [x, y] = ringPt(s, yb, yd, B, ys, p); pos.push(x, y, z + rake(D, s, (y - yb) / (yd - yb))); }
  }
  for (let i = 0; i < NS; i++) for (let p = 0; p < W - 1; p++) {
    const a = i * W + p, b = a + 1, c = a + W, d = c + 1, ks = p < K - 1 ? K - 2 - p : p - (K - 1);
    zones[ks < 6 && prof(i / NS)[2] > WL ? 2 : zoneOf(ks)].push(a, b, c, b, d, c);   // no antifouling on ends that hang over the water
  }
  const top = (i, u) => { const s = i / NS, [B, yd] = prof(s); return [u * B, yd + D.crownK * B * (1 - u * u), D.z0 + s * dz + rake(D, s, 1, u)]; };
  // transom: duplicated end ring + centre fan, or a grid where it is curved
  const tr = pos.length / 3, base = NS * W;
  if (D.cut) { const [B, yd, yb] = prof(1), ys = levels(yb, yd); sternGrid(pos, zones[2], K + 1, (j, u) => j < K ? [u * ringPt(1, yb, yd, B, ys, K - 1 + j)[0], ys[j], D.z1 + rake(D, 1, (ys[j] - yb) / (yd - yb), u)] : top(NS, u)); }
  else { for (let p = 0; p < W; p++) pos.push(pos[(base + p) * 3], pos[(base + p) * 3 + 1], pos[(base + p) * 3 + 2]);
    const [, yd, yb] = prof(1); pos.push(0, (yd + yb) / 2, D.z1); const ci = pos.length / 3 - 1; for (let p = 0; p < W; p++) zones[2].push(ci, tr + p, tr + (p + 1) % W); }   // the last one closes it along the deck edge
  // deck: 5 columns (-1 -.6 0 .6 1), slight crown; cockpit well cut between u = -.6 .. .6
  const U = [-1, -0.6, 0, 0.6, 1], iA = Math.round((D.cp[0] - D.z0) / dz * NS), iB = Math.round((D.cp[1] - D.z0) / dz * NS), ds = pos.length / 3;
  const sole = (i, u) => { const s = i / NS, [B, yd] = prof(s); return [u * B, soleY(D, yd), D.z0 + s * dz]; };
  for (let i = 0; i <= NS; i++) for (const u of U) pos.push(...top(i, u));
  for (let i = 0; i < NS; i++) for (let j = 0; j < 4; j++) {
    if (i >= iA && i < iB && (j === 1 || j === 2) || D.cut && i === NS - 1) continue;
    const a = ds + i * 5 + j, c = a + 5; zones[4].push(a, c, a + 1, a + 1, c, c + 1);
  }
  if (D.cut) sternGrid(pos, zones[2], 2, (j, u) => top(NS - j, u));   // the teak stops short of the stern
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
      const s = i / NS, [B, yd] = prof(s), z = D.z0 + s * dz + rake(D, s, 1);
      p.push(sx * Math.max(0, B - 0.02), yd, z, sx * Math.max(0, B - 0.02), yd + D.rail, z, sx * Math.max(0, B - 0.1), yd + D.rail, z);
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j, c = a + 3; ix.push(a, c, a + 1, a + 1, c, c + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.length / 3 * 2), 2)); trim.push(g);
  }
  for (const [z, w, l, h] of D.trunks ?? []) { trim.push(place(new THREE.BoxGeometry(w, h, l), 0, ydAt(z) + h / 2, z)); dark.push(place(new THREE.BoxGeometry(w * 0.3, 0.05, l * 0.25), 0, ydAt(z) + h + 0.02, z + l * 0.3)); }   // low cabin tops
  for (const z of D.pedestals ?? []) dark.push(place(new THREE.CylinderGeometry(0.06, 0.1, 0.85, 8), 0, soleY(D) + 0.42, z));
  if (D.sprit) trim.push(place(new THREE.BoxGeometry(0.4, 0.12, D.sprit + 0.7), 0, ydAt(D.z0) - 0.03, D.z0 - D.sprit / 2 + 0.35));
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
  const strip = (sx, z0, z1, n, at) => {   // laid on the lofted skin; at(t, z, sheer) = [middle, half height], t = -1 .. 1
    const p = [], ix = []; for (let i = 0; i <= n; i++) { const t = 2 * i / n - 1, z = (z0 + z1) / 2 + t * (z1 - z0) / 2, s = sOf(z), [B, yd, yb] = prof(s), [m, e] = at(t, z, yd); for (const v of [-1, 1]) { const y = m + v * e; p.push(sx * (B * Math.sin(Math.acos(clamp(1 - (y - yb) / (yd - yb), -1, 1))) + 0.012), y, z + (D.stripes ? rake(D, s, (y - yb) / (yd - yb)) : 0)); } }
    for (let i = 0; i < n; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  for (const [z0, z1, d, h] of D.win ?? []) for (const sx of [-1, 1]) dark.push(strip(sx, z0, z1, 12, (t, z, yd) => [(D.winY ?? yd) - d, h * Math.sqrt(Math.max(0, 1 - Math.max(0, (Math.abs(t) - 0.85) / 0.15) ** 2))]));   // hull windows
  const stripes = D.stripes?.flatMap(([a, b, c]) => [-1, 1].map((sx) => {   // coloured bands from the stem, where the hull reaches that high, to the stern
    let z0 = D.z0; while (prof(sOf(z0))[2] > a - 0.03) z0 += 0.05;
    const g = strip(sx, z0, D.z1, 40, () => [(a + b) / 2, (b - a) / 2]), n = g.attributes.position.count, k = new THREE.Color(c).toArray();
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: 3 * n }, (_, i) => k[i % 3]), 3)); return g; }));
  const canvas = [];
  if (D.racer) {   // red bowsprit and twin rudders (in the mesh that is canvas on the others), hatches, daggerboards half down, grinding pedestals, dark cockpit floor
    const sy = D.soleY, [a, b] = D.cp, tip = [0, D.tack[1] - 0.12, D.tack[2]];
    canvas.push(rod([0, ydAt(D.z0) + 0.05, D.z0 + 0.5], tip, 0.085)); for (const sx of [-1, 1]) canvas.push(rod([sx * Bat(D.z0 + 1.4), ydAt(D.z0) - 0.05, D.z0 + 1.4], tip, 0.05), place(foilPoly(D.rudder, D.rt), sx * 2.6, 0, 0, 0, 0, sx * 0.2));
    for (const sx of [-1, 1]) { dark.push(place(new THREE.BoxGeometry(0.95, 0.14, 1.2), sx * 0.95, ydAt(a) + 0.1, a - 0.6), place(new THREE.BoxGeometry(0.12, 4.4, 1.15), sx * 2.9, ydAt(0) + 0.2, 0.2, 0, 0, sx * 0.1)); trim.push(place(new THREE.BoxGeometry(0.5, 0.25, 5.7), sx * (0.6 * D.B - 0.27), sy + 0.125, a + 2.9)); }
    dark.push(place(new THREE.BoxGeometry(1.19 * D.B, 0.02, b - a - 0.1), 0, sy + 0.015, (a + b) / 2)); for (const z of [7.4, 8.7]) dark.push(place(new THREE.CylinderGeometry(0.07, 0.11, 0.9, 8), 0, sy + 0.45, z));
  }
  if (!R.flush && D.hood !== 0) {   // sprayhood over the companionway, windows in front
    const zf = R.z1 - 1.0 * D.hk, za = R.z1 + (D.hood ?? 0.42 * D.hk), y0 = Math.min(ydAt(R.z0), ydAt(R.z1)) + R.H - 0.08, y1 = ydAt(za) + 0.12, top = Math.min(D.boomY - D.boomR - 0.1, y0 + 0.7), W0 = R.w * 0.62, W1 = 0.6 * Bat(za) + 0.03;
    const hood = (t, a, o = 0) => { const e = Math.sin(Math.min(1, t * 1.15) * Math.PI / 2) ** 0.75, w = W0 + (W1 - W0) * Math.min(1, t * 1.25), b = y0 + (y1 - y0) * t * t, c = Math.cos(a); return [-Math.sign(c) * Math.abs(c) ** 0.5 * (w + o), b + ((top - b) * e + 0.03 + o) * Math.sin(a) ** 0.62, zf + (za - zf) * t]; };
    const grid = (nu, nv, f) => { const p = [], ix = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
    canvas.push(grid(16, 7, (u, v) => hood(v, u * Math.PI))); for (const [a, b] of [[0.32, 0.98], [1.08, 2.06], [2.16, 2.82]]) dark.push(grid(5, 3, (u, v) => hood(0.24 + 0.44 * v, a + (b - a) * u, 0.012)));
    if (D.bimini) { const B = D.bimini; canvas.push(grid(16, 3, (u, v) => biminiAt(B, u, v))); for (const u of [0, 1]) for (const v of [0.06, 0.94]) dark.push(rod([(2 * u - 1) * 1.84, ydAt(B.foot), B.foot], biminiAt(B, u, v), 0.02)); }   // roof over the cockpit
  }
  const cz = D.helmZ ?? D.cp[1] - 0.5 * D.hk, wx = D.twinHelm ? [-D.twinHelm, D.twinHelm] : [0], sy = soleY(D, ydAt(cz));
  if (!D.tiller) for (const x of wx) dark.push(place(new THREE.CylinderGeometry(0.1 * D.hk, 0.12 * D.hk, 0.5 * D.hk, 10), x, sy + 0.25 * D.hk, cz));    // pedestal
  if (D.tiller) { const [y, z, l] = D.tiller; dark.push(rod([0, y, z], [0, y - 0.14, z + l], 0.025), rod([0, sy, z + l], [0, y - 0.1, z + l], 0.045)); }
  else if (D.classicWheel) {   // wooden spoked wheel (trim = mahogany on the J)
    const r = 0.38 * D.hk, y = sy + 0.75 * D.hk, z = cz - 0.05 * D.hk, w = [new THREE.TorusGeometry(r, 0.03 * D.hk, 6, 20)];
    for (let k = 0; k < 4; k++) { const g = new THREE.CylinderGeometry(0.012 * D.hk, 0.012 * D.hk, 2 * r + 0.3 * D.hk, 5); g.rotateZ(k * Math.PI / 4); w.push(g); }
    trim.push(place(mergeGeos(w), 0, y, z, -0.35));
  } else for (const x of wx) dark.push(place(new THREE.TorusGeometry(0.3 * D.hk, 0.02 * D.hk, 6, 16), x, sy + 0.75 * D.hk, cz - 0.05 * D.hk, -0.35));   // wheel
  if (D.seats) {   // L-shaped cockpit seats, and the bulkhead sloping down to them from the coachroof with the doors in it
    const [z1, z2, w, x0] = D.seats, z0 = D.cp[0], x1 = 0.6 * Bat(z1), y = sy + 0.14, zb = (R.z1 + z0) / 2 - 0.05, yb = ydAt(z0);
    for (const sx of [-1, 1]) trim.push(place(new THREE.BoxGeometry(w, 0.28, z2 - z0), sx * (x1 - w / 2), y, (z0 + z2) / 2), place(new THREE.BoxGeometry(x1 - w - x0, 0.28, z1 - z0), sx * (x0 + x1 - w) / 2, y, (z0 + z1) / 2));
    trim.push(place(new THREE.BoxGeometry(2 * x1, 0.04, 0.95), 0, yb + 0.29, zb, 0.4)); dark.push(place(new THREE.BoxGeometry(0.68, 0.04, 0.97), 0, yb + 0.31, zb, 0.4), place(new THREE.BoxGeometry(0.68, 0.7, 0.03), 0, yb - 0.25, z0 + 0.03));
  }
  if (D.winch) for (const sx of [-1, 1]) dark.push(place(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 10), sx * Bat(D.cp[0] + 0.5) * 0.82, ydAt(D.cp[0] + 0.5) + 0.06, D.cp[0] + 0.5));
  return { trim: mergeGeos(trim), dark: mergeGeos(dark), canvas: canvas.length ? mergeGeos(canvas) : null, stripes: stripes && mergeGeometries(stripes) };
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
// static mast + standing rigging (alu): forestay, backstay, spreaders, cap / lower shrouds; a second mast (D.mast2, bare) has only its shrouds and spreaders
function mastRig(D) {
  const prof = profile(D), dz = D.z1 - D.z0, ydAt = (z) => prof(clamp((z - D.z0) / dz, 0, 1))[1], mz = D.mastZ, yh = D.mastTop * 0.94, r = D.cable, S = D.spr, sw = D.sw;
  const mast = new THREE.CylinderGeometry(D.mastR * 0.5, D.mastR, D.mastTop - 1.2, 8); mast.translate(0, (D.mastTop - 1.2) / 2 + 1.2, mz);
  const L = [mast];
  if (!D.bare) L.push(rod([0, D.stayTop ?? yh, D.foreZ ?? mz], [0, D.spritLen ? D.tack[1] : ydAt(D.stayF), D.stayF], r));
  if (!D.bare && D.stayA) {   // backstay down to the deck, or to where it splits into two legs
    const f = D.staySplit ? (yh - D.staySplit) / (yh - ydAt(D.stayA)) : 1, a = [0, yh + (ydAt(D.stayA) - yh) * f, mz + (D.stayA - mz) * f];
    L.push(rod([0, yh, mz], a, r)); if (D.staySplit) for (const sx of [-1, 1]) L.push(rod(a, [sx * (prof(1)[0] - 0.2), ydAt(D.stayA), D.stayA], r));
  }
  const bch = prof(clamp((mz - D.z0) / dz, 0, 1))[0] - 0.12, dY = ydAt(mz), path = [[bch, dY], [sw, S[0]], ...(S[1] ? [[sw * 0.8, S[1]]] : []), [0, yh]];
  for (const sx of [-1, 1]) {
    for (let i = 1; i < path.length; i++) L.push(rod([sx * path[i - 1][0], path[i - 1][1], mz], [sx * path[i][0], path[i][1], mz], r));
    S.forEach((y, i) => L.push(rod([0, y, mz], [sx * sw * [1, 0.8, 0.55][i], y, mz], r * 1.6)));
  }
  if (D.stay && !D.bare) { const S = D.stay; L.push(rod([0, S.y0 - 0.05 * S.dy, S.z0 - 0.05 * S.dz], [0, S.y0 + 1.03 * S.dy, S.z0 + 1.03 * S.dz], r)); }   // inner forestay
  if (!D.bare) for (const [a, b] of D.wires ?? []) for (const sx of a[0] || b[0] ? [-1, 1] : [1]) L.push(rod([sx * a[0], a[1], a[2]], [sx * b[0], b[1], b[2]], r));
  if (D.spritLen && !D.bare) L.push(rod([0, ydAt(D.z0) + 0.1, D.z0 + 2], [0, D.tack[1] - 0.15, D.tack[2]], 0.2));   // bowsprit
  if (D.mast2 && !D.bare) L.push(mastRig(D.mast2));
  return mergeGeos(L);
}
const TYPES = {};
const crewMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, alphaHash: true });   // each boat's copy fades to change sides
function type(id) {
  if (TYPES[id]) return TYPES[id];
  const D = BOATS[id], Lk = LOOKS[id], DS = THREE.DoubleSide;
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, side: DS, ...o });
  const phys = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, side: DS, ...o });
  const tex = Lk.deck === 'white' ? null : teakTexture(Lk.deck === 'pale');
  if (D.pram) { const m = pramMaterials(Lk); return TYPES[id] = { D, m, rigs: [D], mast: rod([0, D.mastBase, D.mastZ], [0, D.mastTop, D.mastZ], D.mastR), booms: [rod([0, 0, 0], [0, 0, D.boomLen], D.boomR)], alu: m.alu, crew: (storm) => crewStatic({ id, storm }),
    mains: [sailCloth(std(Lk.sail, { roughness: Lk.cloth.rough }), { H: D.mainLuffH, panel: D.panel, battens: 0, k: D.k, crease: true, art: sailArt(Lk.no), peak: D.peak, ...Lk.cloth })] }; }
  const rigs = [D, ...(D.mast2 ? [D.mast2] : [])], boomOf = (S) => { const g = new THREE.CylinderGeometry(S.boomR, S.boomR, S.boomLen, 8); g.rotateX(Math.PI / 2); g.translate(0, 0, S.boomOff); return g; };
  const foils = [foilPoly(D.keel, D.kt), ...(D.racer ? [] : [foilPoly(D.rudder, D.rt)])];
  if (D.bulb) { const [r, k, y, z] = D.bulb, b = new THREE.SphereGeometry(r, 12, 8); b.scale(1, 1, k); b.computeVertexNormals(); foils.push(place(b, 0, y, z)); }
  if (D.wings) { const w = D.wings, c = (w.c[0] + w.c[1]) / 2; for (const sx of [-1, 1]) foils.push(place(new THREE.BoxGeometry(w.span, 0.12, c), sx * w.span / 2 * Math.cos(w.droop), w.y - w.span / 2 * Math.sin(w.droop), w.z + w.c[0] - c / 2, 0, 0, -sx * w.droop)); }
  const dp = deckParts(D), cloth = (H, panel, jib) => sailCloth(std(Lk.sail, { roughness: Lk.cloth.rough }), { H, panel, battens: 0, jib, k: D.k, crease: true, ...Lk.cloth });
  const jibH = Math.hypot(D.jdy, D.jdz);
  const sole = profile(D)(clamp((D.cp[1] - 0.6 - D.z0) / (D.z1 - D.z0), 0, 1)), floor = soleY(D, sole[1]), wheelY = floor + 0.75 * D.hk;   // where deckParts puts the wheel
  return TYPES[id] = {
    crew: (storm) => crewStatic({ id, storm, floor, seat: floor + (D.seatH ?? 0.32), well: 0.6 * sole[0], sitZ: D.tiller ? D.tiller[1] - 0.12 : D.cp[0] + 0.5 * D.hk + 0.2, wheelY: D.tiller ? D.tiller[0] : wheelY, wheelX: D.twinHelm, wheelZ: D.tiller ? D.tiller[1] : (D.helmZ ?? D.cp[1] - 0.5 * D.hk) - 0.05 * D.hk, R: (D.classicWheel ? 0.38 : 0.3) * D.hk, tiller: !!D.tiller, one: D.classicWheel || !!D.tiller }),   // one: Endeavour and Bluenose have no seat by the wheel, Gipsy Moth is sailed alone
    D, hull: hullGeometry(D), mast: mergeGeos([mastRig(D), ...(D.ll ? [lifelines(D)] : [])]), rigs, booms: rigs.map(boomOf), foil: mergeGeos(foils), trim: dp.trim, dark: dp.dark, canvas: dp.canvas, stripes: dp.stripes, stripeMat: dp.stripes && std(0xffffff, { vertexColors: true, roughness: 0.3 }), canvasMat: std(Lk.paint ?? Lk.canvas ?? D.sail, { roughness: Lk.paint ? 0.3 : 0.92 }),
    get stowed() {   // moored: mainsail flaked in its bag on the boom, jib rolled on the forestay, boom
      const bagOf = (S) => { const bag = new THREE.CylinderGeometry(0.15 * D.hk, 0.2 * D.hk, S.mainFoot, 12, 14), p = bag.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.1 * Math.sin(p.getY(i) * 6 + p.getX(i) * 9); p.setX(i, p.getX(i) * k * 0.75); p.setZ(i, p.getZ(i) * k); } bag.rotateX(-Math.PI / 2); bag.computeVertexNormals(); bag.translate(0, S.boomY + 0.16 * D.hk, S.mastZ + 0.15 + S.mainFoot / 2); return bag; };
      return mergeGeos([...rigs.flatMap((S) => [bagOf(S), rod([0, S.boomY - 0.04, S.mastZ], [0, S.boomY - 0.04, S.mastZ + S.boomLen], S.boomR)]), rod([0, D.jy0, D.jz0], [0, D.jy0 + D.jdy * 0.97, D.jz0 + D.jdz * 0.97], 0.042 * D.hk)]);
    },
    mats: [std(Lk.anti, { roughness: 0.8 }), phys(Lk.boot, { roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.08 }),
      (Lk.paint ? liveried : (m) => m)(phys(Lk.hull, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 })), phys(Lk.cove, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 }),
      std(tex ? 0xffffff : Lk.deck === 'white' ? D.deck : 0x9a6a3a, { map: tex, roughness: 0.75 })],
    trimMat: phys(Lk.trim, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }), darkMat: phys(0x0b121a, D.racer ? { roughness: 0.6 } : { roughness: 0.08, metalness: 0.2, clearcoat: 1 }),   // glass, on Comanche carbon
    foilMat: std(Lk.foil, { roughness: 0.55 }), alu: Lk.spar ? std(Lk.spar, { roughness: 0.45 }) : std(0xb8bcc2, { metalness: 0.6, roughness: 0.4 }),
    mains: rigs.map((S) => cloth(S.mainLuffH, D.panel)), tops: rigs.map((S) => S.topY && cloth(S.topY - S.mainLuff0 - S.mainLuffH, D.panel)), jib: cloth(jibH, D.panel, true), stay: D.stay ? cloth(Math.hypot(D.stay.dy, D.stay.dz), D.panel) : null,
    spin: spinCloth(Lk, D),
  };
}
function gridMesh(nu, nv, mat) {
  const g = new THREE.BufferGeometry(), n = (nu + 1) * (nv + 1), ix = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));   // sailcloth: (metres from luff, cloth height)
  g.setAttribute('sl', new THREE.BufferAttribute(new Float32Array(n), 1));       // local chord length
  for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const a = v * (nu + 1) + u, c = a + nu + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); }
  g.setIndex(ix);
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

const GAFF = new THREE.CylinderGeometry(0.6, 1, 1, 6).translate(0, 0.5, 0), UP = new V3(0, 1, 0), _a = new V3(), _b = new V3();   // a spar one metre long and thick, stretched to fit
function buildBoat(id, name) {
  const T = type(id), D = T.D, P = new THREE.Vector3();
  const root = new THREE.Group(), hull = new THREE.Mesh(T.hull, T.mats);
  const mast = new THREE.Mesh(T.mast, T.alu), trim = new THREE.Mesh(T.trim, T.trimMat), dark = new THREE.Mesh(T.dark, T.darkMat), foil = new THREE.Mesh(T.foil, T.foilMat);
  const rigs = T.rigs.map((S, i) => {   // boom and sail on each mast; a gaff sail also has its spar and a topsail
    const boom = new THREE.Group(), main = gridMesh(MAIN_NU, MAIN_NV, T.mains[i]), top = S.rise ? gridMesh(JIB_NU, JIB_NV, T.tops[i]) : null, gaff = S.rise ? new THREE.Mesh(GAFF, T.alu) : null;
    boom.position.set(0, S.boomY, S.mastZ); boom.add(new THREE.Mesh(T.booms[i], T.alu)); root.add(boom, main); if (S.rise) root.add(top, gaff);
    return { S, boom, main, top, gaff };
  });
  if (D.pram) {   // no jib, no spinnaker, no name on the transom but one along each side
    const own = buildPram(T.m, mergeGeos, nameMaterial(false, name, LOOKS[id].ink)), label = labelSprite(name), crew = new THREE.Mesh(T.crewGeo ||= T.crew(), crewMat.clone()); label.position.set(0, D.label, 0); crew.userData.thinWater = false;
    const nav = createNavLights({ id, bowZ: D.z0, sternZ: D.z1, beam: () => D.B, sheerY: () => D.fb }); root.add(own.group, new THREE.Mesh(T.mast, T.alu), label, crew, nav.group);
    root.userData = { T, nav, label, stern: own.plaques[0], crew, rigs, sails: [rigs[0].main, own.plaques[1]], P, name, own };
    return root;
  }
  const jib = gridMesh(JIB_NU, JIB_NV, T.jib), spin = gridMesh(SP_NU, SP_NV, T.spin);
  const stay = T.stay ? gridMesh(JIB_NU, JIB_NV, T.stay) : null;
  if (T.canvas) root.add(new THREE.Mesh(T.canvas, T.canvasMat));
  if (T.stripes) root.add(new THREE.Mesh(T.stripes, T.stripeMat));
  root.add(hull, trim, dark, foil, mast, jib, spin); if (stay) root.add(stay);
  const label = labelSprite(name); label.position.set(0, D.label, 0); root.add(label);
  const crew = new THREE.Mesh(T.crewGeo ||= T.crew(), crewMat.clone()); crew.userData.thinWater = false; root.add(crew);
  const prof = profile(D), sOf = (z) => clamp((z - D.z0) / (D.z1 - D.z0), 0, 1);   // nav lights (masthead steaming light needs engine state, which isn't in net state: skipped)
  const nav = createNavLights({ id, bowZ: D.z0, sternZ: D.z1, beam: (z) => prof(sOf(z))[0], sheerY: (z) => prof(sOf(z))[1] + D.rail }); root.add(nav.group);
  const [tb, ty] = prof(1), nw = Math.min(1.75 * (D.loa / 10) ** 0.6, tb * 1.5), stern = new THREE.Mesh(new THREE.PlaneGeometry(nw, nw / 8), nameMaterial(LOOKS[id].gilt, name, LOOKS[id].ink));   // the player's name on the transom
  stern.position.set(0, ty - (id === 'endeavour' ? 0.35 : 0.2 * D.k), D.z1 + 0.02 + 0.3 * (D.tr ?? 0)); stern.rotation.x = -(D.tr ?? 0); stern.layers.set(3); root.add(stern);
  const sails = [...rigs.flatMap((g) => [g.main, g.top]), jib, spin, stay].filter(Boolean);   // the meshes whose geometry is this boat's own
  root.userData = { T, nav, label, stern, crew, rigs, jib, spin, stay, sails, P, name };
  return root;
}
function poseSails(r, s, t) {
  const { T, rigs, jib, spin, stay, P } = r.userData, D = T.D, mh = clamp(s.mh, 0, 1), jF = clamp(s.jF, 0, 1), sF = clamp(s.sF, 0, 1), up = (v) => 1 - mh + v * mh;   // up: height on the sail, the part below it reefed away
  if (Math.abs(s.mt) > 0.04) r.userData.side = s.mt > 0 ? -1 : 1;   // helmsman and sitter to windward
  rigs.forEach(({ S, boom, main, top, gaff }, i) => {
    boom.rotation.y = s.mt; main.visible = mh > 0.06;
    if (main.visible) { _d.lace = S.rise; shape(main, MAIN_NU, MAIN_NV, (v, o) => o.set(0, S.mainLuff0 + v * S.mainLuffH * mh, S.mastZ),
      (v) => { const w = up(v); return S.leech ? S.leech(w) : S.mainFoot + ((S.topW ?? 0) - S.mainFoot) * w + S.roach * Math.sin(Math.PI * w) * (1 - w * 0.5) * 0.9; },
      (v) => up(v) * S.mainLuffH, s.mt, s.ma, s.mf, t, i * 1.1, P, S.rise || S.peak ? (v) => (S.rise || S.peak) * v : null, S.mastZ + D.cable * 1.6 + 0.02); _d.lace = 0; }
    if (!gaff) return;
    const p = main.geometry.attributes.position, a = MAIN_NV * (MAIN_NU + 1);
    if (main.visible) { _a.fromBufferAttribute(p, a); _b.fromBufferAttribute(p, a + MAIN_NU).sub(_a); }
    else { const L = Math.hypot(S.topW, S.rise); _a.set(0, S.boomY + 5 * S.boomR, S.mastZ); _b.set(Math.sin(s.mt) * L, 0, Math.cos(s.mt) * L); }   // lowered onto the boom
    const L = _b.length(), y0 = S.mainLuff0 + S.mainLuffH, H = S.topY - y0; top.visible = mh > 0.99;   // the topsail comes in with the first reef
    if (top.visible) shape(top, JIB_NU, JIB_NV, (v, o) => o.set(0, y0 + v * H, S.mastZ), (v) => S.topW * 0.96 * (1 - v), (v) => v * H, Math.atan2(_b.x, _b.z), s.ma * 0.5, s.mf, t, 4.4, P, (v) => (S.rise + 0.35) * (1 - v));
    gaff.position.copy(_a); gaff.scale.set(S.boomR * 0.8, L, S.boomR * 0.8); gaff.quaternion.setFromUnitVectors(UP, _b.divideScalar(L));
  });
  if (D.pram) {   // ponytail: the sailor stays on the gunwale and the tiller amidships, neither the rudder nor a capsize is in the net state
    const { own, crew } = r.userData, [a, f] = crew.geometry.userData.hands, side = crew.scale.x;
    setSprit(own.sprit, rigs[0].main.geometry.attributes.position, s.mt, -clamp(s.ma / 0.2, -1, 1), mh);
    setHands(own, { aft: _a.set(a.x * side, a.y, a.z), fore: _b.set(f.x * side, f.y, f.z) }, 0, false, false); return;
  }
  jib.visible = jF < 0.97;
  if (jib.visible) shape(jib, JIB_NU, JIB_NV, (v, o) => o.set(0, D.jy0 + v * D.jdy, D.jz0 + v * D.jdz),
    (v) => (D.jfoot * (1 - v) + D.jroach * Math.sin(Math.PI * v)) * (1 - jF),
    (v) => v * Math.hypot(D.jdy, D.jdz), s.jt, s.ja, s.jf, t, 2.1, P, D.jrise ? (v) => D.jrise * (1 - v) * (1 - jF) : null);
  if (stay) { const S = D.stay; stay.visible = jib.visible;
    if (stay.visible) shape(stay, JIB_NU, JIB_NV, (v, o) => o.set(0, S.y0 + v * S.dy, S.z0 + v * S.dz), (v) => (S.foot * (1 - v) + S.roach * Math.sin(Math.PI * v)) * (1 - jF),
      (v) => v * Math.hypot(S.dy, S.dz), s.jt, s.ja, s.jf, t, 3.2, P); }
  spin.visible = sF > 0.02;
  if (spin.visible) { shapeSpin(spin.geometry, SP_NU, SP_NV, D, s.st, s.sa, s.jt * (1 - jF), s.sf, sF, t); spin.geometry.computeVertexNormals(); }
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
    for (const m of [...u.sails, u.stern]) m.geometry.dispose();
    u.nav.dispose(); u.crew.material.dispose();
    boats.delete(id);
  }
  const ANG = new Set(['h', 'mt', 'jt', 'st']);
  const lerpState = (a, c, k) => { const o = {}; for (const key in c) o[key] = (ANG.has(key) ? lerpA : lerp)(a[key] ?? c[key], c[key], k); return o; };
  function update(dt, t, camera, dark = 0, storm = false) {   // storm: their crews wear storm suits too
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
      crew.visible = d < 350; { const T = root.userData.T; crew.geometry = storm ? T.stormGeo ||= T.crew(true) : T.crewGeo; }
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
