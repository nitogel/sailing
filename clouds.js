import * as THREE from 'three';

import { createPass, makePassMaterial } from './fft.js';
import { HAZE_GLSL, haze, wx } from './atmo.js';

// Volumetric cumulus slab + a thin cirrus sheet above it. The cloud shape comes from a tiling 3D Perlin-Worley volume (built on the
// GPU at load); a ray march at half resolution lights it (sun with multiple-scattering octaves, sky from above, sea from below).
// The main view is accumulated over frames: every frame marches with another jitter, and the history is found again by projecting
// the point where the ray enters the slab with the previous camera. So ~30 steps a frame look like several hundred.

// ---- tuning constants ----
const CLOUD_BASE = 1200;      // m, slab bottom
const CLOUD_TOP = 3000;       // m, slab top
const WIND_MULT = 2.0;        // high wind vs surface speed
const VOL = 128;              // texels, noise volume edge
const SHAPE = 6200;           // m per tile of the shape noise (4 cells a tile)
const DETAIL = 950;          // m per tile of the erosion noise
const WEATHER = 23000;        // m per tile of the coverage map
const SIGMA = 0.024;           // 1/m, extinction at density 1
const STEP_GROWTH = 1.035;    // step size growth per step (far samples coarser)
const MAX_SEG = 16000;        // m, max marched path length through slab for grazing rays
const SUN_INTENSITY = 3.0;    // linear radiance multiplier (ACES @ exposure 0.55)
const AMBIENT_TOP = [0.50, 0.66, 0.90];
const AMBIENT_BOT = [0.27, 0.32, 0.38];
const HAZE_LEN = 34000;       // m, clouds sink into the haze over this distance
const EVOLVE_SPEED = 3;       // m/s vertical noise slide (slow morphing)
const COV_LAG = 0.3;          // 1/s, coverage smoothing rate
const HISTORY = 0.93;         // weight of the accumulated image

// one z slice of the tiling noise volume. r: Perlin-Worley shape, g / b: Worley fbm (finer and finer), a: smooth Perlin fbm
const VOL_FRAG = /* glsl */`
varying vec2 vUv; uniform float uZ;
uvec3 pcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 h3(ivec3 c, int f, uint s) { ivec3 m = ((c % f) + f) % f; return vec3(pcg(uvec3(m) + s * 97u) & 0xffffu) / 65535.0; }
float worley(vec3 p, int f) { p *= float(f); ivec3 i = ivec3(floor(p)); vec3 q = fract(p); float d = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec3 o = ivec3(x, y, z); vec3 r = vec3(o) + h3(i + o, f, uint(f)) - q; d = min(d, dot(r, r)); }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0); }
float g1(ivec3 i, ivec3 o, vec3 q, int f) { return dot(h3(i + o, f, uint(f) + 31u) * 2.0 - 1.0, q - vec3(o)); }
float perlin(vec3 p, int f) { p *= float(f); ivec3 i = ivec3(floor(p)); vec3 q = fract(p), u = q * q * q * (q * (q * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(g1(i, ivec3(0,0,0), q, f), g1(i, ivec3(1,0,0), q, f), u.x), mix(g1(i, ivec3(0,1,0), q, f), g1(i, ivec3(1,1,0), q, f), u.x), u.y),
             mix(mix(g1(i, ivec3(0,0,1), q, f), g1(i, ivec3(1,0,1), q, f), u.x), mix(g1(i, ivec3(0,1,1), q, f), g1(i, ivec3(1,1,1), q, f), u.x), u.y), u.z); }
float wf(vec3 p, int f) { return worley(p, f) * 0.625 + worley(p, f * 2) * 0.25 + worley(p, f * 4) * 0.125; }
void main() {
  vec3 p = vec3(vUv, uZ);
  float pf = 0.0, a = 0.55; int f = 4; for (int i = 0; i < 5; i++) { pf += a * perlin(p, f); a *= 0.5; f *= 2; }
  pf = clamp(pf * 0.9 + 0.5, 0.0, 1.0);
  float w = wf(p, 4), lo = clamp(perlin(p, 3) * 0.75 + perlin(p, 7) * 0.4 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(clamp(w + pf * (1.0 - w), 0.0, 1.0), wf(p, 6), wf(p, 12), lo);
}`;

