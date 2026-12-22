// crewpose.js - the pure part of the crew's movement (no three.js, so it runs in node: crewpose.test.mjs).
// Vectors are any {x, y, z} (THREE.Vector3 works).

// two-bone IK: root -> joint (l1) -> end (l2), end as close to target as the lengths allow; the joint bends toward `pole`
export function solve2(root, target, l1, l2, pole, joint, end) {
  let dx = target.x - root.x, dy = target.y - root.y, dz = target.z - root.z, len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) { dx = 0; dy = -1; dz = 0; len = 1; }
  dx /= len; dy /= len; dz /= len;
  const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, len));
  const k = pole.x * dx + pole.y * dy + pole.z * dz;
  let px = pole.x - dx * k, py = pole.y - dy * k, pz = pole.z - dz * k, pl = Math.hypot(px, py, pz);
  if (pl < 1e-6) { px = -dy; py = dx; pz = 0; pl = Math.hypot(px, py); if (pl < 1e-6) { px = 1; py = 0; pl = 1; } }
  const c = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), a = l1 * c, b = l1 * Math.sqrt(1 - c * c) / pl;
  joint.x = root.x + dx * a + px * b; joint.y = root.y + dy * a + py * b; joint.z = root.z + dz * a + pz * b;
  end.x = root.x + dx * d; end.y = root.y + dy * d; end.z = root.z + dz * d;
  return len;
}

const ease = (k) => k * k * (3 - 2 * k);
const step = (from, to, max) => from + Math.min(max, Math.max(-max, to - from));

// Hand over hand on a wheel. h = { g: grip angle in the wheel's own frame, k: 0..1 while re-gripping (1 = holding), from, to }.
// wheel = wheel rotation; [lo, hi] = the arc (boat frame) this hand is comfortable in. Sets h.a (angle of the hand) and h.lift (0..1).
export function handOnWheel(h, wheel, lo, hi, canMove, dt, dur = 0.24, max = Infinity) {   // max: radians the hand may travel this call
  const was = h.a;
  if (h.k >= 1) {
    const a = h.g + wheel;
    if (canMove && (a > hi + 0.08 || a < lo - 0.08)) { h.from = Math.min(hi + 0.25, Math.max(lo - 0.25, a)); h.to = a > hi ? lo + 0.12 : hi - 0.12; h.k = 0; }
    else { h.a = step(was, Math.min(hi + 0.2, Math.max(lo - 0.2, a)), max); h.g = h.a - wheel; h.lift = 0; return h; }   // the other hand is busy: the rim runs through
  }
  h.k = Math.min(1, h.k + dt / dur);
  h.a = step(was, h.from + (h.to - h.from) * ease(h.k), max); h.lift = Math.sin(Math.PI * h.k);
  if (h.k >= 1) h.g = h.a - wheel;
  return h;
}

// The boom swings from angle `from` to `to`: the angle in that sweep nearest to a person standing at angle `at` (all about the mast).
export function boomSweep(at, from, to) {
  return Math.min(Math.max(from, to), Math.max(Math.min(from, to), at));
}

// A planted foot: stays put until it is more than `far` from where it should be and the other foot is down, then steps there.
// f = { x, y, z, k (1 = planted), from: {x,y,z}, lift }
export function stepFoot(f, x, y, z, canStep, dt, dur = 0.28, far = 0.16) {
  if (f.k >= 1) {
    f.lift = 0;
    if (!canStep || Math.hypot(x - f.x, y - f.y, z - f.z) < far) return f;
    f.from.x = f.x; f.from.y = f.y; f.from.z = f.z; f.k = 0;
    const t = f.to ||= {}; t.x = x; t.y = y; t.z = z;
  }
  f.k = Math.min(1, f.k + dt / dur);
  // the landing spot follows the body while the foot is in the air, but only so fast: a station that jumps must not yank the foot
  const e = ease(f.k), t = f.to, dx = x - t.x, dy = y - t.y, dz = z - t.z, m = Math.min(1, 1.5 * dt / (Math.hypot(dx, dy, dz) || 1));
  t.x += dx * m; t.y += dy * m; t.z += dz * m;
  f.x = f.from.x + (t.x - f.from.x) * e; f.y = f.from.y + (t.y - f.from.y) * e; f.z = f.from.z + (t.z - f.from.z) * e;
  f.lift = Math.sin(Math.PI * f.k);
  return f;
}
