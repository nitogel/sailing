// post.js - HDR finish: scene -> half-float MSAA target -> bloom pyramid + sun shafts -> graded, tone-mapped screen image.
//   post.render(scene, camera, sunDir, sunK)   sunDir: unit vector to the light, sunK: 0..1 strength of the shafts
// Materials rendered into a target stay linear (three applies tone mapping only on screen), so the whole frame is lit in one linear
// space and is tone mapped once, at the end, with renderer.toneMapping / toneMappingExposure.
import * as THREE from 'three';
import { createPass, makePassMaterial } from './fft.js';

const LEVELS = 6, BLOOM = 0.075, SHAFTS = 0.45, HDR_MAX = 60;

// 13-tap downsample (Jimenez): stable under motion; the first level also weighs down lone sparks (glitter) that would flicker
const DOWN = /* glsl */`
varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
vec3 s(float x, float y) { vec3 c = texture2D(t, vUv + vec2(x, y) * px).rgb; return all(lessThan(c, vec3(1.0e6))) ? min(c, vec3(${HDR_MAX.toFixed(1)})) : vec3(0.0); }   // a NaN / inf pixel must not spread through the pyramid
float w(vec3 c) { return first > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : 1.0; }
void main() {
  vec3 a = s(-2.,2.), b = s(0.,2.), c = s(2.,2.), d = s(-2.,0.), e = s(0.,0.), f = s(2.,0.), g = s(-2.,-2.), h = s(0.,-2.), i = s(2.,-2.), j = s(-1.,1.), k = s(1.,1.), l = s(-1.,-1.), m = s(1.,-1.);
  vec3 q0 = (j + k + l + m) * .25, q1 = (a + b + d + e) * .25, q2 = (b + c + e + f) * .25, q3 = (d + e + g + h) * .25, q4 = (e + f + h + i) * .25;
  float w0 = .5 * w(q0), w1 = .125 * w(q1), w2 = .125 * w(q2), w3 = .125 * w(q3), w4 = .125 * w(q4);
  gl_FragColor = vec4(max((q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4), 0.0), 1.0);
}`;
const UP = /* glsl */`
varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
void main() {
  vec3 c = texture2D(t, vUv).rgb * 4.0;
  c += (texture2D(t, vUv + vec2(px.x, 0.)).rgb + texture2D(t, vUv - vec2(px.x, 0.)).rgb + texture2D(t, vUv + vec2(0., px.y)).rgb + texture2D(t, vUv - vec2(0., px.y)).rgb) * 2.0;
  c += texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv + vec2(-px.x, px.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 0.85);   // alpha = how much of the wider level is kept (blending below)
}`;
// light shafts: the bright part of the image smeared away from the sun; sails, clouds and hills cut dark rays into it
const RAYS = /* glsl */`
varying vec2 vUv; uniform sampler2D t; uniform vec2 sun; uniform float asp, thr;
void main() {
  vec2 d = (sun - vUv) / 28.0; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); vec2 p = vUv + d * j; vec3 c = vec3(0.0); float w = 1.0;
  for (int i = 0; i < 28; i++) { vec3 s = min(texture2D(t, clamp(p, 0.001, 0.999)).rgb, vec3(12.0)); vec2 q = (p - sun) * vec2(asp, 1.0); c += max(s - thr, 0.0) * exp(-dot(q, q) * 14.0) * w; w *= 0.965; p += d; }
  gl_FragColor = vec4(c / 28.0, 1.0);
}`;
// ---- water on the lens: a few drops that bend the image behind them, slide down and dry ----
const DROPS = 18;
const FINAL = /* glsl */`
varying vec2 vUv; uniform sampler2D tScene, tBloom, tRays; uniform float uBloom, uRays, uTime, asp;
uniform int uWet; uniform vec4 uDrop[${DROPS}], uDrip[${DROPS}];   // x, y (uv), radius (of the height), strength | trail length, shape seed
// -> xy: where to look instead (uv offset), z: inside a drop 0..1, w: brightness
vec4 wet(vec2 uv) {
  vec4 o = vec4(0.0, 0.0, 0.0, 1.0);
  for (int i = 0; i < uWet; i++) {
    vec4 D = uDrop[i], E = uDrip[i];
    vec2 d = (uv - D.xy) * vec2(asp, 1.0);
    float r = D.z;
    if (abs(d.x) > r * 1.6 || d.y < -r * 1.6 || d.y > r * 1.6 + E.x) continue;
    if (d.y > 0.0 && d.y < E.x) {   // the wet track a sliding drop leaves
      float w = r * 0.45 * (1.0 - 0.5 * d.y / E.x), x = d.x + sin(d.y * 130.0 + E.y * 40.0) * r * 0.12, t = (1.0 - smoothstep(0.4, 1.0, abs(x) / w)) * (1.0 - d.y / E.x) * D.w;
      o.x -= x / asp * t * 1.4; o.w += 0.05 * t * sign(x);
    }
    d.y *= d.y > 0.0 ? 0.86 : 1.08;   // a little heavier at the bottom
    float a = atan(d.y, d.x), q = length(d) / (r * (1.0 + 0.16 * sin(2.0 * a + E.y * 6.3) + 0.11 * sin(3.0 * a + E.y * 17.0)));
    if (q >= 1.0) continue;
    float m = (1.0 - smoothstep(0.68, 1.0, q)) * D.w;
    o.xy -= d / vec2(asp, 1.0) * (0.3 + 0.9 * q * q) * m;   // a drop is a tiny lens: it gathers the picture, most at the rim
    o.z = max(o.z, m);
    o.w *= 1.0 - 0.2 * smoothstep(0.5, 0.85, q) * m;                                              // dark rim
    o.w += 0.1 * m * smoothstep(0.5, 0.0, length(d / r - vec2(-0.2, -0.45))) + 0.14 * m * smoothstep(0.3, 0.0, length(d / r - vec2(0.15, 0.5)));   // light gathered low, a glint on top
  }
  return o;
}
float h(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 c = vUv - 0.5;
  vec4 w = uWet > 0 ? wet(vUv) : vec4(0.0, 0.0, 0.0, 1.0);
  vec2 uv = vUv + w.xy;
  vec3 col = texture2D(tScene, uv).rgb;
  if (w.z > 0.0) {   // out of focus, as something this close to the glass is
    vec2 e = vec2(0.006 / asp, 0.006) * w.z;
    col = 0.2 * (col + texture2D(tScene, uv + e).rgb + texture2D(tScene, uv - e).rgb + texture2D(tScene, uv + vec2(e.x, -e.y)).rgb + texture2D(tScene, uv - vec2(e.x, -e.y)).rgb);
  }
  // four taps between texels average 4 x 4 of them: that is the period of the noise the rays are marched with, which else shows as a hatching
  vec2 tx = 1.0 / vec2(textureSize(tRays, 0)); vec3 rays = (texture2D(tRays, uv + tx).rgb + texture2D(tRays, uv - tx).rgb + texture2D(tRays, uv + vec2(tx.x, -tx.y)).rgb + texture2D(tRays, uv + vec2(-tx.x, tx.y)).rgb) * 0.25;
  col = (mix(min(col, vec3(${HDR_MAX.toFixed(1)})), texture2D(tBloom, uv).rgb, uBloom) + rays * uRays) * w.w;
  col *= 1.0 - 0.42 * smoothstep(0.25, 1.05, length(c * vec2(mix(1.0, asp, 0.5), 1.0)) * 1.25);   // lens falloff
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  // grade: a little contrast and colour, cool shadows against warm highlights
  vec3 g = gl_FragColor.rgb; float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, 1.14); g = mix(g, g * g * (3.0 - 2.0 * g), 0.16);
  g *= mix(vec3(0.965, 0.995, 1.05), vec3(1.03, 1.0, 0.96), smoothstep(0.03, 0.6, l));
  gl_FragColor.rgb = max(g, 0.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (h(gl_FragCoord.xy + fract(uTime) * 71.0) - 0.5) / 128.0;   // fine grain, also hides banding in the sky
}`;

