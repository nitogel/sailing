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
  { name: 'Monte (mountain)', x: -1900, z: -2400, R: 800, asp: 1.35, rot: 0.6, amp: 440, ridge: 0.85, pw: 1.1, seg: 256, trees: 1800 },
  { name: 'Hill A',           x: 750,   z: -500,  R: 260, asp: 1.3,  rot: 2.2, amp: 170,  ridge: 0.3,  pw: 1.0, seg: 192, trees: 450 },
  { name: 'Hill B',           x: 2400,  z: -1300, R: 330, asp: 1.2,  rot: 0.3, amp: 190, ridge: 0.35, pw: 1.0, seg: 192, trees: 600 },
  { name: 'Hill C',           x: -1500, z: 2500,  R: 420, asp: 1.5,  rot: 1.1, amp: 210, ridge: 0.4,  pw: 1.0, seg: 224, trees: 700 },
  { name: 'Hill D',           x: 3500,  z: 2700,  R: 500, asp: 1.1,  rot: 2.8, amp: 230, ridge: 0.5,  pw: 1.0, seg: 224, trees: 800 },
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
  vec3 wetSand=vec3(.04,.034,.026), dry=vec3(.34,.28,.17), grass=vec3(.075,.115,.03), scrub=vec3(.13,.13,.05);
  vec3 dark=vec3(.025,.055,.022), rock=vec3(.10,.095,.085), rockL=vec3(.2,.19,.175), scree=vec3(.3,.28,.26);
  vec3 c = mix(grass, scrub, smoothstep(.3,.7,n1));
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
        float lines = pow(.5+.5*sin(6.2832*ph), 3.) * (1. - smoothstep(.5, 5., d)) * .55;
        float a = clamp(edge*.9 + lines, 0., 1.) * (.55 + .9*vn(vXZ*1.3 + uTime*.1)) * (1.-edgeFade);
        a = clamp(a,0.,.95) * smoothstep(-.1, .0, d + .0 + .15);
        gl_FragColor = vec4(vec3(1.5,1.55,1.6)*0.9*uLight, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- trees
function mergeParts(parts) {
  const pos = [], nor = [], col = [];
  for (const { geo, color, fn } of parts) {
    const g = geo.toNonIndexed(); if (fn) fn(g);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
    for (let i = 0; i < p.length / 3; i++) col.push(color[0], color[1], color[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
const T = (y) => (g) => g.translate(0, y, 0);
function pineGeometry() {
  const gr = [0.03, 0.09, 0.03];
  return mergeParts([
    { geo: new THREE.CylinderGeometry(0.25, 0.35, 2, 5), color: [0.12, 0.07, 0.04], fn: T(1) },
    { geo: new THREE.ConeGeometry(2.2, 3.5, 6), color: gr, fn: T(3.3) },
    { geo: new THREE.ConeGeometry(1.7, 3.0, 6), color: gr, fn: T(5.3) },
    { geo: new THREE.ConeGeometry(1.1, 2.5, 6), color: gr, fn: T(7.1) },
  ]);
}
function palmGeometry() {
  const parts = [{ geo: new THREE.CylinderGeometry(0.17, 0.27, 6, 5), color: [0.16, 0.1, 0.05], fn: T(3) }];
  for (let i = 0; i < 6; i++) parts.push({
    geo: new THREE.ConeGeometry(0.45, 3.6, 4), color: [0.06, 0.15, 0.03],
    fn: (g) => { g.translate(0, 1.8, 0); g.rotateZ(1.9); g.rotateY(i * Math.PI / 3); g.translate(0, 6.1, 0); },
  });
  return mergeParts(parts);
}

// ---------------------------------------------------------------- build
export function createIslands(scene) {
  const group = new THREE.Group(); group.name = 'islands';
  const terrainMat = makeTerrainMaterial(), foamMat = makeFoamMaterial();
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const pineG = pineGeometry(), palmG = palmGeometry();
  const MAXT = 4000, pines = new THREE.InstancedMesh(pineG, treeMat, MAXT), palms = new THREE.InstancedMesh(palmG, treeMat, MAXT);
  let np = 0, nl = 0;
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

    // trees
    const rnd = mulberry(I.seed * 7 + 1);
    for (let a = 0, placed = 0; a < I.trees * 12 && placed < I.trees; a++) {
      const x = I.x + (rnd() * 2 - 1) * I.Rs * 0.45 * I.asp, z = I.z + (rnd() * 2 - 1) * I.Rs * 0.45 * I.asp;
      if (inMarinaZone(x, z)) continue;
      const h = groundHeight(x, z); if (h < 2.5 || h > 150) continue;
      const hx = groundHeight(x + 3, z) - groundHeight(x - 3, z), hz = groundHeight(x, z + 3) - groundHeight(x, z - 3);
      if (Math.hypot(hx, hz) / 6 > 0.5) continue;                      // too steep
      const palm = h < 9 && rnd() < 0.7;
      if (!palm && h < 9 && rnd() < 0.5) continue;
      if (np >= MAXT || nl >= MAXT) break;
      const sc = 0.8 + rnd() * 0.7;
      Q.setFromAxisAngle(UP, rnd() * 6.28); S.set(sc, sc * (0.85 + rnd() * 0.4), sc); P.set(x, h - 0.3, z);
      M.compose(P, Q, S); C.setHSL(0.25 + rnd() * 0.08, 0.3, 0.8 + rnd() * 0.4);
      if (palm) { palms.setMatrixAt(nl, M); palms.setColorAt(nl++, C); } else { pines.setMatrixAt(np, M); pines.setColorAt(np++, C); }
      placed++;
    }
  }
  pines.count = np; palms.count = nl;
  for (const m of [pines, palms]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.frustumCulled = false; if (m.count) group.add(m); }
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
