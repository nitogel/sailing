// crew.js - the people aboard: a helmsman who turns the wheel, crew who sit to windward, cross on a tack and work the winches.
// createCrew(yacht, {mobile, mark, peers, idle}) -> { mesh, update(dt, t, controls, camera, helmView), people }
// crewStatic(spec) -> one posed geometry (helmsman + a sitter) for other players' boats.
// The whole crew is one SkinnedMesh (one draw call, plus shadow). Every bone is set directly in the boat frame: no hierarchy, no
// clips; legs and arms are two-bone IK (crewpose.js) toward feet that stay planted on the deck and hands that hold things.
// Cosmetic only: nothing here touches the physics.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DECK, HULL, BOAT } from './yacht.js';
import { sailorGeometry, REST, NB } from './crewbody.js';
import { solve2, handOnWheel, stepFoot, boomSweep } from './crewpose.js';
import { SEAT, setHands } from './optimist.js';

const BLU = BOAT === 'bluenose', END = BOAT === 'endeavour' || BLU, HAN = BOAT === 'hanse460', TWIN = DECK.wheelX.length > 1, RACE = TWIN && !HAN, MANY = END || RACE, TILLER = !!DECK.tiller, OPT = BOAT === 'optimist';   // END: a big open deck; TWIN: two wheels, a deep cockpit; MANY: a full crew on deck
const { PI } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0), UP = V(0, 1, 0);

// ---------------------------------------------------------------------------- the pose: intent -> bones
const UA = 0.295, FA = 0.26, TH = 0.425, SH = 0.405, ANKLE = 0.085;
const qYaw = new THREE.Quaternion(), qLean = new THREE.Quaternion(), qBase = new THREE.Quaternion(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), mB = new THREE.Matrix4();
const ax = V(), ay = V(), az = V(), a0 = V(), a1 = V(), a2 = V(), a3 = V(), shl = [V(), V()], shift = V(), b0 = V(), b1 = V();
// bone orientation: local -Y along `dir`, local +Z (the back of the limb) toward `back`
function aim(q, dir, back) {
  ay.copy(dir).negate().normalize();
  az.copy(back).addScaledVector(ay, -back.dot(ay));
  if (az.lengthSq() < 1e-8) az.copy(X).cross(ay);
  az.normalize(); ax.crossVectors(ay, az);
  q.setFromRotationMatrix(mB.makeBasis(ax, ay, az));
}
// child joint = parent joint + parent orientation * rest offset
const joint = (J, i, parent, q, s) => J[i].position.copy(REST[i]).sub(REST[parent]).multiplyScalar(s).applyQuaternion(q).add(J[parent].position);
const turned = (out, q, axis, angle) => out.copy(q).multiply(qB.setFromAxisAngle(axis, angle));

// two-bone IK whose elbow or knee may only swing so far in one step: a flipping pole would otherwise snap it across
function limb(p, n, root, target, l1, l2, pole, joint, end) {
  solve2(root, target, l1, l2, pole, joint, end);
  if (!p.mids) return;   // the static crews
  const was = p.mids[n], d = a2.copy(joint).sub(root).distanceTo(was);
  if (!p.fresh && d > p.swing) solve2(root, target, l1, l2, a3.copy(was).lerp(a2, p.swing / d), joint, end);
  was.copy(joint).sub(root);
}

// p: {s (size), P (pelvis), yaw, pitch (forward bend), twist, up (body's up), headYaw, headPitch, breath, hands[2]: {pos, dir, back, pole}, feet[2]: {x,y,z,lift,hi,yaw,tip}, knee}
function pose(p, J) {
  const s = p.s;
  qLean.setFromUnitVectors(UP, a0.copy(p.up).normalize());
  qBase.copy(qLean).multiply(qYaw.setFromAxisAngle(UP, p.yaw));
  J[0].position.copy(p.P);
  turned(J[0].quaternion, qBase, X, -p.pitch * 0.3);
  turned(J[1].quaternion, qBase, X, -p.pitch * 0.7).multiply(qA.setFromAxisAngle(UP, p.twist * 0.5));
  turned(J[2].quaternion, qBase, X, -(p.pitch + p.breath)).multiply(qA.setFromAxisAngle(UP, p.twist));
  const qc = J[2].quaternion;
  joint(J, 1, 0, J[0].quaternion, s); joint(J, 2, 1, J[1].quaternion, s);
  turned(J[3].quaternion, qc, UP, p.headYaw * 0.4).multiply(qA.setFromAxisAngle(X, p.pitch * 0.35 + p.headPitch * 0.4));
  turned(J[4].quaternion, qc, UP, p.headYaw).multiply(qA.setFromAxisAngle(X, p.pitch * 0.7 + p.headPitch));
  joint(J, 3, 2, qc, s); joint(J, 4, 3, J[3].quaternion, s);
  // shoulders; if a hand is just out of reach the whole chest goes after it
  shift.set(0, 0, 0);
  for (let k = 0; k < 2; k++) {
    const u = 5 + k * 3; joint(J, u, 2, qc, s); shl[k].copy(J[u].position);
    a0.copy(p.hands[k].pos).sub(shl[k]); const d = a0.length(), over = d - (UA + FA) * s * 0.97;
    if (over > 0) shift.addScaledVector(a0, Math.min(over, 0.16) / d * 0.75);
  }
  for (const i of [2, 3, 4]) J[i].position.add(shift);
  J[1].position.addScaledVector(shift, 0.5);
  for (let k = 0; k < 2; k++) {
    const u = 5 + k * 3, h = p.hands[k]; shl[k].add(shift); J[u].position.copy(shl[k]);
    limb(p, k, shl[k], h.pos, UA * s, FA * s, h.pole, J[u + 1].position, J[u + 2].position);
    aim(J[u].quaternion, a0.copy(J[u + 1].position).sub(shl[k]), h.pole);
    aim(J[u + 1].quaternion, a1.copy(J[u + 2].position).sub(J[u + 1].position), h.pole);
    aim(J[u + 2].quaternion, h.dir, h.back);
  }
  for (let k = 0; k < 2; k++) {
    const t = 11 + k * 3, f = p.feet[k];
    joint(J, t, 0, J[0].quaternion, s);
    a2.set(f.x, f.y + ANKLE * s + f.lift * f.hi, f.z);
    // knees point the way the toes do, a little outward, and up when sitting low
    const side = k ? 1 : -1, c = Math.cos(f.yaw), sn = Math.sin(f.yaw);
    a3.set(-sn + side * p.knee * c, 0.25, -c - side * p.knee * sn);
    limb(p, 2 + k, J[t].position, b0.copy(a2), TH * s, SH * s, b1.copy(a3), J[t + 1].position, J[t + 2].position);
    a3.negate();
    aim(J[t].quaternion, a0.copy(J[t + 1].position).sub(J[t].position), a3);
    aim(J[t + 1].quaternion, a1.copy(J[t + 2].position).sub(J[t + 1].position), a3);
    J[t + 2].quaternion.setFromAxisAngle(UP, f.yaw).multiply(qA.setFromAxisAngle(X, f.tip)); if (p.T?.free) J[t + 2].quaternion.premultiply(qLean);
  }
}

