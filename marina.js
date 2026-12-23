// marina.js - coastal town + marina of Hvar, on its west shore (about 900 m from the spawn), mooring practice.
// Pure helpers (no scene): CALM / calmAt (wave damping zone, shared with water.js), marinaGround (dredged basin + reclaimed quay land,
// applied inside islands.groundHeight), inMarinaZone. Scene part: createMarina({ scene, yacht, groundHeight, controls, pressKey, isMuted, camera })
//   -> { update(dt, t), marks, state, goTo(), ... }.  Everything is static + deterministic, so every player sees the same harbour.
// Keys: 4 = next target berth, 5 = throw / cast off lines, 6 = fenders out / stowed.   World frame: Y up, heading h -> (sin h, 0, -cos h).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HULL, teakTexture } from './yacht.js';
import { boatParts } from './remote.js';
import { bayCalm } from './anchorage.js';
import { createTown } from './town.js';
import { tr, localize } from './i18n.js';

const KN = 1.943844, clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- layout (world metres)
// Basin: x 354..440, z -501..-354 (west = breakwater, east = stone quay, entrance faces SOUTH between the red and green towers).
export const CALM = { cx: 395, cz: -427.5, hx: 43, hz: 75.5, feather: 14, min: 0.08 };   // waves x0.08 inside, full outside (box SDF + smoothstep)
export function calmAt(x, z) {
  const d = Math.max(Math.abs(x - CALM.cx) - CALM.hx, Math.abs(z - CALM.cz) - CALM.hz);
  return d >= CALM.feather ? bayCalm(x, z) : CALM.min + (1 - CALM.min) * ss(0, CALM.feather, d);   // the anchoring bay is sheltered too
}
export const inMarinaZone = (x, z) => x > 330 && x < 620 && z > -545 && z < -270;
const BREAK = [[346, -509, 354, -346], [346, -509, 446, -501], [346, -354, 397, -346]];   // breakwater boxes [x0,z0,x1,z1]: west mole, north mole, south hook
const DEPTH = -8;                                                                         // dredged depth (Comanche draws 6.5 m)
const rmask = (x, z, x0, z0, x1, z1, f) => { const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); return d >= f ? 0 : 1 - ss(0, f, d); };
export function marinaGround(x, z, h) {
  if (!inMarinaZone(x, z)) return h;
  const m = Math.max(rmask(x, z, 352, -503, 438, -352, 10), rmask(x, z, 398, -352, 438, -285, 8));   // basin + entrance channel
  if (m > 0) h += (Math.min(h, DEPTH) - h) * m;
  const p = rmask(x, z, 441, -506, 495, -347, 3);                                                    // reclaimed quay land
  if (p > 0) h = Math.max(h, DEPTH + (1.4 - DEPTH) * p);
  const fl = rmask(x, z, 490, -418, 528, -346, 12); if (fl > 0) h += (Math.max(h, 1.4) - h) * fl;    // the low ground behind it, filled for the lower town
  const c = Math.max(rmask(x, z, 441, -512, 459, -346, 7), rmask(x, z, 459, -463, 477, -432, 11)); if (c > 0) h += (Math.min(h, 1.4) - h) * c;        // and the hill cut back for the promenade and the church square
  for (const b of BREAK) { const q = rmask(x, z, b[0], b[1], b[2], b[3], 1.5); if (q > 0) h = Math.max(h, -3 + 5.5 * q); }
  return h;
}

// ---------------------------------------------------------------- obstacles (axis-aligned boxes [x0,z0,x1,z1], kind) + berths
const FW = 0.8, FL = 11, SP = 1.2, PITCH = 5, Z0 = -494;                // finger width / length, spine half width, slot pitch, first finger z
const SPINES = [{ x: 365, east: true, west: false }, { x: 405, east: true, west: true }];   // A (east fingers only), B (both sides)
const obst = [];
BREAK.forEach(b => obst.push({ x0: b[0], z0: b[1], x1: b[2], z1: b[3] }));
obst.push({ x0: 440, z0: -509, x1: 460, z1: -346 });                    // quay
obst.push({ x0: 365, z0: -499.2, x1: 440, z1: -496.6 });                // pontoon walkway
for (const s of SPINES) {
  obst.push({ x0: s.x - SP, z0: Z0 - 2, x1: s.x + SP, z1: Z0 + 8 * PITCH + 2 });
  for (let k = 0; k <= 8; k++) {
    const z = Z0 + k * PITCH;
    if (s.east) obst.push({ x0: s.x + SP, z0: z - FW / 2, x1: s.x + SP + FL, z1: z + FW / 2 });
    if (s.west) obst.push({ x0: s.x - SP - FL, z0: z - FW / 2, x1: s.x - SP, z1: z + FW / 2 });
  }
}
const nStatic = obst.length;

// berths: axis = direction of travel when entering; tol* = allowed offset of the boat centre; outline = drawn rectangle
const BERTHS = [
  { id: 'V1', name: 'Visitor B7 (finger berth)', type: 'finger', cx: 399.3, cz: -456.5, ax: 1, az: 0, tA: 4, tC: 1.8, hx: 5.5, hz: 2.1, boats: ['sloop'], alignTol: 25,
    cleats: [[396.3, -459], [401.3, -459], [396.3, -454], [401.3, -454]] },
  { id: 'V2', name: 'Visitor A7 (finger berth)', type: 'finger', cx: 371.7, cz: -456.5, ax: -1, az: 0, tA: 4, tC: 1.8, hx: 5.5, hz: 2.1, boats: ['sloop'], alignTol: 25,
    cleats: [[369.7, -459], [374.7, -459], [369.7, -454], [374.7, -454]] },
  { id: 'Q1', name: 'Fuel / visitor quay (alongside)', type: 'quay', cx: 437.9, cz: -384, ax: 0, az: -1, tA: 3.5, tC: 1.7, hx: 2.1, hz: 7, boats: ['sloop', 'hanse460'], alignTol: 20,
    cleats: [[441, -390], [441, -384], [441, -378]] },
  { id: 'Q2', name: 'Superyacht quay (alongside)', type: 'quay', cx: 436.75, cz: -421, ax: 0, az: -1, tA: 5, tC: 2.2, hx: 3.25, hz: 25, boats: ['sloop', 'hanse460', 'comanche', 'endeavour'], alignTol: 20,
    cleats: [-444, -436, -428, -420, -412, -404, -398].map(z => [441, z]) },
];

export const LIGHTHOUSE = [570.7, -354.8];   // lighthouse.js builds here, the town keeps clear of it