// splash(n): n drops land. update(dt, rain 0..1, hide): rain adds its own; each runs and dries within several seconds.
function createLens(U) {
  const D = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, r: 0, v: 0, age: 0, life: 0, top: 0, wait: 0, seed: 0 }));
  const A = U.uDrop.value, B = U.uDrip.value;
  let next = 0;
  function add(small) {
    const p = D.find(d => d.age >= d.life); if (!p) return;
    const r = Math.random();
    p.x = Math.random(); p.y = 0.12 + 0.86 * Math.random(); p.r = 0.006 + (small ? 0.012 : 0.028) * r * r;
    p.age = 0.05; p.life = 3 + 4 * Math.random(); p.v = 0; p.wait = 0.2 + 1.5 * Math.random(); p.top = p.y; p.seed = Math.random();
  }
  return {
    splash(n) { for (let i = 0; i < n; i++) add(i > n / 2); },
    update(dt, rain, hide) {
      if (rain > 0.03 && (next -= dt * rain) <= 0) { next = 0.25 + 0.5 * Math.random(); add(Math.random() < 0.7); }
      let n = 0;
      for (const p of D) {
        if (p.age >= p.life) continue;
        p.age += dt;
        if (p.r > 0.017) {   // heavy enough to run: it sticks, lets go, slides, sticks again
          if ((p.wait -= dt) <= 0) { p.wait = 0.25 + 1.2 * Math.random(); p.v = Math.random() < 0.65 ? (p.r - 0.012) * (3 + 6 * Math.random()) : 0; }
          p.v *= Math.exp(-1.8 * dt); p.y -= p.v * dt;
        }
        p.top = Math.max(p.y, p.top - dt * 0.035);
        const k = p.age / p.life, a = Math.min(1, p.age * 25) * (1 - Math.max(0, (k - 0.55) / 0.45));
        if (p.y < -0.05) p.age = p.life;
        if (hide || a <= 0) continue;
        A[n].set(p.x, p.y, p.r * (1 - 0.3 * k), a * 0.95); B[n].set(p.top - p.y, p.seed, 0, 0); n++;
      }
      U.uWet.value = n;
    },
  };
}