// ---------------------------------------------------------------------------- who is who
const SKIN = [0xd9a47c, 0xc58a62, 0xe3b594, 0x9b6644, 0xb67c55, 0x74492f], HAIR = [0x2a1c12, 0x4a2f1b, 0x8a6a3c, 0x151312, 0x6d675f, 0x6b3a1e];
const LOOK = [
  { top: 0x1f3a5c, legs: 0xc9b896, shorts: true, sleeves: true, shoe: 0x6a4a32, hat: 0xe8e4da, glasses: true },          // skipper: navy jacket, khaki shorts, cap
  { top: 0xb03a2e, legs: 0x23303f, sleeves: true, shoe: 0x2d3742, vest: 0x1d2a3c, style: 'tail' },
  { top: 0xe3e6ea, legs: 0x3d4a58, shorts: true, shoe: 0x39424c, vest: 0xd8b21a, hat: 0x1f3a5c },
  { top: 0x2e6f73, legs: 0xb9a57e, shorts: true, sleeves: true, shoe: 0x6a4a32, glasses: true, style: 'bob' },
];
// the J's paid hands: navy jerseys over white trousers, so they read against her pale deck from the chase camera
const WHITES = { top: 0x14213d, legs: 0xf1efe8, sleeves: true, shoe: 0xbfb8a8, hat: 0xf4f2ec };
const SUIT = { top: 0xf01408, legs: 0xf01408, shorts: false, sleeves: true, shoe: 0x15181c, hat: null, hood: true, style: 'short', glasses: false };   // storm suit: bright red from hood to boots, lifejackets stay on
const DRESS = {   // by yacht and number aboard; yachts not named here take LOOK
  comanche: (i) => ({ top: 0x1b1d22, legs: 0x1b1d22, sleeves: true, shoe: 0x2b2e34, vest: 0xb3161c, hat: i % 3 ? null : 0xe9ebec, glasses: i % 2 === 0 }),   // black, red lifejackets
  endeavour: (i) => ({ ...WHITES, ...(i === 0 ? { top: 0x0d1526 } : i === 3 || i === 6 ? { top: 0xf1efe8, sleeves: false, hat: null } : {}) }),   // 0: the skipper's blazer; 3, 6: shirtsleeves
  gipsymoth: () => ({ top: 0x1d2b40, legs: 0x5b5f63, sleeves: true, shoe: 0x2d3742, hat: 0xe8e4da, glasses: true, style: 'short' }),   // Chichester, alone
  maiden: (i) => ({ top: 0xe9ebec, legs: 0x474c52, shorts: i % 2 === 1, sleeves: i % 2 === 0, shoe: 0x39424c, vest: 0xb3161c, hat: i % 3 ? null : 0xd8427e, style: i % 2 ? 'tail' : 'bob' }),   // the first all-woman crew
  australia2: (i) => ({ top: i % 3 ? 0x0f5a3c : 0xf0efe9, legs: 0xf0efe9, shorts: true, shoe: 0xbfb8a8, hat: i % 2 ? 0xe3a51d : null, glasses: i % 2 === 0 }),   // green and gold
  optimist: () => ({ top: 0x2b5f9e, legs: 0x1b1f26, sleeves: true, shoe: 0x15181c, vest: 0xe5382a, hat: 0xf4f2ec }),   // a child in a wetsuit and a lifejacket
  bluenose: (i) => ({ top: [0x23272b, 0x5d4a33, 0x4b5548, 0x7a2f24][i % 4], legs: 0x2b2c2e, sleeves: true, shoe: 0x15181c, hat: i % 3 ? 0x2a2724 : 0x8a7a5a }),   // fishermen: wool, boots, caps
};
function lookFor(i, id, storm) {
  const base = DRESS[id]?.(i) ?? LOOK[i % LOOK.length];
  const style = base.style ?? ['short', 'short', 'bob', 'short', 'bald'][(i * 3 + 1) % 5];
  return { ...base, skin: SKIN[(i * 5 + 1) % SKIN.length], hair: HAIR[(i * 7 + 2) % HAIR.length], style: style === 'bald' && base.hat == null ? 'short' : style, girth: style === 'bob' || style === 'tail' ? 0.92 : 1, ...(storm && SUIT) };
}

const headK = (s) => (s < 0.9 ? 1.13 : 1);   // a child's head is large for the body
function person(i, extra) {
  const size = [1.0, 0.955, 1.015, 0.97, 0.99, 1.02, 0.95, 1.0, 0.975, 0.985][i % 10];
  return {
    i, s: size, P: V(), yaw: 0, pitch: 0, twist: 0, up: V(0, 1, 0), headYaw: 0, headPitch: 0, breath: 0, knee: 0.12,
    hands: [0, 1].map(() => ({ pos: V(), dir: V(0, -1, 0), back: V(0, 0, 1), pole: V(0, 0, 1) })),
    feet: [0, 1].map(() => ({ x: 0, y: 0, z: 0, k: 1, from: V(), lift: 0, hi: 0.08, yaw: 0, tip: 0 })),
    wheel: [{ g: 2.3, k: 1, a: 2.3, lift: 0, from: 0, to: 0 }, { g: 0.9, k: 1, a: 0.9, lift: 0, from: 0, to: 0 }],
    mids: [V(), V(), V(), V()], swing: 0.1, lx: 0, lz: 0, vlx: 0, vlz: 0, duck: 0, side: 1, sideAt: 0, spot: '', anchor: V(), root: V(), path: [], phase: 'at', phaseT: 0,
    look: V(0, 2, -30), lookT: i * 0.37, work: 0, fresh: true, ...extra,
  };
}

// ---------------------------------------------------------------------------- where a station puts you
// T: the pose a station asks for. `sit`: rise before walking away. `anchor`: the floor point you walk from / to.
const target = () => ({ P: V(), yaw: 0, pitch: 0, twist: 0, knee: 0.12, feet: [V(), V()], footYaw: [0, 0], tip: 0, hi: 0.08, hands: [0, 1].map(() => ({ pos: V(), dir: V(), back: V(), pole: V(), rate: 9 })), anchor: V(), sit: false, stance: 0 });
const HIP = DECK.benchW / 2 + 0.03, KNEE = Math.max(0, DECK.benchW - 0.47);   // how far in from the side of the well they sit; how much further out the feet go on a deep seat
const floorAt = (x, z) => (z > DECK.zA && z < DECK.zB && Math.abs(x) < DECK.well(z) ? DECK.sole : DECK.at(x, z));
const fwd = V(), rgt = V();
const axes = (yaw) => { fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); rgt.set(Math.cos(yaw), 0, -Math.sin(yaw)); };
// p + f*forward + r*right + u*up (body axes at the station's heading)
const rel = (out, from, f, r, u) => out.copy(from).addScaledVector(fwd, f).addScaledVector(rgt, r).setY(from.y + u);
// hand with fingers along (f, r, u) and its back toward (bf, br, bu); the elbow goes toward `pole`
function hand(h, k, pos, f, r, u, bf, br, bu, rate = 9) {
  const side = k ? 1 : -1;
  h.pos.copy(pos); h.rate = rate;
  h.dir.set(0, u, 0).addScaledVector(fwd, f).addScaledVector(rgt, r);
  h.back.set(0, bu, 0).addScaledVector(fwd, bf).addScaledVector(rgt, br);
  h.pole.set(0, -0.6, 0).addScaledVector(fwd, -0.55).addScaledVector(rgt, side * 0.75);
}
// at a winch in the cockpit: the outboard foot up on the bench, the other in the well
function winchFeet(T, s, x, z, spread) {
  const floor = floorAt(s * (x - 0.3), z);
  for (let k = 0; k < 2; k++) {
    const side = k ? 1 : -1;
    T.footYaw[k] = T.yaw - side * 0.15;
    if (END) T.feet[k].set(s * x, floor, z + side * s * spread);
    else { const up = k === (s > 0 ? 0 : 1); T.feet[k].set(s * (DECK.well(z) + (up ? -0.2 : -0.56 - KNEE)), up ? DECK.seat : floor, z + side * s * spread * 0.9); }
  }
}
function feetAt(T, from, f, spread, stagger = 0) {
  for (let k = 0; k < 2; k++) { const side = k ? 1 : -1; rel(T.feet[k], from, f + side * stagger, side * spread, 0); T.footYaw[k] = T.yaw - side * 0.12; }
}
const h0 = V(), h1 = V();