const VERT = /* glsl */`
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */`
precision highp sampler3D;
varying vec2 vNdc;
uniform sampler3D uVol;
uniform mat4 uInvProj;
uniform mat3 uCamRot;
uniform vec3 uCamPos, uSunDir, uSunCol, uAmbTop, uAmbBot, uFogColor, uHazeSun, uHazeGlow;
uniform float uLightN, uLightLen, uEvolve, uCov, uBase, uTop, uSteps, uFrame;
uniform vec4 uFlash;   // lightning: x, z, strength
uniform vec2 uDrift;
const int MAXSTEPS = 72;
const float SIGMA = ${SIGMA.toFixed(4)};
const float GROWTH = ${STEP_GROWTH.toFixed(3)};
${HAZE_GLSL}
float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }

// how much cloud there is over a spot: a few-km pattern broken by a wider one, so there are groups, gaps and lone puffs
float weather(vec2 p) {
  float w = texture(uVol, vec3(p / ${WEATHER.toFixed(1)}, 0.37)).a * 0.6 + texture(uVol, vec3(p.yx / ${(WEATHER * 0.37).toFixed(1)}, 0.71)).a * 0.4;
  return smoothstep(0.82 - uCov * 0.72, 1.1 - uCov * 0.62, w + 0.12);
}
float squall(vec2 p) {   // the dark heads over the squall cells (their place is in world space, they don't drift with the map)
  if (uCell[0].w + uCell[1].w + uCell[2].w + uCell[3].w <= 0.0) return 0.0;
  float m = 0.0; bool ragged = false;
  for (int i = 0; i < 4; i++) if (uCell[i].w > 0.0 && distance(p, uCell[i].xy) < 3.0 * uCell[i].z) {
    if (!ragged) { ragged = true; vec3 n = texture(uVol, vec3(p / 3100.0, 0.23)).rga, k = texture(uVol, vec3(p.yx / 1100.0, 0.61)).rga; p += (n.xz - 0.55) * 900.0 + (k.xz - 0.55) * 450.0; }   // lumpy outline, not a saucer
    m = max(m, uCell[i].w * smoothstep(2.0, 0.4, distance(p, uCell[i].xy) / uCell[i].z));
  }
  return m;
}
float dens(vec3 P, float hf, bool fine, float dist) {
  vec3 q = vec3(P.x - uDrift.x, P.y + uEvolve, P.z - uDrift.y);
  float sq = squall(P.xz), w = max(weather(q.xz), sq);
  if (w <= 0.01) return 0.0;
  float top = mix(0.22, 1.0, w);                                               // big clouds tower, small ones stay flat
  float prof = smoothstep(0.0, 0.07, hf) * (1.0 - smoothstep(top * 0.35, top, hf));   // flat base, rounded top
  // the density must run out together with the coverage: cutting it off at w = 0 left vertical walls on small clouds
  float d = remap(texture(uVol, q / ${SHAPE.toFixed(1)}).r, 1.0 - 0.62 * prof * (0.45 + 0.55 * w) * smoothstep(0.01, 0.3, w) - 0.2 * sq * prof, 1.0);   // a squall head is solid
  if (d <= 0.0) return 0.0;
  if (fine) {
    vec4 n = texture(uVol, q / ${DETAIL.toFixed(1)});
    float e = mix(n.g, n.b, 0.4);
    e = mix(1.0 - e, e, clamp(hf * 6.0, 0.0, 1.0));                             // wisps under the base, cauliflower above
    d = remap(d, (1.0 - e) * 0.72 * (1.0 - smoothstep(18000.0, 40000.0, dist)), 1.0);
  }
  return d * mix(1.0, 2.2, hf);
}
float lightOD(vec3 P) {
  float od = 0.0, len = uLightLen; vec3 p = P;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= uLightN) break;
    p += uSunDir * len; float hf = (p.y - uBase) / (uTop - uBase);
    if (hf >= 1.0 || hf <= 0.0) break;
    od += dens(p, hf, false, 0.0) * len; len *= 1.7;
  }
  return od * SIGMA;
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }   // isotropic = 1

