// marina.js - coastal town + marina on the west shore of "Hill A" (about 900 m from the spawn), mooring practice.
// Pure helpers (no scene): CALM / calmAt (wave damping zone, shared with water.js), marinaGround (dredged basin + reclaimed quay land,
// applied inside islands.groundHeight), inMarinaZone. Scene part: createMarina({ scene, yacht, groundHeight, controls, pressKey, isMuted, camera })
//   -> { update(dt, t), marks, state, goTo(), ... }.  Everything is static + deterministic, so every player sees the same harbour.
// Keys: 4 = next target berth, 5 = throw / cast off lines, 6 = fenders out / stowed.   World frame: Y up, heading h -> (sin h, 0, -cos h).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HULL } from './yacht.js';
import { bayCalm } from './anchorage.js';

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
const DEPTH = -7;                                                                         // dredged depth (Endeavour draws 4.5 m)
const rmask = (x, z, x0, z0, x1, z1, f) => { const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); return d >= f ? 0 : 1 - ss(0, f, d); };
export function marinaGround(x, z, h) {
  if (!inMarinaZone(x, z)) return h;
  const m = Math.max(rmask(x, z, 352, -503, 438, -352, 10), rmask(x, z, 398, -352, 438, -285, 8));   // basin + entrance channel
  if (m > 0) h += (Math.min(h, DEPTH) - h) * m;
  const p = rmask(x, z, 441, -506, 495, -347, 3);                                                    // reclaimed quay land
  if (p > 0) h = Math.max(h, DEPTH + (1.4 - DEPTH) * p);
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
  { id: 'Q2', name: 'Superyacht quay (alongside)', type: 'quay', cx: 436.75, cz: -421, ax: 0, az: -1, tA: 5, tC: 2.2, hx: 3.25, hz: 25, boats: ['sloop', 'hanse460', 'endeavour'], alignTol: 20,
    cleats: [-444, -436, -428, -420, -412, -404, -398].map(z => [441, z]) },
];

