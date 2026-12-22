// harbourpaths.js - pure paths for harbour.js (no three, runs in node): small boats' closed routes and the walkers' lanes.
// Everything is a function of shared time (seconds), so every player sees the same boats and people in the same place.

// ---------------------------------------------------------------- boats
// way = [x, z, speed m/s, stop?]; a closed centripetal Catmull-Rom loop. `period` is shared by the boats that use the
// harbour: each rests at its stop for whatever is left of it, so with a third of a period between them they never meet in the channel.
const IN = [[426, -292, 2.4], [427.5, -340, 1.8], [428, -375, 1.5], [428, -420, 1.3], [428.5, -446, 1.1], [426.5, -456, 0.8], [423, -457, 0.8], [421, -449, 1.1], [421, -420, 1.3], [421, -375, 1.5], [419, -340, 1.8], [412, -292, 2.6]];
export const ROUTES = [
  { type: 'pasara', period: 720, shift: 0, way: [...IN, [368, -296, 3], [315, -360, 3], [285, -440, 1.6, 1], [300, -340, 3], [345, -265, 3], [400, -255, 2.8]] },        // out to its fishing spot
  { type: 'taxi', period: 720, shift: 240, way: [...IN.slice(0, 2), [430, -358, 1.2], [436.6, -366, 0.6, 1], [431, -377, 0.8], [422, -368, 1.3], [419, -340, 1.8], [412, -292, 3.5], [380, -230, 6.5], [260, -120, 6.5], [200, -60, 6.5], [290, -40, 6.5], [390, -150, 6], [424, -240, 3.5]] },
  { type: 'tender', period: 720, shift: 480, way: [...IN, [385, -260, 3.2], [320, -250, 3.5], [325, -160, 1.2, 1], [390, -200, 3.5], [424, -250, 3]] },
  { type: 'sailer', period: 560, shift: 90, way: [[330, -140, 2.2], [240, -60, 2.6], [130, -90, 2.6], [110, -180, 2.4], [190, -190, 2.4], [270, -150, 2.2]] },
  { type: 'pasara', period: 640, shift: 300, way: [[480, -215, 2.4], [580, -205, 2.8], [690, -200, 2.8], [770, -170, 1.2, 1], [660, -130, 2.6], [540, -140, 2.6], [470, -175, 2.4]] },   // along the coast past the lighthouse
];
const STOP_V = 0.35;
function seg(p0, p1, p2, p3, u) {   // centripetal Catmull-Rom between p1 and p2
  const k = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-4, t1 = k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3), t = t1 + (t2 - t1) * u;
  const L = (a, b, ta, tb) => [a[0] + (b[0] - a[0]) * (t - ta) / (tb - ta), a[1] + (b[1] - a[1]) * (t - ta) / (tb - ta)];
  const a1 = L(p0, p1, 0, t1), a2 = L(p1, p2, t1, t2), a3 = L(p2, p3, t2, t3);
  return L(L(a1, a2, 0, t2), L(a2, a3, t1, t3), t1, t2);
}
export function buildRoute({ way, period, shift }) {
  const n = way.length, x = [], z = [], v = [], T = [0];
  let stopAt = -1;
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => way[(i + k + n) % n]), m = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1])));
    if (b[3]) stopAt = x.length;
    for (let j = 0; j < m; j++) { const u = j / m, p = seg(a, b, c, d, u); x.push(p[0]); z.push(p[1]);
      const v0 = b[3] ? STOP_V : b[2], v1 = c[3] ? STOP_V : c[2]; v.push(v0 + (v1 - v0) * u); }
  }
  const N = x.length;
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; T.push(T[i] + Math.hypot(x[j] - x[i], z[j] - z[i]) * 2 / (v[i] + v[j])); }
  const travel = T[N], rest = stopAt < 0 ? 0 : period - travel;
  if (rest < 0) throw new Error('route longer than its period: ' + travel);
  const total = travel + rest;
  // out: x, z, h (compass heading), v (m/s; 0 while resting at the stop)
  function at(time, out) {
    let t = (time + shift) % total; if (t < 0) t += total;
    let still = false;
    if (stopAt >= 0 && t > T[stopAt]) { if (t < T[stopAt] + rest) { t = T[stopAt]; still = true; } else t -= rest; }
    let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] > t) hi = m; else lo = m; }
    const i = lo, j = (i + 1) % N, u = (t - T[i]) / (T[i + 1] - T[i] || 1);
    out.x = x[i] + (x[j] - x[i]) * u; out.z = z[i] + (z[j] - z[i]) * u;
    const a = (i - 2 + N) % N, b = (i + 3) % N, c = (i - 3 + N) % N, d = (i + 4) % N;   // heading over a few metres, eased along the segment
    const h0 = Math.atan2(x[b] - x[c], -(z[b] - z[c])), h1 = Math.atan2(x[d] - x[a], -(z[d] - z[a]));
    out.h = h0 + Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)) * u;
    out.v = still ? 0 : v[i] + (v[j] - v[i]) * u;
    return out;
  }
  return { at, travel, rest, total, x, z };
}

// ---------------------------------------------------------------- walkers
// A lane is a long thin loop (down one side, round, back up the other): people keep right and turn round without ever stopping.
// x = centre line, z0..z1, r = half the loop's width, v = everybody's pace on it (same pace, so nobody walks through anybody), n = people.
export const LANES = [
  { x: 443.25, z0: -498, z1: -392, r: 0.6, v: 1.05, n: 11, pairs: true },   // quay side, between the bollards and the benches
  { x: 443.25, z0: -376, z1: -353, r: 0.6, v: 0.95, n: 3, pairs: true },
  { x: 448.6, z0: -498, z1: -389, r: 0.4, v: 1.25, n: 9 },                  // past the lamps
  { x: 448.6, z0: -379, z1: -353, r: 0.4, v: 1.15, n: 3 },
  { x: 452.9, z0: -502, z1: -353, r: 0.35, v: 1.15, n: 11 },                // under the awnings
];
export const laneLength = (l) => 2 * (l.z1 - l.z0 - 2 * l.r) + 2 * Math.PI * l.r;
// position and heading `d` metres round the lane; side = sideways offset to the walker's right (couples)
export function laneAt(l, d, side, out) {
  const S = l.z1 - l.z0 - 2 * l.r, A = Math.PI * l.r, total = 2 * S + 2 * A;
  d %= total; if (d < 0) d += total;
  if (d < S) { out.x = l.x - l.r; out.z = l.z0 + l.r + d; out.h = Math.PI; }                     // south, on the west side
  else if (d < S + A) { const a = (d - S) / l.r; out.x = l.x - Math.cos(a) * l.r; out.z = l.z1 - l.r + Math.sin(a) * l.r; out.h = Math.PI - a; }
  else if (d < 2 * S + A) { out.x = l.x + l.r; out.z = l.z1 - l.r - (d - S - A); out.h = 0; }    // north, on the east side
  else { const a = (d - 2 * S - A) / l.r; out.x = l.x + Math.cos(a) * l.r; out.z = l.z0 + l.r - Math.sin(a) * l.r; out.h = -a; }
  out.x += Math.cos(out.h) * side; out.z += Math.sin(out.h) * side;
  return out;
}
