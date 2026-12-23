import * as THREE from 'three';
import { CALM, calmAt } from './marina.js';
import { BAY } from './anchorage.js';
import { shelter, PEAK, STEEP } from './lee.js';
import { HAZE_GLSL, SHADOW_GLSL, haze, seaShadow, wx } from './atmo.js';
import { SEA_WX_GLSL } from './weather.js';
import { createFFT, createPass, makePassMaterial, FFT_N } from './fft.js';

// Gerstner ocean (+ optional GPU FFT detail, planar/env reflections, persistent foam).
// CPU (getHeight/getNormal/getVelocity) and the vertex shader use the same Gerstner wave table
// (uWave/uPhase uniforms are filled from the arrays below), same math. The FFT cascades (fft.js) are
// GPU-only short-wave detail on top: ponytail: not in getHeight (they are < 10 m long, <= ~22% of Hs).
//
// Wave i: dir d=(dx,dz), wavenumber k, amplitude A (horizontal amp == vertical amp, i.e. Q=1;
// loop-free because sum(k*A) is capped < 0.8), phase theta = k d.p - phase_i.
//   D = ( sum d.x A cos, sum A sin, sum d.z A cos )

const NW = 8;
const G = 9.81;
const BASE_LAMBDA = [62, 38, 24, 15, 10, 6.5, 5, 4];
const SPREAD = [0, 0.25, -0.3, 0.55, -0.6, 0.9, -1.0, 0.4]; // rad offset from wind dir
const PHI = [0.0, 1.7, 3.1, 4.4, 0.9, 2.6, 5.3, 3.9];
// ---- sea-state tuning knobs (Beaufort) ----
const KN = 0.5144;                                   // m/s per knot
// [wind kn, Beaufort force, Hs m] at the middle of each force's range; smoothstep-interpolated.
const BFT_TABLE = [[0, 0, 0], [2, 1, 0.1], [5, 2, 0.2], [8.5, 3, 0.6], [13.5, 4, 1.0], [19, 5, 2.0], [24.5, 6, 3.0],
  [30.5, 7, 4.0], [37, 8, 5.5], [44, 9, 7.0], [52, 10, 9.5], [60, 11, 12], [68, 12, 14]];
// [Bft, breaking-score threshold] (lower = more foam; 2 = never). Tuned so the white area roughly follows the observed
// whitecap fraction (Monahan: W ~ U^3.4, well under 1% at Bft 4, a few % at 6, ~10% at 8) instead of covering every crest.
// Not monotonic: above Bft 7 the Gerstner set itself gets steeper and the foam lives longer, which already adds plenty.
const FOAM_THR_PTS = [[2.5, 2], [3, 0.46], [4, 0.34], [5, 0.26], [6, 0.215], [7, 0.23], [8, 0.30], [9, 0.33], [10, 0.37]];
const LAMBDA_PEAK_MIN = 3, LAMBDA_PEAK_MAX = 150;    // m, clamp on PM peak wavelength
const CHOP_KEEP = 0.75;                              // 0..1: how much the short waves stay short as the sea grows
const KA_EACH = [0.13, 0.26];                        // per-wave steepness cap, calm -> Bft 10 (sharper crests)
const KA_SUM = [0.78, 0.95];                         // total cap, must stay < 1 or the surface loops
// smoothstep interpolation of table column `c` (or [x,y] pairs when c is 1) at x (column 0)
const interp = (pts, x, c = 1) => {
  if (x <= pts[0][0]) return pts[0][c];
  for (let i = 1; i < pts.length; i++) if (x < pts[i][0]) {
    let t = (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); t = t * t * (3 - 2 * t);
    return pts[i - 1][c] + (pts[i][c] - pts[i - 1][c]) * t;
  }
  return pts[pts.length - 1][c];
};
const ITER = 8; // fixed-point iterations for the inverse horizontal displacement

const MESH_HALF = 1000;     // 2000 m plane
const SEGMENTS = 384;
const CENTER_W = 0.3;       // radial warp: x = R*(CENTER_W*u + (1-CENTER_W)*u^3), dense in the centre
const SNAP = MESH_HALF * CENTER_W * (2 / SEGMENTS); // centre grid step (~1.56 m)

// ---- wake tuning knobs ----
const NT = 64;               // trail samples (uniform array size)
const WAKE_DT = 0.4;         // s between samples -> trail covers NT*WAKE_DT ~ 26 s (~95 m at hull speed)
const WAKE_BOW = 4.0;        // m ahead of the sample point where the Kelvin rings are emitted (default, sloop; see setBoat)
const WAKE_STERN = 4.5;      // m behind the sample point where the turbulent strip starts (default, sloop; see setBoat)
const WAKE_AMP = 0.26;       // m, ring amplitude at hull speed (3.7 m/s)
const WAKE_GAIN = 0.4;       // overall ring weight (overlap-normalised)
const WAKE_FOAM_T = 24.0;    // s, e-folding age of the wake (its freshness: 1 at the transom)
const WAKE_FOAM_FROM = 0.08; // freshness below which the wake has no white foam left, only aerated water
const WAKE_SPREAD = 0.55;    // 1/s, turbulent spreading of the wake strip in the foam buffer (~5 m wide after 15 s)
const FOAM_AERATE = 0.3;     // how far the body colour of bubbly water (wake, spent whitecap) goes to pale green
const WAKE_SLICK = 0.6;      // how much of the short-wave slope the wake flattens (the smooth ribbon astern)

// ---- reflection / lighting tuning knobs ----
// render-target sizes relative to the drawing buffer; main.js lowers them on phones (battery / heat)
export const QUALITY = { refl: 0.5, depth: 0.5 };
const REFL_CLIP_BIAS = 0.003;// oblique near-plane bias
const REFL_NEAR = 3.0;       // m, first guess of the reflected ray's length (hull, pier); the mirrored scene's depth then gives the real one
const REFL_FAR_BLUR = 40;    // mips of blur per unit of unresolved far-field GGX alpha: distant mirror images smear away in a seaway
const ENV_CLAMP = 2.5;       // max radiance taken from the env map (the Sky sun disc is ~1e3; the sun is analytic GGX)
const PLANAR_CLAMP = 6.0;    // max radiance taken from the planar reflection
const SUN_I = 2.2;           // GGX sun radiance scale
const A2_MIN = 8e-5;         // min GGX alpha^2 (~ sun angular size; glassy sea gives a tiny sharp glint)
const ROUGH_DERIV = 0.08;    // alpha^2 added per (screen-space slope derivative)^2: kills aliasing
const COX_MUNK = 0.7;        // scale of the unresolved far-field slope variance, 0.5*(0.003+0.00512*U)*COX_MUNK
const SSS_GAIN = 2.5;        // Atlas-style crest subsurface scattering
const REFL_K = 0.7;          // overall strength of the sky/planar reflection (1 = physical Fresnel; lower = less mirror-like)
const THIN_L = 0.35;         // m of view-ray path through water for 1/e transmittance: thin water over the hull/shore is see-through
// ---- foam accumulation knobs ----
const FOAM_RES = 512;        // texels
const FOAM_SIZE = 400;       // m covered around the camera (0.78 m / texel)
const FOAM_DRIFT = 0.03;     // foam drifts with the wind at this fraction of the wind speed
const FOAM_TAU = [2.5, 5.0, 7.0];  // s e-folding decay: calm (<= Bft 3), Bft 6, Bft 8+ (smoothstep blended)

const DEPTH_LAYER = 30;       // camera layer used only by the thin-water depth prepass

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---- shared GLSL ----
const CASC_GLSL = /* glsl */`
vec2 cascUV(vec4 c, vec2 p) { // world xz -> cascade uv (rotated, per-cascade offset)
  return vec2(c.y * p.x - c.z * p.y, c.z * p.x + c.y * p.y) / c.x + vec2(fract(c.w * 0.7548776662), fract(c.w * 0.5698402909));
}`;

const CALM_GLSL = `float calmF(vec2 p) { vec2 q = abs(p - vec2(${CALM.cx.toFixed(2)}, ${CALM.cz.toFixed(2)})) - vec2(${CALM.hx.toFixed(2)}, ${CALM.hz.toFixed(2)});
  return mix(${CALM.min.toFixed(3)}, 1.0, smoothstep(0.0, ${CALM.feather.toFixed(2)}, max(q.x, q.y)))
    * mix(${BAY.calm.toFixed(3)}, 1.0, smoothstep(${BAY.R.toFixed(1)}, ${(BAY.R + BAY.feather).toFixed(1)}, distance(p, vec2(${BAY.x.toFixed(1)}, ${BAY.z.toFixed(1)})))); }   // harbour (marina.js) and bay (anchorage.js) calm zones`;
// sheltered water behind the land (lee.js): looked up per vertex and handed on as vLee, the fragment shader has no texture unit to spare
const LEE_GLSL = `uniform sampler2D uLee; uniform vec4 uLeeB; float leeF(vec2 p) { return textureLod(uLee, (p - uLeeB.xy) / uLeeB.zw, 0.0).r; }`;
// the eight waves as they are here: gA = their amplitudes (shelter in lee.js). r = leeF, h = share of the height
const SEA_GLSL = `float gA[${NW}];
void seaHere(float r, float h) {
  float kp = uWave[0].z, kl = min(kp * pow(max(r, 0.001), -${PEAK}), uWave[${NW - 1}].z), cut = 0.625 * max(kl * kl - kp * kp, 0.0), e0 = 0.0, e = 1e-12, s = 1e-6;
  for (int i = 0; i < ${NW}; i++) { vec4 w = uWave[i]; float a = w.w * exp(-cut / (w.z * w.z)); gA[i] = a; e0 += w.w * w.w; e += a * a; s += a * w.z; }
  float c = min(h * sqrt(e0 / e), ${STEEP} / s);
  for (int i = 0; i < ${NW}; i++) gA[i] *= c;
}`;

