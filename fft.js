import * as THREE from 'three';

// Tessendorf FFT ocean detail, GPU only (WebGL2 float render targets).
//
// ponytail: physics split. The long swell that moves the boat is the analytic Gerstner set in water.js
// (CPU getHeight is exact). These cascades only add wavelengths < ~10 m (band edges KB), with total
// height capped at HS_FRAC (~22%) of Hs, and are NOT evaluated on the CPU. Boat buoyancy therefore
// ignores them (<= a few cm); if it ever matters, sample the c0 cascade with readRenderTargetPixels.
//
// Pipeline per update (3 cascades packed side by side in one 3N x N atlas, so every pass covers all of them):
//   spectrum pass (JONSWAP x cos-2s Hasselmann spread, evolved to time t, from a fixed gaussian noise texture)
//   -> 14 Stockham radix-2 passes (7 horizontal, 7 vertical) per chain, two chains (A, B), RGBA32F ping-pong
//   -> assemble: per cascade T1 = (Dx, h, Dz, 1-det(J)), T2 = (slope x, slope z)  (RGBA16F, mipmapped, repeat)
// Two real fields are packed in one complex FFT (ifft(F1 + i F2) = f1 + i f2), so
//   chain A texel = [h, Dx, Dz, Jxz], chain B texel = [sx, sz, Jxx, Jzz]  (J = horizontal-displacement Jacobian).

export const FFT_N = 128;
export const CASC_L = [180, 37, 7];          // patch sizes, m (non-integer ratios: no common tiling period)
export const CASC_ROT = [0.0, 0.52, -0.83];  // rad, per-cascade UV rotation (anti-tiling; spectrum is rotated to compensate)
export const KB = [0.7, 1.4, 6.0, 45.0];     // rad/m band edges: cascade i owns [KB[i], KB[i+1]]; 0.7 rad/m = lambda ~9 m
export const T_LOOP = 256;                   // s, spectrum is quantised so the field loops exactly
export const CHOP = 0.8;                     // horizontal displacement scale (0 = no choppiness)
export const HS_FRAC = 0.22;                 // cap: Hs of the FFT part <= HS_FRAC * Hs of the sea
export const ALPHA = 0.011, GAMMA = 3.3;     // JONSWAP Phillips constant / peak enhancement
const G = 9.81;
const NN = FFT_N, NA = FFT_N * 3;

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// band weight of cascade i at wavenumber k (partition of unity between neighbours)
export const bandW = (k, i) => sstep(0.7 * KB[i], 1.3 * KB[i], k) * (1 - sstep(0.7 * KB[i + 1], 1.3 * KB[i + 1], k));

// omnidirectional wavenumber spectrum S(k) [m^3], integral = height variance. wp: peak angular frequency.
export function jonswapK(k, wp) {
  const w = Math.sqrt(G * k), sg = w <= wp ? 0.07 : 0.09, r = Math.exp(-((w - wp) * (w - wp)) / (2 * sg * sg * wp * wp));
  return ALPHA * G * G / Math.pow(w, 5) * Math.exp(-1.25 * Math.pow(wp / w, 4)) * Math.pow(GAMMA, r) * 0.5 * Math.sqrt(G / k);
}
// height variance of the three windowed cascades (m^2)
export function fftVariance(wp) {
  let v = 0;
  const k0 = KB[0] * 0.5, k1 = KB[3] * 1.6, M = 96, lr = Math.log(k1 / k0) / M;
  for (let i = 0; i < M; i++) {
    const k = k0 * Math.exp((i + 0.5) * lr);
    let w2 = 0; for (let c = 0; c < 3; c++) { const b = bandW(k, c); w2 += b * b; }
    v += jonswapK(k, wp) * w2 * k * lr;
  }
  return v;
}