void main() {
  vec4 vp = uInvProj * vec4(vNdc, 0.0, 1.0);
  vec3 dir = normalize(uCamRot * (vp.xyz / vp.w));
  if (dir.y <= 0.012) { gl_FragColor = vec4(0.0); return; }
  float edge = smoothstep(0.012, 0.07, dir.y);
  vec3 ro = uCamPos, hz = hazeCol(uFogColor, dir, uHazeSun, uHazeGlow);
  float t0 = max((uBase - ro.y) / dir.y, 0.0), t1 = min((uTop - ro.y) / dir.y, t0 + ${MAX_SEG.toFixed(1)});
  float N = uSteps, dt = (t1 - t0) * (GROWTH - 1.0) / (pow(GROWTH, N) - 1.0);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.61803399);
  float c = dot(dir, uSunDir), T = 1.0, td = 0.0, dt0 = dt, t = t0 + dt * jit, inside = 0.0;
  vec3 col = vec3(0.0);
  // the phase function and the extinction soften with each scattering order (Wrenninge): silver rims, yet no black undersides
  float p0 = min(mix(hg(c, -0.15), hg(c, 0.78), 0.4), 7.0), p1 = mix(hg(c, -0.1), hg(c, 0.4), 0.4);
  for (int i = 0; i < MAXSTEPS; i++) {
    if (t > t1 || T < 0.02) break;
    vec3 P = ro + dir * t; float hf = (P.y - uBase) / (uTop - uBase);
    float d = hf > 0.0 && hf < 1.0 ? dens(P, hf, true, t) : 0.0;
    dt = dt0 + (t - t0) * (GROWTH - 1.0);
    if (d > 0.002) {
      if (inside < 0.5) { inside = 4.0; t -= dt * 0.75; continue; }   // walked into a cloud: step back and take quarter steps, the rim is where the light is
      dt *= 0.25; inside = 4.0;
      float od = lightOD(P), k = 1.0 - exp(-d * SIGMA * 260.0);
      vec3 S = uSunCol * (0.55 * p0 * exp(-od) + 0.5 * p1 * exp(-od * 0.3) + 0.34 * exp(-od * 0.07)) * mix(0.6, 1.0, k)
             + mix(uAmbBot, uAmbTop, sqrt(hf)) * mix(1.0, 0.72, uCov);
      S *= 1.0 - (0.75 - 0.3 * uCov) * squall(P.xz) * (1.0 - 0.6 * hf);   // less under an overcast: it read as a hole
      if (uFlash.z > 0.0) { vec2 fl = P.xz - uFlash.xy; S += vec3(1.3, 1.5, 2.2) * uFlash.z * exp(-dot(fl, fl) / 4.0e6); }
      float s = exp(-d * SIGMA * dt);
      col += T * (1.0 - s) * S; td += T * (1.0 - s) * t; T *= s;
    } else if (inside > 0.5) { inside -= 1.0; dt *= 0.25; }
    t += dt;
  }
  float a = clamp((1.0 - T) / 0.98, 0.0, 1.0);
  float h = 1.0 - exp(-(a > 0.001 ? td / max(1.0 - T, 1e-3) : t0) / ${HAZE_LEN.toFixed(1)});
  col = mix(col, hz * a, h);
  // cirrus: a combed sheet of ice at 8 km, only seen through the gaps
  if (T > 0.02) {
    vec2 q = (ro.xz + dir.xz * (8000.0 - ro.y) / dir.y - uDrift * 1.6) / 30000.0; q = mat2(0.8, 0.6, -0.6, 0.8) * q;
    float w = texture(uVol, vec3(q.x * 0.5, q.y * 1.1, 0.13)).a, f = texture(uVol, vec3(q.x * 0.9 + w * 0.35, q.y * 4.5, 0.55)).a, g = texture(uVol, vec3(q.x * 3.0 + f * 0.3, q.y * 15.0, 0.8)).a;
    float ci = smoothstep(0.5, 1.0, w * 0.6 + f * 0.3 + g * 0.25) * 0.4 * smoothstep(0.05, 0.3, dir.y);
    col += T * ci * (uSunCol * (0.24 + 0.05 * p0) + uAmbTop * 0.35); a = 1.0 - (1.0 - a) * (1.0 - ci);
  }
  col = mix(col, hz * a, mistF(ro, dir, 2.0e4));
  gl_FragColor = vec4(col, a) * edge;
}`;

// temporal accumulation: history looked up where last frame's camera saw this piece of the slab
const ACC_FRAG = /* glsl */`
varying vec2 vUv;
uniform sampler2D tCur, tPrev; uniform vec2 uTexel; uniform mat4 uInvProj, uPrevVP; uniform mat3 uCamRot; uniform vec3 uCamPos; uniform float uBase, uK;
void main() {
  vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, 0.0, 1.0); vec3 dir = normalize(uCamRot * (vp.xyz / vp.w));
  vec4 cur = texture2D(tCur, vUv);
  vec4 p = uPrevVP * vec4(uCamPos + dir * max((uBase - uCamPos.y) / max(dir.y, 0.012), 100.0), 1.0); vec2 uv = p.xy / p.w * 0.5 + 0.5;
  if (uK <= 0.0 || p.w <= 0.0 || any(greaterThan(abs(uv - 0.5), vec2(0.5)))) {   // new on screen: a spatial blur stands in for the history
    vec4 s = vec4(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture2D(tCur, vUv + vec2(x, y) * uTexel);
    gl_FragColor = s / 9.0; return;
  }
  gl_FragColor = mix(cur, texture2D(tPrev, uv), uK);
}`;

const COMP_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);   // z = w: far plane, so opaque geometry occludes
}`;

