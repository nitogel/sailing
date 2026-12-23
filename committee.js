// committee.js - the race committee's launch: the starboard end of the start line, anchored head to wind.
// createCommittee({ mobile }) -> { group, half, beam, board(laps, bearing, metres), update(dt, t, {...}) }
// Model frame: bow to -Z, waterline at y = 0. The origin is the signal mast with the orange flag: the start line ends there, not at the hull.
// Flags follow the racing rules (course.js signals()): orange = this end of the line, class + P = start sequence, X = somebody is over early,
// blue = the finish is here. Two people hoist them. The clock on the mast faces the boats that wait downwind.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tint, box, rod, createFlags, glowTexture } from './harbour.js';
import { teakTexture } from './yacht.js';
import { figure } from './crew.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), lerp = (a, b, k) => a + (b - a) * k, clamp = (x, a, b) => (x < a ? a : x > b ? b : x), PI = Math.PI;
const NAVY = 0x12304f, WHITE = 0xf1f2ee, ORANGE = 0xff5a00, BLACK = 0x17191c, GREY = 0x9aa1a6, DECK = 0xc3c7c4, RED = 0x6b1f1a, YELLOW = 0xffc400;

// ---------------------------------------------------------------- hull lines: s 0 bow .. 1 stern, u 0 chine .. 1 sheer
const B = 3.7, Z0 = -6.7, Z1 = 4.3, L = Z1 - Z0, SOLE = 0.5, WELL = 1.36, ZA = -0.55, ZB = 3.95;   // the well: half width, front, back
const sOf = (z) => (z - Z0) / L;
const hb = (s) => B / 2 * (1 - (1 - Math.min(1, s / 0.5)) ** 2.3) ** 0.92 * (1 - 0.06 * Math.max(0, (s - 0.55) / 0.45) ** 2);
const sheer = (s) => 1.12 + 0.75 * (1 - s) ** 2.1, chineY = (s) => 0.05 + 0.85 * (1 - s) ** 3.2, chineX = (s) => hb(s) * (0.92 - 0.35 * (1 - s) ** 1.5), keelY = (s) => -0.62 + 0.75 * (1 - s) ** 5;
const zAt = (s, y) => Z0 + s * L + 0.62 * (1 - s) ** 4 * (sheer(0) - y);   // raked stem
const side = (s, u, off = 0) => { const y = lerp(chineY(s), sheer(s), u); return [lerp(chineX(s), hb(s), u ** (1 + 0.9 * (1 - s) ** 1.5)) + off, y, zAt(s, y)]; };
const deckY = (z) => sheer(sOf(z)) - 0.08;

// a smooth surface f(u, v) -> [x, y, z]; sx = -1 mirrors it to port
function grid(f, nu, nv, hex, sx = 1) {
  const p = [], ix = [], g = new THREE.BufferGeometry();
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const [x, y, z] = f(i / nu, j / nv); p.push(x * sx, y, z); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; sx > 0 ? ix.push(a, a + 1, b, b, a + 1, b + 1) : ix.push(a, b, a + 1, b, b + 1, a + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
  return hex === undefined ? g : tint(g, hex);
}
const tube = (pts, r, n = pts.length * 3, seg = 7) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), n, r, seg);
const cyl = (r0, r1, h, x, y, z, hex, seg = 16) => tint(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), hex);

// ---------------------------------------------------------------- walls with real window openings
// a shape with rounded corners through `pts`
function rounded(out, pts, r) {
  pts.forEach((p, i) => {
    const a = pts.at(i - 1).clone().sub(p).setLength(r).add(p), b = pts[(i + 1) % pts.length].clone().sub(p).setLength(r).add(p);
    i ? out.lineTo(a.x, a.y) : out.moveTo(a.x, a.y); out.quadraticCurveTo(p.x, p.y, b.x, b.y);
  });
  out.closePath(); return out;
}
const grown = (pts, d) => pts.map((p, i) => { const a = p.clone().sub(pts.at(i - 1)).setLength(d), b = p.clone().sub(pts[(i + 1) % pts.length]).setLength(d); return p.clone().add(a).add(b); });
// corners bl, br, tr, tl as seen from outside; holes [u0, u1, v0, v1]. Paint goes to `paint`, panes to `glass`.
function wall(paint, glass, corners, holes = [], hex = WHITE) {
  const [bl, br, tr, tl] = corners.map((p) => V(...p)), X = br.clone().sub(bl).normalize(), N = X.clone().cross(tl.clone().sub(bl)).normalize(), Y = N.clone().cross(X);
  const m = new THREE.Matrix4().makeBasis(X, Y, N).setPosition(bl), flat = (p) => { const d = p.clone().sub(bl); return new THREE.Vector2(d.dot(X), d.dot(Y)); }, q = [bl, br, tr, tl].map(flat);
  const at = (u, v) => q[0].clone().lerp(q[1], u).lerp(q[3].clone().lerp(q[2], u), v), shape = new THREE.Shape(q);
  const slab = (sh, depth, z, c) => paint.push(tint(new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, z).applyMatrix4(m), c));
  for (const [u0, u1, v0, v1] of holes) {
    const h = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], seal = rounded(new THREE.Shape(), grown(h, 0.035), 0.1);
    shape.holes.push(rounded(new THREE.Path(), h, 0.08)); seal.holes.push(rounded(new THREE.Path(), grown(h, -0.014), 0.07));
    slab(seal, 0.014, 0, BLACK);
    const pane = new THREE.ShapeGeometry(rounded(new THREE.Shape(), grown(h, 0.01), 0.08), 5).translate(0, 0, -0.03).applyMatrix4(m).toNonIndexed(); pane.deleteAttribute('uv'); glass.push(pane);
  }
  slab(shape, 0.05, -0.05, hex);
}