// relaxed hands of somebody sitting: on the thighs, or one braced on the deck beside them
function lapHands(T, brace) {
  for (let k = 0; k < 2; k++) {
    const side = k ? 1 : -1;
    if (brace === k) hand(T.hands[k], k, rel(h0, T.P, -0.08, side * 0.33, 0.03), 0, side * 0.7, -0.7, 0, 0, 1);
    else hand(T.hands[k], k, rel(h0, T.P, 0.26, side * 0.11, 0.09), 0.85, -side * 0.25, -0.45, 0, 0, 1);
  }
}

const STATION = {
  // on a cockpit bench, facing inboard
  bench(T, p, z) {
    const s = p.side, x = DECK.well(z) - HIP;
    T.yaw = s * PI / 2; axes(T.yaw); T.sit = true; T.pitch = p.i % 2 ? -0.06 : 0.12; T.twist = (p.i % 2 ? 1 : -1) * 0.18; T.knee = 0.22;
    T.P.set(s * x, DECK.seat + 0.1, z);
    feetAt(T, h1.set(s * x, DECK.sole, z), 0.47, 0.15, 0.04);
    lapHands(T, p.i % 2 ? (s > 0 ? 0 : 1) : -1);
    T.anchor.set(s * (x - 0.42), DECK.sole, z);
  },
  // on the short leg of the L, his back to the cabin, facing aft
  fore(T, p) {
    const x = p.side * 0.68, z = DECK.fore[0] - 0.24;
    T.yaw = PI; axes(T.yaw); T.sit = true; T.pitch = -0.04; T.twist = p.side * 0.2; T.knee = 0.2;
    T.P.set(x, DECK.seat + 0.1, z);
    feetAt(T, h1.set(x, DECK.sole, z), 0.47, 0.13, 0.03);
    lapHands(T, -1);
    T.anchor.set(x, DECK.sole, DECK.fore[0] + 0.2);
  },
  // up on the windward coaming, feet braced across the cockpit
  coam(T, p, z) {
    const s = p.side, x = DECK.well(z) + 0.05, top = DECK.at(x, z) + 0.19;
    T.yaw = s * PI / 2; axes(T.yaw); T.sit = true; T.pitch = 0.22; T.twist = -s * 0.2; T.knee = 0.2;
    T.P.set(s * x, top + 0.07, z);
    feetAt(T, h1.set(s * x, DECK.sole, z), 0.42, 0.16, 0.08);
    lapHands(T, s > 0 ? 1 : 0);
    T.anchor.set(s * (x - 0.62), DECK.sole, z);
  },
  // on the edge of the deck, legs out under the lifelines
  rail(T, p, z) {
    const s = p.side, B = HULL.beam(z), y = DECK.at(B - 0.3, z);
    T.yaw = -s * PI / 2; axes(T.yaw); T.sit = true; T.pitch = 0.05 + 0.08 * (p.i % 3); T.twist = (p.i % 2 ? 0.2 : -0.15); T.knee = 0.1; T.hi = 0.45; T.tip = -0.25;
    T.P.set(s * (B - 0.33), y + 0.15, z);
    feetAt(T, h1.set(s * (B + 0.09), y - 0.34, z), 0, 0.13, 0.02);
    lapHands(T, -1);
    T.anchor.set(s * (B - 0.85), y, z);
  },
  stand(T, p, z, c) {
    const s = p.side, x = p.x0 * s;
    T.yaw = (p.yaw0 ?? 0) * -s; axes(T.yaw);   // yaw0: turned that far outboard
    T.stance = 1;
    T.anchor.set(x, floorAt(x, z), z);
    T.P.set(x, T.anchor.y + 0.9 * p.s, z); T.pitch = 0.06;
    feetAt(T, T.anchor, 0, 0.17, 0.03);
    for (let k = 0; k < 2; k++) hand(T.hands[k], k, rel(h0, T.P, 0.03, (k ? 1 : -1) * 0.25, -0.09), 0.1, 0, -1, -1, 0, 0);
  },
  // the helmsman: behind the wheel on the windward side, hand over hand on the rim
  helm(T, p, z, c) {
    const s = p.side, wx = DECK.wheelX.length > 1 ? s * DECK.wheelX[1] : 0, x = wx + s * (END ? 0.83 : TWIN ? -0.08 : 0.36), R = DECK.wheelR;
    T.yaw = END ? s * 0.25 : 0; axes(T.yaw); T.stance = 1;
    T.anchor.set(x, floorAt(x, z), z);
    T.P.set(x, T.anchor.y + 0.91 * p.s, z); T.pitch = 0.07; T.twist = END ? s * 0.15 : s * 0.1;
    feetAt(T, T.anchor, 0, 0.19, 0.05);
    const mid = PI / 2 - p.sw * (END ? 1.1 : TWIN ? 0.05 : 0.62), span = END ? 0.75 : 1.0;
    for (let k = 0; k < 2; k++) {
      const w = p.wheel[k], side = k ? 1 : -1;
      handOnWheel(w, c.wheel, k ? mid - span : mid - 0.08, k ? mid + 0.08 : mid + span, p.wheel[1 - k].k >= 1, c.dt, c.fast ? 0.17 : 0.26, 5 * c.dt / R);
      const ca = Math.cos(w.a), sa = Math.sin(w.a), lift = 0.055 * w.lift;
      h0.set(wx + ca * (R + lift), DECK.wheelY + sa * (R + lift), DECK.wheelZ + 0.085 + lift);
      const h = T.hands[k];
      hand(h, k, h0, 0, 0, 0, 0, 0, 0, w.k < 1 ? 30 : 22);
      h.dir.set(-ca * 0.35, -sa * 0.35, -1); h.back.set(ca, sa, 0.25);
      h.pole.set(side * 0.55, -0.8, 0.5);
    }
    T.anchor.z = z;
  },
  // steering with a tiller: on the windward bench just ahead of its end, the after hand on it, leaning in when it goes far to leeward
  tiller(T, p, z, c) {
    STATION.bench(T, p, z);
    const s = p.side, k = s > 0 ? 0 : 1, [y, zp, L] = DECK.tiller, x = -Math.sin(c.tiller) * L * 0.95, far = Math.max(0, Math.abs(T.P.x - x) - 0.65);
    T.P.x -= s * Math.min(0.14, far); T.pitch += Math.min(0.6, far * 0.9); T.twist = 0;
    hand(T.hands[k], k, h0.set(x, y + 0.03, zp - Math.cos(c.tiller) * L * 0.95), 0.9, 0, -0.35, 0, 0, 1, 22);
  },
  // the Optimist's sailor: on the windward gunwale, feet under the straps, leaning out as she heels; tiller extension in the after hand, mainsheet in the other
  dinghy(T, p, z, c) {
    const s = p.side, aft = s > 0 ? 0 : 1, out = clamp(c.cant * s, 0, 1), F = SEAT.floor;
    T.yaw = s * PI / 2; axes(T.yaw); T.sit = true; T.knee = 0.12; T.pitch = 0.3 - 1.15 * out; T.tip = 0.35 * out;
    T.P.set(s * (SEAT.x - 0.04 + 0.13 * out), SEAT.y - 0.03 * out, z);
    feetAt(T, h1.set(s * 0.13, F, z), 0, 0.1);
    const reach = 0.3 + 0.14 * out;
    hand(T.hands[aft], aft, rel(h0, T.P, reach, aft ? 0.2 : -0.2, 0.2 + 0.1 * out), 0.6, aft ? -0.5 : 0.5, 0.1, 0, 0, 1, 16);
    hand(T.hands[1 - aft], 1 - aft, rel(h0, T.P, reach + 0.03 + 0.06 * c.pull, aft ? -0.13 : 0.13, 0.17 + 0.1 * out - 0.05 * c.pull), 0.9, 0, -0.3, 0, 0, 1, 16);
    T.anchor.set(s * 0.2, F, z);
  },
  // no wind: she has no engine, so the sailor kneels to one side and paddles, half a dozen strokes in ten seconds
  paddle(T, p, z, c) {
    const s = p.side, x = s * 0.34, a = c.stroke, reach = Math.cos(a), lift = Math.max(0, Math.sin(a)), k = s > 0 ? 1 : 0;   // k: the hand near the blade
    T.yaw = 0; axes(0); T.sit = true; T.knee = 0.3; T.pitch = 0.32 + 0.16 * reach; T.twist = s * 0.2 * reach;
    T.P.set(x, SEAT.y - 0.03, z - 0.02);
    feetAt(T, h1.set(s * 0.16, SEAT.floor, z - 0.34), 0, 0.1);
    hand(T.hands[k], k, h0.set(s * 0.66, SEAT.y + 0.12 + 0.16 * lift, z - 0.26 - 0.2 * reach), 0.2, 0, -0.6, 0.6, s * 0.6, 0, 20);
    hand(T.hands[1 - k], 1 - k, h0.set(s * (0.56 - 0.1 * lift), SEAT.y + 0.5 + 0.1 * lift, z - 0.3 - 0.06 * reach), 0.6, s * 0.6, 0, 0, 0, 1, 20);
    T.anchor.set(s * 0.2, SEAT.floor, z);
  },
  // over she goes: in the water behind the bottom, up on the daggerboard, hands on the gunwale, and lean back
  capsized(T, p, z, c) {
    const s = -c.fell, up = c.up, k0 = clamp(1.6 - Math.abs(up.x) * 1.6, 0, 1);   // s: the side that is in the air
    T.yaw = s > 0 ? PI / 2 : -PI / 2; axes(T.yaw); T.sit = true; T.free = true; T.knee = 0.2; T.pitch = 0.1;
    h1.set(s * 0.03, -0.42, -0.05);                                      // where the feet stand on the board
    T.P.copy(h1).addScaledVector(up, 0.62).y -= 0.22 * (1 - k0);
    for (let k = 0; k < 2; k++) { const d = (k ? 1 : -1) * -s * 0.09; T.feet[k].copy(h1).z += d; T.footYaw[k] = T.yaw; hand(T.hands[k], k, h0.set(s * 0.53, 0.28, h1.z + 1.6 * d), 0, 0, 1, s, 0, 0, 14); }
    T.anchor.set(0, SEAT.floor, z);
  },
  // two hands on the winch handle, feet apart, weight over it
  grind(T, p, z, c) {
    const s = p.wside, w = DECK.winches[p.winch], x = END ? w[0] - 0.55 : DECK.well(w[2]) - 0.36;
    T.yaw = -s * PI / 2; axes(T.yaw); T.stance = 0.6;
    T.anchor.set(s * (END ? x : x - 0.14 - KNEE), floorAt(s * (x - 0.3), w[2]), w[2]);
    const reach = w[1] - T.anchor.y;   // how high the winch is above his feet
    T.P.set(s * (x - 0.02), T.anchor.y + 0.8 * p.s, w[2]); T.pitch = clamp(1.45 - reach * 0.95, 0.35, 1.15); T.knee = 0.25;
    winchFeet(T, s, x, w[2], 0.22);
    p.crank += c.dt * 6.5; T.twist = Math.sin(p.crank) * 0.12;
    const cx = Math.cos(p.crank) * 0.2, cz = Math.sin(p.crank) * 0.2;
    for (let k = 0; k < 2; k++) {
      h0.set(s * w[0] + cx, w[1] + 0.11 + k * 0.035, w[2] + cz);
      hand(T.hands[k], k, h0.addScaledVector(fwd, -0.075), 0.9, k ? -0.35 : 0.35, -0.2, 0, 0, 1, 25);
    }
  },
  // hauling on the tail of a sheet at the winch, one hand after the other
  tail(T, p, z, c) {
    const s = p.wside, w = DECK.winches[p.winch], x = END ? w[0] - 0.7 : DECK.well(w[2]) - 0.42;
    T.yaw = -s * PI / 2 + s * 0.25; axes(T.yaw); T.stance = 0.6;
    T.anchor.set(s * (END ? x : x - 0.1 - KNEE), floorAt(s * (x - 0.3), w[2]), w[2]);
    T.P.set(s * (x - 0.04), T.anchor.y + 0.82 * p.s, w[2]); T.knee = 0.2;
    p.crank += c.dt * 4.6;
    T.pitch = 0.45 - 0.12 * Math.abs(Math.sin(p.crank));
    winchFeet(T, s, x, w[2], 0.2);
    for (let k = 0; k < 2; k++) {
      const u = ((p.crank / (2 * PI) + k * 0.5) % 1 + 1) % 1, pull = u < 0.6 ? u / 0.6 : 1 - (u - 0.6) / 0.4, lift = u < 0.6 ? 0 : Math.sin((u - 0.6) / 0.4 * PI) * 0.08;
      h0.set(s * w[0], w[1], w[2]).sub(T.P);   // along the rope: from the winch toward the belly
      h1.copy(T.P).addScaledVector(h0, 0.8 - 0.5 * pull).setY(T.P.y + 0.14 + (w[1] - T.P.y - 0.14) * (0.8 - 0.5 * pull) + lift);
      hand(T.hands[k], k, h1, 0.8, k ? -0.4 : 0.4, -0.3, 0, k ? 1 : -1, 0.3, 20);
    }
  },
  // the mainsheet tail, taken at the traveller from where he sits
  sheet(T, p, z, c) {
    const s = p.side, x = DECK.well(z) - HIP - 0.02;
    T.yaw = s * PI / 2; axes(T.yaw); T.sit = true; T.knee = 0.22;
    T.P.set(s * x, DECK.seat + 0.1, z);
    feetAt(T, h1.set(s * x, DECK.sole, z), 0.47, 0.16, 0.06);
    const tz = END ? z + 0.55 : TWIN ? z + 0.32 : Math.min(DECK.sheet.z, z + 0.42);   // the Hanse's sheet comes aft along the coaming to the winch
    T.twist = -s * 0.55; T.pitch = 0.22; p.crank += c.dt * 4.2;
    for (let k = 0; k < 2; k++) {
      const u = ((p.crank / (2 * PI) + k * 0.5) % 1 + 1) % 1, pull = u < 0.6 ? u / 0.6 : 1 - (u - 0.6) / 0.4;
      h0.set(s * (x - 0.42 + 0.14 * pull), DECK.seat + 0.27 + (u < 0.6 ? 0 : 0.06), tz - 0.2 * pull);
      hand(T.hands[k], k, h0, 0.6, k ? -0.6 : 0.6, -0.35, -0.2, 0, 1, 18);
    }
    T.anchor.set(s * (x - 0.42), DECK.sole, z);
  },
};

