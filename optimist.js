// optimist.js - the Optimist, the children's racing pram (Clark Mills, 1947): 2.3 m of flat panels with a transom at each end, one spritsail and a sailor of 9 to 15 years.
// yacht.js takes her numbers, hull lines and parts from here for your own boat, remote.js the same parts for everybody else's. Nothing here imports either of them.
// Sizes from the 2018 class rules (sailing.org): hull, base lines, spars, sail, foils, mainsheet blocks. Places of the mast, daggerboard and rudder, depth of the hull and shape of the leech are measured on the
// side view on page 30 of the same rules (330 px = 1 m, checked on the hull and the height of the sail). Beam 1.12 m, hull 35 kg, sailor 35 to 55 kg: Wikipedia. Estimated: width of the transoms, flare, insides.
import * as THREE from 'three';

// model frame of yacht.js: +X starboard, +Y up, -Z bow, waterline at y = 0.08. The rules measure x from the stern and heights from the base line, both in metres
const Z = (x) => 1.15 - x, Y0 = -0.043, WL = 0.08;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k;

// ---- hull lines. s: 0 bow .. 1 stern. The bottom is one arc through the two heights the rules give; at 95 kg all up she floats 7.5 cm deep, level with the base line
const FLARE = 0.14, RAKE = 0.1;                    // metres out per metre up; how far the top of the bow transom stands ahead of its foot
export const PRAM = {
  yb: (s) => Y0 + 0.0482 + 0.0784 * (1.384 - 2.3 * s) ** 2,
  yd: (s) => Y0 + 0.4 + 0.04 * Math.max(0, 1 - s / 0.565) ** 2,
  B: (s) => (s < 0.55 ? 0.54 - 0.25 * ((0.55 - s) / 0.55) ** 2 : 0.54 - 0.07 * ((s - 0.55) / 0.45) ** 2),   // half-breadth at the gunwale, rubbing strake not included
  x: (s, y) => Math.max(0, PRAM.B(s) - FLARE * (PRAM.yd(s) - y)) * clamp((y - PRAM.yb(s)) / 0.012, 0, 1),   // flat bottom: all of its breadth within the first centimetre
  z: (s, y) => -1.15 + 2.3 * s + RAKE * Math.max(0, 1 - s / 0.25) * (1 - clamp((y - PRAM.yb(s)) / (PRAM.yd(s) - PRAM.yb(s)), 0, 1)),
};
const sOf = (z) => clamp((z + 1.15) / 2.3, 0, 1), sheer = (z) => PRAM.yd(sOf(z)), floor = (z) => PRAM.yb(sOf(z)) + 0.018, half = (z, y) => PRAM.x(sOf(z), y);

const MAST = Z(2.015), BOOM = 0.708, TACK = 0.745, LUFF = 1.73, RISE = 0.85, FOOT = 2, HEAD = 0.915, SPRIT = 2.286;
const SHEET = Z(0.84), TIP = 0.4, STERN = 1.165;   // ratchet block on the floor; the tiller reaches this far ahead of the rudder's axis, which stands at STERN
export const SEAT = { z: 0.24, y: sheer(0.24) + 0.1, x: 0.5, floor: floor(0.3), tiller: [0, Y0 + 0.445, STERN], tip: TIP, ext: 0.75, block: [0, floor(SHEET) + 0.09, SHEET] };

// the sail laid flat, y in metres from the tack: the leech runs straight from the clew to the upper batten and from there to the peak
const chord = (w) => (w < 0.674 ? mix(FOOT, 1.6, w / 0.674) : mix(1.6, HEAD, (w - 0.674) / 0.326));