const VERT = /* glsl */`
#define NW ${NW}
#define NT ${NT}
uniform vec4 uWave[NW];   // dx, dz, k, A
uniform float uPhase[NW];
uniform vec4 uWakeP[NT];  // x, z, heading, speed
uniform float uWakeT[NT]; // sample time
uniform vec3 uWakeLen;    // boat: bow emitter ahead (m), stern strip behind (m), wake width scale
uniform vec3 uWakeB;      // xz centre and radius of the circle the trail can reach
uniform float uTime;
varying vec3 vWake;       // x: stern strip foam, y: bow-wave foam, z: wake wave height (m)
varying vec3 vWorld;
varying vec3 vNrm;
varying float vDet;
varying float vH, vLee;
float gridStep(float x) { // local mesh spacing (m) at distance |x| from the mesh centre: invert the radial warp (Newton)
  float u = clamp(abs(x) / ${MESH_HALF.toFixed(1)}, 0.0, 1.0);
  float t = u;
  for (int i = 0; i < 3; i++) t -= (${CENTER_W} * t + ${(1 - CENTER_W).toFixed(2)} * t * t * t - u) / (${CENTER_W} + ${(3 * (1 - CENTER_W)).toFixed(2)} * t * t);
  return ${(MESH_HALF * 2 / SEGMENTS).toFixed(5)} * (${CENTER_W} + ${(3 * (1 - CENTER_W)).toFixed(2)} * t * t);
}
#ifdef USE_FFT
uniform sampler2D uD0;    // (Dx, h, Dz, 1-detJ) per cascade
uniform sampler2D uD1;
uniform sampler2D uD2;
uniform vec4 uCasc[3];
${CASC_GLSL}
vec4 cascD(sampler2D tx, vec4 c, vec2 p, float sp) { // mip chosen so the texel footprint ~ mesh spacing (no aliasing)
  float lod = clamp(log2(sp * ${FFT_N}.0 / c.x) + 0.3, 0.0, 7.0);
  vec4 t = textureLod(tx, cascUV(c, p), lod);
  return vec4(c.y * t.x + c.z * t.z, t.y, c.y * t.z - c.z * t.x, t.w); // rotate displacement back to world
}
#endif
${CALM_GLSL}
${LEE_GLSL}
${SEA_GLSL}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;
  vec3 d = vec3(0.0);
  vec2 nxz = vec2(0.0);
  float ny = 1.0, jxx = 1.0, jzz = 1.0, jxz = 0.0;
  vLee = leeF(p);
  float mar = calmF(p), edge = 1.0 - smoothstep(650.0, 1000.0, max(abs(position.x), abs(position.z)));   // the grid gets too coarse out there: waves would alias into streaks, roughness stands in for them
  float sp = max(gridStep(position.x), gridStep(position.z));
  seaHere(vLee, min(mar, vLee) * edge);
  for (int i = 0; i < NW; i++) {
    vec4 w = uWave[i];
    w.w = gA[i] * smoothstep(1.6, 2.4, 6.2832 / (w.z * sp));   // under two vertices to a wave there is nothing to draw
    float th = w.z * dot(w.xy, p) - uPhase[i];
    float s = sin(th), c = cos(th);
    float kA = w.z * w.w;
    d.xz += w.xy * (w.w * c);
    d.y += w.w * s;
    nxz -= w.xy * (kA * c);
    ny -= kA * s;
    jxx -= w.x * w.x * kA * s;
    jzz -= w.y * w.y * kA * s;
    jxz -= w.x * w.y * kA * s;
  }
  float compF = 0.0;
#ifdef USE_FFT
  float cF = min(mar, sqrt(vLee)) * edge;   // ripples need little room to grow
  vec4 f0 = cascD(uD0, uCasc[0], p, sp);
  vec4 f1 = cascD(uD1, uCasc[1], p, sp);
  vec4 f2 = cascD(uD2, uCasc[2], p, sp);
  d += (f0.xyz + f1.xyz + f2.xyz) * cF;
  compF = (f0.w + f1.w + f2.w) * cF;
#endif
  // ---- yacht wake: each trail sample emits a ring (radius = 0.333*U*age -> ~19.5 deg wedge envelope)
  float wh = 0.0, strip = 0.0, bowF = 0.0;
  vec2 wg = vec2(0.0), wb = p - uWakeB.xy;
  if (dot(wb, wb) < uWakeB.z * uWakeB.z)   // ~97% of the vertices are nowhere near the wake: skip the 64-sample loop there
  for (int i = 0; i < NT; i++) {
    vec4 s = uWakeP[i];
    float U = s.w;
    float a = uTime - uWakeT[i];
    if (U < 0.5 || a < 0.0 || a > ${(NT * WAKE_DT + 1).toFixed(1)}) continue;
    vec2 f = vec2(sin(s.z), -cos(s.z));
    // turbulent strip behind the stern
    vec2 q0 = p - (s.xy - f * uWakeLen.y);
    float w0 = (1.0 + 0.12 * a) * uWakeLen.z;
    strip = max(strip, exp(-dot(q0, q0) / (w0 * w0)) * exp(-a / ${WAKE_FOAM_T.toFixed(1)}) * smoothstep(0.5, 3.0, U));
    // Kelvin rings from the bow
    vec2 dd = p - (s.xy + f * uWakeLen.x);
    float r = length(dd) + 0.001;
    float cf = dot(dd, f) / r;
    float lam = max(6.2832 * U * U / 9.81, 3.0);
    float k = 6.2832 / lam;
    float sig = 0.4 * lam;
    float R = 0.333 * U * a;
    float qq = (r - R) / sig;
    float uu = U / 3.7;
    float wgt = ${WAKE_GAIN.toFixed(2)} * 0.333 * U * ${WAKE_DT.toFixed(2)} / sig   // overlap normalisation
              * smoothstep(0.35, -0.1, cf) * exp(-qq * qq) * exp(-a / 12.0) * inversesqrt(1.0 + R / 8.0);
    float A = ${WAKE_AMP.toFixed(2)} * min(uu * uu, 1.4) * wgt;
    float ph = k * (r - R);
    wh += A * sin(ph);
    wg += (dd / r) * A * (k * cos(ph) - 2.0 * qq / sig * sin(ph));
    bowF += wgt * smoothstep(1.2, 3.5, U) * exp(-a / 7.0);
  }
  float flt = 1.0 - 0.6 * strip;
  d *= flt;
  d.y += wh;
  nxz = nxz * flt - wg;
  vWake = vec3(strip, clamp(bowF * 1.5, 0.0, 1.0), wh);
  wp.xyz += d;
  vWorld = wp.xyz;
  vNrm = vec3(nxz.x, ny, nxz.y);
  vDet = jxx * jzz - jxz * jxz - compF; // compression adds (1 - det) of the FFT field
  vH = d.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// bow-wave patch (bowwave.js): a CPU-built piece of sea surface (world positions incl. Gerstner + bow elevation, normals),
// plus the same FFT detail as the ocean, shaded by the ocean FRAG with BOW_PATCH -> it IS the sea, raised into a bow wave.
const PATCH_VERT = /* glsl */`
attribute vec3 aBow;
varying vec3 vWake;
varying vec3 vWorld;
varying vec3 vNrm;
varying float vDet;
varying float vH, vLee;
varying vec3 vBow;
#ifdef USE_FFT
uniform sampler2D uD0;
uniform sampler2D uD1;
uniform sampler2D uD2;
uniform vec4 uCasc[3];
${CASC_GLSL}
vec4 cascD(sampler2D tx, vec4 c, vec2 p) { vec4 t = textureLod(tx, cascUV(c, p), 0.0); return vec4(c.y * t.x + c.z * t.z, t.y, c.y * t.z - c.z * t.x, t.w); }
#endif
${CALM_GLSL}
${LEE_GLSL}
void main() {
  vec3 wp = position;
  float comp = 0.0;
  vLee = leeF(wp.xz);
#ifdef USE_FFT
  float cK = min(calmF(wp.xz), sqrt(vLee));
  vec4 f = cascD(uD0, uCasc[0], wp.xz) + cascD(uD1, uCasc[1], wp.xz) + cascD(uD2, uCasc[2], wp.xz);
  wp.y += f.y * cK; comp = f.w * cK;
#endif
  vWake = vec3(0.0); vWorld = wp; vNrm = normal.y < 0.0 ? -normal : normal; vDet = 1.0 - comp; vH = wp.y; vBow = aBow;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

const FRAG = /* glsl */`
#define PI 3.14159265359
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyHorizon;
uniform vec3 skyZenith;
uniform vec3 deepColor;
uniform vec3 shallowColor;
uniform vec3 sssColor;
uniform vec3 fogColor;
uniform vec3 fogParams;   // x: mode (0 exp2, 1 linear), y: density|near, z: far
uniform float uTime;
uniform float uLight;     // day/night: scales foam brightness
uniform float uAmp;       // significant height, for normalising crest height
uniform float uBft;       // continuous Beaufort force
uniform float uFoamThr;   // breaking-score threshold for whitecaps (sea state)
uniform float uRough0;    // sea-state GGX alpha^2 floor
uniform float uFarRough;  // unresolved far-field slope variance (Cox-Munk) -> glitter band
uniform float uEnvInt;
uniform vec2 uWindDir;    // xz unit vector the wind blows toward
uniform sampler2D uFoamPat;
varying vec3 vWake;
varying vec3 vWorld;
varying vec3 vNrm;
varying float vDet;
varying float vH, vLee;
#ifdef USE_FFT
uniform sampler2D uS0;    // (slope x, slope z) per cascade
uniform sampler2D uS1;
uniform sampler2D uS2;
uniform vec4 uCasc[3];
${CASC_GLSL}
vec2 cascS(sampler2D tx, vec4 c, vec2 p) {
  vec2 s = texture(tx, cascUV(c, p)).xy;
  return vec2(c.y * s.x + c.z * s.y, c.y * s.y - c.z * s.x);
}
#endif
#ifdef USE_ENV
uniform sampler2D uEnvMap;
#include <cube_uv_reflection_fragment>
#endif
#ifdef USE_PLANAR
uniform sampler2D uReflMap;
uniform sampler2D uReflDepth; // depth of the mirrored scene (1 = sky / clouds)
uniform mat4 uReflMat;
uniform mat4 uReflInv;       // reflection uv + depth -> world
uniform float uPlanarOn;
#endif
#ifdef USE_FOAMACC
uniform sampler2D uFoamAcc; // r: whitecap foam, g: wake foam
uniform vec3 uFoamC;        // centre xz, size
#endif
#ifdef BOW_PATCH
varying vec3 vBow;           // u along the bow wave (stem -> aft), v across (hull -> open sea), foam weight
uniform float uBowAmt;
#endif
#ifdef USE_DEPTH
uniform sampler2D uDepthTex; // opaque-scene depth (no ocean), same size as the drawing buffer
uniform vec2 uDepthRes;
uniform vec2 uNF;            // camera near, far
uniform float uDepthOn;
#endif

// value noise read from a 256x256 random texture: one fetch instead of four hashes (this shader calls it dozens of times per
// pixel), and no banding at large coordinates. Repeats every 256 cells.
uniform sampler2D uNoise;
uniform vec4 uBoat;       // live boat: x, z, heading, speed
uniform vec3 uWakeLen;    // waterline ahead of / behind the origin (m), width scale
float hash21(vec2 p) {   // shadow-sample dither only
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) / 256.0, 0.0).r;
}
float fbm3(vec2 p) {
  return vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 3.7) * 0.2;
}
// where foam stays white the longest (1) as it thins: metre-scale clumps, so a patch tears into ragged pieces, with the
// bubble lace (warped voronoi membranes, two scales) as the fine structure of the torn edges and of the thinner middle
const mat2 LACE_ROT = mat2(0.8, 0.6, -0.6, 0.8);
float foamPattern(vec2 p, vec2 gx, vec2 gy) {   // gx, gy: screen derivatives of p, taken by the caller (this runs inside a branch)
  p += (vec2(vnoise(p * 0.55), vnoise(p * 0.55 + 31.7)) - 0.5) * 1.6;   // first, so the clumps do not follow the noise grid
  p += (vec2(vnoise(p * 2.7), vnoise(p * 2.7 + 11.3)) - 0.5) * 0.45;    // and the bubble cells are not an even honeycomb
  float n = smoothstep(0.25, 0.75, fbm3(LACE_ROT * p * 0.6 + 5.2));
  float fine = textureGrad(uFoamPat, LACE_ROT * p * 0.35, LACE_ROT * gx * 0.35, LACE_ROT * gy * 0.35).r;   // ~13 cm bubbles
  float coarse = textureGrad(uFoamPat, p * 0.43 + vec2(0.37, 0.11), gx * 0.43, gy * 0.43).g;                // ~33 cm cells over them: froth of mixed sizes, not a honeycomb
  return clamp(n * 0.7 + max(coarse, fine * 0.8) * 0.3, 0.0, 1.0);
}
// thinning foam: solid white while there is a lot of it, then only where the pattern is strongest (ragged clumps, lacy rims)
float foamCover(float amt, float patt) {
  float t = 1.0 - 0.86 * clamp(amt, 0.0, 1.0);
  return smoothstep(0.0, 0.25, amt) * smoothstep(t - 0.3, t + 0.12, patt) * (0.5 + 0.5 * smoothstep(0.2, 0.75, patt));
}

// height (0..1) of the churning lumps in thick foam, q in metres
float foamH(vec2 q) { return vnoise(q * 1.8) * 0.62 + vnoise(q * 5.1 + 13.1) * 0.38; }

// white water the own boat makes as it moves: off both sides of the bow and aft along the hull, the quarter wave, the wash
// under the transom. How much (0..1) at world xz p; grows with the fraction of hull speed. Analytic, so it shows from any view.
float hullFoam(vec2 p) {
  vec2 rel = p - uBoat.xy;
  float L = uWakeLen.x + uWakeLen.y, B = 1.45 * uWakeLen.z;
  if (uBoat.w < 1.2 || dot(rel, rel) > 4.0 * L * L) return 0.0;
  vec2 f = vec2(sin(uBoat.z), -cos(uBoat.z));
  float a = uWakeLen.x - dot(rel, f), v = abs(dot(rel, vec2(-f.y, f.x)));   // metres aft of the bow, and off the centreline
  float k = clamp(uBoat.w / (1.55 * sqrt(L)), 0.0, 1.0), s = smoothstep(0.35, 1.0, k);
  float hw = B * sqrt(clamp(a / (0.45 * L), 0.0, 1.0));                        // the hull's waterline
  v += (vnoise(p * 0.9) - 0.5) * (0.3 + 0.06 * max(a, 0.0));                   // ragged, never a ruled line
  float edge = hw + 0.35 + max(a, 0.0) * (0.12 + 0.14 * k);                    // the bow wave peels away going aft
  float wd = 0.3 + 0.06 * max(a, 0.0);
  float bow = max(exp(-(v - edge) * (v - edge) / (wd * wd)), 0.8 * (1.0 - smoothstep(hw, edge, v)) * (1.0 - smoothstep(0.1 * L, 0.7 * L, a)));
  bow *= smoothstep(-0.9, 0.2, a) * (1.0 - smoothstep(0.55 * L, 1.35 * L, a));
  float q = a - 0.75 * L;                                                      // quarter wave: a second shoulder by the stern
  float qe = 0.9 * B + 0.34 * q, qw = 0.4 + 0.08 * max(q, 0.0);
  float quarter = exp(-(v - qe) * (v - qe) / (qw * qw)) * smoothstep(0.0, 0.15 * L, q) * (1.0 - smoothstep(0.5 * L, 1.2 * L, q));
  float b = a - L + 0.6;                                                       // wash boiling out from under the transom
  float wash = (1.0 - smoothstep(0.4, 1.0, v / (0.7 * B + 0.14 * max(b, 0.0)))) * smoothstep(0.0, 0.8, b) * exp(-max(b, 0.0) / (0.9 * L));
  return max(bow, max(quarter * 0.85, wash)) * (0.22 + 0.78 * s) * smoothstep(1.2, 2.4, uBoat.w);
}

vec3 skyColor(vec3 r) { // analytic fallback (no env map)
  float h = clamp(r.y, 0.0, 1.0);
  vec3 c = mix(skyHorizon, skyZenith, pow(h, 0.45));
  float sd = max(dot(r, sunDir), 0.0);
  c += sunColor * (pow(sd, 8.0) * 0.06 + pow(sd, 400.0) * 1.5);
  return c;
}
vec3 envRefl(vec3 r, float rough) {
#ifdef USE_ENV
  return min(textureCubeUV(uEnvMap, r, rough).rgb * uEnvInt, vec3(${ENV_CLAMP.toFixed(2)}));
#else
  return skyColor(r);
#endif
}

${CALM_GLSL}
${HAZE_GLSL}
uniform vec3 uHazeSun, uHazeGlow;
${SHADOW_GLSL}
${SEA_WX_GLSL}
void main() {
  vec3 L = normalize(sunDir);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 wp2 = vWorld.xz;

  // ---- surface slope (as -slope: N = (sl.x, 1, sl.y)): Gerstner (per vertex) + FFT detail (per pixel)
  float mar = calmF(wp2), hsK = uAmp * min(mar, vLee), calmK = min(mar, sqrt(vLee));   // wave height here; what is left of the ripples and the whitecaps
  // persistent foam (r: whitecaps, g: wake). The wake value is also its freshness: 1 at the transom, e-folding with age
  float acc = 0.0, accW = 0.0;
#ifdef USE_FOAMACC
  vec2 fuv = (wp2 - uFoamC.xy) / uFoamC.z + 0.5;
  vec2 fe = abs(fuv - 0.5);
  float inside = 1.0 - smoothstep(0.36, 0.48, max(fe.x, fe.y));
  vec2 fa = texture(uFoamAcc, fuv).xy;
  acc = fa.x * inside * calmK;
  accW = fa.y * inside;
#endif
  float wk = max(accW, vWake.x);
  float slick = 1.0 - ${WAKE_SLICK.toFixed(2)} * smoothstep(0.08, 0.6, wk);   // churned water astern: the small waves are gone, a smooth ribbon
  vec2 sl = vNrm.xz / vNrm.y;
#ifdef USE_FFT
  sl -= (cascS(uS0, uCasc[0], wp2) + cascS(uS1, uCasc[1], wp2) + cascS(uS2, uCasc[2], wp2)) * slick * calmK;
#endif
  // filtered-normal variance (Toksvig / Bruneton-LEAN spirit): sub-pixel slope variation -> rougher lobe
  vec2 dsx = dFdx(sl), dsy = dFdy(sl);
  float vari = ${ROUGH_DERIV.toFixed(3)} * (dot(dsx, dsx) + dot(dsy, dsy));

  vec3 N = normalize(vec3(sl.x, 1.0, sl.y));
  // capillary ripples (normal only): none at Bft 0, scaly at 1, strong by 4; fade with distance
  float rf = 1.0 - smoothstep(30.0, 250.0, dist);
  float mirror = 1.0 - smoothstep(0.0, 1.0, uBft);
  float ripAmp = smoothstep(0.0, 0.9, uBft) * (0.05 + 0.12 * smoothstep(1.0, 4.0, uBft)) * rf * (0.3 + 0.7 * calmK) * slick;
  vec2 rq = wp2 + uWindDir * uTime * 0.6;
  vec2 rip = vec2(vnoise(rq * 3.1 + vec2(uTime * 0.8, 0.0)) + 0.5 * vnoise(rq * 7.3 - uTime * 0.9),
                  vnoise(rq.yx * 3.3 + vec2(41.7, -uTime * 0.7)) + 0.5 * vnoise(rq.yx * 6.9 + uTime * 0.8)) - 0.75;
  N = normalize(N + vec3(rip.x, 0.0, rip.y) * ripAmp);
#ifdef BOW_PATCH
  // bow wave whitewater: churning foam fixed in the water, with its own bumpy relief (lumps catch the light)
  vec2 bq = wp2 * 1.4 + vec2(uTime * 0.35, -uTime * 0.25), fq = wp2 * 4.6 - vec2(uTime * 0.8, -uTime * 0.5);
  float bwBig = fbm3(bq), bwFine = fbm3(fq);
  float bwD = vBow.z * 1.25 + (bwBig - 0.5) * 1.5 + (bwFine - 0.5) * 0.7;
  float bwFo = smoothstep(0.6, 0.88, bwD) * uBowAmt;   // broken into clumps and streaks, turquoise water between
  float bwAer = smoothstep(0.1, 0.6, bwD) * uBowAmt;
  {
    float e = 0.07, h0 = bwBig * 0.6 + bwFine * 0.4;
    float hx = fbm3(bq + vec2(e * 1.4, 0.0)) * 0.6 + fbm3(fq + vec2(e * 4.6, 0.0)) * 0.4;
    float hz = fbm3(bq + vec2(0.0, e * 1.4)) * 0.6 + fbm3(fq + vec2(0.0, e * 4.6)) * 0.4;
    N = normalize(N - vec3(hx - h0, 0.0, hz - h0) / e * 0.12 * (bwFo + 0.3 * bwAer));
  }
#endif
  if (uMist.z > 0.0) N = rainRings(N, wp2, uTime, dist);
  float paws = catsPaws(wp2, uWindDir, uTime);   // dark, ruffled water under and ahead of a squall
  if (dot(N, V) < 0.0) N = reflect(N, V); // grazing-angle guard

  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0); // Schlick, F0 = 0.02 (water)

  // GGX alpha^2: sun-size floor + sea state + screen-space normal variance + far-field (Cox-Munk) glitter band
  float a2 = clamp(${A2_MIN.toExponential(1)} + uRough0 + vari + uFarRough * smoothstep(60.0, 700.0, dist) + 0.07 * paws, ${A2_MIN.toExponential(1)}, 0.4);
  float rough = pow(a2, 0.25); // perceptual roughness for the prefiltered env map

  // ---- reflections: env (PMREM of the sky) blended under the planar reflection by its coverage alpha
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 refl = envRefl(R, rough);
#ifdef USE_PLANAR
  if (uPlanarOn > 0.5) {
    // follow the reflected ray to what it hits. The mirrored scene's depth gives the ray length (sky / clouds: infinite), so a
    // wave slope moves a far reflection by its true angle (clouds and islands break up in a seaway, lights stretch into
    // columns) and a near one (the hull) only a little. Implicit mips blur where neighbouring pixels look at different things.
    vec3 P0 = vec3(wp2.x, 0.0, wp2.y);
    vec4 c1 = uReflMat * vec4(P0 + R * ${REFL_NEAR.toFixed(1)}, 1.0);
    vec2 uv1 = c1.xy / max(c1.w, 1e-4);
    float dz = textureLod(uReflDepth, uv1, 0.0).r;
    vec4 q = uReflInv * vec4(uv1, dz, 1.0);
    float tr = dz > 0.9999 ? 1.0e5 : distance(q.xyz / q.w, P0);
    vec4 c2 = uReflMat * vec4(P0 + R * tr, 1.0);
    vec2 ruv = c2.xy / max(c2.w, 1e-4);
    float farA = sqrt(uFarRough * smoothstep(60.0, 700.0, dist)) * tr / (tr + dist) * (1.0 - mirror);   // slopes too small to resolve out there
    vec4 pr = texture(uReflMap, vec2(clamp(ruv.x, 0.002, 0.998), ruv.y), min(6.0, ${REFL_FAR_BLUR.toFixed(1)} * farA));
    if (!(pr.r + pr.g + pr.b + pr.a < 1.0e6)) pr = vec4(0.0);   // a NaN / inf pixel spreads through the mips: the sky's reflection instead of a white flash (post.js does the same)
    // off the sides of the mirror the edge column is stretched outwards: falling back to the sky there left vertical bands
    float pe = step(0.0, min(c1.w, c2.w)) * smoothstep(0.0, 0.05, min(ruv.y, 1.0 - ruv.y));
    refl = min(pr.rgb, vec3(${PLANAR_CLAMP.toFixed(1)})) * pe + refl * (1.0 - pr.a * pe);
  }
#endif

  float lit = seaSun(vWorld, hash21(gl_FragCoord.xy));   // 0 in the shadow of the sails, the hull, the hills
  lit = mix(lit, 1.0, uMist.z);   // rain: no crisp shadows
  // ---- body colour: albedo x ambient light (env, straight up) so it follows time of day
  float sunVis = step(0.0, L.y) * clamp(L.y * 4.0, 0.0, 1.0);
#ifdef USE_ENV
  vec3 amb = min(textureCubeUV(uEnvMap, vec3(0.0, 1.0, 0.0), 1.0).rgb * uEnvInt, vec3(1.5));
#else
  vec3 amb = skyZenith;
#endif
  float lum = clamp(dot(amb, vec3(0.3, 0.5, 0.2)), 0.0, 1.0);
  float hn = clamp(vH / max(hsK, 0.1) * 0.5 + 0.5, 0.0, 1.0);
  float h01 = clamp(vH / max(0.5 * hsK, 0.15), 0.0, 1.0);
  float sunLum = lit * clamp(dot(sunColor, vec3(0.3, 0.5, 0.2)), 0.0, 1.0);   // moonlight is much dimmer than sunlight
  vec3 body = mix(deepColor, shallowColor, hn * 0.6 + (1.0 - ndv) * 0.15) * (0.05 + 0.45 * uLight + 1.1 * lum + 0.35 * sunVis * L.y * sunLum);
  // subsurface (Atlas / GDC 2019): crest height x (V . -L)^4 x (1 - N.V), plus a small ambient term
  float sssMain = h01 * pow(clamp(dot(V, -L), 0.0, 1.0), 4.0) * (1.0 - ndv) * sunVis * sunLum;
  float sssAmb = 0.06 * (0.3 + h01) * (0.5 + 0.5 * (1.0 - ndv));
  body *= 0.62 + 0.38 * lit;
  body += sssColor * (sssMain * ${SSS_GAIN.toFixed(2)} + sssAmb * (0.3 + lum) * clamp(lum * 2.5, 0.03, 1.0));   // ambient glow dies with the light (night)

  body = mix(body, (sssColor * 0.5 + shallowColor) * (0.4 + 0.8 * lum), ${FOAM_AERATE.toFixed(2)} * smoothstep(0.05, 0.5, max(wk, acc)));   // bubbly water (wake, spent whitecap): paler and greener, long after the white is gone
#ifdef BOW_PATCH
  body = mix(body, (sssColor * 0.5 + shallowColor) * (0.4 + 0.8 * lum), bwAer * 0.3);   // aerated, bubbly water under the foam: milky turquoise
#endif
  // ---- thin water: transmittance along the view ray down to the opaque scene behind (hull, shore). Blended premultiplied.
  float T = 0.0;
#ifdef USE_DEPTH
  if (uDepthOn > 0.5) {
    float d = texture(uDepthTex, gl_FragCoord.xy / uDepthRes).r;
    float sz = 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - (d * 2.0 - 1.0) * (uNF.y - uNF.x));   // scene view-space distance
    float wz = -(viewMatrix * vec4(vWorld, 1.0)).z;
    float th = (sz - wz) * dist / max(wz, 1e-3);                                         // ray length through water
    T = th < -0.05 ? 0.0 : exp(-max(th, 0.0) / ${THIN_L.toFixed(2)});                     // occluder in front (depth mismatch at edges): opaque
  }
#endif
  refl *= ${REFL_K.toFixed(2)} * (1.0 - 0.65 * paws); body *= 1.0 - 0.5 * paws;
  vec3 col = mix(body * (1.0 - T), refl, fres);
  float alpha = 1.0 - (1.0 - fres) * T;

  // ---- sun: GGX (D * Vis * F), alpha^2 from above
  vec3 H = normalize(L + V);
  float nh = clamp(dot(N, H), 0.0, 1.0), nl = max(dot(N, L), 0.0), vh = clamp(dot(V, H), 0.0, 1.0);
  float dd2 = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd2 * dd2);
  float vis = 0.5 / (nl * sqrt(ndv * ndv * (1.0 - a2) + a2) + ndv * sqrt(nl * nl * (1.0 - a2) + a2) + 1e-4);
  float Fh = 0.02 + 0.98 * pow(1.0 - vh, 5.0);
  col += sunColor * min(D * vis * Fh * nl * ${SUN_I.toFixed(2)}, 30.0) * sunVis * lit;

  // ---- foam: how much there is (crest breaking now, persistent accumulation, wind streaks), eroded through the lace as it thins
  float sharp = clamp(1.0 - vDet, 0.0, 1.5);
  float score = sharp + 0.35 * smoothstep(0.55, 0.95, hn);
  float thr = uFoamThr;
  // Most of the sea has none, and the noise below is half of this shader's cost: run it only where one of the terms can be
  // non-zero (a crest near breaking, accumulated foam, the wake, storm streaks).
  bool foamy = score + 0.3 > thr || acc > 0.1 || wk > ${WAKE_FOAM_FROM.toFixed(2)} || vWake.y > 0.02 || uBft > 6.5;
  float hf = hullFoam(wp2);
  foamy = foamy || hf > 0.05;
#if defined(BOW_PATCH) || !defined(USE_FOAMACC)
  foamy = true;
#endif
  vec2 fgx = dFdx(wp2), fgy = dFdy(wp2);
  if (foamy) {
    float patt = foamPattern(wp2, fgx, fgy);
    float detail = vnoise(wp2 * 7.0 + uTime * 0.3) * 0.6 + vnoise(wp2 * 17.0 - uTime * 0.2) * 0.4;
    float nFast = fbm3(wp2 * 0.9 + vec2(uTime * 0.35, -uTime * 0.22));          // patches that form/break quickly
    // wind frame (x downwind): breaking water runs down the front face and leaves streaks along it
    vec2 wc = vec2(dot(wp2, uWindDir), dot(wp2, vec2(-uWindDir.y, uWindDir.x)));
    vec2 wgx = vec2(dot(fgx, uWindDir), dot(fgx, vec2(-uWindDir.y, uWindDir.x))), wgy = vec2(dot(fgy, uWindDir), dot(fgy, vec2(-uWindDir.y, uWindDir.x)));
    float far = smoothstep(60.0, 350.0, dist);                                  // lumps are sub-pixel out there: soft and even
    // the lumps boil: two warps sliding against each other, carried downwind
    vec2 cq = wp2 - uWindDir * uTime * 0.9 + (vec2(vnoise(wp2 * 1.1 + uTime * 0.8), vnoise(wp2 * 1.1 - uTime * 0.7 + 17.0)) - 0.5) * 0.45;
    float h0 = mix(foamH(cq), 0.55, far);
    vec2 toSun = L.xz / max(length(L.xz), 1e-3);
    float relief = clamp((h0 - mix(foamH(cq + toSun * 0.16), 0.55, far)) * 3.0, -1.0, 1.0);
    float run = vnoise(vec2(wc.x * 0.55 - uTime * 1.6, wc.y * 2.6));            // tongues spilling down the front face
    float front = clamp(dot(vNrm.xz, uWindDir) * 4.0, -1.0, 1.0);
    float brk = score + (nFast - 0.5) * 0.4 + (vnoise(wc * vec2(0.05, 0.11) + 3.1) - 0.5) * 0.14    // big and small breakers
              + front * 0.03 + (run - 0.5) * 0.24 * max(front, 0.0) + (h0 - 0.55) * 0.14;          // ragged, spilling edge
    float fresh = smoothstep(thr, thr + 0.16, brk);
#ifdef USE_FOAMACC
    float resid = 0.0;                                                          // the accumulation buffer holds the real residue
#else
    float nSlow = fbm3(wp2 * 0.45 - uWindDir * uTime * 0.12 + 11.3);            // slow residual foam, faked
    float resid = smoothstep(thr * 0.35, thr * 0.9, score) * smoothstep(0.45, 0.75, nSlow) * 0.55;
#endif
    float old = max(resid * calmK, smoothstep(0.08, 0.5, acc));                 // what the crest left behind
    // wind-blown streaks (Bft 7+): noise stretched along the wind
    float stk = fbm3(vec2(wc.x * 0.03 - uTime * 0.5, wc.y * 0.9));
    float streak = smoothstep(0.5, 0.78, stk) * smoothstep(6.5, 8.0, uBft) * (0.3 + 0.7 * smoothstep(thr * 0.3, thr * 1.2, score));
    float white = smoothstep(9.5, 11.5, uBft);                                  // Bft 10+: sea largely white
#ifdef USE_FOAMACC
    float young = smoothstep(0.24, 0.62, acc + (run - 0.5) * 0.25);              // just broken: still a thick, boiling sheet
#else
    float young = 0.0;
#endif
    float lip = max(max(fresh * calmK, young), white * (0.55 + 0.45 * nFast));
    // breaking up: ragged streaks drawn out along the wind, with the bubble lace only inside them
    vec2 dq = wc * vec2(0.55, 2.1) + (vec2(vnoise(wc * 0.9), vnoise(wc * 0.9 + 9.0)) - 0.5) * 1.8;
    float torn = clamp((fbm3(dq) - 0.5) * 1.7 + 0.5 + (patt - 0.5) * 0.55, 0.0, 1.0);
    float crest = smoothstep(thr + 0.06, thr + 0.2, brk) * calmK;                // the breaking lip itself: solid, lumpy
    // thick water at the crest; its edge and holes follow the lumps and the bubble cells, never a smooth outline
    // clots and bubbles of froth, ~10 cm: the lace cells again but much finer, bent so they make no honeycomb
    vec2 gq = (wp2 - uWindDir * uTime * 0.9) * 0.83 + (vec2(h0, vnoise(wp2 * 3.7)) - 0.5) * 0.22;
    float grain = mix(textureGrad(uFoamPat, gq, fgx * 0.83, fgy * 0.83).r, 0.45, smoothstep(20.0, 70.0, dist));
    float clot = mix(vnoise(gq * 11.0), 0.5, smoothstep(20.0, 70.0, dist));
    float rough = clamp(patt * 0.4 + h0 * 0.55 + (grain - 0.45) * 0.2 + (clot - 0.5) * 0.3, 0.0, 1.0);
    float core = min(1.0, foamCover(max(lip * (0.4 + 0.75 * h0), crest * (0.5 + 0.8 * h0)) + 0.15 * detail * lip, rough) * 1.25);
    float lace = max(foamCover(max(old * 0.85, lip) * (0.75 + 0.5 * detail), torn), foamCover(streak * 0.85, torn));
    float foam = core + (1.0 - core) * lace * 0.72;
    foam = mix(foam, smoothstep(0.0, 0.75, foam) * 0.9, far);

    vec3 foamTint = mix(vec3(0.55, 0.72, 1.0), vec3(1.0), uLight);              // moonlit whitecaps: faint and cool blue, not dark grey-brown stains
    float foamSun = (0.62 + 0.4 * clamp(L.y * 2.0, 0.0, 1.0)) * (0.75 + 0.35 * clamp(dot(N, L), 0.0, 1.0)) * (0.5 + 0.5 * lit);
    // relief: sunlit lumps, shaded flanks and hollows where the green water shows through; thin foam is greyer
    float body3 = smoothstep(0.25, 0.8, h0);
    vec3 foamBase = mix(vec3(0.5, 0.68, 0.72), vec3(1.0), clamp(body3 * 0.8 + core * 0.3, 0.0, 1.0));
    vec3 foamCol = (foamBase * foamSun * (0.64 + 0.24 * body3 + 0.34 * relief * (1.0 - far) + 0.14 * core + 0.1 * far) * (0.8 + 0.4 * detail) * (0.66 + 0.22 * grain + 0.48 * clot) + skyHorizon * 0.16) * max(uLight, 0.11) * foamTint;
    col = mix(col, foamCol, foam * 0.94);
    alpha = mix(alpha, 1.0, foam * 0.94);

    // wake: boiling white water behind the transom, breaking up into streaked lace and pale bubbles; small crests on the diverging waves
    // the buffer is stamped every frame, so it is smooth along the track (the vertex strip is beaded by its samples)
#ifdef USE_FOAMACC
    float wA = smoothstep(${WAKE_FOAM_FROM.toFixed(2)}, 0.85, accW);
#else
    float wA = smoothstep(${WAKE_FOAM_FROM.toFixed(2)}, 0.85, wk);
#endif
    float boil = wA > 0.0 ? smoothstep(0.28, 0.72, fbm3(wp2 * 0.75 + (vec2(vnoise(wp2 * 0.5 + uTime * 0.5), vnoise(wp2 * 0.5 - uTime * 0.4)) - 0.5) * 2.2)) : 0.0;   // upwellings and eddies
    float wCore = min(1.0, foamCover(wA * wA * (0.25 + 0.9 * boil + 0.6 * h0), rough) * 1.25);
    float wLace = foamCover(smoothstep(0.0, 0.45, wA) * (0.35 + 0.9 * boil), clamp(patt * 0.75 + grain * 0.4 - 0.1, 0.0, 1.0));
    float arm = smoothstep(0.004, 0.024, vWake.z) * smoothstep(0.01, 0.12, vWake.y) * (1.0 - wA);
    float wf = max(wCore + (1.0 - wCore) * wLace * 0.55, foamCover(arm * (0.25 + 1.0 * h0), rough) * 0.8);
    wf = max(wf, min(1.0, foamCover(hf * (0.5 + 0.9 * h0), rough) * 1.2));
    col = mix(col, foamCol * (0.95 + 0.15 * boil * wA), clamp(wf, 0.0, 1.0) * 0.92);
    alpha = mix(alpha, 1.0, clamp(wf, 0.0, 1.0) * 0.9);
#ifdef BOW_PATCH
    col = mix(col, foamCol * (0.9 + 0.2 * bwFine), bwFo * 0.97);
    alpha = mix(alpha, 1.0, bwFo * 0.97);
#endif
  }

  // fog toward horizon
  float f = fogParams.x < 0.5
    ? 1.0 - exp(-fogParams.y * fogParams.y * dist * dist)
    : smoothstep(fogParams.y, fogParams.z, dist);
  vec3 fogC = hazeCol(fogColor, -V, uHazeSun, uHazeGlow) * alpha;
  col = mix(mix(col, fogC, clamp(f, 0.0, 1.0)), fogC, mistF(cameraPosition, -V, dist)) + lampGlow(cameraPosition, -V, dist) * alpha;   // premultiplied: what shows through is already fogged

#ifdef BOW_PATCH
  float bwE = (1.0 - smoothstep(0.5, 1.0, vBow.y + (bwBig - 0.5) * 0.3)) * (1.0 - smoothstep(0.6, 1.0, vBow.x + (bwBig - 0.5) * 0.2))
            * smoothstep(0.0, 0.02, vBow.x + 0.01) * min(uBowAmt * 4.0, 1.0);   // melts into the open sea at the rim and tail
  col *= bwE; alpha *= bwE;   // premultiplied
#endif
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// foam accumulation pass: new = max(prev * decay, source). Texel (ix,iy) <-> world centre + ((ix+.5)/RES - .5) * SIZE.
const FOAM_FRAG = /* glsl */`
#define NW ${NW}
#define RES ${FOAM_RES}
#define RESF ${FOAM_RES}.0
#define SIZE ${FOAM_SIZE.toFixed(1)}
uniform highp sampler2D uPrev;
uniform vec2 uCenter;     // world xz of the (snapped) texture centre this frame
uniform vec2 uShift;      // integer texel shift: prev lookup = ip + shift (camera snap - wind drift)
uniform vec2 uDecay;      // per-frame decay of r (whitecap) and g (wake)
uniform float uReset;
uniform float uSpread;     // share of the 4-neighbour mean taken this frame (wake only)
uniform vec4 uWave[NW];
uniform float uPhase[NW];
uniform float uAmp;
uniform float uFoamThr;
uniform vec4 uBoat;       // x, z, heading, speed
uniform vec4 uSplash[8];  // x, z, radius, foam 0..1: things that hit the water this frame
uniform vec3 uWakeLen;
${LEE_GLSL}
${SEA_GLSL}
#ifdef USE_FFT
uniform sampler2D uD0;
uniform sampler2D uD1;
uniform sampler2D uD2;
uniform vec4 uCasc[3];
${CASC_GLSL}
float fftLod(vec4 c) { return max(log2(SIZE / RESF * ${FFT_N}.0 / c.x), 0.0); }
#endif
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  ivec2 sp = ip + ivec2(floor(uShift + 0.5));
  vec2 prev = vec2(0.0);
  if (uReset < 0.5 && sp.x >= 0 && sp.y >= 0 && sp.x < RES && sp.y < RES) {
    prev = texelFetch(uPrev, sp, 0).xy;
    if (sp.x > 0 && sp.y > 0 && sp.x < RES - 1 && sp.y < RES - 1) prev.y = mix(prev.y, 0.25 * (texelFetch(uPrev, sp + ivec2(1, 0), 0).y
      + texelFetch(uPrev, sp - ivec2(1, 0), 0).y + texelFetch(uPrev, sp + ivec2(0, 1), 0).y + texelFetch(uPrev, sp - ivec2(0, 1), 0).y), uSpread);
  }
  vec2 p = uCenter + ((vec2(ip) + 0.5) / RESF - 0.5) * SIZE;
  float yh = 0.0, jxx = 1.0, jzz = 1.0, jxz = 0.0, r0 = leeF(p);
  seaHere(r0, r0);
  for (int i = 0; i < NW; i++) {
    vec4 w = uWave[i]; w.w = gA[i];
    float th = w.z * dot(w.xy, p) - uPhase[i];
    float s = sin(th);
    float kA = w.z * w.w;
    yh += w.w * s;
    jxx -= w.x * w.x * kA * s;
    jzz -= w.y * w.y * kA * s;
    jxz -= w.x * w.y * kA * s;
  }
  float comp = 1.0 - (jxx * jzz - jxz * jxz);
#ifdef USE_FFT
  vec4 t0 = textureLod(uD0, cascUV(uCasc[0], p), fftLod(uCasc[0]));
  vec4 t1 = textureLod(uD1, cascUV(uCasc[1], p), fftLod(uCasc[1]));
  vec4 t2 = textureLod(uD2, cascUV(uCasc[2], p), fftLod(uCasc[2]));
  comp += (t0.w + t1.w + t2.w) * 0.5 * sqrt(r0); // FFT chop only nudges breaking
  yh += (t0.y + t1.y + t2.y) * sqrt(r0);
#endif
  float hn = clamp(yh / max(uAmp * r0, 0.1) * 0.5 + 0.5, 0.0, 1.0);
  float score = clamp(comp, 0.0, 1.5) + 0.35 * smoothstep(0.55, 0.95, hn);
  float thr = uFoamThr;
  float src = smoothstep(thr + 0.03, thr + 0.15, score) * 0.8; // every breaking crest leaves foam behind
  for (int i = 0; i < 8; i++) { vec4 s = uSplash[i]; if (s.w > 0.0) { vec2 e = p - s.xy; src = max(src, s.w * exp(-dot(e, e) / (s.z * s.z))); } }
  // boat: turbulent strip at the stern
  vec2 f = vec2(sin(uBoat.z), -cos(uBoat.z));
  vec2 q = p - (uBoat.xy - f * uWakeLen.y);
  float rr = (1.5 + 0.12 * uBoat.w) * uWakeLen.z;
  float wake = exp(-dot(q, q) / (rr * rr)) * smoothstep(0.5, 3.0, uBoat.w);
  if (!(prev.x >= 0.0)) prev.x = 0.0;
  if (!(prev.y >= 0.0)) prev.y = 0.0;
  if (!(wake >= 0.0)) wake = 0.0;
  float r = max(prev.x * uDecay.x, src);
  float g = max(prev.y * uDecay.y, wake);
  gl_FragColor = vec4(r < 0.004 ? 0.0 : r, g < 0.004 ? 0.0 : g, 0.0, 1.0);
}`;

// Tileable foam lace: R = fine voronoi cells, G = coarse; 1 on the membranes between cells (brightest where three meet),
// 0 in the cell centres, so the shader's threshold opens holes instead of leaving dots. Generated once.
function makeFoamTexture(S = 256) {
  const data = new Uint8Array(S * S * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const layer = (cells, ch) => {
    const pts = new Float32Array(cells * cells * 2);
    for (let i = 0; i < pts.length; i++) pts[i] = 0.1 + 0.8 * rnd();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * cells, v = (y + 0.5) / S * cells, cx = Math.floor(u), cy = Math.floor(v);
      let f1 = 9, f2 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gy = cy + j, wx = (gx % cells + cells) % cells, wy = (gy % cells + cells) % cells;
        const dx = u - (gx + pts[(wy * cells + wx) * 2]), dz = v - (gy + pts[(wy * cells + wx) * 2 + 1]);
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
      const edge = 1 - clamp((f2 - f1) / 0.5, 0, 1), junc = clamp(f1 / 0.7, 0, 1);
      data[(y * S + x) * 4 + ch] = Math.round(255 * edge * (0.55 + 0.45 * junc));
    }
  };
  layer(22, 0); layer(7, 1);
  for (let i = 0; i < S * S; i++) { data[i * 4 + 2] = (data[i * 4] + data[i * 4 + 1]) >> 1; data[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export function createOcean(scene, renderer) {
  // ---- wave state (shared by CPU functions and uniforms) ----
  const dx = new Float64Array(NW), dz = new Float64Array(NW);
  const K = new Float64Array(NW), AMP = new Float64Array(NW), OMEGA = new Float64Array(NW);
  const phase = new Float64Array(NW);   // accumulated phase at tRef
  for (let i = 0; i < NW; i++) phase[i] = PHI[i];
  let tRef = 0;

  let tgtSpeed = 7, tgtDir = Math.PI * 0.25;
  let curSpeed = 7, curDir = Math.PI * 0.25;
  let lastT = null;
  let hs = 1, bft = 0, lamPeak = 62;

  function computeWaves(U, dir) {
    const kn = U / KN;
    hs = interp(BFT_TABLE, kn, 2);
    bft = interp(BFT_TABLE, kn, 1);
    const lamP = clamp(2 * Math.PI * (U / 0.877) ** 2 / G, LAMBDA_PEAK_MIN, LAMBDA_PEAK_MAX); // PM peak
    lamPeak = lamP;
    const sc = lamP / BASE_LAMBDA[0];
    const sb = clamp((bft - 3) / 7, 0, 1), sbs = sb * sb * (3 - 2 * sb);
    const kaEach = KA_EACH[0] + (KA_EACH[1] - KA_EACH[0]) * sbs;
    const kaSum = KA_SUM[0] + (KA_SUM[1] - KA_SUM[0]) * sbs;
    let norm = 0;
    const q = [];
    for (let i = 0; i < NW; i++) {
      const lam = Math.max(BASE_LAMBDA[i] * Math.pow(sc, 1 - CHOP_KEEP * i / (NW - 1)), 0.8); // long waves follow PM, chop stays short
      K[i] = (2 * Math.PI) / lam;
      OMEGA[i] = Math.sqrt(G * K[i]);
      q[i] = Math.pow(lam, 1.2);
      norm += q[i] * q[i];
    }
    const c = (hs / 4) * Math.SQRT2 / Math.sqrt(norm); // sum(A^2)/2 = (Hs/4)^2
    let sum = 0;
    for (let i = 0; i < NW; i++) {
      AMP[i] = Math.min(c * q[i], kaEach / K[i]);
      sum += K[i] * AMP[i];
      const a = dir + SPREAD[i];
      dx[i] = Math.sin(a);
      dz[i] = -Math.cos(a);
    }
    if (sum > kaSum) for (let i = 0; i < NW; i++) AMP[i] *= kaSum / sum;
  }
  computeWaves(curSpeed, curDir);

  // ---- CPU evaluation (mirror of the vertex shader) ----
  // Source point p whose displaced position p + D(p) is (x, z), and the wave height there. Newton with the surface's own
  // Jacobian (det > 0: sum(kA) < 1): ~3 evaluations to 0.1 mm, where the fixed-point loop it replaces always spent 9.
  // Typed arrays, locals only: this runs ~1000 times a frame (hull, bow wave) and must not allocate.
  let lee = null, leeV = -1;
  const src = new Float64Array(3);    // x, z of the source point, wave height y
  const last = new Float64Array(5);   // previous query x, z, t and its answer's offset: the first guess for a query next to it
  last[2] = NaN;
  const here = new Float64Array(NW);   // the amplitudes at the point asked for
  function findSource(x, z, t) {
    const dt = t - tRef, r = lee ? lee.wave(x, z) : 1;
    shelter(K, AMP, r, Math.min(calmAt(x, z), r), here);
    let px = x, pz = z, Y = 0;
    if (Math.abs(t - last[2]) < 0.1 && Math.abs(x - last[0]) + Math.abs(z - last[1]) < 2) { px += last[3]; pz += last[4]; }
    for (let n = 0; n < ITER; n++) {
      let X = 0, Z = 0, a = 1, b = 0, d = 1;
      Y = 0;
      for (let i = 0; i < NW; i++) {
        const th = K[i] * (dx[i] * px + dz[i] * pz) - (phase[i] + OMEGA[i] * dt);
        const A = here[i], c = A * Math.cos(th), s = A * Math.sin(th), ks = K[i] * s;
        X += dx[i] * c; Z += dz[i] * c; Y += s;
        a -= dx[i] * dx[i] * ks; b -= dx[i] * dz[i] * ks; d -= dz[i] * dz[i] * ks;
      }
      const fx = px + X - x, fz = pz + Z - z;
      if (fx * fx + fz * fz < 1e-8) break;
      const det = a * d - b * b;
      px -= (d * fx - b * fz) / det; pz -= (a * fz - b * fx) / det;
    }
    last[0] = x; last[1] = z; last[2] = t; last[3] = px - x; last[4] = pz - z;
    src[0] = px; src[1] = pz; src[2] = Y;
  }

  // ponytail: wake displacement (vertex shader only, ~0.2 m) is not included in getHeight/getNormal; add if buoyancy needs it.
  const calm = (x, z) => (lee ? Math.min(calmAt(x, z), lee.wave(x, z)) : calmAt(x, z));   // share of the wave height left here
  function getHeight(x, z, t) {
    findSource(x, z, t);
    return src[2];
  }

  function getNormal(x, z, t) {
    findSource(x, z, t);
    const dt = t - tRef;
    let nx = 0, ny = 1, nz = 0;
    for (let i = 0; i < NW; i++) {
      const th = K[i] * (dx[i] * src[0] + dz[i] * src[1]) - (phase[i] + OMEGA[i] * dt);
      const kA = K[i] * here[i];
      nx -= dx[i] * kA * Math.cos(th);
      nz -= dz[i] * kA * Math.cos(th);
      ny -= kA * Math.sin(th);
    }
    return new THREE.Vector3(nx, ny, nz).normalize();
  }

  function getVelocity(x, z, t) {
    findSource(x, z, t);
    const dt = t - tRef;
    let vx = 0, vy = 0, vz = 0;
    for (let i = 0; i < NW; i++) {
      const th = K[i] * (dx[i] * src[0] + dz[i] * src[1]) - (phase[i] + OMEGA[i] * dt);
      const aw = here[i] * OMEGA[i];
      const s = Math.sin(th), c = Math.cos(th);
      vx += dx[i] * aw * s;
      vz += dz[i] * aw * s;
      vy -= aw * c;
    }
    return new THREE.Vector3(vx, vy, vz);
  }



  // ---- optional GPU features (need a renderer with float render targets; otherwise the plain Gerstner path) ----
  const fft = renderer ? createFFT(renderer) : null; // warns once and returns null when unsupported
  const floatRT = !!renderer && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  const defines = {};
  if (fft) defines.USE_FFT = 1;
  if (floatRT) defines.USE_FOAMACC = 1;
  if (renderer) defines.USE_PLANAR = 1;
  if (renderer) defines.USE_DEPTH = 1;

  // ---- mesh ----
  const geo = new THREE.PlaneGeometry(2, 2, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const warp = (u) => MESH_HALF * (CENTER_W * u + (1 - CENTER_W) * u * u * u);
  for (let i = 0; i < pos.count; i++) { pos.setX(i, warp(pos.getX(i))); pos.setZ(i, warp(pos.getZ(i))); }
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');

  const foamPat = makeFoamTexture();
  const noiseTex = new THREE.DataTexture(Uint8Array.from({ length: 256 * 256 }, () => Math.random() * 256), 256, 256, THREE.RedFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.magFilter = noiseTex.minFilter = THREE.LinearFilter; noiseTex.needsUpdate = true;
  const reflRT = renderer ? new THREE.WebGLRenderTarget(4, 4, {
    type: floatRT ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
    depthTexture: new THREE.DepthTexture(4, 4) }) : null;

  const open = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat); open.needsUpdate = true;   // no land: open sea everywhere
  const uniforms = {
    uLee: { value: open }, uLeeB: { value: new THREE.Vector4(0, 0, 1, 1) },
    uWave: { value: Array.from({ length: NW }, () => new THREE.Vector4()) },
    uPhase: { value: new Array(NW).fill(0) },
    uWakeP: { value: Array.from({ length: NT }, () => new THREE.Vector4()) },
    uWakeT: { value: new Array(NT).fill(-1e4) },
    uWakeLen: { value: new THREE.Vector3(WAKE_BOW, WAKE_STERN, 1) },
    uWakeB: { value: new THREE.Vector3() },
    sunDir: { value: new THREE.Vector3(0.5, 0.45, -0.7).normalize() },
    sunColor: { value: new THREE.Color(1.0, 0.92, 0.78) },
    skyHorizon: { value: new THREE.Color(0.62, 0.74, 0.86) },
    skyZenith: { value: new THREE.Color(0.14, 0.32, 0.62) },
    deepColor: { value: new THREE.Color(0.01, 0.06, 0.12) },
    shallowColor: { value: new THREE.Color(0.02, 0.22, 0.28) },
    sssColor: { value: new THREE.Color(0.05, 0.5, 0.4) },
    fogColor: { value: new THREE.Color(0.62, 0.74, 0.86) },
    fogParams: { value: new THREE.Vector3(0, 0.0006, 0) },
    uHazeSun: { value: haze.sun }, uHazeGlow: { value: haze.glow }, ...wx, ...seaShadow,
    uTime: { value: 0 },
    uLight: { value: 1 },
    uAmp: { value: 1 },
    uBft: { value: 0 },
    uFoamThr: { value: 2 },
    uWindDir: { value: new THREE.Vector2(0, -1) },
    uRough0: { value: 0 },
    uFarRough: { value: 0 },
    uEnvInt: { value: 1 },
    uEnvMap: { value: null },
    uReflMap: { value: reflRT ? reflRT.texture : null },
    uReflDepth: { value: reflRT ? reflRT.depthTexture : null },
    uReflMat: { value: new THREE.Matrix4() },
    uReflInv: { value: new THREE.Matrix4() },
    uPlanarOn: { value: 0 },
    uFoamPat: { value: foamPat },
    uNoise: { value: noiseTex },
    uBoat: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFoamAcc: { value: null },
    uFoamC: { value: new THREE.Vector3(0, 0, FOAM_SIZE) },
    uDepthTex: { value: null },
    uDepthRes: { value: new THREE.Vector2(1, 1) },
    uNF: { value: new THREE.Vector2(0.3, 1e4) },
    uDepthOn: { value: 0 },
  };
  if (fft) {
    uniforms.uCasc = { value: fft.cascades };
    for (let i = 0; i < 3; i++) { uniforms['uD' + i] = { value: fft.tex1[i] }; uniforms['uS' + i] = { value: fft.tex2[i] }; }
  }
  // transparent (premultiplied) so thin water shows the hull/shore beneath; drawn first among transparents (clouds are -10)
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines, transparent: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = -20;
  mesh.frustumCulled = false;
  scene.add(mesh);
  // far-field skirt: four trapezoids from the mesh edge out to ~40 km, same material. The inner edge reuses the exact
  // edge vertices of the main grid (same x/z -> same displacement), so the seam is watertight; islands up to ~4 km
  // away now sit in water instead of floating past the 2 km square.
  {
    const S = [1, 1.3, 1.8, 2.8, 5, 12, 40], n = SEGMENTS + 1, P = [], I = [];
    const e = Array.from({ length: n }, (_, i) => warp(-1 + 2 * i / SEGMENTS));
    for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
      const b = P.length / 3;
      for (const s of S) for (const t of e) {
        const a = sg * MESH_HALF * s, c = t * s;
        if (ax === 0) P.push(a, 0, c); else P.push(c, 0, a);
      }
      for (let r = 0; r < S.length - 1; r++) for (let i = 0; i < n - 1; i++) {
        const v = b + r * n + i, w = v + n;
        if ((ax === 0) === (sg > 0)) I.push(v, v + 1, w, v + 1, w + 1, w); else I.push(v, w, v + 1, v + 1, w, w + 1);   // CCW seen from above
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setIndex(I);
    const skirt = new THREE.Mesh(sg, material);
    skirt.frustumCulled = false;
    mesh.add(skirt);
  }

  // ---- sea-surface patches (bow wave): same shading/uniforms as the ocean, drawn right after it
  const patches = [];
  function makePatch(geo) {
    const m = new THREE.ShaderMaterial({ vertexShader: PATCH_VERT, fragmentShader: FRAG, uniforms: { ...uniforms, uBowAmt: { value: 0 } },
      defines: { ...defines, BOW_PATCH: 1 }, transparent: true, depthWrite: false, side: THREE.DoubleSide,   // the two sides mirror the winding
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    patches.push(m);
    const pm = new THREE.Mesh(geo, m);
    pm.renderOrder = -19; pm.frustumCulled = false; pm.userData.oceanPatch = true;
    return pm;
  }

  // ---- environment (PMREM of the sky): follow scene.environment, defines mirror what WebGLProgram would emit ----
  let envTex = null;
  function syncEnv() {
    uniforms.uEnvInt.value = scene.environmentIntensity ?? 1;
    const e = scene.environment || null;
    if (e === envTex) return;
    envTex = e;
    if (e && e.mapping === THREE.CubeUVReflectionMapping && e.image && e.image.height) {
      const h = e.image.height, mip = Math.log2(h) - 2;
      defines.USE_ENV = 1; defines.ENVMAP_TYPE_CUBE_UV = 1;
      defines.CUBEUV_MAX_MIP = mip.toFixed(1);
      defines.CUBEUV_TEXEL_WIDTH = 1 / (3 * Math.max(Math.pow(2, mip), 7 * 16));
      defines.CUBEUV_TEXEL_HEIGHT = 1 / h;
      uniforms.uEnvMap.value = e;
    } else {
      delete defines.USE_ENV; delete defines.ENVMAP_TYPE_CUBE_UV; delete defines.CUBEUV_MAX_MIP;
      delete defines.CUBEUV_TEXEL_WIDTH; delete defines.CUBEUV_TEXEL_HEIGHT;
      uniforms.uEnvMap.value = null;
    }
    material.needsUpdate = true;
    for (const m of patches) { m.defines = { ...defines, BOW_PATCH: 1 }; m.needsUpdate = true; }
  }

  // ---- persistent foam accumulation (ping-pong, scrolls with the camera snap, drifts with the wind) ----
  let foamPass = null, foamMat = null, foamRT = null, foamI = 0, foamInit = false, foamCx = 0, foamCz = 0, foamAx = 0, foamAz = 0;
  const fu = {
    uPrev: { value: null }, uCenter: { value: new THREE.Vector2() }, uShift: { value: new THREE.Vector2() },
    uDecay: { value: new THREE.Vector2(1, 1) }, uReset: { value: 1 }, uSpread: { value: 0 }, uSplash: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    uWave: uniforms.uWave, uPhase: uniforms.uPhase, uAmp: uniforms.uAmp, uFoamThr: uniforms.uFoamThr,
    uBoat: uniforms.uBoat, uWakeLen: uniforms.uWakeLen, uLee: uniforms.uLee, uLeeB: uniforms.uLeeB,
  };
  if (fft) { fu.uCasc = uniforms.uCasc; for (let i = 0; i < 3; i++) fu['uD' + i] = uniforms['uD' + i]; }
  if (floatRT) {
    const mk = () => new THREE.WebGLRenderTarget(FOAM_RES, FOAM_RES, { type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
    foamRT = [mk(), mk()];
    foamPass = createPass(renderer);
    foamMat = makePassMaterial(FOAM_FRAG, fu);
    if (fft) foamMat.defines = { USE_FFT: 1 };
  }
  let splashN = 0;
  // foam where something hits the water: radius r (m), k 0..1; shows from the next frame. Past 8 a frame the rest are dropped.
  function splash(x, z, r, k) { if (foamRT && splashN < 8) fu.uSplash.value[splashN++].set(x, z, r, k); }
  function stepFoam(camera, dt) {
    const tx = FOAM_SIZE / FOAM_RES;
    const cx = Math.round(camera.position.x / tx) * tx, cz = Math.round(camera.position.z / tx) * tx;
    const sx = foamInit ? Math.round((cx - foamCx) / tx) : 0, sz = foamInit ? Math.round((cz - foamCz) / tx) : 0;
    const w = uniforms.uWindDir.value, v = FOAM_DRIFT * curSpeed * dt / tx;
    foamAx += w.x * v; foamAz += w.y * v; // integer-texel advection: no numerical diffusion
    const ax = Math.trunc(foamAx), az = Math.trunc(foamAz);
    foamAx -= ax; foamAz -= az;
    const ox = cx + foamAx * tx, oz = cz + foamAz * tx; // the drift not yet applied (< 1 texel) slides the buffer's origin: no hop per texel
    const tau = FOAM_TAU[0] + (FOAM_TAU[1] - FOAM_TAU[0]) * sstep(3, 6, bft) + (FOAM_TAU[2] - FOAM_TAU[1]) * sstep(6, 8, bft);
    fu.uShift.value.set(sx - ax, sz - az);
    fu.uCenter.value.set(ox, oz);
    fu.uDecay.value.set(Math.exp(-dt / tau), Math.exp(-dt / WAKE_FOAM_T));
    fu.uReset.value = foamInit ? 0 : 1;
    fu.uSpread.value = Math.min(0.5, WAKE_SPREAD * dt);
    fu.uPrev.value = foamRT[foamI].texture;
    const prevRT = renderer.getRenderTarget(), ac = renderer.autoClear;
    renderer.autoClear = false;
    foamPass(foamMat, foamRT[1 - foamI]);
    for (; splashN > 0;) fu.uSplash.value[--splashN].w = 0;
    renderer.autoClear = ac;
    renderer.setRenderTarget(prevRT);
    foamI = 1 - foamI;
    foamInit = true; foamCx = cx; foamCz = cz;
    uniforms.uFoamAcc.value = foamRT[foamI].texture;
    uniforms.uFoamC.value.set(ox, oz, FOAM_SIZE);
  }

  function pushUniforms() {
    for (let i = 0; i < NW; i++) {
      uniforms.uWave.value[i].set(dx[i], dz[i], K[i], AMP[i]);
      uniforms.uPhase.value[i] = phase[i];
    }
    uniforms.uAmp.value = hs;
    uniforms.uBft.value = bft;
    uniforms.uFoamThr.value = interp(FOAM_THR_PTS, bft);
    uniforms.uWindDir.value.set(Math.sin(curDir), -Math.cos(curDir));
    uniforms.uRough0.value = 1.0e-4 * sstep(0.5, 3, bft);
    uniforms.uFarRough.value = 0.5 * (0.003 + 0.00512 * curSpeed) * COX_MUNK; // Cox-Munk mean-square slope -> GGX alpha^2
  }
  pushUniforms();

  function setWind(speed, dirRad) {
    tgtSpeed = speed;
    tgtDir = dirRad;
  }

  // wake trail ring buffer; call every frame, samples itself every WAKE_DT
  let wakeI = 0, wakeLast = -1e9;
  function pushWake(x, z, heading, speed, t) {
    if (Number.isFinite(x + z + heading + speed)) fu.uBoat.value.set(x, z, heading, speed); // live position feeds the persistent foam
    if (t - wakeLast < WAKE_DT) return;
    wakeLast = t;
    uniforms.uWakeP.value[wakeI].set(x, z, heading, speed);
    uniforms.uWakeT.value[wakeI] = t;
    wakeI = (wakeI + 1) % NT;
    // circle around everything the live samples can still raise or whiten (same terms as the vertex shader, at their largest)
    const AGE = NT * WAKE_DT + 1, L = uniforms.uWakeLen.value;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, reach = 0;
    for (let i = 0; i < NT; i++) {
      const s = uniforms.uWakeP.value[i], U = s.w;
      if (U < 0.5 || t - uniforms.uWakeT.value[i] > AGE) continue;
      x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); z0 = Math.min(z0, s.y); z1 = Math.max(z1, s.y);
      reach = Math.max(reach, 0.333 * U * AGE + 1.2 * Math.max(6.2832 * U * U / 9.81, 3));   // ring radius + 3 sigma
    }
    if (reach) uniforms.uWakeB.value.set((x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2 + reach + L.x + L.y + 11 * L.z);
    else uniforms.uWakeB.value.z = 0;
  }

  const oldKx = new Float64Array(NW), oldKz = new Float64Array(NW);
  let anchorX = 0, anchorZ = 0;
  function update(t, camera) {
    const dt = lastT === null ? 0 : clamp(t - lastT, 0, 0.1);
    lastT = t;
    if (lee && lee.version !== leeV) { leeV = lee.version; uniforms.uLee.value.needsUpdate = true; }
    // advance phases to t with the OLD params, then smooth/recompute
    for (let i = 0; i < NW; i++) phase[i] += OMEGA[i] * (t - tRef);
    tRef = t;
    const a = 1 - Math.exp(-dt / 3);
    curSpeed += (tgtSpeed - curSpeed) * a;
    let dd = Math.atan2(Math.sin(tgtDir - curDir), Math.cos(tgtDir - curDir));
    curDir += dd * a;
    // re-anchor phase: th = k d.p - phase is referenced to the world origin, so changing k or d would move the phase at a
    // distant p by d(k d).p (can exceed omega -> waves stall/reverse). Keep the phase continuous at the anchor (camera xz).
    for (let i = 0; i < NW; i++) { oldKx[i] = K[i] * dx[i]; oldKz[i] = K[i] * dz[i]; }
    computeWaves(curSpeed, curDir);
    if (camera) { anchorX = camera.position.x; anchorZ = camera.position.z; }
    for (let i = 0; i < NW; i++) phase[i] += (K[i] * dx[i] - oldKx[i]) * anchorX + (K[i] * dz[i] - oldKz[i]) * anchorZ;
    pushUniforms();
    uniforms.uTime.value = t;

    if (camera) {
      mesh.position.x = Math.round(camera.position.x / SNAP) * SNAP;
      mesh.position.z = Math.round(camera.position.z / SNAP) * SNAP;
      mesh.position.y = 0;
    }
    const fog = scene.fog;
    if (fog) {
      uniforms.fogColor.value.copy(fog.color);
      if (fog.isFogExp2) uniforms.fogParams.value.set(0, fog.density, 0);
      else uniforms.fogParams.value.set(1, fog.near, fog.far);
    }
    if (renderer) syncEnv();
    if (fft) fft.update(t, curSpeed, uniforms.uWindDir.value.x, uniforms.uWindDir.value.y, lamPeak, hs);
    if (foamRT && camera) stepFoam(camera, dt);
  }

  // ---- planar reflection (three Reflector maths): mirrored camera, oblique clip plane at y = 0, half-res HDR target ----
  const vcam = new THREE.PerspectiveCamera(); vcam.userData.mirror = true;   // lets volumetric effects (lighthouse beams) skip the reflection
  const _cp = new THREE.Vector3(), _tg = new THREE.Vector3(), _rot = new THREE.Matrix4(), _sz = new THREE.Vector2();
  const _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q = new THREE.Vector4(), _cc = new THREE.Color();
  const N_UP = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Vector3();
  const hidden = [];
  let planarEnabled = true, reflSkip = 1;
  let onMirrorCamera = null;
  function renderReflection(rend, scn, camera) {
    uniforms.uPlanarOn.value = 0;
    if (!reflRT || !planarEnabled || camera.position.y < 0.3) return;
    // In a seaway every pixel looks through its own wave slope, so a mirror image one frame old cannot be told from a fresh one:
    // render it every other frame. The shader finds it by world position (uReflMat of the frame it was drawn in), not by screen.
    if (bft > 3.5 && (reflSkip ^= 1)) { uniforms.uPlanarOn.value = 1; return; }
    rend.getDrawingBufferSize(_sz);
    const w = Math.max(16, Math.floor(_sz.x * QUALITY.refl)), h = Math.max(16, Math.floor(_sz.y * QUALITY.refl));
    if (reflRT.width !== w || reflRT.height !== h) reflRT.setSize(w, h);

    camera.updateMatrixWorld(); // main camera was moved this frame, its matrices are refreshed only inside render()
    _cp.setFromMatrixPosition(camera.matrixWorld);
    _rot.extractRotation(camera.matrixWorld);
    vcam.position.set(_cp.x, -_cp.y, _cp.z);
    _tg.set(0, 0, -1).applyMatrix4(_rot).add(_cp); _tg.y = -_tg.y;
    vcam.up.set(0, 1, 0).applyMatrix4(_rot); vcam.up.y = -vcam.up.y;
    vcam.lookAt(_tg);
    vcam.far = camera.far;
    vcam.updateMatrixWorld();
    vcam.projectionMatrix.copy(camera.projectionMatrix);
    if (onMirrorCamera) onMirrorCamera(vcam, reflRT); // pristine (non-oblique) projection here; used by clouds.prepare
    uniforms.uReflMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
    // oblique near plane = the water plane (Lengyel), so nothing below y = 0 is mirrored
    _plane.setFromNormalAndCoplanarPoint(N_UP, ZERO).applyMatrix4(vcam.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = vcam.projectionMatrix.elements;
    _q.x = (Math.sign(_clip.x) + pm[8]) / pm[0];
    _q.y = (Math.sign(_clip.y) + pm[9]) / pm[5];
    _q.z = -1;
    _q.w = (1 + pm[10]) / pm[14];
    _clip.multiplyScalar(2 / _clip.dot(_q));
    pm[2] = _clip.x; pm[6] = _clip.y; pm[10] = _clip.z + 1 - REFL_CLIP_BIAS; pm[14] = _clip.w;
    uniforms.uReflInv.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)   // the depth buffer is written with the oblique projection
      .multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse).invert();

    // hide the ocean and the Sky (the env map already holds the sky; the planar target keeps alpha 0 there, so it only adds scene objects)
    const ch = scn.children;
    hidden.length = 0;
    for (let i = 0; i < ch.length; i++) {
      const o = ch[i];
      if (o === mesh || o.userData.oceanPatch || ((o.isSky || (o.material && o.material.uniforms && o.material.uniforms.turbidity)) && o.visible)) { if (o.visible) { hidden.push(o); o.visible = false; } }
    }
    const prevRT = rend.getRenderTarget(), xr = rend.xr.enabled, sh = rend.shadowMap.autoUpdate, ca = rend.getClearAlpha();
    rend.getClearColor(_cc);
    rend.xr.enabled = false; rend.shadowMap.autoUpdate = false;
    rend.setClearColor(0x000000, 0);
    rend.setRenderTarget(reflRT);
    rend.state.buffers.depth.setMask(true);
    if (rend.autoClear === false) rend.clear();
    rend.render(scn, vcam);
    rend.setRenderTarget(prevRT);
    rend.setClearColor(_cc, ca);
    rend.xr.enabled = xr; rend.shadowMap.autoUpdate = sh;
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
    hidden.length = 0;
    uniforms.uPlanarOn.value = 1;
  }

  // ---- opaque-scene depth prepass (for thin-water transparency): every opaque, depth-writing mesh except the ocean ----
  const depthRT = renderer ? new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4) }) : null;
  if (depthRT) uniforms.uDepthTex.value = depthRT.depthTexture;
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const dcam = new THREE.PerspectiveCamera(); dcam.layers.set(DEPTH_LAYER);
  const _bb = new THREE.Box3();
  function wet(o) {   // can it be seen through water at all? Lowest point under 2 m, judged once (scenery is static, a hull stays a hull): trees, roofs, sails stay out
    if (o.userData.thinWater === undefined) {
      const b = o.isInstancedMesh ? o : o.geometry;
      if (!b.boundingBox) b.computeBoundingBox();
      o.updateWorldMatrix(true, false);
      o.userData.thinWater = b.boundingBox.isEmpty() || _bb.copy(b.boundingBox).applyMatrix4(o.matrixWorld).min.y < 2;
    }
    return o.userData.thinWater;
  }
  function renderDepth(rend, scn, camera) {
    if (!depthRT) return;
    rend.getDrawingBufferSize(_sz);
    const dw = Math.max(16, Math.ceil(_sz.x * QUALITY.depth)), dh = Math.max(16, Math.ceil(_sz.y * QUALITY.depth));   // thin-water fade only: half res is plenty
    if (depthRT.width !== dw || depthRT.height !== dh) depthRT.setSize(dw, dh);
    scn.traverse((o) => {   // ponytail: per-frame traversal picks up late-added objects (remote boats); cache if the scene gets huge
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const ok = o.isMesh && m && !m.transparent && m.colorWrite && m.depthWrite && o !== mesh && o.parent !== mesh && !o.isSky && wet(o);
      if (ok) o.layers.enable(DEPTH_LAYER); else o.layers.disable(DEPTH_LAYER);
    });
    camera.updateMatrixWorld();
    dcam.matrixWorld.copy(camera.matrixWorld); dcam.matrixWorldInverse.copy(camera.matrixWorldInverse);
    dcam.projectionMatrix.copy(camera.projectionMatrix); dcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    dcam.matrixAutoUpdate = false; dcam.matrixWorldAutoUpdate = false;
    const prevRT = rend.getRenderTarget(), bg = scn.background, ov = scn.overrideMaterial, sh = rend.shadowMap.autoUpdate, xr = rend.xr.enabled;
    scn.background = null; scn.overrideMaterial = depthMat; rend.shadowMap.autoUpdate = false; rend.xr.enabled = false;
    rend.setRenderTarget(depthRT);
    rend.clear(true, true, false);
    rend.render(scn, dcam);
    rend.setRenderTarget(prevRT);
    scn.background = bg; scn.overrideMaterial = ov; rend.shadowMap.autoUpdate = sh; rend.xr.enabled = xr;
    uniforms.uDepthRes.value.copy(_sz);
    uniforms.uNF.value.set(camera.near, camera.far);
    uniforms.uDepthOn.value = 1;
  }

  return {
    mesh, setWind, renderDepth, makePatch, pushWake, splash, setBoat: (w) => uniforms.uWakeLen.value.set(w[0], w[1], w[2]), update, renderReflection, getHeight, getNormal, getVelocity, waves: { K, dx, dz }, calmAt: calm, get hs() { return hs; },
    setLee(l) { lee = l; const t = new THREE.DataTexture(l.data, l.W, l.H, THREE.RedFormat); t.magFilter = t.minFilter = THREE.LinearFilter; uniforms.uLee.value = t; uniforms.uLeeB.value.set(...l.box); leeV = -1; },
    get onMirrorCamera() { return onMirrorCamera; }, set onMirrorCamera(f) { onMirrorCamera = f; },
    get planarReflection() { return planarEnabled; }, set planarReflection(v) { planarEnabled = !!v; },
    features: { fft: !!fft, planar: !!reflRT, persistentFoam: !!foamRT },
  };
}
