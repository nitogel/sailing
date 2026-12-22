// harbourpaths.js - pure paths for harbour.js (no three, runs in node): small boats' closed routes and the walkers' lanes.
// Everything is a function of shared time (seconds), so every player sees the same boats and people in the same place
// (except that a small boat gives way to the local player: see giveWay).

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

// ---------------------------------------------------------------- giving way
// A boat leaves its timetable for the local player only: an offset (ox, oz) from the route and a delay (lag).
// In open water it looks HORIZON seconds ahead and settles on a plan (side, speed), which it reviews every THINK seconds and
// drops only for a clearly better one. It eases over at no more than LATERAL m/s, turning no faster than TURN; if you are on
// much the same course it would rather slow down and pass astern than run alongside. In the harbour lanes there is no room to go round: it waits (40 s at most, then passes through).
const HORIZON = 30, LATERAL = 1.5, RATES = [1, 0.65, 0.35], THINK = 0.5, TURN = 0.38;   // TURN: rad/s, 22 deg/s
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (x, m) => Math.max(-m, Math.min(m, x));
const ease = (k, dt) => 1 - Math.exp(-k * dt);
export const giveWayState = () => ({ ox: 0, oz: 0, vx: 0, vz: 0, lag: 0, rate: 1, side: 0, bend: 0, turn: 0, think: 0, plan: null, calm: 0, px: NaN, pz: 0, pvx: 0, pvz: 0, x: 0, z: 0, h: 0, o: {}, q: {} });
// s: giveWayState(); me = { x, z, h, loa, beam }; ground(x, z) -> height; inHarbour(x, z). Sets s.x, s.z, s.h and s.o (route point, v = real speed).
export function giveWay(s, route, time, dt, me, width, ground, inHarbour) {
  if (dt > 0) {   // your velocity, from where you were (a jump is a reset, not a speed)
    let vx = (me.x - s.px) / dt, vz = (me.z - s.pz) / dt; if (!(Math.hypot(vx, vz) < 20)) vx = vz = 0;
    s.pvx += (vx - s.pvx) * ease(2, dt); s.pvz += (vz - s.pvz) * ease(2, dt); s.px = me.x; s.pz = me.z;
  }
  const R = me.loa / 2 + 6, here = route.at(time - s.lag, s.o), harbour = inHarbour(here.x, here.z), q = s.q;
  const safe = (x, z) => ground(x, z) < -1.5, top = s.lag > 0.05 ? 1.35 : 1;
  let want = top, tx = 0, tz = 0;
  if (harbour) {   // stop while you lie across the bows
    const ux = Math.sin(me.h), uz = -Math.cos(me.h), half = me.loa / 2, room = width / 2 + me.beam / 2 + 1.5;
    const gap = (x, z) => { const k = Math.max(-half, Math.min(half, (x - me.x) * ux + (z - me.z) * uz)); return Math.hypot(x - me.x - ux * k, z - me.z - uz * k); };   // to your centreline
    const d = gap(here.x, here.z); route.at(time - s.lag + 4, q);
    if (s.lag < 40 && gap(q.x, q.z) < room && gap(q.x, q.z) < d) want = 0;
    s.side = 0; s.plan = null;
  } else if (here.v < 0.05) { tx = s.ox; tz = s.oz; s.side = 0; s.plan = null;   // lying at her stop: she has no way on to steer with, so she stays put and you go round
  } else if (Math.hypot(here.x - me.x, here.z - me.z) < R + HORIZON * 10) {
    s.think -= dt;
    if (s.think <= 0) { s.think = THINK; decide(); }
    if (s.plan) ({ x: tx, z: tz, rate: want } = s.plan);
  } else { s.side = 0; s.plan = null; }

  if (s.lag <= 0.05) want = Math.min(want, 1);   // nothing to catch up (the plans count on it)
  s.rate += (want - s.rate) * ease(1.2, dt); s.lag = Math.max(0, s.lag + (1 - s.rate) * dt);
  const o = route.at(time - s.lag, s.o), turned = s.route === undefined ? 0 : wrap(o.h - s.route); s.route = o.h; o.v *= s.rate;
  // the offset has way on: it gathers and loses speed gently, and never runs onto land (the route itself is safe)
  const dx = tx - s.ox, dz = tz - s.oz, d = Math.hypot(dx, dz), v = Math.min(LATERAL, Math.sqrt(0.6 * d), d) / (d || 1);
  let ax = dx * v - s.vx, az = dz * v - s.vz; const a = Math.hypot(ax, az), most = 0.5 * dt;
  if (a > most) { ax *= most / a; az *= most / a; }
  s.vx += ax; s.vz += az;
  if (!safe(o.x + s.ox + s.vx * dt, o.z + s.oz + s.vz * dt)) { const d = Math.hypot(s.ox, s.oz) || 1, k = Math.min(d, LATERAL * dt) / d; s.ox -= s.ox * k; s.oz -= s.oz * k; s.vx = s.vz = 0; }
  s.ox += s.vx * dt; s.oz += s.vz * dt; s.x = o.x + s.ox; s.z = o.z + s.oz;
  // the bow points where she is really going, and comes round at a boat's pace (with the route's own turns free)
  if (dt > 0) {
    const bend = Math.atan2(s.vx * Math.cos(o.h) + s.vz * Math.sin(o.h), Math.max(o.v, 2));
    s.turn += clamp(clamp((bend - s.bend) * 1.5, TURN) - s.turn, 0.35 * dt);
    const own = turned / dt, rate = clamp(own + s.turn, Math.max(TURN, Math.abs(own)));
    s.bend += (rate - own) * dt;
  }
  s.h = o.h + s.bend;
  return s;

  function decide() {
    // for a side and a speed: how far off the route must it be, can it get there in time, and is that water
    const plan = (side, rate, wait = 0, held) => {   // wait: she holds back that long while easing over
      const sails = wait ? 0 : rate, ramp = (s.rate - sails) / 1.2;   // she does not change speed at once
      const at = (tau) => route.at(time - s.lag + rate * Math.max(0, tau - wait) + ramp * (1 - Math.exp(-1.2 * tau)), q);
      // where the route would bring her too close, and which way is out at the worst of it
      let need = 0, ok = true, first = Infinity, worst = 0, nx = 0, nz = 0; const R1 = R + 2.5, near = [];
      for (let tau = 0; tau <= HORIZON + wait; tau++) {
        at(tau); if (inHarbour(q.x, q.z)) continue;
        const dx = q.x - me.x - s.pvx * tau, dz = q.z - me.z - s.pvz * tau, rx = Math.cos(q.h), rz = Math.sin(q.h);
        const along = dx * rz - dz * rx, across = dx * rx + dz * rz;
        if (Math.abs(along) >= R1) continue;
        const k = Math.sqrt(R1 * R1 - along * along) - side * across; if (k <= 0) continue;
        first = Math.min(first, tau); near.push(q.x, q.z, dx, dz);
        if (k > worst) { worst = k; nx = side * rx; nz = side * rz; }
      }
      // one offset in that direction that clears all of it (the route may bend)
      for (let i = 0; i < near.length; i += 4) {
        const dx = near[i + 2], dz = near[i + 3], b = dx * nx + dz * nz, disc = b * b - dx * dx - dz * dz + R1 * R1;
        if (disc > 0) need = Math.max(need, Math.sqrt(disc) - b);
      }
      const tx = held ? held.x : nx * need, tz = held ? held.z : nz * need;
      for (let i = 0; ok && i < near.length; i += 4) ok = safe(near[i] + nx * need, near[i + 1] + nz * need) && safe(near[i] + nx * need / 2, near[i + 1] + nz * need / 2);
      // then sail it through: easing over at LATERAL from where she is, does she ever come too close?
      let ex = s.ox, ez = s.oz, least = 0;
      for (let tau = 0; ok && tau <= HORIZON + wait; tau++) {
        at(tau);
        const gx = inHarbour(q.x, q.z) ? -ex : tx - ex, gz = inHarbour(q.x, q.z) ? -ez : tz - ez, f = Math.min(1, LATERAL / (Math.hypot(gx, gz) || 1));
        if (tau) { ex += gx * f; ez += gz * f; }
        if (tau < 12 && !safe(q.x + ex, q.z + ez)) ok = false;   // (further on there is time to think again)
        const d = Math.hypot(q.x + ex - me.x - s.pvx * tau, q.z + ez - me.z - s.pvz * tau);
        if (!tau) least = Math.min(R, d - 0.5); else if (d < least) ok = false;   // (already inside: no closer)
      }
      return { need, ok, first, x: tx, z: tz, side, speed: rate, wait, rate: wait ? 0 : rate };
    };
    const under = Math.hypot(s.pvx, s.pvz), alike = under > 0.8 && [0, 12, 24].some((tau) => { const h = route.at(time - s.lag + tau, q).h; return (s.pvx * Math.sin(h) - s.pvz * Math.cos(h)) / under > 0.5; });   // within 60 degrees, now or soon
    const price = (p) => p.need + (alike ? 80 : 60) * Math.max(0, 1 - p.speed) + p.wait * 2;
    const rates = [...top > 1 ? [top] : [], ...RATES, ...alike ? [0.1] : []];   // nearly stopping is only for letting you go ahead
    const best = (side, held) => { let b = null; for (const w of [0, 15, 30]) { for (const r of rates) { const p = plan(side, r, w, held); if (p.ok && (!b || price(p) < price(b))) b = p; } if (b) break; } return b; };
    const either = () => { const l = best(1), r = best(-1); return !l ? r : !r ? l : price(l) <= price(r) ? l : r; };
    // nothing works: slow for where the trouble starts, and back straight away from you if you are too close
    const stuck = (side) => { const dx = s.x - me.x - s.pvx * 4, dz = s.z - me.z - s.pvz * 4, d = Math.hypot(dx, dz) || 1, k = Math.max(0, R + 2 - d) / d;
      return { x: s.ox + dx * k, z: s.oz + dz * k, need: 1, side, speed: 0, wait: 0, rate: Math.max(0, Math.min(1, (plan(side, top).first - 4) / 10)) }; };

    let p;
    const clear = (side) => { const c = plan(side, top); return c.need === 0 && c.ok; };
    if (clear(1) || clear(-1)) {   // the route is clear, and so is the way back to it: go home, once it has stayed clear
      s.calm += THINK;
      if (s.calm < 2 && s.plan) return;
      s.plan = null; if (Math.hypot(s.ox, s.oz) < 0.3) s.side = 0;
      return;
    }
    s.calm = 0;
    if (!s.side) p = either() || stuck(plan(1, top).need <= plan(-1, top).need ? 1 : -1);
    else {
      const was = s.plan; if (was) was.speed = Math.min(was.speed, top);
      const keep = was && plan(s.side, was.speed, Math.max(0, was.wait - THINK), was);   // the offset she is already making for
      p = was && best(s.side, was);   // first: the same offset at another speed, so that she does not weave
      // crawling to hold that offset: is it better to go further out?
      if (p && p.speed < 1) { const f = best(s.side); if (f && price(f) < price(p) && Math.hypot(f.x, f.z) > Math.hypot(was.x, was.z)) p = f; }
      if (keep && keep.ok && (!p || price(p) > price(keep) - 12)) p = keep;   // only a clearly better one
      p ||= best(s.side) || (s.rate < 0.15 && best(-s.side)) || stuck(s.side);   // stopped: may think again
      // the same plan, a slightly different answer: leave the helm alone
    }
    s.side = p.side; s.plan = p;
  }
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