// ---------------------------------------------------------------- scene part
// motor yacht at the superyacht quay: flared hull, three raked decks with wrap-around glass, radar arch. Bow towards -z.
function motorYacht(L, B) {
  const pos = [], col = [], ix = [], NS = 26, add = (p, c) => { pos.push(...p); col.push(...c); return pos.length / 3 - 1; }, W = [0.86, 0.86, 0.84], NAVY = [0.012, 0.02, 0.04], GL = [0.012, 0.018, 0.026], DECK = [0.36, 0.24, 0.13], RED = [0.12, 0.02, 0.018];
  const hb = (s) => B / 2 * (1 - (1 - Math.min(1, s / 0.55)) ** 2.3) * (1 - 0.06 * Math.max(0, (s - 0.6) / 0.4)), sheer = (s) => 1.75 + 1.0 * (1 - s) ** 1.7, zAt = (s, y) => -L / 2 + s * L - (1 - s) ** 3 * 1.3 * y / 2.7;
  const quad = (a, b, c, d, k) => { const o = [a, b, c, d].map((p) => add(p, k)); ix.push(o[0], o[1], o[2], o[0], o[2], o[3]); };
  const ring = [[-0.7, 0.35], [0.0, 0.8], [0.12, 0.83], [0.55, 0.9], [0.78, 0.96], [0.86, 0.97], [1, 1]], lev = (s, j) => { const h = sheer(s), y = j < 2 ? ring[j][0] : ring[j][0] * h; const k = ring[j][1] * (1 - (1 - ring[j][1]) * 1.6 * (1 - s) ** 2); return [hb(s) * k, y]; };
  for (let i = 0; i < NS; i++) for (let j = 0; j < 6; j++) for (const sx of [1, -1]) { const s0 = i / NS, s1 = (i + 1) / NS, P = (s, q) => { const [x, y] = lev(s, q); return [sx * x, y, zAt(s, y)]; }, a = P(s0, j), b = P(s1, j), c = P(s1, j + 1), d = P(s0, j + 1), port = j === 3 && i > 5 && i < 21 && i % 5 !== 0;
    const k = j === 0 ? RED : j === 1 ? NAVY : port ? GL : W; sx > 0 ? quad(a, d, c, b, k) : quad(a, b, c, d, k); }
  for (let i = 0; i < NS; i++) { const P = (s, q) => { const y = sheer(s) - 0.12; return [q * hb(s) * 0.98, y, zAt(s, y)]; }, a = i / NS, b = (i + 1) / NS; quad(P(a, -1), P(b, -1), P(b, 1), P(a, 1), i > 1 ? DECK : W); }
  { const h = sheer(1); for (const sx of [1, -1]) for (let j = 0; j < 6; j++) { const [x0, y0] = lev(1, j), [x1, y1] = lev(1, j + 1), a = [0, y0, L / 2], b = [sx * x0, y0, L / 2], c = [sx * x1, y1, L / 2], d = [0, y1, L / 2]; sx > 0 ? quad(a, b, c, d, j ? W : RED) : quad(a, d, c, b, j ? W : RED); } }
  // a deck house: plan tapers to the front, sides lean in, dark band of glass between sill and brow
  const house = (z0, z1, w, y0, h, rake, wf = 0.55) => { const n = 7, bands = [[0, 0.34, W], [0.34, 0.8, GL], [0.8, 1, W]], P = (u, t) => {   // u 0..1 round the plan from the aft port corner over the front to aft starboard
      const f = Math.abs(u * 2 - 1), sx = u < 0.5 ? -1 : 1, q = f > 0.4 ? 1 : f / 0.4, x = sx * w / 2 * (1 - 0.1 * t) * (wf * Math.min(1, q * 1.1) ** 0.6 + (1 - wf) * (f > 0.4 ? Math.min(1, (f - 0.4) / 0.35) : 0)), z = f > 0.4 ? z0 + 0.7 + (z1 - z0 - 0.7) * (f - 0.4) / 0.6 : z0 + 0.7 * q ** 2; return [x, y0 + h * t, z + rake * t * (1 - Math.max(0, (f - 0.4) / 0.6))]; }, N = 30;
    for (let i = 0; i < N; i++) for (const [t0, t1, k] of bands) { const a = i / N, b = (i + 1) / N; quad(P(a, t0), P(a, t1), P(b, t1), P(b, t0), k); }
    const c = add([0, y0 + h, (z0 + z1) / 2 + rake * 0.5], W); for (let i = 0; i < N; i++) { const a = add(P(i / N, 1), W), b = add(P((i + 1) / N, 1), W); ix.push(c, b, a); } { const a = add(P(0, 1), W), b = add(P(1, 1), W); ix.push(c, a, b); }
    quad(P(0, 0), P(1, 0), P(1, 1), P(0, 1), GL); const bx = (x0, x1, ya, yb, za, zb, k) => { for (const f of [[[x0, ya, zb], [x1, ya, zb], [x1, yb, zb], [x0, yb, zb]], [[x1, ya, za], [x0, ya, za], [x0, yb, za], [x1, yb, za]], [[x0, yb, zb], [x1, yb, zb], [x1, yb, za], [x0, yb, za]], [[x0, ya, za], [x1, ya, za], [x1, ya, zb], [x0, ya, zb]], [[x1, ya, zb], [x1, ya, za], [x1, yb, za], [x1, yb, zb]], [[x0, ya, za], [x0, ya, zb], [x0, yb, zb], [x0, yb, za]]]) quad(...f, k); };
    bx(-w * 0.46, w * 0.46, y0 + h - 0.02, y0 + h + 0.13, z0 + rake + 0.9, z1 + 1.7, W); return bx; };
  const y1 = sheer(0.5) - 0.1; let bx = house(-L * 0.24, L * 0.27, B * 0.82, y1, 2.1, 1.5); house(-L * 0.12, L * 0.2, B * 0.68, y1 + 2.2, 1.95, 1.4);
  const yt = y1 + 4.3; for (const sx of [-1, 1]) bx(sx * B * 0.27 - 0.1, sx * B * 0.27 + 0.1, yt, yt + 1.7, L * 0.09, L * 0.13, W); bx(-B * 0.3, B * 0.3, yt + 1.65, yt + 1.85, L * 0.07, L * 0.14, W); bx(-0.75, 0.75, yt + 2.0, yt + 2.12, L * 0.1, L * 0.1 + 0.16, W);
  for (const sx of [-1, 1]) { bx(sx * B * 0.42 - 0.5, sx * B * 0.42 + 0.02, 0.35, 0.5, L * 0.5, L * 0.55, DECK); bx(sx * 1.2 - 0.7, sx * 1.2 + 0.7, y1 - 0.02, y1 + 0.42, L * 0.36, L * 0.42, [0.62, 0.6, 0.55]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); const f = g.toNonIndexed(); f.computeVertexNormals();
  const rails = []; for (const sx of [-1, 1]) for (let i = 1; i < 19; i++) { const P = (s, h) => { const y = sheer(s); return new THREE.Vector3(sx * hb(s) * 0.95, y + h, zAt(s, y)); }, a = i / NS, b = (i + 1) / NS; for (const [p, q] of [[P(a, 0), P(a, 0.8)], [P(a, 0.8), P(b, 0.8)], [P(a, 0.42), P(b, 0.42)]]) rails.push(new THREE.TubeGeometry(new THREE.LineCurve3(p, q), 1, 0.022, 5)); }
  const G = new THREE.Group(); G.add(new THREE.Mesh(f, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide })), new THREE.Mesh(mergeGeometries(rails), new THREE.MeshStandardMaterial({ color: 0xd6dade, roughness: 0.25, metalness: 0.9 }))); return G;
}

