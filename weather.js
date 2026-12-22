// Weather on screen and in the ears; forecast.js decides what it is. Rain round the camera, squall curtains on the sea,
// lightning and thunder, and the numbers daynight.js (light, haze, sky), clouds.js and water.js draw the rest from.
//   const weather = createWeather({ scene, wind, clouds, lamps, isMuted, mobile })
//   weather.update(dt, camera, ms, dark)     // ms = shared time; before dn.update
//   weather.now { over, rain, fog, flash }   weather.report (a line for the VHF)   weather.force = 'storm' | null
// ?weather=fair|haze|fog|rain|squall|storm holds a state.
import * as THREE from 'three';
import { haze, HAZE_GLSL, wx } from './atmo.js';
import { TRACK, STATES, weatherAt, squallAt, cell, cellIndex, strikeAt, flashShape } from './forecast.js';

const MIST = 0.011, MIST_H = 13;   // fog density at the water (1/m) and scale height (m)

// for the sea shader (water.js), which includes HAZE_GLSL and vnoise first
export const SEA_WX_GLSL = /* glsl */`
float catsPaws(vec2 p, vec2 wind, float t) {
  if (uCell[0].w + uCell[1].w + uCell[2].w + uCell[3].w <= 0.0) return 0.0;
  float m = 0.0;
  for (int i = 0; i < 4; i++) if (uCell[i].w > 0.0) m = max(m, uCell[i].w * smoothstep(1.7, 0.6, distance(p, uCell[i].xy + vec2(${Math.sin(TRACK).toFixed(4)}, ${(-Math.cos(TRACK)).toFixed(4)}) * uCell[i].z * 0.35) / uCell[i].z));
  if (m <= 0.0) return 0.0;
  vec2 q = vec2(dot(p, wind) - t * 7.0, dot(p, vec2(-wind.y, wind.x)));
  return m * smoothstep(0.15, 0.75, vnoise(q * vec2(0.012, 0.03)) * 0.65 + vnoise(q * vec2(0.05, 0.11)) * 0.35 + 0.35 * m);
}
vec3 rainRings(vec3 N, vec2 p, float t, float dist) {   // two layers of drops: a ring growing out of a random spot in each cell
  float fade = uMist.z * (1.0 - smoothstep(12.0, 45.0, dist));
  if (fade <= 0.0) return N;
  vec2 push = vec2(0.0);
  for (int l = 0; l < 2; l++) {
    vec2 q = p * (l == 0 ? 2.3 : 1.7) + float(l) * 17.3, c = floor(q);
    float h = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453), age = fract(t * 1.3 + h * 7.0);
    vec2 d = fract(q) - 0.5 - (vec2(h, fract(h * 13.7)) - 0.5) * 0.4;
    float r = length(d), x = (r - age * 0.3) * 38.0;
    push += d / max(r, 1e-3) * sin(x) * exp(-x * x * 0.12) * (1.0 - age);
  }
  return normalize(N + vec3(push.x, 0.0, push.y) * 0.45 * fade);
}`;

const CURTAIN_VERT = /* glsl */`
uniform vec4 uCell[4]; uniform vec2 uDir;
varying vec3 vW; varying vec3 vC;   // x across (-1..1), y height (0..1), strength
void main() {
  vec4 c = uCell[gl_InstanceID];
  vec2 to = c.xy - cameraPosition.xz; float d = length(to); vec2 right = vec2(-to.y, to.x) / max(d, 1.0);
  vec2 xz = c.xy + right * position.x * c.z * 1.2 - uDir * 260.0 * position.y;   // the shaft leans: its foot is down-wind of the cloud
  vW = vec3(xz.x, position.y * 1280.0, xz.y);
  vC = vec3(position.x, position.y, c.w * smoothstep(0.7, 1.7, d / max(c.z, 1.0)));   // inside the cell the rain itself takes over
  gl_Position = c.w > 0.0 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const CURTAIN_FRAG = /* glsl */`