// ---- numbers that replace those of the sloop (C0 in yacht.js)
export const OPTIMIST = {
  mass: 95,                                        // hull 35, spars, sail and foils 10, a child of 45 kg in wet clothes
  com: [0, 0.43, 0.2], box: [1.1, 1, 2],
  inertiaScale: [6, 2, 3.5], addedMass: [0.5, 0.3, 0.1],   // ponytail: a flat bottom really moves about four times her weight of water up and down with it, but the step has no terms that couple heave and surge: with 4 she stood still in a chop
  buoyStations: 12, buoyZ0: -0.72, buoyZ1: 1.13, buoyRowFrac: 0.55, buoyAreaTotal: 1.78, buoyY: 0.028, buoyH: 0.33, trimStiff: 1, squat: 0.35, heaveDamp: 400,
  wlHull: true,
  hullFriction: 4.5, hullSpeed: 1.77, waveDrag: 28, wavePow: 5, plane: 0.6, heelDragK: 2.5, hullDragY: 0.02,
  cant: { m: 0, arm: 0, side: 38, max: 1, rate: 1.6, h0: 0.02, h1: 0.16 },   // no ballast but the sailor: hiking out puts 38 kg m to windward
  keel: { pos: [0, -0.34, -0.083], area: 0.23, slope: 3.6, stall: 0.28, cd0: 0.012, AR: 3.6 },   // daggerboard, all the way down
  rudder: { pos: [0, -0.1, 1.3], area: 0.085, slope: 2.6, AR: 1.6, cd0: 0.015 },
  foilRamp: 0.3,
  yawDamp: 10, yawDamp2: 40, yawDampU: 14, rollDamp: 150, rollDamp2: 60, pitchDamp: 1000, helmHeel: 2.5,
  sailSlope: 3.5, sailStall: 0.36, sailGive: 0.05, sailGiveMax: 12, dumpHeel: 0.3,
  main: { area: 3.3, AR: 2.5, ceY: TACK + 0.99, ceBoom: 0.86, rate: 4 },
  jib: { area: 0 }, spin: { area: 0, ceY: 1, ceZ: 0, tack: [0, 0.4, -1.1], head: [0, 2, -0.8], bulge: 0.1, chord: 0.5, spritR: 0 },
  mastZ: MAST,
  windageCdA: 0.75, windageY: 0.6,
  reef: { area: [1, 0.8, 0.66, 0], jibLuffZ: -1, windMain: 0.1, windJib: 0 },
  engine: { paddle: true, startTime: 0, idleRpm: 0, maxRpm: 40, Tmax: 34, vPitch: 1.5, pos: [0, 0, 0], washV: 0, propWalk: 0, foldDrag: 0, spin: 4.5, k: 0.01, exh: null },   // none, of course: the paddle the rules make every boat carry
  capsizeHeel: 1.2, turtle: 8, recover: 0.45, right: 0.65,      // over she stays, until the sailor has swum round and stood on the daggerboard
  hullPts: [[0, -0.76, 0.05], [0, -0.76, -0.22], [0, -0.3, 1.25], [0, 0.08, -1], [0.38, 0.01, 0.2], [-0.38, 0.01, 0.2], [0.4, 0.07, 1.1], [-0.4, 0.07, 1.1], [0, 0.0, 0.2]],
  dims: { loa: 2.3, beam: 1.12, draft: 0.84, wake: [0.9, 1.1, 0.32] },
  look: { cloth: { rough: 0.6, trans: 0.75 }, hull: 0xf6f7f6, trim: 0x2e6fb7, anti: 0xf6f7f6, boot: 0xf6f7f6, cove: 0xf6f7f6, foil: 0xeceff0, sail: 0xf9f8f4, canvas: 0xf1efe6, inside: 0xdfe5e9, bag: 0xf2b52a, name: 'OPTIMIST', ink: 0x2e6fb7, no: ['CRO', '1138'] },
  rig: {
    mastTop: 2.495, mastBase: 0.145, mastR: [0.0225, 0.0225], spr: [], sprR: 0, cableR: 0.003, bare: true,   // bare: the mast stands by itself, no wires, nothing on it but the sail
    boomY: BOOM, boomLen: 2.057, boomOff: 1.0, boomR: [0.02, 0.02],
    mainLuff0: TACK, mainLuffH: LUFF, mainFoot: FOOT, roach: 0, peak: RISE, chord,
    jdy: 1, jdz: 0.2, jy0: 0.5, jz0: -1, jfoot: 0.1, furlR: [0, 0],
    flakeLen: 1.8, flakeK: 0.2, windexK: 0.32, ttK: 0.3, puffK: 0, k: 0.45, panel: 99, panelS: 1,   // panel: the seams are drawn by sailArt
  },
  geo: { sheet: { z: SHEET, y: floor(SHEET) + 0.05, w: 0, at: 1.28 }, jcar: [0.3, 0], helmZ: 0.5, maskIn: 0.022 },
};
export const PRAM_VH = { z0: -1.15, z1: 1.15, ns: 24, cpA: 0, cpB: 24, sole: 0.03, sF: 0.6, bowOff: 0.18, foamN: 24, spRef: 1.9, fk: 0.3, pram: PRAM };