function buildHull(paint, metal) {
  const bow = (t) => t ** 1.5;   // stations closer together at the bow
  for (const sx of [1, -1]) {
    paint.push(grid((t, v) => { const s = bow(t), y = lerp(keelY(s), chineY(s), v); return [chineX(s) * v, y, zAt(s, y)]; }, 36, 4, RED, sx));
    for (const [u0, u1, hex] of [[0, 0.1, WHITE], [0.1, 0.84, NAVY], [0.84, 0.88, WHITE], [0.88, 1, NAVY]]) paint.push(grid((t, v) => side(bow(t), lerp(u0, u1, v)), 48, u1 - u0 > 0.5 ? 7 : 1, hex, sx));
    paint.push(grid((t, v) => { const s = bow(t), y = sheer(s), x = Math.max(0, hb(s) - [0, 0.09, 0.1][Math.round(v * 2)]); return [x, y - (v === 1 ? 0.08 : 0), zAt(s, y)]; }, 48, 2, WHITE, sx));   // toe rail
    const sk = sOf(ZA), inner = (s, v) => { const z = Z0 + s * L; return [lerp(WELL, hb(s) - 0.1, v), deckY(z), zAt(s, deckY(z))]; };
    paint.push(grid((t, v) => { const s = bow(t) * sk, y = sheer(s) - 0.08 + 0.05 * (1 - v * v); return [Math.max(0, hb(s) - 0.1) * v, y, zAt(s, y)]; }, 30, 5, DECK, sx));   // foredeck, cambered
    paint.push(grid((t, v) => inner(lerp(sk, 1, t), v), 8, 1, DECK, sx));                                           // side decks
    paint.push(grid((t, v) => { const z = lerp(ZA, ZB, t); return [WELL, lerp(SOLE, deckY(z) + 0.05, v), z]; }, 6, 1, WHITE, sx));    // sides of the well
    paint.push(box(0.05, 0.05, ZB - ZA, sx * (WELL + 0.02), deckY(1.7) + 0.045, (ZA + ZB) / 2, WHITE));
    // black rubber fender along the sheer
    const f = []; for (let i = 0; i <= 26; i++) { const [x, y, z] = side(bow(i / 26), 0.95, 0.03); f.push([sx * x, y, z]); } paint.push(tint(tube(f, 0.065, 60), BLACK));
  }
  // transom, aft deck, back of the well
  const ring = [[0, keelY(1)], [chineX(1), chineY(1)], ...[0.25, 0.5, 0.75, 1].map((u) => side(1, u).slice(0, 2))], tr = new THREE.Shape([...ring, ...ring.slice(1).reverse().map(([x, y]) => [-x, y])].map((p) => new THREE.Vector2(...p)));
  paint.push(tint(new THREE.ShapeGeometry(tr).translate(0, 0, Z1), NAVY), box(2 * WELL + 0.1, 0.03, Z1 - ZB, 0, deckY(4.1), (ZB + Z1) / 2, DECK), box(2 * WELL, deckY(4) - SOLE, 0.05, 0, (deckY(4) + SOLE) / 2, ZB, WHITE), box(2 * hb(1), 0.07, 0.06, 0, sheer(1) - 0.03, Z1 - 0.02, WHITE), tint(new THREE.CapsuleGeometry(0.065, 2 * hb(1) + 0.02, 5, 8).rotateZ(PI / 2).translate(0, side(1, 0.95)[1], Z1 + 0.02), BLACK));
  // bathing platform, its ladder and brackets
  paint.push(box(2.7, 0.07, 0.62, 0, 0.3, Z1 + 0.31, WHITE), box(2.58, 0.02, 0.52, 0, 0.345, Z1 + 0.31, 0x8f6b45));
  for (const x of [0.75, 1.1]) metal.push(tube([[x, 0.36, Z1 + 0.6], [x, 0.42, Z1 + 0.72], [x, -0.5, Z1 + 0.74]], 0.018, 10));
  for (const y of [0.1, -0.15, -0.4]) metal.push(tube([[0.75, y, Z1 + 0.74], [1.1, y, Z1 + 0.74]], 0.016, 1));
}