// ---------------------------------------------------------------------------------------------------------
const FS_VERT = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const SPEC_FRAG = /* glsl */`
#define N ${NN}
#define TWO_PI 6.28318530718
#define CHOP ${CHOP.toFixed(3)}
#define W0 ${(2 * Math.PI / T_LOOP).toFixed(9)}
uniform highp sampler2D uNoise;
uniform vec4 uCasc[3];   // L, cos, sin, -
uniform vec4 uBand;      // k band edges
uniform vec4 uSpec;      // wp, U, alpha, gamma
uniform vec2 uWind;      // world unit vector the wind blows toward (xz)
uniform vec3 uAmp;       // x: amplitude scale, z: time mod T_LOOP
uniform float uChain;    // 0: chain A, 1: chain B
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 ci(vec2 a) { return vec2(-a.y, a.x); }                     // multiply by i
float edgeW(float k, float e) { return smoothstep(0.7 * e, 1.3 * e, k); }
float specK(float k) {
  float w = sqrt(9.81 * k), wp = uSpec.x;
  float sg = w <= wp ? 0.07 : 0.09;
  float r = exp(-(w - wp) * (w - wp) / (2.0 * sg * sg * wp * wp));
  return uSpec.z * 96.2361 / pow(w, 5.0) * exp(-1.25 * pow(wp / w, 4.0)) * pow(uSpec.w, r) * 0.5 * sqrt(9.81 / k);
}
// h0(k) = xi * sqrt(S2D) * dk / 2   (xi complex gaussian, E|xi|^2 = 2)
vec2 h0(vec2 kv, vec2 xi, vec2 wd, float dk) {
  float k = length(kv);
  if (k < 1e-4) return vec2(0.0);
  float w = sqrt(9.81 * k), wp = uSpec.x;
  float sp = 11.5 * pow(uSpec.y * wp / 9.81, -2.5);                // Hasselmann: s_p = 11.5 (U/c_p)^-2.5
  float s = clamp(sp * pow(w / wp, w < wp ? 5.0 : -2.5), 1.0, 80.0);
  float ct = dot(kv, wd) / k;
  float dn = sqrt(s + 0.25) * 0.28209479 * pow(max(0.5 + 0.5 * ct, 1e-5), s);  // cos^2s(theta/2), normalised
  return xi * (sqrt(specK(k) * dn / k) * dk * 0.5);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int c = p.x / N;
  int ix = p.x - c * N, iy = p.y;
  vec4 cp = c == 0 ? uCasc[0] : (c == 1 ? uCasc[1] : uCasc[2]);
  vec2 lh = c == 0 ? uBand.xy : (c == 1 ? uBand.yz : uBand.zw);
  vec2 wd = vec2(cp.y * uWind.x - cp.z * uWind.y, cp.z * uWind.x + cp.y * uWind.y); // wind in texture space
  float dk = TWO_PI / cp.x;
  vec2 kv = dk * vec2(float(ix < N / 2 ? ix : ix - N), float(iy < N / 2 ? iy : iy - N));
  int mx = (N - ix) & (N - 1), my = (N - iy) & (N - 1);
  vec2 xa = texelFetch(uNoise, ivec2(c * N + ix, iy), 0).xy;
  vec2 xb = texelFetch(uNoise, ivec2(c * N + mx, my), 0).xy;
  vec2 ha = h0(kv, xa, wd, dk);
  vec2 hb = h0(-kv, xb, wd, dk);
  float k = length(kv), kl = max(k, 1e-4);
  float wgt = edgeW(k, lh.x) * (1.0 - edgeW(k, lh.y)) * uAmp.x;
  float phi = floor(sqrt(9.81 * kl) / W0 + 0.5) * W0 * uAmp.z;        // looping dispersion
  vec2 e = vec2(cos(phi), sin(phi));
  // h(k,t) = h0(k) e^{-i phi} + conj(h0(-k)) e^{+i phi}  (Hermitian => real field after the inverse FFT)
  vec2 H = wgt * (cmul(ha, vec2(e.x, -e.y)) + cmul(vec2(hb.x, -hb.y), e));
  vec2 iH = ci(H);
  if (uChain < 0.5) {
    vec2 Fdx = CHOP * iH * (kv.x / kl);                  // D = i k/|k| h   (moves points toward crests)
    vec2 Fdz = CHOP * iH * (kv.y / kl);
    vec2 Jxz = -CHOP * H * (kv.x * kv.y / kl);           // dDx/dz
    gl_FragColor = vec4(H + ci(Fdx), Fdz + ci(Jxz));     // [h + i Dx | Dz + i Jxz]
  } else {
    vec2 Jxx = -CHOP * H * (kv.x * kv.x / kl);           // dDx/dx
    vec2 Jzz = -CHOP * H * (kv.y * kv.y / kl);
    gl_FragColor = vec4(iH * kv.x + ci(iH * kv.y), Jxx + ci(Jzz)); // [sx + i sz | Jxx + i Jzz]
  }
}`;

