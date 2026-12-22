// harbour.js - life in Hvar harbour: the moored boats rock on their lines, people on the promenade, gulls, flags, small boats under way.
// createHarbour({ scene, ocean, camera, yacht, marina, wind, groundHeight, now }) -> { update(dt, t, dark), group }
// Boats, people and gulls are functions of shared time (now(), ms), so every player sees the same; only the two or three gulls that
// follow your own boat and the small boats' side-step round you are local. Paths are in harbourpaths.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROUTES, buildRoute, LANES, laneAt, laneLength } from './harbourpaths.js';
import { inMarinaZone } from './marina.js';

const TAU = Math.PI * 2, clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const CX = 405, CZ = -425;           // middle of the harbour: everything near-sighted is measured from here
const SMALL = 3;                     // camera layer of the small things: the main camera sees it, the water's mirror camera does not
const lin = (hex) => new THREE.Color(hex);
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const compose = (m, x, y, z, rx, ry, rz, s = 1) => m.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(s, s, s));
// one geometry out of coloured pieces
function tint(g, hex) {
  if (g.index) g = g.toNonIndexed(); g.deleteAttribute('uv');
  const c = lin(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const box = (w, h, l, x, y, z, hex) => tint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex);
const rod = (a, b, r, hex, seg = 6) => {
  D.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = D.length(), g = new THREE.CylinderGeometry(r, r, l, seg);
  g.applyQuaternion(Q.setFromUnitVectors(UP, D.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return tint(g, hex);
};
function instanced(geo, mat, n, name, centre, radius) {
  const m = new THREE.InstancedMesh(geo, mat, n); m.name = name; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) m.setMatrixAt(i, ZERO);
  if (centre) m.boundingSphere = new THREE.Sphere(centre, radius); else m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- people: one figure, limbs swung in the vertex shader
// bone: 0 body, 1/2 left thigh/shin, 3/4 right, 5/6 left arm/forearm, 7/8 right.
// part: 0 skin, 1 shirt, 2 trousers, 3 shoes, 4 hair, 5 hat, 6 skirt, 7 long hair, 8 hat band
function personGeometry() {
  const out = [], add = (g, bone, part) => { if (g.index) g = g.toNonIndexed(); g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('hBone', new THREE.BufferAttribute(new Float32Array(n).fill(bone), 1)); g.setAttribute('hPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1)); out.push(g); };
  // a turned shape from [radius, height] pairs, bottom up; sz flattens it front to back
  const turned = (pts, x = 0, sz = 1, seg = 8) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).scale(1, 1, sz).translate(x, 0, 0);
  const ball = (rx, ry, rz, x, y, z, w = 8, h = 6) => new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz).translate(x, y, z);
  for (const [sx, t] of [[-1, 1], [1, 3]]) {
    add(turned([[0.05, 0.47], [0.062, 0.6], [0.078, 0.78], [0.084, 0.93]], sx * 0.09), t, 2);
    add(turned([[0.033, 0.07], [0.039, 0.18], [0.06, 0.34], [0.047, 0.45], [0.05, 0.5]], sx * 0.092), t + 1, 2);
    add(ball(0.052, 0.045, 0.125, sx * 0.094, 0.045, -0.035), t + 1, 3);
  }
  add(turned([[0.02, 0.85], [0.12, 0.87], [0.162, 0.95], [0.148, 1.02], [0.132, 1.07]], 0, 0.68, 10), 0, 2);   // hips
  add(turned([[0.132, 1.07], [0.128, 1.14], [0.148, 1.24], [0.172, 1.34], [0.18, 1.41], [0.15, 1.47], [0.085, 1.505], [0.045, 1.525]], 0, 0.62, 10), 0, 1);   // waist, chest, sloping shoulders
  add(turned([[0.046, 1.49], [0.042, 1.59]]), 0, 0);
  add(ball(0.09, 0.118, 0.098, 0, 1.66, -0.004, 10, 8), 0, 0);
  add(ball(0.016, 0.026, 0.022, 0, 1.645, -0.098, 5, 4), 0, 0);   // nose
  add(new THREE.SphereGeometry(0.108, 10, 6, 0, TAU, 0, 1.75).rotateX(0.5).scale(0.95, 1.14, 1.02).translate(0, 1.668, 0.006), 0, 4);
  add(ball(0.11, 0.15, 0.065, 0, 1.585, 0.055), 0, 7);
  const hat = (g) => g.translate(0, -1.74, 0).rotateX(0.1).translate(0, 1.74, 0);
  add(hat(turned([[0.175, 1.728], [0.17, 1.738], [0.1, 1.748]], 0, 1, 12)), 0, 5);
  add(hat(turned([[0.102, 1.74], [0.094, 1.805], [0.065, 1.825], [0.001, 1.82]], 0, 1, 10)), 0, 5);
  add(hat(turned([[0.104, 1.746], [0.101, 1.77]], 0, 1, 10)), 0, 8);
  add(turned([[0.245, 0.55], [0.215, 0.74], [0.188, 0.93], [0.142, 1.065]], 0, 0.76, 10), 0, 6);
  for (const [sx, t] of [[-1, 5], [1, 7]]) {
    add(ball(0.056, 0.062, 0.056, sx * 0.172, 1.415, 0), t, 1);
    add(turned([[0.042, 1.27], [0.05, 1.36], [0.052, 1.43]], sx * 0.208, 1, 7), t, 1);                    // short sleeve
    add(turned([[0.031, 1.12], [0.04, 1.22], [0.039, 1.28]], sx * 0.212, 1, 7), t, 0);
    add(turned([[0.022, 0.87], [0.035, 1.03], [0.031, 1.14]], sx * 0.218, 1, 7), t + 1, 0);
    add(ball(0.022, 0.058, 0.036, sx * 0.218, 0.825, -0.004, 6, 5), t + 1, 0);
  }
  return mergeGeometries(out);
}
const PEOPLE_V = `
attribute float hBone; attribute float hPart; attribute vec4 hAnim; attribute vec3 hShirt; attribute vec3 hPants; attribute vec4 hSkin;
varying vec3 vHc;
vec2 hGait(float u, float s) {   // hip angle and knee bend: planted foot goes back exactly as fast as the body goes on
  float x, k = 0.0;
  if (u < 0.5) x = s * (0.5 - 2.0 * u); else { float w = 2.0 * u - 1.0; x = s * (w * w * (3.0 - 2.0 * w) - 0.5); k = sin(3.14159 * w) * 1.05; }
  return vec2(asin(clamp(x / 0.9, -0.9, 0.9)), k);
}
void hTurn(inout vec3 p, inout vec3 n, float py, float a) {   // about a sideways axis at height py; + swings a hanging limb forward (-z)
  float c = cos(a), s = sin(a), y = p.y - py, z = p.z;
  p.y = py + y * c - z * s; p.z = z * c + y * s;
  n.yz = vec2(n.y * c - n.z * s, n.z * c + n.y * s);
}`;
const PEOPLE_POSE = `
vec3 pP = position, objectNormal = vec3(normal);
{
  vec2 l = vec2(0.0), r = vec2(0.0), al = vec2(0.04, 0.12), ar = vec2(0.04, 0.12); float drop = 0.0;
  int flags = int(hSkin.a + 0.5);
  if (hAnim.y > 1.5) { float q = hAnim.w; l = vec2(1.57, 1.45 + 0.3 * q); r = vec2(1.57, 1.8 - 0.35 * q); al = vec2(0.3 + 0.25 * q, 0.7 + 0.5 * q); ar = vec2(0.5 - 0.2 * q, 1.1 - 0.4 * q); }
  else if (hAnim.y > 0.5) {
    float u = fract(hAnim.x), v = fract(hAnim.x + 0.5);
    l = hGait(u, hAnim.w) * hAnim.z; r = hGait(v, hAnim.w) * hAnim.z;
    drop = 0.9 * (1.0 - cos(u < 0.5 ? l.x : r.x));
    al = vec2(r.x * 0.75, 0.2 + max(r.x, 0.0) * 0.5); ar = vec2(l.x * 0.75, 0.2 + max(l.x, 0.0) * 0.5);
  } else {
    if (hAnim.w < 0.5) { l = vec2(0.09, 0.1); r = vec2(-0.05, 0.02); } else { l = vec2(-0.04, 0.02); r = vec2(0.06, 0.12); }   // weight on one leg
    if (hAnim.w > 0.75) al = vec2(-0.25, 0.5); else if (hAnim.w < 0.2) al = vec2(0.3, 1.6);   // hand behind the back / holding a phone
    float g = hAnim.z * smoothstep(0.1, 0.8, sin(hAnim.x * 6.2832)); ar += vec2(g * 0.35, g * (1.3 + 0.3 * sin(hAnim.x * 40.0))); }
  int b = int(hBone + 0.5);
  if (b == 2) hTurn(pP, objectNormal, 0.48, -l.y);
  if (b == 1 || b == 2) hTurn(pP, objectNormal, 0.92, l.x);
  if (b == 4) hTurn(pP, objectNormal, 0.48, -r.y);
  if (b == 3 || b == 4) hTurn(pP, objectNormal, 0.92, r.x);
  if (b == 6) hTurn(pP, objectNormal, 1.13, al.y);
  if (b == 5 || b == 6) hTurn(pP, objectNormal, 1.43, al.x);
  if (b == 8) hTurn(pP, objectNormal, 1.13, ar.y);
  if (b == 7 || b == 8) hTurn(pP, objectNormal, 1.43, ar.x);
  int pt = int(hPart + 0.5); bool hat = (flags & 1) != 0, skirt = (flags & 2) != 0, shorts = (flags & 4) != 0;
  if (((pt == 5 || pt == 8) && !hat) || (pt == 6 && !skirt) || (pt == 7 && (flags & 64) == 0)) pP = vec3(0.0, 1.2, 0.0);
  if (pt == 6 && hAnim.y > 1.5) { hTurn(pP, objectNormal, 0.95, 1.35); }   // sitting: the skirt lies over the thighs
  pP.y -= drop;
  bool bare = (pt == 2 && (b == 2 || b == 4) && (skirt || shorts)) || (pt == 2 && skirt && (b == 1 || b == 3));
  int hc = (flags >> 4) & 3;
  vec3 hair = hc == 0 ? vec3(0.018, 0.012, 0.008) : hc == 1 ? vec3(0.07, 0.033, 0.014) : hc == 2 ? vec3(0.3, 0.18, 0.06) : vec3(0.2, 0.19, 0.18);
  vHc = pt == 0 || bare ? hSkin.rgb : pt == 1 ? hShirt : pt == 2 ? hPants : pt == 3 ? hPants * 0.3 + 0.015 : pt == 4 || pt == 7 ? hair : pt == 5 ? ((flags & 8) != 0 ? vec3(0.74, 0.7, 0.6) : vec3(0.52, 0.37, 0.15)) : pt == 8 ? hShirt * 0.3 : hPants;
}`;
function createPeople(n, rnd) {
  const geo = personGeometry(), anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), shirt = new Float32Array(n * 3), pants = new Float32Array(n * 3), skin = new Float32Array(n * 4);
  anim.setUsage(THREE.DynamicDrawUsage);
  const pick = (a) => lin(a[(rnd() * a.length) | 0]);
  for (let i = 0; i < n; i++) {
    const c = pick([0xeeeae0, 0xf3f1ea, 0x9fb7c9, 0x3d5a77, 0xa8524a, 0xd9c08a, 0x6f8a74, 0x30353d, 0xd7a3a0, 0xbd7a4e, 0x8a9096]), p = pick([0x2b3550, 0x3a3c40, 0xb8a684, 0xd8d1c0, 0x5a6678, 0x4a4038, 0x7c8894]), k = pick([0xdcae8c, 0xcc9a76, 0xb98260, 0xe6bea0, 0x8f6248]);
    shirt.set([c.r, c.g, c.b], i * 3); pants.set([p.r, p.g, p.b], i * 3);
    const skirt = rnd() < 0.3;   // flags: 1 hat, 2 skirt, 4 shorts, 8 white hat, 16+32 hair colour, 64 long hair
    skin.set([k.r, k.g, k.b, (rnd() < 0.4 ? 1 : 0) | (skirt ? 2 : rnd() < 0.55 ? 4 : 0) | (rnd() < 0.4 ? 8 : 0) | ((rnd() * 4) | 0) << 4 | (rnd() < (skirt ? 0.85 : 0.12) ? 64 : 0)], i * 4);
  }
  geo.setAttribute('hAnim', anim);
  geo.setAttribute('hShirt', new THREE.InstancedBufferAttribute(shirt, 3)); geo.setAttribute('hPants', new THREE.InstancedBufferAttribute(pants, 3)); geo.setAttribute('hSkin', new THREE.InstancedBufferAttribute(skin, 4));
  const U = { uHbLamp: { value: 0 } }, mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + PEOPLE_V).replace('#include <beginnormal_vertex>', PEOPLE_POSE).replace('#include <begin_vertex>', 'vec3 transformed = pP;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHc; uniform float uHbLamp;').replace('#include <map_fragment>', 'diffuseColor.rgb = vHc;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vHc * vec3(1.0, 0.55, 0.22) * 0.3 * uHbLamp;');
  };
  const mesh = instanced(geo, mat, n, 'harbourPeople'); mesh.receiveShadow = true;
  return { mesh, anim, U };
}