function buildHouse(paint, glass, metal) {
  // plan from starboard aft round the front to port aft: at deck and sill, and at the roof (the windscreen leans forward, like a pilot boat's)
  const half = [[1.24, ZA], [1.24, -2.85], [0.74, -3.4]], top = [[1.2, ZA], [1.2, -3.222], [0.72, -3.75]], both = (p) => [...p, ...p.toReversed().map(([x, z]) => [-x, z])], P = both(half), T = both(top);
  const Y0 = 1, SILL = 1.95, HEAD = 2.86, sideW = [[0.05, 0.47, 0.1, 0.88], [0.53, 0.95, 0.1, 0.88]], one = [[0.1, 0.9, 0.1, 0.88]], front = [[0.04, 0.48, 0.1, 0.88], [0.52, 0.96, 0.1, 0.88]];
  for (let i = 0; i < 6; i++) {
    const [a, b] = [P[i], P[(i + 1) % 6]], [c, d] = [T[(i + 1) % 6], T[i]], aft = i === 5, y0 = aft ? SOLE : Y0;
    wall(paint, glass, [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], SILL, b[1]], [a[0], SILL, a[1]]]);
    wall(paint, glass, [[a[0], SILL, a[1]], [b[0], SILL, b[1]], [c[0], HEAD, c[1]], [d[0], HEAD, d[1]]], aft ? [[0.06, 0.5, 0.12, 0.85]] : i === 2 ? front : i === 1 || i === 3 ? one : sideW);
  }
  // sliding door to starboard, leaving room for the mast in the middle
  wall(paint, glass, [[0.3, SOLE + 0.06, ZA + 0.045], [1.1, SOLE + 0.06, ZA + 0.045], [1.1, 2.72, ZA + 0.045], [0.3, 2.72, ZA + 0.045]], [[0.13, 0.87, 0.38, 0.94]], 0xdfe2df);
  metal.push(tube([[0.38, 1.35, ZA + 0.06], [0.38, 1.4, ZA + 0.1], [0.38, 1.7, ZA + 0.1], [0.38, 1.75, ZA + 0.06]], 0.013, 10));
  // roof: rounded slab with an orange edge all round
  const r = rounded(new THREE.Shape(), [[1.45, 0.2], [1.45, 3.4], [0.88, 4.02], [-0.88, 4.02], [-1.45, 3.4], [-1.45, 0.2]].map((p) => new THREE.Vector2(...p)), 0.22);
  const roof = tint(new THREE.ExtrudeGeometry(r, { depth: 0.1, bevelThickness: 0.035, bevelSize: 0.04, bevelSegments: 3, curveSegments: 6 }).rotateX(-PI / 2).translate(0, HEAD + 0.035, 0), WHITE), n = roof.attributes.normal, c = roof.attributes.color, o = new THREE.Color(ORANGE);
  for (let i = 0; i < n.count; i++) if (Math.abs(n.getY(i)) < 0.5) c.setXYZ(i, o.r, o.g, o.b);
  paint.push(roof);
  for (const sx of [-1, 1]) metal.push(tube([[sx * 1.2, 3.02, -0.7], [sx * 1.2, 3.12, -0.78], [sx * 1.2, 3.12, -2.8], [sx * 1.2, 3.02, -2.88]], 0.016, 24));   // grab rails
  // low cabin ahead of the windscreen, with a hatch
  paint.push(grid((u, v) => { const a = lerp(-1, 1, v), z = lerp(-3.3, -4.3, u), e = 1 - Math.max(0, (u - 0.7) / 0.3) ** 2; return [a * lerp(0.95, 0.72, u), deckY(z) + 0.02 + 0.36 * e * (1 - a ** 6), z]; }, 14, 18, WHITE), box(0.6, 0.05, 0.5, 0, deckY(-3.85) + 0.39, -3.85, BLACK));
  for (const x of [-0.36, 0.36]) paint.push(rod([x + 0.12, 2.0, -3.47], [x - 0.16, 2.6, -3.7], 0.011, BLACK));   // wipers
}