// Stockham autosort radix-2, inverse (e^{+i}) unnormalised. One pass = one stage along x (uVert 0) or y (1).
const FFT_FRAG = /* glsl */`
#define N ${NN}
uniform highp sampler2D uSrc;
uniform int uNs;
uniform int uVert;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int o = uVert == 0 ? (p.x & (N - 1)) : p.y;      // output index along the transform axis
  int base = p.x - (p.x & (N - 1));                // cascade tile origin (x)
  int Ns = uNs;
  int k = o & (Ns - 1);
  int j = (o / (2 * Ns)) * Ns + k;
  int r = (o / Ns) & 1;
  ivec2 pa = uVert == 0 ? ivec2(base + j, p.y) : ivec2(p.x, j);
  ivec2 pb = uVert == 0 ? ivec2(base + j + N / 2, p.y) : ivec2(p.x, j + N / 2);
  vec4 a = texelFetch(uSrc, pa, 0);
  vec4 b = texelFetch(uSrc, pb, 0);
  float ang = 3.14159265359 * float(k) / float(Ns);
  vec2 w = vec2(cos(ang), sin(ang));
  vec2 b0 = cmul(b.xy, w), b1 = cmul(b.zw, w);
  gl_FragColor = r == 0 ? vec4(a.xy + b0, a.zw + b1) : vec4(a.xy - b0, a.zw - b1);
}`;

const ASM_FRAG = /* glsl */`
#define N ${NN}
uniform highp sampler2D uA;
uniform highp sampler2D uB;
uniform int uC;
uniform int uMode;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(uC * N, 0);
  vec4 a = texelFetch(uA, p, 0);   // h, Dx, Dz, Jxz
  vec4 b = texelFetch(uB, p, 0);   // sx, sz, Jxx, Jzz
  if (uMode == 0) {
    float det = (1.0 + b.z) * (1.0 + b.w) - a.w * a.w;
    gl_FragColor = vec4(a.y, a.x, a.z, 1.0 - det);
  } else {
    gl_FragColor = vec4(b.x, b.y, 0.0, 0.0);
  }
}`;

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function makeNoise() {
  const d = new Float32Array(NA * NN * 4), rnd = mulberry32(1337);
  for (let i = 0; i < NA * NN; i++) { // Box-Muller, complex gaussian with E|xi|^2 = 2 (xi/sqrt2 is unit)
    const r = Math.sqrt(-2 * Math.log(Math.max(rnd(), 1e-9))), a = 2 * Math.PI * rnd();
    d[i * 4] = r * Math.cos(a); d[i * 4 + 1] = r * Math.sin(a);
  }
  const t = new THREE.DataTexture(d, NA, NN, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

// fullscreen-triangle helper shared with water.js (foam accumulation)
export function createPass(renderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
  quad.frustumCulled = false;
  const qs = new THREE.Scene(); qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return (mat, target) => {
    mat.uniformsNeedUpdate = true; // same material back-to-back: force uniform re-upload
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(qs, qc);
  };
}
export const makePassMaterial = (frag, uniforms) =>
  new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });

