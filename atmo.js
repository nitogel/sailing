// atmo.js - one atmosphere for everything: a haze whose colour depends on the view direction (it glows towards the sun) and thins
// with height, shared by the lit materials, the sea, the sky dome and the clouds, so the horizon has no seam; plus sun shadows.
//   HAZE_GLSL            hazeCol(base, dir, sunDir, glow) for custom shaders
//   haze                 { sun, glow, mist, lamp, cell }: uniform values shared BY REFERENCE with every material (daynight.js, weather.js write them)
//   wx                   the three weather uniforms, to spread into a custom shader that includes HAZE_GLSL
//   createShadows(...)   near map (the boat, every frame) + far map (land, trees, houses: redrawn only when it has to be)
// Import this before any material is compiled: it patches three's fog and light chunks.
import * as THREE from 'three';

export const HAZE_GLSL = /* glsl */`
vec3 hazeCol(vec3 base, vec3 d, vec3 s, vec3 g) { float c = max(dot(d, s), 0.0); return base + g * (0.16 * c * c + 0.34 * pow(c, 8.0) + 0.5 * pow(c, 40.0)); }
uniform vec4 uMist;      // sea fog density (1/m), its scale height (m), rain 0..1, seconds
uniform vec4 uWxLamp[2];   // lights that glow in the fog: xyz, strength
uniform vec4 uCell[4];   // squall cells: x, z, radius, strength (0 = none)
// share of a ray taken by the low fog, whose density falls off with height (masts and hilltops stick out of it)
float mistF(vec3 cam, vec3 d, float dist) {
  if (uMist.x <= 0.0) return 0.0;
  float y0 = abs(cam.y) / uMist.y, y1 = max(cam.y + d.y * dist, 0.0) / uMist.y, dy = y1 - y0;
  return 1.0 - exp(-uMist.x * dist * (abs(dy) < 0.01 ? exp(-y0) : (exp(-y0) - exp(-y1)) / dy));
}
vec3 lampGlow(vec3 cam, vec3 d, float dist) {   // light scattered by the fog from each lamp along the ray (closed form for a point source)
  vec3 g = vec3(0.0);
  if (uMist.x <= 0.0) return g;   // no fog: the lamps' strength is zero too (weather.js)
  for (int i = 0; i < 2; i++) {
    if (uWxLamp[i].w <= 0.0) continue;
    vec3 l = uWxLamp[i].xyz - cam; float t = dot(l, d), h = max(length(l - d * t), 4.0);
    g += vec3(1.0, 0.72, 0.4) * uWxLamp[i].w * (atan((dist - t) / h) + atan(t / h)) / h * exp(-h * uMist.x);
  }
  return g;
}
`;
export const haze = { sun: new Float32Array([0, 1, 0]), glow: new Float32Array(3), mist: new Float32Array(4), lamp: new Float32Array(8), cell: new Float32Array(16) };
export const wx = { uMist: { value: haze.mist }, uWxLamp: { value: haze.lamp }, uCell: { value: haze.cell } };
const FOG_TOP = 900;   // m, scale height of the haze: hilltops stand out of it

// ---- fog: three clones uniforms per material, but copies a typed array by reference, so all materials see the same two values
{
  const C = THREE.ShaderChunk, U = { uHazeSun: { value: haze.sun }, uHazeGlow: { value: haze.glow }, ...wx };
  Object.assign(THREE.UniformsLib.fog, U);
  for (const k in THREE.ShaderLib) if (THREE.ShaderLib[k].uniforms.fogColor) Object.assign(THREE.ShaderLib[k].uniforms, U);
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogV;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = length( mvPosition.xyz ); vFogV = mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = C.fog_pars_fragment.replace('varying float vFogDepth;', `varying float vFogDepth; varying vec3 vFogV; uniform vec3 uHazeSun, uHazeGlow;\n${HAZE_GLSL}`);
  C.fog_fragment = `#ifdef USE_FOG
  { vec3 fd = vFogV * mat3( viewMatrix ); float fy = max( cameraPosition.y + fd.y, 0.0 );
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
    fogFactor *= exp( - fy / ${FOG_TOP.toFixed(1)} );
    vec3 fn = normalize( fd ), fc = hazeCol( fogColor, fn, uHazeSun, uHazeGlow );
    gl_FragColor.rgb = mix( mix( gl_FragColor.rgb, fc, fogFactor ), fc, mistF( cameraPosition, fn, vFogDepth ) ) + lampGlow( cameraPosition, fn, vFogDepth ); }
#endif`;

  // ---- shadows: light 0 is the sun. A second, black directional light only carries the far shadow map; the sun is multiplied by both.
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/#endif\s*$/, `
  #if NUM_DIR_LIGHT_SHADOWS > 1
  float farShadow() {
    vec3 c = vDirectionalShadowCoord[ 1 ].xyz; vec2 e = min( c.xy, 1.0 - c.xy );
    float k = smoothstep( 0.0, 0.08, min( e.x, e.y ) );   // fades out at the rim of the map
    return k <= 0.0 ? 1.0 : mix( 1.0, getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1.0, directionalLightShadows[ 1 ].shadowBias, 1.0, vDirectionalShadowCoord[ 1 ] ), k );
  }
  #endif
#endif`);
  C.lights_fragment_begin = C.lights_fragment_begin.replace(/(directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*;)/,
    '$1\n#if UNROLLED_LOOP_INDEX == 0 && NUM_DIR_LIGHT_SHADOWS > 1\n if ( receiveShadow ) directLight.color *= farShadow();\n#endif');
}

