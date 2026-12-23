// lee.js - what the land does to the wind and to the sea, on a grid over the whole map: the wind shadow behind heights, and waves limited by
// the open water upwind (fetch). Pure (no three, runs in node). Both are carried downwind cell by cell in one sweep, so a new wind costs ~2 ms.
// createLee(height?) -> { update(dt, dir, U, hs), wind(x, z) share of the wind lost, wave(x, z) share of the wave height left, data, W, H, box }
import { MAP, mapHeight } from './map.js';

const CELL = 40, W = Math.floor((MAP.x1 - MAP.x0) / CELL), H = Math.floor((MAP.z1 - MAP.z0) / CELL);
const LOSS = 0.65, FULL = 30;       // wind lost right behind a height, and how high (m) it must be for that
const REACH = 8;                    // the loss fades to 1/e over this many heights
const SCALE = 10;                   // the map is 1:10, the sea has the room of the real channel
const FAN = [[-0.7, 0.585], [-0.35, 0.88], [0, 1], [0.35, 0.88], [0.7, 0.585]];   // waves arrive from a fan about the wind: [rad, cos^2]
const SETTLE = 4;                   // s, the sea and the wind follow a new wind direction smoothly
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createLee(height = mapHeight) {
  const N = W * H, top = new Float32Array(N), sea = new Float32Array(N);   // highest point of the cell, share of it that is water
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let m = 0, wet = 0;
    for (let b = 0; b < 5; b++) for (let a = 0; a < 5; a++) { const h = height(MAP.x0 + (i + (a + 0.5) / 5) * CELL, MAP.z0 + (j + (b + 0.5) / 5) * CELL); if (h > m) m = h; if (h <= 0) wet++; }
    top[j * W + i] = m; sea[j * W + i] = wet / 25;
  }
  const windTo = new Float32Array(N), waveTo = new Float32Array(N), windNow = new Float32Array(N), waveNow = new Float32Array(N).fill(1), data = new Uint8Array(N).fill(255);
  const tall = new Float32Array(N), run = new Float32Array(N);

  // visit every cell after the ones upwind of it: f(cell, upwind cell A, upwind cell B, share of B, metres from there); A = -1 on the open edge
  function sweep(dir, f) {
    const sx = Math.sin(dir), sz = -Math.cos(dir), alongX = Math.abs(sx) >= Math.abs(sz), main = alongX ? sx : sz;
    const n = alongX ? W : H, m = alongX ? H : W, stepN = alongX ? 1 : W, stepM = alongX ? W : 1, back = main > 0 ? -1 : 1, slip = (alongX ? sz : sx) / Math.abs(main), d = CELL / Math.abs(main);
    for (let p = 0; p < n; p++) {
      const c = main > 0 ? p : n - 1 - p;
      for (let q = 0; q < m; q++) {
        const u = q - slip, q0 = Math.floor(u), k = c * stepN + q * stepM;
        if (!p || q0 < 0 || q0 > m - 2) f(k, -1, -1, 0, d);
        else { const a = (c + back) * stepN + q0 * stepM; f(k, a, a + stepM, u - q0, d); }
      }
    }
  }

  function solve(dir, U, hs) {
    sweep(dir, (k, a, b, s, d) => {
      let D = 0, T = 0;
      if (a >= 0) { T = tall[a] + (tall[b] - tall[a]) * s; D = (windTo[a] + (windTo[b] - windTo[a]) * s) * Math.exp(-d / (REACH * Math.max(T, 1))); }
      const own = LOSS * ss(0, FULL, top[k]);
      if (own >= D) { D = own; T = top[k]; }
      windTo[k] = D; tall[k] = T;
    });
    // JONSWAP: Hs = 0.0016 U sqrt(X / g) over X metres of open water, until it is the full sea of this wind
    const c = 0.0016 * U * Math.sqrt(SCALE / 9.81), open = (hs / Math.max(c, 1e-6)) ** 2; let sum = 0;
    waveTo.fill(0);
    for (const [turn, share] of FAN) {
      sum += share;
      sweep(dir + turn, (k, a, b, s, d) => { run[k] = a < 0 ? open * sea[k] : Math.min(open, run[a] + (run[b] - run[a]) * s + d) * sea[k]; waveTo[k] += share * run[k] / open; });
    }
    for (let k = 0; k < N; k++) waveTo[k] = Math.sqrt(waveTo[k] / sum);   // energy ~ fetch, height ~ its root
  }

  let last = null, left = 0, rest = 0;
  function update(dt, dir, U, hs) {
    rest -= dt;   // while the wind is being turned: at most four sweeps a second
    if (!last || rest <= 0 && (Math.abs(Math.atan2(Math.sin(dir - last[0]), Math.cos(dir - last[0]))) > 0.03 || Math.abs(U - last[1]) > 0.04 * last[1] + 0.05)) {
      solve(dir, U, Math.max(hs, 0.05)); left = last ? 6 * SETTLE : 0; rest = 0.25;
      if (!last) { windNow.set(windTo); waveNow.set(waveTo); for (let k = 0; k < N; k++) data[k] = Math.round(waveNow[k] * 255); api.version++; }
      last = [dir, U];
    }
    if (left <= 0) return;
    left -= dt; const f = left <= 0 ? 1 : 1 - Math.exp(-dt / SETTLE);
    for (let k = 0; k < N; k++) { windNow[k] += (windTo[k] - windNow[k]) * f; waveNow[k] += (waveTo[k] - waveNow[k]) * f; data[k] = waveNow[k] * 255 + 0.5; }
    api.version++;
  }

  // between the cell centres, the same way the graphics card reads the texture
  const look = (A, x, z) => {
    const u = Math.min(W - 1, Math.max(0, (x - MAP.x0) / CELL - 0.5)), v = Math.min(H - 1, Math.max(0, (z - MAP.z0) / CELL - 0.5));
    const i = Math.min(W - 2, Math.floor(u)), j = Math.min(H - 2, Math.floor(v)), k = j * W + i, a = u - i, b = v - j;
    return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + W] * (1 - a) + A[k + W + 1] * a) * b;
  };
  const api = { update, wind: (x, z) => look(windNow, x, z), wave: (x, z) => look(data, x, z) / 255, data, W, H, box: [MAP.x0, MAP.z0, W * CELL, H * CELL], version: 0 };
  return api;
}

