// daynight.js - shared day/night cycle: sun/moon arc, sky, light, fog, stars, moon, env-map refresh.
//   const dn = createDayNight({ renderer, scene, sky, sunLight, hemi, pmrem, ocean, clouds, spray, bowWave, islands, streaks, shim, hudEl });
//   dn.update(dt, focusVec3)   // once per frame, BEFORE ocean.update / renders
//   dn.cycleMode()             // AUTO -> DAY -> NIGHT (local preference, localStorage 'tod.mode')
//   dn.tod (hours 0..24), dn.dark (0 day .. 1 night, fog-luminance based like lighthouse/marina), dn.sun / dn.moon (unit vectors to the bodies)
//
// CLOCK: a full day lasts DAY_MIN real minutes, counted from the epoch, so every player sees the same time without any network.
// The sun is the real sun over Hvar (43.17 N, 16.44 E) for the current date, so sunrise/sunset follow the season. Moon = roughly opposite the sun.
// ?tod=21.5 freezes the clock at that Croatian hour today (URL override beats the saved mode).
import * as THREE from 'three';
import { haze, HAZE_GLSL, wx } from './atmo.js';

const D2R = Math.PI / 180, LAT = 43.17 * D2R, LON = 16.44;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;
const DAY_MIN = 48;   // real minutes per game day
export const gameHours = (ms) => (ms / 6e4 % DAY_MIN) / DAY_MIN * 24;
const MODES = ['auto', 'day', 'night'], FIXED = { day: 12.5, night: 23 };

const localFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
export const localHours = (ms) => { const [h, m, sec] = localFmt.format(ms).split(':').map(Number); return h + m / 60 + (sec + ms % 1000 / 1000) / 3600; };
// sun azimuth (rad, from north towards east) and elevation (deg) over Hvar at epoch ms (low-precision almanac, ~0.5 deg)
export function sunAt(ms) {
  const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * D2R, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R, ob = (23.439 - 3.6e-7 * d) * D2R;
  const ra = Math.atan2(Math.cos(ob) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(ob) * Math.sin(L));
  const H = ((18.697374558 + 24.06570982441908 * d) * 15 + LON) * D2R - ra;
  const el = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.cos(dec) * Math.sin(H), Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.cos(H) * Math.sin(LAT));
  return { az, el: el / D2R };
}
const bodyDir = (az, el, out) => out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));   // north = -Z, east = +X