// The sea is a custom shader: it reads the same two maps through these uniforms (water.js includes SHADOW_GLSL).
export const seaShadow = { uShNear: { value: null }, uShFar: { value: null }, uShNearM: { value: new THREE.Matrix4() }, uShFarM: { value: new THREE.Matrix4() }, uShOn: { value: new THREE.Vector2() } };
export const SHADOW_GLSL = /* glsl */`
#include <packing>
uniform sampler2D uShNear, uShFar;
uniform mat4 uShNearM, uShFarM;
uniform vec2 uShOn;   // near, far map available
float shTap(sampler2D t, vec3 c) { return step(c.z, unpackRGBAToDepth(texture2D(t, c.xy))); }
float seaSun(vec3 p, float jit) {   // 1 = lit; 8 rotated taps: the sea is rough, a soft noisy edge reads better than a crisp one
  float s = 1.0; float a = jit * 6.2832; mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec3 c = (uShNearM * vec4(p, 1.0)).xyz; vec2 e = min(c.xy, 1.0 - c.xy);
  if (uShOn.x > 0.5 && min(e.x, e.y) > 0.0 && c.z < 1.0) {
    float k = 0.0; for (int i = 0; i < 8; i++) { float q = (float(i) + 0.5) / 8.0, b = float(i) * 2.3999; k += shTap(uShNear, vec3(c.xy + r * vec2(cos(b), sin(b)) * sqrt(q) * 0.004, c.z - 0.0004)); }
    s = k / 8.0;
  }
  c = (uShFarM * vec4(p, 1.0)).xyz; e = min(c.xy, 1.0 - c.xy);
  if (uShOn.y > 0.5 && min(e.x, e.y) > 0.0 && c.z < 1.0) {
    float k = 0.0; for (int i = 0; i < 4; i++) { float b = float(i) * 1.5708; k += shTap(uShFar, vec3(c.xy + r * vec2(cos(b), sin(b)) * 0.0006, c.z - 0.001)); }
    s *= mix(1.0, k / 4.0, smoothstep(0.0, 0.08, min(e.x, e.y)));
  }
  return s;
}`;

const FAR_HALF = 1700, FAR_STEP = 250;   // m: half width of the far map, camera travel before it is redrawn

// statics: roots of the scenery (land, harbour, lighthouse).
export function createShadows({ renderer, scene, sunLight, boat, loa, mobile, statics }) {
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const solid = (o) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return o.isMesh && m && !m.transparent && m.colorWrite && !m.isMeshBasicMaterial; };
  const own = [];
  boat.traverse((o) => { o.castShadow = false; if (solid(o)) { o.castShadow = o.receiveShadow = true; own.push(o); } });
  for (const r of statics) r.traverse((o) => { o.castShadow = false; if (solid(o)) o.receiveShadow = true; });

  const cast = (on) => { for (const r of statics) r.traverse((o) => { if (solid(o)) o.castShadow = on; }); };   // asked afresh each time: islands.js adds and drops woods as you sail

  // near: a box around the whole rig. Its footprint follows the light, so the long shadow on the sea is inside it too.
  const half = loa * 0.82, D = 200, S = sunLight.shadow, c = S.camera;
  sunLight.castShadow = true; S.mapSize.setScalar(mobile ? 1024 : 2048);
  c.left = c.bottom = -half; c.right = c.top = half; c.near = 1; c.far = D + Math.max(400, loa * 12); c.updateProjectionMatrix();
  S.bias = -0.0002; S.normalBias = 0.0025 * loa;

  let farL = null; const at = new THREE.Vector3(1e9, 0, 0), dir = new THREE.Vector3();
  if (!mobile) {
    farL = new THREE.DirectionalLight(0x000000, 0); farL.name = 'farShadow'; farL.castShadow = true;
    const F = farL.shadow, f = F.camera; F.mapSize.setScalar(4096); F.autoUpdate = false;
    f.left = f.bottom = -FAR_HALF; f.right = f.top = FAR_HALF; f.near = 1; f.far = 8000; f.updateProjectionMatrix();
    F.bias = -0.0004; F.normalBias = 1.2; scene.add(farL, farL.target);
  }
  const mid = new THREE.Vector3(); let swap = false;
  return {
    // before the frame is drawn; key = unit vector to the light
    update(focus, key) {
      mid.copy(focus); mid.y += loa * 0.5;   // middle of the rig, not the waterline
      sunLight.target.position.copy(mid); sunLight.position.copy(mid).addScaledVector(key, D);
      if (farL && (Math.hypot(focus.x - at.x, focus.z - at.z) > FAR_STEP || dir.dot(key) < 0.99997)) {
        at.copy(focus); dir.copy(key);
        farL.target.position.set(focus.x, 0, focus.z); farL.position.copy(farL.target.position).addScaledVector(key, 4000);
        for (const o of own) o.castShadow = false; cast(true);   // this frame the pass draws the land into the far map
        S.autoUpdate = false; farL.shadow.needsUpdate = true; swap = true;
      }
    },
    after() {   // after the frame is drawn
      if (swap) { for (const o of own) o.castShadow = true; cast(false); S.autoUpdate = true; swap = false; }
      const set = (L, t, m, k) => { if (L?.shadow.map) { seaShadow[t].value = L.shadow.map.texture; seaShadow[m].value = L.shadow.matrix; seaShadow.uShOn.value.setComponent(k, 1); } };
      set(sunLight, 'uShNear', 'uShNearM', 0); set(farL, 'uShFar', 'uShFarM', 1);
    },
    far: farL,
  };
}