// The waves of a sheltered sea: not the open sea made flat, but a short one. The peak wavelength grows with fetch^0.66 and the height with its root (JONSWAP), so
// r of the height leaves r^1.32 of the length; longer waves are cut off like the front of a Pierson-Moskowitz spectrum, and the short ones carry the height that
// is left. K, A = wavenumbers and amplitudes in the open, longest first; r = lee.wave, h = share of the height (r, or less in a harbour). Twin of seaHere in water.js
export const PEAK = 1.32, STEEP = 0.95;   // STEEP: most the steepnesses may add up to, at 1 the surface loops
export function shelter(K, A, r, h, out) {
  const n = K.length, kp = K[0], kl = Math.min(kp * Math.max(r, 1e-3) ** -PEAK, K[n - 1]), cut = 0.625 * Math.max(kl * kl - kp * kp, 0);
  let e0 = 0, e = 1e-12, s = 1e-6;
  for (let i = 0; i < n; i++) { const a = out[i] = A[i] * Math.exp(-cut / (K[i] * K[i])); e0 += A[i] * A[i]; e += a * a; s += a * K[i]; }
  const c = Math.min(h * Math.sqrt(e0 / e), STEEP / s);
  for (let i = 0; i < n; i++) out[i] *= c;
  return out;
}

// wind shadow of another boat's sails: boats = [{ x, z, ux, uz, h }], (ux, uz) = the way her apparent wind blows, h = mast height. Share of the wind lost
export function sailShadow(boats, x, z) {
  let left = 1;
  for (const b of boats) {
    const dx = x - b.x, dz = z - b.z, along = dx * b.ux + dz * b.uz;
    if (along <= 0 || along > 20 * b.h) continue;
    const across = (dx * b.uz - dz * b.ux) / (0.25 * b.h + 0.12 * along);
    left *= 1 - 0.45 * ss(0, 0.3 * b.h, along) * Math.exp(-along / (4 * b.h) - across * across);
  }
  return 1 - left;
}
