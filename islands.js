// islands.js - procedural islands, terrain shader, trees, shore foam, grounding physics.
// API: createIslands(scene) -> { group, groundHeight(x,z), collide(yacht,dt), update(t,camera), islands }
import * as THREE from 'three';
import { marinaGround, inMarinaZone } from './marina.js';
import { bayGround } from './anchorage.js';

// ---------------------------------------------------------------- tuning
export const TUNE = {
  seabed: -60,            // deep-sea floor (m)
  rn0: 0.42,              // shoreline radius / island outer radius (Rs = R / rn0)
  meshExtent: 0.8,        // terrain mesh half-size as a fraction of Rs
  foamY: 0.4,             // foam sheet height above sea level (m)
  // grounding
  hullPts: [              // sloop default (yacht.hullPts overrides per boat); body frame: x right, y up (waterline = +0.08), z aft; bow = -Z
    [0, -1.9, -1.4], [0, -2.0, -0.8], [0, -1.8, -0.2],  // keel fin + bulb (draft ~2.1 m)
    [0, -0.2, -4.7], [0, -0.5, -2.5], [0, -0.5, 2.5], [0, -0.1, 4.8], // stem .. transom
    [0, -1.3, 4.55],                                    // rudder
    [1.2, -0.4, 0], [-1.2, -0.4, 0]],                   // bilges
  com: [0, -0.8, 0.1],    // must match yacht.js C.com
  groundDrag: 3.5,        // 1/s velocity damping while grounded (+ extra per metre of penetration)
  groundDragPen: 3.0,
  spinDrag: 2.0,          // 1/s angular damping while grounded
  maxPush: 1.5,           // max horizontal push-out per call (m)
  pitchKick: 0.03,        // rad/s of bow-up kick per m/s on touchdown
  gradEps: 1.5,           // m, central difference step for gradient
};

