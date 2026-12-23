// movie.js - movie mode: nobody has touched anything for IDLE seconds, so the camera flies round the yacht, one shot after another, until somebody does.
// Pure, no imports; unit-tested (movie.test.mjs). camera.js feeds it the input and moves the real camera.
//   const movie = createMovie({ loa, busy, blocked });   busy(): not now (a dialog, a race). blocked(x, y, z): metres of land in the way from there to the boat, 0 = clear view
//   movie.touch(): some input, true if it ended the movie.   movie.update(dt, boat { x, z, h, vx, vz }) -> { x, y, z, tx, ty, tz, fov, cut } or null; heights over the sea
export const IDLE = 45;

// s: seconds. az: where the camera is, in degrees off the bow (at random on either side). d, y: distance and height. look: height aimed at, aft: that far behind midships.
// All in boat lengths, from the first value to the second during the shot. fixed: the camera waits at the spot she passes halfway through the shot.
export const SHOTS = [
  { s: 18, fov: 40, az: [165, 45], d: [2.9, 2.4], y: [0.3, 0.6], look: 0.55 },              // the flight round her
  { s: 11, fov: 50, az: [18, 55], d: [1.55, 1.25], y: [0.08, 0.12], look: 0.38 },           // low by the bow, close to the water
  { s: 15, fov: 50, az: [175, 95], d: [1.1, 2.6], y: [0.35, 2.1], look: 0.3 },              // climbing away from the stern
  { s: 12, fov: 48, az: [70, 100], d: [1.3, 1.4], y: [0.1, 0.16], look: 0.36, fixed: true },  // she sails past
  { s: 12, fov: 46, az: [80, 150], d: [0.6, 0.6], y: [2.9, 2.5], look: 0 },                 // from above
  { s: 12, fov: 42, az: [155, 115], d: [0.95, 0.75], y: [0.22, 0.3], look: 0.12, aft: 0.25 },   // the crew at work
  { s: 13, fov: 16, az: [65, 105], d: [7.5, 7.5], y: [0.3, 0.45], look: 0.6 },              // a long lens from far off
];

export function createMovie({ loa, busy, blocked, rnd = Math.random }) {
  let idle = 0, on = false, n = 0, side = 1, t = 0, spot = null;
  const out = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, fov: 0, cut: false };
  function pose(u, b) {
    const S = SHOTS[n], c = spot || b, at = ([p, q]) => (p + (q - p) * u) * loa, aft = (S.aft || 0) * loa;
    const a = c.h + side * at(S.az) / loa * Math.PI / 180, d = at(S.d);
    out.x = c.x + Math.sin(a) * d; out.y = at(S.y); out.z = c.z - Math.cos(a) * d;
    out.tx = b.x - Math.sin(b.h) * aft; out.ty = S.look * loa; out.tz = b.z + Math.cos(b.h) * aft;
    out.fov = S.fov; return out;
  }
  const take = (i, s, b) => { n = i; side = s; t = 0; const T = SHOTS[i].s / 2; spot = SHOTS[i].fixed ? { x: b.x + b.vx * T, z: b.z + b.vz * T, h: b.h } : null; };
  function cut(first, b) {   // the first clear view, starting at a random shot, from either side; the shot just seen only if land hides her from everywhere else
    const N = SHOTS.length, was = first ? N - 1 : n, r = first ? 0 : Math.floor(rnd() * (N - 1)), s0 = rnd() < 0.5 ? -1 : 1;
    let best = Infinity, i1 = 0, s1 = 1;
    for (let k = 0; k < 2 * N && best > 0; k++) {
      const j = k >> 1; take(j < N - 1 ? (was + 1 + (r + j) % (N - 1)) % N : was, k & 1 ? -s0 : s0, b);
      let m = 0; for (const u of [0, 0.5, 1]) { const p = pose(u, b); m = Math.max(m, blocked(p.x, p.y, p.z)); }
      if (m < best) { best = m; i1 = n; s1 = side; }
    }
    take(i1, s1, b);
  }
  return {
    get on() { return on; }, get shot() { return n; },
    touch() { const was = on; idle = 0; on = false; return was; },
    update(dt, b) {
      if (!on && (idle += dt) < IDLE) return null;
      if (busy()) { idle = 0; on = false; return null; }
      t += dt; out.cut = !on || t > SHOTS[n].s || !!spot && Math.hypot(out.x - b.x, out.z - b.z) < 0.5 * loa;   // the last: she has turned towards the waiting camera
      if (out.cut) { cut(!on, b); on = true; }
      return pose(t / SHOTS[n].s, b);
    },
  };
}