function buildGear(paint, metal) {
  const dk = (z) => deckY(z) + 0.02;
  // signal mast, yard, halyards, stays
  metal.push(new THREE.CylinderGeometry(0.036, 0.062, 7.6, 14).translate(0, SOLE + 3.8, 0), tube([[-1.48, 6.72, 0], [0, 6.78, 0], [1.48, 6.72, 0]], 0.026, 8));
  paint.push(box(0.34, 0.1, 0.34, 0, 2.93, -0.1, BLACK), cyl(0.12, 0.14, 0.05, 0, SOLE + 0.03, 0, GREY));
  for (const x of [-1.4, 1.4]) {
    paint.push(rod([x, 6.72, 0], [x, deckY(0) + 0.1, 0], 0.008, 0xe9e6da, 4), rod([x + Math.sign(x) * 0.035, 6.72, 0], [x + Math.sign(x) * 0.035, deckY(0) + 0.1, 0], 0.008, 0xe9e6da, 4), cyl(0.03, 0.03, 0.09, x, 6.69, 0, BLACK, 8), box(0.05, 0.04, 0.2, x, deckY(0) + 0.1, 0, BLACK));
    paint.push(rod([0, 7.9, 0], [x * 0.98, 6.74, 0], 0.007, GREY, 4), rod([0, 7.6, 0], [x * 0.9, 3.02, -3.2], 0.007, GREY, 4));
  }
  // radar, searchlight, twin trumpets, whip aerials, life raft
  metal.push(new THREE.CylinderGeometry(0.05, 0.07, 0.5, 10).translate(0, 3.25, -1.7));
  paint.push(tint(new THREE.LatheGeometry([[0, 0], [0.27, 0], [0.31, 0.05], [0.31, 0.15], [0.26, 0.23], [0, 0.25]].map((p) => new THREE.Vector2(...p)), 24).translate(0, 3.5, -1.7), WHITE), cyl(0.313, 0.313, 0.03, 0, 3.6, -1.7, NAVY, 24));
  paint.push(cyl(0.03, 0.04, 0.16, 0.85, 3.08, -3.35, GREY, 10), tint(new THREE.CylinderGeometry(0.12, 0.09, 0.2, 16).rotateX(-PI / 2).translate(0.85, 3.25, -3.35), BLACK), tint(new THREE.CircleGeometry(0.1, 16).rotateY(PI).translate(0.85, 3.25, -3.455), 0xdfe8ee));
  for (const [x, l] of [[-0.9, 0.46], [-0.74, 0.36]]) metal.push(new THREE.LatheGeometry([[0.018, 0], [0.022, l * 0.6], [0.04, l * 0.85], [0.085, l]].map((p) => new THREE.Vector2(...p)), 14).rotateX(-PI / 2).translate(x, 3.12, -3.2));
  for (const x of [-1.3, 1.3]) paint.push(rod([x, 3.0, -0.45], [x * 1.04, 5.9, -0.2], 0.01, WHITE, 5), cyl(0.028, 0.034, 0.18, x, 3.1, -0.45, BLACK, 8));
  paint.push(tint(new THREE.CapsuleGeometry(0.21, 0.55, 6, 16).rotateX(PI / 2).translate(-0.72, 3.26, -1.9), WHITE)); for (const z of [-2.1, -1.7]) paint.push(tint(new THREE.CylinderGeometry(0.216, 0.216, 0.05, 18, 1, true).rotateX(PI / 2).translate(-0.72, 3.26, z), BLACK));
  // rails: round the bow, and round the well with a gate to the platform
  const line = (h) => { const p = []; for (let i = 0; i <= 28; i++) { const k = i / 14 - 1, s = Math.abs(k) ** 1.4 * sOf(-0.9), y = sheer(s); p.push([Math.sign(k) * Math.max(0, hb(s) - 0.06) * (1 - 0.05 * h), y + h, zAt(s, y) + 0.05 - 0.12 * h * (1 - s)]); } return p; };
  metal.push(tube(line(0.72), 0.019, 90), tube(line(0.38), 0.013, 90));
  for (const i of [0, 3, 6, 9, 11, 13, 15, 17, 19, 22, 25, 28]) { const [a, b] = [line(0)[i], line(0.72)[i]]; metal.push(tube([a, b], 0.016, 1)); }
  const rail = (pts) => { for (const [h, r] of [[0.55, 0.019], [0.28, 0.013]]) metal.push(tube(pts.map(([x, z]) => [x, deckY(z) + h, z]), r, 40)); for (const [x, z] of [pts[0], pts[2], pts.at(-1)]) metal.push(tube([[x, deckY(z), z], [x, deckY(z) + 0.55, z]], 0.017, 1)); };
  rail([[-1.62, 0.6], [-1.61, 1.7], [-1.6, 2.8], [-1.56, 3.9], [-1.4, 4.17], [-0.6, 4.2], [0.4, 4.2]]); rail([[1.62, 0.6], [1.61, 1.7], [1.6, 2.8], [1.58, 3.7], [1.52, 4.1]]);
  // well: bench with a cushion, chart table, tool box
  paint.push(box(0.42, 0.42, 1.7, 1.13, SOLE + 0.21, 2.75, WHITE), box(0.42, 0.06, 1.66, 1.13, SOLE + 0.45, 2.75, NAVY), box(0.5, 0.05, 0.62, -0.72, 1.42, -0.2, 0x8f6b45), box(0.05, 0.9, 0.05, -0.72, 0.95, -0.2, GREY), box(0.3, 0.01, 0.4, -0.72, 1.452, -0.2, WHITE), box(0.5, 0.3, 0.34, -0.3, SOLE + 0.15, 3.6, ORANGE), box(0.52, 0.05, 0.36, -0.3, SOLE + 0.32, 3.6, BLACK));
  // lifebuoy on the port rail
  const ring = tint(new THREE.TorusGeometry(0.27, 0.06, 10, 40), ORANGE), rc = ring.attributes.color, rp = ring.attributes.position, w = new THREE.Color(WHITE);
  for (let i = 0; i < rp.count; i += 6) { let x = 0, y = 0; for (let k = 0; k < 6; k++) { x += rp.getX(i + k); y += rp.getY(i + k); }   // a quad of the ring at a time
    if (((Math.atan2(y, x) / PI * 2 + 4.15) % 1) < 0.3) for (let k = 0; k < 6; k++) rc.setXYZ(i + k, w.r, w.g, w.b); }
  paint.push(ring.rotateY(PI / 2).translate(-1.68, deckY(2.3) + 0.33, 2.3));
  // fenders on the starboard rail
  for (const z of [1.1, 1.5]) paint.push(tint(new THREE.CapsuleGeometry(0.11, 0.42, 5, 12).translate(1.73, deckY(z) + 0.28, z), WHITE), cyl(0.05, 0.05, 0.08, 1.73, deckY(z) + 0.62, z, NAVY, 8));
  // spare marks lashed on the foredeck, windlass, cleats, anchor line
  for (const [x, hex] of [[-0.37, ORANGE], [0.37, YELLOW]]) { paint.push(tint(new THREE.CylinderGeometry(0.31, 0.31, 0.9, 22).rotateX(PI / 2).translate(x, dk(-4.9) + 0.33, -4.86), hex)); for (const z of [-5.1, -4.62]) paint.push(tint(new THREE.CylinderGeometry(0.316, 0.316, 0.045, 22, 1, true).rotateX(PI / 2).translate(x, dk(-4.9) + 0.33, z), BLACK)); }
  paint.push(box(0.2, 0.18, 0.26, 0, dk(-5.9) + 0.08, -5.9, WHITE), cyl(0.09, 0.09, 0.08, 0, dk(-5.9) + 0.2, -5.9, GREY), box(0.14, 0.05, 0.5, 0, sheer(0) + 0.03, -6.66, GREY), tint(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10).rotateZ(PI / 2).translate(0, sheer(0) + 0.07, -6.88), BLACK));
  for (const sx of [-1, 1]) for (const z of [-4.4, 0.2, 3.85]) { const x = sx * (hb(sOf(z)) - 0.2); paint.push(box(0.04, 0.06, 0.05, x, dk(z) + 0.02, z, GREY), box(0.045, 0.035, 0.24, x, dk(z) + 0.06, z, GREY)); }
  paint.push(tint(tube([[0, dk(-5.9) + 0.2, -5.9], [0, sheer(0) + 0.12, -6.88], [0, 0.6, -8.1], [0, -1.5, -10.6], [0, -6, -17]], 0.014, 40, 6), 0xe4e0d2));
  // side lights on the roof edge, vents and a name plate on the house
  for (const [sx, hex] of [[-1, 0xc0141c], [1, 0x0f8f3c]]) paint.push(box(0.1, 0.13, 0.2, sx * 1.4, 3.06, -2.9, BLACK), box(0.03, 0.08, 0.1, sx * 1.455, 3.06, -2.94, hex));
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) paint.push(box(0.012, 0.022, 0.34, sx * 1.243, 1.52 + i * 0.05, -1.0, GREY));
  // ensign staff
  metal.push(tube([[1.42, deckY(4.1), 4.16], [1.42, 2.75, 4.5]], 0.018, 1));
}

