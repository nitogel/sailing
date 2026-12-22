// lighthouse.js - stone lighthouse on a headland of Hill A, with rotating beams and a flare.
// API: createLighthouse(scene, groundHeight, islandSpecs) -> { group, update(t, camera), position, site, darkness }
//   position = Vector3 of the lantern (world). Add `group` is done here (scene.add).
//   Characteristic Fl(2) 10s: two opposite beam pairs, the pairs 36 deg apart, one rev per 20 s.
//   `darkness` (0..1) is derived from scene.fog.color luminance each frame; assign a number to override, null = auto.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const LH = {
  tower: 22, rBase: 3.4, rTop: 2.2, lanternY: 24.1, period: 20, pairOffset: 36 * Math.PI / 180,
  beamLen: 1500, beamHalfAngle: 3.5 * Math.PI / 180, tilt: 0.02, eyeH: 3,
};

// ---------------------------------------------------------------- placement
// Line of sight from (fx,fz) at height eye to the lantern: terrain must stay below the line.
export function lineOfSight(groundHeight, fx, fz, eye, tx, tz, ty, margin = 1) {
  const n = 240, d = Math.hypot(tx - fx, tz - fz);
  for (let i = 1; i < n; i++) {
    const k = i / n; if (d * (1 - k) < 15) break;     // skip the lighthouse's own foot
    if (groundHeight(fx + (tx - fx) * k, fz + (tz - fz) * k) > eye + (ty - eye) * k - margin) return false;
  }
  return true;
}

// Best headland point: ground 4..25 m, gentle slope, faces `from` and open sea, visible from `from`.
export function findLighthouseSite(groundHeight, specs, opts = {}) {
  const from = opts.from || { x: 0, z: 0 };
  const list = [specs.find((s) => s.name === opts.island || s.name === 'Hill A'), ...specs].filter(Boolean);
  for (const I of list) {
    const cands = [];
    for (let a = 0; a < 360; a += 1.5) {
      const th = a * Math.PI / 180, dx = Math.cos(th), dz = Math.sin(th);
      let seen = false;
      for (let r = I.cut; r > 0; r -= 2) {                         // march inland from open water
        const x = I.x + dx * r, z = I.z + dz * r, h = groundHeight(x, z);
        if (h < 4) { if (h < 0) seen = true; continue; }
        if (!seen) break;                                           // not coming from the sea
        if (h > 25) break;
        let rough = 0;                                              // local slope: height spread on a 5 m ring
        for (let k = 0; k < 8; k++) rough = Math.max(rough, Math.abs(groundHeight(x + 5 * Math.cos(k * TAU / 8), z + 5 * Math.sin(k * TAU / 8)) - h));
        if (rough > 2.2) continue;
        let open = 0, tot = 0;                                      // sea fraction seaward (+-40 deg, 60..300 m)
        for (let s = -40; s <= 40; s += 20) for (let q = 60; q <= 300; q += 60) {
          const aa = th + s * Math.PI / 180; tot++;
          if (groundHeight(x + Math.cos(aa) * q, z + Math.sin(aa) * q) < 0) open++;
        }
        const tx = from.x - x, tz = from.z - z, tl = Math.hypot(tx, tz);
        const face = (dx * tx + dz * tz) / tl;                      // 1 = seaward normal points at `from`
        cands.push({ x, z, y: h, nx: dx, nz: dz, rough, score: face * 3 + open / tot * 1.5 + h / 25 * 0.6 - rough * 0.15 });
        break;                                                      // first (coastal) qualifying point per ray
      }
    }
    cands.sort((p, q) => q.score - p.score);
    for (const c of cands) if (lineOfSight(groundHeight, from.x, from.z, LH.eyeH, c.x, c.z, c.y + LH.lanternY)) return Object.assign(c, { island: I.name });
  }
  return null;
}