// the crew of each boat. idle: where they are with nothing to do; windy: in a blow; work: what the controls ask of them
function roster(mobile) {
  const lane = END ? 0 : HAN ? DECK.fore[0] + 0.2 : DECK.hoodZ + 0.42;   // where they cross over; the Hanse's tables leave a way round ahead of them and one aft
  const helm = { role: 'helm', z: DECK.wheelZ + (END ? 0.42 : 0.4) };
  const winch = (z, idle, windy, i = 0, lz = lane) => ({ role: 'trim', z, idle, windy, winch: i, lane: lz });
  if (OPT) return [{ role: 'helm', z: SEAT.z, lane: SEAT.z, s: 0.8 }];
  if (TILLER) return [{ role: 'helm', z: DECK.wheelZ - 0.12, lane: DECK.wheelZ - 0.4 }];   // he sailed her alone
  if (BOAT === 'maiden' || BOAT === 'australia2') {   // on the winches and in the cockpit, clear of the grinders amidships
    const M = BOAT === 'maiden', [f, a] = M ? [1.5, 4.85] : [0.2, 3.5], list = [helm, winch(DECK.winches[0][2] - 0.2, 'bench', 'coam', 0, f)];   // f, a: they cross over at the front and at the back of the benches
    return mobile ? list : [...list, winch(DECK.winches[1][2] - 0.2, 'bench', 'coam', 1, a), { role: 'main', z: M ? 4.95 : 4, idle: 'bench', windy: 'coam', lane: a },
      ...(M ? [-1.2, -0.3, 0.6].map((z) => ({ role: 'rail', z, idle: 'rail', windy: 'rail', lane: 0.9 })) : [0.35, 2.1].map((z) => ({ role: 'hand', z, idle: 'bench', windy: 'coam', lane: f })))];
  }
  if (BLU) {   // her bulwarks keep them off the rail: they stand to windward, clear of the hatches
    const st = (role, z, lane, x0, yaw0, i) => ({ role, z, idle: 'stand', windy: 'stand', lane, x0, yaw0, winch: i });
    const list = [helm, st('trim', 4.7, 4.2, 2.7, 0.4, 0)];
    return mobile ? list : [...list, st('trim', 8.9, 8.7, 2.6, 0.2, 1), { role: 'main', z: 16, idle: 'bench', windy: 'bench', lane: 15.5 },
      st('hand', 0.4, 0.6, 2.9, 0.9), st('hand', -3.4, -5, 2.6, 0.1), st('hand', -5.9, -5, 2.5, -0.5), st('bow', -11.7, -11.6, 1.7, 0)];
  }
  if (RACE) {   // the hands on the winches sit in the cockpit, the rest hang on the windward rail; those walk round ahead of the hatches
    const list = [helm, winch(DECK.winches[0][2] - 0.2, 'bench', 'coam', 0, 4.9)];
    return mobile ? list : [...list, winch(DECK.winches[1][2] - 0.2, 'bench', 'coam', 1, 10.6), { role: 'main', z: 7.9, idle: 'bench', windy: 'coam', lane: 10.6 },
      ...[2.1, 3.2, 4.1, 5, 5.9].map((z) => ({ role: 'rail', z, idle: 'rail', windy: 'rail', lane: 2.5 })), { role: 'bow', z: -10.6, idle: 'stand', windy: 'stand', lane: -10.6, x0: 0.6 }];
  }
  if (!END) {
    const windy = HAN ? 'bench' : 'coam';   // the Hanse's coaming is too high above her cockpit to perch on
    const list = [helm, winch(DECK.winches[0][2] - (HAN ? 0.15 : 0.2), 'bench', windy)];
    if (mobile) return list;
    list.push({ role: 'main', z: HAN ? 5.18 : 2.6, idle: 'bench', windy, lane: HAN ? 5.42 : lane });   // clear of whoever works the winch
    if (HAN) list.push({ role: 'mate', z: DECK.fore[0], idle: 'fore', windy: 'fore', lane });
    return list;
  }
  if (mobile) return [helm, winch(7.6, 'rail', 'rail', 0, 4.3)];
  return [helm, winch(7.6, 'rail', 'rail', 0, 4.3), winch(9.7, 'rail', 'rail', 1, 8.7),   // on deck: her winch and lane are forward of the cockpit
    { role: 'main', z: 12.4, idle: 'bench', windy: 'bench', lane: 11.8 },
    ...[[-2.5, -1.5], [-0.4, -1.5], [1.9, 3.7], [4.0, 3.7]].map(([z, lz]) => ({ role: 'rail', z, idle: 'rail', windy: 'rail', lane: lz })),
    { role: 'bow', z: -11.6, idle: 'stand', windy: 'stand', lane: -11.6, x0: 0.85 }];
}