// ---------------------------------------------------------------- canvases
const paper = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return [c.getContext('2d'), t]; };
const FLAGS = ['line', 'cls', 'prep', 'recall', 'finish', 'ensign'], FW = 192, FH = 128;
function flagSheet() {
  const [g, t] = paper(FW, FH * FLAGS.length), put = (row, hex, x = 0, y = 0, w = FW, h = FH) => { g.fillStyle = hex; g.fillRect(x, row * FH + y, w, h); };
  put(0, '#ff5a00');
  put(1, '#f4f4f0'); g.fillStyle = '#cf1f2b'; g.beginPath(); g.moveTo(96, FH + 6); g.lineTo(182, FH + 64); g.lineTo(96, FH + 122); g.lineTo(10, FH + 64); g.fill();      // F: this fleet's class flag
  put(2, '#1747a8'); put(2, '#f4f4f0', 58, 38, 76, 52);                                                                                                             // P
  put(3, '#f4f4f0'); put(3, '#1747a8', 78, 0, 36); put(3, '#1747a8', 0, 46, FW, 36);                                                                                 // X
  put(4, '#1747a8');
  put(5, '#d01c22', 0, 0, FW, 43); put(5, '#f4f4f2', 0, 43, FW, 43); put(5, '#14307a', 0, 86, FW, 42);                                                                // Croatia
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) put(5, (i + j) % 2 ? '#f4f4f2' : '#d01c22', 74 + i * 9, 32 + j * 12, 9, 12);
  return t;
}