// ---------------------------------------------------------------- noise (analytic, deterministic)
function hash(ix, iy, s) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, s, oct) {
  let a = 0.5, sum = 0, norm = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    sum += a * vnoise(x * f + i * 17.3, y * f - i * 9.1, s + i); norm += a; a *= 0.5; f *= 2.03;
  }
  return sum / norm;
}
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function ss(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- island layout
// x,z centre (m; -Z north), R = nominal shoreline radius, asp = elongation, amp = relief (m),
// ridge 0..1 = ridged-noise mix, pw = height profile exponent, seg = mesh segments
const SPECS = [
  { name: 'Monte (mountain)', x: -1900, z: -2400, R: 800, asp: 1.35, rot: 0.6, amp: 440, ridge: 0.85, pw: 1.1, seg: 256, trees: 4600 },
  { name: 'Hill A',           x: 750,   z: -500,  R: 260, asp: 1.3,  rot: 2.2, amp: 170,  ridge: 0.3,  pw: 1.0, seg: 192, trees: 1500 },
  { name: 'Hill B',           x: 2400,  z: -1300, R: 330, asp: 1.2,  rot: 0.3, amp: 190, ridge: 0.35, pw: 1.0, seg: 192, trees: 1800 },
  { name: 'Hill C',           x: -1500, z: 2500,  R: 420, asp: 1.5,  rot: 1.1, amp: 210, ridge: 0.4,  pw: 1.0, seg: 224, trees: 2200 },
  { name: 'Hill D',           x: 3500,  z: 2700,  R: 500, asp: 1.1,  rot: 2.8, amp: 230, ridge: 0.5,  pw: 1.0, seg: 224, trees: 2600 },
  { name: 'Islet 1',          x: -550,  z: -700,  R: 55,  asp: 1.4,  rot: 0.9, amp: 16,  ridge: 0.7,  pw: 0.7, seg: 128, trees: 0 },
  { name: 'Islet 2',          x: 1150,  z: 1500,  R: 45,  asp: 1.2,  rot: 2.0, amp: 12,  ridge: 0.6,  pw: 0.7, seg: 128, trees: 0 },
  { name: 'Islet 3',          x: 300,   z: 3200,  R: 70,  asp: 1.6,  rot: 0.2, amp: 22,  ridge: 0.8,  pw: 0.7, seg: 128, trees: 20 },
];
SPECS.forEach((s, i) => {
  s.seed = 101 + i * 37;
  s.Rs = s.R / TUNE.rn0;
  s.cut = s.Rs * Math.max(1, s.asp);
  s.cut2 = s.cut * s.cut;
  s.cos = Math.cos(s.rot); s.sin = Math.sin(s.rot);
});

function islandH(I, x, z) {
  const dx = x - I.x, dz = z - I.z;
  if (dx * dx + dz * dz >= I.cut2) return TUNE.seabed;
  const u = I.cos * dx + I.sin * dz, v = (-I.sin * dx + I.cos * dz) / I.asp;
  const k = 1 / I.R, s = I.seed;
  let rn = Math.hypot(u, v) / I.Rs;
  rn *= 1 + 0.5 * (fbm(u * k * 0.9, v * k * 0.9, s, 3) - 0.5);       // ragged coastline
  if (rn >= 1) return TUNE.seabed;
  const sh = ss(1, TUNE.rn0, rn);
  const b = TUNE.seabed * (1 - sh);                                    // sloping seabed, flat at shore
  if (rn >= TUNE.rn0) return b;
  const e = (TUNE.rn0 - rn) / TUNE.rn0;
  // domain warp
  const wu = u * k * 1.6 + (fbm(u * k * 1.1, v * k * 1.1, s + 50, 2) - 0.5) * 1.8;
  const wv = v * k * 1.6 + (fbm(u * k * 1.1 + 7, v * k * 1.1 - 3, s + 60, 2) - 0.5) * 1.8;
  const base = fbm(wu, wv, s + 1, 5);
  const rg = 1 - Math.abs(2 * fbm(wu * 0.9 + 3, wv * 0.9 - 5, s + 2, 4) - 1);
  const f = 0.12 + 0.88 * (base * (1 - I.ridge) + rg * rg * I.ridge * 1.15);
  const detail = (fbm(u * 0.08, v * 0.08, s + 3, 3) - 0.5) * 5 * Math.sqrt(e);
  return b + I.amp * Math.pow(e, I.pw) * f + Math.max(0, detail + 0.1) * (e > 0.003 ? 1 : e / 0.003);
}

export function groundHeight(x, z) {
  let h = TUNE.seabed;
  for (let i = 0; i < SPECS.length; i++) { const v = islandH(SPECS[i], x, z); if (v > h) h = v; }
  return bayGround(x, z, marinaGround(x, z, h));   // dredged harbour basin + quay land (marina.js), anchoring bay (anchorage.js)
}

// ---------------------------------------------------------------- materials
const NOISE_GLSL = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fb(vec2 p){ return vn(p)*.5 + vn(p*2.03+7.1)*.25 + vn(p*4.1-3.7)*.125 + vn(p*8.3+1.9)*.0625; }
`;

function makeTerrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aValley;\nvarying vec3 vWP; varying vec3 vWN; varying float vValley;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*normal); vValley=aValley;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vValley;\n' + NOISE_GLSL)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
{
  vec3 N = normalize(vWN); float slope = 1.0 - N.y; float h = vWP.y;
  float n1 = fb(vWP.xz*0.07), n2 = vn(vWP.xz*0.9), n3 = vn(vWP.xz*5.0);
  // cheap triplanar rock detail
  vec3 aN = abs(N); aN /= (aN.x+aN.y+aN.z);
  float rt = vn(vWP.yz*0.6)*aN.x + vn(vWP.xz*0.6)*aN.y + vn(vWP.xy*0.6)*aN.z;
  float rt2 = vn(vWP.yz*3.1)*aN.x + vn(vWP.xz*3.1)*aN.y + vn(vWP.xy*3.1)*aN.z;
  vec3 wetSand=vec3(.04,.034,.026), dry=vec3(.34,.28,.17), grass=vec3(.088,.1,.036), scrub=vec3(.17,.145,.075);
  vec3 dark=vec3(.025,.055,.022), rock=vec3(.10,.095,.085), rockL=vec3(.2,.19,.175), scree=vec3(.3,.28,.26);
  float n4 = fb(vWP.xz*0.017+3.1);
  vec3 c = mix(grass, scrub, smoothstep(.28,.62,n1*.6+n4*.45));
  c = mix(c, dark*1.3, smoothstep(.5,.72,vn(vWP.xz*.23+9.)*.6+n4*.5)*.65);   // maquis patches
  c = mix(c, dark, clamp(vValley*1.6,0.,1.));
  c *= .75 + .5*n2 + .2*(n3-.5);
  float alt = h + (n1-.5)*60.;
  c = mix(c, rockL*(.6+.8*rt), smoothstep(110.,200.,alt));              // above the tree line
  c = mix(c, scree*(.7+.6*rt2), smoothstep(210.,300.,alt)*smoothstep(.05,.3,slope+.1));
  float rk = smoothstep(.2,.42, slope + (rt-.5)*.15);                  // steep faces
  c = mix(c, mix(rock,rockL,rt)*(.6+.8*rt2), rk);
  float beach = smoothstep(3.6,2.2, h+(n1-.5)*1.5) * (1.-smoothstep(.22,.4,slope));
  c = mix(c, dry*(.8+.4*n3), beach);
  float wet = smoothstep(1.3,.1, h+(n2-.5)*.5) * (1.-rk*.6);
  c = mix(c, wetSand, wet);
  c = mix(c, vec3(.05,.07,.065), smoothstep(-.2,-3.,h));                // seabed
  diffuseColor.rgb = c;
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
{
  vec2 q = vWP.xz*1.3; float e = .15;
  float d0 = vn(q)+.5*vn(q*2.7), dx = vn(q+vec2(e,0))+.5*vn(q*2.7+vec2(e*2.7,0)), dz = vn(q+vec2(0,e))+.5*vn(q*2.7+vec2(0,e*2.7));
  vec3 bump = mat3(viewMatrix) * vec3(d0-dx, 0., d0-dz);
  normal = normalize(normal + bump*0.9);
}`);
  };
  return m;
}