// ---------------------------------------------------------------- gulls
function gullGeometry() {
  const out = [], add = (g, wing) => { g.setAttribute('hWing', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(wing), 1)); out.push(g); };
  const W = 0xe9e9e6, GREY = 0x8d949e, BLACK = 0x14161a;
  add(tint(new THREE.SphereGeometry(1, 8, 6).scale(0.085, 0.085, 0.25), W), 0);
  add(tint(new THREE.SphereGeometry(0.065, 8, 6).translate(0, 0.04, -0.25), W), 0);
  add(tint(new THREE.ConeGeometry(0.022, 0.1, 5).rotateX(-Math.PI / 2).translate(0, 0.03, -0.35), 0xd9a012), 0);
  const flat = (pts, hex) => { const g = new THREE.BufferGeometry(), p = []; for (let i = 1; i < pts.length - 1; i++) { const [a, b, c] = [pts[0], pts[i], pts[i + 1]], up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0; for (const q of up ? [a, b, c] : [a, c, b]) p.push(q[0], 0, q[1]); }   /* front face up */ g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return tint(g, hex); };
  add(flat([[0, 0.14], [-0.09, 0.4], [0.09, 0.4]], W), 0);
  for (const s of [-1, 1]) {   // bent wing: inner panel, outer panel, black tip
    const q = (pts, hex) => add(flat(pts.map(([x, z]) => [x * s, z]), hex), 1);
    q([[0.05, -0.1], [0.34, -0.15], [0.34, 0.07], [0.05, 0.13]], GREY);
    q([[0.34, -0.15], [0.56, -0.08], [0.55, 0.075], [0.34, 0.07]], GREY);
    q([[0.56, -0.08], [0.76, 0.08], [0.55, 0.075]], BLACK);
  }
  return mergeGeometries(out);
}
function gullMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float hWing; attribute vec2 hPose;')
      .replace('#include <beginnormal_vertex>', `vec3 gP = position, objectNormal = vec3(normal);
if (hWing > 0.5) {
  float x = abs(gP.x), s = sign(gP.x), a = hPose.x, b = hPose.x * 1.5 - 0.24, f = hPose.y, i = min(x, 0.34), o = max(x - 0.34, 0.0), ang = x > 0.34 ? b : a;
  float z = gP.z;
  gP.x = s * mix(i * cos(a) + o * cos(b), 0.088 - x * 0.05, f);   // folded: flat against the flank, tips crossed over the tail
  gP.y = mix(i * sin(a) + o * sin(b), 0.03 - z * 0.4 + x * 0.04, f);
  gP.z = mix(z, z * 0.3 + x * 0.5 - 0.07, f);
  objectNormal = normalize(mix(vec3(-s * sin(ang), cos(ang), 0.0), vec3(s, 0.4, 0.0), f));
}`).replace('#include <begin_vertex>', 'vec3 transformed = gP;');
  };
  return mat;
}

