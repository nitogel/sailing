import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { createPost } from './post.js';
import { createShadows } from './atmo.js';   // also patches three's fog / shadow shader chunks: keep it ahead of the modules that build materials
import { createOcean, QUALITY } from './water.js';
import { Wind } from './wind.js';
import { createLee } from './lee.js';
import { Yacht, HULL, _SHIM } from './yacht.js';
import { createDayNight } from './daynight.js';
import { createNavLights } from './navlights.js';
import { createClouds, SLOTS as CLOUD_Q } from './clouds.js';
import { createIslands, groundHeight } from './islands.js';
import { createSpray } from './spray.js';
import { createBowWave } from './bowwave.js';
import { createWaterSound } from './watersound.js';
import { createWindSound } from './windsound.js';
import { createRace } from './race.js';
import { createMinimap } from './minimap.js';
import { createCompass } from './compass.js';
import { createLighthouse } from './lighthouse.js';
import { createHorn } from './horn.js';
import { createRadio } from './radio.js';
import { createVHF } from './vhf.js';
import { createInstruments } from './instruments.js';
import { createNet } from './net.js';
import { createRemotes, buildBoat, poseSails } from './remote.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createVoice } from './voice.js';
import { createDolphins } from './dolphins.js';
import { createHowTo } from './howto.js';
import { createTour } from './tour.js';
import { createLeaderboard } from './leaderboard.js';
import { createThrottle, createSailPanel, createAuxPanel } from './throttle.js';
import { createMarina, inMarinaZone } from './marina.js';
import { createWeather } from './weather.js';
import { createAnchor } from './anchor.js';
import { createCrew } from './crew.js';
import { createHarbour } from './harbour.js';
import { createCameraRig } from './camera.js';
import { createRigSound } from './rigsound.js';
import { tr } from './i18n.js';
import { createPace } from './pace.js';
import { resume } from './resume.js';
const horn = createHorn();

const KN = 1.943844, D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));

// ---- renderer / scene ----
// ---- power budget: cap the frame rate (a 120 Hz screen would otherwise render twice as often for nothing) and, on
// phones / tablets, the resolution and the extra passes, so the game doesn't drain the battery or heat the device ----
const MOBILE = matchMedia('(pointer: coarse)').matches;
const pace = createPace(MOBILE ? 30 : 60);
if (MOBILE) { QUALITY.refl = 0.33; QUALITY.depth = 0.33; CLOUD_Q.main.steps = 14; CLOUD_Q.main.lightN = 3; CLOUD_Q.refl.steps = 6; CLOUD_Q.refl.scale = 0.33; }
const renderer = new THREE.WebGLRenderer({ antialias: MOBILE, powerPreference: MOBILE ? 'low-power' : 'default' });
// Shading cost and buffer memory (4x MSAA) go with the pixel count: at most 1.5x the CSS resolution and ~4 megapixels,
// however large or dense the screen (a maximised window on a 5K display would otherwise shade 18 MP).
let resK = 1;   // lowered by watchFps() on a GPU that can't keep up
const pixelRatio = () => Math.min(devicePixelRatio, 1.5, Math.sqrt(4e6 / (innerWidth * innerHeight))) * resK;
renderer.setPixelRatio(pixelRatio());
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 2e6);

// ---- sky, sun, environment ----
const sun = new THREE.Vector3().setFromSphericalCoords(1, (90 - 11) * D2R, 215 * D2R); // late afternoon
const sky = new Sky();
sky.scale.setScalar(450000);
const su = sky.material.uniforms;
su.turbidity.value = 6; su.rayleigh.value = 1.6; su.mieCoefficient.value = 0.005; su.mieDirectionalG.value = 0.82;
su.sunPosition.value.copy(sun);
const pmrem = new THREE.PMREMGenerator(renderer);   // scene.environment is (re)built by daynight.js
scene.add(sky);
scene.fog = new THREE.FogExp2(0xc4c2b8, 0.00035); // warm hazy horizon

const sunLight = new THREE.DirectionalLight(0xfff0d8, 2.6);
scene.add(sunLight, sunLight.target);
const hemi = new THREE.HemisphereLight(0xa8c8ee, 0x3a5a70, 0.5);
scene.add(hemi);

// ---- world ----
const ocean = createOcean(scene, renderer);
if (ocean.mesh.material.uniforms?.sunDir) ocean.mesh.material.uniforms.sunDir.value.copy(sun);
let last = resume((() => { try { return localStorage.getItem('boat.last'); } catch { return null; } })());   // where the boat was when the page closed (saveBoat)
let baseSpeed = last.wind?.speed ?? 7, baseDir = last.wind?.dir ?? Math.PI * 0.25;
const wind = new Wind({ speed: baseSpeed, dir: baseDir });
ocean.mesh.material.uniforms.skyHorizon?.value.copy(scene.fog.color);
const clouds = createClouds(scene, sun);
ocean.onMirrorCamera = (cam, rt) => clouds.prepare(renderer, cam, 'refl', rt); // half-res clouds for the water reflection
const islands = createIslands(scene, MOBILE);
const spray = createSpray(scene, MOBILE), _windV = new THREE.Vector3(), _windB = new THREE.Vector3();
const lee = createLee(); wind.lee = lee; ocean.setLee(lee); wind.boats = [];   // what the land and the other boats keep from us
const windAt = (x, z) => wind.sample(x, z, _windB);   // local true wind (m/s, blowing toward) for the chart's barbs
spray.setSun(sun);
const yacht = new Yacht(scene, ocean);
const nav = createNavLights({ id: yacht.id, bowZ: HULL.bowZ, sternZ: HULL.sternZ, beam: HULL.beam, sheerY: HULL.sheerY }); yacht.group.add(nav.group);   // COLREGs lights
// multiplayer: spawn at a random open-water spot near the start so players don't stack on top of each other
// AIS targets for the chart: other players with speed; 'lost' when no report for 3 s
const aisTargets = () => { const now = performance.now() / 1000; return remotes.list().map(q => { const p = net.peers.get(q.id); return { ...q, sog: p?.s?.v || 0, lost: !p || now - (p.ts || 0) > 3 }; }); };
const spawn = () => { for (let i = 0; i < 20; i++) { const x = (Math.random() - 0.5) * 300, z = (Math.random() - 0.5) * 200; if (groundHeight(x, z) < -Math.max(6, yacht.dims.draft + 1.5)) return { x, z }; } return {}; };
// back to where she was, unless another yacht was picked since and doesn't fit there: too deep for the spot, or a berth that isn't hers
if (last.at && (groundHeight(last.at.x, last.at.z) > -(last.boat === yacht.id ? 0.6 : 1.1) * yacht.dims.draft || (last.boat !== yacht.id && inMarinaZone(last.at.x, last.at.z)))) last.at = null;
if (!last.at) last = resume(null);
yacht.reset(last.at || spawn());
const LOA = yacht.dims.loa, BK = LOA / 10;          // boat-size scale vs the 10 m sloop (camera, streak heights)
ocean.setBoat(yacht.dims.wake);
{ const b = new THREE.Box3(); yacht.group.updateMatrixWorld(true);   // only what reaches down to the waterline goes into the water's depth pass
  yacht.group.traverse(o => { if (!o.isMesh || o.userData.thinWater !== undefined) return; o.geometry.computeBoundingBox(); o.userData.thinWater = b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).min.y < yacht.group.position.y + 0.35; }); }
