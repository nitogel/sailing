// camera.js - the views (chase -> helm -> cinema), handheld motion, water on the lens triggers, movie mode (movie.js) and photo mode (Enter).
//   const rig = createCameraRig({...}); rig.update(dt, t, bw) once a frame, after the boat has moved.
//   rig.frozen: photo mode offline pauses the world (online it keeps running: the others must not see the boat stop).
import * as THREE from 'three';
import { HULL } from './yacht.js';
import { SEAT } from './optimist.js';
import { createMovie } from './movie.js';
import { tr, localize } from './i18n.js';

const KN = 1.943844, D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k, dt) => 1 - Math.exp(-k * dt);
const VIEWS = ['chase', 'helm', 'cinema'];
// smooth, never-repeating hand tremor in -1..1: three incommensurate sines
const tremor = (t, p) => 0.55 * Math.sin(t * 1.7 + p) + 0.3 * Math.sin(t * 3.9 + p * 2.3) + 0.15 * Math.sin(t * 8.3 + p * 4.1);

const svg = d => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CAM = svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'), X = svg('<path d="M6 6l12 12M18 6L6 18"/>');
const CSS = `
body.movie > *:not(#movie):not(.view3d) { display: none !important; }
body.movie .view3d { cursor: none; }
#movie { display: none; position: fixed; inset: 0; z-index: 40; pointer-events: none; }
body.movie #movie { display: block; }
#movie::before, #movie::after { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 11vh; background: #000; transform-origin: top; animation: movie-bar 1.2s ease-out; }
#movie::after { top: auto; bottom: 0; transform-origin: bottom; }
@keyframes movie-bar { from { transform: scaleY(0); } }
body.photo > *:not(#photo):not(.view3d) { display: none !important; }
body.photo .view3d { cursor: grab; touch-action: none; }
#photo { position: fixed; right: 16px; bottom: 16px; width: 252px; max-height: calc(100vh - 32px); overflow: auto; box-sizing: border-box; padding: 12px 14px; z-index: 40; color: #eef4fa; font: 300 12px/1.4 system-ui, -apple-system, sans-serif; letter-spacing: .04em;
  background: rgba(10,18,28,.62); border: 1px solid rgba(255,255,255,.14); border-radius: 12px; backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
#photo[hidden] { display: none; }
#photo header { display: flex; align-items: center; gap: 8px; letter-spacing: .22em; font-size: 11px; margin-bottom: 8px; }
#photo header span { flex: 1; }
#photo label { display: grid; grid-template-columns: 62px 1fr 56px; align-items: center; gap: 8px; margin: 5px 0; }
#photo label output { text-align: right; font-variant-numeric: tabular-nums; }
#photo input[type=range] { width: 100%; min-width: 0; accent-color: #8fd0ff; }
#photo label.chk { display: flex; gap: 8px; }
#photo button { font: inherit; letter-spacing: .1em; color: inherit; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.16); border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 6px 8px; }
#photo button:hover { background: rgba(255,255,255,.18); }
#photo .save { width: 100%; margin: 8px 0 6px; }
#photo small { display: block; opacity: .6; font-size: 10.5px; }
#photo header span { cursor: pointer; }
#photo.min label, #photo.min small { display: none; }
#photo.min .save { margin-bottom: 0; }
@media (max-width: 700px), (max-height: 500px) { #photo { left: 8px; right: 8px; bottom: 8px; width: auto; max-width: 340px; margin-left: auto; max-height: 60vh; } #photo button { min-height: 40px; min-width: 44px; } #photo header span::after { content: "  \\25BE"; } }`;