// ---------------------------------------------------------------- flags
function flagTexture() {
  const c = document.createElement('canvas'); c.width = 96; c.height = 256; const g = c.getContext('2d'), band = (y, cols) => cols.forEach((k, i) => { g.fillStyle = k; g.fillRect(0, y + i * 64 / cols.length, 96, 64 / cols.length + 1); });
  band(0, ['#d01c22', '#f4f4f2', '#14307a']);                                                        // Croatia
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { g.fillStyle = (i + j) % 2 ? '#f4f4f2' : '#d01c22'; g.fillRect(36 + i * 4.8, 16 + j * 5.8, 4.8, 5.8); }
  band(64, ['#14407c']); g.fillStyle = '#f2f2ee'; g.fillRect(0, 90, 96, 12); g.fillRect(24, 64, 12, 64);   // burgees
  band(128, ['#c6252b', '#f2f2ee']);
  band(192, ['#f2c230', '#1c6b45', '#f2c230']);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// cloth lets the sun through: seen from the side away from it, sails and flags still glow
const THROUGH = `#include <emissivemap_fragment>
#if NUM_DIR_LIGHTS > 0
totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * 0.13 * max(-dot(normal, directionalLights[0].direction), 0.0);
#endif`;
function createFlags(list) {   // list: [{ w, h, row, pennant }]
  const geo = new THREE.PlaneGeometry(1, 1, 12, 4).translate(0.5, -0.5, 0), look = new Float32Array(list.length * 4);
  list.forEach((f, i) => look.set([f.row, f.pennant ? 1 : 0, i * 1.9, f.w], i * 4));
  geo.setAttribute('hLook', new THREE.InstancedBufferAttribute(look, 4));
  const U = { uHbT: { value: 0 }, uHbFly: { value: 0 } }, mat = new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.8, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 hLook; uniform float uHbT, uHbFly;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2(uv.x, (uv.y + 3.0 - hLook.x) * 0.25);')
      .replace('#include <beginnormal_vertex>', `float fu = position.x, fk = uHbFly, fa = fu * 8.0 - uHbT * (4.0 + 7.0 * fk) + hLook.z, amp = 0.09 * (0.35 + 0.65 * fk);
vec3 fP = vec3(fu * (0.25 + 0.75 * fk), position.y * (1.0 - hLook.y * fu * 0.9) - hLook.y * fu * 0.45, 0.0);
fP.y -= (1.0 - fk) * fu * hLook.w * 0.8 / max(hLook.w, 1.0) + 0.04 * fu * sin(fa * 0.7);   // hangs in light air
fP.z = amp * fu * sin(fa + position.y * 2.0) + 0.05 * fk * fu * sin(fa * 2.1 - position.y * 5.0);
vec3 objectNormal = normalize(vec3(-amp * (sin(fa + position.y * 2.0) + fu * 8.0 * cos(fa + position.y * 2.0)), 0.0, 1.0));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = fP;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', THROUGH);
  };
  const mesh = instanced(geo, mat, list.length, 'harbourFlags', new THREE.Vector3(CX + 20, 8, CZ), 130);
  list.forEach((f, i) => f.i = i);
  return { mesh, U };
}

// ---------------------------------------------------------------- small boats (bow to -z)
function hullPieces(L, B, fb, { side, stripe = side, rail, inside, stern = 0.7, deck = false }) {
  const out = [], NS = 14, pos = new Map(), quad = (hex, a, b, c, d) => { let p = pos.get(hex); if (!p) pos.set(hex, p = []); p.push(...a, ...b, ...c, ...a, ...c, ...d); };
  const ring = (i, sx) => {
    const s = i / NS, hb = B / 2 * (1 - (1 - Math.min(1, s / 0.55)) ** 2) * (1 - (1 - stern) * Math.max(0, (s - 0.55) / 0.45) ** 2), y = fb * (1 + 0.3 * (2 * s - 1) ** 2 * (s < 0.5 ? 1.4 : 0.6)), z = (s - 0.5) * L, k = (x, yy) => [sx * x, yy, z];
    return [k(0, -0.22), k(hb * 0.82, -0.04), k(hb * 0.95, y * 0.55), k(hb, y - 0.09), k(hb + 0.015, y), k(Math.max(0, hb - 0.09), y), k(Math.max(0, hb - 0.12), deck ? y - 0.03 : 0.16), k(0, deck ? y : 0.16)];
  };
  const cols = [0x5a2a22, side, side, stripe, rail, inside, inside];
  for (let i = 0; i < NS; i++) for (const sx of [1, -1]) { const a = ring(i, sx), b = ring(i + 1, sx); for (let j = 0; j < 7; j++) sx > 0 ? quad(cols[j], a[j], b[j], b[j + 1], a[j + 1]) : quad(cols[j], a[j], a[j + 1], b[j + 1], b[j]); }
  { const c = [0, fb * 0.6, L / 2], p = ring(NS, 1), q = ring(NS, -1);   // transom: a fan round the whole section
    for (let j = 0; j < 4; j++) { quad(side, c, p[j + 1], p[j], c); quad(side, c, q[j], q[j + 1], c); }
    quad(side, c, q[4], p[4], c); }
  for (const [hex, p] of pos) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); out.push(tint(g, hex)); }
  return out;
}
const outboard = (z, y) => [box(0.24, 0.3, 0.34, 0, y + 0.22, z + 0.14, 0x1c1f23), box(0.08, 0.7, 0.1, 0, y - 0.26, z + 0.1, 0x2a2e33), rod([0, y + 0.2, z], [-0.1, y + 0.22, z - 0.45], 0.022, 0x1c1f23)];
// crew: [x, seat height, z, heading relative to the bow, mode 2 sitting / 0 standing]
const BOATS = {
  pasara: () => ({ L: 5.2, B: 1.9, g: [...hullPieces(5.2, 1.9, 0.55, { side: 0xeeeae0, stripe: 0x1f5c8c, rail: 0x8a5a34, inside: 0x9c7a55, stern: 0.55 }), box(1.5, 0.06, 0.28, 0, 0.46, 0.2, 0x7a5231), box(1.1, 0.06, 0.3, 0, 0.46, 1.75, 0x7a5231), box(0.7, 0.32, 0.6, 0, 0.32, -0.9, 0x2e6e86), ...outboard(2.62, 0.55)], crew: [[-0.3, 0.49, 1.72, 0.25, 2], [0.2, 0.49, 0.22, Math.PI + 0.4, 2]] }),
  tender: () => ({ L: 3.6, B: 1.6, g: [...[-1, 1].flatMap((s) => [rod([s * 0.62, 0.27, -0.9], [s * 0.62, 0.27, 1.65], 0.21, 0x8f969c, 10), rod([s * 0.62, 0.27, -0.9], [0, 0.34, -1.75], 0.21, 0x8f969c, 10), tint(new THREE.SphereGeometry(0.21, 10, 8).translate(s * 0.62, 0.27, -0.9), 0x8f969c), tint(new THREE.SphereGeometry(0.21, 10, 8).translate(s * 0.62, 0.27, 1.65), 0x555c62)]), box(1.1, 0.12, 2.5, 0, 0.1, 0.25, 0x555c62), box(1.0, 0.45, 0.1, 0, 0.3, 1.55, 0x3a4046), box(1.0, 0.06, 0.24, 0, 0.4, 0.55, 0x3a4046), ...outboard(1.68, 0.5)], crew: [[0.35, 0.44, 0.9, 0.2, 2]] }),
  taxi: () => ({ L: 9, B: 2.8, g: [...hullPieces(9, 2.8, 0.8, { side: 0xf2f2ee, stripe: 0x1d4f86, rail: 0xb08a5a, inside: 0xcfc8ba, stern: 0.85 }), ...[-1, 1].flatMap((s) => [-0.6, 3.2].map((z) => rod([s * 1.1, 0.7, z], [s * 1.1, 2.35, z], 0.03, 0xcfd3d8))), box(2.45, 0.07, 4.2, 0, 2.38, 1.3, 0x1d4f86), box(2.3, 0.05, 4.0, 0, 2.43, 1.3, 0xf2f2ee), box(1.6, 0.55, 0.08, 0, 1.2, -1.15, 0x1b2a36), box(0.8, 0.8, 0.5, 0.45, 0.6, -0.8, 0xf2f2ee), ...[-0.95, 0.95].map((x) => box(0.45, 0.08, 3.4, x, 0.55, 1.6, 0x9c7a55))], crew: [[0.45, 0.16, -0.35, 0, 0], [-0.95, 0.59, 0.6, 1.57, 2], [-0.95, 0.59, 1.7, 1.57, 2], [0.95, 0.59, 2.4, -1.57, 2]] }),
  sailer: () => ({ L: 6.2, B: 2.1, g: [...hullPieces(6.2, 2.1, 0.6, { side: 0xf0ece2, stripe: 0x8c2f2a, rail: 0x8a5a34, inside: 0xc9b48a, stern: 0.7, deck: true }), box(1.1, 0.28, 1.6, 0, 0.74, -0.55, 0xf0ece2), rod([0, 0.6, -0.55], [0, 7.6, -0.55], 0.045, 0xc9ced4), rod([0, 1.5, -0.55], [0, 1.5, 1.9], 0.035, 0xc9ced4), rod([0, 7.3, -0.55], [0, 0.75, -3.0], 0.008, 0x8a9098, 3), box(0.06, 0.06, 0.9, 0, 0.9, 2.45, 0x8a5a34)], crew: [[0.55, 0.72, 1.9, 0.3, 2], [0.6, 0.72, 0.8, 1.3, 2]] }),
};
function sailGeometry() {   // main on the boom and a jib, with a little belly (towards +x; mirrored for the other tack)
  const p = [], panel = (tack, head, clew, belly) => { const N = 6, at = (i, j) => { const v = i / N, u = i < N ? j / (N - i) : 0, o = belly * 4 * u * (1 - u) * (1 - v); return [0, 1, 2].map((k) => tack[k] + (head[k] - tack[k]) * v + (clew[k] - tack[k]) * u * (1 - v) + (k ? 0 : o)); };
    for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) { p.push(...at(i, j), ...at(i, j + 1), ...at(i + 1, j)); if (j < N - i - 1) p.push(...at(i, j + 1), ...at(i + 1, j + 1), ...at(i + 1, j)); } };
  panel([0, 1.55, -0.5], [0, 7.4, -0.55], [0.55, 1.6, 1.85], 0.28); panel([0, 0.85, -2.95], [0, 6.3, -0.75], [0.6, 1.0, -0.35], 0.22);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
}
function foamTexture(rnd) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1500; i++) { const x = rnd() * 128, y = rnd() * 128, r = 0.7 + rnd() ** 3 * 3.5; g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.5})`; for (const dx of [-128, 0, 128]) for (const dy of [-128, 0, 128]) { g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const glowTexture = () => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); };

// ================================================================
export function createHarbour({ scene, ocean, camera, yacht, marina, wind, groundHeight, now }) {
  const mobile = matchMedia('(pointer: coarse)').matches, rnd = mulberry(4711);
  const group = new THREE.Group(); group.name = 'harbour'; scene.add(group);
  camera.layers.enable(SMALL);
  const small = (o) => { o.layers.set(SMALL); o.userData.thinWater = false; group.add(o); return o; };   // (thinWater: nor in water.js's depth prepass)
  const fleet = marina.fleet;

  // ---- small boats
  const boatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  const sailMat = new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.75, side: THREE.DoubleSide }), sailGeo = sailGeometry();
  sailMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', THROUGH); };
  sailMat.customProgramCacheKey = () => 'harbourSail';
  const craft = ROUTES.slice(0, mobile ? 3 : ROUTES.length).map((def, k) => {
    const spec = BOATS[def.type](), mesh = new THREE.Mesh(mergeGeometries(spec.g), boatMat); mesh.name = 'harbourBoat'; mesh.receiveShadow = true; mesh.rotation.order = 'YXZ'; group.add(mesh);
    let sail = null; if (def.type === 'sailer') { sail = new THREE.Mesh(sailGeo, sailMat); mesh.add(sail); }
    return { ...spec, route: buildRoute(def), mesh, sail, s: {}, w: {}, ox: 0, oz: 0, rate: 1, lag: 0, a: {}, ph: k * 2.3 };
  });

  // ---- people: walkers, sitters, talkers, then the boats' crews
  const folk = [];
  if (!mobile) {
    for (const l of LANES) { const len = laneLength(l); for (let i = 0; i < l.n; i++) {
      const d = (i + rnd() * 0.3) * len / l.n, couple = l.pairs && rnd() < 0.3, lamp = l.x === 448.6;
      for (const side of couple ? [-0.25, 0.25] : [0]) folk.push({ lane: l, d, side, scale: 0.93 + rnd() * 0.12, keep: rnd() < (lamp ? 0.55 : 0.2) });
    } }
    for (const [x, top, z, h, bench] of marina.seats) if (rnd() < (bench ? 0.2 : 0.3)) { const scale = 0.93 + rnd() * 0.1; folk.push({ x, y: top + 0.08 - 0.92 * scale, z, h, mode: 2, scale, keep: !bench && rnd() < 0.65 }); }
    for (const z of [-465, -461.5, -459.8, -453, -371, -366.5, -359]) { const scale = 0.93 + rnd() * 0.1; folk.push({ x: 440.17, y: 1.82 - 0.92 * scale, z, h: -Math.PI / 2 + (rnd() - 0.5) * 0.4, mode: 2, scale, keep: rnd() < 0.2, shade: false }); }   // on the quay edge, legs over the water
    for (const [x, z, n] of [[460, -446, 3], [461.5, -458, 2], [459.5, -435.5, 2], [447.8, -425, 2], [451, -419, 3], [451, -441, 2], [455, -431, 2]]) {
      const a0 = rnd() * TAU; for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU; folk.push({ x: x + Math.sin(a) * 0.55, y: z > -430 || x < 457 ? 1.575 : 1.53, z: z - Math.cos(a) * 0.55, h: a + Math.PI, mode: 0, talk: i / n + rnd(), scale: 0.93 + rnd() * 0.12, keep: rnd() < 0.3 }); }
    }
  }
  for (const c of craft) for (const [x, y, z, h, mode] of c.crew) { const scale = 0.94 + rnd() * 0.08; folk.push({ boat: c, x, y: mode === 2 ? y + 0.08 - 0.92 * scale : y, z, h, mode, scale, keep: true, shade: false }); }
  const people = createPeople(folk.length, rnd); small(people.mesh);
  const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const blobs = small(instanced(new THREE.CircleGeometry(0.27, 10).rotateX(-Math.PI / 2), blobMat, folk.length, 'harbourBlobs', new THREE.Vector3(CX + 30, 2, CZ), 140));

  // ---- gulls: [0..7] round the harbour, [8..11] over the fishing boats, [12..] sitting, the last two follow your boat
  const NG = mobile ? 0 : 20, pose = new Float32Array(NG * 2), poseA = new THREE.InstancedBufferAttribute(pose, 2); poseA.setUsage(THREE.DynamicDrawUsage);
  let gulls = null; const birds = [];
  if (NG) {
    const g = gullGeometry(); g.setAttribute('hPose', poseA);
    gulls = small(instanced(g, gullMaterial(), NG, 'harbourGulls'));
    const fishers = craft.filter((_, i) => ROUTES[i].type === 'pasara');
    const perch = [[441.4, 2.2, -390], [441.4, 2.2, -420], [441.4, 2.2, -444], [346.6, 4.32, -430]];
    const float = [[372, -360], [386, -338], [383.5, -337]];
    for (let i = 0; i < NG; i++) {
      const b = { ph: rnd() * 100, r: 14 + rnd() * 30, v: 6 + rnd() * 3, h: 9 + rnd() * 17, dir: rnd() < 0.3 ? -1 : 1, scale: 0.92 + rnd() * 0.18 };
      if (i < 9) Object.assign(b, { cx: 370 + rnd() * 45, cz: -480 + rnd() * 120, h: 15 + rnd() * 16 });   // over the water: the circles stop short of the roofs
      else if (i < 13) Object.assign(b, { over: fishers[i % fishers.length], r: 4 + rnd() * 6, h: 4 + rnd() * 5, v: 5 });
      else if (i < 17) Object.assign(b, { sit: perch[i - 13], h0: rnd() * TAU });
      else if (i < 18) Object.assign(b, { water: float[0], h0: rnd() * TAU });
      else Object.assign(b, { follow: true, r: 6 + rnd() * 9, h: 7 + rnd() * 6, v: 6, x: 400, y: 20, z: -420 });
      birds.push(b);
    }
  }

  // ---- flags, and the lines that hold the moored boats
  const flags = [{ x: 453.62, y: 11.5, z: -396.6, w: 2.3, h: 1.25, row: 0 }];
  fleet.boats.forEach((b, i) => {
    b.T = 1.7 + b.loa * 0.19 + rnd() * 0.35; b.ph = rnd() * TAU; b.k = Math.sqrt(8.5 / b.loa); b.m = new THREE.Matrix4();
    const d = b.D, s = b.loa / d.loa, deck = d.fb + 0.08;
    b.pts = [[-d.B * 0.75, deck, d.z1 - 0.5], [d.B * 0.75, deck, d.z1 - 0.5], [-d.B * 0.45, deck + d.shB * 0.6, d.z0 + 1.4], [d.B * 0.45, deck + d.shB * 0.6, d.z0 + 1.4]].map((p) => new THREE.Vector3(...p));
    if (i % 4 === 1) flags.push({ boat: b, at: new THREE.Vector3(-d.B * 0.45, d.fb + 1.55 / s, d.z1 - 0.15), staff: new THREE.Vector3(-d.B * 0.45, d.fb, d.z1 - 0.15), w: 0.9, h: 0.55, row: 0 });
    if (i % 5 === 2) flags.push({ boat: b, at: new THREE.Vector3(d.sw * 0.6, d.spr[0], d.mastZ), w: 0.6, h: 0.36, row: 1 + (i % 3), pennant: true });
  });
  const flag = createFlags(flags); small(flag.mesh);
  const lineGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 4).translate(0, 0.5, 0), staffs = flags.filter((f) => f.staff);
  const lines = small(instanced(lineGeo, new THREE.MeshStandardMaterial({ color: 0xcfc6ae, roughness: 0.9 }), fleet.boats.length * 4 + staffs.length, 'harbourLines', new THREE.Vector3(CX - 10, 1, CZ), 90));
  const segment = (i, a, b) => { D.subVectors(b, a); const l = D.length() || 1e-3; Q.setFromUnitVectors(UP, D.divideScalar(l)); lines.setMatrixAt(i, M2.compose(a, Q, S.set(1, l, 1))); };

  // ---- boat wakes (one strip mesh) and navigation lights (one point cloud)
  const NW = 22, NB = craft.length, wpos = new Float32Array(NB * NW * 9), wcol = new Float32Array(NB * NW * 12), wuv = new Float32Array(NB * NW * 6), wix = [];
  for (let b = 0; b < NB; b++) for (let k = 0; k < NW - 1; k++) for (let j = 0; j < 2; j++) { const a = (b * NW + k) * 3 + j; wix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  const wg = new THREE.BufferGeometry(); wg.setIndex(wix);
  for (const [n, a, s] of [['position', wpos, 3], ['color', wcol, 4], ['uv', wuv, 2]]) wg.setAttribute(n, new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage));
  wg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(wpos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const wake = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, transparent: true, depthWrite: false, alphaMap: foamTexture(mulberry(5)), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  wake.name = 'harbourWake'; wake.frustumCulled = false; wake.renderOrder = 2; small(wake);
  const lpos = new Float32Array(NB * 9), lcol = new Float32Array(NB * 9), lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(lpos, 3).setUsage(THREE.DynamicDrawUsage)); lg.setAttribute('color', new THREE.BufferAttribute(lcol, 3).setUsage(THREE.DynamicDrawUsage));
  const lights = new THREE.Points(lg, new THREE.PointsMaterial({ size: 9 * Math.min(devicePixelRatio, 1.5), sizeAttenuation: false, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  lights.frustumCulled = false; lights.visible = false; group.add(lights);

  const smp = {};
  function moveBoats(dt, t, T, dark) {
    const yp = yacht.group.position, reach = yacht.dims.loa / 2 + 9, night = dark > 0.3;
    for (let n = 0; n < NB; n++) {
      const c = craft[n];
      // In the lanes there is no room to go round you, so a boat eases to a stop while you lie across its path and then
      // hurries to get back on time (local only). Gives up after 40 s and passes through, e.g. if you anchor in the fairway.
      { const q = c.route.at(T - c.lag + 4, c.a), hd = yacht.telemetry.heading || 0, ux = Math.sin(hd), uz = -Math.cos(hd), half = yacht.dims.loa / 2;
        const gap = (x, z) => { const k = clamp((x - yp.x) * ux + (z - yp.z) * uz, -half, half); return Math.hypot(x - yp.x - ux * k, z - yp.z - uz * k); };   // to your centreline
        const room = c.B / 2 + yacht.dims.beam / 2 + 1.5, here = c.route.at(T - c.lag, c.s);
        const blocked = c.lag < 40 && inMarinaZone(here.x, here.z) && gap(q.x, q.z) < room && gap(q.x, q.z) < gap(here.x, here.z);
        c.rate += ((blocked ? 0 : c.lag > 0.05 ? 1.35 : 1) - c.rate) * (1 - Math.exp(-1.2 * dt));
        c.lag = Math.max(0, c.lag + (1 - c.rate) * dt); }
      const o = c.route.at(T - c.lag, c.s); o.v *= c.rate;
      // keep out of your way: a side-step in open water (in the harbour there is no room: the boats just pass through)
      let tx = 0, tz = 0; const dx = o.x - yp.x, dz = o.z - yp.z, d = Math.hypot(dx, dz) || 1;
      if (d < reach && !inMarinaZone(o.x, o.z)) { tx = dx / d * (reach - d); tz = dz / d * (reach - d); if (groundHeight(o.x + tx, o.z + tz) > -1.5) tx = tz = 0; }
      const e = 1 - Math.exp(-0.7 * dt); c.ox += (tx - c.ox) * e; c.oz += (tz - c.oz) * e;
      const x = o.x + c.ox, z = o.z + c.oz, fx = Math.sin(o.h), fz = -Math.cos(o.h), hl = c.L * 0.4;
      const yb = ocean.getHeight(x + fx * hl, z + fz * hl, t), ys = ocean.getHeight(x - fx * hl, z - fz * hl, t), y = (yb + ys) / 2;
      let roll = 0.035 * Math.sin(t * 2.1 + c.ph) * (1 - Math.min(1, o.v / 5) * 0.6), pitch = Math.atan2(yb - ys, 2 * hl) + Math.min(0.09, o.v * o.v * (c.sail ? 0 : 0.0022));
      if (c.sail) {
        const rel = Math.atan2(Math.sin(wind.dir - o.h), Math.cos(wind.dir - o.h)), side = rel < 0 ? -1 : 1;   // the side the wind blows to (+ = starboard)
        roll += -side * Math.min(0.26, wind.speed * 0.022) * Math.abs(Math.sin(rel));
        c.sail.scale.x = side * (0.35 + 0.65 * Math.min(1, (Math.PI - Math.abs(rel)) / 1.2));   // ponytail: no tacking; head to wind it only flattens
      }
      c.mesh.position.set(x, y - 0.03, z); c.mesh.rotation.set(pitch, -o.h, roll); c.mesh.updateMatrix(); c.mesh.updateMatrixWorld();
      // wake: where the route was a moment ago
      const back = c.L * 0.45, k0 = Math.min(1, Math.max(0, o.v - 0.6) / 2.5);
      for (let k = 0; k < NW; k++) {
        const w = k ? c.route.at(T - c.lag - k * 0.45 - back / (o.v + 1), c.w) : o, fade = 1 - k / (NW - 1);
        const wx = k ? w.x + c.ox * fade : x - fx * back, wz = k ? w.z + c.oz * fade : z - fz * back, half = c.B * 0.22 + k * 0.1 * Math.min(1.4, w.v / 3);
        const h = ocean.getHeight(wx, wz, t) + 0.07, rx = Math.cos(w.h) * half, rz = Math.sin(w.h) * half, a = k0 * fade ** 1.4 * Math.min(1, w.v / 2) * Math.min(1, k * 0.5 + 0.4);
        const i = (n * NW + k) * 3;
        for (let j = 0; j < 3; j++) {
          const px = wx + rx * (j - 1), pz = wz + rz * (j - 1), v = i + j;
          wpos[v * 3] = px; wpos[v * 3 + 1] = h; wpos[v * 3 + 2] = pz; wuv[v * 2] = px / 2.1; wuv[v * 2 + 1] = pz / 2.1;
          wcol[v * 4] = wcol[v * 4 + 1] = wcol[v * 4 + 2] = 0.9; wcol[v * 4 + 3] = a * (j === 1 ? 1.1 : k < 3 ? 0 : 0.25);
        }
      }
      if (night) {   // sidelights (seen from their own side only) and an all-round white
        const cx = camera.position.x - x, cz = camera.position.z - z, bearing = Math.atan2(Math.sin(Math.atan2(cx, -cz) - o.h), Math.cos(Math.atan2(cx, -cz) - o.h));
        for (let j = 0; j < 3; j++) {
          P.set(j === 2 ? 0 : (j ? 1 : -1) * c.B * 0.42, j === 2 ? (c.sail ? 7.7 : c.L > 8 ? 2.6 : 1.5) : 0.75, j === 2 ? c.L * 0.25 : -c.L * 0.25).applyMatrix4(c.mesh.matrixWorld);
          P.toArray(lpos, (n * 3 + j) * 3);
          const on = j === 2 || (j ? bearing > -0.02 && bearing < 1.97 : bearing < 0.02 && bearing > -1.97), rgb = j === 2 ? [1, 0.9, 0.7] : j ? [0.05, 1, 0.3] : [1, 0.06, 0.03];
          for (let q = 0; q < 3; q++) lcol[(n * 3 + j) * 3 + q] = on ? rgb[q] * dark : 0;
        }
      }
    }
    for (const k in wg.attributes) if (k !== 'normal') wg.attributes[k].needsUpdate = true;
    lights.visible = night; if (night) lg.attributes.position.needsUpdate = lg.attributes.color.needsUpdate = true;
  }

  function moveFleet(t, T) {
    const W = wind.speed, A0 = 0.01 + 0.0028 * Math.min(W, 22);
    fleet.boats.forEach((b, i) => {
      const w = TAU / b.T, roll = A0 * b.k * (Math.sin(T * w + b.ph) + 0.35 * Math.sin(T * w * 1.63 + b.ph * 2.1)), pitch = 0.35 * A0 * b.k * Math.sin(T * w * 1.31 + b.ph * 0.7);
      const y = ocean.getHeight(b.x, b.z, t) + 0.3 * A0 * Math.sin(T * w * 0.87 + b.ph * 1.7), s = b.loa / b.D.loa;
      compose(b.m, b.x, y, b.z, pitch, b.th, roll, s);
      for (const [im, k] of b.parts) { im.setMatrixAt(k, b.m); im.instanceMatrix.needsUpdate = true; }
      // two lines to the spine, two to the finger cleats either side
      for (let j = 0; j < 4; j++) {
        A.copy(b.pts[j]).applyMatrix4(b.m);
        const side = A.z > b.z ? 1 : -1, toSpine = Math.abs(A.x - b.edge) < b.loa / 2;
        if (toSpine) B.set(b.edge - b.d * 0.12, 0.4, b.z + side * Math.min(2.2, b.beam * 0.5 + 0.3)); else B.set(b.edge + b.d * Math.min(10.4, b.loa * 0.8), 0.42, b.z + side * 2.12);
        segment(i * 4 + j, A, B);
      }
    });
    staffs.forEach((f, i) => segment(fleet.boats.length * 4 + i, A.copy(f.staff).applyMatrix4(f.boat.m), B.copy(f.at).applyMatrix4(f.boat.m)));
    lines.instanceMatrix.needsUpdate = true;
    if (fleet.yacht) { fleet.yacht.rotation.z = A0 * 0.35 * Math.sin(T * 1.1); fleet.yacht.position.y = 0.5 * ocean.getHeight(fleet.yacht.position.x, fleet.yacht.position.z, t); }
  }

  function moveFlags(T) {
    const d = wind.dir;
    flag.U.uHbT.value = T % 3600; flag.U.uHbFly.value = clamp((wind.speed - 0.8) / 7, 0, 1);
    for (const f of flags) {
      if (f.boat) A.copy(f.at).applyMatrix4(f.boat.m); else A.set(f.x, f.y, f.z);
      flag.mesh.setMatrixAt(f.i, M.compose(A, Q.setFromAxisAngle(UP, Math.PI / 2 - d), S.set(f.w, f.h, f.w)));
    }
    flag.mesh.instanceMatrix.needsUpdate = true;
  }

  const lp = {};
  function movePeople(T, dark) {
    const a = people.anim.array, quiet = dark > 0.55;
    folk.forEach((p, i) => {
      let shown = p.keep || !quiet;
      if (p.lane) {
        const l = p.lane, step = 0.68 * p.scale, d = p.d + l.v * T, o = laneAt(l, d, p.side, lp);
        compose(M, o.x, 1.575, o.z, 0, -o.h, 0, p.scale);
        a[i * 4] = (d / (2 * step)) % 1; a[i * 4 + 1] = 1; a[i * 4 + 2] = 1; a[i * 4 + 3] = step / p.scale;
      } else {
        compose(M, p.x, p.y, p.z, 0, -p.h, 0, p.scale);
        if (p.boat) M.premultiply(p.boat.mesh.matrix);
        a[i * 4] = p.talk === undefined ? 0 : (T * 0.13 + p.talk) % 1; a[i * 4 + 1] = p.mode; a[i * 4 + 2] = p.talk === undefined ? 0 : 1; a[i * 4 + 3] = (i * 0.618) % 1;
      }
      people.mesh.setMatrixAt(i, shown ? M : ZERO);
      shown &&= p.shade !== false && p.mode !== 2;
      if (shown) M.setPosition(M.elements[12], M.elements[13] + 0.012, M.elements[14]);
      blobs.setMatrixAt(i, shown ? M : ZERO);
    });
    people.anim.needsUpdate = true; people.mesh.instanceMatrix.needsUpdate = true; blobs.instanceMatrix.needsUpdate = true;
  }

  // a wheeling gull: a circle whose centre and size wander
  const circle = (b, T, cx, cz, out) => {
    const w = b.dir * b.v / b.r, a = T * w + b.ph, r = b.r * (1 + 0.22 * Math.sin(T * 0.11 + b.ph));
    return out.set(cx + Math.cos(a) * r + 9 * Math.sin(T * 0.047 + b.ph * 2), b.h + 2.5 * Math.sin(T * 0.19 + b.ph * 3), cz + Math.sin(a) * r + 9 * Math.cos(T * 0.038 + b.ph));
  };
  function moveGulls(dt, t, T) {
    const yp = yacht.group.position, nearBoat = Math.hypot(yp.x - CX, yp.z - CZ) < 450;
    birds.forEach((b, i) => {
      let x, y, z, h, bank = 0, pitch = 0, flap = 0.14, fold = 0;
      if (b.sit || b.water) {
        const s = b.sit || b.water; fold = 1; h = b.h0 + 0.7 * Math.sin(T * 0.13 + b.ph) * Math.sin(T * 0.071);
        if (b.sit) { [x, y, z] = s; } else { x = s[0]; z = s[1]; y = ocean.getHeight(x, z, t) + 0.04; }
      } else {
        if (b.follow) {   // loiters astern of you, or over the quay when you are away
          const hd = yacht.telemetry.heading || 0, tx = nearBoat ? yp.x - Math.sin(hd) * 14 : 430, tz = nearBoat ? yp.z + Math.cos(hd) * 14 : -400;
          circle(b, T, tx, tz, A); if (nearBoat) A.y += yacht.dims.loa;
          D.set(A.x - b.x, A.y - b.y, A.z - b.z); const d = D.length(), stepLen = Math.min(d, (b.v + Math.min(6, d * 0.2)) * dt);
          if (d > 0.01) D.multiplyScalar(stepLen / d);
          b.x += D.x; b.y += D.y; b.z += D.z; x = b.x; y = b.y; z = b.z;
          if (D.x || D.z) { const nh = Math.atan2(D.x, -D.z), turn = Math.atan2(Math.sin(nh - (b.hd ?? nh)), Math.cos(nh - (b.hd ?? nh))); b.hd = nh; bank = clamp(turn / Math.max(dt, 0.01) * 0.7, -0.7, 0.7); }
          h = b.hd || 0;
        } else {
          const o = b.over?.s, cx = o ? o.x : b.cx, cz = o ? o.z : b.cz;
          circle(b, T, cx, cz, A); circle(b, T + 0.25, cx, cz, B); x = A.x; y = A.y; z = A.z;
          h = Math.atan2(B.x - x, -(B.z - z)); pitch = Math.atan2(B.y - y, Math.hypot(B.x - x, B.z - z));
          bank = b.dir * Math.atan(b.v * b.v / (b.r * 9.8));   // leaning into the turn
        }
        const burst = clamp((Math.sin(T * 0.53 + b.ph) + Math.sin(T * 0.217 + b.ph * 2.3) - 0.9) * 3, 0, 1);   // mostly gliding, now and then a few beats
        flap = 0.14 + burst * 0.55 * Math.sin(T * TAU * 2.8 + b.ph);
      }
      compose(M, x, y, z, pitch, -h, -bank, b.scale);
      gulls.setMatrixAt(i, M); pose[i * 2] = flap; pose[i * 2 + 1] = fold;
    });
    gulls.instanceMatrix.needsUpdate = poseA.needsUpdate = true;
  }

  let dk = 0;
  function update(dt, t, dark = 0) {
    const T = now() / 1000, far = Math.hypot(camera.position.x - CX, camera.position.z - CZ);
    group.visible = far < 1600; if (!group.visible) return;
    dk = dark;
    moveBoats(dt, t, T, dk);
    const near = far < 700;
    people.mesh.visible = blobs.visible = flag.mesh.visible = lines.visible = near;
    if (gulls) gulls.visible = near;
    if (!near) return;
    moveFleet(t, T); moveFlags(T);
    people.U.uHbLamp.value = dk; blobMat.opacity = 0.32 * (1 - 0.7 * dk);
    movePeople(T, dk);
    if (gulls) moveGulls(dt, t, T);
  }
  return { update, group, folk, craft, birds };
}
