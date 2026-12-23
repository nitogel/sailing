import * as THREE from 'three';
import { HULL } from './yacht.js';

// Bow / gunwale spray and blown crest mist: pooled instanced quads, no per-frame allocations.
//   const spray = createSpray(scene, mobile);  spray.update(dt, yacht, ocean, windVec)   // windVec = true wind velocity (m/s, Y=0)
//   spray.setSun(sunDirVec3)  // optional: direction towards the sun
//   spray.emit(x, y, z, vx, vy, vz, size, life, opacity, sheet)  // water from elsewhere (dolphins.js); call before update. spray.rate: scale your counts by it
// Water, not puffs: single drops are thin glints stretched along their motion; a "sheet" is a quad of speckled water that
// tears into ever smaller drops as it flies. Nothing here is soft and round (that read as steam).
const G = 9.81;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const VERT = /* glsl */`
attribute vec3 aPos, aVel; attribute vec4 aData;   // size (m), opacity, age 0..1, seed (< 0: sheet)
uniform float uPx; uniform vec3 uSun;
varying vec2 vQ; varying vec4 vD; varying float vLit;
void main() {
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  vec3 v = mat3(viewMatrix) * aVel;
  float sheet = step(aData.w, 0.0), sp = length(v.xy);
  vec2 dir = sp > 1e-3 ? v.xy / sp : vec2(0.0, 1.0);
  float px = -mv.z / (uPx * projectionMatrix[1][1]);              // metres per pixel at this depth
  float wid = max(aData.x * (1.0 + sheet * aData.z * 1.6), 1.3 * px);
  float len = wid + min(sp * mix(0.022, 0.05, sheet), 0.6);       // motion blur / a sheet drawn out along its flight
  mv.xy += dir * position.x * len + vec2(-dir.y, dir.x) * position.y * wid;
  gl_Position = projectionMatrix * mv;
  vQ = position.xy * 2.0;
  float cover = mix(clamp(aData.x / wid, 0.25, 1.0), 1.0, sheet);   // a drop below a pixel is fainter, not bigger
  vD = vec4(aData.y * cover, aData.z, abs(aData.w), sheet);
  vec3 viewDir = normalize(aPos - cameraPosition);
  vLit = 1.45 + 0.4 * max(uSun.y, 0.0) + 1.6 * pow(max(dot(viewDir, uSun), 0.0), 8.0);   // water flashes against the sun
}`;
const FRAG = /* glsl */`
uniform vec3 uColor;
varying vec2 vQ; varying vec4 vD; varying float vLit;
float h(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float r = length(vQ), a, lit = vLit;
  if (vD.w > 0.5) {
    vec2 p = vQ * vec2(2.6, 4.2) + vD.z * 97.0;
    float k = vD.y, fine = n(p * 2.3), big = n(p * 0.8 + 7.0);
    float cut = mix(0.36, 0.76, k);                                // the speckle thins out: the sheet tears apart
    float m = fine * 0.65 + big * 0.35;
    a = smoothstep(cut, cut + 0.12, m) * (1.0 - smoothstep(0.45, 1.0, r + (big - 0.5) * 0.6));
    lit *= 0.75 + 0.6 * smoothstep(cut, cut + 0.3, m);             // bright cores, dimmer thin water
  } else a = 1.0 - smoothstep(0.55, 1.0, r);
  a *= vD.x;
  if (a < 0.015) discard;
  gl_FragColor = vec4(uColor * lit, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSpray(scene, mobile = false) {
  const N = mobile ? 500 : 2400, RATE = mobile ? 0.3 : 1;
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), data = new Float32Array(N * 4);
  const age = new Float32Array(N).fill(1), ttl = new Float32Array(N).fill(1), size = new Float32Array(N), op = new Float32Array(N), seed = new Float32Array(N);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const inst = (a, n) => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
  const pA = inst(pos, 3), vA = inst(vel, 3), dA = inst(data, 4);
  g.setAttribute('aPos', pA); g.setAttribute('aVel', vA); g.setAttribute('aData', dA);
  g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    uniforms: { uPx: { value: 400 }, uSun: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() }, uColor: { value: new THREE.Color(0.9, 0.94, 0.98) } },
  });
  const points = new THREE.Mesh(g, mat);
  points.frustumCulled = false; points.renderOrder = 3; points.name = 'spray'; points.userData.bursts = 0;
  const _sz = new THREE.Vector2();
  points.onBeforeRender = (r, s, camera) => {
    r.getDrawingBufferSize(_sz); mat.uniforms.uPx.value = _sz.y * 0.5;
    g.instanceCount = camera.userData.mirror ? 0 : N;            // too small to matter in the water reflection
  };
  scene.add(points);

  let cursor = 0, accBow = 0, accSide = 0, accMist = 0, cool = 0, peak = 0, frame = 0, K = 1;   // K = boat length / 10 m: scales emitter spacing and droplet size
  const _p = new THREE.Vector3(), _bv = new THREE.Vector3(), _r = new THREE.Vector3(), _wv = new THREE.Vector3(), _om = new THREE.Vector3(), _fw = new THREE.Vector3(), _rt = new THREE.Vector3(), _lat = new THREE.Vector3(), _e = new THREE.Vector3();
  const rnd = (a, b) => a + Math.random() * (b - a);

  function emit(x, y, z, vx, vy, vz, sz, life, opacity, sheet) {
    const i = cursor; cursor = (cursor + 1) % N;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    age[i] = 0; ttl[i] = life; size[i] = sz; op[i] = opacity; seed[i] = (sheet ? -1 : 1) * (0.01 + Math.random());
  }
  // n drops (or sheets) from world point p; boat velocity bv; lateral direction (unit, world); up speed; position jitter
  function burst(n, p, bv, lat, up, jit, sheet) {
    for (let k = 0; k < n; k++) {
      const l = rnd(0.3, 2.6), u = up * rnd(0.35, 1.25);
      const vx = bv.x * 0.75 + lat.x * l + rnd(-0.8, 0.8), vz = bv.z * 0.75 + lat.z * l + rnd(-0.8, 0.8);
      const x = p.x + rnd(-jit, jit), y = p.y + rnd(0, 0.5 * jit), z = p.z + rnd(-jit, jit);
      if (sheet) emit(x, y, z, vx, u * 0.8, vz, rnd(0.35, 0.9) * Math.sqrt(K), rnd(0.6, 1.3), rnd(0.75, 1.0), true);
      else emit(x, y, z, vx * rnd(0.8, 1.2), u, vz * rnd(0.8, 1.2), (0.022 + 0.05 * Math.random() ** 2) * K ** 0.3, rnd(0.6, 1.8), rnd(0.65, 1.0), false);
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
    const near = 1 - smooth(0.3, 1.1, -d);                   // only a bow lifted clear throws nothing
    _fw.set(0, 0, -1).applyQuaternion(q); _fw.y = 0; _fw.normalize(); _rt.set(-_fw.z, 0, _fw.x);
    const lee = wx * _rt.x + wz * _rt.z >= 0 ? 1 : -1;        // +1: the wind blows toward starboard
    // how hard the bow is coming down on the water. Measured upwind (stem waterline, m/s): 95th percentile ~0.6 at 8 m/s of
    // wind, 0.5 at 13, 0.8 at 18, so the threshold is low in a breeze and high in light air. A long overhanging bow moves
    // faster against the water (J-class about 2.3x the sloop), hence the scale with length.
    const sc = Math.max(1, K) ** 0.6, thr = (0.75 - 0.33 * smooth(8, 13, tws)) * sc;
    const down = near * -rel * smooth(1, 3.5, speed) * smooth(5, 7.5, tws);   // nothing in a calm or at anchor
    const slam = smooth(thr, thr + 0.6 * sc, down);
    const cont = smooth(2.3, 5.5, speed) * smooth(5, 11, tws) * Math.max(near, 0.35);
    _p.y = Math.max(_p.y, wh) + 0.15 * K;
    cool -= dt;
    if (down > thr && cool <= 0) peak = Math.max(peak, down);
    if (peak && down < peak * 0.85) {          // the plunge has bottomed out: one sea thrown up, sized by the impact
      const hit = smooth(thr - 0.1 * sc, thr + 0.4 * sc, peak); peak = 0; cool = rnd(2.5, 4); points.userData.bursts++;
      const up = (4.4 + 3.4 * hit) * K ** (K < 1 ? 0.6 : 0.25);   // a dinghy throws it no higher than her boom
      const much = RATE * Math.sqrt(K) * (0.25 + 0.75 * smooth(7, 15, tws));
      // most of it off the windward bow, so it flies across the foredeck to leeward; wings thrown outboard on both sides show
      // past the hull and the sails from astern
      for (const [side, share, out] of [[-lee, 1, -0.25], [lee, 0.6, 1.4], [-lee, 0.35, 1.2]]) {
        _lat.copy(_rt).multiplyScalar(side * HULL.beam(HULL.bowWL + 1.2 * K));
        _e.copy(_p).add(_lat);
        _lat.copy(_rt).multiplyScalar(side * out);
        burst(Math.round((18 + 34 * hit) * share * much), _e, _bv, _lat, up, 0.4 * K, true);
        burst(Math.round((180 + 300 * hit) * share * much), _e, _bv, _lat, up * 1.15, 0.45 * K, false);
      }
    }
    accBow += dt * (60 * slam + 90 * cont) * RATE;
    for (; accBow >= 1; accBow--) {
      const side = Math.random() < 0.5 ? -1 : 1;
      burst(1, _p, _bv, _lat.copy(_rt).multiplyScalar(side), (1.0 + 1.2 * slam + 0.25 * speed) * K ** 0.25, 0.2 * K, Math.random() < 0.06);
    }
    // gunwale dipping when heeled
    const zs = [-2.6 * K, -0.8 * K, 1.0 * K];
    for (const sx of [-1, 1]) {
      for (const z of zs) {
        _r.set(sx * HULL.beam(z), HULL.sheerY(z), z); _wv.copy(_r).applyQuaternion(q).add(grp.position);
        const h = ocean.getHeight(_wv.x, _wv.z, t) - _wv.y;        // >-0.15: rail at/under the water
        if (h > -0.15) {
          const k = smooth(-0.15, 0.4, h) * smooth(1, 4, speed);
          if (k > 0.01 && (accSide += dt * 90 * k * RATE) >= 1) { accSide -= 1; burst(1, _wv, yacht.vel, _lat.copy(_rt).multiplyScalar(sx), 0.8 + 0.3 * speed * k, 0.2, Math.random() < 0.12); }
        }
      }
    }
    // strong wind (Bft 6+) tears the crests around the boat into blown spray
    accMist = Math.min(accMist + dt * smooth(10, 18, tws) * 40 * RATE, 3);
    if (accMist >= 1) {
      const amp = ocean.mesh.material.uniforms.uAmp.value;
      for (; accMist >= 1; accMist--) {
        const a = Math.random() * 6.2832, r = rnd(6, 45), x = grp.position.x + Math.cos(a) * r, z = grp.position.z + Math.sin(a) * r;
        const h = ocean.getHeight(x, z, t);
        if (h < 0.28 * amp) continue;                          // crests only
        for (let k = 0; k < 14; k++) {
          const u = rnd(-1.2, 1.2), sheet = k < 3;
          emit(x - wz / tws * u + rnd(-0.3, 0.3), h + rnd(0, 0.3), z + wx / tws * u + rnd(-0.3, 0.3),
            wx * rnd(0.35, 0.65), rnd(0.4, 1.8), wz * rnd(0.35, 0.65),
            sheet ? rnd(0.4, 0.9) : rnd(0.02, 0.05), rnd(0.5, 1.3), sheet ? 0.3 : 0.55, sheet);
        }
      }
    }

    // ---- integration ----
    frame++;
    const hBoat = ocean.getHeight(grp.position.x, grp.position.z, t) + 3.0;
    for (let i = 0; i < N; i++) {
      if (age[i] >= ttl[i]) { data[i * 4] = data[i * 4 + 1] = 0; continue; }
      const a = age[i] += dt, k = Math.min(a / ttl[i], 1), i3 = i * 3;
      const drag = (seed[i] < 0 ? 0.6 : clamp(0.02 / size[i], 0.25, 1.2)) * dt;     // fine water follows the wind sooner
      vel[i3] += (wx - vel[i3]) * drag;
      vel[i3 + 1] += -G * dt + (0 - vel[i3 + 1]) * drag * 0.3;
      vel[i3 + 2] += (wz - vel[i3 + 2]) * drag;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      if (!(pos[i3 + 1] === pos[i3 + 1])) { age[i] = ttl[i]; data[i * 4] = data[i * 4 + 1] = 0; continue; }
      if (pos[i3 + 1] < hBoat && ((i + frame) & 1) === 0 && vel[i3 + 1] < 0 && pos[i3 + 1] < ocean.getHeight(pos[i3], pos[i3 + 2], t)) { age[i] = ttl[i]; data[i * 4] = data[i * 4 + 1] = 0; continue; }
      data[i * 4] = size[i]; data[i * 4 + 1] = op[i] * Math.min(1, a * 14) * (1 - k * k); data[i * 4 + 2] = k; data[i * 4 + 3] = seed[i];
    }
    pA.needsUpdate = vA.needsUpdate = dA.needsUpdate = true;
  }
  return { update, emit, rate: RATE, points, setSun: (v) => mat.uniforms.uSun.value.copy(v).normalize(), get count() { let c = 0; for (let i = 0; i < N; i++) if (age[i] < ttl[i]) c++; return c; } };
}
