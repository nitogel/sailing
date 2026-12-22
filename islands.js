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
// p world -> brightness, relief (m). px = length(fwidth(view position)), g = abs world face normal: the caller takes the
// derivatives (they are undefined inside a branch), so the call itself may sit in one
vec2 lime(vec3 p, float px, vec3 g){
  float far = smoothstep(.1,.5,px); if (far >= 1.) return vec2(.72,0.);
  vec2 q = g.y > .5 ? p.xz : g.x > g.z ? p.zy : p.xy;
  float big = grain(q*.23), mid = grain(q*.71+19.), rough = grain(q*7.)*.65 + grain(q*19.)*.35;
  vec2 w = q + vec2(grain(q*.55), grain(q*.55+37.))*2.4 + vec2(grain(q*2.3), grain(q*2.3+17.))*.45;
  vec3 A = blocks(w*vec2(.33,.21)), B = blocks(mat2(.8,-.6,.6,.8)*w*1.7+11.);
  // a few joints, each wide here and pinched shut there; broken rubble only in patches
  float open = smoothstep(.3,.7,grain(q*.9+5.)), ca = mix(1., smoothstep(.012+.04*open*open,.04+.2*open*open,A.x), smoothstep(.05,.35,open+big*.4-.15));
  float cb = mix(1., smoothstep(0.,.18,B.x), smoothstep(.62,.76,mid));
  float pit = smoothstep(.62,.8,grain(q*4.3+3.))*smoothstep(.35,.6,big), pool = smoothstep(.76,.84,grain(w*.9+71.)*.75+grain(q*3.7)*.25);   // solution pits and pools
  float round1 = grain(w*1.3+7.), round2 = grain(w*3.1);
  float k = (.3+.7*ca)*(.6+.4*cb)*(.72+.28*A.y)*(.72+.34*rough)*(1.-.3*pit)*(.82+.36*round2);
  float r = .035*ca + .012*cb + A.z*.2 + round1*.02 + grain(w*.45+41.)*.14;
  k = mix(k, .4+.2*rough, pool); r = mix(r, .05, pool);
  return mix(vec2(k,r), vec2(.72,0.), far);
}
vec3 faceAxis(vec3 v){ return abs((vec4(normalize(cross(dFdx(v),dFdy(v))),0.)*viewMatrix).xyz); }
vec3 limeColor(float k, vec3 p, float n){   // pale grey with warm ochre patches; a ragged black lichen band the splash reaches, ochre weed at the water's edge
  float h = p.y, a = grain(p.xz*.21+3.), b = grain(p.xz*.83+29.);
  vec3 face = mix(vec3(.37,.35,.31), vec3(.52,.505,.46), n);
  face = mix(face, vec3(.4,.27,.14), smoothstep(.48,.72,a*.75+b*.25)*.8);
  face = mix(face, vec3(.27,.26,.23), smoothstep(.45,.7,grain(p.xz*.07+11.)*.8+b*.2)*.7);   // weathered grey fields
  face = mix(face, vec3(.12,.12,.105), smoothstep(.6,.76,b*.6+grain(p.xz*2.9)*.4)*.75);   // grey lichen blotches
  vec3 c = mix(vec3(.13,.11,.08), face, k);
  c *= mix(1., .24, smoothstep(1.15,.45, h+(n-.5)*.9+(b-.5)*1.1));
  return mix(c, vec3(.075,.06,.025), smoothstep(.3,-.05,h)*.8);
}
vec3 limeBump(vec3 N, vec3 v, float k, float amp){
  vec3 dx = dFdx(v), dy = dFdy(v), r1 = cross(dy,N), r2 = cross(N,dx); float det = dot(dx,r1);
  return normalize(abs(det)*N - amp*sign(det)*(dFdx(k)*r1 + dFdy(k)*r2));
}
`;

// tiling noise for the ground, mipmapped so it never shimmers: r soft hills, g round bushes (domes), b fine grain, a ridges (fissures)
function noiseTexture() {
  const N = 512, d = new Uint8Array(N * N * 4), sm = (t) => t * t * (3 - 2 * t);
  const field = (cells, oct, seed) => {
    const o = new Float32Array(N * N); let norm = 0;
    for (let k = 0; k < oct; k++) {
      const n = cells << k, amp = 0.5 ** k, g = Float32Array.from({ length: n * n }, (_, i) => hash(i % n, i / n | 0, seed + k)); norm += amp;
      for (let y = 0, q = 0; y < N; y++) { const v = y / N * n, j = v | 0, b = sm(v - j), r0 = j * n, r1 = (j + 1) % n * n;
        for (let x = 0; x < N; x++, q++) { const u = x / N * n, i = u | 0, a = sm(u - i), i1 = (i + 1) % n; o[q] += amp * ((g[r0 + i] * (1 - a) + g[r0 + i1] * a) * (1 - b) + (g[r1 + i] * (1 - a) + g[r1 + i1] * a) * b); } }
    }
    for (let q = 0; q < o.length; q++) o[q] /= norm; return o;
  };
  const soft = field(8, 5, 61), fine = field(64, 3, 71), ridge = field(16, 4, 81), G = 24;
  const bush = Array.from({ length: G * G }, (_, i) => { const x = i % G, y = i / G | 0; return [x + hash(x, y, 91), y + hash(x, y, 92), 0.35 + hash(x, y, 93) * 0.45, 0.55 + hash(x, y, 94) * 0.45]; });
  for (let y = 0, q = 0; y < N; y++) for (let x = 0; x < N; x++, q++) {
    const u = x / N * G, v = y / N * G, i = u | 0, j = v | 0; let top = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ci = (i + a + G) % G, cj = (j + b + G) % G, c = bush[cj * G + ci], dx = c[0] - ci + i + a - u, dy = c[1] - cj + j + b - v, k = 1 - (dx * dx + dy * dy) / (c[2] * c[2]);
      if (k > 0) top = Math.max(top, Math.sqrt(k) * c[3]);
    }
    d[q * 4] = soft[q] * 255; d[q * 4 + 1] = top * 255; d[q * 4 + 2] = fine[q] * 255; d[q * 4 + 3] = Math.max(0, 1 - Math.abs(ridge[q] - 0.5) * 7) * 255;
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function makeTerrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 }), uNoise = { value: noiseTexture() };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = uNoise;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aValley;\nvarying vec3 vWP; varying vec3 vWN; varying float vValley;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*normal); vValley=aValley;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vValley; uniform sampler2D uNoise;\n' + NOISE_GLSL + LIME_GLSL)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
float bare, relief; vec2 limeK;
{
  vec3 N = normalize(vWN); float slope = 1.0 - N.y, h = vWP.y;
  vec2 p = vWP.xz, q = mat2(.8,-.6,.6,.8)*p;
  float px = length(fwidth(vWP));                                      // metres under one pixel
  float near1 = 1.-smoothstep(.5,2.,px), near2 = 1.-smoothstep(1.5,5.,px);   // bushes are drawn while they are bigger than pixels, then averaged
  vec4 m1 = texture2D(uNoise, p/911.), m2 = texture2D(uNoise, q/197.+m1.r*.12), m3 = texture2D(uNoise, p/43.+m2.r*.1), m4 = texture2D(uNoise, q/7.3);
  float grit = (m4.b-.5)*.65, alt = h + (m2.r-.5)*90.;
  // dry grass to green, patches of red earth
  float dry = smoothstep(.42,.6, m1.r*.6+m2.r*.4 + slope*.2 - vValley*.5);
  vec3 c = mix(vec3(.07,.092,.032), vec3(.215,.17,.07), dry) * (.55+.9*m3.r) * (1.+grit*.8);
  c = mix(c, vec3(.19,.115,.062)*(1.+grit), smoothstep(.55,.66, texture2D(uNoise, p/131.+.37).r + (m3.b-.5)*.4)*.8);
  // terraces: dry-stone walls along the contour on some gentle slopes
  float ter = smoothstep(.56,.6, texture2D(uNoise, p/523.+.19).r) * smoothstep(.04,.1,slope)*(1.-smoothstep(.24,.34,slope)) * smoothstep(5.,9.,h)*(1.-smoothstep(80.,120.,h));
  float ts = (h + (m2.r-.5)*5. + (m3.r-.5)*.8)/2.6, tf = 1.-smoothstep(.15,.45,fwidth(ts)), wall = mix(.16, smoothstep(.82,.88,fract(ts))*(1.-smoothstep(.96,1.,fract(ts))), tf)*ter*smoothstep(.42,.56,m3.r);
  c = mix(c, vec3(.2,.14,.075)*(1.+grit), ter*.45);
  // garrigue: small bushes, and bigger clumps of maquis
  float dens = clamp((texture2D(uNoise, q/353.+.71).r-.5)*3.5 + .68 + vValley*1.4 + (m2.r-.5)*1.6 - smoothstep(130.,240.,alt) - ter*.6, 0., 1.);
  // on steep ground a side view takes over from the top view, which would comb the bushes down the slope
  vec2 wig = vec2(m2.r, m1.r)-.5,   // (warps stay gentle: a steep or grainy one combs the noise into strands)
        side = vec2(mix(p.x, p.y, step(abs(N.z), abs(N.x))), h*1.3);
  float steepK = smoothstep(.16,.3,slope), clump = (texture2D(uNoise, p/71.+.83).r-.5)*1.3;
  vec4 b1 = mix(texture2D(uNoise, p/53.+wig*.08), texture2D(uNoise, side/53.+wig*.08), steepK);
  vec4 b2 = mix(texture2D(uNoise, q/149.+wig*.05), texture2D(uNoise, side/149.+wig*.05+.5), steepK);
  float bush1 = mix(dens*.3, smoothstep(.1,.3, b1.g - .75*(1.-dens) + grit*.2 + clump), near1);
  float bush2 = mix(dens*dens*.35, smoothstep(.1,.25, b2.g - (1.-dens) + grit*.3 + (m3.b-.5)*.3 - clump*.6), near2);
  vec3 leaf = mix(vec3(.022,.042,.016), vec3(.085,.098,.05), smoothstep(.35,.65,m3.b)) * (1.+grit*1.2);
  c = mix(c, leaf*(1.1+.9*grit), dens*dens*.6);                        // low growth between the bushes
  c = mix(c, leaf*mix(1., .45+1.05*b1.g, near1), bush1);
  c = mix(c, leaf*mix(.8, .3+1.1*b2.g, near2), bush2*.9);
  c = mix(c, vec3(.022,.046,.02)*(1.+grit), clamp(vValley*1.3,0.,.8));
  relief = bush1*b1.g*near1 + bush2*b2.g*near2*2.5 + m3.r*1.2 + wall*1.2;
  // scree: pale stony runs down the slopes
  float scree = smoothstep(.14,.26,slope) * smoothstep(.56,.68, texture2D(uNoise, vec2((p.x-p.y)/149., (p.x+p.y)/617.)+m3.r*.08).r);
  c = mix(c, vec3(.33,.3,.245)*(1.+grit*1.8)*(.8+.4*m3.b), scree*.7);
  // limestone: outcrops on the slopes, strata and fissures on the steep faces
  float o = slope*1.7 + (texture2D(uNoise, q/89.).r-.5)*1.7 + (m3.r-.5)*1.1 + grit*.25 + smoothstep(110.,230.,alt)*.45;
  float rk = smoothstep(.6,.72,o) * smoothstep(.03,.1,slope) * (1.-ter*.8);
  float shore = smoothstep(4.1,3.1, h+(m3.r-.5)*9.);
  float lpx = length(fwidth(vViewPosition)); vec3 lg = faceAxis(vViewPosition);
  limeK = vec2(.72,0.); if (rk + shore > 0.) limeK = lime(vWP, lpx, lg);   // only where it shows
  float wx = smoothstep(.3,.7, abs(N.x)/(abs(N.x)+abs(N.z)+1e-4));
  float ls = (h + (m2.r-.5)*16. + (m3.r-.5)*3. + p.x*.07 - p.y*.04)/4.3, lf = 1.-smoothstep(.2,.6,fwidth(ls)), ledge = fract(ls);
  float fiss = mix(texture2D(uNoise, vec2(p.x/37., h/131.)+m3.r*.12).a, texture2D(uNoise, vec2(p.y/37., h/131.)+m3.r*.12).a, wx);
  float tone = (texture2D(uNoise, p/71.+.4).r-.5)*1.8 + (h21(vec2(floor(ls),3.))-.5)*.7*lf + .5;
  vec3 rc = mix(vec3(.17,.16,.14), vec3(.43,.41,.355), clamp(tone,0.,1.)) * (.75+.5*m3.b) * (1.+grit*.9);
  rc = mix(rc, vec3(.28,.19,.105), smoothstep(.55,.68, mix(texture2D(uNoise, vec2(p.x,h*1.8)/97.).r, texture2D(uNoise, vec2(p.y,h*1.8)/97.).r, wx))*.65);   // ochre stains
  float cliff = smoothstep(.18,.4,slope);
  rc *= 1. - .5*fiss*cliff;
  rc *= 1. - .5*cliff*lf*(1.-smoothstep(0.,.3,ledge));                 // shadow under each ledge
  rc *= mix(1., .55+.62*limeK.x, .35);
  rc = mix(rc, leaf, smoothstep(.1,.3, b1.g*.8 + (ledge-.75)*cliff*lf + dens*.3 - .7 + grit*.5)*near1);   // plants rooted in the cracks
  c = mix(c, rc, rk);
  relief += rk*(cliff*(ledge*lf*1.5 - fiss*1.2) + .5);
  c *= 1. - .35*ter*tf*smoothstep(.62,.8,fract(ts))*(1.-wall);   // the wall's foot
  c = mix(c, vec3(.25,.23,.19)*(1.+grit*2.), wall);
  // shore: bare rock as far up as the winter storms wash it, in coves a shingle beach
  if (shore > 0.) c = mix(c, limeColor(limeK.x, vWP, m3.b*1.6-.3) * (.62+.75*m2.r), shore); bare = max(shore, rk*.55);
  float beach = smoothstep(.1,.04,slope)*smoothstep(2.4,1.4,h)*smoothstep(.5,.58, texture2D(uNoise, p/149.+.5).r);
  c = mix(c, mix(vec3(.27,.23,.17), vec3(.5,.46,.37), mix(.45,texture2D(uNoise, p/5.9).g,near1)) * (1.+grit) * mix(.45,1.,smoothstep(.1,.55,h+grit*.2)), beach); bare *= 1.-beach*.8;
  c = mix(c, mix(vec3(.2,.21,.16), vec3(.05,.07,.065), smoothstep(-2.,-6.,h)), smoothstep(-.3,-1.5,h));   // seabed: pale stones, then weed
  diffuseColor.rgb = c;
  relief *= (1.-shore*.85) / (1.+px*.7) * smoothstep(.012,.07,px);   // closer than that the 8-bit heights show as stipple
  c *= 1. + (texture2D(uNoise, p/2.3).b-.5)*.7*(1.-shore);   // grain underfoot
}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = limeBump(limeBump(normalize(normal), -vViewPosition, relief, .55), -vViewPosition, limeK.y, bare);');
  };
  return m;
}
function makeRockMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\n' + NOISE_GLSL + LIME_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec2 limeK = lime(vWP, length(fwidth(vViewPosition)), faceAxis(vViewPosition)); diffuseColor.rgb *= limeColor(limeK.x, vWP, vn(vWP.xz*.9));')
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
export { palmGeometry };   // town.js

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
  for (let i = 0; i < 130; i++) { const x = 384 + (rnd() - 0.5) * 150, a = (x - 384) / 75, len = (90 + rnd() * 140) * (1 - a * a * 0.45), tip = x + a * 60 + (rnd() - 0.5) * 70, l = 120 + rnd() * 135;   // cell 2: a tuft of grass, rooted at the bottom of the top right square
    g.fillStyle = dab(l); g.beginPath(); g.moveTo(x - 3.5, 256); g.quadraticCurveTo(x - 1, 256 - len * 0.6, tip, 256 - len); g.quadraticCurveTo(x + 3, 256 - len * 0.55, x + 3.5, 256); g.fill(); }
  const d = g.getImageData(0, 0, N, N).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 9) { d[i] = 130; d[i + 1] = 140; d[i + 2] = 100; }   // no black halo when it is minified
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), N, N); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function makeTreeMaterial(map, fade) {   // fade [from, to]: instances shrink to nothing with distance (grass)
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  if (fade) m.customProgramCacheKey = () => 'grass';
  m.onBeforeCompile = (sh) => {
    if (fade) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
transformed *= 1. - smoothstep(${fade[0].toFixed(1)}, ${fade[1].toFixed(1)}, distance((modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz, cameraPosition));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a = min(1., diffuseColor.a*(1. + .4*max(0., log2(length(fwidth(vMapUv))*512.))));')   // leaves must not thin out with distance
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;');                         // cards are lit as the round crown they stand for, from both sides
  };
  return m;
}
// clumps [r, x, y, z] of a crown -> a dark core each, wrapped in n cards of half width r * size; cell 0 needles, 1 leaves
function leafy(trunk, clumps, lo, hi, cell, n, size = 0.68, ball = null) {
  const rnd = mulberry(clumps.length * 13 + cell), core = mergeParts([...trunk, ...clumps.map(([r, x, y, z]) => ({ geo: ball ? ball(r) : new THREE.IcosahedronGeometry(r * 0.66, 0), lo: ball ? lo : lo.map((v) => v * 0.6), hi: ball ? hi : lo, fn: (g) => g.scale(1, 0.62, 1).translate(x, y, z) }))]);
  const pos = [...core.attributes.position.array], nor = [...core.attributes.normal.array], col = [...core.attributes.color.array], uv = new Array(pos.length / 3 * 2).fill(0), O = new THREE.Object3D(), v = new THREE.Vector3();
  const y0 = Math.min(...clumps.map((c) => c[2] - c[0] * 0.8)), y1 = Math.max(...clumps.map((c) => c[2] + c[0] * 0.8));
  for (const [r, x, y, z] of clumps) for (let i = 0; i < n; i++) {
    const h = 1 - 2 * (i + 0.5) / n, a = i * 2.4 + rnd(), q = Math.sqrt(1 - h * h), D = [q * Math.cos(a), h, q * Math.sin(a)], out = 0.62 - (size - 0.68) * 0.5;   // evenly over the ball; bigger cards sit further in, to keep the outline
    O.position.set(x + D[0] * r * out, y + D[1] * r * out * 0.68, z + D[2] * r * out); O.lookAt(x + D[0] * 9 + rnd() * 9 - 4.5, y + D[1] * 9 + rnd() * 9 - 4.5, z + D[2] * 9 + rnd() * 9 - 4.5); O.rotateZ(rnd() * 6.28); O.updateMatrix();
    const light = 0.8 + rnd() * 0.45;   // light and dark sprigs
    for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      v.set(e * r * size, f * r * size, 0).applyMatrix4(O.matrix); v.y = y + (v.y - y) * 0.72; pos.push(v.x, v.y, v.z); const k = clamp((v.y - y0) / (y1 - y0), 0, 1) * 0.65 + clamp((v.y - y) / r, -1, 1) * 0.175 + 0.175;
      for (let c = 0; c < 3; c++) col.push((lo[c] + (hi[c] - lo[c]) * k) * 2 * light);
      v.set(v.x - x, (v.y - y) * 1.5 + r * 0.35, v.z - z).normalize(); nor.push(v.x, v.y, v.z); uv.push(cell * 0.5 + 0.25 + e * 0.24, 0.75 + f * 0.24);
    }
  }
  return cardGeometry(pos, nor, col, uv);
}
const cardGeometry = (pos, nor, col, uv) => { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['uv', uv, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); return g; };
// three crossed cards of grass, a unit wide and high, lit like the ground it grows from
function tuftGeometry() {
  const pos = [], nor = [], col = [], uv = [];
  for (let i = 0; i < 3; i++) { const a = i * 1.047, x = Math.cos(a) * 0.5, z = Math.sin(a) * 0.5;
    for (const [e, f] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { pos.push(e * x, f, e * z); nor.push(0, 1, 0); const k = 0.55 + f * 0.6; col.push(k, k, k); uv.push(0.75 + e * 0.24, 0.496 - f * 0.48); } }
  return cardGeometry(pos, nor, col, uv);
}
const PINE = [[0.022, 0.04, 0.014], [0.11, 0.155, 0.05]], OAK = [[0.026, 0.04, 0.017], [0.12, 0.13, 0.058]], CYP = [[0.012, 0.028, 0.013], [0.055, 0.09, 0.034]];
const stem = (r0, r1, h, lean = 0, sides = 5) => ({ geo: new THREE.CylinderGeometry(r0, r1, h, sides, 1, true), lo: TRUNK, hi: [0.17, 0.125, 0.085], fn: (g) => g.rotateZ(-lean).translate(lean * h / 2, h / 2 - 0.1, 0) });
const SCRUB = [[1.1, 0, 0.35, 0], [0.8, 0.9, 0.2, 0.4]];   // maquis: juniper, myrtle, lentisk
// a tapered branch through the points: one tube, so neither the shading nor the colour breaks at the bends
function limb(pts, r0, r1, lo = [0.14, 0.1, 0.07], hi = lo) {
  const c = new THREE.CatmullRomCurve3(pts), n = (pts.length - 1) * 2, g = new THREE.TubeGeometry(c, n, 1, 5, false), p = g.attributes.position, v = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { const t = (i / 6 | 0) / n; c.getPointAt(t, q); v.fromBufferAttribute(p, i).sub(q).multiplyScalar(r0 + (r1 - r0) * t).add(q); p.setXYZ(i, v.x, v.y, v.z); }
  return { geo: g, lo, hi };
}
// close up: a thick crooked trunk of the same height and lean as the plain one, forking into limbs that reach up into the crown
function boughs([[r0, r1, h, lean = 0]], clumps) {
  const at = (f) => new THREE.Vector3(lean * h * f + Math.sin(f * 7) * h * 0.03 * (1 - f * 0.5), h * f - 0.15, Math.sin(f * 4.6) * h * 0.035);
  const parts = [limb([0, 0.25, 0.5, 0.75, 1].map(at), r1 * 1.5, r1 * 0.62, TRUNK, [0.17, 0.125, 0.085])];
  clumps.slice(0, 5).forEach(([r, x, y, z], i) => { const a = at(0.55 + (i % 3) * 0.15), b = new THREE.Vector3(x, y - r * 0.15, z), m = a.clone().lerp(b, 0.55); m.y -= r * 0.25;
    if (b.distanceTo(a) > 0.6) parts.push(limb([a, m, b], r0 * 0.95, r0 * 0.2)); });
  return parts;
}
// trunks, clumps, colours, leaf kind, cards per clump close up: Aleppo pine, umbrella pine, holm oak (and olive), cypress (stretched), scrub
const SPECIES = [
  [[[0.12, 0.26, 4.6, 0.11]], [[1.9, 0.6, 4.1, 0], [1.55, -0.9, 3.3, 0.7], [1.5, 1.6, 3.4, -0.6], [1.35, 0.3, 2.8, 1.3], [1.35, 0.1, 2.9, -1.4], [1.35, 0.7, 5.3, 0.1]], PINE, 0, 15],
  [[[0.16, 0.3, 5.6, -0.05]], [[1.7, -0.3, 6.0, 0], [1.6, 1.7, 5.5, 0.5], [1.55, -2.1, 5.3, 0.6], [1.5, 0.2, 5.5, -1.8], [1.45, -0.1, 5.3, 1.8]], PINE, 0, 16],
  [[[0.16, 0.26, 1.8]], [[1.7, 0, 2.7, 0], [1.15, 1.2, 2.2, 0.5], [1.05, -1.0, 2.2, -0.6], [0.95, 0.1, 3.6, 0.3]], OAK, 1, 17],
  [[[0.1, 0.16, 0.9]], [[0.85, 0, 0.9, 0], [1.0, 0, 1.45, 0], [0.98, 0, 2.05, 0], [0.88, 0, 2.6, 0], [0.74, 0, 3.1, 0], [0.56, 0, 3.55, 0], [0.38, 0, 3.95, 0], [0.22, 0, 4.25, 0]], CYP, 1, 11],
  [[], SCRUB, OAK, 1, 11],
];
// near = the full crown; far = the same clumps with a few big cards, so shape and colour carry over
const CYPRESS = [0.78, 1.9, 0.78];
const trees = (near) => SPECIES.map(([trunk, clumps, [lo, hi], cell, n], k) => { const g = leafy(near && trunk.length ? boughs(trunk, clumps) : trunk.map(([r0, r1, h, lean]) => stem(r0 * 1.5, r1 * 1.25, h, lean)), clumps, lo, hi, cell, near ? n : 5, near ? 0.68 : 0.94); return k === 3 ? g.scale(...CYPRESS) : g; });
// from ~400 m a tree is 20 pixels high at most: an octahedron and two cards a clump, a bit lighter than the shaded core of the closer ones
const farTrees = () => SPECIES.map(([trunk, clumps, [lo, hi], cell], k) => { const g = leafy(trunk.map(([r0, r1, h, lean]) => stem(r0 * 1.5, r1 * 1.25, h, lean, 3)), clumps, lo, hi, cell, 2, 0.8, (r) => new THREE.OctahedronGeometry(r * 0.8, 0)); return k === 3 ? g.scale(...CYPRESS) : g; });
let leafMat;   // one for the woods and the town
const leafMaterial = () => leafMat ??= makeTreeMaterial(foliageTexture());
// the town's cypresses, round trees and bushes (town.js): the same trees as in the woods
export function greenery() { const pick = (g) => [g[3], g[2], g[4]]; return { material: leafMaterial(), near: pick(trees(true)), far: pick(trees(false)) }; }
// a limestone block: a ball cut by random planes
function rockGeometry(seed, detail = 2) {
  const rnd = mulberry(seed), g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3(), cuts = Array.from({ length: 11 }, () => [new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), 0.5 + rnd() * 0.32]);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of cuts) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o); } p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;   // flat faces: the geometry has no shared vertices
}

// ---------------------------------------------------------------- build
const TILE = 480, LODS = [5, 10, 20, 40], TREE_FAR = 1500, CLOSE = 260, ROCK_NEAR = 120;   // m: tile size, grid step near .. far, where trees stop, where leaves and boulders start, and where boulders get their full shape
export function createIslands(scene, mobile = false) {
  const group = new THREE.Group(); group.name = 'islands';
  const terrainMat = makeTerrainMaterial(), foamMat = makeFoamMaterial(), empty = new THREE.BufferGeometry();
  const treeMat = leafMaterial(), leaves = treeMat.map, houseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const ROCKS = [...[21, 22, 23].map((s) => rockGeometry(s)), rockGeometry(24, 1)], FAR_ROCKS = [...[21, 22, 23].map((s) => rockGeometry(s, 1)), ROCKS[3]];   // same seeds: the same cuts, so the same outline
  const TREES = [...trees(false), FAR_ROCKS[0]], NEAR = [...trees(true), ROCKS[0]], DISTANT = farTrees(), rockMat = makeRockMaterial(), K = mobile ? 0.5 : 1, REACH = [700 * K, 1600 * K, 3400 * K, 1e9];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0), E = new THREE.Euler();
  const steep = (x, z) => Math.hypot(groundHeight(x + 3, z) - groundHeight(x - 3, z), groundHeight(x, z + 3) - groundHeight(x, z - 3)) / 6;

  // towns first: trees keep clear of the houses
  const taken = new Set(), key = (x, z) => Math.round(x / 9) + ',' + Math.round(z / 9), lamps = [], towers = [], houses = [], houseGeo = houseGeometry();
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
      houses.push([x, z, 4.5 * S.x, 3.5 * S.z, -2 * Math.atan2(Q.y, Q.w)]);   // for the chart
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
  // mesh, plant and strew are generators: they stop every millisecond or so, and refresh() carries on next frame
  function* mesh(t, lod) {
    const cell = LODS[lod], N = TILE / cell, n1 = N + 3, H = new Float32Array(n1 * n1), pos = new Float32Array(n1 * n1 * 3), nor = new Float32Array(n1 * n1 * 3), val = new Float32Array(n1 * n1), idx = [], fidx = [];
    for (let j = 0; j < n1; j++) { if (j % 8 === 7) yield; for (let i = 0; i < n1; i++) H[j * n1 + i] = groundHeight(t.x + (i - 1) * cell, t.z + (j - 1) * cell); }
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      if (!i && j % 16 === 15) yield;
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
  // woods and clearings (noise): pines by the sea, more scrub oak and olive higher up, groves of cypress and umbrella pine, outcrops of rock between.
  // In random order, so the first n of them are a thinner wood.
  function* plant(t) {
    const rnd = mulberry(((t.x * 31 + t.z) | 0) * 7 + 1), kinds = [[], [], [], [], [], []];
    for (let a = 0; a < 9000 * K; a++) {
      if (a % 250 === 249) yield;
      const x = t.x + rnd() * TILE, z = t.z + rnd() * TILE, r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), m = mapHeight(x, z);
      if (m < 2 || m > 210 || inMarinaZone(x, z) || taken.has(key(x, z))) continue;
      const wood = fbm(x * 0.016, z * 0.016, 110, 3) + r1 * 0.22 + (vnoise(x * 0.07, z * 0.07, 120) - 0.5) * 0.4 - 0.6 - ss(110, 210, m) * 0.15; if (wood < (a < 5200 * K ? -0.21 : -0.38)) continue;   // the last ones are only scrub, on the open slopes
      const h = groundHeight(x, z); if (h < 2 || steep(x, z) > 0.75) continue;
      const k = wood < 0 || r4 < 0.2 || a > 5200 * K ? 4 : h < 70 && r4 > 0.5 && vnoise(x * 0.022, z * 0.022, 121) > 0.76 ? 3 : h < 45 && vnoise(x * 0.012, z * 0.012, 122) > 0.6 ? 1 : r3 * 7 % 1 < 0.7 - ss(15, 110, h) * 0.45 ? 0 : 2;
      const olive = k === 2 && vnoise(x * 0.03, z * 0.03, 123) > 0.5, sc = 0.55 + Math.pow(r2, 1.6) * 1.05, tall = (0.75 + rnd() * 0.55) * (olive ? 0.65 : 1);
      Q.setFromEuler(E.set((rnd() - 0.5) * 0.18, r3 * 6.28, (rnd() - 0.5) * 0.18)); S.set(sc * (olive ? 0.85 : 1), sc * tall, sc * (olive ? 0.85 : 1)); P.set(x, h - 0.3, z);
      if (olive) C.setRGB(1.25, 1.35, 1.6).multiplyScalar(0.85 + r4 * 0.3); else C.setHSL(0.2 + r4 * 0.14, 0.35, 0.78 + r2 * 0.45);
      kinds[k].push([M.compose(P, Q, S).clone(), C.clone()]);
    }
    yield;
    for (let a = 0; a < 700 * K; a++) {   // limestone breaking through the slopes, in groups
      const x = t.x + rnd() * TILE, z = t.z + rnd() * TILE, m = mapHeight(x, z), r = rnd();
      if (m < 4 || m > 230 || vnoise(x * 0.025, z * 0.025, 124) - r * 0.25 < 0.5 || inMarinaZone(x, z) || taken.has(key(x, z))) continue;
      const h = groundHeight(x, z), sl = steep(x, z); if (h < 3 || sl < 0.2) continue;
      const sc = 0.8 + Math.pow(rnd(), 3) * 3.4;
      Q.setFromEuler(E.set(rnd() * 0.6 - 0.3, rnd() * 6.28, rnd() * 0.6 - 0.3)); S.set(sc * (0.8 + rnd() * 0.8), sc * (0.55 + rnd() * 0.5), sc); P.set(x, h - sc * 0.15, z);
      kinds[5].push([M.compose(P, Q, S).clone(), C.setRGB(1, 0.98, 0.93).multiplyScalar(0.55 + rnd() * 0.35).clone()]);
    }
    t.trees = kinds.map((list, k) => { if (!list.length) return null; const m = instanced(TREES[k], list, k === 5 ? 'rocks' : 'trees'); m.userData = { n: list.length, hi: NEAR[k], lo: TREES[k], far: DISTANT[k], reach: k === 5 ? ROCK_NEAR : CLOSE, thin: true, thinWater: false }; return m; }).filter(Boolean);   // (thinWater: nothing here stands in the water)
  }
  // broken rock along the waterline, in heaps with bare ledges between; the big blocks lie in the water's edge
  function* strew(t) {
    const rnd = mulberry(((t.x * 17 + t.z) | 0) * 5 + 3), kinds = [[], [], [], []];
    for (let a = 0; a < 45000 * K; a++) {
      if (a % 2000 === 1999) yield;
      const x = t.x + rnd() * TILE, z = t.z + rnd() * TILE, m = mapHeight(x, z);
      if (m < -2.5 || m > 5 || inMarinaZone(x, z) || bottomAt(x, z).name === 'sand') continue;
      const heap = vnoise(x * 0.045, z * 0.045, 31) - rnd() * 0.55, h = groundHeight(x, z), loose = heap < 0.08; if (h < (loose ? 0.3 : -1.6) || h > 3.4 || (loose && rnd() > 0.45)) continue;   // stones lie loose on the ledges between the heaps
      const s = loose ? 0.12 + Math.pow(rnd(), 3) * 0.5 : 0.28 + Math.pow(rnd(), 5) * (h < 1.2 ? 2.6 : 1.3) + heap * 0.7, slab = !loose && rnd() < 0.22;
      Q.setFromEuler(E.set(rnd() * 0.5 - 0.25, rnd() * 6.28, rnd() * 0.5 - 0.25)); S.set(s * (0.8 + rnd() * 0.7), s * (slab ? 0.22 : 0.5 + rnd() * 0.4), s); if (slab) S.multiplyScalar(1.5); P.set(x, h + s * (slab ? 0.02 : 0.08), z);
      const warm = rnd(); let k = loose ? 3 : rnd() * 3 | 0; if (S.z < 0.8) k = 3;   // a small stone needs no more than the 80-triangle shape
      kinds[k].push([M.compose(P, Q, S).clone(), C.setRGB(1, 1 - warm * 0.08, 1 - warm * 0.22).multiplyScalar((0.5 + rnd() * 0.65) * (loose ? 0.75 : 1)).clone()]);
    }
    t.rocks = kinds.map((list, k) => { if (!list.length) return null; const m = instanced(FAR_ROCKS[k], list, 'rocks'); m.userData = { n: list.length, hi: ROCKS[k], lo: FAR_ROCKS[k], reach: ROCK_NEAR }; return m; }).filter(Boolean);
  }
  // The full shapes only within `reach` of the camera: those instances move into a second mesh, the rest of the tile keeps the simple shape.
  const detailed = new Set();   // meshes with a near part
  function split(m, p, n) {
    const u = m.userData, [mt, col] = u.all ??= [m.instanceMatrix.array.slice(), m.instanceColor.array.slice()];   // kept in the random order that thins the wood
    if (!u.near) { u.near = new THREE.InstancedMesh(u.hi, m.material, u.n); u.near.setColorAt(0, C); u.near.name = m.name; u.near.receiveShadow = true; u.near.userData.thinWater = u.thinWater; group.add(u.near); detailed.add(m); }
    const N = u.near, R = u.reach * u.reach, c = [0, 0], to = [m, N];
    for (let i = 0; i < n; i++) {
      const o = i * 16, w = (mt[o + 12] - p.x) ** 2 + (mt[o + 13] - p.y) ** 2 + (mt[o + 14] - p.z) ** 2 < R ? 1 : 0, a = to[w].instanceMatrix.array, b = to[w].instanceColor.array, j = c[w]++;
      for (let q = 0; q < 16; q++) a[j * 16 + q] = mt[o + q];
      for (let q = 0; q < 3; q++) b[j * 3 + q] = col[i * 3 + q];
    }
    to.forEach((x, w) => { x.count = c[w]; x.visible = c[w] > 0; x.instanceMatrix.needsUpdate = x.instanceColor.needsUpdate = true; });
    N.computeBoundingSphere();
  }
  function join(m) {   // out of reach again
    const u = m.userData; if (!u.near) return;
    m.instanceMatrix.array.set(u.all[0]); m.instanceColor.array.set(u.all[1]); m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; m.count = u.n; m.visible = true;
    group.remove(u.near); u.near.dispose(); u.near = u.all = null; detailed.delete(m);
  }
  // simple shapes everywhere while the reflection is drawn: it is half size and broken up by the waves
  const lite = (on) => { for (const m of detailed) m.userData.near.geometry = on ? m.userData.lo : m.userData.hi; };
  const drop = (list) => { for (const m of list) { join(m); group.remove(m); m.dispose(); } };
  // bring the tiles up to date for a camera position; all = everything now (loading), else one job at a time, about 3 ms of it a frame
  let work = null;
  const finish = (gen) => { while (!gen.next().done); };
  function refresh(p, all) {
    let job = null, best = 1e9, sorted = false;
    for (const t of tiles) {
      const d = Math.hypot(Math.max(t.x - p.x, 0, p.x - t.x - TILE), Math.max(t.z - p.z, 0, p.z - t.z - TILE), Math.max(0, p.y - 150));
      let lod = REACH.findIndex((r) => d < r); if (lod > t.lod && t.lod >= 0 && d < REACH[t.lod] * 1.15) lod = t.lod;   // a little slack, so a boat on the line does not flip it
      if (t.town) lod = 0;
      const wood = d < TREE_FAR * K && !t.trees, stones = d < CLOSE && !t.rocks;
      if (t.trees && d > TREE_FAR * K * 1.3) { drop(t.trees); t.trees = null; }
      if (t.rocks && d > CLOSE * 2) { drop(t.rocks); t.rocks = null; }
      t.land.userData.thinWater = d < 900;   // farther off, the shallows are thinner than a pixel
      for (const list of [t.trees, t.rocks]) if (list) for (const m of list) {
        const u = m.userData, n = u.thin ? Math.ceil(u.n * clamp(1.25 - d / (TREE_FAR * K), 0.12, 1)) : u.n;
        if (u.hi !== u.lo && d < u.reach * (u.near ? 1.1 : 1)) {   // sorted afresh every 12 m of the way, one mesh a frame
          if ((all || !sorted) && (!u.near || u.at.distanceToSquared(p) > 144)) { sorted = true; split(m, p, n); (u.at ??= new THREE.Vector3()).copy(p); }
        } else { join(m); m.count = n; if (u.far) m.geometry = d > (m.geometry === u.far ? 360 : 400) ? u.far : u.lo; }
      }
      if (lod === t.lod && !wood && !stones) continue;
      if (all) { if (lod !== t.lod) finish(mesh(t, lod)); if (wood) finish(plant(t)); if (stones) finish(strew(t)); }
      else if (!work && d < best) { best = d; job = () => lod !== t.lod ? mesh(t, lod) : wood ? plant(t) : strew(t); }
    }
    work ??= job?.();
    if (work) for (const until = performance.now() + 3; ;) { if (work.next().done) { work = null; break; } if (performance.now() > until) break; }
  }
  // grass tufts and small shrubs around the camera, computers only: a ring of 20 m cells, each with its own slots in two instanced meshes; cells left behind are refilled ahead
  const CELL = 20, SIDE = 10, held = new Int32Array(SIDE * SIDE).fill(-1), lattice = new Float32Array(25), eye = new THREE.Vector3();
  const grassMat = mobile ? null : makeTreeMaterial(leaves, [50, 88]);
  const cover = mobile ? [] : [[tuftGeometry(), 170], [NEAR[4], 9]].map(([geo, per]) => {
    const m = new THREE.InstancedMesh(geo, grassMat, per * SIDE * SIDE); m.name = 'grass'; m.receiveShadow = true; m.frustumCulled = false; m.userData = { per, thinWater: false, held: new Uint8Array(SIDE * SIDE) };   // (thinWater: stays out of the water's depth pass)
    m.instanceMatrix.array.fill(0); m.setColorAt(0, C.set(0, 0, 0));
    m.onBeforeRender = (r, s, cam) => { m.count = cam.userData.mirror ? 0 : per * SIDE * SIDE; };   // not worth drawing twice for the reflection
    scene.add(m); return m;   // outside `group`: it casts no shadow
  });
  function sow(cx, cz, slot) {
    const x0 = MAP.x0 + cx * CELL, z0 = MAP.z0 + cz * CELL, rnd = mulberry(cz * 8191 + cx), land = Math.max(mapHeight(x0, z0), mapHeight(x0 + CELL, z0), mapHeight(x0, z0 + CELL), mapHeight(x0 + CELL, z0 + CELL), mapHeight(x0 + 10, z0 + 10)) > 0;
    if (land) for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) lattice[j * 5 + i] = groundHeight(x0 + i * 5, z0 + j * 5);
    cover.forEach((m, kind) => {
      const { per } = m.userData, at = slot * per, arr = m.instanceMatrix.array; let n = 0;
      arr.fill(0, at * 16, (at + per) * 16);
      for (let a = 0; land && a < per; a++) {
        // height on the same triangles as the finest land mesh
        const u = rnd() * 4, v = rnd() * 4, i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * 5 + i, A = lattice[k], B = lattice[k + 1], Cc = lattice[k + 5], D = lattice[k + 6];
        const y = fu + fv < 1 ? A + (B - A) * fu + (Cc - A) * fv : D + (Cc - D) * (1 - fu) + (B - D) * (1 - fv);
        const x = x0 + u * 5, z = z0 + v * 5, r = rnd(), r2 = rnd(), r3 = rnd(), slope = Math.hypot(B - A + D - Cc, Cc - A + D - B) / 10;
        if (y < 2 + r * 2.5 || r2 < (slope - 0.3) * 2.2 || vnoise(x * 0.09, z * 0.09, 130) + r3 * 0.5 < (kind ? 0.75 : 0.5) || inMarinaZone(x, z) || taken.has(key(x, z)) || (y < 4 && bottomAt(x, z).name === 'sand')) continue;
        const green = ss(0.4, 0.66, vnoise(x * 0.018, z * 0.018, 131) + (r2 - 0.5) * 0.35), sc = 0.6 + r * 0.8;
        Q.setFromAxisAngle(UP, r3 * 6.28); P.set(x, y - 0.06, z);
        if (kind) { S.setScalar(0.2 + r * r * 0.45); C.setHSL(0.18 + r2 * 0.14, 0.3, 0.8 + r3 * 0.5); }
        else { S.set(sc, sc * (0.3 + r2 * 0.45), sc); C.setRGB(0.34 - 0.25 * green, 0.25 - 0.1 * green, 0.095 - 0.05 * green).multiplyScalar(0.75 + r3 * 0.5); }
        M.compose(P, Q, S).toArray(arr, (at + n) * 16); C.toArray(m.instanceColor.array, (at + n) * 3); n++;
      }
      m.userData.held[slot] = n > 0;
      m.instanceMatrix.addUpdateRange(at * 16, per * 16); m.instanceMatrix.needsUpdate = true;
      m.instanceColor.addUpdateRange(at * 3, per * 3); m.instanceColor.needsUpdate = true;
    });
  }
  function grow(p, all) {   // fill the cells around p, nearest first, about 1.5 ms of it a frame
    if (!cover.length) return;
    const i0 = Math.round((p.x - MAP.x0) / CELL) - SIDE / 2, j0 = Math.round((p.z - MAP.z0) / CELL) - SIDE / 2, until = performance.now() + 1.5;
    do {
      let best = 1e9, cx = 0, cz = 0, slot = -1, grass = 0, shrubs = 0;
      for (let j = j0; j < j0 + SIDE; j++) for (let i = i0; i < i0 + SIDE; i++) {
        const k = ((j % SIDE + SIDE) % SIDE) * SIDE + (i % SIDE + SIDE) % SIDE, d = (i - i0 - 4.5) ** 2 + (j - j0 - 4.5) ** 2;
        if (held[k] !== j * 4096 + i) { if (d < best) { best = d; cx = i; cz = j; slot = k; } }
        else { grass |= cover[0].userData.held[k]; shrubs |= cover[1].userData.held[k]; }
      }
      cover[0].visible = !!grass; cover[1].visible = !!shrubs;   // nothing to send when no land is in reach
      if (slot < 0) return;
      sow(cx, cz, slot); held[slot] = cz * 4096 + cx;
    } while (all || performance.now() < until);
  }

  refresh(new THREE.Vector3(), true); grow(eye, true);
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

  function update(t, camera) { foamUniforms.uTime.value = t; refresh(camera.position); grow(camera.position); }

  return { group, groundHeight, collide, update, lite, places: PLACES, houses, setLight: (x) => { foamUniforms.uLight.value = x; lampMat.opacity = 1 - ss(0.1, 0.45, x); } };
}
