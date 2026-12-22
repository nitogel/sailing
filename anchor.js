// anchor.js - ground tackle on the boat: anchor + chain visuals, windlass, panel with a side view, practice bay teleport. The physics is in anchorage.js.
// API: createAnchor({ scene, yacht, groundHeight, controls, pressKey, leaveBerth }) -> { update(dt, dir), marks, tackle, goToBay() }
// Keys (main.js): hold 8 = lower / pay out chain, hold 9 = heave in. The chain's pull acts on the bow roller through yacht.tow.
import * as THREE from 'three';
import { HULL } from './yacht.js';
import { BAY, TACKLE, Tackle, bottomAt } from './anchorage.js';

export function createAnchor({ scene, yacht, groundHeight, controls, pressKey, leaveBerth }) {
  const K = yacht.dims.loa / 10, k = Math.sqrt(K);
  const T = new Tackle(TACKLE[yacht.id], yacht.mass, groundHeight);
  const roller = new THREE.Vector3(0, HULL.sheerY(HULL.bowZ), HULL.bowZ - 0.15 * k);   // model frame
  const bow = new THREE.Vector3(), pull = new THREE.Vector3(), last = new THREE.Vector3().copy(yacht.pos), p = [0, 0];

  // ---- chain links (oversized ~3x so they read on screen) + anchor. Only the part above the sea and just below it is drawn: the water hides the rest
  const PITCH = 0.11 * K, NL = 260, SHOW = 3 * k;
  const steel = new THREE.MeshStandardMaterial({ color: 0xaab2b8, roughness: 0.45, metalness: 0.7 });
  const lg = new THREE.TorusGeometry(0.036 * K, 0.012 * K, 5, 8); lg.scale(1, 1.9, 1);
  const links = new THREE.InstancedMesh(lg, steel, NL); links.instanceMatrix.setUsage(THREE.DynamicDrawUsage); links.frustumCulled = false; links.count = 0;
  const anchor = new THREE.Group();
  { const add = (g, x, y, z, rx = 0) => { const m = new THREE.Mesh(g, steel); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; anchor.add(m); };
    add(new THREE.BoxGeometry(0.05, 0.75, 0.1), 0, -0.38, 0);                                    // shank
    const f = new THREE.ConeGeometry(0.24, 0.6, 4); f.scale(1, 1, 0.35); add(f, 0, -0.62, -0.2, 2.5);   // fluke
    const r = new THREE.TorusGeometry(0.24, 0.02, 5, 12, Math.PI); add(r, 0, -0.72, 0.05); }     // roll bar
  anchor.scale.setScalar(k);
  scene.add(links, anchor);
  const UP = new THREE.Vector3(0, 1, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), q90 = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2), m4 = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);
  function draw() {
    const dx = T.x - bow.x, dz = T.z - bow.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
    const at = (s, v) => { T.point(s, p); return v.set(bow.x + ux * p[0], bow.y - p[1], bow.z + uz * p[0]); };
    let n = 0; at(0, a);
    while (n < NL && n * PITCH < T.L && a.y > -SHOW) {
      at(Math.min(T.L, (n + 1) * PITCH), b); d.subVectors(b, a); if (d.lengthSq() < 1e-8) break;
      q.setFromUnitVectors(UP, d.normalize()); if (n & 1) q.multiply(q90);
      links.setMatrixAt(n++, m4.compose(a.lerp(b, 0.5), q, ONE)); a.copy(b);
    }
    links.count = n; links.instanceMatrix.needsUpdate = true;
    anchor.visible = !T.down;
    if (!T.L) { anchor.quaternion.copy(yacht.group.quaternion).multiply(stowQ); anchor.position.copy(bow); }                 // housed on the roller
    else if (anchor.visible) { anchor.quaternion.identity(); anchor.position.set(bow.x, bow.y - T.L, bow.z); }
  }
  const stowQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.25);

  // ---- panel under MARINA (left column)
  const st = document.createElement('style');
  st.textContent = `#anchor{position:fixed;left:16px;top:242px;width:236px;z-index:19;font-size:12px;line-height:1.5;padding:10px 12px}
  #anchor .mh{pointer-events:auto;cursor:pointer;letter-spacing:.08em}#anchor .mh::after{content:" \\25BE"}#anchor.col .mh::after{content:" \\25B8"}#anchor.col .mb{display:none}
  #anchor .bt{display:flex;gap:4px;margin:4px 0}#anchor button{flex:1;pointer-events:auto;font:inherit;font-size:11px;color:var(--fg);background:rgba(255,255,255,.1);border:1px solid var(--line);border-radius:6px;padding:3px 4px;cursor:pointer;touch-action:none}
  #anchor button:hover{background:rgba(255,255,255,.22)}#anchor canvas{width:100%;height:76px;border-radius:6px;margin-top:4px}
  #anchor .r{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}#anchor .k{color:var(--dim)}#anchor .s{min-height:3em;margin-top:3px}#anchor .bad{color:var(--warn)}#anchor .ok{color:#9f9}`;
  document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'anchor'; el.className = 'panel col';
  el.innerHTML = `<div class="mh">ANCHOR</div><div class="mb"><div class="bt"><button id="anGo" title="Teleport to the anchorage, under engine, sails stowed">GO TO THE BAY</button></div>
  <div class="bt"><button id="anDn" title="Hold to lower the anchor / pay out chain (hold 8)">8 LOWER</button><button id="anUp" title="Hold to heave in (hold 9)">9 HEAVE IN</button></div>
  <div class="r"><span class="k">BOW TO BED</span><span id="anH"></span></div><div class="r"><span class="k">CHAIN / SCOPE</span><span id="anL"></span></div><div class="r"><span class="k">PULL / GRIP</span><span id="anP"></span></div>
  <canvas width="424" height="152"></canvas><div class="s" id="anS" role="status"></div></div>`;
  document.body.appendChild(el);
  const $ = (id) => el.querySelector('#' + id), cv = el.querySelector('canvas'), g = cv.getContext('2d'), marina = document.getElementById('marina');
  el.querySelector('.mh').onclick = () => el.classList.toggle('col');
  $('anGo').addEventListener('pointerdown', e => e.stopPropagation()); $('anGo').onclick = () => { goToBay(); $('anGo').blur(); };
  let hold = 0;
  for (const [id, dir] of [['anDn', 1], ['anUp', -1]]) {
    const bt = $(id), off = () => { if (hold === dir) hold = 0; };
    bt.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); bt.setPointerCapture(e.pointerId); hold = dir; });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) bt.addEventListener(t, off);
    bt.addEventListener('contextmenu', e => e.preventDefault());
  }

  function goToBay() {
    leaveBerth(); T.stow(); el.classList.remove('col');
    yacht.reset({ x: BAY.x + BAY.ax * 170, z: BAY.z + BAY.az * 170, heading: Math.atan2(-BAY.ax, BAY.az), speed: 1.2 });   // off the mouth, bow to the beach
    controls.mainReef = 3; controls.jibFurl = 1; controls.spinnaker = false; controls.throttle = 0.2; if (!controls.engineOn) pressKey('KeyI');
  }

  // what to do next, in the order a skipper would do it
  let proof = 0;   // s of holding against the engine in astern
  function advice() {
    const S = T.spec, scope = T.L / T.h, sp = yacht.telemetry.speed || 0, deep = T.h * 4 > S.max;
    if (!T.L) return deep ? ['Too deep to anchor here: ' + S.max + ' m of chain on board.', 'bad'] : sp > 0.5 ? ['Shallow enough. Turn into the wind and stop the boat.', ''] : ['Stopped: hold 8 to lower the anchor.', 'ok'];
    if (!T.down) return [T.L >= S.max ? 'All chain out and no bottom. Heave in (9).' : `Hanging, ${(T.h - T.L).toFixed(1)} m above the seabed.`, T.L >= S.max || sp > 1 ? 'bad' : ''];
    if (T.drag > 0.05) return [scope < 4 ? 'DRAGGING: the chain pulls the anchor up. Ease the engine, pay out more (8).' : bottomAt(T.x, T.z).grip < 1 ? 'DRAGGING on rock. Heave in and try the sandy bay.' : T.drag > 1 ? 'DRAGGING too fast to bite. Throttle to neutral.' : 'Digging in...', T.drag > 1 || scope < 4 ? 'bad' : ''];
    if (scope < 4) return [`Drift back and pay out chain to 5:1 (${Math.ceil(T.h * 5)} m).`, ''];
    if (proof >= 5) return [`SET: tested to ${(T.set * 0.9 * S.hold / 1000).toFixed(1)} kN. Engine to neutral, you are anchored.`, 'ok'];
    if (controls.throttle < -0.05) return ['Chain coming tight: build up astern slowly to 60 %, then hold it.', ''];
    return ['Now set it: once the chain leads ahead, go gently astern.', ''];
  }

  function sketch() {   // true-to-scale side view: bow at the right, anchor at the left
    const W = cv.width, H = cv.height, h = Math.max(T.h, 1), sc = Math.min((W - 70) / Math.max(T.X, 4 * h), (H - 34) / h), x0 = W - 50, y0 = 18, bed = y0 + h * sc, sea = y0 + bow.y * sc;
    g.fillStyle = '#9fc6e2'; g.fillRect(0, 0, W, H); g.fillStyle = '#2b6a92'; g.fillRect(0, sea, W, H); g.fillStyle = '#b79a62'; g.fillRect(0, bed, W, H);
    g.fillStyle = '#f4f6f8'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(W, y0); g.lineTo(W, sea + 5); g.lineTo(x0 + 12, sea + 5); g.fill();
    if (!T.L) return;
    g.strokeStyle = '#111'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0, y0);
    for (let i = 1; i <= 60; i++) { T.point(T.L * i / 60, p); g.lineTo(x0 - p[0] * sc, y0 + p[1] * sc); }
    g.stroke();
    const ax = x0 - (T.down ? T.X : 0) * sc, ay = T.down ? bed + 9 * T.set : y0 + T.L * sc;
    g.strokeStyle = T.drag > 0.05 ? '#ff5b3a' : '#111'; g.lineWidth = 4; g.beginPath(); g.moveTo(ax + 12, ay - 2); g.lineTo(ax - 5, ay); g.lineTo(ax + 5, ay + 9); g.stroke();
  }

  let hudT = 0;
  function update(dt, dir) {
    dir = dir || hold;
    if (last.distanceToSquared(yacht.pos) > 225) T.stow();       // the boat was teleported (reset, marina, new spawn): the anchor comes along
    last.copy(yacht.pos);
    if (dir > 0 && !T.L) el.classList.remove('col');
    T.winch(dir, dt);
    bow.copy(roller).applyQuaternion(yacht.group.quaternion).add(yacht.group.position);
    T.step(bow, dt);
    if (T.L) {   // H stretches a little stiffer than it springs back: the chain's drag through the water, damps the surging
      const dx = T.x - bow.x, dz = T.z - bow.z, l = Math.hypot(dx, dz) || 1, out = -(yacht.vel.x * dx + yacht.vel.z * dz) / l;
      const F = T.H * (1 + Math.min(0.4, Math.max(-0.4, out)));
      pull.set(F * dx / l, -T.V, F * dz / l); yacht.tow = { at: roller, f: pull };
    } else yacht.tow = null;
    const astern = yacht.telemetry.engineRunning && controls.throttle < -0.4;
    if (!T.down || T.drag > 0.05) proof = 0; else if (proof < 5 && astern && T.H > 0.15 * T.spec.hold && T.L > 4 * T.h) proof += dt;
    draw();
    if ((hudT -= dt) <= 0) {
      hudT = 0.2;
      if (marina && getComputedStyle(el).position === 'fixed') el.style.top = marina.getBoundingClientRect().bottom + 8 + 'px';
      if (el.classList.contains('col')) return;
      $('anH').textContent = T.h > 50 ? '> 50 m' : T.h.toFixed(1) + ' m, ' + bottomAt(bow.x, bow.z).name;
      $('anL').textContent = T.L ? `${T.L.toFixed(0)} m / ${(T.L / T.h).toFixed(1)}:1` : 'stowed';
      $('anP').textContent = T.down ? `${(T.H / 1000).toFixed(1)} / ${(T.cap / 1000).toFixed(1)} kN` : '--';
      const [txt, cls] = advice(), s = $('anS'); if (s.textContent !== txt) s.textContent = txt; s.className = 's ' + cls;
      sketch();
    }
  }
  const mark = { x: 0, z: 0, label: '', kind: 'light', color: '#222', next: false }, bay = [{ x: BAY.x, z: BAY.z, label: 'Anchoring bay', kind: 'light', color: '#4a7fd0', next: false }];
  return { update, tackle: T, goToBay, get marks() { if (!T.down) return bay; mark.x = T.x; mark.z = T.z; return [...bay, mark]; } };
}