export function createCrew(yacht, { mobile = false, mark, peers, idle } = {}) {
  const people = roster(mobile).map((r, i) => person(i, { ...r, z0: r.z, crank: i, wside: 1, T: target(), next: target() }));
  const dressed = (storm) => { const geos = people.map((p, i) => {
    const g = sailorGeometry(lookFor(i, BOAT, storm), mobile || MANY ? 0.5 : 1), si = g.attributes.skinIndex;
    for (let k = 0; k < si.array.length; k++) si.array[k] += i * NB;
    return g;
  });
  const geo = mergeGeometries(geos);
  for (const g of geos) g.dispose();
  return geo; }, plain = dressed(false), suits = dressed(true);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.9 });
  const mesh = new THREE.SkinnedMesh(plain, mat); mesh.name = 'crew'; mesh.frustumCulled = false; mesh.userData.thinWater = false;
  const bones = [], inverses = [];
  for (const p of people) { p.J = REST.map((r) => { const b = new THREE.Bone(); mesh.add(b); bones.push(b); inverses.push(new THREE.Matrix4().makeTranslation(-r.x, -r.y, -r.z)); return b; }); }
  mesh.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4());
  if (MANY) mesh.layers.set(3);   // nine of them over a tall topside: out of the water reflection (main.js layer 3)
  yacht.group.add(mesh);

  const c = { dt: 0, wheel: 0, tiller: 0, fast: false, cant: 0, pull: 0, stroke: 0, fell: 1, up: V(0, 1, 0) }, held = { aft: V(), fore: V() };
  const gUp = V(), qi = new THREE.Quaternion(), camL = V(), look = V();
  let side = 1, sideT = 0, strong = false, storm = false, calm = 0, crosser = null, prevTheta = 0, dTheta = 0, acc = 0, odd = false, lastWheel = 0;
  const last = { sheet: null, reef: 0, furl: 0, car: 0, spin: false }, W = { grind: 0, tail: 0, sheet: 0, lee: true };

  function chooseLook(p) {
    const r = Math.random(), m = r < 0.6 ? null : mark?.(), list = r < 0.72 ? null : peers?.();
    if (p.role === 'helm' ? r < 0.45 : r < 0.3) p.look.set(0, 2, -40);
    else if (r < 0.6) { const th = yacht.sails.main.theta; p.look.set(Math.sin(th) * 2, DECK.boomY + (MANY ? 14 : 4), DECK.mastZ + (p.role === 'helm' ? 0 : 1)); }
    else if (r < 0.72 && m) yacht.group.worldToLocal(p.look.set(m.x, 1, m.z));
    else if (list?.length) { const q = list[(Math.random() * list.length) | 0]; yacht.group.worldToLocal(p.look.set(q.x, 2, q.z)); }
    else p.look.set((Math.random() < 0.5 ? -1 : 1) * 30, 0, p.P.z - 25 * Math.random() + 8);
    p.lookT = 1.6 + Math.random() * 3.5;
  }

  function step(dt, t, controls, camera, helmView) {
    const T = yacht.telemetry, th = yacht.sails.main.theta, heel = T.heel || 0;
    c.dt = dt;
    c.tiller = yacht.wheels[0]?.rotation.y; const wheel = yacht.wheels[0]?.rotation.z ?? 0; c.fast = Math.abs(wheel - lastWheel) > 2 * dt; lastWheel = c.wheel = wheel;
    // which side is to windward: opposite the boom; the apparent wind decides when it hangs amidships
    const want = Math.abs(th) > 0.04 ? (th > 0 ? -1 : 1) : Math.abs(T.awa || 0) > 0.15 ? Math.sign(T.awa) : side;
    sideT = want === side ? 0 : sideT + dt;
    if (sideT > 0.35) { side = want; sideT = 0; for (const p of people) p.sideAt = t + (p.role === 'helm' ? 1.1 : 0.25 + p.i * 0.22); }
    const rest = idle?.() || false, lean = Math.abs(heel), air = T.tws || 0;
    strong = !rest && (strong ? lean > 0.12 && air > 5 : lean > 0.19 && air > 6.5);
    // storm suits on at 22 kn, when the panel says 'Strong breeze'; back to normal clothes once it has blown under 17 kn for 20 s in all
    if (air > 11.3) { storm = true; calm = 0; } else if (air < 8.7 && (calm += dt) > 20) storm = false;
    mesh.geometry = storm ? suits : plain;
    // what the hands on the lines are asked to do
    if (last.sheet === null) Object.assign(last, { sheet: controls.sheet, reef: controls.mainReef, furl: controls.jibFurl, car: controls.jibCar, spin: !!controls.spinnaker });
    const ds = controls.sheet - last.sheet;
    // sheets are worked on the loaded (leeward) winch, reef and furling lines from to windward
    if (ds < -0.002) { W.grind = W.sheet = 2.2; W.tail = 0; W.lee = true; } else if (ds > 0.002) { W.tail = W.sheet = 1.8; W.grind = 0; W.lee = true; }
    if (controls.mainReef !== last.reef) { W.grind = 4.5; W.lee = false; }
    if (Math.abs(controls.jibFurl - last.furl) > 0.002 || Math.abs(controls.jibCar - last.car) > 0.004) { W.tail = 2.2; W.lee = false; }
    if (!!controls.spinnaker !== last.spin) { W.grind = 6; W.sheet = 5; W.lee = true; }
    Object.assign(last, { sheet: controls.sheet, reef: controls.mainReef, furl: controls.jibFurl, car: controls.jibCar, spin: !!controls.spinnaker });
    W.grind -= dt; W.tail -= dt; W.sheet -= dt;

    gUp.set(0, 1, 0).applyQuaternion(qi.copy(yacht.group.quaternion).invert());   // true up, in the boat's frame
    if (OPT) { c.cant = yacht.cant; c.pull += ((W.sheet > 0 ? Math.sin(t * 7) : 0) - c.pull) * ease(10, dt); c.stroke = yacht.eng.ang; c.up.copy(gUp); if (Math.abs(gUp.x) > 0.3) c.fell = -Math.sign(gUp.x); }
    dTheta += ((th - prevTheta) / Math.max(dt, 1e-3) - dTheta) * ease(12, dt); prevTheta = th;
    if (camera) yacht.group.worldToLocal(camL.copy(camera.position));

    for (const p of people) {
      if (p.fresh) { p.side = side; if (p.role === 'mate') p.sideAt = 0; }
      else if (p.side !== side && t >= p.sideAt) p.side = side;
      p.sw = p.fresh ? p.side : p.sw + clamp(p.side - p.sw, -4 * dt, 4 * dt);   // his arc on the rim slides round with him, over half a second
      // ---- the job
      let kind, z = p.z0;
      if (OPT) kind = gUp.y < (p.spot === 'capsized' ? 0.6 : 0.3) ? 'capsized' : yacht.eng.on ? 'paddle' : 'dinghy';
      else if (p.role === 'helm') kind = TILLER ? 'tiller' : 'helm';
      else {
        kind = strong ? p.windy : p.idle;
        if (p.role === 'trim' && (W.grind > 0 || W.tail > 0)) {
          const k = W.grind > 0 ? 'grind' : 'tail';
          p.work += dt;
          if (p.work > 0.3) { kind = k; z = DECK.winches[p.winch][2]; }
        } else p.work = 0;
        if (p.role === 'main' && W.sheet > 0) kind = 'sheet';
      }
      p.wside = (kind === 'grind' || kind === 'tail') && W.lee ? -p.side : p.side;
      // in light air the second hand sits across from the others
      const flip = (p.role === 'mate' || (!TWIN && !END && p.role === 'main')) && !strong && lean < 0.07 && (kind === 'bench' || kind === 'fore');
      if (flip) p.side = -p.side;
      const N = p.next; N.sit = N.free = false; N.stance = 0; N.pitch = N.twist = N.tip = 0; N.hi = 0.08; N.knee = 0.12;
      STATION[kind](N, p, z, c);
      if (flip) p.side = -p.side;

      // ---- getting there
      if (p.fresh) { copyTarget(p, N); p.anchor.copy(N.anchor); p.root.copy(N.anchor); p.spot = kind; }
      const far = Math.hypot(N.anchor.x - p.anchor.x, N.anchor.z - p.anchor.z);
      if (p.phase === 'at') {
        const steps = p.role === 'helm' && !TILLER && !OPT, crossing = N.anchor.x * p.anchor.x < 0 && !steps;   // one at a time; a racer's many go in file
        if (far > 0.22 && !steps && (!crossing || RACE || !crosser || crosser === p)) {
          if (crossing) crosser = p;
          p.path.length = 0; p.root.copy(p.anchor);
          if (crossing || Math.abs(N.anchor.z - p.anchor.z) > 0.9) { const f = END ? 0.75 : TWIN ? 1 : 0; p.path.push(V(p.anchor.x * f, 0, p.lane), V(N.anchor.x * f, 0, p.lane)); }
          p.path.push(V());   // the last point follows the station
          p.phase = p.T.sit ? 'rise' : 'walk'; p.phaseT = 0;
        } else if (far <= 0.22 || steps) {
          // the helmsman just side-steps along behind the wheel; small changes of seat need no walk either
          if (steps) {
            const v = (END ? 0.9 : TWIN ? 1.3 : 0.65) * dt, dx = N.anchor.x - p.anchor.x;
            // twin wheels: between them he holds neither, arms by his sides, rather than reaching for the far one
            if (DECK.wheelX.length > 1 && Math.abs(dx) > 0.3) for (let k = 0; k < 2; k++) { h0.set(p.anchor.x + (k ? 0.24 : -0.24), N.P.y + 0.02, N.P.z - 0.08); hand(N.hands[k], k, h0, 0.3, 0, -1, -0.3, k ? 1 : -1, 0); }
            if (Math.abs(dx) > v) { const x = p.anchor.x + Math.sign(dx) * v; p.anchor.set(x, floorAt(x, N.anchor.z), N.anchor.z); const off = x - N.anchor.x; N.P.x += off; for (const f of N.feet) f.x += off; }
            else p.anchor.copy(N.anchor);
          } else p.anchor.copy(N.anchor);
          copyTarget(p, N); p.spot = kind;
        }   // else: waiting his turn to cross, holding what he had
      }
      if (p.phase !== 'at') {
        const tg = p.T;
        p.phaseT += dt;
        p.path[p.path.length - 1].copy(N.anchor);
        const next = p.path[0];
        let dx = next.x - p.root.x, dz = next.z - p.root.z, d = Math.hypot(dx, dz);
        const speed = p.phase === 'rise' ? 0 : MANY ? 1.15 : 0.75;
        if (p.phase === 'rise' && p.phaseT > 0.5) p.phase = 'walk';
        if (p.phase === 'walk') {
          const m = Math.min(d, speed * dt);
          if (d > 1e-4) { p.root.x += dx / d * m; p.root.z += dz / d * m; }
          if (d - m < 0.02) { p.path.shift(); if (!p.path.length) { p.phase = 'at'; p.anchor.copy(N.anchor); if (crosser === p) crosser = null; copyTarget(p, N); p.spot = kind; } }
        }
        if (p.phase !== 'at') {
          p.root.y = floorAt(p.root.x, p.root.z);
          if (d > 0.08) tg.yaw = yawTo(dx, dz);
          axes(tg.yaw);
          // stooped, hands free and a little forward: nobody walks a cockpit upright
          tg.sit = false; tg.stance = 0.8; tg.P.set(p.root.x, p.root.y + (END ? 0.86 : OPT ? 0.4 : 0.78) * p.s, p.root.z); tg.pitch = END ? 0.3 : OPT ? 1 : 0.45; tg.twist = 0; tg.knee = 0.12; tg.hi = 0.09; tg.tip = 0;
          const lead = speed * 0.2 / Math.max(d, 1e-3);
          if (p.phase === 'walk') { h1.set(p.root.x + dx * lead, p.root.y, p.root.z + dz * lead); feetAt(tg, h1, 0, 0.11); }
          for (let k = 0; k < 2; k++) { const sd = k ? 1 : -1; hand(tg.hands[k], k, rel(h0, tg.P, 0.22 + 0.07 * sd * Math.sin(p.phaseT * 6), sd * 0.27, 0.02), 0.6, 0, -0.8, -0.2, sd, 0); }
        }
      }
      move(p, t, dt, rest, heel, th);
      // ---- on screen?
      const gone = helmView && (p.role === 'helm' || camL.distanceTo(p.J[4].position) < 1.0);
      for (let i = 0; i < NB; i++) p.J[i].scale.setScalar(gone ? 0 : p.s * (i === 4 ? headK(p.s) : 1));   // a child's head is large for the body
      const h = p.J[17];
      if (p.spot === 'grind' && p.phase === 'at') { const w = DECK.winches[p.winch]; h.position.set(p.wside * w[0], w[1], w[2]); h.quaternion.setFromAxisAngle(UP, -p.crank); }
      else h.scale.setScalar(0);
      p.fresh = false;
      if (OPT) {   // what the hands hold
        const near = (p.spot === 'paddle') === p.side > 0 ? 1 : 0, at = (k, o) => o.copy(p.J[7 + k * 3].position).addScaledVector(p.hands[k].dir, 0.07);
        at(near, held.aft); at(1 - near, held.fore); setHands(yacht.pram, held, yacht.rudderAngle, p.spot === 'paddle', p.spot === 'capsized');
      }
    }
  }

  function copyTarget(p, N) {
    const T = p.T;
    T.P.copy(N.P); T.yaw = N.yaw; T.pitch = N.pitch; T.twist = N.twist; T.knee = N.knee; T.tip = N.tip; T.hi = N.hi; T.sit = N.sit; T.free = N.free; T.stance = N.stance; T.anchor.copy(N.anchor);
    for (let k = 0; k < 2; k++) {
      T.feet[k].copy(N.feet[k]); T.footYaw[k] = N.footYaw[k];
      const a = T.hands[k], b = N.hands[k]; a.pos.copy(b.pos); a.dir.copy(b.dir); a.back.copy(b.back); a.pole.copy(b.pole); a.rate = b.rate;
    }
  }

  // ease the body toward what the station asks, then add balance, ducking, breathing and the eyes
  function move(p, t, dt, rest, heel, th) {
    const T = p.T, fresh = p.fresh, k = fresh ? 1 : ease(p.phase === 'walk' ? 9 : 4.5, dt);
    // balance: the trunk goes for true vertical a moment after the deck has moved (a soft spring)
    const w = 4 + (p.i % 3) * 0.6;
    p.vlx += ((gUp.x - p.lx) * w * w - 1.7 * w * p.vlx) * dt; p.vlz += ((gUp.z - p.lz) * w * w - 1.7 * w * p.vlz) * dt;
    if (fresh) { p.lx = gUp.x; p.lz = gUp.z; p.vlx = p.vlz = 0; }
    p.lx += p.vlx * dt; p.lz += p.vlz * dt;
    const keep = T.sit ? 0.55 : 0.8, lx = clamp(p.lx * keep, -0.4, 0.4), lz = clamp(p.lz * keep, -0.2, 0.2);
    if (T.free) p.up.lerp(gUp, ease(6, dt)); else p.up.set(lx, 1, lz);

    // the boom: if the head would be where it is, or is about to be, get down
    const top = T.P.y + 0.86 * p.s, bottom = DECK.boomY - DECK.boomR - 0.04;
    let need = 0;
    if (top > bottom && !T.free) {   // the boom where it is nearest to him, anywhere between here and where it will be
      const a = boomSweep(Math.atan2(T.P.x, T.P.z - DECK.mastZ), th, th + clamp(dTheta * 0.7, -1.8, 1.8)), sx = Math.sin(a), sz = Math.cos(a);
      const u = clamp(T.P.x * sx + (T.P.z - DECK.mastZ) * sz, 0, DECK.boomLen), d = Math.hypot(T.P.x - sx * u, T.P.z - DECK.mastZ - sz * u);
      need = clamp((top - bottom) / 0.45, 0, 1) * clamp((0.66 - d) / 0.25, 0, 1);
    }
    p.duck += (need - p.duck) * (fresh ? 1 : ease(need > p.duck ? 9 : 3, dt));

    a0.copy(T.P);
    if (T.stance) {   // standing: hips over the uphill side, knees soft, the weight slowly shifting from foot to foot
      a0.x += p.lx * 0.3 * T.stance; a0.z += p.lz * 0.15;
      a0.y -= Math.abs(p.lx) * 0.1;
      a0.x += Math.sin(t * 0.43 + p.i * 2.1) * 0.022 * (rest ? 1.6 : 1) * Math.cos(T.yaw); a0.z -= Math.sin(t * 0.43 + p.i * 2.1) * 0.022 * Math.sin(T.yaw);
    }
    p.P.y += p.sunk || 0;
    p.P.lerp(a0, k);
    p.yaw += wrap(T.yaw - p.yaw) * (fresh ? 1 : ease(6, dt));
    p.pitch += (T.pitch + p.duck * 0.85 - p.pitch) * (fresh ? 1 : ease(7, dt));
    p.twist += (T.twist - p.twist) * k;
    p.knee += (T.knee - p.knee) * k;
    p.breath = Math.sin(t * 1.55 + p.i * 1.9) * 0.014;

    for (let n = 0; n < 2; n++) {
      const f = p.feet[n], g = T.feet[n], side = n ? 1 : -1;
      let gx = g.x, gz = g.z;
      if (T.stance) { gx += side * Math.abs(p.lx) * 0.16 * Math.cos(T.yaw); gz -= side * Math.abs(p.lx) * 0.16 * Math.sin(T.yaw); }   // wider stance as she heels
      if (fresh) { f.x = gx; f.y = g.y; f.z = gz; f.k = 1; f.lift = 0; }
      if (f.k >= 1) f.hi = Math.max(T.hi, Math.abs(f.y - g.y) > 0.15 ? 0.4 : 0);   // decided as he lifts it: changing in the air would snap the foot
      stepFoot(f, gx, g.y, gz, p.feet[1 - n].k >= 1, dt, f.hi > 0.2 ? 0.5 : p.phase === 'walk' ? 0.24 : 0.3, p.phase === 'walk' ? 0.09 : 0.13);
      if (f.k < 1 || fresh) f.yaw += wrap(T.footYaw[n] - f.yaw) * (fresh ? 1 : ease(14, dt));
      f.tip += (T.tip - f.tip) * k;
    }
    for (let n = 0; n < 2; n++) {
      const h = p.hands[n], g = T.hands[n];
      a1.copy(g.pos); if (p.duck > 0.01 && !T.sit && p.role !== 'helm') a1.y -= p.duck * 0.25;
      // never faster than 4 m/s; 6 for the helmsman, whose hands must keep up with the rim
      const m = fresh ? 1 : Math.min(ease(g.rate, dt), (p.role === 'helm' ? 6 : 4) * dt / (h.pos.distanceTo(a1) || 1));
      h.pos.lerp(a1, m); h.dir.lerp(g.dir, m); h.back.lerp(g.back, m); h.pole.lerp(g.pole, m);
    }

    // eyes: the helmsman looks into a turn, everyone else now and then picks something to watch
    p.lookT -= dt;
    if (p.lookT <= 0 || fresh) chooseLook(p);
    look.copy(p.look);
    const rud = yacht.rudderAngle || 0;
    if (p.role === 'helm' && Math.abs(rud) > 0.14) look.set(Math.sign(rud) * 12, 1.5, p.P.z - 20);
    if (p.spot === 'grind' || p.spot === 'tail') { if (p.lookT > 1.2) look.copy(p.hands[0].pos); }
    const dx = look.x - p.P.x, dz = look.z - p.P.z;
    let hy = wrap(yawTo(dx, dz) - p.yaw - p.twist);
    if (Math.abs(hy) > 2.3) hy = 0;   // behind him: not worth the neck
    hy = p.phase === 'walk' ? 0 : clamp(hy, -1.15, 1.15);
    const hp = clamp(Math.atan2(look.y - p.P.y - 0.65, Math.hypot(dx, dz)), -0.45, 0.5);
    p.headYaw += (hy - p.headYaw) * (fresh ? 1 : ease(4, dt));
    p.headPitch += (hp - p.duck * 0.2 - p.headPitch) * (fresh ? 1 : ease(4, dt));
    p.swing = 3 * dt; p.sunk = p.duck * (T.sit ? 0.06 : 0.3); p.P.y -= p.sunk;   // the duck comes on top, not through the easing above
    pose(p, p.J);
  }

  return {
    mesh, people, get storm() { return storm; },
    update(dt, t, controls, camera, helmView) {
      if (!mesh.visible) return;
      acc += dt;
      if (mobile && (odd = !odd) && !people[0].fresh) return;   // phones: every other frame
      step(Math.min(acc, 0.1), t, controls, camera, helmView); acc = 0;
    },
    reset() { crosser = null; for (const p of people) { p.fresh = true; p.phase = 'at'; p.duck = p.sunk = 0; } },
  };
}