// Two cheap stand-ins, worked out from the place on the boat: the shade in the well, under the eaves and where the house meets the deck
// (she casts no shadow on herself: the game's shadow map only covers your own yacht), and a lamp under the yard at night, which would
// otherwise add a light to every shader in the game.
const LAMP = { uRcLamp: { value: 0 } };
const lit = (mat) => {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LAMP);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vRcLamp; varying vec3 vRcP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRcP = position; vec3 rcL = vec3(0.0, 4.2, 0.9) - position; vRcLamp = (0.15 + 0.85 * max(dot(normalize(normal), normalize(rcL)), 0.0)) / (1.0 + 0.09 * dot(rcL, rcL));');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vRcLamp; varying vec3 vRcP; uniform float uRcLamp;
float rcShade(vec3 p) {
  float s = (p.z - ${Z0.toFixed(2)}) / ${L.toFixed(2)}, deck = 1.04 + 0.75 * pow(max(1.0 - s, 0.0), 2.1), a = 1.0, x = abs(p.x);
  if (x < 1.42 && p.z > -0.6 && p.z < 3.97 && p.y < deck + 0.02) {   // the well: darker toward its foot and its corners
    float d = min(min(1.36 - x, p.z + 0.55), 3.95 - p.z);
    a *= mix(0.62, 1.0, smoothstep(0.0, 0.75, p.y - 0.5)) * mix(1.0, 1.25, smoothstep(0.0, 0.8, d));
  }
  if (x < 1.3 && p.z < -0.5 && p.z > -3.8 && p.y > deck - 0.05 && p.y < 2.9) a *= (1.0 - 0.42 * smoothstep(2.35, 2.88, p.y)) * (0.72 + 0.28 * smoothstep(0.0, 0.4, p.y - deck));   // walls
  if (p.y > deck - 0.1 && p.y < deck + 0.06) a *= 0.7 + 0.3 * smoothstep(0.0, 0.35, max(x - 1.24, max(p.z + 0.3, -3.35 - p.z)));   // the deck round the house
  return a;
}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= rcShade(vRcP);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.55) * vRcLamp * uRcLamp;');
  };
  return mat;
};