export function createPost(renderer) {
  const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const main = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: true, samples: 4 }), rays = new THREE.WebGLRenderTarget(4, 4, opt);
  const mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, opt));
  const px = () => ({ value: new THREE.Vector2() }), U = (v) => ({ value: v });
  const down = makePassMaterial(DOWN, { t: U(null), px: px(), first: U(0) }), up = makePassMaterial(UP, { t: U(null), px: px() });
  Object.assign(up, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const ray = makePassMaterial(RAYS, { t: U(mips[1].texture), sun: px(), asp: U(1), thr: U(3.5) });
  const fin = makePassMaterial(FINAL, { tScene: U(main.texture), tBloom: U(mips[0].texture), tRays: U(rays.texture), uBloom: U(BLOOM), uRays: U(0), uTime: U(0), asp: U(1),
    uWet: U(0), uDrop: U(Array.from({ length: DROPS }, () => new THREE.Vector4())), uDrip: U(Array.from({ length: DROPS }, () => new THREE.Vector4())) });
  for (const m of [down, up, ray]) m.toneMapped = false;
  const pass = createPass(renderer), sz = new THREE.Vector2(), v = new THREE.Vector3(), fw = new THREE.Vector3();
  function resize() {
    renderer.getDrawingBufferSize(sz); if (main.width === sz.x && main.height === sz.y) return;
    main.setSize(sz.x, sz.y); let w = sz.x, h = sz.y;
    for (const m of mips) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); m.setSize(w, h); }
    rays.setSize(mips[1].width, mips[1].height); ray.uniforms.asp.value = fin.uniforms.asp.value = sz.x / sz.y;
  }
  return {
    target: main, material: fin, lens: createLens(fin.uniforms),
    render(scene, camera, sunDir, sunK) {
      resize();
      renderer.setRenderTarget(main); renderer.render(scene, camera);
      const ac = renderer.autoClear, sh = renderer.shadowMap.autoUpdate; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
      for (let i = 0; i < LEVELS; i++) {
        const s = i ? mips[i - 1] : main; down.uniforms.t.value = s.texture; down.uniforms.px.value.set(1 / s.width, 1 / s.height); down.uniforms.first.value = i ? 0 : 1; pass(down, mips[i]);
      }
      // shafts: only while the light is ahead and near the frame
      camera.getWorldDirection(fw); v.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
      const off = Math.max(Math.abs(v.x), Math.abs(v.y)), k = fw.dot(sunDir) > 0.1 ? sunK * Math.min(1, Math.max(0, (1.7 - off) / 0.7)) : 0;
      if (k > 0.01) { ray.uniforms.sun.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5); ray.uniforms.thr.value = 1.8 + 1.7 * THREE.MathUtils.smoothstep(sunDir.y, 0.1, 0.3); pass(ray, rays); }
      for (let i = LEVELS - 1; i > 0; i--) { const s = mips[i]; up.uniforms.t.value = s.texture; up.uniforms.px.value.set(1 / s.width, 1 / s.height); pass(up, mips[i - 1]); }
      fin.uniforms.uRays.value = k * SHAFTS; fin.uniforms.uTime.value = performance.now() / 1000;
      pass(fin, null);
      renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sh;
    },
  };
}
