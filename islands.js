// islands.js - the land: real coast (map.js) plus fine procedural detail, terrain shader, trees, coastal towns, shore foam, grounding physics.
// API: createIslands(scene, mobile) -> { group, groundHeight(x,z), collide(yacht,dt), update(t,camera), places, setLight(day 0..1) }
import * as THREE from 'three';
import { marinaGround, inMarinaZone } from './marina.js';
import { bayGround, bottomAt } from './anchorage.js';
import { MAP, PLACES, mapHeight } from './map.js';

// ---------------------------------------------------------------- tuning
export const TUNE = {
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

// ---------------------------------------------------------------- height
export function groundHeight(x, z) {
  // the map has a point every 8 m: bend its straight edges, then add rock and gullies that fade out at the waterline
  let h = mapHeight(x + (vnoise(x * 0.06, z * 0.06, 11) - 0.5) * 13, z + (vnoise(x * 0.06, z * 0.06, 12) - 0.5) * 13);
  if (h > 0) h += (fbm(x * 0.05, z * 0.05, 13, 3) - 0.5) * 6 * ss(0, 12, h);
  return bayGround(x, z, marinaGround(x, z, h));   // dredged harbour basin + quay land (marina.js), anchoring bay (anchorage.js)
}

// ---------------------------------------------------------------- materials
const NOISE_GLSL = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fb(vec2 p){ return vn(p)*.5 + vn(p*2.03+7.1)*.25 + vn(p*4.1-3.7)*.125 + vn(p*8.3+1.9)*.0625; }
`;
// karst limestone: 0 in the cracks .. 1 on the faces, flat grey once a pixel is wider than the detail; limeBump tilts the normal by it
const LIME_GLSL = /* glsl */`
vec2 h22(vec2 p){ uvec2 v = uvec2(ivec2(p))*1664525u+1013904223u; v.x += v.y*1664525u; v.y += v.x*1664525u; v ^= v>>16u; v.x += v.y*1664525u; v.y += v.x*1664525u; v ^= v>>16u; return vec2(v)/4294967296.; }   // integers: h21 runs out of digits this fine, kilometres out
float grain(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h22(i).x,h22(i+vec2(1,0)).x,f.x), mix(h22(i+vec2(0,1)).x,h22(i+vec2(1,1)).x,f.x), f.y); }
vec3 blocks(vec2 p){   // distance to the nearest crack, a random number for the block, height on its own tilted top
  vec2 i = floor(p), f = p-i, at = vec2(0.); float a = 9., b = 9., id = 0.;
  for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) { vec2 g = vec2(x,y), r = h22(i+g), o = g+.05+.9*r-f; float d = length(o); if (d<a) { b = a; a = d; at = o; id = fract(r.x*7.+r.y); } else b = min(b,d); }
  return vec3(b-a, id, dot(at, vec2(cos(id*6.283), sin(id*6.283))));
}
vec2 lime(vec3 p, vec3 v){   // p world, v view position -> brightness, relief (m)
  float px = length(fwidth(v)), far = smoothstep(.1,.5,px); if (far >= 1.) return vec2(.72,0.);
  vec3 g = abs((vec4(normalize(cross(dFdx(v),dFdy(v))),0.)*viewMatrix).xyz);
  vec2 q = g.y > .5 ? p.xz : g.x > g.z ? p.zy : p.xy;
  float big = grain(q*.31), rough = grain(q*9.)*.7 + grain(q*23.)*.3;
  q += vec2(grain(q*.9), grain(q*.9+37.))*1.1 + vec2(grain(q*4.), grain(q*4.+17.))*.16;
  vec3 A = blocks(q*vec2(.46,.3)), B = blocks(q*vec2(1.1,1.6)+11.);
  float split = smoothstep(.35,.65,big), ca = smoothstep(0.,.03+.12*A.y,A.x), cb = mix(1., smoothstep(0.,.05+.2*B.y,B.x), split);   // some ledges are whole, some shattered
  float k = (.35+.65*ca)*(.7+.3*cb)*(.78+.22*A.y)*mix(1., .8+.2*B.y, split)*(.62+.5*rough);
  float r = .1*ca + .05*cb + A.z*.3 + B.z*.16*split + rough*.05;
  return mix(vec2(k,r), vec2(.72,0.), far);
}
vec3 limeColor(float k, float h, float n){   // white above, a black lichen band the splash reaches, ochre weed at the water's edge
  vec3 c = mix(vec3(.07,.064,.052), mix(vec3(.46,.425,.36), vec3(.58,.56,.505), n), k);
  c *= mix(1., .2, smoothstep(1.15,.45, h+(n-.5)*.9));
  return mix(c, vec3(.075,.06,.025), smoothstep(.3,-.05,h)*.8);
}
vec3 limeBump(vec3 N, vec3 v, float k, float amp){
  vec3 dx = dFdx(v), dy = dFdy(v), r1 = cross(dy,N), r2 = cross(N,dx); float det = dot(dx,r1);
  return normalize(abs(det)*N - amp*sign(det)*(dFdx(k)*r1 + dFdy(k)*r2));
}
`;

function makeTerrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aValley;\nvarying vec3 vWP; varying vec3 vWN; varying float vValley;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*normal); vValley=aValley;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vValley;\n' + NOISE_GLSL + LIME_GLSL)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
float bare; vec2 limeK;
{
  vec3 N = normalize(vWN); float slope = 1.0 - N.y; float h = vWP.y;
  float n1 = fb(vWP.xz*0.07), n2 = vn(vWP.xz*0.9), n3 = vn(vWP.xz*5.0);
  // cheap triplanar rock detail
  vec3 aN = abs(N); aN /= (aN.x+aN.y+aN.z);
  float rt = vn(vWP.yz*0.6)*aN.x + vn(vWP.xz*0.6)*aN.y + vn(vWP.xy*0.6)*aN.z;
  float rt2 = vn(vWP.yz*3.1)*aN.x + vn(vWP.xz*3.1)*aN.y + vn(vWP.xy*3.1)*aN.z;
  vec3 grass=vec3(.088,.1,.036), scrub=vec3(.17,.145,.075);
  vec3 dark=vec3(.025,.055,.022), rock=vec3(.16,.15,.13), rockL=vec3(.33,.315,.28), scree=vec3(.38,.365,.33);
  float n4 = fb(vWP.xz*0.017+3.1);
  vec3 c = mix(grass, scrub, smoothstep(.28,.62,n1*.6+n4*.45));
  c = mix(c, dark*1.3, smoothstep(.5,.72,vn(vWP.xz*.23+9.)*.6+n4*.5)*.65);   // maquis patches
  c = mix(c, dark, clamp(vValley*1.6,0.,1.));
  c *= .75 + .5*n2 + .2*(n3-.5);
  float alt = h + (n1-.5)*60.;
  c = mix(c, rockL*(.6+.8*rt), smoothstep(110.,200.,alt));              // above the tree line
  c = mix(c, scree*(.7+.6*rt2), smoothstep(210.,300.,alt)*smoothstep(.05,.3,slope+.1));
  float rk = smoothstep(.2,.42, slope + (rt-.5)*.15);                  // steep faces
  limeK = lime(vWP, vViewPosition);
  c = mix(c, mix(rock,rockL,rt)*(.6+.8*rt2)*(.35+1.05*limeK.x), rk);
  float shore = smoothstep(4.6,2.6, h+(n1-.5)*4.5+(n2-.5));           // bare rock as far up as the winter storms wash it
  c = mix(c, limeColor(limeK.x, h, n2), shore); bare = max(shore, rk);
  c = mix(c, mix(vec3(.2,.21,.16), vec3(.05,.07,.065), smoothstep(-2.,-6.,h)), smoothstep(-.3,-1.5,h));   // seabed: pale stones, then weed
  diffuseColor.rgb = c;
}`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
{
  vec2 q = vWP.xz*1.3; float e = .15;
  float d0 = vn(q)+.5*vn(q*2.7), dx = vn(q+vec2(e,0))+.5*vn(q*2.7+vec2(e*2.7,0)), dz = vn(q+vec2(0,e))+.5*vn(q*2.7+vec2(0,e*2.7));
  vec3 bump = mat3(viewMatrix) * vec3(d0-dx, 0., d0-dz);
  normal = limeBump(normalize(normal + bump*0.9), -vViewPosition, limeK.y, bare);
}`);
  };
  return m;
}
function makeRockMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\n' + NOISE_GLSL + LIME_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 limeK = lime(vWP, vViewPosition); diffuseColor.rgb *= limeColor(limeK.x, vWP.y, vn(vWP.xz*.9));')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = limeBump(normal, -vViewPosition, limeK.y, .6);');
  };
  return m;
}

const foamUniforms = { uTime: { value: 0 }, uLight: { value: 1 } };
function makeFoamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, foamUniforms]),
    transparent: true, depthWrite: false, fog: true, defines: { FOAM_Y: TUNE.foamY },
    vertexShader: /* glsl */`
      varying float vH; varying vec2 vXZ;
      #include <fog_pars_vertex>
      void main(){ vH=position.y; vXZ=position.xz; vec4 mvPosition=modelViewMatrix*vec4(position.x,FOAM_Y,position.z,1.); gl_Position=projectionMatrix*mvPosition;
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
function pineGeometry() {   // Aleppo pine: a bare leaning trunk under a loose, flat-bottomed crown
  const lo = [0.022, 0.04, 0.014], hi = [0.105, 0.15, 0.05], clump = (r, x, y, z) => ({ geo: ragged(new THREE.IcosahedronGeometry(r, 1), 0.4), lo, hi, fn: (g) => g.scale(1, 0.62, 1).translate(x, y, z) });
  return mergeParts([{ geo: new THREE.CylinderGeometry(0.1, 0.24, 6.4, 5, 1, true), lo: TRUNK, fn: (g) => g.rotateZ(-0.09).translate(0.25, 3.1, 0) },
    clump(1.9, 0.4, 5.5, 0), clump(1.45, -1.0, 4.7, 0.7), clump(1.4, 1.6, 4.9, -0.6), clump(1.2, 0.5, 4.3, 1.4), clump(1.25, 0.2, 4.5, -1.5), clump(1.3, 0.6, 6.7, 0.1)]);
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

// ---------------------------------------------------------------- coastal towns seen from the sea (the one you can moor at is town.js)
function houseGeometry() {   // 9 x 7 m, 6 m to the eaves, on a deep footing: the ground under it may be a slope or a coarse far mesh
  const wall = [0.62, 0.57, 0.47], dark = [0.07, 0.08, 0.09], roof = [0.34, 0.12, 0.055], parts = [{ geo: new THREE.BoxGeometry(9, 6.6, 7), lo: wall, fn: T(2.7) }, { geo: new THREE.BoxGeometry(9.5, 8, 7.5), lo: [0.2, 0.185, 0.155], fn: T(-4.3) }];
  const r = new THREE.BufferGeometry(), a = [-4.8, 5.9, 3.9], b = [4.8, 5.9, 3.9], c = [4.8, 5.9, -3.9], d = [-4.8, 5.9, -3.9], e = [-4.8, 8.3, 0], f = [4.8, 8.3, 0];
  r.setAttribute('position', new THREE.Float32BufferAttribute([a, b, f, a, f, e, c, d, e, c, e, f, d, a, e, b, c, f].flat(), 3)); r.computeVertexNormals(); parts.push({ geo: r, lo: roof });
  for (const ry of [0, Math.PI]) for (const y of [1.6, 4.3]) for (const x of [-2.9, 0, 2.9]) parts.push({ geo: new THREE.PlaneGeometry(1, 1), lo: dark, fn: (g) => g.scale(1.1, 1.5, 1).translate(x, y, 3.53).rotateY(ry) });
  return mergeParts(parts);
}
function towerGeometry() {
  const wall = [0.6, 0.56, 0.47];
  return mergeParts([{ geo: new THREE.BoxGeometry(4.4, 30, 4.4), lo: wall, fn: T(7) }, { geo: new THREE.BoxGeometry(5, 0.6, 5), lo: wall, fn: T(22) }, { geo: new THREE.BoxGeometry(3.4, 5, 3.4), lo: wall, fn: T(24.5) },
    { geo: new THREE.ConeGeometry(2.9, 5, 4), lo: [0.34, 0.14, 0.07], fn: (g) => g.rotateY(Math.PI / 4).translate(0, 29.5, 0) }]);
}

// close-up trees: a dark core per clump wrapped in cards with needles or leaves drawn on them. Colour comes from the vertices, so the plain far trees share the material:
// they have no uv, which reads as (0,0), a solid white corner of the texture.
function foliageTexture() {
  const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d', { willReadFrequently: true }), rnd = mulberry(5), dab = (l) => `rgb(${l * 0.92 | 0},${l | 0},${l * 0.72 | 0})`;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 40, 40); g.lineCap = 'round';
  const spot = (cx) => { const a = rnd() * 6.283, r = 98 * Math.sqrt(rnd()); return [cx + Math.cos(a) * r, 384 + Math.sin(a) * r]; };
  for (let i = 0; i < 62; i++) { const [x, y] = spot(128), l = 95 + 160 * i / 62; g.lineWidth = 2; for (let k = 0; k < 17; k++) { const a = rnd() * 6.283, r = 13 + rnd() * 13; g.strokeStyle = dab(l * (0.75 + rnd() * 0.25)); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); } }
  for (let i = 0; i < 260; i++) { const [x, y] = spot(384), l = 90 + 165 * i / 260; g.fillStyle = dab(l * (0.75 + rnd() * 0.25)); g.beginPath(); g.ellipse(x, y, 9 + rnd() * 5, 4 + rnd() * 2, rnd() * 6.283, 0, 6.283); g.fill(); }
  const d = g.getImageData(0, 0, N, N).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 9) { d[i] = 130; d[i + 1] = 140; d[i + 2] = 100; }   // no black halo when it is minified
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), N, N); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function makeTreeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: foliageTexture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a = min(1., diffuseColor.a*(1. + .4*max(0., log2(length(fwidth(vMapUv))*512.))));')   // leaves must not thin out with distance
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;');                         // cards are lit as the round crown they stand for, from both sides
  };
  return m;
}
// clumps [r, x, y, z] of a crown -> cores + cards; cell 0 needles, 1 leaves
function leafy(trunk, clumps, lo, hi, cell, n) {
  const rnd = mulberry(clumps.length * 13 + cell), core = mergeParts([...trunk, ...clumps.map(([r, x, y, z]) => ({ geo: new THREE.IcosahedronGeometry(r * 0.66, 0), lo: lo.map((v) => v * (n ? 0.6 : 1)), hi: n ? lo : hi, fn: (g) => g.scale(n ? 1 : 1.5, n ? 0.62 : 0.95, n ? 1 : 1.5).translate(x, y, z) }))]);
  const pos = [...core.attributes.position.array], nor = [...core.attributes.normal.array], col = [...core.attributes.color.array], uv = new Array(pos.length / 3 * 2).fill(0), O = new THREE.Object3D(), v = new THREE.Vector3();
  const y0 = Math.min(...clumps.map((c) => c[2] - c[0] * 0.8)), y1 = Math.max(...clumps.map((c) => c[2] + c[0] * 0.8));
  for (const [r, x, y, z] of clumps) for (let i = 0; i < n; i++) {
    const h = 1 - 2 * (i + 0.5) / n, a = i * 2.4 + rnd(), q = Math.sqrt(1 - h * h), D = [q * Math.cos(a), h, q * Math.sin(a)];   // evenly over the ball
    O.position.set(x + D[0] * r * 0.62, y + D[1] * r * 0.42, z + D[2] * r * 0.62); O.lookAt(x + D[0] * 9 + rnd() * 9 - 4.5, y + D[1] * 9 + rnd() * 9 - 4.5, z + D[2] * 9 + rnd() * 9 - 4.5); O.rotateZ(rnd() * 6.28); O.updateMatrix();
    for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      v.set(e * r * 0.68, f * r * 0.68, 0).applyMatrix4(O.matrix); v.y = y + (v.y - y) * 0.72; pos.push(v.x, v.y, v.z); const k = clamp((v.y - y0) / (y1 - y0), 0, 1) * 0.65 + clamp((v.y - y) / r, -1, 1) * 0.175 + 0.175;
      for (let c = 0; c < 3; c++) col.push((lo[c] + (hi[c] - lo[c]) * k) * 2);
      v.set(v.x - x, (v.y - y) * 1.5 + r * 0.35, v.z - z).normalize(); nor.push(v.x, v.y, v.z); uv.push(cell * 0.5 + 0.25 + e * 0.24, 0.75 + f * 0.24);
    }
  }
  const g = new THREE.BufferGeometry(); for (const [k, a, n2] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['uv', uv, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n2)); return g;
}
const PINE = [[0.022, 0.04, 0.014], [0.105, 0.15, 0.05]], OAK = [[0.028, 0.042, 0.018], [0.125, 0.135, 0.062]], stem = (r0, r1, h, lean = 0) => ({ geo: new THREE.CylinderGeometry(r0, r1, h, 7, 1, true), lo: TRUNK, hi: [0.17, 0.125, 0.085], fn: (g) => g.rotateZ(-lean).translate(lean * h / 2, h / 2 - 0.1, 0) });
const SCRUB = [[1.1, 0, 0.35, 0], [0.8, 0.9, 0.2, 0.4]];   // maquis: juniper, myrtle, lentisk
const nearTrees = () => [
  leafy([stem(0.1, 0.24, 6.4, 0.09)], [[1.9, 0.4, 5.5, 0], [1.45, -1.0, 4.7, 0.7], [1.4, 1.6, 4.9, -0.6], [1.2, 0.5, 4.3, 1.4], [1.25, 0.2, 4.5, -1.5], [1.3, 0.6, 6.7, 0.1]], ...PINE, 0, 15),
  leafy([stem(0.16, 0.26, 1.8)], [[1.7, 0, 2.7, 0], [1.15, 1.2, 2.2, 0.5], [1.05, -1.0, 2.2, -0.6]], ...OAK, 1, 18),
  leafy([], SCRUB, ...OAK, 1, 11)];