export function createMarina({ scene, yacht, groundHeight, controls, pressKey, isMuted = () => false, camera }) {
  const BOATID = yacht.id, LOA = yacht.dims.loa, BEAM = yacht.dims.beam, K = LOA / 10;
  const berths = BERTHS.filter(b => b.boats.includes(BOATID));
  const group = new THREE.Group(); group.name = 'marina'; scene.add(group);
  const C = (hex) => new THREE.Color(hex);

  // ---- static merged structures (breakwater, quay, pontoons, towers, church, office ...): 1 draw call, vertex colours
  const parts = [];
  const part = (geo, col, x = 0, y = 0, z = 0) => {
    if (geo.index) geo = geo.toNonIndexed(); geo.deleteAttribute('uv'); geo.translate(x, y, z);
    const c = C(col), n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(geo);
  };
  const box = (x0, y0, z0, x1, y1, z1, col) => part(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), col, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const cyl = (r0, r1, h, col, x, y0, z, seg = 10) => part(new THREE.CylinderGeometry(r0, r1, h, seg), col, x, y0 + h / 2, z);
  const rnd = mulberry(777);
  // breakwater: concrete deck + armour blocks on the seaward faces
  const masonry = [...BREAK.map(([x0, z0, x1, z1]) => [x0, -2, z0, x1, 2.8, z1, 0.95]), [346, 2.8, -509, 347.2, 4.0, -346], [346, 2.8, -509, 446, 3.9, -507.8], [440, -7.5, -509, 452, 1.45, -346]];   // moles, parapets, quay wall
  const kerb = [...BREAK.map(([x0, z0, x1, z1]) => [x0 - 0.12, 2.8, z0 - 0.12, x1 + 0.12, 2.92, z1 + 0.12, 1.02]), [345.9, 4.0, -509.1, 347.35, 4.14, -346], [346, 3.9, -509.1, 446, 4.04, -507.65], [439.88, 1.45, -509, 440.75, 1.74, -345.9, 1.1]];   // deck and coping stones
  const armour = (x, z, r) => { const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position, cut = Array.from({ length: 20 }, () => { const n = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(); return [n, r * (0.5 + rnd() * 0.34)]; }), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of cut) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o); } p.setXYZ(i, v.x, v.y, v.z); }   // a ball with random faces cut off: quarried rock
    g.computeVertexNormals(); g.scale(0.95 + rnd() * 0.6, 0.8 + rnd() * 0.3, 0.95 + rnd() * 0.5); g.rotateZ(rnd() - 0.5); g.rotateY(rnd() * 6.28); const y = (1.6 - r) * 0.8 + rnd() * 0.7; part(g, [0x9b9484, 0xa8a08e, 0x8a8478, 0xb0a68f][(rnd() * 4) | 0], x, y, z);
    const c = g.attributes.color; for (let i = 0; i < p.count; i++) { const k = 0.35 + 0.65 * ss(0.35, 1.3, p.getY(i) + Math.sin(p.getX(i) * 3 + p.getZ(i) * 2) * 0.12); c.setXYZ(i, c.getX(i) * k, c.getY(i) * (k * 0.97 + 0.03), c.getZ(i) * k); } };   // wet and weedy at the waterline
  for (const [w, o] of [[1.35, 0.2], [1.6, 1.9]]) {   // two courses, the outer one lower and heavier
    for (let z = -509; z <= -346; z += w * 1.35) armour(345.1 - o + rnd() * 0.7, z + rnd(), w * (0.8 + rnd() * 0.5));
    for (let x = 346; x <= 440; x += w * 1.35) armour(x + rnd(), -510 - o + rnd() * 0.7, w * (0.8 + rnd() * 0.5));
    for (let x = 346; x <= 397; x += w * 1.35) armour(x + rnd(), -344.9 + o - rnd() * 0.7, w * (0.8 + rnd() * 0.5));
  }
  armour(398.8, -350, 2.0);
  // quay wall + promenade
  for (const z of [-390, -384, -378, ...BERTHS[3].cleats.map(c => c[1])]) cyl(0.28, 0.34, 0.5, 0x2b2f33, 441.4, 1.56, z);   // bollards
  for (const z of [-387, -381]) { box(442.2, 1.56, z - 0.7, 443.8, 1.72, z + 0.7, 0xb9b2a2); box(442.7, 1.72, z - 0.32, 443.3, 3.05, z + 0.32, 0xe9e7e0); box(442.68, 2.95, z - 0.34, 443.32, 3.25, z + 0.34, 0x9c2a22); box(442.66, 2.35, z - 0.22, 442.7, 2.75, z + 0.22, 0x1b2026);   // fuel pumps: body, header, display, hose
    const hose = new THREE.TorusGeometry(0.32, 0.028, 6, 14, Math.PI); hose.rotateZ(Math.PI); part(hose, 0x17181a, 443.0, 2.45, z + 0.36); }
  { const x0 = 446, x1 = 449, z0 = -386, z1 = -382; box(x0, 1.56, z0, x1, 2.55, z1, 0xe6dfcf); for (const [x, z] of [[x0, z0], [x1 - 0.14, z0], [x0, z1 - 0.14], [x1 - 0.14, z1 - 0.14], [x0, (z0 + z1) / 2]]) box(x, 2.55, z, x + 0.14, 4.0, z + 0.14, 0xf3efe6);   // kiosk: glazed on all sides, wide eaves
    box(x0 + 0.05, 2.55, z0 + 0.05, x1 - 0.05, 3.95, z1 - 0.05, 0x1f2a33); box(x0 - 0.05, 2.5, z0 - 0.05, x1 + 0.05, 2.6, z1 + 0.05, 0xcfc6b2); box(x0 - 0.5, 4.0, z0 - 0.5, x1 + 0.5, 4.14, z1 + 0.5, 0x3a5a72); box(x0 - 0.35, 4.14, z0 - 0.35, x1 + 0.35, 4.26, z1 + 0.35, 0xe9e4d8); }
  // pontoons: spine + fingers (grey floating decks) with cleats
  const planks = [[365, 0.1, -499.2, 440, 0.38, -496.6]], pile = (x, z) => { cyl(0.16, 0.16, 4.2, 0x4a4038, x, -1.6, z, 9); part(new THREE.ConeGeometry(0.19, 0.22, 9), 0xe8e4da, x, 2.7, z); };
  box(365, -0.2, -499.1, 440, 0.1, -496.7, 0x5d6266);
  for (const s of SPINES) {
    box(s.x - SP + 0.08, -0.2, Z0 - 2, s.x + SP - 0.08, 0.1, Z0 + 8 * PITCH + 2, 0x5d6266); planks.push([s.x - SP, 0.1, Z0 - 2, s.x + SP, 0.38, Z0 + 8 * PITCH + 2]);
    for (let k = 0; k <= 8; k++) {
      const z = Z0 + k * PITCH;
      for (const [on, d] of [[s.east, 1], [s.west, -1]]) if (on) {
        const a = s.x + d * SP, b = a + d * FL;
        box(Math.min(a, b), -0.2, z - FW / 2 + 0.05, Math.max(a, b), 0.1, z + FW / 2 - 0.05, 0x5d6266); planks.push([Math.min(a, b), 0.1, z - FW / 2, Math.max(a, b), 0.37, z + FW / 2]); pile(b + d * 0.05, z);
        box(a - d * 0.45 - 0.11, 0.38, z - 0.11, a - d * 0.45 + 0.11, 1.38, z + 0.11, 0xe4e6e6); box(a - d * 0.45 - 0.12, 1.38, z - 0.12, a - d * 0.45 + 0.12, 1.5, z + 0.12, 0x2d5f8a);   // shore-power pedestal
        for (const f of [0.25, 0.7]) box(a + d * FL * f - 0.15, 0.35, z - 0.06, a + d * FL * f + 0.15, 0.47, z + 0.06, 0xc7ccd0);
      }
    }
  }
  // light towers: red (port, on the hook head) and green (starboard, on the quay corner)
  const tower = (x, z, y0, col) => { cyl(1.5, 1.8, 1.0, 0xcfcac0, x, y0, z, 24); cyl(1.0, 1.35, 6.0, col, x, y0 + 1.0, z, 24); cyl(1.6, 1.4, 0.35, 0x303438, x, y0 + 7.0, z, 24);
    cyl(0.62, 0.62, 1.2, 0x222629, x, y0 + 7.35, z, 8);
    for (let i = 0; i < 12; i++) { const a = i / 6 * Math.PI, c = Math.cos(a), s = Math.sin(a); box(x + c * 1.52 - 0.025, y0 + 7.35, z + s * 1.52 - 0.025, x + c * 1.52 + 0.025, y0 + 8.35, z + s * 1.52 + 0.025, 0x303438); }   // gallery rail, door, windows
    for (const h of [7.85, 8.33]) { const t = new THREE.TorusGeometry(1.52, 0.028, 5, 28); t.rotateX(Math.PI / 2); part(t, 0x303438, x, y0 + h, z); } cyl(1.42, 1.5, 0.22, 0xd8d3c8, x, y0 + 1.0, z, 20); for (const [h, k] of [[1.1, 1.9], [3.6, 0.7], [5.2, 0.7]]) box(x - 1.42 + h * 0.055, y0 + h, z - 0.36, x - 1.0, y0 + h + k, z + 0.36, 0x23282c); part(new THREE.ConeGeometry(1.0, 0.8, 8), 0x303438, x, y0 + 8.95, z); };
  tower(394, -350, 2.9, 0xb23a2c); tower(444.5, -349, 1.56, 0x2f8048);
  // street lamps along the promenade (heads are instanced below)
  const LAMPS = []; for (let z = -496; z <= -356; z += 14) LAMPS.push(z);
  for (const z of LAMPS) { for (const [r0, r1, h, y] of [[0.16, 0.2, 0.45, 1.56], [0.09, 0.15, 0.35, 2.01], [0.05, 0.07, 2.85, 2.3], [0.16, 0.07, 0.12, 5.1], [0.04, 0.27, 0.2, 5.52]]) cyl(r0, r1, h, 0x22282b, 446.7, y, z, 10); }
  cyl(0.06, 0.08, 10, 0xe8e6e0, 453.6, 1.56, -396.6, 6);   // flagpole by the harbour office (its flag: harbour.js)
  const stat = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }));
  stat.name = 'marinaStatic'; group.add(stat);

  const town = createTown({ group, groundHeight, mobile: matchMedia('(pointer: coarse)').matches, keepOff: LIGHTHOUSE });
  town.blocks(masonry, town.stone, 2.9); town.blocks(kerb, town.pave, 4);
  { const t = teakTexture(true); if (t) t.rotation = Math.PI / 2; town.blocks(planks, new THREE.MeshStandardMaterial({ map: t, color: 0xb9aa94, roughness: 0.9 }), 1.9); }

  // ---- moored boats (instanced hull + mast; harbour.js rocks them) filling most finger berths
  const boats = [], obsBoats = [], fleet = { boats: [], yacht: null };
  { const r = mulberry(2024), HC = [0xf5f5f1, 0xf5f5f1, 0xf5f5f1, 0x1d3557, 0xb3212a, 0xe9e2c8, 0x2f6f4f, 0x8aa6c1, 0xffffff, 0x222b36];
    for (const s of SPINES) for (const [on, d] of [[s.east, 1], [s.west, -1]]) if (on) for (let k = 0; k < 8; k++) {
      if ((s.x === 405 && d === -1 && k === 7) || (s.x === 365 && k === 7)) continue;          // visitor berths stay free
      if (r() < 0.22) continue;
      const loa = 7.6 + r() * 2.9, beam = Math.min(3.1, 0.29 * loa + 0.4), zc = Z0 + k * PITCH + PITCH / 2 + (r() - 0.5) * 0.3, edge = s.x + d * SP;
      const bowIn = r() < 0.22, cx = edge + d * (0.45 + loa / 2), th = (d > 0) !== bowIn ? -Math.PI / 2 : Math.PI / 2;
      boats.push({ x: cx, z: zc, th, loa, beam, col: HC[(r() * HC.length) | 0], mast: loa * 1.25, edge, d });
      obsBoats.push({ x0: cx - loa * 0.46, z0: zc - beam / 2, x1: cx + loa * 0.46, z1: zc + beam / 2, boat: true });
    }
    boats.push({ x: 436.5, z: -481, th: 0, loa: 22, beam: 5.6, col: 0xf5f5f1, mast: 0, big: true });
    obsBoats.push({ x0: 433.7, z0: -492, x1: 439.3, z1: -470, boat: true }); }
  { // the same models as the other players' boats, one instanced set per type; the paint of hull, cove stripe and sail cover is per boat. Sails stowed under covers.
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), sets = new Map();
    boats.forEach((b, i) => { if (b.big) return; b.id = b.loa > 9.4 && i % 2 ? 'hanse460' : 'sloop'; if (b.id !== 'sloop') b.col = 0xf4f4f0; const key = b.id + '|' + b.col; if (!sets.has(key)) sets.set(key, []); sets.get(key).push(b); });
    for (const [key, list] of sets) { const cover = [0x22405f, 0x7d2a2a, 0x3d4a50, 0xcfc4ab][sets.size * 7 + key.length & 3]; for (const b of list) b.cover = cover; fleet.boats.push(...list); }
    for (const id of ['sloop', 'hanse460']) {
      const list = fleet.boats.filter((b) => b.id === id), T = boatParts(id), own = (b) => b.col === 0xf5f5f1, white = (m) => { const w = m.clone(); w.color.setHex(0xffffff); return w; };
      const share = () => { const g = new THREE.BufferGeometry(); g.attributes = T.hull.attributes; g.setIndex(T.hull.index); return g; }, Z = T.hull.groups, rest = share(), zone = (k) => { const g = share(); g.setDrawRange(Z[k].start, Z[k].count); return g; };   // the hull is painted in zones: 2 topsides, 3 cove stripe
      for (const k of [0, 1, 4]) rest.addGroup(Z[k].start, Z[k].count, k);
      for (const [g, mat, dry, paint] of [[rest, T.mats], [zone(2), white(T.mats[2]), false, (b) => own(b) ? C.copy(T.mats[2].color) : C.setHex(b.col)], [zone(3), white(T.mats[3]), false, (b) => own(b) ? C.copy(T.mats[3].color) : C.setHex(0xe8e4d8)],
        [T.trim, T.trimMat, true], [T.dark, T.darkMat, true], [T.mast, T.alu, true], [T.canvas, T.canvasMat, true], [T.stowed, new THREE.MeshStandardMaterial({ roughness: 0.9 }), true, (b) => C.setHex(b.cover)]]) {
        const im = new THREE.InstancedMesh(g, mat, list.length); im.name = 'moored'; if (dry) im.userData.thinWater = false;   // (stays out of the water's depth pass)
        list.forEach((b, i) => { const s = b.loa / T.D.loa; M.compose(P.set(b.x, 0, b.z), Q.setFromAxisAngle(UP, b.th), S.set(s, s, s)); im.setMatrixAt(i, M); if (paint) im.setColorAt(i, paint(b)); (b.parts ||= []).push([im, i]); b.D = T.D; }); im.computeBoundingSphere(); group.add(im); } }
    const b = boats.find((q) => q.big), y = motorYacht(b.loa, b.beam); y.position.set(b.x, 0, b.z); group.add(y); fleet.yacht = y; }
  obst.push(...obsBoats);

  // ---- lights: lamp heads (instanced glow), harbour towers (flashing) + sprites
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc070 }), lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.19, 12, 9), lampMat, LAMPS.length + town.lamps.length);
  [...LAMPS.map((z) => [446.7, 5.4, z]), ...town.lamps].forEach((p, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(...p))); lamps.computeBoundingSphere(); group.add(lamps);
  const mkLight = (x, y, z, rgb) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...rgb) }), m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), mat); m.position.set(x, y, z);
    const sm = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(...rgb), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true }), sp = new THREE.Sprite(sm); sp.position.copy(m.position);
    group.add(m, sp); return { mat, sm, sp, rgb };
  };
  const redL = mkLight(394, 2.9 + 7.95, -350, [1, 0.08, 0.04]), greenL = mkLight(444.5, 1.56 + 7.95, -349, [0.05, 1, 0.25]);

  // ---- target berth highlight (pre-built ribbon per berth, shared material, swap geometry)
  const ribbons = berths.map(b => {
    const v = [], ix = [], y = 0.12, t = 0.22;
    const quad = (a, c, d, e) => { const o = v.length / 3; v.push(...a, ...c, ...d, ...e); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    const x0 = b.cx - b.hx, x1 = b.cx + b.hx, z0 = b.cz - b.hz, z1 = b.cz + b.hz;
    quad([x0, y, z0], [x1, y, z0], [x1, y, z0 + t], [x0, y, z0 + t]); quad([x0, y, z1 - t], [x1, y, z1 - t], [x1, y, z1], [x0, y, z1]);
    quad([x0, y, z0 + t], [x0 + t, y, z0 + t], [x0 + t, y, z1 - t], [x0, y, z1 - t]); quad([x1 - t, y, z0 + t], [x1, y, z0 + t], [x1, y, z1 - t], [x1 - t, y, z1 - t]);
    const hl = (Math.abs(b.ax) > 0 ? b.hx : b.hz), w = 0.07;                                          // centre line from the open end to the middle
    if (Math.abs(b.ax) > 0) { const a = b.cx - b.ax * hl, c = b.cx; quad([Math.min(a, c), y, b.cz - w], [Math.max(a, c), y, b.cz - w], [Math.max(a, c), y, b.cz + w], [Math.min(a, c), y, b.cz + w]); }
    else { const a = b.cz - b.az * hl, c = b.cz; quad([b.cx - w, y, Math.min(a, c)], [b.cx + w, y, Math.min(a, c)], [b.cx + w, y, Math.max(a, c)], [b.cx - w, y, Math.max(a, c)]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeBoundingSphere(); return g;
  });
  const ribMat = new THREE.MeshBasicMaterial({ color: 0x3dff9a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  const ribbon = new THREE.Mesh(ribbons[0], ribMat); ribbon.renderOrder = 6; ribbon.frustumCulled = false; group.add(ribbon);

  // ---- mooring lines (hidden until secured): 5 ropes, each 2 segments with a little sag
  const NL = 5, rg = new THREE.CylinderGeometry(0.035 * Math.sqrt(K), 0.035 * Math.sqrt(K), 1, 5); rg.translate(0, 0.5, 0);
  const ropes = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9 }), NL * 2);
  ropes.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ropes.frustumCulled = false; ropes.visible = false; group.add(ropes);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), UPV = new THREE.Vector3(0, 1, 0);
  function seg(i, a, b) { _d.subVectors(b, a); const l = _d.length() || 1e-3; _q.setFromUnitVectors(UPV, _d.multiplyScalar(1 / l)); _s.set(1, l, 1); _m.compose(a, _q, _s); ropes.setMatrixAt(i, _m); }

  // ---- fenders: 4 per side, parented to the yacht (hidden when stowed)
  const fenders = new THREE.Group(); fenders.name = 'fenders'; fenders.visible = false; yacht.group.add(fenders);
  const fPivots = [];
  { const fk = Math.pow(K, 0.7), len = 0.65 * fk, rad = 0.11 * fk, drop = 0.28 * fk;
    const mk = (hex) => { const g = new THREE.CapsuleGeometry(rad, len, 4, 10).toNonIndexed(); g.deleteAttribute('uv'); g.translate(0, -drop - len / 2 - rad, 0); const c = C(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    const line = new THREE.CylinderGeometry(0.012 * fk, 0.012 * fk, drop + rad, 4).toNonIndexed(); line.deleteAttribute('uv'); line.translate(0, -(drop + rad) / 2, 0);
    { const c = C(0x333333), n = line.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } line.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
    for (const [i, fr] of [0.32, 0.46, 0.6, 0.74].entries()) for (const sx of [-1, 1]) {
      const z = HULL.bowZ + (HULL.sternZ - HULL.bowZ) * fr, geo = mergeGeometries([mk(i % 2 ? 0xf2f4f6 : 0xf2f4f6), line]);
      const m = new THREE.Mesh(geo, mat); m.position.set(sx * (HULL.beam(z) * 0.97 + 0.04), HULL.sheerY(z) - 0.02, z); m.userData = { sx, ph: i * 1.7 + (sx > 0 ? 0.9 : 0) }; fenders.add(m); fPivots.push(m);
    }
    // blue band on each fender: second merged geometry is overkill; tint comes from the lines + a blue cap
    const capG = new THREE.CylinderGeometry(rad * 1.02, rad * 1.02, len * 0.22, 10).toNonIndexed(); capG.deleteAttribute('uv'); capG.translate(0, -drop - len / 2 - rad, 0);
    { const c = C(0x1f5fbf), n = capG.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } capG.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    for (const m of fPivots) { const g = mergeGeometries([m.geometry, capG]); m.geometry = g; } }

  // ---------------------------------------------------------------- collision (hull polygon vs axis-aligned boxes, SAT)
  const HF = [0, 0.1, 0.25, 0.45, 0.65, 0.85, 1], NV = HF.length * 2 - 1, hpx = new Float64Array(NV), hpz = new Float64Array(NV);   // body frame x, z (relative to COM)
  { const com = yacht.com; let i = 0;
    for (const f of HF) { const z = HULL.bowZ + (HULL.sternZ - HULL.bowZ) * f; hpx[i] = HULL.beam(z); hpz[i++] = z - com.z; }
    for (let j = HF.length - 1; j >= 1; j--) { const z = HULL.bowZ + (HULL.sternZ - HULL.bowZ) * HF[j]; hpx[i] = -HULL.beam(z); hpz[i++] = z - com.z; } }
  const HX = new Float64Array(NV), HZ = new Float64Array(NV);
  let fendersOut = false, moored = null, entered = false, outT = 0, fastOut = 0, faults = 0, fendersAtEntry = false;
  const run = { t0: 0, contacts: 0, hard: 0, maxKn: 0 };
  let lastContact = -9, T = 0, msgT = 0, tipT = 0;
  const heading = () => yacht.telemetry.heading || 0;
  function hullWorld() { const h = heading(), c = Math.cos(h), s = Math.sin(h), p = yacht.pos;
    for (let i = 0; i < NV; i++) { HX[i] = p.x + hpx[i] * c - hpz[i] * s; HZ[i] = p.z + hpx[i] * s + hpz[i] * c; } }
  let sNx = 0, sNz = 0, sPen = 0, sCx = 0, sCz = 0;
  function sat(b) {
    let best = 1e9, bx = 0, bz = 0, mn = 1e9, mx = -1e9, hcx = 0, hcz = 0;
    for (let i = 0; i < NV; i++) { hcx += HX[i]; hcz += HZ[i]; mn = Math.min(mn, HX[i]); mx = Math.max(mx, HX[i]); }
    hcx /= NV; hcz /= NV;
    let ov = Math.min(mx - b.x0, b.x1 - mn); if (ov <= 0) return false; best = ov; bx = hcx < (b.x0 + b.x1) / 2 ? -1 : 1; bz = 0;
    mn = 1e9; mx = -1e9; for (let i = 0; i < NV; i++) { mn = Math.min(mn, HZ[i]); mx = Math.max(mx, HZ[i]); }
    ov = Math.min(mx - b.z0, b.z1 - mn); if (ov <= 0) return false; if (ov < best) { best = ov; bx = 0; bz = hcz < (b.z0 + b.z1) / 2 ? -1 : 1; }
    const bcx = (b.x0 + b.x1) / 2, bcz = (b.z0 + b.z1) / 2;
    for (let i = 0; i < NV; i++) {
      const j = (i + 1) % NV, ex = HX[j] - HX[i], ez = HZ[j] - HZ[i], l = Math.hypot(ex, ez); if (l < 1e-6) continue;
      let nx = ez / l, nz = -ex / l, a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
      for (let k = 0; k < NV; k++) { const d = HX[k] * nx + HZ[k] * nz; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (let k = 0; k < 4; k++) { const d = ((k & 1) ? b.x1 : b.x0) * nx + ((k & 2) ? b.z1 : b.z0) * nz; c0 = Math.min(c0, d); c1 = Math.max(c1, d); }
      ov = Math.min(a1 - c0, c1 - a0); if (ov <= 0) return false;
      if (ov < best) { best = ov; if ((hcx - bcx) * nx + (hcz - bcz) * nz < 0) { nx = -nx; nz = -nz; } bx = nx; bz = nz; }
    }
    sNx = bx; sNz = bz; sPen = best;
    let dm = 1e9; for (let i = 0; i < NV; i++) { const d = HX[i] * bx + HZ[i] * bz; if (d < dm) { dm = d; sCx = HX[i]; sCz = HZ[i]; } }
    return true;
  }
  const K2 = Math.pow(0.28 * LOA, 2);
  function collide(dt) {
    const p = yacht.pos, v = yacht.vel, R = LOA * 0.62 + 1;
    let any = false;
    for (let n = 0; n < obst.length; n++) {
      const b = obst[n];
      if (p.x < b.x0 - R || p.x > b.x1 + R || p.z < b.z0 - R || p.z > b.z1 + R) continue;
      hullWorld(); if (!sat(b)) continue;
      any = true;
      const push = Math.min(sPen + 0.01, 1.5); p.x += sNx * push; p.z += sNz * push;
      const rx = sCx - p.x, rz = sCz - p.z, w = yacht.w.y, vcx = v.x + w * rz, vcz = v.z - w * rx, vn = vcx * sNx + vcz * sNz;
      if (vn < 0) {
        const kn = -vn * KN, tau = rz * sNx - rx * sNz, e = fendersOut ? 0.04 : 0.22, j = -(1 + e) * vn / (1 + tau * tau / K2);
        v.x += j * sNx; v.z += j * sNz; yacht.w.y += clamp(j * tau / K2, -0.8, 0.8);
        if (kn > 0.2 && T - lastContact > 0.4) contact(kn);
      }
      const dmp = Math.exp(-1.5 * dt); v.x *= dmp; v.z *= dmp; yacht.w.y *= Math.exp(-1.0 * dt);
    }
    if (any) yacht._syncGroup();
  }
  function contact(kn) {
    lastContact = T; const hard = kn > (fendersOut ? 2 : 0.7);
    if (entered && !moored) { run.contacts++; run.maxKn = Math.max(run.maxKn, kn); if (hard) run.hard++; }
    if (hard) { toast(tr('Hard contact! ({0} kn)', kn.toFixed(1)), true); thud(kn); } else if (fendersOut) squeak(kn); else knock(kn);
  }

  // ---------------------------------------------------------------- sound (own context, quiet; follows the water mute)
  let ac = null, nb = null;
  const initAudio = () => { if (ac) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ac = new AC(); nb = ac.createBuffer(1, ac.sampleRate >> 1, ac.sampleRate);
    const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; };
  function tone(f0, f1, dur, vol, type = 'sine', noiseF = 0) {
    if (!ac || isMuted()) return; if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
    if (noiseF) { const s = ac.createBufferSource(), lp = ac.createBiquadFilter(), ng = ac.createGain(); s.buffer = nb; lp.type = 'lowpass'; lp.frequency.value = noiseF; ng.gain.setValueAtTime(vol * 0.9, t); ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(lp); lp.connect(ng); ng.connect(ac.destination); s.start(t); s.stop(t + dur); }
  }
  const thud = (kn) => tone(110, 38, 0.35, clamp(0.25 + kn * 0.12, 0.25, 0.7), 'sine', 500);
  const knock = (kn) => tone(190, 90, 0.12, 0.12 + kn * 0.05, 'triangle', 700);
  const squeak = (kn) => { tone(520, 880, 0.22, 0.05 + kn * 0.015, 'triangle'); tone(180, 120, 0.15, 0.1, 'sine', 400); };

  // ---------------------------------------------------------------- HUD (left column under the sound buttons; collapsible)
  const st = document.createElement('style');
  st.textContent = `#marina{width:248px}
  #marina .mb button{font-size:11px;letter-spacing:.05em;padding:4px 8px;margin:4px 3px 0 0}#marina .mb button.on{border-color:var(--acc);color:var(--acc)}
  #marina .k{color:var(--dim)}#marina .how{color:var(--dim);font-size:11px;margin-top:6px;border-top:1px solid rgba(255,255,255,.07);padding-top:5px}
  #marToast{flex:none;padding:8px 14px;border-radius:var(--r);background:var(--glass);color:var(--fg);font-size:13px;text-align:center;pointer-events:none;opacity:0;transition:opacity .3s}
  #marToast.bad{background:rgba(120,20,20,.9)}
  #marCard{position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);z-index:26;min-width:260px;padding:14px 18px;display:none;pointer-events:auto}
  #marCard h3{margin:0 0 6px;font-size:15px;letter-spacing:.06em;font-weight:600}#marCard .stars{font-size:28px;color:#ffd24a;letter-spacing:4px}
  #marCard .r{display:flex;justify-content:space-between;gap:20px;font-size:12px;padding:2px 0;border-top:1px solid rgba(255,255,255,.07)}#marCard button{font-size:11px;margin-top:8px;padding:6px 14px}`;
  document.head.appendChild(st);
  const hud = document.createElement('div'); hud.id = 'marina'; hud.className = 'panel col';
  hud.innerHTML = `<div class="mh">MARINA</div><div class="mb"><button id="mGo" title="Teleport to the harbour entrance, under engine, sails stowed">GO TO MARINA</button>
  <div><span class="k">TARGET</span> <span id="mTgt"></span> <button id="mNext" title="Cycle target berth (4)">4 NEXT</button></div>
  <div><span class="k">LINES</span> <span id="mLines">not secured</span> <button id="mThrow" title="Throw / cast off mooring lines (5)">5 THROW LINES</button></div>
  <div><span class="k">FENDERS</span> <span id="mFend">STOWED</span> <button id="mFb" title="Fenders out / stowed (6)">6 FENDERS</button></div>
  <div class="how" data-i18n="marina">Approach slowly under engine (lever to neutral / astern - mind prop walk). Enter between the red (port) and green (starboard) lights, aim for the green outline, stop &lt; 0.5 kn aligned, then press <b>5</b> to throw lines. Fenders out (<b>6</b>) make contacts soft.</div></div>`;
  localize(hud); document.body.appendChild(hud);
  const toastEl = document.createElement('div'); toastEl.id = 'marToast'; document.body.appendChild(toastEl);
  const card = document.createElement('div'); card.id = 'marCard'; card.className = 'panel'; document.body.appendChild(card);
  const $ = (id) => hud.querySelector('#' + id), eTgt = $('mTgt'), eLines = $('mLines'), eFend = $('mFend'), bFb = $('mFb'), bTh = $('mThrow');
  hud.querySelector('.mh').onclick = () => hud.classList.toggle('col');
  for (const [id, fn] of [['mGo', () => goTo()], ['mNext', () => cycle()], ['mThrow', () => throwLines()], ['mFb', () => setFenders(!fendersOut)]]) {
    const b = $(id); b.addEventListener('pointerdown', e => e.stopPropagation()); b.addEventListener('click', () => { initAudio(); fn(); b.blur(); }); }
  function toast(s, bad = false) { toastEl.textContent = s; toastEl.classList.toggle('bad', bad); toastEl.style.opacity = 1; msgT = 2.8; }

  // ---------------------------------------------------------------- targets, fenders, lines
  let target = 0;
  const tName = () => tr(berths[target].name);
  function cycle() { target = (target + 1) % berths.length; ribbon.geometry = ribbons[target]; refreshHud(); toast(tr('Target: {0}', tName())); }
  function setFenders(on) { fendersOut = on; fenders.visible = on; refreshHud(); toast(tr(on ? 'Fenders out' : 'Fenders stowed')); }
  function refreshHud() {
    eTgt.textContent = tName(); eLines.textContent = moored ? tr('SECURED {0}', moored.b.id) : tr('not secured'); bTh.textContent = tr(moored ? '5 CAST OFF' : '5 THROW LINES');
    eFend.textContent = tr(fendersOut ? 'OUT' : 'STOWED'); bFb.classList.toggle('on', fendersOut);
  }
  function goTo() {
    cast(false); const h = 0; yacht.reset({ x: 418.5, z: -300, heading: h, speed: 1.2 });
    controls.mainReef = 3; controls.jibFurl = 1; controls.spinnaker = false; controls.throttle = 0.15; if (!controls.engineOn) pressKey('KeyI');
    entered = false; toast(tr('At the harbour entrance - engine on, sails stowed. Aim between the lights.'));
  }
  const tv = new THREE.Vector3(), anchors = [];
  { const bz = HULL.bowZ * 0.93, sz = HULL.sternZ * 0.93, hb = (z) => HULL.beam(z) * 0.9;
    for (const [x, z] of [[0, bz], [-0.6 * hb(sz), sz], [0.6 * hb(sz), sz], [-hb(0), 0], [hb(0), 0]]) anchors.push(new THREE.Vector3(x, HULL.sheerY(z), z)); }
  function anchorW(i, out) { return out.copy(anchors[i]).applyMatrix4(yacht.group.matrixWorld); }
  function throwLines() {
    if (moored) { cast(true); return; }
    const p = yacht.pos, spd = Math.hypot(yacht.vel.x, yacht.vel.z) * KN, h = heading(), fx = Math.sin(h), fz = -Math.cos(h);
    let b = null, along = 0, across = 0;
    const order = [berths[target], ...berths.filter((_, i) => i !== target)];
    for (const q of order) { const dx = p.x - q.cx, dz = p.z - q.cz; along = dx * q.ax + dz * q.az; across = -dx * q.az + dz * q.ax; if (Math.abs(along) <= q.tA && Math.abs(across) <= q.tC) { b = q; break; } }
    if (!b) { toast(tr('Not in a berth - bring the boat inside the green outline first'), true); return; }
    if (spd > 0.5) { toast(tr('Too fast to throw lines ({0} kn, max 0.5)', spd.toFixed(1)), true); return; }
    const align = Math.acos(clamp(Math.abs(fx * b.ax + fz * b.az), 0, 1)) * 180 / Math.PI;
    if (align > b.alignTol) { toast(tr('Not aligned with the berth ({0} deg off, max {1})', align.toFixed(0), b.alignTol), true); return; }
    const cl = b.cleats.map(c => new THREE.Vector3(c[0], b.type === 'quay' ? 1.9 : 0.45, c[1])), pick = [];
    for (let i = 0; i < NL; i++) { anchorW(i, tv); let bd = 1e9, bc = cl[0]; for (const c of cl) { const d = tv.distanceToSquared(c); if (d < bd) { bd = d; bc = c; } } pick.push(bc); }
    moored = { b, x: p.x, z: p.z, h, cl: pick }; controls.throttle = 0; ropes.visible = true;
    // score: 100 - time over 90 s (1 pt / 6 s, max 15) - speed of worst contact - hard contacts - soft contacts - alignment - offset; fenders bonus / fault
    const time = T - run.t0, off = Math.abs(across), sc = {
      time: entered ? time : 0, maxKn: run.maxKn, contacts: run.contacts, hard: run.hard, align, off };
    let s = 100 - clamp((sc.time - 90) / 6, 0, 15) - clamp((sc.maxKn - 0.5) * 12, 0, 25) - Math.min(run.hard * 12, 36) - Math.min(run.contacts - run.hard, 5) * 2 - clamp(align * 0.6, 0, 15) - clamp(off * 4, 0, 10);
    const bonus = fendersAtEntry ? 5 : 0, pen = faults > 0 ? 5 : 0; s = clamp(Math.round(s + bonus - pen), 0, 100); const stars = s >= 85 ? 3 : s >= 65 ? 2 : s >= 40 ? 1 : 0;
    const m = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
    card.innerHTML = `<h3>${tr('SECURED {0}', '- ' + tr(b.name))}</h3><div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <div class="r"><span>Score</span><b>${s} / 100</b></div>
      <div class="r"><span>Entrance to lines</span><span>${entered ? m(time) : tr('n/a (started inside)')}</span></div>
      <div class="r"><span>Max contact speed</span><span>${run.maxKn.toFixed(1)} ${tr('kn')}</span></div>
      <div class="r"><span>Contacts (hard)</span><span>${run.contacts} (${run.hard})</span></div>
      <div class="r"><span>Alignment error</span><span>${tr('{0} deg, {1} m off-centre', align.toFixed(1), off.toFixed(1))}</span></div>
      <div class="r"><span>Fenders</span><span>${tr(fendersAtEntry ? 'out before entering (+5)' : 'not out at entry')}${pen ? tr(', left out at sea (-5)') : ''}</span></div>
      <button id="mcClose">CLOSE</button> <button id="mcOff">CAST OFF</button>`;
    localize(card); card.style.display = 'block'; card.querySelector('#mcClose').onclick = () => { card.style.display = 'none'; }; card.querySelector('#mcOff').onclick = () => cast(true);
    card.querySelector('#mcClose').onpointerdown = card.querySelector('#mcOff').onpointerdown = e => e.stopPropagation();
    faults = 0; refreshHud(); toast(tr('Lines secured')); state.last = { score: s, stars, ...sc };
  }
  function cast(msg) {
    if (!moored) return; moored = null; ropes.visible = false; card.style.display = 'none'; refreshHud(); if (msg) toast(tr('Lines cast off'));
    run.t0 = T; run.contacts = run.hard = 0; run.maxKn = 0; entered = true; fendersAtEntry = fendersOut;   // start a fresh attempt
  }
  const state = { last: null, get moored() { return moored?.b.id ?? null; }, get fenders() { return fendersOut; }, get run() { return run; }, get entered() { return entered; } };

  addEventListener('pointerdown', initAudio, { once: true });
  addEventListener('keydown', e => {
    if (e.repeat || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName || '')) return;
    initAudio();
    if (e.code === 'Digit4' || e.code === 'Numpad4') cycle();
    else if (e.code === 'Digit5' || e.code === 'Numpad5') throwLines();
    else if (e.code === 'Digit6' || e.code === 'Numpad6') setFenders(!fendersOut);
    else if (e.code === 'KeyR') { cast(false); entered = false; }
  });
  refreshHud();

  // lamplight on the promenade: one additive disc under each lamp
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffa250, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), poolMat, LAMPS.length);
  LAMPS.forEach((z, i) => pools.setMatrixAt(i, new THREE.Matrix4().makeTranslation(447.5, 1.6, z))); pools.computeBoundingSphere(); group.add(pools);

  // ---------------------------------------------------------------- per-frame
  let hudT = 0;
  function update(dt, t) {
    T = t; const p = yacht.pos;
    const near = p.x > 320 && p.x < 480 && p.z > -530 && p.z < -300;
    // lights: flashing towers (Fl 4s, 0.9 s on; green offset 2 s), lamp glow follows the fog-derived darkness
    { const f = scene.fog, dk = f ? clamp(1 - (0.299 * f.color.r + 0.587 * f.color.g + 0.114 * f.color.b) * 2.2, 0, 1) : 0;
      for (const [L, off] of [[redL, 0], [greenL, 2]]) { const on = ((t + off) % 4) < 0.9, k = on ? 2.5 : 0.35; L.mat.color.setRGB(L.rgb[0] * k, L.rgb[1] * k, L.rgb[2] * k); L.sm.opacity = on ? 0.45 + 0.45 * dk : 0.15; L.sp.scale.setScalar(on ? 5 + 8 * dk : 3); }
      lampMat.color.setRGB(1, 0.72, 0.38).multiplyScalar(0.9 + 1.6 * dk); town.night(ss(0.25, 0.8, dk)); poolMat.opacity = 0.34 * ss(0.25, 0.8, dk); pools.visible = poolMat.opacity > 0.01; }
    if (near) {
      ribMat.opacity = 0.55 + 0.35 * Math.sin(t * 3); ribbon.visible = !moored;
      collide(dt);
      const inB = p.x > 354 && p.x < 440 && p.z > -501 && p.z < -354;
      if (inB && !entered) { entered = true; run.t0 = t; run.contacts = run.hard = 0; run.maxKn = 0; fendersAtEntry = fendersOut; toast(tr('Harbour entered - mooring timer running')); }
      else if (!inB && entered && !moored) { if ((outT += dt) > 4) { entered = false; outT = 0; } } else outT = 0;
      if (moored) {   // spring-like constraint to the berth + damping; ropes follow the deck anchors
        const v = yacht.vel, e = heading() - moored.h, ew = Math.atan2(Math.sin(e), Math.cos(e));
        v.x += (-1.4 * (p.x - moored.x) - 2.4 * v.x) * dt; v.z += (-1.4 * (p.z - moored.z) - 2.4 * v.z) * dt;
        yacht.w.y += (1.6 * ew - 2.6 * yacht.w.y) * dt;
        for (let i = 0; i < NL; i++) { anchorW(i, _a); const c = moored.cl[i]; _b.set((_a.x + c.x) / 2, (_a.y + c.y) / 2 - 0.2, (_a.z + c.z) / 2);   // sagging rope: anchor -> middle -> cleat
          seg(i * 2, _a, _b); seg(i * 2 + 1, _b, c); }
        ropes.instanceMatrix.needsUpdate = true;
      }
    } else {
      outT = 0; if (entered && !moored) entered = false;
      const sp = Math.hypot(yacht.vel.x, yacht.vel.z);
      if (fendersOut && sp > 2.06) { if ((fastOut += dt) > 8) { fastOut = -40; faults++; toast(tr('Fenders still out - stow them (6) when under way')); } } else fastOut = fastOut < 0 ? Math.min(0, fastOut + dt) : 0;
    }
    if (fendersOut) { const sp = Math.hypot(yacht.vel.x, yacht.vel.z);
      for (const m of fPivots) { const u = m.userData; m.rotation.z = u.sx * (0.1 + 0.05 * Math.sin(t * 1.6 + u.ph) * (1 + sp)); m.rotation.x = 0.06 * Math.sin(t * 1.3 + u.ph * 1.3) * (1 + sp * 0.5); } }
    if (msgT > 0 && (msgT -= dt) <= 0) toastEl.style.opacity = 0;
    if ((hudT -= dt) <= 0) { hudT = 0.25; refreshHud(); }
  }

  const marks = [
    { x: 394, z: -350, label: 'Fl R 4s', kind: 'light', color: '#e03a2a', next: false },
    { x: 444.5, z: -349, label: 'Fl G 4s', kind: 'light', color: '#1fae46', next: false },
    { x: 395, z: -427, label: tr('Marina'), kind: 'light', color: '#4a7fd0', next: false },
  ];
  return { update, marks, state, goTo, setFenders, cycle, throwLines, berths, group, fleet, seats: town.seats, solid: obst.slice(0, nStatic),
    houses: town.houses.map(({ f, w, d }) => [f.x - f.n[0] * d / 2, f.z - f.n[1] * d / 2, w / 2, d / 2, Math.atan2(f.T[1], f.T[0])]) };   // both for the chart
}
