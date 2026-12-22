// post.js - HDR finish: scene -> half-float MSAA target -> bloom pyramid + sun shafts -> graded, tone-mapped screen image.
//   post.render(scene, camera, sunDir, sunK)   sunDir: unit vector to the light, sunK: 0..1 strength of the shafts
// Materials rendered into a target stay linear (three applies tone mapping only on screen), so the whole frame is lit in one linear
// space and is tone mapped once, at the end, with renderer.toneMapping / toneMappingExposure.
import * as THREE from 'three';
import { createPass, makePassMaterial } from './fft.js';

const LEVELS = 6, BLOOM = 0.075, SHAFTS = 0.55, HDR_MAX = 60;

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
varying vec2 vUv; uniform sampler2D t; uniform vec2 sun; uniform float asp;
void main() {
  vec2 d = (sun - vUv) / 28.0; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); vec2 p = vUv + d * j; vec3 c = vec3(0.0); float w = 1.0;
  for (int i = 0; i < 28; i++) { vec3 s = min(texture2D(t, clamp(p, 0.001, 0.999)).rgb, vec3(12.0)); vec2 q = (p - sun) * vec2(asp, 1.0); c += max(s - 1.6, 0.0) * exp(-dot(q, q) * 14.0) * w; w *= 0.965; p += d; }
  gl_FragColor = vec4(c / 28.0, 1.0);
}`;
const FINAL = /* glsl */`
varying vec2 vUv; uniform sampler2D tScene, tBloom, tRays; uniform float uBloom, uRays, uTime, asp;
float h(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 c = vUv - 0.5;
  vec3 col = texture2D(tScene, vUv).rgb;
  col = mix(min(col, vec3(${HDR_MAX.toFixed(1)})), texture2D(tBloom, vUv).rgb, uBloom) + texture2D(tRays, vUv).rgb * uRays;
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

export function createPost(renderer) {
  const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  const main = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: true, samples: 4 }), rays = new THREE.WebGLRenderTarget(4, 4, opt);
  const mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, opt));
  const px = () => ({ value: new THREE.Vector2() }), U = (v) => ({ value: v });
  const down = makePassMaterial(DOWN, { t: U(null), px: px(), first: U(0) }), up = makePassMaterial(UP, { t: U(null), px: px() });
  Object.assign(up, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const ray = makePassMaterial(RAYS, { t: U(mips[1].texture), sun: px(), asp: U(1) });
  const fin = makePassMaterial(FINAL, { tScene: U(main.texture), tBloom: U(mips[0].texture), tRays: U(rays.texture), uBloom: U(BLOOM), uRays: U(0), uTime: U(0), asp: U(1) });
  for (const m of [down, up, ray]) m.toneMapped = false;
  const pass = createPass(renderer), sz = new THREE.Vector2(), v = new THREE.Vector3(), fw = new THREE.Vector3();
  function resize() {
    renderer.getDrawingBufferSize(sz); if (main.width === sz.x && main.height === sz.y) return;
    main.setSize(sz.x, sz.y); let w = sz.x, h = sz.y;
    for (const m of mips) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); m.setSize(w, h); }
    rays.setSize(mips[1].width, mips[1].height); ray.uniforms.asp.value = fin.uniforms.asp.value = sz.x / sz.y;
  }
  return {
    target: main, material: fin,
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
      if (k > 0.01) { ray.uniforms.sun.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5); pass(ray, rays); }
      for (let i = LEVELS - 1; i > 0; i--) { const s = mips[i]; up.uniforms.t.value = s.texture; up.uniforms.px.value.set(1 / s.width, 1 / s.height); pass(up, mips[i - 1]); }
      fin.uniforms.uRays.value = k * SHAFTS; fin.uniforms.uTime.value = performance.now() / 1000;
      pass(fin, null);
      renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sh;
    },
  };
}