const DOME_VERT = /* glsl */`varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const DOME_FRAG = /* glsl */`uniform float uK; varying vec3 vDir;
void main() {
  float h = clamp(normalize(vDir).y, 0.0, 1.0);
  vec3 c = mix(vec3(0.016, 0.030, 0.075), vec3(0.002, 0.004, 0.016), pow(h, 0.55));
  gl_FragColor = vec4(c * uK, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeStars(R) {
  const N = 3500, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const y = Math.random() * 1.05 - 0.05, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - Math.min(1, y * y));   // upper hemisphere + a sliver below the horizon
    pos.set([Math.cos(a) * r * R, y * R, Math.sin(a) * r * R], i * 3);
    const b = 0.04 + 1.6 * Math.pow(Math.random(), 7), tint = Math.random();   // few bright, most faint; slight blue/yellow tint
    col.set([b * (0.85 + 0.15 * tint), b * 0.9, b * (1 - 0.15 * tint)], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false, opacity: 0 });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -12; p.name = 'stars'; return p;
}
function moonTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  let gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(190,210,255,.5)'); gr.addColorStop(0.2, 'rgba(150,180,255,.22)'); gr.addColorStop(0.5, 'rgba(110,140,230,.06)'); gr.addColorStop(1, 'rgba(100,130,220,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.save(); g.beginPath(); g.arc(S / 2, S / 2, S * 0.1, 0, 7); g.clip();   // the disc, with soft maria
  g.fillStyle = '#f2f4ff'; g.fillRect(0, 0, S, S); g.fillStyle = 'rgba(120,130,160,.35)';
  for (const [x, y, r] of [[-.3, -.2, .32], [.25, .05, .26], [-.1, .35, .2]]) { g.beginPath(); g.arc(S / 2 + x * S * 0.1, S / 2 + y * S * 0.1, r * S * 0.1, 0, 7); g.fill(); }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createDayNight(o) {
  const { renderer, scene, sky, sunLight, hemi, pmrem, ocean, clouds, spray, bowWave, islands, streaks, shim, hudEl } = o;
  const W = o.weather.now, dens0 = scene.fog.density, BOLT = new THREE.Color(0.45, 0.52, 0.7);
  const su = sky.material.uniforms, wu = ocean.mesh.material.uniforms;
  const sun = new THREE.Vector3(0, 1, 0), moon = new THREE.Vector3(0, -1, 0), key = new THREE.Vector3(0, 1, 0), lastEnv = new THREE.Vector3(0, 0, 0);
  const keyCol = new THREE.Color(), tmpC = new THREE.Color();
  const FOG = { day: new THREE.Color(0xb3c3cf), dusk: new THREE.Color(0xd08a70), night: new THREE.Color(0x03060d) };
  const HS = { day: new THREE.Color(0xa8c8ee), dusk: new THREE.Color(0x9a86a8), night: new THREE.Color(0x1c2c5c) }, HG = { day: new THREE.Color(0x3a5a70), night: new THREE.Color(0x0c1424) };
  const SEA = new THREE.Color(0x1d4256), SPRAY = new THREE.Color(0.9, 0.94, 0.98);
  const MOON = [0.55, 0.65, 1.0];

  // ---- night sky: gradient dome (also in the env map -> faint cool ambient) + stars + moon ----
  const domeMat = new THREE.ShaderMaterial({ uniforms: { uK: { value: 0 } }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, transparent: true });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), domeMat); dome.scale.setScalar(4e5); dome.frustumCulled = false; dome.renderOrder = -13; dome.name = 'nightDome';
  const SR = 1.2e6, stars = makeStars(SR), moonMat = new THREE.SpriteMaterial({ map: moonTexture(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  const moonSp = new THREE.Sprite(moonMat); moonSp.renderOrder = -11;   // stars and moon go behind the clouds (-10)
  moonSp.frustumCulled = false; moonSp.name = 'moon';
  const MR = 9e5; moonSp.scale.setScalar(MR * 0.2);   // halo is 11 deg across, the disc ~2 deg
  scene.add(dome, stars, moonSp);
  // Sky's sun disc reaches ~1e5..1e6 at high sun: beyond half-float range, so the half-float planar reflection / PMREM targets
  // turn it into inf/NaN speckles after mip-blurring. Clamp it in the Sky shader itself (the screen image saturates anyway).
  const skyK = { value: 1 }, grey = { value: 0 };   // Preetham's model never gets dark: fade it out below the horizon, the night dome takes over
  sky.material.customProgramCacheKey = () => 'skyClamp';
  sky.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>', `gl_FragColor.rgb = min(gl_FragColor.rgb * uSkyK, vec3(4.0e4));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeCol(uHazeBase, direction, uHazeSun, uHazeGlow), exp(-max(direction.y, 0.0) * 11.0));   // the sky sinks into the same haze as the sea
    { vec3 sd = normalize(direction), hc = hazeCol(uHazeBase, sd, uHazeSun, uHazeGlow);   // weather: overcast hides the blue and the sun, fog the low sky
      gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, hc, uGrey), hc, mistF(cameraPosition, sd, 2.0e4)) + lampGlow(cameraPosition, sd, 2.0e4); }
    #include <tonemapping_fragment>`)
    .replace('void main() {', `uniform float uSkyK, uGrey; uniform vec3 uHazeBase, uHazeSun, uHazeGlow;\n${HAZE_GLSL}\nvoid main() {`);
    Object.assign(sh.uniforms, wx); sh.uniforms.uSkyK = skyK; sh.uniforms.uGrey = grey; sh.uniforms.uHazeBase = { value: scene.fog.color }; sh.uniforms.uHazeSun = { value: haze.sun }; sh.uniforms.uHazeGlow = { value: haze.glow }; };
  const skyScene = new THREE.Scene(); skyScene.add(new THREE.Mesh(sky.geometry, sky.material), new THREE.Mesh(dome.geometry, domeMat));
  skyScene.children[1].scale.copy(dome.scale); skyScene.children[1].renderOrder = -2;

  // ---- env map (PMREM of the sky): only when the sun moved > 0.5 deg (and the sky isn't already black), at most once per second ----
  let envRT = null, sinceEnv = 9, envWx = 0;   // first update() builds it
  const stats = { regens: 0, lastMs: 0, totalMs: 0, maxMs: 0 };
  function regenEnv() {
    const t0 = performance.now();
    su.sunPosition.value.copy(sun);
    const rt = pmrem.fromScene(skyScene);
    scene.environment = rt.texture; if (envRT) envRT.dispose(); envRT = rt;
    lastEnv.copy(sun); sinceEnv = 0; envWx = W.over + W.fog;
    const ms = performance.now() - t0; stats.regens++; stats.lastMs = ms; stats.totalMs += ms; stats.maxMs = Math.max(stats.maxMs, ms);
  }

  // ---- mode / clock ----
  const urlTod = parseFloat(new URLSearchParams(location.search).get('tod'));
  let mode = 'auto'; try { const m = localStorage.getItem('tod.mode'); if (MODES.includes(m)) mode = m; } catch {}
  const toastEl = document.createElement('div');
  toastEl.style.cssText = 'position:fixed;left:50%;top:62%;transform:translateX(-50%);z-index:25;padding:7px 14px;border-radius:8px;background:rgba(14,24,38,.72);color:#eaf2fa;font:13px ui-monospace,Menlo,monospace;pointer-events:none;opacity:0;transition:opacity .3s';
  document.body.appendChild(toastEl); let toastT = 0;
  const api = { hold: null, tod: 12, dark: 0, light: 1, sun, moon, key, stats, get mode() { return Number.isFinite(urlTod) ? 'url' : mode; }, get env() { return envRT; } };
  api.regenEnv = regenEnv;   // debug/profiling
  api.cycleMode = () => {
    if (Number.isFinite(urlTod)) return;
    mode = MODES[(MODES.indexOf(mode) + 1) % 3]; try { localStorage.setItem('tod.mode', mode); } catch {}
    toastEl.textContent = 'Time: ' + (mode === 'auto' ? `AUTO (a day lasts ${DAY_MIN} min)` : mode === 'day' ? 'DAY (fixed 12:30)' : 'NIGHT (fixed 23:00)'); toastEl.style.opacity = 1; toastT = 2.5;
  };
  const hourNow = (ms) => api.hold ?? (Number.isFinite(urlTod) ? urlTod : mode === 'auto' ? gameHours(ms) : FIXED[mode]);   // api.hold: photo mode's clock

  let hudMin = -1, hudMode = '';
  const dayRGB = (e, out) => { const t1 = ss(-1, 10, e), t2 = ss(10, 40, e); return out.setRGB(1, lerp(lerp(0.3, 0.7, t1), 0.93, t2), lerp(lerp(0.08, 0.42, t1), 0.8, t2)); };

  api.update = (dt, focus, camera) => {
    const now = Date.now(), ft = hourNow(now), kh = localHours(now);
    const ms = now + ((((ft - kh) % 24) + 36) % 24 - 12) * 36e5;   // the sun of that Croatian hour today
    const tod = api.tod = ((ft % 24) + 24) % 24, S = sunAt(ms), e = S.el;
    bodyDir(S.az, e * D2R, sun);
    bodyDir(S.az + 205 * D2R, -e * D2R * 0.95, moon);   // roughly opposite the sun, set/rise with it
    const sunK = ss(-1.5, 6, e), moonK = ss(0, 10, -e), dayK = ss(-9, 10, e), nightK = 1 - ss(-12, -2, e);
    const light = api.light = 0.05 + 0.95 * dayK;

    // key light: the sun by day, the moon (reusing the same DirectionalLight) at night
    const useSun = e > -1.5;
    if (useSun) { key.copy(sun); dayRGB(e, keyCol); sunLight.intensity = 3.6 * sunK; }
    else { key.copy(moon); keyCol.setRGB(...MOON); sunLight.intensity = 1.1 * moonK; }
    sunLight.color.copy(keyCol);
    // weather: all of it lands here. over = cloud cover, fog, rain: 0 in fair weather, where every factor below is 1
    const { over, fog: mist, rain } = W, sunThru = (1 - 0.85 * over) * (1 - 0.5 * mist);
    sunLight.intensity *= sunThru; sunLight.shadow.intensity = 1 - 0.6 * over;

    // fog (sky horizon colour on the water follows it)
    const fog = scene.fog; fog.color.copy(FOG.night).lerp(FOG.dusk, ss(-10, -1, e)).lerp(FOG.day, ss(-1, 16, e));
    const lum = 0.299 * fog.color.r + 0.587 * fog.color.g + 0.114 * fog.color.b;
    fog.color.lerp(tmpC.setRGB(lum * 0.66 + 0.002, lum * 0.72 + 0.003, lum * 0.8 + 0.0045), 0.85 * over).lerp(tmpC.setRGB(lum * 1.1 + 0.002, lum * 1.13 + 0.003, lum * 1.17 + 0.005), 0.8 * mist);
    fog.density = dens0 + 0.0008 * rain + 0.0001 * over + 0.0002 * mist;
    skyK.value = 0.015 + 0.985 * ss(-15, -3, e); grey.value = 0.95 * over;
    // glow of the haze towards the sun (moon: a trace)
    const gk = (useSun ? 1.1 * ss(-8, 3, e) * lerp(1, 0.55, ss(8, 45, e)) : 0.004 * moonK) * (1 - over) * (1 - 0.4 * mist);
    haze.sun.set([key.x, key.y, key.z]); haze.glow.set([keyCol.r * gk, keyCol.g * gk, keyCol.b * gk]);
    // hemisphere ambient
    hemi.color.copy(HS.night).lerp(HS.dusk, ss(-10, -2, e)).lerp(HS.day, ss(-2, 14, e)); hemi.groundColor.copy(HG.night).lerp(HG.day, dayK);
    hemi.intensity = lerp(0.42, 0.3, dayK) * (1 - 0.15 * over);
    // exposure: bright night readable by moonlight; high sun needs less
    renderer.toneMappingExposure = lerp(1.5, 0.55 - 0.12 * ss(15, 55, e), dayK) * (1 + over * (0.8 * (1 - dayK) - 0.1));   // under an overcast night the sea would go black

    // sky + env
    su.sunPosition.value.copy(sun);
    domeMat.uniforms.uK.value = nightK; dome.visible = nightK > 0.01;
    sinceEnv += dt;
    if (sinceEnv > 1 && (Math.abs(over + mist - envWx) > 0.1 || (sun.dot(lastEnv) < Math.cos(0.5 * D2R) && !(e < -9 && lastEnv.y < -0.15)))) regenEnv();

    // stars + moon follow the camera
    const cp = camera.position; stars.position.copy(cp); const clear = (1 - over) * (1 - 0.8 * mist); stars.material.opacity = nightK * clear; stars.visible = nightK * clear > 0.01;
    stars.material.size = 1.1 * Math.min(renderer.getPixelRatio(), 2);
    moonSp.position.copy(cp).addScaledVector(moon, MR); const mv = moonK * ss(0, 0.06, moon.y) * clear; moonMat.opacity = mv; moonMat.color.setScalar(1.6); moonSp.visible = mv > 0.01;

    // ocean: light direction/colour (the moon at night gives a glint), foam brightness
    wu.sunDir.value.copy(key);
    if (useSun) wu.sunColor.value.copy(keyCol).multiplyScalar(sunK * sunThru); else wu.sunColor.value.setRGB(MOON[0], MOON[1], MOON[2]).multiplyScalar(0.07 * moonK * sunThru);
    wu.skyHorizon.value.copy(fog.color); wu.uLight.value = light;
    // clouds stay sun-lit a while after sunset (they're high): pink at dusk, dark blue-grey moonlit at night
    const cUp = e > -7, cK = cUp ? ss(-7, 5, e) : 0.07 * moonK + 0.012;
    if (cUp) { dayRGB(Math.max(e, 0), tmpC); if (e < 3) tmpC.g *= 0.8 + 0.2 * ss(-5, 3, e); } else tmpC.setRGB(0.45, 0.55, 0.9);
    const cS = cK * (1 - 0.75 * over);
    clouds.over = over; clouds.setSun(cUp ? sun : moon, tmpC.r * cS, tmpC.g * cS, tmpC.b * cS, (0.035 + 0.965 * dayK) * (1 - 0.45 * over));
    // unlit things that would glow at night
    spray.setSun(key); spray.points.material.uniforms.uColor.value.copy(SPRAY).multiplyScalar(light);
    bowWave.setLight(light); islands.setLight(light); streaks.material.color.setScalar(light);
    shim.uShim.value = 0.11 * light; shim.uSeaCol.value.copy(SEA).multiplyScalar(light);

    // darkness for lamps / lighthouse / nav lights (same luminance formula they derive from the fog)
    api.dark = clamp(1 - (0.299 * fog.color.r + 0.587 * fog.color.g + 0.114 * fog.color.b) * 2.2, 0, 1);

    // lightning lights everything for a moment (after `dark`, so the lamps don't blink with it)
    if (W.flash > 0) { const f = Math.min(1, W.flash); fog.color.lerp(BOLT, 0.22 * f); wu.skyHorizon.value.copy(fog.color); hemi.intensity += 0.9 * f; renderer.toneMappingExposure *= 1 + 0.15 * f; }

    // HUD + toast
    const mn = Math.floor(tod * 60), md = api.mode;
    if (mn !== hudMin || md !== hudMode) { hudMin = mn; hudMode = md; const h = Math.floor(mn / 60) % 24, m = mn % 60;
      hudEl.textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + (md === 'auto' ? '' : ' ' + md.toUpperCase()); }
    if (toastT > 0 && (toastT -= dt) <= 0) toastEl.style.opacity = 0;
  };
  return api;   // main calls update() once before its shader warm-up (that builds the first env map)
}
