// The weather schedule: a pure function of shared time (and position, for squalls), so every player gets the same sky and the
// same wind with no network messages. weather.js draws it. Units: ms, metres, radians.
const SLOT = 6e5;          // ms: one spell
const BLEND = 1.5e5;       // ms: crossfade from the previous spell
const DAY_MIN = 48;        // real minutes per game day, as daynight.js
const CELL = 2600, SPEED = 6, JIT = 350;   // m between squall cells, m/s they travel, m of scatter
export const SHIFT_MAX = 0.26, GUST_MAX = 0.6;

//                 rain over  fog squall bolt
export const STATES = {
  fair:  [0,   0,    0,    0, 0],
  haze:  [0,   0.1,  0.25, 0, 0],
  fog:   [0,   0.2,  1,    0, 0],
  rain:  [0.7, 0.85, 0.05, 0, 0],
  squall:[0,   0.25, 0,    1, 0],
  storm: [0.8, 1,    0,    1, 1],
};
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function hash(i, j, k) { let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(k | 0, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

export function spell(n) {
  const hour = (((n + 0.5) * SLOT / 6e4) % DAY_MIN) / DAY_MIN * 24, r = hash(n, 7, 1);
  if (hour > 3 && hour < 11) return r < 0.5 ? 'fair' : r < 0.77 ? 'fog' : r < 0.92 ? 'haze' : r < 0.96 ? 'rain' : 'squall';
  return r < 0.81 ? 'fair' : r < 0.89 ? 'rain' : r < 0.96 ? 'squall' : r < 0.99 ? 'storm' : 'haze';
}

// out = [rain, over, fog, squall, bolt] at time ms; `forced` = a state name holds it
export function weatherAt(ms, forced, out = [0, 0, 0, 0, 0]) {
  const n = Math.floor(ms / SLOT), a = STATES[forced || spell(n - 1)], b = STATES[forced || spell(n)], k = ss(0, BLEND, ms - n * SLOT);
  for (let i = 0; i < 5; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}

// Squalls keep to one track whatever wind the players set, or turning it (Q/E) would swing them round the map. They come out of the
// west, as the neverin does on this coast. The functions below take the track as `dir` (compass heading they travel toward).
export const TRACK = 1.2;
// The squall cell of grid square (i, j) in the frame that travels along the track. Returns false for an empty square.
export function cell(i, j, ms, dir, out) {
  if (hash(i, j, 2) < 0.25) return false;
  const a = i * CELL + (hash(i, j, 3) - 0.5) * 2 * JIT + SPEED * ms / 1000, c = j * CELL + (hash(i, j, 4) - 0.5) * 2 * JIT, dx = Math.sin(dir), dz = -Math.cos(dir);
  out.x = dx * a - dz * c; out.z = dz * a + dx * c; out.r = 350 + 200 * hash(i, j, 5); out.k = 0.65 + 0.35 * hash(i, j, 6);
  return true;
}
export const cellIndex = (x, z, ms, dir) => [Math.round((x * Math.sin(dir) - z * Math.cos(dir) - SPEED * ms / 1000) / CELL), Math.round((x * Math.cos(dir) + z * Math.sin(dir)) / CELL)];

const _c = { x: 0, z: 0, r: 0, k: 0 };
// what the squalls do at (x, z): gust 0..1 (strongest just ahead of the core), wind shift (rad), rain 0..1 (inside the core only)
export function squallAt(x, z, ms, dir, amount, out = { gust: 0, shift: 0, rain: 0 }) {
  out.gust = out.shift = out.rain = 0;
  if (amount <= 0) return out;
  const dx = Math.sin(dir), dz = -Math.cos(dir);
  const i = Math.round((x * dx + z * dz - SPEED * ms / 1000) / CELL), j = Math.round((x * -dz + z * dx) / CELL);
  if (!cell(i, j, ms, dir, _c)) return out;   // scatter + reach < CELL / 2: no other cell gets here
  const u = (x - _c.x) * dx + (z - _c.z) * dz, v = (x - _c.x) * -dz + (z - _c.z) * dx, R = _c.r, s = _c.k * amount;
  out.gust = (1 - ss(0.35, 1, Math.hypot((u - 0.35 * R) / (1.3 * R), v / (1.1 * R)))) * s;
  out.shift = out.gust * Math.max(-1, Math.min(1, 2 * v / R)) * SHIFT_MAX;
  out.rain = (1 - ss(0.55, 1.05, Math.hypot(u, v) / R)) * s;
  return out;
}

// lightning: one strike per 16 s slot, 8..24 s apart, each at most two soft pulses
export function strikeAt(ms, out = {}) {
  const n = Math.floor(ms / 16000);
  out.n = n; out.t = n * 16000 + 1000 + hash(n, 1, 9) * 8000;
  out.x = (hash(n, 2, 9) - 0.5) * 9000; out.z = -2000 + (hash(n, 3, 9) - 0.5) * 9000; out.fork = hash(n, 4, 9) < 0.5;
  return out;
}
const pulse = (a) => (a < 0 ? 0 : Math.min(1, a / 60) * Math.exp(-a / 130));
export const flashShape = (age) => pulse(age) + 0.55 * pulse(age - 330);