export function createCommittee({ mobile = false } = {}) {
  const group = new THREE.Group(), body = new THREE.Group(); group.name = 'committee'; group.add(body);
  const paint = [], metal = [], glass = [], add = (geo, mat, dry = true) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; if (dry) m.userData.thinWater = false; body.add(m); return m; };   // dry: stays out of the water's depth pass
  buildHull(paint, metal); buildHouse(paint, glass, metal); buildGear(paint, metal);
  add(mergeGeometries(paint), lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, side: THREE.DoubleSide })), false);
  add(mergeGeometries(metal.map((g) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute('uv'); return f; })), lit(new THREE.MeshStandardMaterial({ color: 0xd9dde0, roughness: 0.24, metalness: 0.9 })));
  const pane = add(mergeGeometries(glass), new THREE.MeshStandardMaterial({ color: 0x3a4c58, roughness: 0.05, metalness: 0.85, emissive: 0xffb060, emissiveIntensity: 0, side: THREE.DoubleSide }));
  const teak = teakTexture(); teak.repeat.set(1.7, 2.6);
  add(new THREE.PlaneGeometry(2 * WELL, ZB - ZA).rotateX(-PI / 2).translate(0, SOLE, (ZA + ZB) / 2), lit(new THREE.MeshStandardMaterial({ map: teak, roughness: 0.8 })));

  // her name along both sides and on the transom, laid on the hull's own surface
  { const [g, t] = paper(1024, 192), txt = (s, y, px, gap) => { g.font = `700 ${px}px "Helvetica Neue", Arial, sans-serif`; g.letterSpacing = gap; g.fillText(s, 512, y, 1010); };
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; txt('RACE COMMITTEE', 52, 92, '14px'); txt('HVAR', 146, 72, '22px');
    const decal = (f, nu, nv, v0, v1) => { const q = grid(f, nu, nv), uv = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) uv.push(i / nu, lerp(v0, v1, j / nv)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return q.toNonIndexed(); };
    const at = (s, v) => side(s, lerp(0.27, 0.7, v), 0.012);
    add(mergeGeometries([decal((u, v) => at(lerp(0.9, 0.42, u), v), 24, 4, 0.47, 1), decal((u, v) => { const [x, y, z] = at(lerp(0.42, 0.9, u), v); return [-x, y, z]; }, 24, 4, 0.47, 1),
      decal((u, v) => [lerp(-1, 1, u), lerp(0.62, 0.95, v), Z1 + 0.012], 1, 1, 0, 0.47)]), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); }

  // course board on the stern rail and the clock on the mast, both toward the boats that wait downwind
  const [bg, bt] = paper(384, 272), [cg, ct] = paper(256, 84); let said = null;
  add(mergeGeometries([box(1.36, 0.98, 0.04, -0.82, 1.98, 4.27, WHITE), box(1.98, 0.72, 0.14, 0, 4.18, 0.11, BLACK)]), lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
  add(new THREE.PlaneGeometry(1.3, 0.92).translate(-0.82, 1.98, 4.293), lit(new THREE.MeshStandardMaterial({ map: bt, roughness: 0.7 })));
  add(mergeGeometries([new THREE.PlaneGeometry(1.86, 0.61).translate(0, 4.18, 0.183), new THREE.PlaneGeometry(1.86, 0.61).rotateY(PI).translate(0, 4.18, 0.037)]), new THREE.MeshBasicMaterial({ map: ct, color: new THREE.Color(1.9, 1.9, 1.9) }));
  function clock(s) {
    if (s === said) return; said = s;
    cg.fillStyle = '#070809'; cg.fillRect(0, 0, 256, 84); cg.fillStyle = '#ff9d1c'; cg.font = '700 82px "SF Mono", Menlo, Consolas, monospace'; cg.textAlign = 'center'; cg.textBaseline = 'middle'; cg.fillText(s, 128, 46, 246); ct.needsUpdate = true;
  }
  function board(laps, bearing, metres) {
    const row = (s, y, px) => { bg.font = `700 ${px}px "Helvetica Neue", Arial, sans-serif`; bg.fillText(s, 192, y, 364); };
    bg.fillStyle = '#f6f6f2'; bg.fillRect(0, 0, 384, 272); bg.fillStyle = '#ff5a00'; bg.fillRect(0, 0, 384, 52); bg.textAlign = 'center'; bg.textBaseline = 'middle';
    bg.fillStyle = '#fff'; row('COURSE', 28, 38); bg.fillStyle = '#101418'; row(`W/L ${laps}`, 122, 118); row(`${String(Math.round(bearing) % 360).padStart(3, '0')}°   ${(metres / 1852).toFixed(2)} NM`, 226, 52); bt.needsUpdate = true;
  }

  // flags: each one runs up its own halyard; two on the same halyard wait for each other
  const flags = [{ x: 0, y: 8.02, w: 1.7, h: 1.2, up: 1 }, { x: -1.4, y: 6.62 }, { x: 1.4, y: 6.62 }, { x: -1.4, y: 6.62 }, { x: 1.4, y: 6.62 }, { x: 1.42, y: 2.73, z: 4.5, w: 0.95, h: 0.62, up: 1 }]
    .map((f, i) => ({ z: 0, w: 1.55, h: 1.12, up: 0, ...f, row: i })), hoist = { '-1.4': 0, '1.4': 0 };
  const cloth = createFlags(flags, flagSheet(), FLAGS.length, V(0, 4, 0), 9); cloth.mesh.userData.thinWater = false; body.add(cloth.mesh);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = V(), S = V(), UP = V(0, 1, 0);
  function fly(dt, t, { up, wind, yaw, dark }) {
    cloth.U.uHbT.value = t % 3600; cloth.U.uHbFly.value = clamp((wind.speed - 0.8) / 7, 0, 1); cloth.U.uHbLamp.value = 0.32 * dark;
    Q.setFromAxisAngle(UP, PI / 2 - (wind.dir - yaw)); hoist['-1.4'] = hoist['1.4'] = 0;
    for (const f of flags) {
      const want = f.row % 5 === 0 || up[FLAGS[f.row]] ? 1 : 0, free = !want || flags.every((o) => o === f || o.x !== f.x || o.z !== f.z || !o.up);
      const was = f.up; if (free) f.up = clamp(f.up + (want ? dt / 2.4 : -dt / 1.5), 0, 1);
      if (f.up !== was) hoist[f.x] = 1;
      const k = Math.min(1, f.up * 6), e = f.up * f.up * (3 - 2 * f.up);   // unrolls at the deck, then climbs
      cloth.mesh.setMatrixAt(f.row, M.compose(P.set(f.x, lerp(deckY(0) + 0.4 + f.h, f.y, e), f.z), Q, S.set(f.w * k, f.h * k, f.w * k)));
    }
    cloth.mesh.instanceMatrix.needsUpdate = true;
  }

  // people: the race officer looks down the line to the pin, a recorder writes, and one at each halyard hauls when a flag moves
  const TEAM = { top: 0xf2f3f0, legs: 0x1c2a42, shorts: true, sleeves: false, shoe: 0x2a2f36, hat: ORANGE, vest: 0x1d2a3c, glasses: false }, detail = mobile ? 0.5 : 1;
  const skin = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.9 })), arm = (r, u) => [[0.44, r, u], [1, -Math.sign(r) * 0.3, 0.2], [0, Math.sign(r), 0]];
  const haul = (i, sx, storm) => {   // three poses of one body: standing by, left hand high, right hand high
    const pose = (hands) => figure(i, { at: [sx * 0.95, SOLE, 0], yaw: -sx * PI / 2, hands, look: TEAM, storm, detail, headPitch: 0.25 });
    const g = pose([arm(-0.03, 1.32), [[0.04, 0.25, 0.83], [0.1, 0, -1], [0, 1, 0]]]), a = pose([arm(-0.03, 1.78), arm(0.03, 1.16)]), b = pose([arm(-0.03, 1.16), arm(0.03, 1.78)]);
    g.morphAttributes.position = [a.attributes.position, b.attributes.position]; g.morphAttributes.normal = [a.attributes.normal, b.attributes.normal]; return g;
  };
  const watchers = (storm) => {
    const eyes = 1.655, x = -0.85, z = 1.9, put = (g) => g.rotateY(PI / 2).translate(x, SOLE, z);   // facing port
    return mergeGeometries([
      figure(0, { at: [x, SOLE, z], yaw: PI / 2, look: { ...TEAM, top: 0x14243c, hat: 0xf4f2ec, shorts: false, sleeves: true }, storm, detail, hands: [-1, 1].map((s) => [[0.2, s * 0.075, eyes - 0.03], [0.25, -s * 0.35, 0.9], [-0.2, s, 0]]) }),
      ...[-0.035, 0.035].map((r) => put(tint(new THREE.CylinderGeometry(0.031, 0.024, 0.15, 10).rotateX(-PI / 2).translate(r, eyes, -0.2), BLACK))),
      figure(3, { at: [1.1, SOLE, 2.7], sit: 0.48, yaw: PI / 2, pitch: 0.16, headPitch: -0.35, look: TEAM, storm, detail, hands: [[[0.3, -0.13, 0.72], [1, 0.2, 0], [0, -1, -0.3]], [[0.33, 0.07, 0.76], [0.8, -0.3, -0.5], [0, 0.6, 1]]] }),
      tint(new THREE.BoxGeometry(0.24, 0.015, 0.33).rotateX(0.3).rotateY(PI / 2).translate(1.1 - 0.32, SOLE + 0.7, 2.7), 0x7a5a38), tint(new THREE.BoxGeometry(0.21, 0.004, 0.28).rotateX(0.3).rotateY(PI / 2).translate(1.1 - 0.32, SOLE + 0.711, 2.7), WHITE),
    ].map((g) => (g.index ? g.toNonIndexed() : g)));
  };
  const clothes = {}, dress = (storm) => clothes[storm] ||= [watchers(storm), haul(1, -1, storm), haul(2, 1, storm)];
  const people = dress(false).map((g) => add(g, skin)), pull = [0, 0];

  // anchor light, all round
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff0d0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); glow.position.set(0, 8.2, 0); glow.renderOrder = 4; body.add(glow);
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10).translate(0, 8.17, 0), new THREE.MeshBasicMaterial({ color: 0xf2efe6 }));

  const at = V();
  function update(dt, t, o) {   // o: { up: signals(), clock, wind, yaw (compass), dark 0..1, storm, camera }
    fly(dt, t, o); clock(o.clock);
    LAMP.uRcLamp.value = 1.5 * o.dark; pane.material.emissiveIntensity = 0.75 * o.dark;
    const d = o.camera ? o.camera.position.distanceTo(group.getWorldPosition(at)) : 0;
    glow.visible = o.dark > 0.02; if (glow.visible) { glow.material.opacity = o.dark; glow.scale.setScalar(Math.max(0.9, d * 0.011)); }
    const G = dress(!!o.storm);
    people.forEach((m, i) => { m.visible = d < 350; if (m.geometry !== G[i]) m.geometry = G[i]; });
    for (const k of [0, 1]) {
      pull[k] += ((hoist[k ? '1.4' : '-1.4'] ? 1 : 0) - pull[k]) * (1 - Math.exp(-dt * 6));
      const w = people[k + 1].morphTargetInfluences, s = 0.5 + 0.5 * Math.sin(t * 7 + k * 2); w[0] = pull[k] * s; w[1] = pull[k] * (1 - s);
    }
  }
  clock('3:00'); board(2, 0, 800);
  return { group, beam: B, bow: -Z0, stern: Z1, board, update };   // bow, stern: metres ahead of and behind the mast
}
