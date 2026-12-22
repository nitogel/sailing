import * as THREE from 'three';
import { HULL } from './yacht.js';

// Bow / gunwale spray: pooled THREE.Points, no per-frame allocations.
//   const spray = createSpray(scene);  spray.update(dt, yacht, ocean, windVec)   // windVec = true wind velocity (m/s, Y=0)
//   spray.setSun(sunDirVec3)  // optional: direction towards the sun
const N = 2000, G = 9.81;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const VERT = /* glsl */`
attribute float aSize; attribute float aAlpha;
uniform float uPx; uniform vec3 uSun;
varying float vA; varying float vLit;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPx * projectionMatrix[1][1] / max(0.1, -mv.z), 0.0, 64.0);
  vA = aAlpha;
  vec3 viewDir = normalize(position - cameraPosition);
  vLit = 0.75 + 0.25 * max(uSun.y, 0.0) + 0.9 * pow(max(dot(viewDir, uSun), 0.0), 6.0);   // forward scattering towards the sun
}`;
const FRAG = /* glsl */`
uniform vec3 uColor;
varying float vA; varying float vLit;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.2, 1.0, d)) * vA * 0.6;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor * vLit, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSpray(scene) {
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), age = new Float32Array(N).fill(1), ttl = new Float32Array(N).fill(1);
  const size = new Float32Array(N), alpha = new Float32Array(N);
  const g = new THREE.BufferGeometry();
  const pA = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const sA = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
  const aA = new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pA); g.setAttribute('aSize', sA); g.setAttribute('aAlpha', aA);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    uniforms: { uPx: { value: 800 }, uSun: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() }, uColor: { value: new THREE.Color(0.9, 0.94, 0.98) } },
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false; points.renderOrder = 3; points.name = 'spray';
  const _sz = new THREE.Vector2();
  points.onBeforeRender = (r) => { r.getDrawingBufferSize(_sz); mat.uniforms.uPx.value = _sz.y * 0.5; };
  scene.add(points);

  let cursor = 0, accBow = 0, accSide = 0, frame = 0, K = 1;   // K = boat length / 10 m: scales emitter spacing and droplet size
  const _p = new THREE.Vector3(), _bv = new THREE.Vector3(), _r = new THREE.Vector3(), _wv = new THREE.Vector3(), _om = new THREE.Vector3(), _fw = new THREE.Vector3(), _rt = new THREE.Vector3(), _lat = new THREE.Vector3();

  function emit(x, y, z, vx, vy, vz, sz, life) {
    const i = cursor; cursor = (cursor + 1) % N;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    age[i] = 0; ttl[i] = life; size[i] = sz; alpha[i] = 1;
  }
  // burst of n droplets from world point p; boat velocity bv; lateral direction (unit, world) and strength
  function burst(n, p, bv, lat, up, spread, sMul) {
    for (let k = 0; k < n; k++) {
      const r1 = Math.random(), r2 = Math.random(), r3 = Math.random();
      const l = (1 + 3 * r1) * spread, u = (1 + 4 * r2) * up;
      emit(p.x + (r3 - 0.5) * 0.4 * K, p.y, p.z + (Math.random() - 0.5) * 0.4 * K,
        bv.x * 0.5 + lat.x * l + (Math.random() - 0.5) * 1.5, u, bv.z * 0.5 + lat.z * l + (Math.random() - 0.5) * 1.5,
        (0.05 + 0.12 * r3 * r3) * sMul * Math.sqrt(K), 0.8 + 1.4 * Math.random());
    }
  }

  function update(dt, yacht, ocean, wind) {
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const t = yacht.simT;
    if (dt <= 0 || !Number.isFinite(t)) return;
    const wx = wind ? wind.x || 0 : 0, wz = wind ? wind.z || 0 : 0, tws = Math.hypot(wx, wz);
    const grp = yacht.group, q = grp.quaternion, T = yacht.telemetry, speed = T.speed || 0;
    K = (yacht.dims?.loa ?? 10) / 10;

    // ---- emission ----
    // bow waterline point (stem) -> world; its velocity = v + w x r
    _r.set(0, 0.1, HULL.bowWL); _p.copy(_r).applyQuaternion(q).add(grp.position);
    _om.copy(yacht.w).applyQuaternion(yacht.q);
    _wv.copy(_r).sub(yacht.com).applyQuaternion(yacht.q); _bv.copy(_om).cross(_wv).add(yacht.vel);
    const wh = ocean.getHeight(_p.x, _p.z, t), wvel = ocean.getVelocity(_p.x, _p.z, t);
    const rel = _bv.y - wvel.y, d = wh - _p.y;                // d > 0: stem waterline point is under water
    const near = 1 - smooth(0.2, 0.9, Math.abs(d));
    _fw.set(0, 0, -1).applyQuaternion(q); _fw.y = 0; _fw.normalize(); _rt.set(-_fw.z, 0, _fw.x);
    const slam = near * smooth(1.0, 3.5, -rel) * (0.5 + 0.5 * smooth(0, 4, speed));         // bow driving into the water
    const cont = smooth(2.57, 6, speed) * smooth(7, 11, tws) * Math.max(near, 0.35);            // > 5 kn in Bft 5+
    accBow += dt * (260 * slam + 70 * cont);
    const nb = Math.min(Math.floor(accBow), 120); accBow -= Math.floor(accBow);
    if (nb > 0) {
      const sMul = 1 + slam;
      for (let k = 0; k < nb; k++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        burst(1, _p, _bv, _lat.copy(_rt).multiplyScalar(side), 1.2 + 2.0 * slam + 0.3 * speed, 1 + slam, sMul);
      }
    }
    // gunwale dipping when heeled
    const zs = [-2.6 * K, -0.8 * K, 1.0 * K];
    for (const sx of [-1, 1]) {
      for (const z of zs) {
        _r.set(sx * HULL.beam(z), HULL.sheerY(z), z); _wv.copy(_r).applyQuaternion(q).add(grp.position);
        const h = ocean.getHeight(_wv.x, _wv.z, t) - _wv.y;        // >-0.15: rail at/under the water
        if (h > -0.15) { const k = smooth(-0.15, 0.4, h) * smooth(1, 4, speed); if (k > 0.01) { accSide += dt * 60 * k; if (accSide >= 1) { accSide -= 1; burst(1, _wv, yacht.vel, _lat.copy(_rt).multiplyScalar(sx), 1.0 + 0.4 * speed * k, 0.8, 0.9); } } }
      }
    }

    // ---- integration ----
    frame++;
    const hBoat = ocean.getHeight(grp.position.x, grp.position.z, t) + 3.0;
    for (let i = 0; i < N; i++) {
      if (age[i] >= ttl[i]) { size[i] = 0; continue; }
      const a = age[i] += dt, k = a / ttl[i], i3 = i * 3;
      const drag = clamp(0.02 / Math.max(0.03, size[i]), 0.25, 1.2) * dt;     // small droplets follow the wind faster
      vel[i3] += (wx - vel[i3]) * drag;
      vel[i3 + 1] += -G * dt + (0 - vel[i3 + 1]) * drag * 0.3;
      vel[i3 + 2] += (wz - vel[i3 + 2]) * drag;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      if (!(pos[i3 + 1] === pos[i3 + 1])) { age[i] = ttl[i]; size[i] = 0; continue; }
      if (pos[i3 + 1] < hBoat && ((i + frame) & 1) === 0 && vel[i3 + 1] < 0 && pos[i3 + 1] < ocean.getHeight(pos[i3], pos[i3 + 2], t)) { age[i] = ttl[i]; size[i] = 0; continue; }
      alpha[i] = Math.min(1, a * 10) * (1 - k * k);
    }
    pA.needsUpdate = sA.needsUpdate = aA.needsUpdate = true;
  }
  return { update, points, setSun: (v) => mat.uniforms.uSun.value.copy(v).normalize(), get count() { let c = 0; for (let i = 0; i < N; i++) if (age[i] < ttl[i]) c++; return c; } };
}