// ---------------------------------------------------------------- shaders / textures
const beamMat = () => new THREE.ShaderMaterial({
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uStr: { value: 0.2 }, uL: { value: LH.beamLen } }]),
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true,
  vertexShader: /* glsl */`
    uniform float uL; varying float vT, vE, vAl;
    #include <fog_pars_vertex>
    void main(){
      vT = position.x / uL;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
      vec3 n = normalize(normalMatrix * normal), v = normalize(-mvPosition.xyz);
      vE = abs(dot(n, v));                                          // 1 at the silhouette centre, 0 at the edges
      vAl = abs(dot(normalize(mat3(modelViewMatrix) * vec3(1., 0., 0.)), v)); // looking down the beam
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */`
    uniform float uStr; varying float vT, vE, vAl;
    #include <fog_pars_fragment>
    void main(){
      float a = pow(clamp(vE, 0., 1.), 1.6) * pow(clamp(1. - vT, 0., 1.), 1.3) * smoothstep(0., .02, vT);   // clamped: MSAA extrapolates varyings past the edge, pow(<0) is NaN
      a *= .35 + 2.2 * pow(vAl, 4.);
      a = min(a * uStr, 1.5);
      #ifdef USE_FOG
        #ifdef FOG_EXP2
          float ff = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          float ff = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        a *= 1. - ff;                                               // additive: fade out, don't add fog colour
      #endif
      gl_FragColor = vec4(vec3(1., .86, .55) * .2, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function glowTexture() {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = Math.hypot(i - 31.5, j - 31.5) / 32, g = Math.max(0, 1 - r);
    const v = Math.pow(g, 2.2) + 0.6 * Math.pow(g, 12);              // soft halo + hot core
    const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.min(255, v * 255);
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- build
export function createLighthouse(scene, groundHeight, islandSpecs) {
  const site = findLighthouseSite(groundHeight, islandSpecs);
  if (!site) throw new Error('lighthouse: no site found');
  const { x: X, z: Z, y: Y0, nx, nz } = site;
  const group = new THREE.Group(); group.name = 'lighthouse'; group.position.set(X, Y0, Z);
  const M = (c, r = 0.85, m = 0, extra) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: r, metalness: m }, extra));
  const white = M(0xe9e7df), red = M(0xa8271f, 0.7), dark = M(0x1b1c20, 0.5, 0.5), stone = M(0xffffff, 0.95, 0, { flatShading: true });
  const darkI = dark.clone(), stoneI = stone.clone();   // instanced copies: sharing one material between instanced and plain meshes swaps programs every draw
  const glass = M(0xaed4e6, 0.05, 0, { transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true });
  const add = (geo, mat, y = 0, x = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); group.add(m); return m; };
  const rAt = (y) => LH.rBase + (LH.rTop - LH.rBase) * y / LH.tower;
  const dummy = new THREE.Object3D();

  // tapered tower: separate lathe segments per colour band
  const bands = [0, 6, 10, 14, 18, 22];
  for (let i = 0; i < 5; i++) {
    const y0 = bands[i], y1 = bands[i + 1];
    add(new THREE.LatheGeometry([new THREE.Vector2(rAt(y0), y0), new THREE.Vector2(rAt(y1), y1)], 28), i % 2 ? red : white);
  }
  // stone plinth (extends below ground to hide the slope)
  add(new THREE.CylinderGeometry(4.3, 5.1, 4.8, 20), M(0x7a786f, 0.95, 0, { flatShading: true }), -1.8);
  // gallery deck + corbel + railing
  add(new THREE.CylinderGeometry(3.3, 3.3, 0.3, 28), dark, 22);
  add(new THREE.CylinderGeometry(3.2, 2.2, 0.9, 28), white, 21.45);
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 5), darkI, 28);
  for (let i = 0; i < 28; i++) { dummy.position.set(Math.sin(i / 28 * TAU) * 3.1, 22.67, Math.cos(i / 28 * TAU) * 3.1); dummy.updateMatrix(); posts.setMatrixAt(i, dummy.matrix); }
  group.add(posts);
  for (const y of [23.2, 22.75]) { const t = add(new THREE.TorusGeometry(3.1, 0.045, 5, 40), dark, y); t.rotation.x = Math.PI / 2; }
  // lantern: plinth, glazed room with mullions, red dome, vent ball, rod
  add(new THREE.CylinderGeometry(1.75, 1.9, 0.85, 20), white, 22.575);
  add(new THREE.CylinderGeometry(1.5, 1.5, 2.2, 12, 1, true), glass, LH.lanternY).renderOrder = 2;
  const mull = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 2.2, 0.08), darkI, 12);
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; dummy.position.set(Math.sin(a) * 1.5, LH.lanternY, Math.cos(a) * 1.5); dummy.updateMatrix(); mull.setMatrixAt(i, dummy.matrix); }
  group.add(mull);
  for (const y of [23.0, 24.1, 25.2]) { const t = add(new THREE.TorusGeometry(1.5, 0.045, 5, 24), dark, y); t.rotation.x = Math.PI / 2; }
  add(new THREE.CylinderGeometry(1.8, 1.8, 0.25, 20), red, 25.32);
  const dome = [[1.75, 0], [1.62, .3], [1.15, .85], [.55, 1.35], [.18, 1.65], [0, 1.75]].map(([r, y]) => new THREE.Vector2(r, y));
  add(new THREE.LatheGeometry(dome, 20), red, 25.45);
  add(new THREE.SphereGeometry(0.22, 10, 8), dark, 27.35);
  add(new THREE.CylinderGeometry(0.025, 0.04, 1.9, 5), dark, 28.4);
  // windows spiralling up, door facing the start
  const faceAng = Math.atan2(-X, -Z);                               // direction from site to origin
  const wins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.9, 0.2), darkI, 8);
  for (let i = 0; i < 8; i++) {
    const y = 4 + i * 2.15, a = faceAng + 0.6 + i * 0.95;
    dummy.position.set(Math.sin(a) * (rAt(y) - 0.02), y, Math.cos(a) * (rAt(y) - 0.02)); dummy.rotation.set(0, a, 0); dummy.updateMatrix(); wins.setMatrixAt(i, dummy.matrix);
  }
  group.add(wins);
  add(new THREE.BoxGeometry(1.2, 2.2, 0.35), M(0x3a2a1c), 1.7, Math.sin(faceAng) * 3.3, Math.cos(faceAng) * 3.3).rotation.y = faceAng;

  // keeper's house on the flattest nearby spot
  const tx = -nz, tz = nx, hcand = [[tx, tz, 14], [-tx, -tz, 14], [-nx, -nz, 13], [tx, tz, 20], [-tx, -tz, 20]];
  let best = null;
  for (const [ux, uz, d] of hcand) {
    const hx = X + ux * d, hz = Z + uz * d, hs = [];
    for (const [a, b] of [[0, 0], [3, 2], [-3, 2], [3, -2], [-3, -2]]) hs.push(groundHeight(hx + tx * a + nx * b, hz + tz * a + nz * b));
    const lo = Math.min(...hs), hi = Math.max(...hs), sp = hi - lo;
    if (lo >= 1.8 && (!best || sp < best.sp)) { best = { hx, hz, lo, hi, sp }; if (sp < 1) break; }
  }
  if (best) {
    const hg = new THREE.Group(); hg.position.set(best.hx - X, best.hi + 0.25 - Y0, best.hz - Z); hg.rotation.y = Math.atan2(nx, nz); group.add(hg);
    const h = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); hg.add(m); return m; };
    const fh = best.sp + 1.2;
    h(new THREE.BoxGeometry(6.3, fh, 4.3), stone, 0, -fh / 2, 0).material = M(0x7a786f, 0.95, 0, { flatShading: true });
    h(new THREE.BoxGeometry(6, 3.2, 4), white, 0, 1.6, 0);
    const roof = h(new THREE.ConeGeometry(4.45, 2.2, 4), red, 0, 4.3, 0); roof.geometry.rotateY(Math.PI / 4); roof.scale.set(1, 1, 0.72);
    h(new THREE.BoxGeometry(0.7, 1.8, 0.7), white, 1.8, 4.2, -0.5);
    h(new THREE.BoxGeometry(1, 2.0, 0.12), M(0x3a2a1c), -1.2, 1.0, 2.03);
    h(new THREE.BoxGeometry(0.9, 0.9, 0.1), dark, 1.5, 1.9, 2.03);
    h(new THREE.BoxGeometry(0.9, 0.9, 0.1), dark, 0.0, 1.9, 2.03);
  }

  // rocks around the foot, sunk into the terrain
  const rnd = mulberry(7), NR = 30, rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), stoneI, NR), col = new THREE.Color();
  let nr = 0;
  for (let i = 0; i < NR; i++) {
    const a = rnd() * TAU, r = 5 + rnd() * 6.5, s = 1.2 + rnd() * 2.2, gx = X + Math.sin(a) * r, gz = Z + Math.cos(a) * r, gy = groundHeight(gx, gz);
    if (gy < -1.2) continue;
    dummy.position.set(gx - X, gy - Y0 - s * 0.3, gz - Z); dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); dummy.scale.set(s, s * 0.7, s * (0.8 + rnd() * 0.4)); dummy.updateMatrix();
    rocks.setMatrixAt(nr, dummy.matrix); rocks.setColorAt(nr, col.set(1, 0.97, 0.9).multiplyScalar(0.16 + rnd() * 0.16)); nr++;
  }
  rocks.count = nr; group.add(rocks);

  // ---- light: rotating lens + 4 beams (two opposite pairs) + flare
  const rot = new THREE.Group(); rot.position.y = LH.lanternY; group.add(rot);
  const lensMat = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc860, emissiveIntensity: 3, roughness: 0.3 });
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 12), lensMat); lens.rotation.z = Math.PI / 2; rot.add(lens);
  rot.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff0c0 })));
  const pedestal = add(new THREE.CylinderGeometry(0.35, 0.5, 1.1, 10), dark, 22.9);
  const L = LH.beamLen, bg = new THREE.CylinderGeometry(L * Math.tan(LH.beamHalfAngle), 0.3, L, 16, 1, true);
  bg.translate(0, L / 2, 0); bg.rotateZ(-Math.PI / 2);              // axis +X, narrow end at the lantern
  // beams are light scattered in the air: no mirror image on the water (the planar reflection smeared them into a bright sheet)
  let str = 0.2; const beamStr = (r, s, cam) => { bm.uniforms.uStr.value = cam.userData.mirror ? 0 : str; };
  const bm = beamMat(), beamAng = [0, Math.PI, LH.pairOffset, Math.PI + LH.pairOffset];
  for (const a of beamAng) { const b = new THREE.Mesh(bg, bm); b.rotation.set(0, a, LH.tilt); b.frustumCulled = false; b.renderOrder = 3; b.onBeforeRender = beamStr; rot.add(b); }
  const flareMat = new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const flare = new THREE.Sprite(flareMat); flare.position.y = LH.lanternY; flare.renderOrder = 4; group.add(flare);
  scene.add(group);

  const position = new THREE.Vector3(X, Y0 + LH.lanternY, Z);
  const cosA = Math.cos(10 * Math.PI / 180), cosB = Math.cos(0.5 * Math.PI / 180), w = TAU / LH.period;
  const api = {
    group, position, site, darkness: null,
    update(t, camera) {
      const ph = t * w; rot.rotation.y = ph;                         // world beam dir for local angle a: (cos(ph+a), -sin(ph+a))
      const cp = camera.position, dx = cp.x - position.x, dy = cp.y - position.y, dz = cp.z - position.z;
      const hd = Math.hypot(dx, dz) + 1e-6, dist = Math.hypot(hd, dy);
      let c = -1;
      for (let i = 0; i < 4; i++) { const a = ph + beamAng[i]; c = Math.max(c, (Math.cos(a) * dx - Math.sin(a) * dz) / hd); }
      const flash = Math.pow(ss(cosA, cosB, c), 2);
      let dk = this.darkness;
      const fog = scene.fog;
      if (dk == null) { dk = fog ? clamp(1 - (0.299 * fog.color.r + 0.587 * fog.color.g + 0.114 * fog.color.b) * 2.2, 0, 1) : 0; }
      let ff = 0;                                                    // fog factor at the lantern (light pierces most of it)
      if (fog) ff = fog.isFogExp2 ? 1 - Math.exp(-fog.density * fog.density * dist * dist) : ss(fog.near, fog.far, dist);
      str = 0.8 * dk;                                                // no beam in daylight
      const k = (0.1 + flash * (5 + 3 * dk) + dk * 0.4) * (1 - ff * 0.6);   // daylight glint, brighter and wider at night
      flareMat.color.setRGB(1.0 * k, 0.85 * k, 0.55 * k);
      flare.scale.setScalar(clamp(dist * 0.010, 5, 140) * (0.5 + flash * 1.1 + dk * 0.8));
      lensMat.emissiveIntensity = 2 + 2 * dk;
    },
  };
  return api;
}