export function createCameraRig({ camera, renderer, scene, yacht, ocean, groundHeight, net, race, getDn, getPost, getRain }) {
  const LOA = yacht.dims.loa, BK = LOA / 10, dom = renderer.domElement, still = matchMedia('(prefers-reduced-motion: reduce)');
  let seat = 1;   // which side the Optimist's sailor sits on, in the helm view
  let shake = true; try { shake = localStorage.getItem('cam.shake') !== '0'; } catch {}

  // ---- views ----
  let view = 0, cineT = 0, orbYaw = 0, orbPitch = Math.atan2(2, 14), orbDist = Math.hypot(14, 2) * BK ** 0.8, camHeading = 0, init = false, baseY = 0, lift = 0;   // 1.4 x LOA behind (a big yacht rather closer, else her crew are dots), low: water flow past the hull reads as speed
  const off = new THREE.Vector3(), trail = new THREE.Vector3(), _tgt = new THREE.Vector3(), _want = new THREE.Vector3(), _eye = new THREE.Vector3(), _v = new THREE.Vector3();
  let snap = false;   // back from movie or photo mode: take the view's own lens at once
  const setFov = (want, dt) => { if (Math.abs(camera.fov - want) > 0.05) { camera.fov += (want - camera.fov) * (snap ? 1 : ease(2, dt)); camera.updateProjectionMatrix(); } snap = false; };
  // land between the boat (from height y0) and a camera at that offset: how far it has to rise to see her over it
  function landRise(x0, y0, z0, dx, dy, dz) {
    let need = 0;
    for (let i = 2; i <= 8; i++) {
      const f = i / 8, g = groundHeight(x0 + dx * f, z0 + dz * f);
      if (g > 0.3) need = Math.max(need, (g + 6 - y0 - dy * f) / f);
    }
    return need;
  }

  function follow(dt, t) {
    const T = yacht.telemetry, h = T.heading || 0, p = yacht.group.position;
    camHeading += wrapPi(h - camHeading) * ease(1.5, dt);   // lag behind turns
    camera.up.set(0, 1, 0);
    if (VIEWS[view] === 'helm') {
      const z = HULL.sternZ - 0.07 * LOA, g = yacht.group; g.updateMatrixWorld();
      _eye.set(0.42 * HULL.beam(z), HULL.sheerY(z) + 1.75 + 0.012 * LOA, z);
      if (yacht.id === 'optimist') { const th = yacht.sails.main.theta; if (Math.abs(th) > 0.04) seat += (-Math.sign(th) - seat) * ease(2.5, dt); _eye.set(0.52 * seat, SEAT.y + 0.62, SEAT.z + 0.1); }   // a child on the windward gunwale
      camera.position.copy(g.localToWorld(_eye));
      camera.up.lerp(_want.set(0, 1, 0).applyQuaternion(g.quaternion), 0.45).normalize();   // the head stays more level than the deck
      const y = h + orbYaw, q = orbPitch - 0.1;
      camera.lookAt(_tgt.set(Math.sin(y) * Math.cos(q), -Math.sin(q), -Math.cos(y) * Math.cos(q)).add(camera.position));
      init = false; setFov(72, dt); return;
    }
    const cine = VIEWS[view] === 'cinema'; if (cine) cineT += dt;
    const a = camHeading + orbYaw + Math.PI + cineT * 0.05, dist = orbDist * (cine ? 2.5 : 1);   // behind the boat
    const ty = p.y + 3 * BK + (cine ? 0.35 * LOA : 0);   // cinema: the whole rig in frame
    const want = _want.set(Math.sin(a) * Math.cos(orbPitch) * dist, Math.sin(orbPitch) * dist, -Math.cos(a) * Math.cos(orbPitch) * dist);
    _v.set(yacht.vel.x, 0, yacht.vel.z);
    // The boat is followed exactly in the horizontal (smoothing a moving point jitters with the frame time);
    // what lags is the offset around her, her heave, and a little of her speed.
    if (!init || Math.abs(ty - baseY) > 20) { off.copy(want); baseY = ty; trail.copy(_v); lift = 0; init = true; }
    off.lerp(want, ease(6, dt)); baseY += (ty - baseY) * ease(5, dt); trail.lerp(_v, ease(1.2, dt));
    const lag = _v.sub(trail).multiplyScalar(-0.35);
    const tgt = _tgt.set(p.x, baseY, p.z);
    // never through land or the quay: rise until the whole line back to the camera clears the ground
    const need = landRise(p.x, baseY, p.z, off.x, off.y, off.z);
    lift += (need - lift) * ease(need > lift ? 5 : 1.2, dt);
    const c = camera.position.copy(tgt).add(off).addScaledVector(lag, 0.6);
    c.y += lift;
    c.y = Math.max(c.y, ocean.getHeight(c.x, c.z, t) + BK, groundHeight(c.x, c.z) + 1.5);
    camera.lookAt(tgt.addScaledVector(lag, 0.25));
    setFov(cine ? 34 : 55 + 15 * clamp(((T.speed || 0) * KN - 2) / 10, 0, 1), dt);   // speed FOV kick: 55° at 2 kn -> 70° at 12 kn
  }

  // ---- handheld: tremor that grows with speed, sea and wind, and a damped spring knocked by bow slams ----
  let ht = 0, rough = 0, kick = 0, kickV = 0, slam = 0;
  function handheld(dt, hit) {
    if (!shake || still.matches || dt <= 0) { kick = kickV = 0; return; }
    const T = yacht.telemetry, amp = ocean.mesh.material.uniforms.uAmp?.value || 0;
    rough += (clamp((T.speed || 0) / 9 * 0.45 + amp * 0.3 + (T.aws || 0) / 30, 0, 1) - rough) * ease(0.8, dt);
    ht += dt * (0.8 + 0.6 * rough);
    if (hit > 0) kickV -= hit * 0.085;
    const h = Math.min(dt, 0.033); kickV += (-90 * kick - 9 * kickV) * h; kick += kickV * h;
    const k = camera.fov / 55, a = (0.0006 + 0.0032 * rough) * k;   // radians: under 0.25 deg; a long lens does not magnify it
    camera.rotateX(tremor(ht, 1) * a + kick * k);
    camera.rotateY(tremor(ht * 0.83, 2.7) * a * 0.8);
    camera.rotateZ(tremor(ht * 0.6, 5.1) * a * 0.5 + kick * 0.3);
    camera.position.y += kick * 2.5;
  }

  // water over the bow reaches the lens when the camera is close to it
  function lens(dt, hit) {
    const L = getPost()?.lens; if (!L) return;
    slam -= dt;
    if (hit > 0.2 && slam <= 0 && (yacht.telemetry.aws || 0) > 4) {
      _v.set(0, 0, HULL.bowWL).applyQuaternion(yacht.group.quaternion).add(yacht.group.position);
      if (camera.position.distanceTo(_v) < 2.2 * LOA && camera.position.y - _v.y < 0.6 * LOA && Math.random() < 0.3 + hit) { L.splash(2 + Math.round(5 * hit)); slam = 2.5; }
    }
    L.update(dt, camera.position.y > 0 ? getRain() : 0);
  }

  // ---- movie mode: nobody at the controls, so the camera flies round her (movie.js has the shots) ----
  const me = { x: 0, z: 0, h: 0, vx: 0, vz: 0 }, bars = document.createElement('div'); bars.id = 'movie'; document.body.appendChild(bars);
  const movie = createMovie({ loa: LOA,
    busy: () => !!document.querySelector('#start:not(.hide), #tour.open, #howto.open') || race.state === 'countdown' || (race.state === 'racing' && race.nextType !== 'start'),   // a race this boat isn't sailing in doesn't count
    blocked: (x, y, z) => { const p = yacht.group.position; return landRise(p.x, 3 * BK, p.z, x - p.x, y - 3 * BK, z - p.z); } });
  let playing = false, seaY = 0, up = 0, mt = 0;
  function play(m) {   // the page follows: panels away, black bars in
    if (m === playing) return;
    playing = m; snap = !m; document.body.classList.toggle('movie', m); names(!m);
  }
  function film(m, dt, t) {
    const p = yacht.group.position, c = camera.position; camera.up.set(0, 1, 0);
    if (m.cut) seaY = p.y; seaY += (p.y - seaY) * ease(1.5, dt);   // she rides the waves, the camera doesn't
    c.set(m.x, seaY + m.y, m.z);
    // over the land in the way and clear of the wave tops
    const need = Math.max(landRise(p.x, seaY + 3 * BK, p.z, c.x - p.x, c.y - seaY - 3 * BK, c.z - p.z), ocean.getHeight(c.x, c.z, t) + 0.6 + 0.02 * LOA - c.y, 0);
    up = m.cut ? need : up + (need - up) * ease(need > up ? 5 : 1.2, dt);
    c.y = Math.max(c.y + up, ocean.getHeight(c.x, c.z, t) + 0.4, groundHeight(c.x, c.z) + 1.5);
    camera.lookAt(_tgt.set(m.tx, seaY + m.ty, m.tz));
    camera.fov = 2 * Math.atan(Math.tan(m.fov * D2R / 2) * Math.max(1, 1.4 / camera.aspect) ** 0.4) / D2R; camera.updateProjectionMatrix();   // a wider lens on an upright phone
    if (++mt % 30 === 0) names(false);   // a boat that joined meanwhile
  }
  // Any input ends it, and still does what it always does. Capture phase, before photo mode's keys below.
  const fingers = new Set(); let mx = null, my = 0, tilt = 0, woke = false;
  const wake = () => { if (movie.touch()) play(false); };
  addEventListener('keydown', () => { woke = false; wake(); }, true);
  addEventListener('wheel', wake, { capture: true, passive: true });
  addEventListener('pointerdown', e => { if (e.button === 0) fingers.add(e.pointerId); woke = playing; wake(); }, true);
  for (const k of ['pointerup', 'pointercancel']) addEventListener(k, e => fingers.delete(e.pointerId), true);
  addEventListener('click', e => { if (woke) { woke = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);   // the tap that ends it must not press the button that comes back under the finger
  addEventListener('pointermove', e => {   // browsers also send a move when the page changes under a mouse that lies still
    if (mx !== null && Math.hypot(e.screenX - mx, e.screenY - my) < 4) return;
    if (mx !== null) wake(); mx = e.screenX; my = e.screenY;
  }, true);

  // ---- photo mode ----
  let on = false, held = 0, lag = 0, shot = false, drops = false, yaw = 0, pitch = 0, roll = 0, focal = 24, ev = 0, tick = 0;
  const free = new THREE.Vector3(), moves = new Set();
  dom.classList.add('view3d');
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const ui = document.createElement('div'); ui.id = 'photo'; ui.hidden = true;
  if (matchMedia('(max-width: 700px), (max-height: 500px)').matches) ui.className = 'min';   // phones: just save and close until PHOTO is tapped
  const range = (id, name, min, max, step) => `<label data-row="${id}">${name}<input type="range" data-id="${id}" min="${min}" max="${max}" step="${step}"><output></output></label>`;
  ui.innerHTML = `<header>${CAM}<span>PHOTO</span><button data-id="exit" title="Back to sailing (Esc)" aria-label="Close photo mode">${X}</button></header>`
    + range('focal', 'Lens', 14, 200, 1) + range('ev', 'Exposure', -2, 2, 0.1) + range('tilt', tr('Tilt|photo'), -30, 30, 0.5) + range('tod', 'Time', 0, 23.9, 0.1)
    + `<label class="chk"><input type="checkbox" data-id="drops">Water on the lens</label><label class="chk"><input type="checkbox" data-id="shake">Camera shake while sailing</label>`
    + `<button class="save" data-id="save">${CAM}SAVE PHOTO</button><small data-id="state"></small><small>Drag to look, WASD / arrows to move, Q / E down / up, wheel to zoom. Enter saves, Esc returns.</small>`;
  localize(ui); document.body.appendChild(ui);
  const q = id => ui.querySelector(`[data-id="${id}"]`);
  const out = (id, s) => { q(id).nextElementSibling.textContent = s; };
  function sync() {
    q('focal').value = focal; out('focal', Math.round(focal) + ' ' + tr('mm'));
    q('ev').value = ev; out('ev', (ev > 0 ? '+' : '') + ev.toFixed(1) + ' EV');
    q('tilt').value = roll / D2R; out('tilt', (roll / D2R).toFixed(1) + '°');
  }
  const showTime = h => { out('tod', String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor(h % 1 * 60)).padStart(2, '0')); };
  // name labels over other boats are the only screen-sized sprites
  const names = show => scene.traverse(o => { if (o.isSprite && !o.material.sizeAttenuation) o.material.visible = show; });

  function toggle(want = !on) {
    if (want === on) return;
    on = want; ui.hidden = !on; document.body.classList.toggle('photo', on); moves.clear();
    const dn = getDn();
    if (on) {
      free.copy(camera.position).sub(yacht.group.position);
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'); pitch = e.x; yaw = e.y; roll = e.z;
      focal = 12 / Math.tan(camera.fov * D2R / 2); ev = 0; drops = false;   // 24 mm tall sensor
      q('drops').checked = false; q('shake').checked = shake; q('tod').value = dn.tod; showTime(dn.tod);
      sync(); names(false);
    } else {
      snap = true; dn.hold = null; names(true);
    }
  }

  ui.querySelector('header span').addEventListener('click', () => ui.classList.toggle('min'));
  const open = document.getElementById('photoBtn');   // in the icon dock (index.html)
  open?.addEventListener('pointerdown', e => e.stopPropagation());
  open?.addEventListener('click', () => { open.blur(); if (document.body.classList.contains('more')) document.getElementById('mBtn').click(); toggle(true); });
  ui.addEventListener('pointerdown', e => e.stopPropagation());
  ui.addEventListener('input', e => {
    const id = e.target.dataset.id, v = +e.target.value;
    if (id === 'focal') focal = v; else if (id === 'ev') ev = v; else if (id === 'tilt') roll = v * D2R;
    else if (id === 'tod') { getDn().hold = v; showTime(v); }
    else if (id === 'drops') { drops = e.target.checked; if (drops) getPost()?.lens.splash(9); }
    else if (id === 'shake') { shake = e.target.checked; try { localStorage.setItem('cam.shake', shake ? '1' : '0'); } catch {} }
    if (e.target.type === 'range') sync();
  });
  ui.addEventListener('change', e => e.target.blur());
  ui.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.id === 'save') shot = true; else toggle(false);
    b.blur();
  });

  const enter = e => e.code === 'Enter' || e.code === 'NumpadEnter';
  // capture phase: in photo mode no key reaches the boat, the wind or the radio (keyups still pass, so nothing stays held)
  addEventListener('keydown', e => {
    if (on && (e.metaKey || e.ctrlKey)) { e.stopImmediatePropagation(); return; }   // the browser keeps its shortcuts, the boat gets none
    if (e.target.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea') || e.metaKey || e.ctrlKey) return;
    const start = document.getElementById('start'); if (start && !start.classList.contains('hide')) return;
    if (!on) {
      // Enter opens (every letter is taken), unless it is meant for a control; the how-to dialog swallows it before this
      if (enter(e) && !e.repeat && !e.target.closest?.('button, input, select, textarea, a')) { e.preventDefault(); e.stopImmediatePropagation(); toggle(true); }
      return;
    }
    e.stopImmediatePropagation();
    if (e.code === 'Tab') return;   // keyboard users can still reach the sliders
    e.preventDefault();
    if (e.code === 'Escape') toggle(false);
    else if (enter(e) && !e.repeat) { if (e.target.closest?.('[data-id=exit]')) toggle(false); else shot = true; }
    else moves.add(e.code);
  }, true);
  addEventListener('keyup', e => moves.delete(e.code));
  addEventListener('blur', () => moves.clear());

  // ---- pointer: drag orbits (or looks around), wheel zooms (or sets the lens) ----
  let dragging = false, lx = 0, ly = 0;
  dom.addEventListener('pointerdown', e => { dragging = true; lx = e.clientX; ly = e.clientY; dom.setPointerCapture(e.pointerId); });
  dom.addEventListener('pointerup', () => { dragging = false; });
  dom.addEventListener('pointercancel', () => { dragging = false; });
  dom.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
    if (on) { const k = 0.0035 * Math.min(1, 24 / focal); yaw += dx * k; pitch = clamp(pitch + dy * k, -1.5, 1.5); return; }
    orbYaw -= dx * 0.005; orbPitch = clamp(orbPitch + dy * 0.005, -0.1, 1.45);
  });
  dom.addEventListener('wheel', e => {
    e.preventDefault();
    if (on) { focal = clamp(focal * Math.exp(-e.deltaY * 0.001), 14, 200); sync(); return; }
    orbDist = clamp(orbDist * Math.exp(e.deltaY * 0.001), 6 * BK, 80 * BK);
  }, { passive: false });

  function freeCam(dt, t) {
    const k = (c1, c2) => (moves.has(c1) || moves.has(c2) ? 1 : 0);
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), u = k('KeyE') - k('KeyQ');
    camera.rotation.set(pitch, yaw, roll, 'YXZ');
    const v = dt * 0.8 * LOA * (moves.has('ShiftLeft') || moves.has('ShiftRight') ? 3 : 1), c = Math.cos(pitch);
    free.x += (-Math.sin(yaw) * c * f + Math.cos(yaw) * s) * v; free.z += (-Math.cos(yaw) * c * f - Math.sin(yaw) * s) * v;
    free.y += (Math.sin(pitch) * f + u) * v;
    free.clampLength(0, 40 * LOA);
    // the camera travels with the boat, like from a chase boat, and stays above the sea and the land
    const p = yacht.group.position, pos = camera.position.copy(p).add(free);
    pos.y = Math.max(pos.y, ocean.getHeight(pos.x, pos.z, t) + 0.4, groundHeight(pos.x, pos.z) + 1);
    free.y = pos.y - p.y;
    const fov = 2 * Math.atan(12 / focal) / D2R;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (++tick % 30 === 0) names(false);   // a boat that joined meanwhile
  }

  const api = {
    toggle,
    get helm() { return VIEWS[view] === 'helm' && !api.photo && !playing; },   // the camera stands where the helmsman does
    cycle: () => { view = (view + 1) % VIEWS.length; cineT = 0; },
    yawRel: heading => wrapPi(camHeading + orbYaw - heading),
    get photo() { return on; },
    get movie() { return playing; },
    // offline, and no race clock running: the world can stand still
    get frozen() { return on && !net.connected && race.state !== 'countdown' && race.state !== 'racing'; },
    // the harbour's and the weather's clock. Offline it stands still in a pause and carries on from there afterwards
    // (lag = time spent paused); with a server it is the shared clock, which everybody else sees too.
    now() {
      const c = net.clock.now();
      if (net.connected) lag = 0; else if (api.frozen) lag = c - held;
      return (held = c - lag);
    },
    get exposure() { return on ? 2 ** ev : 1; },
    takeShot: () => { const s = shot; shot = false; return s; },
    // draw() renders one frame; here once more at up to 2x, saved, then back to the screen size
    save(draw, ratio) {
      const big = Math.max(ratio, Math.min(2, Math.sqrt(8.3e6 / (innerWidth * innerHeight))));   // at most ~4K worth of pixels
      renderer.setPixelRatio(big); draw();
      dom.toBlob(b => {   // the canvas is copied at the call, so no preserveDrawingBuffer
        if (!b) return;
        const a = document.createElement('a'); a.href = URL.createObjectURL(b);
        a.download = `sailing-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}.png`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }, 'image/png');
      renderer.setPixelRatio(ratio); draw();
    },
    update(dt, t, bw) {   // dt: real frame time, also while the world is frozen
      const frozen = api.frozen;
      if (on) {
        const dn = getDn(); if (net.connected) dn.hold = null;
        q('tod').disabled = net.connected; q('state').textContent = tr(frozen ? 'The world is paused.' : 'Live: your boat keeps sailing.');
        follow(dt, t);   // keeps the sailing view up to date underneath
        freeCam(dt, t);
        getPost()?.lens.update(frozen ? 0 : dt, drops ? getRain() : 0, !drops);
      } else {
        follow(dt, t);
        const p = yacht.group.position, tl = window.tiltSteer ?? 0;
        if (fingers.size || Math.abs(tl - tilt) > 0.06) { tilt = tl; wake(); }   // a button held down, or steering by tilt
        me.x = p.x; me.z = p.z; me.h = camHeading; me.vx = yacht.vel.x; me.vz = yacht.vel.z;
        const m = movie.update(dt, me); play(!!m);
        if (m) film(m, dt, t);
        handheld(dt, m ? 0 : bw.slamHit); lens(dt, bw.slamHit);
      }
    },
  };
  return api;
}
