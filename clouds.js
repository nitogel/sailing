import * as THREE from 'three';

// Raymarched cumulus / stratocumulus slab. Sky-dome mesh centred on the camera; fragment shader
// marches a thin slab (CLOUD_BASE..CLOUD_TOP) with procedural 3D fbm. No textures.

// ---- tuning constants ----
const CLOUD_BASE = 1300;      // m, slab bottom
const CLOUD_TOP = 2500;       // m, slab top
const DOME_RADIUS = 150000;   // m (inside Sky box half-extent 225000, far plane 2e6)
const WIND_MULT = 2.0;        // high wind vs surface speed
const NOISE_SCALE = 0.00028;  // 1/m, base cloud-shape frequency (~3.5 km cells)
const SIGMA = 0.014;          // 1/m, extinction at density 1
const STEPS = 28;             // primary steps (max 32); also exposed as uniform uSteps
const STEP_GROWTH = 1.04;     // step size growth per step (far samples coarser)
const MAX_SEG = 14000;        // m, max marched path length through slab for grazing rays
const SUN_INTENSITY = 2.4;    // linear radiance multiplier (ACES @ exposure 0.55)
const AMBIENT_TOP = [0.42, 0.54, 0.72];
const AMBIENT_BOT = [0.22, 0.25, 0.28];
const HAZE = 0.35;            // horizon haze strength, multiplied by fog density
const EVOLVE_SPEED = 6;       // m/s vertical noise slide (slow morphing)
const COV_LAG = 0.3;          // 1/s, coverage smoothing rate

const VERT = /* glsl */`
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */`
varying vec2 vNdc;
uniform mat4 uInvProj;
uniform mat3 uCamRot;
uniform vec3 uCamPos;
uniform float uLightN;
uniform float uLightLen;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbTop;
uniform vec3 uAmbBot;
uniform vec3 uFogColor;
uniform float uFogDens;
uniform vec2 uDrift;
uniform float uEvolve;
uniform float uThr;
uniform float uCov;
uniform float uBase;
uniform float uTop;
uniform float uSteps;

const int MAXSTEPS = 32;
const float NS = ${NOISE_SCALE.toFixed(6)};
const float SIGMA = ${SIGMA.toFixed(4)};
const float GROWTH = ${STEP_GROWTH.toFixed(3)};
const float MAXSEG = ${MAX_SEG.toFixed(1)};

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), f.x), f.y);
  float b = mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), f.x), f.y);
  return mix(a, b, f.z);
}

const vec3 OFS = vec3(17.1, 3.7, 9.2);

float fbm2(vec3 p) {
  float s = 0.5 * vnoise(p); p = p * 2.02 + OFS;
  s += 0.25 * vnoise(p);
  return s / 0.75;
}
float fbm3(vec3 p) {
  float s = 0.5 * vnoise(p); p = p * 2.02 + OFS;
  s += 0.25 * vnoise(p); p = p * 2.02 + OFS;
  s += 0.125 * vnoise(p);
  return s / 0.875;
}
float fbm4(vec3 p) {
  float s = 0.5 * vnoise(p); p = p * 2.02 + OFS;
  s += 0.25 * vnoise(p); p = p * 2.02 + OFS;
  s += 0.125 * vnoise(p); p = p * 2.02 + OFS;
  s += 0.0625 * vnoise(p);
  return s / 0.9375;
}

vec3 noiseCoord(vec3 P) {
  return vec3(P.x - uDrift.x, P.y + uEvolve, P.z - uDrift.y);
}

float heightProfile(float hf) {
  return smoothstep(0.0, 0.12, hf) * (1.0 - smoothstep(0.55, 1.0, hf));
}

float shapeDensity(float n, float prof) {
  float e = n - (1.0 - prof) * 0.45;
  return smoothstep(uThr, uThr + 0.2, e);
}

// cheap density for light march (2 octaves, no erosion)
float densLight(vec3 P) {
  float hf = (P.y - uBase) / (uTop - uBase);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  float prof = heightProfile(hf);
  return shapeDensity(fbm2(noiseCoord(P) * NS), prof);
}

// full density for view march; early-outs on empty space before the expensive octaves
float densView(vec3 P, out float hf) {
  hf = (P.y - uBase) / (uTop - uBase);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  float prof = heightProfile(hf);
  vec3 q = noiseCoord(P) * NS;
  float lo = fbm2(q);
  if (lo + 0.12 - (1.0 - prof) * 0.45 < uThr) return 0.0;
  return shapeDensity(fbm3(q), prof);   // simple soft puffs, no erosion pass
}

float lightOD(vec3 P) {
  float od = 0.0;
  float len = uLightLen;
  vec3 p = P;
  for (int i = 0; i < 5; i++) {
    if (float(i) >= uLightN) break;
    p += uSunDir * len;
    od += densLight(p) * len;
    len *= 2.0;
  }
  return od * SIGMA;
}

float hgPhase(float c, float g) {   // normalised so that isotropic = 1
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
}

