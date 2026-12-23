// navlights.js - COLREGs navigation lights for a yacht: red port / green starboard sidelights at the bow (112.5 deg arcs),
// white sternlight (135 deg arc aft) and, when motoring, a white masthead steaming light (225 deg arc ahead).
// Each light = a tiny lens mesh (lit only inside its sector) + an additive glow sprite whose size grows with distance so it
// stays visible at 1-2 km at night. Sectors (COLREGs Annex I): relative bearing of the viewer from each light, hard cut-off
// within 1 deg outside the sector (sidelights therefore both show only within 1 deg of dead ahead); lenses are screened too.
//   const nav = createNavLights({ id, bowZ, sternZ, beam(z), sheerY(z) }); boatGroup.add(nav.group);
//   nav.update(camera, dark01, steaming)   // per frame; dark01 = 0 day .. 1 night (hidden entirely when ~0)
//   nav.dispose()
import * as THREE from 'three';

const RIG = { sloop: { loa: 10, mastZ: -0.6, mastH: 14.4 }, endeavour: { loa: 39.6, mastZ: -2.6, mastH: 51 }, hanse460: { loa: 14, mastZ: -1.2, mastH: 22 }, comanche: { loa: 30.5, mastZ: 0.9, mastH: 47 },
  gipsymoth: { loa: 16.15, mastZ: -2.45, mastH: 17.5 }, maiden: { loa: 17.71, mastZ: -2, mastH: 24.7 }, australia2: { loa: 19.21, mastZ: -2.6, mastH: 24.6 }, bluenose: { loa: 43.6, mastZ: -8.3, mastH: 33.2 }, optimist: { loa: 2.3, mastZ: -0.865, mastH: 2.56 } };   // two masts: the light is on the forward one
const RED = [1, 0.04, 0.02], GREEN = [0.03, 1, 0.18], WHITE = [1, 0.93, 0.8];
const D = 180 / Math.PI, CUT = 1;   // deg: intensity falls to zero within 1 deg outside the sector
// margin (deg, + = inside) of relative bearing b (0 ahead, + starboard, -180..180) for each sector
const SECT = { stern: b => Math.abs(b) - 112.5, mast: b => 112.5 - Math.abs(b) };
const PORT = b => Math.min(-b, b + 112.5), STBD = b => Math.min(b, 112.5 - b);

let glowTex = null;
const shared = () => {
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,.7)'); gr.addColorStop(0.5, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c);
  }
};
const _v = new THREE.Vector3();

export function createNavLights(spec) {
  shared();
  const R = RIG[spec.id] || RIG.sloop, s = R.loa / 10, len = spec.sternZ - spec.bowZ, group = new THREE.Group(); group.name = 'navLights';
  const zb = spec.bowZ + 0.13 * len, xb = Math.max(0, spec.beam(zb) - 0.1), yb = spec.sheerY(zb) + 0.62;
  const zs = spec.sternZ - 0.12 * s, ys = spec.sheerY(zs) + 0.7, ym = R.mastH * 0.55;
  // axis = unit vector (x, z) the light shines along; thr = cos(half arc); steam = only while the engine runs
  const L = spec.id === 'optimist' ? [{ p: [0, R.mastH, R.mastZ], col: WHITE, m: () => 1 }] : [   // under 7 m one white light all round is enough
    { p: [-xb, yb, zb], col: RED, m: PORT },                     // 112.5 deg: dead ahead -> 22.5 deg abaft the port beam
    { p: [xb, yb, zb], col: GREEN, m: STBD },                    // same to starboard
    { p: [0, ys, zs], col: WHITE, m: SECT.stern },               // 135 deg centred aft
    { p: [0, ym, R.mastZ - 0.14 * s], col: WHITE, m: SECT.mast, steam: true },   // 225 deg forward
  ];
  const hr = 0.04 * Math.sqrt(s), iron = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5 });
  for (const l of L[1] ? L.slice(0, 3) : []) { const y0 = spec.sheerY(l.p[2]), h = l.p[1] - y0;   // housing on a short post
    for (const g of [new THREE.CylinderGeometry(hr * 0.3, hr * 0.3, h, 6).translate(l.p[0], y0 + h / 2, l.p[2]), new THREE.BoxGeometry(hr * 1.5, hr * 2.6, hr * 1.2).translate(l.p[0] * (1 - 0.6 * hr / (Math.abs(l.p[0]) || 1)), l.p[1], l.p[2] + (l.p[0] ? hr * 0.5 : -hr * 0.8))]) group.add(new THREE.Mesh(g, iron)); }
  for (const l of L) {   // each lens its own mesh + material so it can be screened outside its sector
    l.lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(...l.col).multiplyScalar(0.15) });
    l.lens = new THREE.Mesh(new THREE.IcosahedronGeometry(hr, 1).translate(...l.p), l.lm); group.add(l.lens);
    l.sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(...l.col), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true }));
    l.sp.position.set(...l.p); l.sp.visible = false; l.sp.renderOrder = 4; group.add(l.sp);
  }
  group.children.forEach(o => { o.frustumCulled = false; });
  function update(camera, dark, steaming) {
    if (dark <= 0.02) { for (const l of L) { l.sp.visible = false; l.lm.color.setRGB(...l.col).multiplyScalar(0.15); } return; }
    group.updateWorldMatrix(true, false);
    const cl = _v.copy(camera.position); group.worldToLocal(cl);
    for (const l of L) {
      const dx = cl.x - l.p[0], dy = cl.y - l.p[1], dz = cl.z - l.p[2], d = Math.hypot(dx, dy, dz);
      const arc = Math.min(1, Math.max(0, (l.m(Math.atan2(dx, -dz) * D) + CUT) / CUT));   // relative bearing: 0 ahead, + starboard
      const lit = l.steam && !steaming ? 0 : arc;
      l.lm.color.setRGB(...l.col).multiplyScalar(0.15 + 0.85 * dark * lit);   // screened lens: only glows inside its sector
      const o = dark * lit; l.sp.visible = o > 0.01; if (!l.sp.visible) continue;
      l.sp.material.opacity = o;
      l.sp.scale.setScalar(Math.max(1.1 * s, d * 0.011));   // grows with range: ~11 px across at any distance (core ~3 px)
    }
  }
  const dispose = () => { for (const l of L) { l.sp.material.dispose(); l.lm.dispose(); } iron.dispose(); group.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); };
  return { group, update, dispose };
}