const COMP_FRAG = /* glsl */`
varying vec2 vUv;
uniform sampler2D tClouds;
uniform vec2 uTexel;
void main() {
  vec2 o = uTexel * 0.5;   // 4 bilinear taps at half-texel offsets = 3x3 tent
  vec4 c = 0.25 * (texture2D(tClouds, vUv + vec2( o.x,  o.y)) + texture2D(tClouds, vUv + vec2(-o.x,  o.y))
                 + texture2D(tClouds, vUv + vec2( o.x, -o.y)) + texture2D(tClouds, vUv + vec2(-o.x, -o.y)));
  gl_FragColor = c;
  // straight to the screen (phones) these two are curves: on premultiplied colour they would light up every soft edge
  float a = max(gl_FragColor.a, 1e-3); gl_FragColor.rgb /= a;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
}`;

export const SLOTS = {   // per-view quality (main.js trims steps on phones); reflections are wave-distorted so they get less
  main: { scale: 0.5, steps: 26, lightN: 5, lightLen: 60 },
  refl: { scale: 0.5, steps: 12, lightN: 2, lightLen: 180 },
};

export function createClouds(scene, sunDir) {
  const uniforms = {
    uSunDir: { value: sunDir.clone().normalize() },
    uSunCol: { value: new THREE.Vector3(1, 0.8, 0.6) },
    uAmbTop: { value: new THREE.Vector3(...AMBIENT_TOP) },
    uAmbBot: { value: new THREE.Vector3(...AMBIENT_BOT) },
    uFogColor: { value: new THREE.Vector3(0.55, 0.54, 0.48) },
    uHazeSun: { value: haze.sun }, uHazeGlow: { value: haze.glow }, ...wx, uFlash: { value: new THREE.Vector4() },
    uVol: { value: null }, uFrame: { value: 0 },
    uDrift: { value: new THREE.Vector2() },
    uEvolve: { value: 0 },
    uCov: { value: 0.3 },
    uBase: { value: CLOUD_BASE },
    uTop: { value: CLOUD_TOP },
    uSteps: { value: 32 },
  };
  uniforms.uInvProj = { value: new THREE.Matrix4() };
  uniforms.uCamRot = { value: new THREE.Matrix3() };
  uniforms.uCamPos = { value: new THREE.Vector3() };
  uniforms.uLightN = { value: 5 };
  uniforms.uLightLen = { value: 50 };

  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

  // off-screen raymarch pass
  const marchMat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, fragmentShader: FRAG,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
  const marchMesh = new THREE.Mesh(tri, marchMat);
  marchMesh.frustumCulled = false;
  const marchScene = new THREE.Scene();
  marchScene.add(marchMesh);
  const marchCam = new THREE.Camera();

  // noise volume, one draw per slice (first prepare())
  let vol = null;
  function buildVolume(renderer) {
    vol = new THREE.WebGL3DRenderTarget(VOL, VOL, VOL, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const tx = vol.texture; tx.wrapS = tx.wrapT = tx.wrapR = THREE.RepeatWrapping; tx.generateMipmaps = false;
    tx.minFilter = tx.magFilter = THREE.LinearFilter;   // three ignores the options above for 3D targets and samples Nearest: square edges and vertical comb slabs in the clouds
    const m = makePassMaterial(VOL_FRAG, { uZ: { value: 0 } }), mesh = new THREE.Mesh(tri, m), sc = new THREE.Scene(); mesh.frustumCulled = false; sc.add(mesh);
    for (let z = 0; z < VOL; z++) { m.uniforms.uZ.value = (z + 0.5) / VOL; renderer.setRenderTarget(vol, z); renderer.render(sc, marchCam); }
    m.dispose(); uniforms.uVol.value = tx;
  }
  const accU = { tCur: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uInvProj: uniforms.uInvProj, uPrevVP: { value: new THREE.Matrix4() },
    uCamRot: uniforms.uCamRot, uCamPos: uniforms.uCamPos, uBase: uniforms.uBase, uK: { value: 0 } };
  const accMat = makePassMaterial(ACC_FRAG, accU), prevVP = new THREE.Matrix4(); let accPass = null, hist = null;

  const slots = {};
  for (const k in SLOTS) {
    slots[k] = {
      cam: null,
      rt: new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthBuffer: false, generateMipmaps: false,
      }),
    };
  }

  // in-scene composite: fullscreen triangle at the far plane, samples the slot RT matching the camera being rendered
  const compUniforms = { tClouds: { value: slots.main.rt.texture }, uTexel: { value: new THREE.Vector2(1, 1) } };
  const material = new THREE.ShaderMaterial({
    uniforms: compUniforms, vertexShader: COMP_VERT, fragmentShader: COMP_FRAG,
    side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true,
    depthWrite: false, depthTest: true,
  });
  const mesh = new THREE.Mesh(tri, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10; // after opaque (Sky/ocean/yacht), before other transparents
  mesh.onBeforeRender = (renderer, scene_, cam) => {
    const s = slots.refl.cam === cam ? slots.refl : slots.main;
    compUniforms.tClouds.value = s.tex ?? s.rt.texture;
    compUniforms.uTexel.value.set(1 / s.rt.width, 1 / s.rt.height);
  };
  scene.add(mesh);

  const _sz = new THREE.Vector2();

  // Render the cloud raymarch for `camera` into the slot's RT. Call after update() and after the camera moved,
  // before the render that contains the composite mesh. sizeSrc: optional {width,height} (reflection RT) to size 'refl'.
  function prepare(renderer, camera, slot, sizeSrc) {
    const cfg = SLOTS[slot], s = slots[slot];
    if (sizeSrc) _sz.set(sizeSrc.width, sizeSrc.height); else { renderer.getDrawingBufferSize(_sz); if (slot === 'refl') _sz.multiplyScalar(0.5); }
    const w = Math.max(8, Math.round(_sz.x * cfg.scale)), h = Math.max(8, Math.round(_sz.y * cfg.scale));
    if (s.rt.width !== w || s.rt.height !== h) { s.rt.setSize(w, h); if (slot === 'main') { hist?.forEach((r) => r.dispose()); hist = null; } }
    s.cam = camera;

    camera.updateMatrixWorld();
    uniforms.uInvProj.value.copy(camera.projectionMatrix).invert();
    uniforms.uCamRot.value.setFromMatrix4(camera.matrixWorld);
    uniforms.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    uniforms.uSteps.value = cfg.steps;
    uniforms.uLightN.value = cfg.lightN;
    uniforms.uLightLen.value = cfg.lightLen;

    const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.autoClear = false;   // the triangle writes every texel (blending off)
    if (!vol) buildVolume(renderer);
    uniforms.uFrame.value = slot === 'main' ? (uniforms.uFrame.value + 1) % 1024 : uniforms.uFrame.value;
    marchMat.uniformsNeedUpdate = true;
    renderer.setRenderTarget(s.rt);
    renderer.render(marchScene, marchCam);
    if (slot === 'main') {   // blend into the history, then swap: s.rt always holds the image to show
      accPass ??= createPass(renderer); accU.uK.value = hist ? (uniforms.uFlash.value.z > 0.03 ? 0.5 : HISTORY) : 0; hist ??= [s.rt.clone(), s.rt.clone()];   // lightning must not be averaged away
      accU.tCur.value = s.rt.texture; accU.tPrev.value = hist[0].texture; accU.uTexel.value.set(1 / w, 1 / h); accU.uPrevVP.value.copy(prevVP);
      accPass(accMat, hist[1]); hist.reverse(); s.tex = hist[0].texture;
      prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    }
    renderer.setRenderTarget(prevRT);
    renderer.autoClear = prevAuto;
    renderer.xr.enabled = xr;
  }

  let time = 0, cov = -1;
  const fogLin = new THREE.Color();

  function update(dt, camera, windDir, windSpeed, coverage) {
    time += dt;
    const target = THREE.MathUtils.clamp(Math.max(coverage, api.over * 0.95), 0, 1);
    cov = cov < 0 ? target : cov + (target - cov) * Math.min(1, dt * COV_LAG);
    uniforms.uCov.value = cov;

    const sp = windSpeed * WIND_MULT;
    uniforms.uDrift.value.x += Math.sin(windDir) * sp * dt;
    uniforms.uDrift.value.y += -Math.cos(windDir) * sp * dt;
    uniforms.uEvolve.value = time * EVOLVE_SPEED;

    const fog = scene.fog;
    if (fog && fog.color) {
      fogLin.copy(fog.color);
      uniforms.uFogColor.value.set(fogLin.r, fogLin.g, fogLin.b);
    }
  }

  // day/night: light direction, colour (rgb x SUN_INTENSITY) and ambient scale (1 = day)
  function setSun(dir, r, g, b, amb) {
    uniforms.uSunDir.value.copy(dir).normalize();
    uniforms.uSunCol.value.set(r, g, b).multiplyScalar(SUN_INTENSITY);
    uniforms.uAmbTop.value.set(...AMBIENT_TOP).multiplyScalar(amb);
    uniforms.uAmbBot.value.set(...AMBIENT_BOT).multiplyScalar(amb);
  }

  const api = { mesh, update, prepare, uniforms, setSun, over: 0 };   // over: overcast 0..1 from the weather
  return api;
}