void main() {
  vec4 vp = uInvProj * vec4(vNdc, 0.0, 1.0);
  vec3 dir = normalize(uCamRot * (vp.xyz / vp.w));
  if (dir.y <= 0.02) { gl_FragColor = vec4(0.0); return; }   // below horizon: no clouds
  float edge = smoothstep(0.02, 0.16, dir.y);

  vec3 ro = uCamPos;
  float t0 = max((uBase - ro.y) / dir.y, 0.0);
  float t1 = (uTop - ro.y) / dir.y;
  if (t1 <= t0) { gl_FragColor = vec4(0.0); return; }
  t1 = min(t1, t0 + MAXSEG);
  float seg = t1 - t0;

  float N = min(uSteps, float(MAXSTEPS));
  float dt = seg * (GROWTH - 1.0) / (pow(GROWTH, N) - 1.0);
  // interleaved gradient noise jitter
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = t0 + dt * jit;

  float cosT = dot(dir, uSunDir);
  float phase = mix(hgPhase(cosT, -0.2), hgPhase(cosT, 0.8), 0.3);
  phase = min(phase, 8.0);

  vec3 col = vec3(0.0);
  float T = 1.0;
  float ambK = mix(1.0, 0.7, uCov);

  for (int i = 0; i < MAXSTEPS; i++) {
    if (float(i) >= N || T < 0.03) break;
    vec3 P = ro + dir * t;
    float hf;
    float d = densView(P, hf);
    if (d > 0.003) {
      float od = lightOD(P);
      float powder = mix(1.0, 1.0 - exp(-d * 4.0), 0.7);
      vec3 sunL = uSunCol * (phase * exp(-od) + 0.3 * exp(-od * 0.2)) * powder;
      vec3 ambL = mix(uAmbBot, uAmbTop, hf) * ambK;
      vec3 S = sunL + ambL;
      float stepT = exp(-d * SIGMA * dt);
      col += T * (1.0 - stepT) * S;
      T *= stepT;
    }
    t += dt;
    dt *= GROWTH;
  }

  float a = clamp((1.0 - T) / 0.97, 0.0, 1.0);
  // horizon haze (premultiplied): blend toward fog colour with distance
  float h = (1.0 - exp(-t0 * uFogDens * ${HAZE.toFixed(3)})) * 0.85;
  col = col * (1.0 - h) + uFogColor * a * h;
  col *= edge;
  a *= edge;

  gl_FragColor = vec4(col, a);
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
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const SLOTS = {   // per-view quality (main.js trims steps on phones); reflections are wave-distorted so they get less
  main: { scale: 0.5, steps: 16, lightN: 2, lightLen: 120 },
  refl: { scale: 0.5, steps: 10, lightN: 1, lightLen: 300 },
};

export function createClouds(scene, sunDir) {
  const uniforms = {
    uSunDir: { value: sunDir.clone().normalize() },
    uSunCol: { value: new THREE.Vector3(1, 0.8, 0.6) },
    uAmbTop: { value: new THREE.Vector3(...AMBIENT_TOP) },
    uAmbBot: { value: new THREE.Vector3(...AMBIENT_BOT) },
    uFogColor: { value: new THREE.Vector3(0.55, 0.54, 0.48) },
    uFogDens: { value: 0.00035 },
    uDrift: { value: new THREE.Vector2() },
    uEvolve: { value: 0 },
    uThr: { value: 0.57 },
    uCov: { value: 0.3 },
    uBase: { value: CLOUD_BASE },
    uTop: { value: CLOUD_TOP },
    uSteps: { value: STEPS },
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
    compUniforms.tClouds.value = s.rt.texture;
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
    if (s.rt.width !== w || s.rt.height !== h) s.rt.setSize(w, h);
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
    renderer.setRenderTarget(s.rt);
    renderer.render(marchScene, marchCam);
    renderer.setRenderTarget(prevRT);
    renderer.autoClear = prevAuto;
    renderer.xr.enabled = xr;
  }

  // sun colour: warm near horizon -> whiter high up (sunDir is fixed, so compute once)
  const warm = new THREE.Vector3(1.0, 0.72, 0.45), white = new THREE.Vector3(1.0, 0.95, 0.88);
  const k = THREE.MathUtils.smoothstep(uniforms.uSunDir.value.y, 0.0, 0.5);
  uniforms.uSunCol.value.copy(warm).lerp(white, k).multiplyScalar(SUN_INTENSITY);

  let time = 0, cov = -1;
  const fogLin = new THREE.Color();

  function update(dt, camera, windDir, windSpeed, coverage) {
    time += dt;
    const target = THREE.MathUtils.clamp(coverage, 0, 1);
    cov = cov < 0 ? target : cov + (target - cov) * Math.min(1, dt * COV_LAG);
    uniforms.uCov.value = cov;
    uniforms.uThr.value = 0.72 - 0.5 * cov; // cov .3 -> .57 (scattered), .9 -> .27 (overcast)

    const sp = windSpeed * WIND_MULT;
    uniforms.uDrift.value.x += Math.sin(windDir) * sp * dt;
    uniforms.uDrift.value.y += -Math.cos(windDir) * sp * dt;
    uniforms.uEvolve.value = time * EVOLVE_SPEED;

    const fog = scene.fog;
    if (fog && fog.color) {
      fogLin.copy(fog.color);
      uniforms.uFogColor.value.set(fogLin.r, fogLin.g, fogLin.b);
      if (fog.density !== undefined) uniforms.uFogDens.value = fog.density;
    }
  }

  // day/night: light direction, colour (rgb x SUN_INTENSITY) and ambient scale (1 = day)
  function setSun(dir, r, g, b, amb) {
    uniforms.uSunDir.value.copy(dir).normalize();
    uniforms.uSunCol.value.set(r, g, b).multiplyScalar(SUN_INTENSITY);
    uniforms.uAmbTop.value.set(...AMBIENT_TOP).multiplyScalar(amb);
    uniforms.uAmbBot.value.set(...AMBIENT_BOT).multiplyScalar(amb);
  }

  return { mesh, update, prepare, uniforms, setSun };
}