// boat selector: reload with ?boat=...
const boatSel = document.getElementById('boatSel');
function setBoat(id) { const u = new URL(location.href); u.searchParams.set('boat', id); location.href = u.href; }
boatSel.value = yacht.id;
boatSel.addEventListener('change', () => setBoat(boatSel.value));
boatSel.addEventListener('keydown', e => { e.preventDefault(); boatSel.blur(); }); // keep the sim keys (E, A, D ...) from type-selecting a boat
// language selectors: the start screen's reloads back to it, the in-game one goes on sailing
for (const s of document.querySelectorAll('.lang')) {
  s.value = document.documentElement.lang;
  s.addEventListener('change', () => { try { localStorage.setItem('lang', s.value); } catch {}
    if (s.id) return setBoat(yacht.id);
    const n = document.getElementById('startName').value.trim(); if (n) try { localStorage.setItem('mp.name', n); } catch {}
    location.reload(); });
  if (s.id) s.addEventListener('keydown', e => { e.preventDefault(); s.blur(); });
}
// ---- multiplayer (single-player still works when /ws is unreachable) ----
let myName = ''; try { myName = localStorage.getItem('mp.name') || ''; } catch {}
if (!myName) { myName = 'Sailor-' + (1000 + Math.floor(Math.random() * 9000)); try { localStorage.setItem('mp.name', myName); } catch {} }
yacht.setName(myName);   // painted on her stern
const net = createNet({ name: myName, boat: yacht.id });
const remotes = createRemotes(scene, ocean, net); // builds hidden template boats now so the warm-up below compiles their shaders
let wndDirty = false, wndT = 0, stT = 0;
const applyWind = m => { if (m && Number.isFinite(m.dir) && Number.isFinite(m.speed)) { baseDir = m.dir; baseSpeed = clamp(m.speed, 0, 33); } }; // no echo: sendWind only from the keys
net.on('wind', applyWind); net.on('welcome', m => { if (m.wind) applyWind(m.wind); else wndDirty = true; });   // a server that has no wind yet takes ours
const r3 = (v, k = 1000) => Math.round((v || 0) * k) / k;
function sendState() {
  const T = yacht.telemetry, p = yacht.group.position, S = yacht.sails;
  net.sendState({ x: r3(p.x, 100), z: r3(p.z, 100), h: r3(T.heading), hl: r3(T.heel), p: r3(T.pitch), v: r3(T.speed, 100),
    mt: r3(S.main.theta), mf: r3(S.main.flap), ma: r3(S.main.alpha), jt: r3(S.jib.theta), jf: r3(S.jib.flap), ja: r3(S.jib.alpha),
    st: r3(S.spin.theta), sf: r3(S.spin.flap), sa: r3(S.spin.alpha), mh: r3(yacht.mainH), jF: r3(yacht.jibF), sF: r3(yacht.spinF) });
}
const $ = id => document.getElementById(id);
const noMarina = (x, z) => inMarinaZone(x, z) ? 5 : groundHeight(x, z);   // race courses + dolphins treat the marina area as land
const race = createRace({ scene, ocean, islands: Object.assign({}, islands, { groundHeight: noMarina }), yacht, wind });
// ---- shared race: server owns the lifecycle; clients rebuild the course from params and report progress ----
let raceSnap = null;                                  // last server snapshot (null = idle / offline / we left it)
let srvRace = null, left = 0;                         // the snapshot as it came; id of the race this boat has left by a reset
race.clockNow = () => net.clock.now();
race.onEvent = ev => net.sendRace(ev);
const onRace = r => {
  srvRace = r; if (r && r.id === left) r = null;
  raceSnap = r && r.state !== 'idle' ? r : null; race.apply(raceSnap);
  const c = raceSnap?.course; Object.assign(_vhfRace, { by: raceSnap?.by || '', bearing: c ? Math.round(((Math.atan2(-Math.sin(c.d + c.rot * D2R), -Math.cos(c.d + c.rot * D2R)) * 180 / Math.PI) % 360 + 360) % 360) : -1,
    finishers: raceSnap ? raceSnap.e.filter(e => e.f).sort((a, b) => a.f - b.f).map(e => ({ n: e.n, ms: e.f, me: e.i === net.id })) : [] });
};
net.on('welcome', m => onRace(m.race));
net.on('race', m => { if (m.op === 'deny') race.note(tr(m.reason), true); else onRace(m.race); });
net.on('status', c => { if (!c) onRace(null); });   // lost the server: the race becomes local/idle
function leaveRace() {   // no race for this boat: the server drops her from the shared one, the others sail on; a new course is laid here
  if (raceSnap) { left = raceSnap.id; net.sendRace({ op: 'leave' }); onRace(srvRace); }
  race.setup(false);
}
function callRace() {
  if (!net.connected) return race.setup();
  if (srvRace?.id === left && srvRace.state !== 'finished') { left = 0; onRace(srvRace); }   // it is still on: back in, from the start line
  if (raceSnap && raceSnap.state !== 'finished') return race.note(tr('Race in progress - join at the start'), true);
  const pr = race.plan(); if (!pr) return race.note(tr('No deep water for a course here - sail away from the islands, press B'), true);
  net.sendRace({ op: 'call', course: pr });
}
const howto = createHowTo(), board = createLeaderboard($('rBoard'));
$('rCall').onclick = e => { callRace(); e.currentTarget.blur(); }; $('rHow').onclick = e => { howto.open(); e.currentTarget.blur(); };
$('rReset').onclick = e => { pressKey('KeyR'); e.currentTarget.blur(); };   // a key press: the marina casts off on it too
const tour = createTour({ race: howto.open, keys: () => toggleHelp(false), telltale() {   // the first ribbon in view, as a point on the screen
  const a = yacht._ttMesh.geometry.attributes.position, n = a.count / yacht._tt.length, v = new THREE.Vector3();
  for (let i = n >> 1; i < a.count; i += n) {
    if (!v.fromBufferAttribute(a, i).lengthSq()) continue;   // hidden behind the sail
    yacht._ttMesh.localToWorld(v).project(camera);
    if (Math.abs(v.x) < 0.95 && v.y < 0.8 && v.y > -0.4 && v.z < 1) return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }
} });
$('helpBtn').onclick = e => { e.currentTarget.blur(); tour.open(); };
let boardT = 0;
const chartItems = { buildings: islands.houses, solid: [] };   // the marina adds hers below
const minimap = createMinimap(groundHeight, islands.places, chartItems), compass = createCompass(), instruments = createInstruments(), radio = createRadio(), vhf = createVHF(); // vhf after radio: it docks under #radio
const voice = createVoice({ net, camera, getPeerPos: id => remotes.pos(id), vhf }); // shout (3D, open mic) + VHF ch16 PTT
const _vhfPlaces = islands.places.filter(p => p.kind !== 'sea').map(p => p.name), _vhfRace = { state: '', timeText: '', legText: '', nextType: '', ocs: false };
const _vhf = { windDirFrom: 0, windSpeed: 0, bft: 0, bftName: '', heading: 0, speed: 0, vesselName: { endeavour: 'Endeavour', hanse460: 'Hanse 460', comanche: 'Comanche' }[yacht.id] || 'Sloop', aground: false, race: _vhfRace, places: _vhfPlaces };
const lighthouse = createLighthouse(scene, groundHeight);
const lhMark = { x: lighthouse.position.x, z: lighthouse.position.z, label: 'Fl(2)10s', kind: 'lighthouse', next: false };
function raceMarks() { // minimap marker list from the live course (positions follow the floating buoys)
  const c = race.course; if (!c) return null; // course is laid at load, so show marks in setup too
  const nt = race.nextType, line = nt === 'start' || nt === 'finish';
  const P = (f, o) => f?.obj?.position ?? o;
  return [
    { ...xz(P(c.fWind, c.wind)), label: tr('W|mark'), kind: 'mark', next: nt === 'mark' },
    { ...xz(P(c.fOff, c.off)), label: '', kind: 'mark', next: false },
    { ...xz(P(c.fG1, c.g1)), label: tr('G|mark'), kind: 'gate', next: nt === 'gate' },
    { ...xz(P(c.fG2, c.g2)), label: tr('G|mark'), kind: 'gate', next: nt === 'gate' },
    { ...xz(P(c.fPin, c.pin)), label: tr('Pin'), kind: 'pin', next: line },
    { ...xz(P(c.fCom, c.com)), label: tr('RC'), kind: 'committee', next: false },
  ];
}
const xz = p => ({ x: p.x, z: p.z });
const _nm = { x: 0, z: 0, type: '' }, _cog = { x: 0, z: 0 };
function nextMark() { // reused object: next leg's target (gate = midpoint of buoys, start/finish = line centre)
  const c = race.course, nt = race.nextType; if (!c || (race.state !== 'racing' && race.state !== 'countdown') || !nt) return null;
  const P = (f, o) => f?.obj?.position ?? o;
  const a = nt === 'mark' ? P(c.fWind, c.wind) : nt === 'gate' ? P(c.fG1, c.g1) : P(c.fPin, c.pin);
  const b = nt === 'mark' ? a : nt === 'gate' ? P(c.fG2, c.g2) : P(c.fCom, c.com);
  _nm.x = (a.x + b.x) / 2; _nm.z = (a.z + b.z) / 2; _nm.type = nt; return _nm;
}