const foamUniforms = { uTime: { value: 0 }, uLight: { value: 1 } };
function makeFoamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, foamUniforms]),
    transparent: true, depthWrite: false, fog: true,
    vertexShader: /* glsl */`
      attribute float aH; varying float vH; varying vec2 vXZ;
      #include <fog_pars_vertex>
      void main(){ vH=aH; vXZ=position.xz; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uLight; varying float vH; varying vec2 vXZ;
      ${NOISE_GLSL}
      #include <fog_pars_fragment>
      void main(){
        float d = -vH;                                   // depth below sea level of the terrain under this point
        float n = fb(vXZ*0.35 + uTime*0.03);
        float edgeFade = smoothstep(0.,.35,-d);          // hide over dry land, terrain pokes through anyway
        float edge = 1. - smoothstep(0., .9 + .5*sin(uTime*1.1 + n*6.), d + .3);
        float ph = d*0.7 + n*2.5 - uTime*0.45;
        float lines = pow(.5+.5*sin(6.2832*ph), 3.) * (1. - smoothstep(.4, 3.4, d)) * .4;
        float a = clamp(edge*.9 + lines, 0., 1.) * (.55 + .9*vn(vXZ*1.3 + uTime*.1)) * (1.-edgeFade);
        a = clamp(a,0.,.95) * smoothstep(-.1, .0, d + .0 + .15);
        gl_FragColor = vec4(vec3(1.05,1.1,1.14)*uLight, a*.8);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- trees
function mergeParts(parts) {   // colour = base -> tip gradient over the part's height (dark inside, light where the sun gets)
  const pos = [], nor = [], col = [];
  for (const { geo, lo, hi = lo, fn } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.computeBoundingBox(); const y0 = g.boundingBox.min.y, h = g.boundingBox.max.y - y0;
    const p = g.attributes.position, k = Array.from({ length: p.count }, (_, i) => (p.getY(i) - y0) / h);
    if (fn) fn(g);
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (const q of k) col.push(lo[0] + (hi[0] - lo[0]) * q, lo[1] + (hi[1] - lo[1]) * q, lo[2] + (hi[2] - lo[2]) * q);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
const T = (y) => (g) => g.translate(0, y, 0);
const TRUNK = [0.1, 0.07, 0.045];
// push the vertices in and out by a hash of their position (shared corners stay together): no two silhouettes read as a perfect cone / ball
const ragged = (g, k) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = 1 + (hash(Math.round(x * 50), Math.round(z * 50) + Math.round(y * 50) * 7, 5) - 0.5) * k; p.setXYZ(i, x * s, y + (s - 1) * 0.8, z * s); } return g; };
function pineGeometry() {
  const lo = [0.018, 0.04, 0.016], hi = [0.075, 0.115, 0.04], tier = (r, h, y) => ({ geo: ragged(new THREE.ConeGeometry(r, h, 7, 1, true), 0.5), lo, hi, fn: T(y) });
  return mergeParts([{ geo: new THREE.CylinderGeometry(0.16, 0.28, 2.4, 5, 1, true), lo: TRUNK, fn: T(1.2) }, tier(2.0, 3.0, 2.9), tier(1.7, 2.7, 4.4), tier(1.25, 2.4, 5.9), tier(0.75, 2.1, 7.4)]);
}
function broadGeometry() {   // olive / holm oak: a few ragged crowns on a short trunk
  const lo = [0.028, 0.042, 0.018], hi = [0.125, 0.135, 0.062], ball = (r, x, y, z) => ({ geo: ragged(new THREE.IcosahedronGeometry(r, 1), 0.45), lo, hi, fn: (g) => g.scale(1, 0.78, 1).translate(x, y, z) });
  return mergeParts([{ geo: new THREE.CylinderGeometry(0.16, 0.26, 1.8, 5, 1, true), lo: TRUNK, fn: T(0.9) }, ball(1.7, 0, 2.7, 0), ball(1.15, 1.2, 2.2, 0.5)]);
}
function cypressGeometry() {
  const lo = [0.012, 0.03, 0.013], hi = [0.05, 0.085, 0.032], tier = (r, h, y) => ({ geo: ragged(new THREE.SphereGeometry(1, 9, 9), 0.22), lo, hi, fn: (g) => g.scale(r, h, r).translate(0, y, 0) });
  return mergeParts([{ geo: new THREE.CylinderGeometry(0.1, 0.16, 1, 5, 1, true), lo: TRUNK, fn: T(0.5) }, tier(0.95, 2.6, 3.0), tier(0.78, 2.7, 5.0), tier(0.42, 2.0, 7.4)]);
}
function palmGeometry(fronds = 9, N = 4) {   // ringed trunk, arching fronds folded along the rib
  const parts = [{ geo: new THREE.CylinderGeometry(0.17, 0.27, 6, 8, 1, true), lo: [0.1, 0.07, 0.04], hi: [0.17, 0.12, 0.07], fn: T(3) }, { geo: new THREE.SphereGeometry(0.36, 8, 6), lo: [0.12, 0.08, 0.03], fn: T(5.95) }];
  for (let i = 0; i < fronds; i++) {
    const a = i * 2.4, el = 1.15 - (i / fronds) * 1.35, L = 3.0 + (i % 3) * 0.25, pos = [], rib = []; let x = 0.12, y = 0, e = el;
    for (let k = 0; k <= N; k++) { rib.push([x, y, 0.52 * Math.sin(Math.PI * (0.1 + 0.88 * k / N))]); x += Math.cos(e) * L / N; y += Math.sin(e) * L / N; e -= 1.56 / N; }
    for (let k = 0; k < N; k++) for (const s of [1, -1]) { const [p, q] = [rib[k], rib[k + 1]], A = [p[0], p[1], 0], B = [p[0] + (q[0] - p[0]) * 0.62, p[1] + (q[1] - p[1]) * 0.62, 0], C = [q[0] + 0.3, q[1] - q[2] * 0.6, s * q[2] * 1.15];
      for (const f of [[A, B, C], [A, C, B]]) for (const v of f) pos.push(...v); }   // a leaflet a side, both faces (the material is single-sided)
    for (const f of [[0, N * 0.4 | 0, 0.035], [N * 0.4 | 0, N, 0.02]]) { const [p, q] = [rib[f[0]], rib[f[1]]], w = f[2]; for (const s of [1, -1]) pos.push(p[0], p[1], -w * s, q[0], q[1], -w * s, q[0], q[1], w * s, p[0], p[1], -w * s, q[0], q[1], w * s, p[0], p[1], w * s); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    parts.push({ geo: g, lo: [0.045, 0.075, 0.02], hi: [0.11, 0.16, 0.045], fn: (q) => { q.rotateY(a); q.translate(0, 6.05, 0); } });
  }
  return mergeParts(parts);
}
export { broadGeometry, cypressGeometry, palmGeometry };   // town.js

// ---------------------------------------------------------------- build
export function createIslands(scene) {
  const group = new THREE.Group(); group.name = 'islands';
  const terrainMat = makeTerrainMaterial(), foamMat = makeFoamMaterial();
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const TREES = [pineGeometry(), broadGeometry(), palmGeometry()];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

  for (const I of SPECS) {
    const half = I.Rs * TUNE.meshExtent, N = I.seg, n1 = N + 1, cell = 2 * half / N;
    const H = new Float32Array(n1 * n1), pos = new Float32Array(n1 * n1 * 3);
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const x = I.x - half + i * cell, z = I.z - half + j * cell, h = groundHeight(x, z), k = j * n1 + i;
      H[k] = h; pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    }
    // valley factor: how far below the local neighbourhood mean (for darker vegetation)
    const val = new Float32Array(n1 * n1), kk = Math.max(1, Math.round(45 / cell));
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const g = (a, b) => H[clamp(b, 0, N) * n1 + clamp(a, 0, N)];
      val[j * n1 + i] = clamp(((g(i - kk, j) + g(i + kk, j) + g(i, j - kk) + g(i, j + kk)) / 4 - H[j * n1 + i]) / 25, 0, 1);
    }
    const idx = [], fidx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * n1 + i, b = a + 1, c = a + n1, d = c + 1;
      const lo = Math.min(H[a], H[b], H[c], H[d]), hi = Math.max(H[a], H[b], H[c], H[d]);
      if (hi > -8) idx.push(a, c, b, b, c, d);   // seabed deeper than that is never seen (water is opaque after ~2 m): two thirds of the grid
      if (lo < 0.6 && hi > -5 && !(I.x - half + i * cell > 350 && I.x - half + i * cell < 450 && I.z - half + j * cell > -506 && I.z - half + j * cell < -285)) fidx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aValley', new THREE.BufferAttribute(val, 1));
    geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, terrainMat); mesh.name = I.name; group.add(mesh);

    if (fidx.length) {
      const fp = new Float32Array(pos); for (let k = 0; k < n1 * n1; k++) fp[k * 3 + 1] = TUNE.foamY;
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
      fg.setAttribute('aH', new THREE.BufferAttribute(H, 1));
      fg.setIndex(fidx); fg.computeBoundingSphere();
      const foam = new THREE.Mesh(fg, foamMat); foam.renderOrder = 5; foam.frustumCulled = false; group.add(foam);
    }

    // trees: woods and clearings (noise), pines higher up, broadleaf below, palms by the water; one instanced mesh a kind and island, so islands out of view cost nothing
    const rnd = mulberry(I.seed * 7 + 1), kinds = [[], [], []];
    for (let a = 0, placed = 0; a < I.trees * 12 && placed < I.trees; a++) {
      const x = I.x + (rnd() * 2 - 1) * I.Rs * 0.45 * I.asp, z = I.z + (rnd() * 2 - 1) * I.Rs * 0.45 * I.asp;
      if (inMarinaZone(x, z)) continue;
      const h = groundHeight(x, z); if (h < 2.5 || h > 150) continue;
      const hx = groundHeight(x + 3, z) - groundHeight(x - 3, z), hz = groundHeight(x, z + 3) - groundHeight(x, z - 3);
      if (Math.hypot(hx, hz) / 6 > 0.5) continue;                      // too steep
      const palm = h < 9 && rnd() < 0.25;
      if (!palm && fbm(x * 0.016, z * 0.016, I.seed + 9, 3) + rnd() * 0.22 < 0.62) continue;
      const kind = palm ? 2 : rnd() < ss(15, 90, h) * 0.8 + 0.12 ? 0 : 1, sc = 0.6 + Math.pow(rnd(), 1.6) * 0.95;
      Q.setFromAxisAngle(UP, rnd() * 6.28); S.set(sc, sc * (0.85 + rnd() * 0.4), sc); P.set(x, h - 0.3, z);
      M.compose(P, Q, S); C.setHSL(0.25 + rnd() * 0.08, 0.3, 0.8 + rnd() * 0.4);
      kinds[kind].push([M.clone(), C.clone()]); placed++;
    }
    kinds.forEach((list, k) => {
      if (!list.length) return;
      const m = new THREE.InstancedMesh(TREES[k], treeMat, list.length); m.name = 'trees';
      list.forEach(([mt, c], i) => { m.setMatrixAt(i, mt); m.setColorAt(i, c); }); m.computeBoundingSphere(); group.add(m);
    });
  }
  scene.add(group);

  // ------------------------------------------------------------ physics
  const com = new THREE.Vector3(...TUNE.com), wp = new THREE.Vector3();
  let wasAground = false;
  function collide(yacht, dt) {
    const { pos: p, vel: v, w, q } = yacht, hp = yacht.hullPts ?? TUNE.hullPts;   // per-boat grounding points
    const R = 1.2 * (yacht.dims?.loa ?? 10);                                    // quick-reject probe distance scales with the boat
    if (yacht.com) com.copy(yacht.com); // yacht.js recomputes com.z at build time
    const ok = (x) => Number.isFinite(x);
    if (!ok(p.x + p.y + p.z + v.x + v.y + v.z + q.x + q.y + q.z + q.w) || !(dt > 0)) { yacht.aground = false; return; }
    // quick reject: nothing within 60 m of the hull can be shallower than -20
    if (groundHeight(p.x, p.z) < -30 && groundHeight(p.x + R, p.z) < -30 && groundHeight(p.x - R, p.z) < -30 &&
        groundHeight(p.x, p.z + R) < -30 && groundHeight(p.x, p.z - R) < -30) { yacht.aground = wasAground = false; return; }
    let maxPen = -1e9, bx = 0, bz = 0, bg = 0, by = 0;
    const e = TUNE.gradEps;
    for (let i = 0; i < hp.length; i++) {
      wp.set(hp[i][0] - com.x, hp[i][1] - com.y, hp[i][2] - com.z).applyQuaternion(q).add(p);
      const g = groundHeight(wp.x, wp.z), pen = g - wp.y;
      if (pen > maxPen) {
        maxPen = pen;
        const gx = (groundHeight(wp.x + e, wp.z) - groundHeight(wp.x - e, wp.z)) / (2 * e);
        const gz = (groundHeight(wp.x, wp.z + e) - groundHeight(wp.x, wp.z - e)) / (2 * e);
        bx = gx; bz = gz; bg = Math.hypot(gx, gz);
      }
    }
    const aground = maxPen > -0.1;                            // within 10 cm of touching counts as aground (no HUD flicker at rest)
    if (aground) {
      let nx, nz;                                              // unit uphill direction
      if (bg > 0.02) { nx = bx / bg; nz = bz / bg; }
      else { const s = Math.hypot(v.x, v.z); if (s > 1e-3) { nx = v.x / s; nz = v.z / s; } else { nx = 0; nz = 0; } }
      // push out downhill so the contact point clears the ground
      const pen = Math.max(maxPen, 0), d = Math.min(TUNE.maxPush, bg > 0.02 ? pen / bg : pen * 20);
      p.x -= nx * d; p.z -= nz * d;
      // kill velocity into the slope, then grounding friction
      const vn = v.x * nx + v.z * nz; if (vn > 0) { v.x -= nx * vn; v.z -= nz * vn; }
      const sp = Math.hypot(v.x, v.z);
      if (!wasAground && sp + Math.max(vn, 0) > 0.5) w.x += TUNE.pitchKick * (sp + Math.max(vn, 0)); // bow-up kick on touchdown
      const k = Math.exp(-(TUNE.groundDrag + TUNE.groundDragPen * Math.max(maxPen, 0)) * dt);
      v.x *= k; v.z *= k; w.multiplyScalar(Math.exp(-TUNE.spinDrag * dt));
      if (Math.hypot(v.x, v.z) < 0.03) { v.x = 0; v.z = 0; }
    }
    wasAground = aground; yacht.aground = aground;
    if (aground && typeof yacht._syncGroup === 'function') yacht._syncGroup();
  }

  function update(t /*, camera */) { foamUniforms.uTime.value = t; }

  return { group, groundHeight, collide, update, islands: SPECS, setLight: (x) => { foamUniforms.uLight.value = x; } };
}