// ---------------------------------------------------------------------------- other players' boats: two figures, posed once
// spec (model frame of remote.js): floor (cockpit sole), seat, well (half width), sitZ, wheelY, wheelZ, R
export function crewStatic({ id, floor, seat, well, sitZ, wheelX = 0, wheelY, wheelZ, R, one, tiller, storm }) {   // wheelX: twin wheels, he stands behind the starboard one; one: nobody but him; tiller: he sits and steers with that, its end amidships at wheelY, wheelZ
  const out = [];
  if (id === 'optimist') {   // one child, half hiked out; the hands [after, fore] go with the figure, they hold the tiller and the sheet
    const p = person(0, { mids: null, s: 0.8, side: 1 }), J = REST.map(() => ({ position: V(), quaternion: new THREE.Quaternion() })), T = target();
    STATION.dinghy(T, p, SEAT.z, { cant: 0.4, pull: 0 }); p.P.copy(T.P); p.yaw = T.yaw; p.pitch = T.pitch; p.headYaw = -1; p.hands = T.hands;
    p.feet.forEach((f, k) => Object.assign(f, { x: T.feet[k].x, y: T.feet[k].y, z: T.feet[k].z, yaw: T.footYaw[k] }));
    pose(p, J); const g = sailorGeometry(lookFor(0, id, storm), 0.5); bake(g, J, p.s); g.computeBoundingSphere(); g.userData.hands = p.hands.map((h) => h.pos.clone().addScaledVector(h.dir.normalize(), 0.07)); return g;
  }
  for (let i = 0; i < (one ? 1 : 2); i++) {
    const p = person(i, { mids: null }), J = REST.map(() => ({ position: V(), quaternion: new THREE.Quaternion() }));
    if (i === 0 && !tiller) {   // helmsman, starboard of the wheel
      const x = wheelX || Math.min(R * 0.8, well - 0.2), z = wheelZ + 0.4;
      axes(0); p.P.set(x, floor + 0.9, z); p.pitch = 0.08;
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1, a = wheelX ? PI / 2 - side * 0.5 : k ? 0.6 : 1.75, f = p.feet[k], h = p.hands[k];
        f.x = x + side * 0.19; f.y = floor; f.z = z + side * 0.04;
        h.pos.set(wheelX + Math.cos(a) * R, wheelY + Math.sin(a) * R, wheelZ + 0.085); h.dir.set(-Math.cos(a) * 0.35, -Math.sin(a) * 0.35, -1); h.back.set(Math.cos(a), Math.sin(a), 0.25); h.pole.set(side * 0.55, -0.8, 0.5);
      }
    } else {   // one sitting to windward
      const x = well - 0.2;
      p.yaw = PI / 2; axes(p.yaw); p.P.set(x, seat + 0.1, sitZ); p.pitch = 0.1; p.headYaw = -1; p.knee = 0.22;
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1, f = p.feet[k]; rel(h0, p.P, 0.47, side * 0.15, 0); f.x = h0.x; f.y = floor; f.z = h0.z; f.yaw = p.yaw;
        rel(h1, p.P, 0.26, side * 0.11, 0.09);
        const h = p.hands[k]; if (tiller && !k) h1.set(0.02, wheelY + 0.03, wheelZ + 0.05); h.pos.copy(h1); h.dir.copy(fwd).setY(-0.5); h.back.set(0, 1, 0); h.pole.set(0, -0.6, 0).addScaledVector(fwd, -0.55).addScaledVector(rgt, side * 0.75);
      }
    }
    pose(p, J);
    const g = sailorGeometry(lookFor(i, id, storm), 0.5);
    bake(g, J, p.s);
    out.push(g);
  }
  const g = mergeGeometries(out); g.computeBoundingSphere();
  return g;
}
// One figure posed once, for whoever needs people elsewhere (committee.js). at: the floor under them; sit: seat height above it;
// hands [left, right]: [place, fingers, back of the hand], each [forward, right, up], the place measured from the floor point.
export function figure(i, { at, yaw = 0, sit = 0, pitch = 0, headYaw = 0, headPitch = 0, hands, look, storm, detail = 1 }) {
  const p = person(i, { mids: null, yaw, pitch, headYaw, headPitch, knee: sit ? 0.22 : 0.12 }), J = REST.map(() => ({ position: V(), quaternion: new THREE.Quaternion() })), from = V(...at);
  axes(yaw); p.P.set(at[0], at[1] + (sit ? sit + 0.1 : 0.925 * p.s), at[2]);
  for (let k = 0; k < 2; k++) {
    const side = k ? 1 : -1, f = p.feet[k]; rel(h0, from, sit ? 0.47 : side * 0.07, side * (sit ? 0.15 : 0.14), 0); f.x = h0.x; f.y = at[1]; f.z = h0.z; f.yaw = yaw - side * 0.12;
    hand(p.hands[k], k, rel(h1, from, ...hands[k][0]), ...hands[k][1], ...hands[k][2]);
  }
  pose(p, J);
  const g = sailorGeometry({ ...lookFor(i), ...look, ...(storm && SUIT) }, detail); bake(g, J, p.s);
  return g;
}
// apply the skinning once, on the CPU; the winch handle goes
function bake(g, J, s) {
  const P = g.attributes.position, N = g.attributes.normal, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, v = V(), n = V(), pt = V(), sum = V(), nsum = V();
  for (let i = 0; i < P.count; i++) {
    sum.set(0, 0, 0); nsum.set(0, 0, 0);
    for (let k = 0; k < 2; k++) {
      const w = SW.array[i * 4 + k], b = SI.array[i * 4 + k]; if (!w) continue;
      v.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i);
      if (b === 17) pt.copy(J[0].position);
      else pt.copy(v).sub(REST[b]).multiplyScalar(b === 4 ? s * headK(s) : s).applyQuaternion(J[b].quaternion).add(J[b].position);
      sum.addScaledVector(pt, w); nsum.addScaledVector(n.applyQuaternion(J[b].quaternion), w);
    }
    P.setXYZ(i, sum.x, sum.y, sum.z); nsum.normalize(); N.setXYZ(i, nsum.x, nsum.y, nsum.z);
  }
  g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
}