// ---- input ----
const keys = new Set();
let stowed = last.trim.mainReef === 3 && last.trim.jibFurl === 1 ? { main: 0, jib: 0 } : null; // settings saved by the '0' stow-all toggle
const windSound = createWindSound(); // own AudioContext: engine-off suspend must not mute the wind
const rigSound = createRigSound();  // creaks, halyards, winches; shares the wind's context, muted with the yacht sounds
const waterSound = createWaterSound(), bowWave = createBowWave(scene, yacht, ocean);
const dolphins = createDolphins({ scene, ocean, yacht, camera, groundHeight: noMarina }); // built before the shader warm-up below
addEventListener('pointerdown', () => { windSound.start(); waterSound.start(); dolphins.start(); rigSound.start(windSound.ctx); }, { once: true });
addEventListener('keydown', e => {
  windSound.start(); waterSound.start(); dolphins.start(); rigSound.start(windSound.ctx); // needs a user gesture; repeat calls are cheap
  if (e.code === 'KeyM') { const m = !windSound.muted; setMute('wind', m); setMute('water', m); }
  if (e.code === 'KeyH' && !e.repeat) horn.set(!mute.yacht);
  keys.add(e.code);
  if (!e.repeat) {
    if (e.code === 'KeyR') freshStart();
    if (e.code === 'KeyB') callRace();
    if (e.code === 'KeyY') setBoat({ sloop: 'hanse460', hanse460: 'comanche', comanche: 'endeavour' }[yacht.id] || 'sloop');
    if (e.code === 'KeyN') minimap.toggle();
    if (e.code === 'Digit7' || e.code === 'Numpad7') dn.cycleMode();   // time of day: auto / day / night
    if (e.code === 'KeyF') minimap.toggleSize();
    if (e.code === 'KeyV') minimap.toggleVectors();
    if (e.code === 'Equal' || e.code === 'Minus') minimap.setZoom(e.code === 'Equal' ? 1 : -1);
    if (e.code === 'KeyC') compass.toggle();
    if (e.code === 'Backslash') rig.cycle();
    if (e.code === 'Tab') document.body.classList.toggle('nohud');
    if (e.code === 'Slash') toggleHelp();
    if (e.code === 'Digit1' || e.code === 'Numpad1') { controls.mainReef = (controls.mainReef + 1) % 4; stowed = null; }
    if (e.code === 'Digit0' || e.code === 'Numpad0') {
      if (stowed) { controls.mainReef = stowed.main; controls.jibFurl = stowed.jib; stowed = null; }
      else { stowed = { main: controls.mainReef, jib: controls.jibFurl }; controls.mainReef = 3; controls.jibFurl = 1; controls.spinnaker = false; }
    }
    if (e.code === 'KeyP') controls.spinnaker = !controls.spinnaker;
    if (e.code === 'KeyI') { controls.engineOn = !controls.engineOn; engineSound(controls.engineOn); } // key press = user gesture for WebAudio
  }
  if (e.code === 'Space') { controls.throttle = 0; e.preventDefault(); }
  if (e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyH') horn.set(false); });
addEventListener('blur', () => keys.clear());
const down = (...c) => c.some(k => keys.has(k));
const START = { rudder: 0, sheet: 0.5, mainReef: 0, jibFurl: 0, jibCar: 0, vang: 0.5, spinnaker: false, engineOn: false, throttle: 0 };
const controls = { ...START, ...last.trim };
yacht.reefM = controls.mainReef; yacht.jibF = controls.jibFurl;   // the sails as they were, not being lowered again
function freshStart() {   // R or the RESET button: open water, everything as at the first start, no race. The wind stays as the players set it
  if (controls.engineOn) engineSound(false);
  Object.assign(controls, START); stowed = null; yacht.reset(spawn()); leaveRace();
}
// on-screen helm: sail buttons (left of the instruments) and engine lever (right); buttons reuse the keyboard actions
const pressKey = code => { dispatchEvent(new KeyboardEvent('keydown', { code })); dispatchEvent(new KeyboardEvent('keyup', { code })); };
const throttleUI = createThrottle(controls, () => pressKey('KeyI')), sailUI = createSailPanel(controls, pressKey);
let navOn = (() => { try { return localStorage.getItem('nav.on') !== '0'; } catch { return true; } })();   // nav lights switch, remembered
const auxUI = createAuxPanel(() => navOn, v => { navOn = v; try { localStorage.setItem('nav.on', v ? '1' : '0'); } catch {} }, on => horn.set(on && !mute.yacht));

// ---- WIND panel: the same shared wind as Q E Z X, for a mouse or a finger. Direction = where it blows from; the arrow points where it goes, north up ----
{ const dirty = e => { wndDirty = true; if (e.type === 'change') e.target.blur(); };   // blur: the arrow keys go back to the helm
  $('wSpd').oninput = e => { baseSpeed = e.target.value / KN; dirty(e); }; $('wDir').oninput = e => { baseDir = (e.target.value - 180) * D2R; dirty(e); };
  $('wSpd').onchange = $('wDir').onchange = dirty; }
function showWind() {   // also when the keys or another player change it
  const kn = Math.round(baseSpeed * KN), from = (Math.round((baseDir / D2R + 180) / 5) * 5 % 360 + 360) % 360;
  $('wSpd').value = kn; $('wDir').value = from; setText($('wSpdV'), `${kn} ${tr('kn')}`); setText($('wDirV'), `${from}°`); $('wArrow').style.transform = `rotate(${from}deg)`;
}

// ---- sound mute buttons (wind / water / yacht = engine + horn), in the SOUND panel; remembered per browser ----
const mute = (() => { try { return { wind: false, water: false, yacht: false, ...JSON.parse(localStorage.getItem('snd.mute') || '{}') }; } catch { return { wind: false, water: false, yacht: false }; } })();
const sndBtn = {};
let au = null;   // engine sound graph (created on first ignition)
function setMute(k, m) {
  mute[k] = !!m; try { localStorage.setItem('snd.mute', JSON.stringify(mute)); } catch {}
  if (k === 'wind') windSound.setMuted(mute.wind); else if (k === 'water') { waterSound.setMuted(mute.water); dolphins.setMuted(mute.water); }
  else if (mute.yacht) { horn.set(false); if (au) au.master.gain.setTargetAtTime(0, au.ctx.currentTime, 0.05); }
  if (sndBtn[k]) { sndBtn[k].classList.toggle('muted', mute[k]); sndBtn[k].title = tr(mute[k] ? 'Unmute {0}' : 'Mute {0}', sndBtn[k].dataset.name); }
}
for (const [k, name, label] of [['wind', tr('wind sound'), tr('Wind')], ['water', tr('water sound'), tr('Water')], ['yacht', tr('yacht sounds (engine, horn)'), tr('Boat')]]) {
  const b = sndBtn[k] = document.createElement('button'); b.className = 'sndBtn'; b.dataset.name = name;
  b.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#i-${k === 'yacht' ? 'horn' : k}"/></svg>${label}`;
  b.addEventListener('click', () => { windSound.start(); waterSound.start(); setMute(k, !mute[k]); b.blur(); });
  document.querySelector('#soundp .btns').appendChild(b); setMute(k, mute[k]);
}

const marina = createMarina({ scene, yacht, groundHeight, controls, pressKey, isMuted: () => mute.water, camera }); // before the shader warm-up
chartItems.buildings.push(...marina.houses); chartItems.solid.push(...marina.solid);
const anchor = createAnchor({ scene, yacht, groundHeight, controls, pressKey, leaveBerth: () => { if (marina.state.moored) marina.throwLines(); } });
if (last.fenders) marina.setFenders(true);
if (last.moored) { marina.throwLines(); $('marCard').style.display = 'none'; }   // the same lines again, without the score
if (last.anchor) Object.assign(anchor.tackle, last.anchor);
function saveBoat() {
  const p = yacht.pos, { sheet, mainReef, jibFurl, jibCar, vang, spinnaker } = controls, { L, x, z, down, set } = anchor.tackle;
  try { localStorage.setItem('boat.last', JSON.stringify({ boat: yacht.id, at: { x: p.x, z: p.z, heading: yacht.heading, speed: yacht.telemetry.speed }, trim: { sheet, mainReef, jibFurl, jibCar, vang, spinnaker },
    wind: { dir: baseDir, speed: baseSpeed }, moored: !!marina.state.moored, fenders: marina.state.fenders, anchor: L ? { L, x, z, down, set } : null })); } catch {}
}
addEventListener('pagehide', saveBoat); setInterval(saveBoat, 2000);   // the interval: a phone may drop the page without a word
const harbour = createHarbour({ scene, ocean, camera, yacht, marina, wind, groundHeight, now: () => rig.now() });   // moored boats, people, gulls, flags, small craft

// ---- engine sound (WebAudio): firing-rate saw + sub + filtered noise; created on the first ignition key press ----
function engineSound(on) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!au) {
    const ctx = new AC(), master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.connect(master);
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; g2.gain.value = 0.4; o1.connect(lp); o2.connect(g2); g2.connect(lp);
    const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 400; const ng = ctx.createGain(); ng.gain.value = 0.1;
    ns.connect(bp); bp.connect(ng); ng.connect(master);
    o1.start(); o2.start(); ns.start();
    au = { ctx, master, lp, o1, o2, ng };
  }
  if (on) au.ctx.resume(); else { au.master.gain.setTargetAtTime(0, au.ctx.currentTime, 0.1); setTimeout(() => { if (!controls.engineOn) au.ctx.suspend(); }, 800); }
}
function updateEngineSound(T) {
  if (!au || !controls.engineOn) return;
  const now = au.ctx.currentTime, rpm = T.rpm || 0, f = rpm / 30; // 4-stroke 4-cyl: 2 firings per revolution
  au.o1.frequency.setTargetAtTime(f, now, 0.05); au.o2.frequency.setTargetAtTime(f / 2, now, 0.05);
  au.lp.frequency.setTargetAtTime(120 + rpm * 0.15, now, 0.05);   // muffled: engine box closed
  au.ng.gain.setTargetAtTime(0.05 + 0.1 * Math.abs(T.throttle || 0), now, 0.1);
  au.master.gain.setTargetAtTime(mute.yacht || rig.frozen ? 0 : T.engineRunning ? 0.025 + 0.035 * Math.max(0, (rpm - 800) / 2200) : 0.02, now, 0.08);   // hushed (~-9 dB)
}

// ---- camera: views, handheld motion, movie and photo mode (camera.js) ----
const rig = createCameraRig({ camera, renderer, scene, yacht, ocean, groundHeight, net, race,
  getDn: () => dn, getPost: () => post, getRain: () => weather.now.rain });

// ---- wind streaks ----
const N = 400, BOX = 80;
const sp = new Float32Array(N * 3), life = new Float32Array(N), col = new Float32Array(N * 6), lp = new Float32Array(N * 6);
const rnd = (a, b) => a + Math.random() * (b - a);
for (let i = 0; i < N; i++) {
  sp.set([rnd(-BOX, BOX), rnd(0.5, 14) * BK, rnd(-BOX, BOX)], i * 3);
  life[i] = Math.random();
}
const sg = new THREE.BufferGeometry();
sg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
const streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({
  vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
streaks.frustumCulled = false; streaks.layers.set(3);   // not in the water's mirror: they fade by colour, not alpha, so there each one blotted out the sky as a black speck
scene.add(streaks);
const tmpV = new THREE.Vector3(), _sw = new THREE.Vector3();
let camPrev = [0, 0], camPrevInit = false;
function updateStreaks(dt) {
  if (!camPrevInit) { camPrev = [camera.position.x, camera.position.z]; camPrevInit = true; }
  const c = camera.position, y0 = yacht.group.position.y;
  for (let i = 0; i < N; i++) {
    life[i] += dt / 3;
    let x = sp[i*3] , y = sp[i*3+1], z = sp[i*3+2];
    // positions stored relative to camera in x/z; drift with wind
    const w = wind.sample(c.x + x, c.z + z, _sw);
    if (life[i] > 1) { life[i] = 0; x = rnd(-BOX, BOX); y = rnd(0.5, 14) * BK; z = rnd(-BOX, BOX); }
    x += w.x * dt; z += w.z * dt;
    // wrap into the box around the camera (camera motion is absorbed via wrap, cheap)
    const rx = c.x - (camPrev[0]), rz = c.z - (camPrev[1]);
    x -= rx; z -= rz;
    x = ((x + BOX) % (2*BOX) + 2*BOX) % (2*BOX) - BOX;
    z = ((z + BOX) % (2*BOX) + 2*BOX) % (2*BOX) - BOX;
    sp[i*3] = x; sp[i*3+1] = y; sp[i*3+2] = z;
    const f = Math.sin(Math.PI * life[i]) * 0.5 * (1 - Math.max(Math.abs(x), Math.abs(z)) / BOX);
    const len = 0.12 * Math.min(w.length(), 20) + 0.3;
    tmpV.copy(w).normalize().multiplyScalar(len);
    const wx = c.x + x, wy = y0 + y - 1, wz = c.z + z;
    const j = i * 6; lp[j] = wx; lp[j + 1] = wy; lp[j + 2] = wz; lp[j + 3] = wx + tmpV.x; lp[j + 4] = wy; lp[j + 5] = wz + tmpV.z;
    col[j] = col[j + 1] = col[j + 2] = f; col[j + 3] = col[j + 4] = col[j + 5] = 0; // fades toward tail
  }
  camPrev[0] = c.x; camPrev[1] = c.z;
  sg.attributes.position.needsUpdate = true;
  sg.attributes.color.needsUpdate = true;
}

// ---- HUD ----
const el = Object.fromEntries(['rTime','rLeg','sea','warn','sheetv','sheetbar','online'].map(i => [i, $(i)]));
const setText = (e, v) => { if (e.textContent !== v) e.textContent = v; };   // no layout work unless it changed
const BFT_KN = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64]; // lower edge of Bft 1..12 in kn
const BFT_NAME = ['Calm', 'Light air', 'Light breeze', 'Gentle breeze', 'Moderate breeze', 'Fresh breeze', 'Strong breeze',
  'Near gale', 'Gale', 'Strong gale', 'Storm', 'Violent storm', 'Hurricane force'];
function updateHud(t) { // speed, heading, wind, heel, rudder, sails, engine live on the bottom instruments
  const T = yacht.telemetry;
  const bf = BFT_KN.filter(k => k <= (T.tws ?? wind.speed) * KN).length;
  const slide = Math.abs(T.leeway), over = Math.abs(T.heel) > 0.56 || (slide > 0.5 && slide < 2.2 && T.speed > 0.8 && T.aws > 8 && T.mainReef < 3);   // laid over, or stalled and sliding sideways
  if (!$('windp').classList.contains('shut')) showWind();
  setText(el.sea, `Bft ${bf} ${tr(BFT_NAME[bf])}`);
  const warn = T.capsized ? tr('CAPSIZED') : yacht.aground ? tr('AGROUND') : Math.abs(T.heel) > 0.35 && T.sheet < 0.7 && T.rudder * Math.sign(T.twa) < -0.3 ? tr('LET THE SHEET OUT (S) TO TURN AWAY')   // the main holds her bow up: with the sheets out even Endeavour turns
    : over ? tr('EASE (S) / REEF (1)') : '';
  if (el.warn.textContent !== warn) { el.warn.innerHTML = warn && `<svg class="ic" aria-hidden="true"><use href="#i-warn"/></svg>${warn}`; el.warn.classList.toggle('bad', !!yacht.aground); }
  setText(el.online, net.connected ? tr('● {0} online', net.peers.size + 1) : tr('offline'));
  $('race').classList.toggle('idle', race.state === 'setup');   // no race on: only the headline, the start line and the buttons
  const sheet = (controls.sheet * 100).toFixed(0) + '%';
  if (el.sheetv.textContent !== sheet) { el.sheetv.textContent = sheet; el.sheetbar.style.cssText = `left:0;width:${sheet}`; }
}

// ---- resize ----
addEventListener('resize', () => {
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// Frame time over 2 s of steady running; too slow -> 15% fewer pixels a side, down to 55%.
// ponytail: only ever steps down (no hunting up and down); a reload starts at full resolution again.
function watchFps(raw) {
  if (document.hidden) return;   // a throttled background page says nothing about the GPU
  if (pace.slow(raw) && resK > 0.55) { resK = Math.max(0.55, resK * 0.85); dispatchEvent(new Event('resize')); }
}

// ---- loop ----
const clock = new THREE.Clock();
const seaWind = new THREE.Vector2(Math.sin(wind.dir) * wind.speed, -Math.cos(wind.dir) * wind.speed);
let sndDt = 0, sndHit = 0, simT = 0, quiet = false;
function frame(now) {
  if (!pace.due(now)) { requestAnimationFrame(frame); return; }   // frame cap
  const raw = clock.getDelta(), real = Math.min(raw, 0.1), held = rig.frozen, dt = held ? 0 : real, t = simT += held ? 0 : raw;   // held: photo mode offline
  if (clock.elapsedTime > 5) watchFps(raw);   // up to 10 fps runs in real time (yacht substeps at 1/120 s); below that the sim slows rather than jumps

  // controls
  const steer = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
  controls.rudder = steer
    ? clamp(controls.rudder + steer * 1.6 * dt, -1, 1)
    : window.tiltSteer != null ? clamp(window.tiltSteer, -1, 1)   // phone tilt (mobile.js) sets the helm directly; keys/buttons override
    : controls.rudder * Math.exp(-2.5 * dt); // spring back
  const haul = (down('KeyW', 'ArrowDown') ? 1 : 0) - (down('KeyS', 'ArrowUp') ? 1 : 0);   // with Shift: the boom vang instead of the sheets
  if (down('ShiftLeft', 'ShiftRight')) controls.vang = clamp(controls.vang + haul * 0.6 * dt, 0, 1);
  else controls.sheet = clamp(controls.sheet - haul * 0.35 * dt, 0, 1);
  controls.jibFurl = clamp(controls.jibFurl + ((down('Digit3', 'Numpad3') ? 1 : 0) - (down('Digit2', 'Numpad2') ? 1 : 0)) * 0.25 * dt, 0, 1);
  controls.jibCar = clamp(controls.jibCar + ((down('KeyL') ? 1 : 0) - (down('KeyJ') ? 1 : 0)) * 0.6 * dt, -1, 1);
  controls.throttle = clamp(controls.throttle + ((down('KeyT') ? 1 : 0) - (down('KeyG') ? 1 : 0)) * 0.5 * dt, -0.6, 1);
  baseDir += ((down('KeyE') ? 1 : 0) - (down('KeyQ') ? 1 : 0)) * 0.5 * dt;
  baseSpeed = clamp(baseSpeed + ((down('KeyX') ? 1 : 0) - (down('KeyZ') ? 1 : 0)) * 2 * dt, 0, 33);
  wind.setBase(baseSpeed, baseDir);
  if (down('KeyQ', 'KeyE', 'KeyZ', 'KeyX')) wndDirty = true;
  if (wndDirty && t - wndT > 0.25) { wndDirty = false; wndT = t; net.sendWind(baseDir, baseSpeed); } // ~4/s while changing, final value after release
  if (t - stT >= 0.1) { stT = t; sendState(); }

  wind.update(dt);
  { // sea state follows the set wind within ~30 s (at 60 s lag a 44 kn wind sat over a 1 m sea), not the gusts: they would change wavelength -> wave speed
    const a = 1 - Math.exp(-dt / 10);
    seaWind.x += (Math.sin(wind.baseDir) * wind.baseSpeed - seaWind.x) * a;
    seaWind.y += (-Math.cos(wind.baseDir) * wind.baseSpeed - seaWind.y) * a;
    ocean.setWind(Math.hypot(seaWind.x, seaWind.y), Math.atan2(seaWind.x, -seaWind.y));
  }
  lee.update(dt, wind.baseDir, Math.hypot(seaWind.x, seaWind.y), ocean.hs);
  wind.boats.length = 0;   // boats with sails up shade the water along their apparent wind
  for (const q of remotes.list()) {
    const s = net.peers.get(q.id)?.s; if (!s || (s.mh ?? 1) < 0.1 && (s.jF ?? 0) > 0.9 && (s.sF ?? 0) < 0.1) continue;
    const ax = Math.sin(wind.dir) * wind.speed - Math.sin(q.heading) * (s.v || 0), az = -Math.cos(wind.dir) * wind.speed + Math.cos(q.heading) * (s.v || 0), a = Math.hypot(ax, az) || 1;
    wind.boats.push({ x: q.x, z: q.z, ux: ax / a, uz: az / a, h: { hanse460: 22, comanche: 47, endeavour: 51 }[q.boat] ?? 14 });
  }
  weather.update(dt, camera, rig.now(), dn.dark);
  dn.update(real, yacht.group.position, camera); renderer.toneMappingExposure *= rig.exposure;   // sun/moon/sky/fog/env before anything reads them
  ocean.update(t, camera);
  yacht.update(dt, t, wind, controls);
  islands.collide(yacht, dt);
  marina.update(dt, t);
  harbour.update(dt, t, dn.dark);
  anchor.update(dt, (down('Digit8', 'Numpad8') ? 1 : 0) - (down('Digit9', 'Numpad9') ? 1 : 0));
  remotes.update(dt, t, camera, dn.dark, crew.storm);
  voice.update(dt);
  const bw = bowWave.update(dt, t);
  islands.update(t, camera);
  spray.update(dt, yacht, ocean, wind.sample(yacht.group.position.x, yacht.group.position.z, _windV));
  dolphins.update(dt, t);
  ocean.pushWake(yacht.group.position.x, yacht.group.position.z, yacht.telemetry.heading, yacht.telemetry.speed, t);
  rig.update(real, t, bw);
  yacht.setViewer(camera);
  crew.update(dt, t, controls, camera, rig.helm); yacht.bimini.visible = !rig.helm;   // it would hide the sea from the helm
  race.update(dt, t, camera, dn.dark, crew.storm);
  if ((boardT -= dt) <= 0) { boardT = 0.25; const p = yacht.group.position;
    board.update(raceSnap, net.id, e => { if (e.i === net.id) return race.distTo(e.l, p.x, p.z); const s = net.peers.get(e.i)?.s; return s ? race.distTo(e.l, s.x, s.z) : Infinity; }, race.legCount); }
  lighthouse.update(t, camera);
  { const T = yacht.telemetry, p = yacht.group.position;
    minimap.update(dt, { x: p.x, z: p.z, heading: T.heading || 0, speed: T.speed || 0, windDir: wind.dir + Math.PI, windSpeed: wind.speed, windAt, marks: [lhMark, ...marina.marks, ...anchor.marks, ...(raceMarks() || [])], trail: true, peers: aisTargets(),
      cogVel: (_cog.x = yacht.vel.x, _cog.z = yacht.vel.z, _cog), aws: T.aws, awa: T.awa, tws: T.tws, twd: (T.heading || 0) + T.twa,
      nextMark: nextMark(), optTwaUp: 43 * Math.PI / 180, optTwaDown: 145 * Math.PI / 180 });
    { const bf = BFT_KN.filter(k => k <= (T.tws ?? wind.speed) * KN).length;
      Object.assign(_vhfRace, { state: race.state, timeText: el.rTime.textContent, legText: el.rLeg.textContent, nextType: race.nextType, ocs: race.ocs });
      Object.assign(_vhf, { windDirFrom: wind.dir + Math.PI, windSpeed: wind.speed, bft: bf, bftName: BFT_NAME[bf], heading: T.heading || 0, speed: T.speed || 0, aground: !!yacht.aground, sky: weather.report });
      vhf.update(dt, _vhf); }
    throttleUI.update(T); sailUI.update(T); auxUI.update();
    instruments.update(dt, {
      x: p.x, z: p.z, heading: T.heading || 0, speed: T.speed || 0,
      cogVel: _cog, aws: T.aws, awa: T.awa, tws: T.tws, twd: (T.heading || 0) + T.twa,
      windDir: wind.dir + Math.PI, windSpeed: wind.speed,
      nextMark: _nm, optTwaUp: 43 * Math.PI / 180, optTwaDown: 145 * Math.PI / 180,
      T, depth: -groundHeight(p.x, p.z), draft: yacht.dims.draft,
      race: { state: race.state, timeText: el.rTime.textContent, legText: el.rLeg.textContent },
      engine: { on: controls.engineOn, running: T.engineRunning, rpm: T.rpm, throttle: controls.throttle } });
    compass.update(dt, { heading: T.heading || 0, heel: T.heel || 0, pitch: T.pitch || 0 }); }
  clouds.update(dt, camera, wind.dir, wind.speed, clamp(0.25 + wind.speed / 33 * 0.7, 0, 0.95)); // fair-weather cumulus -> storm overcast
  updateStreaks(dt); streaks.visible = !rig.photo && !rig.movie;
  updateHud(t);
  sndHit = Math.max(sndHit, bw.slamHit);   // a slam lasts one frame: keep it until the sounds next look
  if (quiet !== rig.frozen) {   // a paused world is silent; the mute buttons' own choice comes back afterwards
    quiet = !quiet;
    windSound.setMuted(quiet || mute.wind); waterSound.setMuted(quiet || mute.water); dolphins.setMuted(quiet || mute.water);
  }
  if ((sndDt += real) >= 0.05) {             // 20 Hz: the audio parameters glide to their targets, and ~30 AudioParam calls a frame cost ~1 ms
    updateEngineSound(yacht.telemetry);
    const T = yacht.telemetry, mean = Math.hypot(seaWind.x, seaWind.y) || 1;
    waterSound.update(sndDt, { speed: T.speed || 0, crest: bw.crest, slamHit: sndHit, slam: bw.slam,
      heel: T.heel || 0, camDist: camera.position.distanceTo(yacht.group.position) / BK });
    windSound.update(sndDt, { aws: T.aws || 0, awa: T.awa || 0, tws: T.tws || 0, gust01: clamp((wind.speed / mean - 1) / 0.3, 0, 1),
      luff: T.luff || 0, mainFrac: T.mainFrac ?? 1, jibFurl: T.jibFurl || 0, heel: T.heel || 0, speed: T.speed || 0,
      camYawRel: rig.yawRel(T.heading || 0), bft: 0 });
    rigSound.setMuted(mute.yacht || quiet);
    rigSound.update(sndDt, { aws: T.aws || 0, awa: T.awa || 0, heel: T.heel || 0, speed: T.speed || 0, sheet: controls.sheet, jibFurl: T.jibFurl || 0, mainFrac: T.mainFrac ?? 1,
      boom: yacht.sails.main.theta, mainFlap: yacht.sails.main.flap, jibFlap: yacht.sails.jib.flap, slamHit: sndHit });
    sndDt = 0; sndHit = 0;
  }
  nav.update(camera, navOn ? dn.dark : 0, yacht.telemetry.engineRunning);
  draw();
  if (rig.takeShot()) rig.save(draw, pixelRatio());
  requestAnimationFrame(frame);
}
function draw() {
  clouds.prepare(renderer, camera, 'main'); // half-res cloud raymarch, composited in the scene
  ocean.renderDepth(renderer, scene, camera);
  islands.lite(true); ocean.renderReflection(renderer, scene, camera); islands.lite(false);
  shadows.update(yacht.group.position, dn.key);
  if (post) post.render(scene, camera, dn.key, dn.sun.y > -0.03 ? 1 : 0); else renderer.render(scene, camera);
  shadows.after();
}
const crew = createCrew(yacht, { mobile: MOBILE, mark: () => nextMark(), peers: () => remotes.list(), idle: () => !!marina.state.moored || anchor.tackle.down });   // before createShadows: they cast
const post = MOBILE ? null : createPost(renderer);   // phones draw straight to the screen: the HDR passes cost too much battery
const shadows = createShadows({ renderer, scene, sunLight, boat: yacht.group, loa: LOA, mobile: MOBILE, statics: [islands.group, marina.group, lighthouse.group] });
const weather = createWeather({ scene, wind, clouds, lamps: [lighthouse.position, { x: 480, y: 7, z: -430 }], isMuted: () => mute.wind || rig.frozen, mobile: MOBILE });
const dn = createDayNight({ weather, renderer, scene, sky, sunLight, hemi, pmrem, ocean, clouds, spray, bowWave, islands, streaks, shim: _SHIM, hudEl: $('tod') });
dn.update(0, yacht.group.position, camera);   // builds the first env map + night sky objects before the warm-up compiles everything
window.game = { crew, rig, rigSound, weather, post, shadows, dn, nav, renderer, scene, camera, ocean, clouds, yacht, islands, spray, minimap, compass, lighthouse, race, instruments, radio, vhf, bowWave, waterSound, dolphins, net, remotes, voice, marina, anchor, harbour, controls, wind }; // debug/profiling handle
// Shader warm-up: compile every material once at load, incl. parts hidden at start (spinnaker, bow wave, furl roll,
// exhaust...), for both the screen and the (linear, untonemapped) reflection target. Otherwise the first hoist or
// first time a part appears freezes the game for up to ~2 s while its shaders compile.
{
  const hidden = []; scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  renderer.compile(scene, camera);
  renderer.setRenderTarget(rt); renderer.compile(scene, camera); renderer.setRenderTarget(null);
  rt.dispose(); for (const o of hidden) o.visible = false;
}
frame(performance.now());
// first frame is drawn and mobile.js (runs right after this module) has rearranged the panels: drop the loader
requestAnimationFrame(() => { const l = $('loader'); l.classList.add('done'); setTimeout(() => l.remove(), 500); });

// collapsible hotkeys panel (click the header or press ?)
const helpEl = $('help');
function toggleHelp(force) {
  const c = helpEl.classList.toggle('collapsed', force);
  try { localStorage.setItem('help.collapsed', c ? '1' : ''); } catch {}
}
helpEl.querySelector('.hhead').onclick = () => toggleHelp();
{ let c = '1'; try { c = localStorage.getItem('help.collapsed') ?? '1'; } catch {} toggleHelp(!!c); }   // collapsed by default

// player name (shown above your boat to others)
{ const inp = $('mpName'); inp.value = myName;
  for (const ev of ['keydown', 'keyup']) inp.addEventListener(ev, e => { e.stopPropagation(); if (ev === 'keydown' && e.key === 'Enter') inp.blur(); });
  inp.addEventListener('change', () => { myName = inp.value.trim().slice(0, 20) || myName; inp.value = myName; try { localStorage.setItem('mp.name', myName); } catch {} net.setName(myName); yacht.setName(myName); }); }

// start screen: pick a yacht + name over the live scene. Skipped when the URL already names a boat (in-game switch reloads with ?boat=).
{
  const BOATS = [
    { id: 'sloop', name: 'Sloop', spec: '10 m · 3.2 m beam', desc: 'Nimble and forgiving. Quick to tack. The best boat to learn on.',
      hull: '#f4f6f8', L: [18, 102], mast: 58, H: 50, boom: 34, jib: 0.85 },
    { id: 'hanse460', name: 'Hanse 460', spec: '14 m · 4.8 m beam', desc: 'Modern cruiser-racer. More power and momentum, still easy to handle.',
      hull: '#e9edf1', L: [12, 108], mast: 60, H: 58, boom: 40, jib: 0.9 },
    { id: 'comanche', name: 'Comanche', spec: '30.5 m · 7.8 m beam', desc: 'Record-breaking ocean racer. Swings her keel to windward and planes at over 20 knots.',
      hull: '#c3141b', L: [8, 112], mast: 57, H: 67, boom: 48, jib: 0.97 },
    { id: 'endeavour', name: 'Endeavour J-class', spec: '39.6 m · 6.0 m beam', desc: 'Classic 1934 racer. Huge sails, long overhangs, slow to turn.',
      hull: '#1b2f4a', L: [4, 116], mast: 64, H: 68, boom: 46, jib: 0.8 },
  ];
  const svg = (b) => {   // side silhouette: hull with overhangs, mast, main and jib (bow to the right)
    const [a, z] = b.L, wl = 74, top = wl - 4 - b.H, m = b.mast;
    return `<svg viewBox="0 0 120 90" aria-hidden="true"><path d="M${a} ${wl - 4} L${z} ${wl - 5} L${z - 9} ${wl + 2} L${a + 6} ${wl + 2} Z" fill="${b.hull}" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>`
      + `<path d="M${a + 4} ${wl - 1.2} L${z - 4} ${wl - 2}" stroke="#c23a3a" stroke-width="1"/>`
      + `<line x1="${m}" y1="${wl - 4}" x2="${m}" y2="${top}" stroke="#cfd8e0" stroke-width="1.2"/>`
      + `<path d="M${m - 1} ${top + 2} Q${m - b.boom * 0.42} ${top + b.H * 0.5} ${m - b.boom} ${wl - 9} L${m - 1} ${wl - 8} Z" fill="#fbfcfd" opacity=".95"/>`
      + `<path d="M${m + 1} ${top + b.H * (1 - b.jib) + 2} L${z - 3} ${wl - 6} L${m + 2} ${wl - 8} Z" fill="#eef2f5" opacity=".95"/>`
      + `<path d="M0 ${wl + 1} Q30 ${wl - 1} 60 ${wl + 1} T120 ${wl + 1} V90 H0 Z" fill="rgba(92,200,255,.18)"/></svg>`;
  };
  const el = $('start'), list = el.querySelector('.boats'), nameIn = $('startName'), note = $('startNote');
  let pick = yacht.id;
  list.innerHTML = BOATS.map(b => `<button class="boat" role="radio" data-id="${b.id}">${svg(b)}<b>${tr(b.name)}</b><div class="spec">${tr(b.spec)}</div><div class="desc">${tr(b.desc)}</div></button>`).join('');
  const cards = [...list.children];
  const select = (id) => {
    pick = id;
    for (const c of cards) { const on = c.dataset.id === id; c.setAttribute('aria-checked', on); c.tabIndex = on ? 0 : -1; }
    note.textContent = id === yacht.id ? '' : tr('The game reloads to switch yachts.');
  };
  cards.forEach((c, i) => {
    c.onclick = () => select(c.dataset.id);
    c.onkeydown = (e) => {   // radio-group arrows
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      const n = cards[(i + d + cards.length) % cards.length]; n.focus(); select(n.dataset.id); e.preventDefault();
    };
  });
  let open = false;
  const go = () => {
    myName = nameIn.value.trim().slice(0, 20) || myName;
    try { localStorage.setItem('mp.name', myName); } catch {}
    if (pick !== yacht.id) { setBoat(pick); return; }
    $('mpName').value = myName; net.setName(myName); yacht.setName(myName);
    open = false; el.classList.add('hide');
    windSound.start(); waterSound.start(); dolphins.start(); rigSound.start(windSound.ctx);   // the click is a user gesture: start the audio now
    tour.first();
  };
  $('startGo').onclick = go;
  // while open, the sim must not see keys (typing a name would steer, reef, call races...); Enter sets sail
  for (const t of ['keydown', 'keyup']) addEventListener(t, (e) => {
    if (!open) return;
    e.stopImmediatePropagation();
    if (t === 'keydown' && e.key === 'Enter' && !e.target.closest?.('.boat, a, select')) { e.preventDefault(); go(); }
  }, true);
  // 3D miniatures of the real boat models (remote.js builds them), rendered once in a throwaway renderer, replacing the SVG sketches
  function renderMinis() {
    const W = 400, H = 330, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    try {
      r.setPixelRatio(1); r.setSize(W, H, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
      const sc = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
      sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = 0.6;
      const sun = new THREE.DirectionalLight(0xfff2e0, 2.4); sun.position.set(-3, 5, -2); sc.add(sun, new THREE.HemisphereLight(0xcfe6ff, 0x30506a, 0.9));
      const cam = new THREE.PerspectiveCamera(28, W / H, 0.1, 2000), box = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3();
      const pose = { mt: 0.32, ma: 0.15, mf: 0, jt: 0.26, ja: 0.15, jf: 0, st: 0, sa: 0, sf: 0, mh: 1, jF: 0, sF: 0 };   // close reach, sails drawing
      for (const card of cards) {
        const b = buildBoat(card.dataset.id, ''), u = b.userData;
        u.label.visible = false; u.nav.group.visible = false;
        poseSails(b, pose, 0);
        b.rotation.set(0, 0, 0.1, 'YXZ');   // a little heel
        sc.add(b); b.updateMatrixWorld(true);
        box.setFromObject(b); box.getCenter(c); box.getSize(sz);
        const d = Math.max(sz.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))), sz.z / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect)) * 1.04;
        cam.position.set(c.x + d * 0.88, c.y + d * 0.1, c.z - d * 0.46); cam.lookAt(c); cam.updateMatrixWorld();   // 3/4 view from the starboard bow
        r.render(sc, cam);
        const img = new Image(); img.src = r.domElement.toDataURL('image/png'); img.alt = ''; img.className = 'mini';
        card.querySelector('svg')?.replaceWith(img);
        sc.remove(b); for (const m of [u.main, u.jib, u.spin, u.stay]) m?.geometry.dispose(); u.nav.dispose(); u.label.material.map.dispose(); u.label.material.dispose();
      }
      sc.environment.dispose(); pm.dispose();
    } catch (e) { console.warn('miniatures:', e); }   // the SVG sketches stay
    r.dispose(); r.forceContextLoss();
  }
  if (!new URLSearchParams(location.search).has('boat')) {
    open = true; el.classList.remove('hide');
    nameIn.value = myName; select(yacht.id);
    setTimeout(() => { renderMinis(); nameIn.focus(); }, 600);   // after the loader has faded
  } else setTimeout(tour.first, 900);
}