// ---- the sail's artwork: seams, battens, class insignia, letters and number. uv = metres on the flat sail from the tack; left half seen from port, right half from starboard, where the number stands higher
export const ART = [2.06, 2.62];                   // m the picture covers
export function sailArt([nat, num]) {
  if (typeof document === 'undefined') return null;
  const W = 800, H = 1024, k = H / ART[1], cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = 2 * W; cv.height = H;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 2 * W, H);
  for (const stbd of [0, 1]) {
    const X = (x) => stbd * W + x * W / ART[0], Yy = (y) => H - y * k, line = (...p) => { g.beginPath(); p.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](X(x), Yy(y))); g.stroke(); };
    g.strokeStyle = 'rgba(70,82,96,.4)'; g.lineWidth = 1.6; for (const [a, b] of [[[1.42, 1.86], [0, 1.19]], [[1.71, 1.17], [0, 0.57]], [[1.86, 0.52], [0, 0.02]]]) for (const d of [0, 0.012]) line([a[0], a[1] + d], [b[0], b[1] + d]);
    g.strokeStyle = 'rgba(70,82,96,.3)'; g.lineWidth = 0.036 * k; for (const [a, b] of [[[1.6, 1.71], [1.16, 1.53]], [[1.8, 0.85], [1.35, 0.7]]]) line(a, b);
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 0.026 * k; for (const [a, b] of [[[1.6, 1.71], [1.165, 1.532]], [[1.8, 0.85], [1.355, 0.702]]]) line(a, b);
    g.fillStyle = 'rgba(70,82,96,.13)'; for (const [x, y] of [[0, 0], [2, 0], [0, 1.73], [0.915, 2.58]]) for (const r of [0.13, 0.2]) { g.beginPath(); g.ellipse(X(x), Yy(y), r * W / ART[0], r * k, 0, 0, 7); g.fill(); }
    g.fillStyle = '#5a6570'; for (let i = 0; i < 8; i++) for (const [x, y] of [[0.022, 0.03 + i * 0.238], [0.03 + i * 0.277, 0.022]]) { g.beginPath(); g.arc(X(x), Yy(y), 0.011 * k, 0, 7); g.fill(); }   // eyelets the lacing goes through
    // the class emblem: an I through an O
    g.strokeStyle = g.fillStyle = '#14171b'; g.lineWidth = 0.036 * k; g.beginPath(); g.ellipse(X(1.0), Yy(1.96), 0.118 * W / ART[0], 0.118 * k, 0, 0, 7); g.stroke();
    const box = (x, y, w, h) => g.fillRect(X(x - w / 2), Yy(y + h / 2), w * W / ART[0], h * k); box(1.0, 1.86, 0.042, 0.25); box(1.0, 1.98, 0.075, 0.02); box(1.0, 1.735, 0.085, 0.022);
    g.font = `700 ${0.235 * k * 1.38}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    [nat, num].forEach((t, i) => { g.save(); g.translate(X(0.86), Yy((stbd ? 1.36 : 1.02) - i * 0.3)); g.scale(stbd ? -1 : 1, 1); g.fillText(t, 0, 0, 0.75 * W / ART[0]); g.restore(); });
  }
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; return t;
}

// ---- geometry. merge: mergeGeos of yacht.js; m: one material per part; name: material of her name, for a plane 8 times as wide as high. Returns { group, rudder (turns about its axis), parts moved by hands (dressPram) }
const V = (a) => new THREE.Vector3(...a);
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().compose(V([x, y, z]), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V([1, 1, 1])));
const rod = (a, b, r, n = 8) => { const d = V(b).sub(V(a)), L = d.length(); return new THREE.CylinderGeometry(r, r, L, n).applyMatrix4(new THREE.Matrix4().compose(V(a).add(V(b)).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V([0, 1, 0]), d.normalize()), V([1, 1, 1]))); };
const box = (w, h, d, x, y, z, ...r) => place(new THREE.BoxGeometry(w, h, d), x, y, z, ...r);
function sheet(nu, nv, f, flip) {   // grid of points f(u, v), its own normals: panels meet at hard edges
  const p = [], ix = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...f(i / nu, j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; flip ? ix.push(a, c, a + 1, a + 1, c, c + 1) : ix.push(a, a + 1, c, a + 1, c + 1, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
const plate = (pts, t) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: t, bevelEnabled: false }).translate(0, 0, -t / 2).rotateY(-Math.PI / 2); g.setIndex([...Array(g.attributes.position.count).keys()]); return g; };   // [z, y] polygon, t thick
// five panels, t inside the outer skin
function shell(t, flip) {
  const at = (s, y, sx) => { const q = clamp(s, t / 2.3, 1 - t / 2.3), yb = PRAM.yb(q) + t; y = Math.max(y, yb); return [sx * Math.max(0, PRAM.x(q, Math.max(y, yb + 0.012)) - t), y, PRAM.z(q, y)]; }, N = 20;
  const side = (sx) => sheet(N, 3, (u, v) => at(u, mix(PRAM.yb(u) + t, PRAM.yd(u), v), sx), sx > 0 === !flip);
  const end = (s) => sheet(8, 3, (u, v) => { const p = at(s, mix(PRAM.yb(s) + t, PRAM.yd(s), v), 1); p[0] *= 2 * u - 1; return p; }, s > 0.5 === !!flip);
  return [side(-1), side(1), end(0), end(1), sheet(8, N, (u, v) => { const p = at(v, PRAM.yb(v) + t, 1); p[0] *= 2 * u - 1; return p; }, !flip)];
}
const PARTS = {};
function geometry(merge) {
  if (PARTS.hull) return PARTS;
  const hull = shell(0), inside = shell(0.014, true), trim = [], bag = [], dark = [], alu = [], foil = [];
  // rubbing strake round the gunwale: outside, top and inside faces, one strip for each side and each end
  const rim = (f, n) => { const prof = [[0.003, -0.032], [0.022, -0.028], [0.024, 0.004], [-0.018, 0.006], [-0.018, -0.03]]; trim.push(sheet(n, 4, (u, v) => f(u, ...prof[Math.round(v * 4)]))); };
  const corner = (s, o) => [PRAM.B(s) + o, PRAM.yd(s)];
  for (const sx of [-1, 1]) rim((u, o, h) => { const s = sx < 0 ? u : 1 - u, [x, y] = corner(s, o); return [sx * x, y + h, -1.15 + 2.3 * s + (s === 0 ? -o : s === 1 ? o : 0)]; }, 24);
  rim((u, o, h) => { const [x, y] = corner(0, o); return [(1 - 2 * u) * x, y + h, -1.15 - o]; }, 8); rim((u, o, h) => { const [x, y] = corner(1, o); return [(2 * u - 1) * x, y + h, 1.15 + o]; }, 8);
  // mast thwart with its bulkhead, open in the middle; midship frame; daggerboard case
  const ty = sheer(MAST) - 0.02, tw = half(MAST, ty); inside.push(box(2 * tw - 0.03, 0.016, 0.19, 0, ty, MAST)); for (const dz of [-0.09, 0.09]) inside.push(box(2 * tw - 0.03, 0.03, 0.012, 0, ty - 0.02, MAST + dz));
  for (const sx of [-1, 1]) inside.push(box(tw - 0.12, ty - floor(MAST), 0.012, sx * (tw / 2 + 0.05), (ty + floor(MAST)) / 2, MAST + 0.085)); dark.push(place(new THREE.TorusGeometry(0.028, 0.007, 6, 16), 0, ty + 0.01, MAST, Math.PI / 2)); inside.push(box(0.1, 0.045, 0.1, 0, floor(MAST) + 0.015, MAST));   // the mast's hole and step
  const cz = -0.083, mz = cz + 0.185, cy = floor(cz) + 0.27; inside.push(box(2 * half(mz, 0.2) - 0.03, 0.17, 0.014, 0, floor(mz) + 0.085, mz), box(2 * half(mz, 0.2) - 0.03, 0.014, 0.045, 0, floor(mz) + 0.175, mz));
  for (const sx of [-1, 1]) inside.push(box(0.014, cy - floor(cz), 0.35, sx * 0.018, (cy + floor(cz)) / 2, cz), box(0.03, 0.014, 0.39, sx * 0.032, cy, cz)); inside.push(box(0.05, cy - floor(cz), 0.014, 0, (cy + floor(cz)) / 2, cz - 0.172));
  // three air bags with their straps, two on the floor along the sides, one across the stern
  const airbag = (r, l, x, y, z, ry) => { const g = new THREE.CapsuleGeometry(r, l, 6, 14, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.03 * Math.sin(p.getY(i) * 26) * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 5); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } g.computeVertexNormals(); return place(g.rotateX(Math.PI / 2), x, y, z, 0, ry); };
  for (const sx of [-1, 1]) { const x = half(-0.4, 0.15) - 0.15; bag.push(airbag(0.095, 0.42, sx * x, floor(-0.35) + 0.1, -0.36, sx * 0.13)); for (const z of [-0.52, -0.36, -0.2]) dark.push(place(new THREE.TorusGeometry(0.099, 0.004, 5, 20).scale(1, 1, 4), sx * (x + (z + 0.36) * 0.13), floor(-0.35) + 0.1, z, 0, sx * 0.13)); }
  bag.push(airbag(0.1, 0.56, 0, floor(1.03) + 0.11, 1.03, Math.PI / 2)); for (const x of [-0.24, 0, 0.24]) dark.push(place(new THREE.TorusGeometry(0.104, 0.004, 5, 20).scale(1, 1, 4), x, floor(1.03) + 0.11, 1.03, 0, Math.PI / 2));
  // toe straps, sheet block, bailer, bow line, the paddle's straps
  for (const sx of [-1, 1]) dark.push(sheet(1, 14, (u, v) => { const z = mix(mz + 0.02, 0.9, v), h = 0.05 + 0.045 * Math.sin(Math.PI * v); return [sx * 0.09 + (u - 0.5) * 0.045, floor(z) + h, z]; }));
  dark.push(place(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 16), 0, floor(SHEET) + 0.055, SHEET, 0, 0, Math.PI / 2), box(0.012, 0.05, 0.02, 0, floor(SHEET) + 0.025, SHEET));
  trim.push(place(new THREE.CylinderGeometry(0.055, 0.045, 0.13, 14, 1, true), 0.2, floor(0.75) + 0.05, 0.72, 0, 0.6, 1.45));
  trim.push(place(new THREE.TorusGeometry(0.075, 0.008, 6, 24), 0.12, floor(-0.66) + 0.02, -0.66, Math.PI / 2), place(new THREE.TorusGeometry(0.06, 0.008, 6, 24), 0.125, floor(-0.66) + 0.034, -0.655, Math.PI / 2));
  // daggerboard: 1067 x 285 mm. Rudder: read off the drawing, on its axis; tiller
  const b = PRAM.yb(sOf(cz)) - 0.76; foil.push(plate([[cz - 0.1425, b], [cz + 0.1425, b], [cz + 0.1425, b + 1.067], [cz - 0.1425, b + 1.067]], 0.0145)); dark.push(box(0.05, 0.02, 0.29, 0, b + 1.04, cz));
  const rudder = plate([[0.1, 0.43], [-0.006, 0.43], [-0.01, 0.084], [0.135, -0.24], [0.342, -0.161]], 0.0145);
  const ry = SEAT.tiller[1], tiller = [rod([0, ry, 0.09], [0, ry, -TIP], 0.0125), box(0.032, 0.07, 0.1, 0, ry - 0.03, 0.04)], grip = [rod([0, ry, -TIP], [0, ry, -TIP + 0.05], 0.015)];
  for (const y of [0.13, 0.3]) dark.push(box(0.05, 0.014, 0.035, 0, y, 1.16));
  // mast 45 mm, boom; the gooseneck jaws, the strop under the boom and the downhaul
  return Object.assign(PARTS, { hull: merge(hull), inside: merge(inside), trim: merge(trim), bag: merge(bag), dark: merge(dark), foil: merge(foil), rudder, tiller: merge(tiller), grip: merge(grip),
    ext: merge([rod([0, 0, 0], [0, 1, 0], 0.0095)]), sprit: merge([rod([0, 0, 0], [0, SPRIT, 0], 0.0137)]),
    paddle: merge([rod([0, 0, 0], [0, -0.75, 0], 0.013), box(0.09, 0.022, 0.022, 0, 0, 0), place(new THREE.CapsuleGeometry(0.075, 0.13, 4, 12).scale(1, 1, 0.13), 0, -0.82, 0)]) });
}
export function pramMaterials(Lk, extra = {}) {
  const std = (c, r, m = 0, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, side: THREE.DoubleSide, ...o }), gel = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide });
  return { hull: gel(Lk.hull), inside: std(Lk.inside, 0.5), trim: std(Lk.trim, 0.55), bag: std(Lk.bag, 0.45), dark: std(0x23262b, 0.7), foil: gel(Lk.foil), alu: std(0xc9ced4, 0.35, 0.7), wood: std(0xb98a52, 0.6), line: std(0xd9d6cc, 0.88), ...extra };
}
export function buildPram(m, merge, name) {
  const P = geometry(merge), group = new THREE.Group(), add = (g, mat, to = group) => { const o = new THREE.Mesh(g, mat); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  for (const k of ['hull', 'inside', 'trim', 'bag', 'dark', 'foil']) add(P[k], m[k]);
  const rudder = new THREE.Group(); rudder.position.z = STERN; group.add(rudder); add(P.rudder, m.foil, rudder); add(P.tiller, m.alu, rudder); add(P.grip, m.dark, rudder);
  const plaques = [];
  if (name) for (const sx of [-1, 1]) {   // her name along both sides, on the curve of the panel
    const g = sheet(12, 1, (u, v) => { const s = 0.7 - sx * (0.5 - u) * 0.44, y = 0.175 + 0.126 * v; return [sx * (PRAM.x(s, y) + 0.003), y, PRAM.z(s, y)]; }, true), uv = []; for (const v of [0, 1]) for (let i = 0; i <= 12; i++) uv.push(1 - i / 12, v);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); plaques.push(add(g, name)); }
  return { group, rudder, plaques, sprit: add(P.sprit, m.alu), ext: add(P.ext, m.dark), tail: add(P.ext, m.line), paddle: add(P.paddle, m.wood) };
}

// ---- what moves with the sail and the hands
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const span = (o, a, b, len) => { _c.subVectors(b, a); const l = _c.length() || 1e-3; o.position.copy(a); o.quaternion.setFromUnitVectors(UP, _c.divideScalar(l)); o.scale.set(1, len ?? l, 1); };
// the sprit from a loop on the mast to the peak. pos: the sail's grid, its last point is the peak; bend: which way the cloth bellies, -1 .. 1; h: share of the sail that is up.
// ponytail: it lies on the windward side on both tacks; the real one stays on its own side and creases the sail on the other
export function setSprit(o, pos, theta, bend, h) {
  const i = pos.count - 1, k = clamp((0.6 - h) / 0.5, 0, 1); _b.set(pos.getX(i), pos.getY(i), pos.getZ(i));
  const r = Math.hypot(_b.x, _b.z - MAST), off = -0.037 * bend; _a.set(off * Math.cos(theta), _b.y - Math.sqrt(Math.max(0.1, SPRIT * SPRIT - r * r)), MAST - off * Math.sin(theta) - 0.02);
  if (k) { _a.lerp(_c.set(0.05 * Math.cos(theta), BOOM + 0.05, MAST - 0.05 * Math.sin(theta)), k); _b.lerp(_c.set(Math.sin(theta) * 2 + 0.05 * Math.cos(theta), BOOM + 0.05, MAST + 2 * Math.cos(theta)), k); }   // sail down: it lies along the boom
  span(o, _a, _b, 1);
}
// tiller extension to one hand, sheet to the other; paddling, both are on the paddle. hands: { aft, fore } palms in the boat's frame: the one at the tiller (or near the blade) and the other. swimming: she is over, both let go
export function setHands(P, hands, rudderAngle, paddling, swimming) {
  P.tail.visible = P.ext.visible = !paddling && !swimming;
  _b.set(-TIP * Math.sin(rudderAngle), SEAT.tiller[1], STERN - TIP * Math.cos(rudderAngle));
  if (!paddling) { _a.copy(hands.aft).sub(_b).setLength(SEAT.ext).add(_b); span(P.ext, _b, _a); span(P.tail, _a.set(...SEAT.block), hands.fore); P.tail.scale.x = P.tail.scale.z = 0.35;
    P.paddle.position.set(-0.24, floor(0.14) + 0.03, 0.14); P.paddle.rotation.set(-1.77, 0, 0); P.paddle.scale.set(1, 1, 1); return; }   // stowed, the blade on the stern bag
  P.paddle.position.copy(hands.fore); P.paddle.quaternion.setFromUnitVectors(UP, _c.subVectors(hands.fore, hands.aft).normalize()); P.paddle.scale.set(1, 1, 1);
}