uniform vec3 fogColor, uHazeSun, uHazeGlow; uniform float uDens, uFlash;
varying vec3 vW; varying vec3 vC;
${HAZE_GLSL}
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
void main() {
  float u = vC.x * 6.0 + vC.y * 1.6 + uMist.w * 0.02;   // straight slanting shafts, falling
  float streak = n(vec2(u * 1.1, vC.y * 0.7 + uMist.w * 0.1)) * 0.5 + n(vec2(u * 3.1, vC.y * 1.6 + uMist.w * 0.4)) * 0.33 + n(vec2(u * 9.0, vC.y * 3.0 + uMist.w * 1.1)) * 0.17;
  float x = vC.x * (1.0 + (n(vec2(vC.x * 3.0, vC.y * 5.0 + uMist.w * 0.05)) - 0.5) * 0.5);   // ragged sides
  float a = vC.z * pow(max(1.0 - x * x, 0.0), 1.4) * (1.0 - smoothstep(0.7, 1.0, abs(vC.x))) * smoothstep(1.0, 0.55, vC.y + (streak - 0.5) * 0.4) * (0.35 + 1.3 * streak) * (1.1 - 0.3 * vC.y) * (0.25 + 0.75 * smoothstep(0.0, 0.09, vC.y));
  vec3 to = vW - cameraPosition; float d = length(to); vec3 dir = to / d, hz = hazeCol(fogColor, dir, uHazeSun, uHazeGlow);
  float f = 1.0 - exp(-uDens * uDens * d * d);
  vec3 col = mix(fogColor * mix(0.62, 0.34, streak) + vec3(0.5, 0.6, 0.85) * uFlash * 0.25, hz, max(f * 0.75, mistF(cameraPosition, dir, d)));
  gl_FragColor = vec4(col, clamp(a * (1.0 - 0.35 * f), 0.0, 0.9));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RAIN_VERT = /* glsl */`
attribute vec3 seed;
uniform vec3 uOff, uVel, uBox; uniform float uW; uniform vec4 uShape;   // streak seconds, least half width (m), near fade from..to (m)
varying float vA;
void main() {
  vec3 p = mod(seed * uBox + uOff - cameraPosition, uBox) - 0.5 * uBox + cameraPosition;
  vec3 to = p - cameraPosition; float d = length(to);
  vec3 side = normalize(cross(uVel, to));
  p += -uVel * uShape.x * position.y + side * position.x * max(uShape.y, d * uW);
  vA = smoothstep(uShape.z, uShape.w, d) * (1.0 - smoothstep(0.3, 0.5, d / uBox.x)) * (1.0 - position.y) * step(0.25, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RAIN_FRAG = /* glsl */`
uniform vec3 fogColor; uniform float uA;
varying float vA;
void main() {
  gl_FragColor = vec4(fogColor * 1.5 + 0.02, vA * uA);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// a forked stroke as flat ribbons, 0..1200 m high, in the xy plane (its shape is cosmetic: each player's differs)
function boltGeometry() {
  const pos = [];
  const walk = (x, y, to, n, w, drift) => {
    for (let i = 0; i < n; i++) {
      const nx = x + drift + (Math.random() - 0.5) * 130, ny = y - (y - to) / (n - i), nw = w * 0.96;
      pos.push(x - w, y, 0, x + w, y, 0, nx - nw, ny, 0, x + w, y, 0, nx + nw, ny, 0, nx - nw, ny, 0);
      if (n > 10 && i % 6 === 3) walk(nx, ny, ny * 0.55, 7, w * 0.4, i % 12 === 3 ? 40 : -40);
      x = nx; y = ny; w = nw;
    }
  };
  walk(0, 1200, 0, 26, 5, 0);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}

export function createWeather({ scene, wind, clouds, lamps, isMuted, mobile }) {
  const q = new URLSearchParams(location.search).get('weather');
  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);   // only for testing: online it would let one player dodge the squalls of a race
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const now = { over: 0, rain: 0, fog: 0, flash: 0 }, api = { now, update, report: '', force: LOCAL && STATES[q] ? q : null };
  const W = [0, 0, 0, 0, 0], here = { gust: 0, shift: 0, rain: 0 }, sample = { gust: 0, shift: 0, rain: 0 }, strike = {};
  let ms = Date.now(), squalls = 0, t = 0, struck = -1, boltOn = false;
  wind.field = (x, z) => (squalls > 0 ? squallAt(x, z, ms, TRACK, squalls, sample) : null);

  // squall curtains: one camera-facing sheet per cell, placed by the shader from uCell
  const curU = { ...wx, uDir: { value: new THREE.Vector2() }, fogColor: { value: scene.fog.color }, uDens: { value: 0 }, uFlash: { value: 0 }, uHazeSun: { value: haze.sun }, uHazeGlow: { value: haze.glow } };
  const plane = new THREE.PlaneGeometry(2, 1, 1, 8).translate(0, 0.5, 0);
  const curtains = new THREE.InstancedMesh(plane, new THREE.ShaderMaterial({ uniforms: curU, vertexShader: CURTAIN_VERT, fragmentShader: CURTAIN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }), 4);
  curtains.frustumCulled = false; curtains.visible = false; curtains.name = 'squalls'; scene.add(curtains);

  // rain: streaks in a box that travels with the camera
  const DROPS = mobile ? 3000 : 5000;
  const rg = new THREE.InstancedBufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); rg.setIndex([0, 1, 2, 2, 1, 3]);
  rg.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: DROPS * 3 }, Math.random), 3));
  const rainU = { uOff: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, -9, 0) }, uBox: { value: mobile ? new THREE.Vector3(24, 16, 24) : new THREE.Vector3(30, 20, 30) }, uW: { value: 0.0013 }, uShape: { value: mobile ? new THREE.Vector4(0.07, 0, 2, 3.5) : new THREE.Vector4(0.028, 0.004, 0.8, 2.5) }, fogColor: curU.fogColor, uA: { value: 0 } };
  const rain = new THREE.Mesh(rg, new THREE.ShaderMaterial({ uniforms: rainU, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  rain.frustumCulled = false; rain.visible = false; rain.renderOrder = 4; rain.name = 'rain'; scene.add(rain);
  let drops = 0;
  rain.onBeforeRender = (r, s, cam) => { rg.instanceCount = cam.position.y < 0 ? 0 : drops; };   // not in the sea's mirror

  const bolt = new THREE.Mesh(boltGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.5, 8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  bolt.visible = false; bolt.frustumCulled = false; bolt.name = 'bolt'; scene.add(bolt);

  // thunder (own context, like windsound.js; it follows the wind mute)
  let ctx = null, noise = null, out = null, quiet = false;
  const start = () => {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); out = ctx.createGain(); quiet = !!isMuted(); out.gain.value = quiet ? 0 : 1; out.connect(ctx.destination);   // the rumble is scheduled seconds ahead: mute it on the way out
    noise = ctx.createBuffer(1, ctx.sampleRate * 7, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0, l = 0; i < d.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; }
  };
  addEventListener('pointerdown', start); addEventListener('keydown', start);
  function thunder(dist) {
    if (!ctx || ctx.state !== 'running') return;
    const at = ctx.currentTime + dist / 343, s = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), peak = 0.9 / (1 + dist / 2500);
    s.buffer = noise; lp.type = 'lowpass'; lp.frequency.value = 120 + 900 * Math.exp(-dist / 1500);   // far thunder is all rumble
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + 0.08);
    for (let k = 1; k < 6; k++) g.gain.linearRampToValueAtTime(peak * (0.25 + Math.random() * 0.75) * (1 - k / 7), at + k * 0.7);   // rolling
    g.gain.linearRampToValueAtTime(0, at + 6.5);
    s.connect(lp); lp.connect(g); g.connect(out); s.start(at); s.stop(at + 6.8);
  }

  // the four cells nearest the camera; returns how deep under one it is
  const near = Array.from({ length: 9 }, () => ({ x: 0, z: 0, r: 0, k: 0, d: 0 })), byD = (a, b) => a.d - b.d;
  function cells(p) {
    haze.cell.fill(0);
    if (squalls <= 0) return 0;
    const [i0, j0] = cellIndex(p.x, p.z, ms, TRACK);
    let n = 0, shade = 0;
    for (const c of near) c.d = 1e12;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = near[n]; if (cell(i0 + i, j0 + j, ms, TRACK, c)) { c.d = Math.hypot(c.x - p.x, c.z - p.z); n++; } }
    near.sort(byD);
    for (let i = 0; i < 4 && near[i].d < 1e12; i++) {
      const c = near[i], k = c.k * squalls * Math.min(1, (near[4].d - c.d) / 500);   // gone before the fifth takes its place: no popping
      haze.cell.set([c.x, c.z, c.r, k], i * 4);
      shade = Math.max(shade, k * Math.min(1, Math.max(0, (1.8 - c.d / c.r) / 1.1)));
    }
    return shade;
  }

  const last = new THREE.Vector3(), vel = new THREE.Vector3(), wv = new THREE.Vector3(), v = new THREE.Vector3();
  function update(dt, camera, time, dark) {
    ms = time; t += dt;
    if (out && quiet !== !!isMuted()) { quiet = !quiet; out.gain.setTargetAtTime(quiet ? 0 : 1, ctx.currentTime, 0.05); }
    weatherAt(ms, api.force, W);
    const [wet, over, mist, sq, electric] = W, p = camera.position;
    squalls = sq;
    const shade = cells(p);
    squallAt(p.x, p.z, ms, TRACK, sq, here);
    now.over = Math.max(over, shade * 0.85); now.rain = Math.max(wet, here.rain); now.fog = mist;
    haze.mist.set([mist * MIST, MIST_H, now.rain, t % 1000]);
    for (let i = 0; i < 2; i++) { const l = lamps[i]; haze.lamp.set([l.x, l.y, l.z, mist * dark * (i ? 1.2 : 2.5)], i * 4); }

    curtains.visible = sq > 0.01;
    curU.uDir.value.set(Math.sin(wind.baseDir), -Math.cos(wind.baseDir)); curU.uDens.value = scene.fog.density;

    // rain falls with the wind; a streak shows its motion relative to the camera
    if (v.subVectors(p, last).divideScalar(Math.max(dt, 1e-3)).lengthSq() < 900) vel.lerp(v, Math.min(1, dt * 4));
    last.copy(p);
    rain.visible = now.rain > 0.01;
    if (rain.visible) {
      wind.sample(p.x, p.z, wv).multiplyScalar(0.7); wv.y = -9;
      const off = rainU.uOff.value.addScaledVector(wv, dt), box = rainU.uBox.value;
      off.x %= box.x; off.y %= box.y; off.z %= box.z;
      rainU.uVel.value.copy(wv).sub(vel);
      drops = Math.round(DROPS * Math.min(1, now.rain * 1.2)); rainU.uA.value = (0.18 + 0.2 * now.rain) * (mobile ? 1.6 : 1.15);
      if (mobile) rainU.uW.value = 1.4 / (camera.projectionMatrix.elements[5] * innerHeight);   // 1.4 CSS px wide at any distance: fatter reads as pale bars
    }

    // lightning
    strikeAt(ms, strike);
    if (strike.n !== struck && ms >= strike.t) {
      struck = strike.n;
      boltOn = electric > 0.6 && ms - strike.t < 500;
      if (boltOn) {
        thunder(Math.hypot(strike.x - p.x, strike.z - p.z));
        bolt.position.set(strike.x, 0, strike.z); bolt.scale.x = strike.n & 1 ? -1 : 1;
      }
    }
    now.flash = boltOn && !still.matches ? flashShape(ms - strike.t) : 0;
    if (now.flash < 0.005) now.flash = 0;
    clouds.uniforms.uFlash.value.set(strike.x || 0, strike.z || 0, now.flash, 0); curU.uFlash.value = now.flash;
    bolt.visible = now.flash > 0.02 && strike.fork;
    if (bolt.visible) { bolt.rotation.y = Math.atan2(p.x - strike.x, p.z - strike.z); bolt.material.opacity = Math.min(1, now.flash * 1.3); }

    api.report = electric > 0.5 ? 'Visibility moderate in rain. Thunderstorms and squalls.' : wet > 0.3 ? 'Rain, visibility moderate.'
      : mist > 0.5 ? 'Fog patches, visibility poor.' : sq > 0.5 ? 'Squalls about, gusts of fifty percent more, visibility good between them.' : mist > 0.1 ? 'Hazy, visibility moderate.' : 'Visibility good.';
  }
  return api;
}