// a limestone block: a ball cut by random planes
function rockGeometry(seed) {
  const rnd = mulberry(seed), g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, v = new THREE.Vector3(), cuts = Array.from({ length: 11 }, () => [new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), 0.5 + rnd() * 0.32]);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of cuts) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o); } p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;   // flat faces: the geometry has no shared vertices
}

// ---------------------------------------------------------------- build
const TILE = 480, LODS = [5, 10, 20, 40], TREE_FAR = 1500, CLOSE = 260;   // m: tile size, grid step near .. far, where trees stop, where leaves and boulders start
export function createIslands(scene, mobile = false) {
  const group = new THREE.Group(); group.name = 'islands';
  const terrainMat = makeTerrainMaterial(), foamMat = makeFoamMaterial(), empty = new THREE.BufferGeometry();
  const treeMat = makeTreeMaterial(), houseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const TREES = [pineGeometry(), broadGeometry(), leafy([], SCRUB, ...OAK, 1, 0)], NEAR = nearTrees(), ROCKS = [21, 22, 23].map(rockGeometry), rockMat = makeRockMaterial(), K = mobile ? 0.5 : 1, REACH = [700 * K, 1600 * K, 3400 * K, 1e9];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0), E = new THREE.Euler();
  const steep = (x, z) => Math.hypot(groundHeight(x + 3, z) - groundHeight(x - 3, z), groundHeight(x, z + 3) - groundHeight(x, z - 3)) / 6;

  // towns first: trees keep clear of the houses
  const taken = new Set(), key = (x, z) => Math.round(x / 9) + ',' + Math.round(z / 9), lamps = [], towers = [], houseGeo = houseGeometry();
  PLACES.forEach((p, pi) => {
    if (p.kind !== 'town') return;
    const rnd = mulberry(900 + pi), list = [], tower = { d: 1e9 };
    for (let a = 0; a < p.n * 25 && list.length < p.n; a++) {
      const r = p.r * Math.pow(rnd(), 0.7), th = rnd() * 6.283, x = p.x + Math.cos(th) * r, z = p.z + Math.sin(th) * r, h = groundHeight(x, z);
      if (h < 1.6 || h > 55 || taken.has(key(x, z)) || steep(x, z) > 0.42) continue;
      if (h < 9 && r < tower.d) { tower.d = r; tower.at = [x, h, z]; }
      for (let i = -9; i <= 9; i += 9) for (let j = -9; j <= 9; j += 9) if (i * j === 0) taken.add(key(x + i, z + j));
      const gx = groundHeight(x + 5, z) - groundHeight(x - 5, z), gz = groundHeight(x, z + 5) - groundHeight(x, z - 5);   // rows along the contour, windows downhill
      const big = p.n > 200 && r > p.r * 0.45 && rnd() < 0.35 ? 2.1 : 1;                                                 // blocks of flats behind the old town
      Q.setFromAxisAngle(UP, Math.atan2(-gx, -gz) + (rnd() - 0.5) * 0.3); S.set(0.85 + rnd() * 0.5, (0.8 + rnd() * 0.45) * big, 0.9 + rnd() * 0.3); P.set(x, h, z);
      list.push([M.compose(P, Q, S).clone(), C.setHSL(0.08 + rnd() * 0.05, 0.12 + rnd() * 0.25, 0.72 + rnd() * 0.25).clone()]);
      const gl = Math.hypot(gx, gz) || 1; if (rnd() < 0.55) lamps.push(x - gx / gl * 5.2, h + 1.6 + (rnd() < 0.5 ? 2.7 : 0), z - gz / gl * 5.2);   // lit window or porch, on the side towards the sea
    }
    instanced(houseGeo, list, p.name); if (tower.at) towers.push([M.makeTranslation(...tower.at).clone(), C.set(1, 1, 1).clone()]);
  });
  instanced(towerGeometry(), towers, 'bell towers');
  const lampGeo = new THREE.BufferGeometry(); lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  const lampMat = new THREE.PointsMaterial({ color: new THREE.Color(5, 2.9, 1.1), size: 3, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  group.add(new THREE.Points(lampGeo, lampMat));
  function instanced(geo, list, name) {
    const m = new THREE.InstancedMesh(geo, name === 'trees' ? treeMat : name === 'rocks' ? rockMat : houseMat, list.length); m.name = name; m.receiveShadow = true;
    list.forEach(([mt, c], i) => { m.setMatrixAt(i, mt); m.setColorAt(i, c); }); m.computeBoundingSphere(); group.add(m); return m;
  }

  // the land in square tiles, each re-meshed finer or coarser as the camera moves. An outer ring of vertices hangs down as a skirt over the cracks between steps.
  const tiles = [];
  for (let z = MAP.z0; z < MAP.z1; z += TILE) for (let x = MAP.x0; x < MAP.x1; x += TILE) {
    let top = -99; for (let j = 0; j <= TILE; j += 8) for (let i = 0; i <= TILE; i += 8) top = Math.max(top, mapHeight(x + i, z + j));
    if (top < -5) continue;
    const t = { x, z, lod: -1, trees: null, rocks: null, town: x < 620 && x + TILE > 330 && z < -270 && z + TILE > -545, land: new THREE.Mesh(empty, terrainMat), foam: new THREE.Mesh(empty, foamMat) };   // the town stands on the finest mesh, always
    t.land.name = 'land'; t.land.receiveShadow = true; t.foam.renderOrder = 5; group.add(t.land, t.foam); tiles.push(t);
  }
  function mesh(t, lod) {
    const cell = LODS[lod], N = TILE / cell, n1 = N + 3, H = new Float32Array(n1 * n1), pos = new Float32Array(n1 * n1 * 3), nor = new Float32Array(n1 * n1 * 3), val = new Float32Array(n1 * n1), idx = [], fidx = [];
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) H[j * n1 + i] = groundHeight(t.x + (i - 1) * cell, t.z + (j - 1) * cell);
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const I = clamp(i, 1, N + 1), J = clamp(j, 1, N + 1), k = j * n1 + i, q = J * n1 + I, x = t.x + (I - 1) * cell, z = t.z + (J - 1) * cell;
      pos[k * 3] = x; pos[k * 3 + 1] = H[q] - (k === q ? 0 : cell); pos[k * 3 + 2] = z;
      P.set(H[q - 1] - H[q + 1], 2 * cell, H[q - n1] - H[q + n1]).normalize().toArray(nor, k * 3);
      val[k] = H[q] < 0 ? 0 : clamp(((mapHeight(x - 45, z) + mapHeight(x + 45, z) + mapHeight(x, z - 45) + mapHeight(x, z + 45)) / 4 - H[q]) / 25, 0, 1);   // how far below its surroundings: greener
    }
    for (let j = 0; j < n1 - 1; j++) for (let i = 0; i < n1 - 1; i++) {
      const a = j * n1 + i, b = a + 1, c = a + n1, d = c + 1, y = (k) => pos[k * 3 + 1], lo = Math.min(y(a), y(b), y(c), y(d)), hi = Math.max(y(a), y(b), y(c), y(d)), x = pos[a * 3], z = pos[a * 3 + 2];
      if (hi > -8) idx.push(a, c, b, b, c, d);   // deeper seabed is never seen (water is opaque after ~2 m)
      if (lod < 2 && i && j && i <= N && j <= N && lo < 0.6 && hi > -5 && !(x > 350 && x < 450 && z > -506 && z < -285)) fidx.push(a, c, b, b, c, d);
    }
    for (const m of [t.land, t.foam]) if (m.geometry !== empty) m.geometry.dispose();
    const g = new THREE.BufferGeometry(), f = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aValley', new THREE.BufferAttribute(val, 1));
    g.setIndex(idx); g.computeBoundingSphere(); t.land.geometry = g; t.lod = lod;
    f.setAttribute('position', g.attributes.position); f.setIndex(fidx); f.boundingSphere = g.boundingSphere; t.foam.geometry = f; t.foam.visible = fidx.length > 0;
  }
  // woods and clearings (noise): pines by the sea, more scrub oak and olive higher up. In random order, so the first n of them are a thinner wood.
  function plant(t) {
    const rnd = mulberry(((t.x * 31 + t.z) | 0) * 7 + 1), kinds = [[], [], []];
    for (let a = 0; a < 9000 * K; a++) {
      const x = t.x + rnd() * TILE, z = t.z + rnd() * TILE, r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), m = mapHeight(x, z);
      if (m < 2 || m > 210 || inMarinaZone(x, z) || taken.has(key(x, z))) continue;
      const wood = fbm(x * 0.016, z * 0.016, 110, 3) + r1 * 0.22 - 0.6 - ss(110, 210, m) * 0.15; if (wood < (a < 5200 * K ? -0.16 : -0.34)) continue;   // the last ones are only scrub, on the open slopes
      const h = groundHeight(x, z); if (h < 2 || steep(x, z) > 0.75) continue;
      const sc = 0.6 + Math.pow(r2, 1.6) * 0.95;
      Q.setFromAxisAngle(UP, r3 * 6.28); S.set(sc, sc * (0.85 + r4 * 0.4), sc); P.set(x, h - 0.3, z);
      kinds[wood < 0 || r4 < 0.2 || a > 5200 * K ? 2 : r3 * 7 % 1 < 0.7 - ss(15, 110, h) * 0.45 ? 0 : 1].push([M.compose(P, Q, S).clone(), C.setHSL(0.25 + r4 * 0.08, 0.3, 0.8 + r2 * 0.4).clone()]);
    }
    t.trees = kinds.map((list, k) => { if (!list.length) return null; const m = instanced(TREES[k], list, 'trees'); m.userData = { n: list.length, k }; return m; }).filter(Boolean);
  }
  // broken rock along the waterline, in heaps with bare ledges between; the big blocks lie in the water's edge
  function strew(t) {
    const rnd = mulberry(((t.x * 17 + t.z) | 0) * 5 + 3), kinds = [[], [], []];
    for (let a = 0; a < 45000 * K; a++) {
      const x = t.x + rnd() * TILE, z = t.z + rnd() * TILE, m = mapHeight(x, z);
      if (m < -2.5 || m > 5 || inMarinaZone(x, z) || bottomAt(x, z).name === 'sand') continue;
      const heap = vnoise(x * 0.045, z * 0.045, 31) - rnd() * 0.55, h = groundHeight(x, z); if (heap < 0.08 || h < -1.6 || h > 3.4) continue;
      const s = 0.28 + Math.pow(rnd(), 5) * (h < 1.2 ? 2.6 : 1.3) + heap * 0.7;
      Q.setFromEuler(E.set(rnd() * 0.5 - 0.25, rnd() * 6.28, rnd() * 0.5 - 0.25)); S.set(s * (0.8 + rnd() * 0.7), s * (0.5 + rnd() * 0.4), s); P.set(x, h + s * 0.08, z);
      kinds[rnd() * 3 | 0].push([M.compose(P, Q, S).clone(), C.setScalar(0.75 + rnd() * 0.4).clone()]);
    }
    t.rocks = kinds.map((list, k) => list.length ? instanced(ROCKS[k], list, 'rocks') : null).filter(Boolean);
  }
  const drop = (list) => { for (const m of list) { group.remove(m); m.dispose(); } };
  // bring the tiles up to date for a camera position; all = everything now (loading), else at most one job a frame
  function refresh(p, all) {
    let job = null, best = 1e9;
    for (const t of tiles) {
      const d = Math.hypot(Math.max(t.x - p.x, 0, p.x - t.x - TILE), Math.max(t.z - p.z, 0, p.z - t.z - TILE), Math.max(0, p.y - 150));
      let lod = REACH.findIndex((r) => d < r); if (lod > t.lod && t.lod >= 0 && d < REACH[t.lod] * 1.15) lod = t.lod;   // a little slack, so a boat on the line does not flip it
      if (t.town) lod = 0;
      const wood = d < TREE_FAR * K && !t.trees, stones = d < CLOSE && !t.rocks;
      if (t.trees && d > TREE_FAR * K * 1.3) { drop(t.trees); t.trees = null; }
      if (t.rocks && d > CLOSE * 2) { drop(t.rocks); t.rocks = null; }
      if (t.trees) for (const m of t.trees) { m.count = Math.ceil(m.userData.n * clamp(1.25 - d / (TREE_FAR * K), 0.12, 1)); m.geometry = (d < CLOSE * (m.geometry === NEAR[m.userData.k] ? 1.1 : 1) ? NEAR : TREES)[m.userData.k]; }
      if (lod === t.lod && !wood && !stones) continue;
      const todo = () => { if (lod !== t.lod) mesh(t, lod); else if (wood) plant(t); else strew(t); };
      if (all) { if (lod !== t.lod) mesh(t, lod); if (wood) plant(t); if (stones) strew(t); } else if (d < best) { best = d; job = todo; }
    }
    job?.();
  }
  refresh(new THREE.Vector3(), true);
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

  function update(t, camera) { foamUniforms.uTime.value = t; refresh(camera.position); }

  return { group, groundHeight, collide, update, places: PLACES, setLight: (x) => { foamUniforms.uLight.value = x; lampMat.opacity = 1 - ss(0.1, 0.45, x); } };
}