// Returns null (after one console.warn) when float render targets are unavailable.
export function createFFT(renderer) {
  if (!renderer || !renderer.extensions || !renderer.extensions.has('EXT_color_buffer_float')) {
    console.warn('ocean: EXT_color_buffer_float unavailable, FFT detail waves disabled (Gerstner only)');
    return null;
  }
  const atlas = () => new THREE.WebGLRenderTarget(NA, NN, { type: THREE.FloatType, format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
  const outRT = () => {
    const r = new THREE.WebGLRenderTarget(NN, NN, { type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      depthBuffer: false, generateMipmaps: true });
    return r;
  };
  const A0 = atlas(), A1 = atlas(), B0 = atlas(), B1 = atlas();
  const t1 = [outRT(), outRT(), outRT()], t2 = [outRT(), outRT(), outRT()];
  const noise = makeNoise();

  const casc = CASC_L.map((L, i) => new THREE.Vector4(L, Math.cos(CASC_ROT[i]), Math.sin(CASC_ROT[i]), i + 1));
  const band = new THREE.Vector4(KB[0], KB[1], KB[2], KB[3]);
  const spec = new THREE.Vector4(1, 7, ALPHA, GAMMA);
  const wind = new THREE.Vector2(0, -1);
  const amp = new THREE.Vector3(1, 0, 0);
  const mk = makePassMaterial;
  const uSpec = { uNoise: { value: noise }, uCasc: { value: casc }, uBand: { value: band }, uSpec: { value: spec },
    uWind: { value: wind }, uAmp: { value: amp }, uChain: { value: 0 } };
  const specMat = mk(SPEC_FRAG, uSpec);
  const uFft = { uSrc: { value: null }, uNs: { value: 1 }, uVert: { value: 0 } };
  const fftMat = mk(FFT_FRAG, uFft);
  const uAsm = { uA: { value: A0.texture }, uB: { value: B0.texture }, uC: { value: 0 }, uMode: { value: 0 } };
  const asmMat = mk(ASM_FRAG, uAsm);

  const pass = createPass(renderer);
  function chain(chainId, rA, rB) {
    uSpec.uChain.value = chainId;
    pass(specMat, rA);
    let a = rA, b = rB;
    for (let ax = 0; ax < 2; ax++) {
      uFft.uVert.value = ax;
      for (let s = 0; s < 7; s++) { // log2(128)
        uFft.uSrc.value = a.texture; uFft.uNs.value = 1 << s;
        pass(fftMat, b);
        const x = a; a = b; b = x;
      }
    }
    return a; // 14 swaps: back in rA
  }

  let wpNow = 1, ampNow = 0;
  return {
    cascades: casc,                         // Vector4 (L, cos, sin, offsetSeed) x3, shared with water uniforms
    tex1: t1.map(r => r.texture),           // (Dx, h, Dz, 1-det J), mipmapped, repeat
    tex2: t2.map(r => r.texture),           // (slope x, slope z)
    get amplitude() { return ampNow; },
    get peakOmega() { return wpNow; },
    // t: seconds; U: wind m/s; wx,wz: unit vector wind blows toward; lamPeak: m; hs: sea Hs (m)
    update(t, U, wx, wz, lamPeak, hs) {
      wpNow = Math.sqrt(G * 2 * Math.PI / Math.max(lamPeak, 1));
      const hsF = 4 * Math.sqrt(fftVariance(wpNow));
      ampNow = Math.min(1, HS_FRAC * hs / (hsF + 1e-9));
      spec.set(wpNow, Math.max(U, 0.5), ALPHA, GAMMA);
      wind.set(wx, wz);
      amp.set(ampNow, 0, t % T_LOOP);
      const prevRT = renderer.getRenderTarget(), ac = renderer.autoClear;
      renderer.autoClear = false;
      const a = chain(0, A0, A1), b = chain(1, B0, B1);
      uAsm.uA.value = a.texture; uAsm.uB.value = b.texture;
      for (let c = 0; c < 3; c++) {
        uAsm.uC.value = c;
        uAsm.uMode.value = 0; pass(asmMat, t1[c]);
        uAsm.uMode.value = 1; pass(asmMat, t2[c]);
      }
      renderer.autoClear = ac;
      renderer.setRenderTarget(prevRT);
    },
  };
}