// ---------------------------------------------------------------- scene part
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
  for (const [x0, z0, x1, z1] of BREAK) box(x0, -2, z0, x1, 2.9, z1, 0x9c978d);
  box(346, 2.9, -509, 347.2, 4.0, -346, 0x8f8a80);                                       // parapet, west mole
  box(346, 2.9, -509, 446, 3.9, -507.8, 0x8f8a80);
  const armour = (x, z, r) => { const g = new THREE.DodecahedronGeometry(r, 0); g.scale(1, 0.7 + rnd() * 0.4, 0.8 + rnd() * 0.4); g.rotateY(rnd() * 6.28); g.rotateX(rnd() * 0.6);
    part(g, [0x7d7a72, 0x8a867c, 0x6f6c66][(rnd() * 3) | 0], x, 0.2 + rnd() * 0.8, z); };
  for (let z = -508; z <= -347; z += 3.6) { armour(344.6 + rnd() * 1.5, z, 1.5 + rnd() * 0.8); if (rnd() < 0.5) armour(342.5 + rnd(), z + 1.5, 1.8 + rnd() * 0.5); }
  for (let x = 346; x <= 440; x += 4) armour(x, -510.5 + rnd() * 1.2, 1.5 + rnd() * 0.8);
  for (let x = 346; x <= 397; x += 4) armour(x, -344.7 + rnd() * 1.3, 1.5 + rnd() * 0.8);
  armour(398.8, -350, 2.0);
  // quay wall + promenade
  box(440, -7.5, -509, 452, 1.5, -346, 0xb5ad9c); box(440, 1.5, -509, 452, 1.56, -346, 0xd6ccb4); box(440, 1.5, -509, 440.5, 1.72, -346, 0x7d776c);
  for (const z of [-390, -384, -378, ...BERTHS[3].cleats.map(c => c[1])]) cyl(0.28, 0.34, 0.5, 0x2b2f33, 441.4, 1.56, z);   // bollards
  for (const z of [-387, -381]) box(442.6, 1.56, z - 0.3, 443.4, 3.0, z + 0.3, 0xb3261e);                                  // fuel pumps
  box(446, 1.56, -386, 449, 4.2, -382, 0xf1efe8); box(445.7, 4.2, -386.3, 449.3, 4.45, -381.7, 0x395e8a);
  // pontoons: spine + fingers (grey floating decks) with cleats
  box(365, -0.15, -499.2, 440, 0.35, -496.6, 0x7c8186);
  for (const s of SPINES) {
    box(s.x - SP, -0.15, Z0 - 2, s.x + SP, 0.35, Z0 + 8 * PITCH + 2, 0x838990);
    for (let k = 0; k <= 8; k++) {
      const z = Z0 + k * PITCH;
      for (const [on, d] of [[s.east, 1], [s.west, -1]]) if (on) {
        const a = s.x + d * SP, b = a + d * FL;
        box(Math.min(a, b), -0.15, z - FW / 2, Math.max(a, b), 0.35, z + FW / 2, 0x9a8f7e);
        for (const f of [0.25, 0.7]) box(a + d * FL * f - 0.15, 0.35, z - 0.06, a + d * FL * f + 0.15, 0.47, z + 0.06, 0xc7ccd0);
      }
    }
  }
  // light towers: red (port, on the hook head) and green (starboard, on the quay corner)
  const tower = (x, z, y0, col) => { cyl(1.5, 1.8, 1.0, 0xcfcac0, x, y0, z); cyl(1.0, 1.35, 6.0, col, x, y0 + 1.0, z); cyl(1.6, 1.4, 0.35, 0x303438, x, y0 + 7.0, z, 12);
    cyl(0.62, 0.62, 1.2, 0x222629, x, y0 + 7.35, z, 8); part(new THREE.ConeGeometry(1.0, 0.8, 8), 0x303438, x, y0 + 8.95, z); };
  tower(394, -350, 2.9, 0xc0392b); tower(444.5, -349, 1.56, 0x2e9d4a);
  // street lamps along the promenade (heads are instanced below)
  const LAMPS = []; for (let z = -496; z <= -356; z += 14) LAMPS.push(z);
  for (const z of LAMPS) { cyl(0.07, 0.1, 4.2, 0x2a2f33, 446.5, 1.56, z, 6); box(446.3, 5.6, z - 0.04, 447.1, 5.68, z + 0.04, 0x2a2f33); }
  // church (tower + nave) and harbour office with flagpole, on the quay land
  const hip = (w, d, h, col, x, y, z) => { const g = new THREE.ConeGeometry(0.7071, h, 4); g.rotateY(Math.PI / 4); g.scale(w, 1, d); part(g, col, x, y + h / 2, z); };
  box(467.3, 1.4, -438.7, 472.7, 21.4, -433.3, 0xf2eee2); box(466.9, 21.4, -439.1, 473.1, 24.8, -432.9, 0xe8e2d2);
  for (const q of [[0, 1], [1, 0]]) box(470 - 3.2 * (q[0] ? 1.0 : 0.62) - 0.05, 22.2, -436 - 3.2 * (q[1] ? 1.0 : 0.62), 470 + 3.25 * (q[0] ? 1 : 0.62), 24.2, -436 + 3.25 * (q[1] ? 1 : 0.62), 0x3a3832);
  const dome = (r, col, x, y, z) => part(new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), col, x, y, z);
  dome(3.0, 0x1f5fa8, 470, 24.8, -436); cyl(0.07, 0.07, 2.4, 0x222222, 470, 27.8, -436, 5); 
  box(465, 1.4, -460, 475, 8.4, -443, 0xf6f2e8); box(464.8, 8.4, -460.2, 475.2, 8.7, -442.8, 0xfbfbf8); cyl(2.6, 2.6, 1.4, 0xfbfbf8, 470, 8.7, -454, 20); dome(2.6, 0xfbfbf8, 470, 10.1, -454);
  box(455, 1.4, -412, 463, 8.8, -398, 0xf7f5ef); box(454.7, 8.4, -412.3, 463.3, 8.6, -397.7, 0xf3ead4);
  cyl(0.06, 0.08, 9, 0x2a2a2a, 456, 8.8, -399, 5); box(456.05, 15.4, -399.04, 458.2, 17.0, -398.96, 0xc0392b);
  const stat = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }));
  stat.name = 'marinaStatic'; group.add(stat);

  // ---- town: instanced walls (with a window texture) + pitched roofs climbing the hillside
  const wtex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const x = 14 + i * 60, y = 14 + j * 60;
      g.clearRect(x - 6, y, 6, 36); g.clearRect(x + 28, y, 6, 36); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x - 6, y, 6, 36); g.fillRect(x + 28, y, 6, 36); g.fillStyle = '#2a3442'; g.fillRect(x, y, 28, 36); g.fillStyle = '#e8e2d2'; g.fillRect(x - 4, y + 36, 36, 3); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })();
  const wglow = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');   // lit windows (3 of 4), warm; fades in with the darkness
    g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
    for (const [i, j] of [[0, 0], [1, 0], [1, 1]]) { const x = 14 + i * 60, y = 14 + j * 60, gr = g.createLinearGradient(0, y, 0, y + 36); gr.addColorStop(0, '#ffd488'); gr.addColorStop(1, '#ff9c4a'); g.fillStyle = gr; g.fillRect(x, y, 28, 36); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })();
  for (const t of [wtex, wglow]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const wallMat = new THREE.MeshStandardMaterial({ map: wtex, roughness: 0.92, emissive: 0xffffff, emissiveMap: wglow, emissiveIntensity: 0 }), roofMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const roofG = new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 2, 1);   // barrel vault, axis along X; low y-scale = near-flat roof
  // window texture in metres, not stretched per box: tile = 2 bays (3.5 m, whole bays per wall) x 2 storeys (3 m), counted down from the eave below a 1.2 m blank band
  wallMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWin;\nvarying vec2 vIP;').replace('#include <uv_vertex>', `#include <uv_vertex>
      vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      float ww = abs(normal.x) > 0.5 ? isc.z : isc.x;
      vIP = instanceMatrix[3].xz;
      vWin = vec2(uv.x * max(1.0, floor(ww / 3.5 + 0.5)) * 0.5, (1.0 - uv.y) * isc.y);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWin;\nvarying vec2 vIP;')
      .replace('#include <map_fragment>', `vec2 wuv = vec2(vWin.x, vWin.y < 1.2 ? 0.99 : 1.0 - (vWin.y - 1.2) / 6.0);
        vec4 wt = texture2D(map, wuv); float hh = fract(sin(dot(vIP, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 acc = hh < 0.45 ? vec3(0.02, 0.12, 0.5) : hh < 0.7 ? vec3(0.02, 0.35, 0.55) : hh < 0.88 ? vec3(0.35, 0.03, 0.02) : vec3(0.05, 0.25, 0.12); // blue, turquoise, oxblood, green
        diffuseColor.rgb *= mix(wt.rgb, acc, clamp((1.0 - wt.a) * 2.0, 0.0, 1.0));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= texture2D(emissiveMap, wuv).rgb;');
  };
  const houses = [];
  const NMAX = 220, walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), wallMat, NMAX), roofs = new THREE.InstancedMesh(roofG, roofMat, NMAX);
  const WC = [0xfbfbf8, 0xfbfbf8, 0xfbfbf8, 0xf7f5ef, 0xf7f5ef, 0xfbfbf8, 0xf1e6cc, 0xeadcc0, 0xf3d9cf, 0x8e2236], OXB = 0x8e2236, RC = [0xfbfbf8, 0xf4f2ec]; // Santorini/Mykonos: whitewash, cream/sand, the odd oxblood house
  { const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), P = new THREE.Vector3(); let n = 0;
    const r = mulberry(31337);
    for (let gx = 0; gx < 12; gx++) for (let gz = 0; gz < 15; gz++) {
      const cx = 460 + gx * 10.4 + r() * 1.2, cz = -499 + gz * 10.2 + r() * 1.2, w = 5.6 + r() * 3.0, d = 5.6 + r() * 3.0;
      if (r() < 0.12 || n >= NMAX) continue;
      if (cx > 462 && cx < 480 && cz > -463 && cz < -428) continue;                   // church plot
      if (cx > 450 && cx < 468 && cz > -416 && cz < -394) continue;                   // office plot
      if (gx === 4 || gz === 7) continue;                                             // two lanes
      let lo = 1e9, hi = -1e9;
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const h = groundHeight(cx + sx * w / 2, cz + sz * d / 2); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (lo < 1.0 || hi > 60 || hi - lo > 5.5) continue;
      const H = 4.2 + Math.floor(r() * 3) * 3.0, top = hi + H, bot = lo - 0.8;
      P.set(cx, (bot + top) / 2, cz); S.set(w, top - bot, d); M.compose(P, Q.identity(), S); walls.setMatrixAt(n, M); const wc = WC[(r() * WC.length) | 0]; walls.setColorAt(n, C(wc));
      const vh = r() < 0.55 ? 0.35 : Math.min(w, d) * (0.14 + r() * 0.08);            // flat roof, or a shallow barrel vault over the short span
      Q.setFromAxisAngle(UP, w >= d ? 0 : Math.PI / 2);
      P.set(cx, top, cz); S.set(Math.max(w, d) * 1.02, vh, Math.min(w, d) * 1.04);
      M.compose(P, Q, S); roofs.setMatrixAt(n, M); roofs.setColorAt(n, C(wc === OXB ? OXB : RC[(r() * RC.length) | 0])); houses.push({ cx, cz, w, d, top }); n++;
    }
    walls.count = roofs.count = n; walls.instanceMatrix.needsUpdate = roofs.instanceMatrix.needsUpdate = true; walls.instanceColor.needsUpdate = roofs.instanceColor.needsUpdate = true;
    walls.computeBoundingSphere(); roofs.computeBoundingSphere(); group.add(walls, roofs); }

  // ---- bougainvillea: flat mats of small leaf/flower blobs pressed on house walls, some cascading from the roof edge
  { const r = mulberry(4242), blobs = [];
    for (let i = 0; i < 9; i++) { const g = new THREE.IcosahedronGeometry(0.3 + r() * 0.25, 1).toNonIndexed(); g.translate((r() - 0.5) * 1.4, (r() - 0.5) * 1.4, (r() - 0.5) * 0.4); blobs.push(g); }
    const geo = mergeGeometries(blobs); geo.deleteAttribute('uv'); geo.scale(1 / 1.7, 1 / 1.7, 1);   // ~unit square mat, thin in z
    const p = geo.attributes.position, cols = new Float32Array(p.count * 3), FL = [[0.62, 0.02, 0.24], [0.75, 0.05, 0.35], [0.5, 0.01, 0.2]], LF = [[0.08, 0.2, 0.05], [0.12, 0.28, 0.07]];
    for (let t = 0; t < p.count; t += 3) { const c = r() < 0.62 ? FL[(r() * 3) | 0] : LF[(r() * 2) | 0];   // per-face speckle: flowers over leaves
      for (let v = 0; v < 3; v++) { const k = (t + v) * 3; p.setXYZ(t + v, p.getX(t + v) + (r() - 0.5) * 0.06, p.getY(t + v) + (r() - 0.5) * 0.06, p.getZ(t + v)); cols[k] = c[0]; cols[k + 1] = c[1]; cols[k + 2] = c[2]; } }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const TINT = [0xffffff, 0xffe0f0, 0xf4e4ff, 0xfff0e8], list = [];
    for (const h of houses) {
      if (r() > 0.45) continue;
      for (let k = 1 + ((r() * 2) | 0); k-- > 0;) {
        const side = (r() * 4) | 0, ax = side < 2, sg = side % 2 ? -1 : 1, along = (r() - 0.5) * 0.7;
        const half = ax ? h.w / 2 : h.d / 2, x = h.cx + (ax ? sg * (half + 0.2) : along * h.w), z = h.cz + (ax ? along * h.d : sg * (half + 0.2)), g = groundHeight(x, z);
        if (g < 1.0) continue;
        const drape = r() < 0.4, wdt = 1.4 + r() * 1.8, hgt = drape ? 1.8 + r() * 2.2 : 1.2 + r() * 1.2, y = drape ? h.top + 0.3 - hgt / 2 : g + hgt / 2 - 0.2;
        list.push({ x, y, z, wdt, hgt, ry: ax ? Math.PI / 2 : 0, col: TINT[(r() * TINT.length) | 0] });
      }
    }
    const bm = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }), Math.max(1, list.length));
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    list.forEach((b, i) => { M.compose(P.set(b.x, b.y, b.z), Q.setFromAxisAngle(UP, b.ry), S.set(b.wdt, b.hgt, 0.6)); bm.setMatrixAt(i, M); bm.setColorAt(i, C(b.col)); });
    bm.count = list.length; bm.computeBoundingSphere(); group.add(bm); }

  // ---- moored boats (static, instanced hull + mast) filling most finger berths
  const hullGeo = (() => { const s = new THREE.Shape(); s.moveTo(0, 0.5); s.bezierCurveTo(0.35, 0.3, 0.5, 0, 0.5, -0.2); s.lineTo(0.42, -0.5); s.lineTo(-0.42, -0.5); s.lineTo(-0.5, -0.2); s.bezierCurveTo(-0.5, 0, -0.35, 0.3, 0, 0.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: false, curveSegments: 6 }); g.rotateX(-Math.PI / 2); g.translate(0, -0.3, 0);
    const cab = new THREE.BoxGeometry(0.6, 0.5, 0.34); cab.translate(0, 0.9 + 0.25, 0.05); return mergeGeometries([g, cab.toNonIndexed()].map(x => (x.deleteAttribute('uv'), x))); })();
  const mastGeo = new THREE.CylinderGeometry(0.05, 0.08, 1, 6); mastGeo.translate(0, 0.5, 0);
  const boats = [], obsBoats = [];
  { const r = mulberry(2024), HC = [0xf5f5f1, 0xf5f5f1, 0xf5f5f1, 0x1d3557, 0xb3212a, 0xe9e2c8, 0x2f6f4f, 0x8aa6c1, 0xffffff, 0x222b36];
    for (const s of SPINES) for (const [on, d] of [[s.east, 1], [s.west, -1]]) if (on) for (let k = 0; k < 8; k++) {
      if ((s.x === 405 && d === -1 && k === 7) || (s.x === 365 && k === 7)) continue;          // visitor berths stay free
      if (r() < 0.22) continue;
      const loa = 7.6 + r() * 2.9, beam = Math.min(3.1, 0.29 * loa + 0.4), zc = Z0 + k * PITCH + PITCH / 2 + (r() - 0.5) * 0.3, edge = s.x + d * SP;
      const bowIn = r() < 0.22, cx = edge + d * (0.45 + loa / 2), th = (d > 0) !== bowIn ? -Math.PI / 2 : Math.PI / 2;
      boats.push({ x: cx, z: zc, th, loa, beam, col: HC[(r() * HC.length) | 0], mast: loa * 1.25 });
      obsBoats.push({ x0: cx - loa * 0.46, z0: zc - beam / 2, x1: cx + loa * 0.46, z1: zc + beam / 2, boat: true });
    }
    boats.push({ x: 436.5, z: -481, th: 0, loa: 22, beam: 5.6, col: 0xf5f5f1, mast: 0, big: true });
    obsBoats.push({ x0: 433.7, z0: -492, x1: 439.3, z1: -470, boat: true }); }
  const hullM = new THREE.InstancedMesh(hullGeo, new THREE.MeshStandardMaterial({ roughness: 0.45 }), boats.length), mastM = new THREE.InstancedMesh(mastGeo, new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.4, metalness: 0.6 }), boats.length);
  { const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), P = new THREE.Vector3();
    boats.forEach((b, i) => { Q.setFromAxisAngle(UP, b.th); P.set(b.x, 0, b.z); S.set(b.beam, b.big ? 1.5 : 1, b.loa); M.compose(P, Q, S); hullM.setMatrixAt(i, M); hullM.setColorAt(i, C(b.col));
      const fx = -Math.sin(b.th), fz = -Math.cos(b.th); P.set(b.x + fx * b.loa * 0.12, 0.85, b.z + fz * b.loa * 0.12); S.set(1, Math.max(b.mast, 0.001), 1); M.compose(P, Q.identity(), S); mastM.setMatrixAt(i, M); });
    hullM.instanceMatrix.needsUpdate = mastM.instanceMatrix.needsUpdate = true; hullM.instanceColor.needsUpdate = true; hullM.computeBoundingSphere(); mastM.computeBoundingSphere(); group.add(hullM, mastM); }
  obst.push(...obsBoats);

  // ---- lights: lamp heads (instanced glow), harbour towers (flashing) + sprites
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc070 }), lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 8, 6), lampMat, LAMPS.length);
  LAMPS.forEach((z, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(446.7, 5.4, z))); lamps.computeBoundingSphere(); group.add(lamps);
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
    if (hard) { toast(`Hard contact! (${kn.toFixed(1)} kn)`, true); thud(kn); } else if (fendersOut) squeak(kn); else knock(kn);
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
  st.textContent = `#marina{position:fixed;left:16px;top:196px;width:236px;z-index:20;font-size:12px;line-height:1.5;padding:10px 12px}
  #marina .mh{pointer-events:auto;cursor:pointer;letter-spacing:.08em;color:var(--fg)}#marina .mh::after{content:" \\25BE"}#marina.col .mh::after{content:" \\25B8"}#marina.col .mb{display:none}
  #marina .mb button{pointer-events:auto;font:inherit;font-size:11px;letter-spacing:.05em;color:var(--fg);background:rgba(255,255,255,.1);border:1px solid var(--line);border-radius:6px;padding:3px 6px;cursor:pointer;margin:3px 3px 0 0}
  #marina .mb button:hover{background:rgba(255,255,255,.22)}#marina .mb button.on{border-color:#5f9;color:#9f9}
  #marina .k{color:var(--dim)}#marina .how{color:var(--dim);font-size:11px;margin-top:6px;border-top:1px solid rgba(255,255,255,.07);padding-top:5px}
  #marToast{position:fixed;left:50%;top:62%;transform:translateX(-50%);z-index:25;padding:7px 14px;border-radius:8px;background:rgba(14,24,38,.72);color:#eaf2fa;font:13px ui-monospace,Menlo,monospace;pointer-events:none;opacity:0;transition:opacity .3s}
  #marToast.bad{background:rgba(120,20,20,.82)}
  #marCard{position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);z-index:26;min-width:260px;padding:14px 18px;display:none;pointer-events:auto}
  #marCard h3{margin:0 0 6px;font-size:15px;letter-spacing:.06em;font-weight:600}#marCard .stars{font-size:28px;color:#ffd24a;letter-spacing:4px}
  #marCard .r{display:flex;justify-content:space-between;gap:20px;font-size:12px;padding:2px 0;border-top:1px solid rgba(255,255,255,.07)}#marCard button{pointer-events:auto;font:inherit;font-size:11px;margin-top:8px;color:var(--fg);background:rgba(255,255,255,.1);border:1px solid var(--line);border-radius:6px;padding:3px 10px;cursor:pointer}`;
  document.head.appendChild(st);
  const hud = document.createElement('div'); hud.id = 'marina'; hud.className = 'panel col';
  hud.innerHTML = `<div class="mh">MARINA</div><div class="mb"><button id="mGo" title="Teleport to the harbour entrance, under engine, sails stowed">GO TO MARINA</button>
  <div><span class="k">TARGET</span> <span id="mTgt"></span> <button id="mNext" title="Cycle target berth (4)">4 NEXT</button></div>
  <div><span class="k">LINES</span> <span id="mLines">not secured</span> <button id="mThrow" title="Throw / cast off mooring lines (5)">5 THROW LINES</button></div>
  <div><span class="k">FENDERS</span> <span id="mFend">STOWED</span> <button id="mFb" title="Fenders out / stowed (6)">6 FENDERS</button></div>
  <div class="how">Approach slowly under engine (lever to neutral / astern - mind prop walk). Enter between the red (port) and green (starboard) lights, aim for the green outline, stop &lt; 0.5 kn aligned, then press <b>5</b> to throw lines. Fenders out (<b>6</b>) make contacts soft.</div></div>`;
  document.body.appendChild(hud);
  const toastEl = document.createElement('div'); toastEl.id = 'marToast'; document.body.appendChild(toastEl);
  const card = document.createElement('div'); card.id = 'marCard'; card.className = 'panel'; document.body.appendChild(card);
  const $ = (id) => hud.querySelector('#' + id), eTgt = $('mTgt'), eLines = $('mLines'), eFend = $('mFend'), bFb = $('mFb'), bTh = $('mThrow');
  hud.querySelector('.mh').onclick = () => hud.classList.toggle('col');
  for (const [id, fn] of [['mGo', () => goTo()], ['mNext', () => cycle()], ['mThrow', () => throwLines()], ['mFb', () => setFenders(!fendersOut)]]) {
    const b = $(id); b.addEventListener('pointerdown', e => e.stopPropagation()); b.addEventListener('click', () => { initAudio(); fn(); b.blur(); }); }
  function toast(s, bad = false) { toastEl.textContent = s; toastEl.classList.toggle('bad', bad); toastEl.style.opacity = 1; msgT = 2.8; }

  // ---------------------------------------------------------------- targets, fenders, lines
  let target = 0;
  const tName = () => berths[target].name;
  function cycle() { target = (target + 1) % berths.length; ribbon.geometry = ribbons[target]; refreshHud(); toast('Target: ' + tName()); }
  function setFenders(on) { fendersOut = on; fenders.visible = on; refreshHud(); toast(on ? 'Fenders out' : 'Fenders stowed'); }
  function refreshHud() {
    eTgt.textContent = tName(); eLines.textContent = moored ? 'SECURED ' + moored.b.id : 'not secured'; bTh.textContent = moored ? '5 CAST OFF' : '5 THROW LINES';
    eFend.textContent = fendersOut ? 'OUT' : 'STOWED'; bFb.classList.toggle('on', fendersOut);
  }
  function goTo() {
    cast(false); const h = 0; yacht.reset({ x: 418.5, z: -300, heading: h, speed: 1.2 });
    controls.mainReef = 3; controls.jibFurl = 1; controls.spinnaker = false; controls.throttle = 0.15; if (!controls.engineOn) pressKey('KeyI');
    entered = false; toast('At the harbour entrance - engine on, sails stowed. Aim between the lights.');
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
    if (!b) { toast('Not in a berth - bring the boat inside the green outline first', true); return; }
    if (spd > 0.5) { toast(`Too fast to throw lines (${spd.toFixed(1)} kn, max 0.5)`, true); return; }
    const align = Math.acos(clamp(Math.abs(fx * b.ax + fz * b.az), 0, 1)) * 180 / Math.PI;
    if (align > b.alignTol) { toast(`Not aligned with the berth (${align.toFixed(0)} deg off, max ${b.alignTol})`, true); return; }
    const cl = b.cleats.map(c => new THREE.Vector3(c[0], b.type === 'quay' ? 1.9 : 0.45, c[1])), pick = [];
    for (let i = 0; i < NL; i++) { anchorW(i, tv); let bd = 1e9, bc = cl[0]; for (const c of cl) { const d = tv.distanceToSquared(c); if (d < bd) { bd = d; bc = c; } } pick.push(bc); }
    moored = { b, x: p.x, z: p.z, h, cl: pick }; controls.throttle = 0; ropes.visible = true;
    // score: 100 - time over 90 s (1 pt / 6 s, max 15) - speed of worst contact - hard contacts - soft contacts - alignment - offset; fenders bonus / fault
    const time = T - run.t0, off = Math.abs(across), sc = {
      time: entered ? time : 0, maxKn: run.maxKn, contacts: run.contacts, hard: run.hard, align, off };
    let s = 100 - clamp((sc.time - 90) / 6, 0, 15) - clamp((sc.maxKn - 0.5) * 12, 0, 25) - Math.min(run.hard * 12, 36) - Math.min(run.contacts - run.hard, 5) * 2 - clamp(align * 0.6, 0, 15) - clamp(off * 4, 0, 10);
    const bonus = fendersAtEntry ? 5 : 0, pen = faults > 0 ? 5 : 0; s = clamp(Math.round(s + bonus - pen), 0, 100); const stars = s >= 85 ? 3 : s >= 65 ? 2 : s >= 40 ? 1 : 0;
    const m = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
    card.innerHTML = `<h3>SECURED - ${b.name}</h3><div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <div class="r"><span>Score</span><b>${s} / 100</b></div>
      <div class="r"><span>Entrance to lines</span><span>${entered ? m(time) : 'n/a (started inside)'}</span></div>
      <div class="r"><span>Max contact speed</span><span>${run.maxKn.toFixed(1)} kn</span></div>
      <div class="r"><span>Contacts (hard)</span><span>${run.contacts} (${run.hard})</span></div>
      <div class="r"><span>Alignment error</span><span>${align.toFixed(1)} deg, ${off.toFixed(1)} m off-centre</span></div>
      <div class="r"><span>Fenders</span><span>${fendersAtEntry ? 'out before entering (+5)' : 'not out at entry'}${pen ? ', left out at sea (-5)' : ''}</span></div>
      <button id="mcClose">CLOSE</button> <button id="mcOff">CAST OFF</button>`;
    card.style.display = 'block'; card.querySelector('#mcClose').onclick = () => { card.style.display = 'none'; }; card.querySelector('#mcOff').onclick = () => cast(true);
    card.querySelector('#mcClose').onpointerdown = card.querySelector('#mcOff').onpointerdown = e => e.stopPropagation();
    faults = 0; refreshHud(); toast('Lines secured'); state.last = { score: s, stars, ...sc };
  }
  function cast(msg) {
    if (!moored) return; moored = null; ropes.visible = false; card.style.display = 'none'; refreshHud(); if (msg) toast('Lines cast off');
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

  // ---------------------------------------------------------------- per-frame
  let hudT = 0;
  function update(dt, t) {
    T = t; const p = yacht.pos;
    const near = p.x > 320 && p.x < 480 && p.z > -530 && p.z < -300;
    // lights: flashing towers (Fl 4s, 0.9 s on; green offset 2 s), lamp glow follows the fog-derived darkness
    { const f = scene.fog, dk = f ? clamp(1 - (0.299 * f.color.r + 0.587 * f.color.g + 0.114 * f.color.b) * 2.2, 0, 1) : 0;
      for (const [L, off] of [[redL, 0], [greenL, 2]]) { const on = ((t + off) % 4) < 0.9, k = on ? 2.5 : 0.35; L.mat.color.setRGB(L.rgb[0] * k, L.rgb[1] * k, L.rgb[2] * k); L.sm.opacity = on ? 0.95 : 0.15; L.sp.scale.setScalar(on ? 22 : 5); }
      lampMat.color.setRGB(1, 0.72, 0.38).multiplyScalar(0.9 + 1.6 * dk); wallMat.emissiveIntensity = 1.6 * ss(0.25, 0.8, dk); }
    if (near) {
      ribMat.opacity = 0.55 + 0.35 * Math.sin(t * 3); ribbon.visible = !moored;
      collide(dt);
      const inB = p.x > 354 && p.x < 440 && p.z > -501 && p.z < -354;
      if (inB && !entered) { entered = true; run.t0 = t; run.contacts = run.hard = 0; run.maxKn = 0; fendersAtEntry = fendersOut; toast('Harbour entered - mooring timer running'); }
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
      if (fendersOut && sp > 2.06) { if ((fastOut += dt) > 8) { fastOut = -40; faults++; toast('Fenders still out - stow them (6) when under way'); } } else fastOut = fastOut < 0 ? Math.min(0, fastOut + dt) : 0;
    }
    if (fendersOut) { const sp = Math.hypot(yacht.vel.x, yacht.vel.z);
      for (const m of fPivots) { const u = m.userData; m.rotation.z = u.sx * (0.1 + 0.05 * Math.sin(t * 1.6 + u.ph) * (1 + sp)); m.rotation.x = 0.06 * Math.sin(t * 1.3 + u.ph * 1.3) * (1 + sp * 0.5); } }
    if (msgT > 0 && (msgT -= dt) <= 0) toastEl.style.opacity = 0;
    if ((hudT -= dt) <= 0) { hudT = 0.25; refreshHud(); }
  }

  const marks = [
    { x: 394, z: -350, label: 'Fl R 4s', kind: 'light', color: '#e03a2a', next: false },
    { x: 444.5, z: -349, label: 'Fl G 4s', kind: 'light', color: '#1fae46', next: false },
    { x: 395, z: -427, label: 'Marina', kind: 'light', color: '#4a7fd0', next: false },
  ];
  return { update, marks, state, goTo, setFenders, cycle, throwLines, berths, group };
}
