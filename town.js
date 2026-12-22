// town.js - the harbour town of Hvar: terraced rows of stucco and stone houses along level streets, church, promenade.
// createTown({ group, groundHeight, mobile }) -> { night(k 0..1), lamps: [[x, y, z]...], stone, pave }   (static, deterministic: every player sees the same town)
//
// Facades: one mesh of flat cells (a bay x a storey). A cell shows one layer of a texture array (window, shutters, door, shop ...)
// painted here at load together with its height map: that gives the normals, the reveals' own sun shadows and the glass mask.
// Roofs, balconies, railings, cornices, awnings, chimneys, walls and stairs are real geometry, merged per material.
import * as THREE from 'three';
import { greenery, palmGeometry } from './islands.js';

const CW = 2.9, CH = 3.0, RELIEF = 0.5;    // m: size of a painted cell, height range of its relief map (wall plane = 0.5)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

// ---------------------------------------------------------------- painted textures
const L = { blank: 0, open: 1, closed: 2, half: 3, arch: 4, french: 5, small: 6, fine: 7, door: 8, shop: 9, store: 10, grille: 11, cafe: 12, loggia: 13, stone: 14, worn: 15 };

function noiseField(S, cells, seed) {        // tileable value noise, S x S
  const r = mulberry(seed), g = Float32Array.from({ length: cells * cells }, r), o = new Float32Array(S * S), sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * cells, v = y / S * cells, i = u | 0, j = v | 0, a = sm(u - i), b = sm(v - j), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
    o[y * S + x] = (g[j * cells + i] * (1 - a) + g[j * cells + i1] * a) * (1 - b) + (g[j1 * cells + i] * (1 - a) + g[j1 * cells + i1] * a) * b;
  }
  return o;
}
// A = colour, H = height (grey), M = masks (red: takes the wall colour, green: takes the shutter colour); coordinates in metres, y down
function painter(S, w, h) {
  const [A, H, M] = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true }); g.scale(S / w, S / h); return g; });
  const set = (c, k, m) => { A.fillStyle = c; const v = Math.round(clamp(k, 0, 1) * 255); H.fillStyle = `rgb(${v},${v},${v})`; M.fillStyle = m === 'w' ? '#f00' : m === 'a' ? '#0f0' : '#000'; };
  const all = (f) => { f(A); f(H); f(M); };
  return { A, H, M,
    rect(x, y, ww, hh, c, k, m) { set(c, k, m); all((g) => g.fillRect(x, y, ww, hh)); },
    arch(x, y, ww, hh, c, k, m) { set(c, k, m); all((g) => { g.beginPath(); g.moveTo(x, y + hh); g.lineTo(x, y + ww / 2); g.arc(x + ww / 2, y + ww / 2, ww / 2, Math.PI, 0); g.lineTo(x + ww, y + hh); g.fill(); }); } };
}
const STONES = ['#b9a88a', '#c6b697', '#a99a7f', '#cfc0a2', '#b3a48c', '#bfae8c', '#9f9280'];
function paintStone(P, w, h, r, rows = 9) {   // coursed rubble, tileable
  P.rect(0, 0, w, h, '#8b8069', 0.38);
  const rh = h / rows;
  for (let j = 0; j < rows; j++) { const n = 5 + (r() * 3 | 0), xs = Array.from({ length: n }, (_, i) => (i + (r() - 0.5) * 0.45) / n * w), g = 0.02;
    for (let i = 0; i < n; i++) { const a = xs[i], b = i === n - 1 ? xs[0] + w : xs[i + 1], c = STONES[r() * STONES.length | 0], k = 0.5 + r() * 0.12;
      for (const o of [0, -w, w]) { P.rect(a + g + o, j * rh + g, b - a - 2 * g, rh - 2 * g, c, k - 0.05); P.rect(a + 2.2 * g + o, j * rh + 2.2 * g, b - a - 4.4 * g, rh - 4.4 * g, c, k); } } }
}
const PAINT = (() => {
  const glass = (P, x, y, w, h, cols = 2, rows = 3, frame = '#e9e4d8') => {      // sash: dark room, curtains at the sides, bars
    P.rect(x, y, w, h, '#161c23', 0); const g = P.A.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#0f141a'); g.addColorStop(1, '#2b333b'); P.A.fillStyle = g; P.A.fillRect(x, y, w, h);
    P.A.fillStyle = 'rgba(190,180,160,.42)'; P.A.fillRect(x, y, w * 0.2, h); P.A.fillRect(x + w * 0.8, y, w * 0.2, h);
    const b = 0.055; P.rect(x, y, b, h, frame, 0.16); P.rect(x + w - b, y, b, h, frame, 0.16); P.rect(x, y, w, b, frame, 0.16); P.rect(x, y + h - b, w, b * 1.4, frame, 0.16);
    for (let i = 1; i < cols; i++) P.rect(x + w * i / cols - 0.035, y, 0.07, h, frame, 0.17); for (let j = 1; j < rows; j++) P.rect(x, y + h * j / rows - 0.018, w, 0.036, frame, 0.15);
  };
  const louvres = (P, x, y, w, h, k) => { P.rect(x, y, w, h, '#d6d6d6', k, 'a');
    for (const [a, b] of [[0.07, 0.47], [0.53, 0.94]]) for (let s = h * a; s < h * b; s += 0.075) { P.rect(x + 0.06, y + s, w - 0.12, 0.034, '#8e8e8e', k - 0.07, 'a'); P.rect(x + 0.06, y + s + 0.034, w - 0.12, 0.03, '#f4f4f4', k + 0.02, 'a'); } };
  const frame = (P, x, y, w, h, t = 0.13, c = '#d9cfba') => { P.rect(x - t, y - t, w + 2 * t, h + t, c, 0.57); P.rect(x, y, w, h, '#7f7768', 0.1); };
  const sill = (P, x, y, w) => { P.rect(x - 0.2, y, w + 0.4, 0.09, '#e0d6c2', 0.8); P.A.fillStyle = 'rgba(40,32,22,.28)'; P.A.fillRect(x - 0.2, y + 0.09, w + 0.4, 0.05); };
  const window = (P, state, { w = 1.0, h = 1.5, y = 0.72, french = false } = {}) => { const x = (CW - w) / 2;
    frame(P, x, y, w, h); if (state[0] !== 'c' || state[1] !== 'c') glass(P, x + 0.03, y + 0.03, w - 0.06, h - 0.03, 2, french ? 4 : 3); if (!french) sill(P, x, y + h, w);
    const s = w / 2 + 0.02; if (state[0] === 'o') louvres(P, x - s - 0.05, y - 0.02, s, h + 0.02, 0.62); if (state[1] === 'o') louvres(P, x + w + 0.05, y - 0.02, s, h + 0.02, 0.62);
    if (state[0] === 'c') louvres(P, x, y, w / 2, h, 0.4); if (state[1] === 'c') louvres(P, x + w / 2, y, w / 2, h, 0.4); };
  const planks = (P, x, y, w, h, c, n) => { for (let i = 0; i < n; i++) P.rect(x + w * i / n + 0.008, y, w / n - 0.016, h, c[i % c.length], 0.22 + (i % 2) * 0.015); };
  const wood = ['#5c3d27', '#664630', '#553823'];
  return {
    [L.blank]() {},
    [L.open]: (P) => window(P, 'oo'), [L.closed]: (P) => window(P, 'cc'), [L.half]: (P) => window(P, 'co'),
    [L.arch](P) { const w = 1.15, x = (CW - w) / 2; P.arch(x - 0.17, 0.4, w + 0.34, 2.0, '#d9cfba', 0.58); P.arch(x, 0.57, w, 1.83, '#7f7768', 0.1); P.arch(x + 0.04, 0.61, w - 0.08, 1.76, '#1b2229', 0); P.rect(CW / 2 - 0.035, 0.6, 0.07, 1.8, '#e9e4d8', 0.16); for (const y of [1.15, 1.75]) P.rect(x, y, w, 0.05, '#e9e4d8', 0.16); sill(P, x, 2.4, w); },
    [L.french]: (P) => window(P, 'oo', { w: 1.15, h: 2.45, y: 0.52, french: true }),
    [L.small](P) { const w = 0.6, x = (CW - w) / 2; frame(P, x, 0.95, w, 0.8, 0.09); glass(P, x + 0.02, 0.97, w - 0.04, 0.76, 2, 2); sill(P, x, 1.75, w); },
    [L.fine](P) { window(P, 'oo', { w: 1.05, h: 1.55, y: 0.75 }); P.rect(0.72, 0.42, 1.46, 0.12, '#e3dac7', 0.85); P.rect(0.8, 0.54, 1.3, 0.09, '#d5cab4', 0.66); },
    [L.door](P) { const w = 1.25, x = (CW - w) / 2; P.arch(x - 0.24, 0.35, w + 0.48, 2.65, '#cdbf9f', 0.62); for (let a = 0; a < 9; a++) { const t = Math.PI * a / 8, cx = CW / 2 + Math.cos(t) * (w / 2 + 0.12), cy = 0.97 - Math.sin(t) * (w / 2 + 0.12); P.A.fillStyle = 'rgba(80,66,44,.55)'; P.A.fillRect(cx - 0.01, cy - 0.1, 0.02, 0.2); }
      P.arch(x, 0.35 + 0.24, w, 2.41, '#3d2a1c', 0.12); planks(P, x + 0.04, 1.2, w - 0.08, 1.8, wood, 8); P.rect(x, 1.14, w, 0.08, '#4a3120', 0.28); P.arch(x + 0.12, 0.7, w - 0.24, 0.42, '#1b2229', 0); P.rect(CW / 2 + 0.1, 2.0, 0.05, 0.05, '#c9a552', 0.4); P.rect(x - 0.3, 2.88, w + 0.6, 0.12, '#bdb09a', 0.8); },
    [L.shop](P) { P.rect(0.2, 0.42, 2.5, 2.58, '#c8c8c8', 0.58, 'a'); P.rect(0.3, 0.5, 2.3, 0.34, '#efe6cf', 0.62); P.A.fillStyle = 'rgba(60,40,24,.85)'; for (let i = 0; i < 9; i++) P.A.fillRect(0.62 + i * 0.19, 0.6, 0.11, 0.14); glass(P, 0.32, 0.95, 1.25, 1.6, 2, 1, '#cfcfcf'); P.rect(0.32, 2.55, 1.25, 0.4, '#b9b9b9', 0.54, 'a'); glass(P, 1.7, 0.95, 0.85, 2.05, 1, 2, '#cfcfcf');
      const c = ['#b9533c', '#d9a441', '#7f9a55', '#c9c2b0']; for (let i = 0; i < 8; i++) { P.A.fillStyle = c[i % 4]; P.A.fillRect(0.42 + i * 0.13, 2.3 - (i % 3) * 0.05, 0.09, 0.2); } },
    [L.store](P) { P.arch(0.3, 0.3, 2.3, 2.7, '#c4b697', 0.6); P.arch(0.48, 0.48, 1.94, 2.52, '#35281d', 0.1); set3(P); planks(P, 0.52, 1.45, 1.86, 1.55, ['#d0d0d0', '#c4c4c4'], 12); P.M.fillStyle = '#0f0'; P.M.fillRect(0.52, 1.45, 1.86, 1.55); P.rect(1.42, 1.45, 0.05, 1.55, '#2a2018', 0.12); },
    [L.grille](P) { const w = 1.0, x = (CW - w) / 2; frame(P, x, 0.95, w, 1.3); glass(P, x + 0.03, 0.98, w - 0.06, 1.24); sill(P, x, 2.25, w); for (let i = 0; i < 7; i++) P.rect(x + 0.07 + i * 0.14, 0.95, 0.025, 1.3, '#23211f', 0.5); for (const y of [1.2, 1.6, 2.0]) P.rect(x, y, w, 0.03, '#23211f', 0.52); },
    [L.cafe](P) { P.rect(0.16, 0.38, 2.58, 0.34, '#c8c8c8', 0.66, 'a'); P.A.fillStyle = 'rgba(250,240,215,.9)'; for (let i = 0; i < 6; i++) P.A.fillRect(0.75 + i * 0.25, 0.48, 0.15, 0.14); P.rect(0.16, 0.72, 2.58, 2.28, '#5c4530', 0.5); P.rect(0.3, 0.84, 2.3, 2.16, '#241a14', 0); const g = P.A.createRadialGradient(1.45, 1.5, 0.1, 1.45, 1.7, 1.4); g.addColorStop(0, '#6a4a2c'); g.addColorStop(1, '#1c1410'); P.A.fillStyle = g; P.A.fillRect(0.3, 0.84, 2.3, 2.16);
      P.A.fillStyle = '#7a5434'; P.A.fillRect(0.45, 2.2, 1.5, 0.8); P.A.fillStyle = '#c9b27a'; for (let i = 0; i < 9; i++) P.A.fillRect(0.6 + i * 0.16, 1.45, 0.07, 0.24); for (const x of [0.3, 0.72, 2.1, 2.52]) P.rect(x, 0.84, 0.07, 2.16, '#6b4e34', 0.3); },
    [L.loggia](P) { P.arch(0.42, 0.25, 2.06, 2.75, '#d9cfba', 0.6); P.arch(0.62, 0.45, 1.66, 2.55, '#15120f', 0.02); const g = P.A.createLinearGradient(0, 0.4, 0, 3); g.addColorStop(0, '#0c0a09'); g.addColorStop(1, '#3a322a'); P.A.fillStyle = g; P.A.fillRect(0.64, 1.3, 1.62, 1.7); P.H.fillStyle = '#101010'; P.H.fillRect(0.64, 1.3, 1.62, 1.7); P.rect(0.55, 2.1, 1.8, 0.1, '#d9cfba', 0.62); for (let i = 0; i < 9; i++) P.rect(0.66 + i * 0.187, 2.2, 0.09, 0.8, '#cfc4ad', 0.5); },
    [L.stone]: (P, r) => paintStone(P, CW, CH, r),
    [L.worn](P, r) { for (let i = 0; i < 26; i++) { const x = 0.9 + r() * 0.9, y = 1.0 + r() * 1.1; P.rect(Math.round(x / 0.22) * 0.22, Math.round(y / 0.09) * 0.09, 0.2, 0.075, ['#a5644a', '#b57458', '#96583f'][r() * 3 | 0], 0.44); } },
  };
  function set3(P) { P.rect(0.48, 1.4, 1.94, 0.06, '#4a3a2a', 0.3); }
})();

function normalFrom(h, S, x, y, k) { const g = (a, b) => h[((b + S) % S) * S + (a + S) % S]; let nx = -(g(x + 1, y) - g(x - 1, y)) * k, ny = (g(x, y + 1) - g(x, y - 1)) * k; const l = Math.hypot(nx, ny, 1); return [nx / l, ny / l]; }
function facadeArrays(S) {
  const n = 16, A = new Uint8Array(S * S * 4 * n), B = new Uint8Array(S * S * 4 * n), n1 = noiseField(S, 12, 5), n2 = noiseField(S, 48, 6), n3 = noiseField(S, S >> 2, 7), hgt = new Float32Array(S * S), r = mulberry(99);
  for (let l = 0; l < n; l++) {
    const P = painter(S, CW, CH); P.rect(0, 0, CW, CH, '#f3f1ec', 0.5, 'w'); PAINT[l](P, r);
    const [a, h, m] = [P.A, P.H, P.M].map((g) => g.getImageData(0, 0, S, S).data);
    for (let i = 0; i < S * S; i++) hgt[i] = h[i * 4] / 255 + (m[i * 4] / 255) * (n2[i] * 0.5 + n3[i] * 0.5 - 0.5) * 0.022 + (l === L.stone ? (n2[i] - 0.5) * 0.09 : 0);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, o = ((S - 1 - y) * S + x + l * S * S) * 4, [nx, ny] = normalFrom(hgt, S, x, y, 14 * S / 512), t = 0.9 + 0.12 * n1[i] + 0.07 * (n2[i] - 0.5) + 0.05 * (n3[i] - 0.5);
      for (let c = 0; c < 3; c++) A[o + c] = Math.min(255, a[i * 4 + c] * t);
      A[o + 3] = m[i * 4]; B[o] = nx * 127 + 128; B[o + 1] = ny * 127 + 128; B[o + 2] = m[i * 4 + 1]; B[o + 3] = clamp(hgt[i], 0, 1) * 255;
    }
  }
  return [A, B].map((d, i) => { const t = new THREE.DataArrayTexture(d, S, S, n); t.format = THREE.RGBAFormat; if (!i) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; });
}
// colour + normal map pair of a repeating surface; `size` metres per tile are applied in the geometry's uv
function surface(S, w, h, paint, k, seed) {
  const P = painter(S, w, h), r = mulberry(seed); paint(P, r);
  const img = P.A.getImageData(0, 0, S, S), hh = P.H.getImageData(0, 0, S, S).data, n1 = noiseField(S, 10, seed + 1), n2 = noiseField(S, S >> 3, seed + 2), hgt = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) { hgt[i] = hh[i * 4] / 255 + (n2[i] - 0.5) * 0.05; const t = 0.86 + 0.18 * n1[i] + 0.12 * (n2[i] - 0.5); for (let c = 0; c < 3; c++) img.data[i * 4 + c] *= t; }
  P.A.putImageData(img, 0, 0); const N = P.H.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const [nx, ny] = normalFrom(hgt, S, x, y, k), o = (y * S + x) * 4; N.data[o] = nx * 127 + 128; N.data[o + 1] = ny * 127 + 128; N.data[o + 2] = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * 127 + 128; N.data[o + 3] = 255; }
  P.H.putImageData(N, 0, 0);
  const T = (g, srgb) => { const t = new THREE.CanvasTexture(g.canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: T(P.A, true), normalMap: T(P.H) };
}
const TILES = (P, r) => {                      // barrel tiles, 16 x 8 on 3.2 x 2.8 m, rows overlap down the slope
  P.rect(0, 0, 3.2, 2.8, '#5a3222', 0.1);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 16; i++) { const x = i * 0.2, y = j * 0.35, t = r(), hue = 14 + t * 10, s = 38 + r() * 18, l = 42 + r() * 16;
    for (let q = 0; q < 10; q++) { const a = (q + 0.5) / 10 * 2 - 1, k = Math.sqrt(1 - a * a); P.rect(x + 0.016 + q * 0.0168, y, 0.0178, 0.34, `hsl(${hue},${s}%,${l * (0.55 + 0.45 * k)}%)`, 0.15 + 0.55 * k); }
    P.A.fillStyle = 'rgba(30,14,8,.55)'; P.A.fillRect(x, y + 0.325, 0.2, 0.025); P.H.fillStyle = 'rgba(0,0,0,.5)'; P.H.fillRect(x, y + 0.325, 0.2, 0.025); }
};
const PAVING = (P, r) => { P.rect(0, 0, 4, 4, '#857b6b', 0.4); for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) { const o = (j % 2) * 0.4, c = ['#b7ac98', '#c2b7a2', '#aba08c', '#bdb19a'][r() * 4 | 0], k = 0.5 + r() * 0.03; for (const w of [0, -4]) P.rect(i * 0.8 + o + 0.012 + w, j * 0.5 + 0.012, 0.776, 0.476, c, k); } };

// ---------------------------------------------------------------- facade material
function facadeMaterial(S, mobile) {
  const [facA, facB] = facadeArrays(S), U = { uFacA: { value: facA }, uFacB: { value: facB }, uNight: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92 }); mat.userData.U = U;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 cuv; attribute vec2 met; attribute vec4 cell; attribute vec3 tint; attribute vec3 accent;
varying vec2 vCuv; varying vec2 vMet; varying vec4 vCell; varying vec3 vTint; varying vec3 vAcc; varying vec3 vTv; varying vec3 vBv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCuv = cuv; vMet = met; vCell = cell; vTint = tint; vAcc = accent; vTv = normalMatrix * vec3(normal.z, 0.0, -normal.x); vBv = normalMatrix * vec3(0.0, 1.0, 0.0);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vCuv; varying vec2 vMet; varying vec4 vCell; varying vec3 vTint; varying vec3 vAcc; varying vec3 vTv; varying vec3 vBv;
uniform sampler2DArray uFacA; uniform sampler2DArray uFacB; uniform float uNight; float fSun = 1.0, fGlass = 0.0; vec2 fN; vec3 fRoom;
float fh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `
{
  vec2 dx = dFdx(vCuv), dy = dFdy(vCuv); float lay = floor(vCell.x + 0.5), rd = vCell.y;
  vec4 a = textureGrad(uFacA, vec3(vCuv, lay), dx, dy), b = textureGrad(uFacB, vec3(vCuv, lay), dx, dy);
  float wall = a.a, big = fn(vMet * 0.45 + rd * 37.0), fine = fn(vMet * 2.7 + rd * 11.0), streak = fn(vec2(vMet.x * 3.1 + rd * 19.0, vMet.y * 0.28));
  fN = b.xy * 2.0 - 1.0; fRoom = a.rgb;
  vec3 paint = vTint * mix(0.84, 1.1, big);                                              // sun-bleached and damp patches
  paint = mix(paint, vec3(dot(paint, vec3(0.33))) * vec3(1.12, 1.05, 0.94), 0.3 * smoothstep(0.55, 0.85, big * 0.6 + fine * 0.4));
  if (vCell.z > 0.5) { vec2 su = vMet / vec2(${CW.toFixed(1)}, ${CH.toFixed(1)}); vec4 sa = texture(uFacA, vec3(su, 14.0)), sb = texture(uFacB, vec3(su, 14.0)); a.rgb = mix(a.rgb, sa.rgb, wall); fN = mix(fN, sb.xy * 2.0 - 1.0, wall); }
  vec3 c = a.rgb * mix(vec3(1.0), paint, wall); c = mix(c, a.rgb * vAcc * mix(0.85, 1.1, fine), b.b);
  float dirt = 0.42 * exp(-max(vMet.y, 0.0) / 0.55) * (0.5 + 0.7 * fine) + 0.34 * exp(-max(vCell.w, 0.0) / 1.3) * smoothstep(0.35, 0.8, streak) + 0.12 * smoothstep(0.6, 0.9, streak);
  c *= mix(vec3(1.0), vec3(0.5, 0.46, 0.4), clamp(dirt, 0.0, 0.8));
  diffuseColor.rgb = c; float fp = max(length(dx), length(dy)); fGlass = 1.0 - smoothstep(0.03, 0.07, b.a);
#if NUM_DIR_LIGHTS > 0
  vec3 Ld = directionalLights[0].direction; float ln = dot(Ld, normalize(vNormal));
  if (fp < 0.03 && ln > 0.02) {                                                         // the relief's own shadow: march the height map towards the sun
    vec2 st = vec2(dot(Ld, vTv) / ${CW.toFixed(1)}, dot(Ld, vBv) / ${CH.toFixed(1)}) / ln * ${RELIEF.toFixed(1)}; float s = 0.0; const int NS = ${mobile ? 3 : 7};
    for (int i = 1; i <= NS; i++) { float k = float(i) / float(NS) * (0.86 - b.a); s = max(s, smoothstep(0.02, 0.08, textureGrad(uFacB, vec3(vCuv + st * k, lay), dx, dy).a - b.a - k)); }
    fSun = 1.0 - s * (1.0 - smoothstep(0.018, 0.03, fp));
  }
#endif
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, fGlass);')
      .replace('#include <normal_fragment_maps>', '{ vec3 n0 = normal; normal = normalize(vTv * fN.x + vBv * fN.y + n0 * sqrt(max(0.05, 1.0 - dot(fN, fN)))); normal = normalize(mix(normal, n0, fGlass)); }')
      .replace('#include <emissivemap_fragment>', `
{ float lit = step(0.5, fract(vCell.y * 7.31)), rm = dot(fRoom, vec3(0.333)); vec3 warm = mix(vec3(1.0, 0.52, 0.18), vec3(1.0, 0.72, 0.42), fract(vCell.y * 13.7));
  totalEmissiveRadiance += uNight * (fGlass * lit * warm * (0.5 + 5.0 * rm) * 1.1                                                // rooms
    + diffuseColor.rgb * vec3(1.0, 0.55, 0.22) * 0.34 * exp(-pow((vMet.y - 2.6) / 2.4, 2.0)) * (0.25 + 0.75 * fn(vMet.xx * 0.13 + vCell.y * 5.0))); }  // street lamps on the walls`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n#if UNROLLED_LOOP_INDEX == 0\ndirectLight.color *= fSun;\n#endif'));
  };
  return mat;
}

// ---------------------------------------------------------------- the town
const STUCCO = [0xe8bf80, 0xe0a689, 0xd9947f, 0xf2e6cb, 0xf0d49a, 0xcf8763, 0xf4eee2, 0xecc8b2, 0xe2cba6, 0xbd6c5b, 0xebdcbd, 0xf3e0b8].map(lin);
const SHUTTER = [0x2f5a43, 0x3f6583, 0x6b4a34, 0x7f98a0, 0x2f6a66, 0x35543a, 0x7a3a2e].map(lin);
const IRON = lin(0x1c1d1f), PALE = lin(0xddd2bc), WOOD = lin(0x5b412c);

export function createTown({ group, groundHeight, mobile = false, keepOff = [1e9, 1e9] }) {
  const r = mulberry(20260), F = { pos: [], nor: [], cuv: [], met: [], cell: [], tint: [], accent: [], idx: [] };
  const buf = () => ({ pos: [], nor: [], uv: [], col: [] }), roof = buf(), trim = buf(), stone = buf(), pave = buf(), lamps = [], seats = [];   // seats: [x, seat top, z, heading] for harbour.js's people
  const pick = (a) => a[(r() * a.length) | 0];

  // ---- emitters
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function poly(B, pts, uvs, col) {          // convex polygon, counter-clockwise from outside
    const n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])), l = Math.hypot(...n) || 1; n[0] /= l; n[1] /= l; n[2] /= l;
    for (let i = 1; i < pts.length - 1; i++) for (const k of [0, i, i + 1]) { B.pos.push(...pts[k]); B.nor.push(...n); B.uv.push(...(uvs ? uvs[k] : [0, 0])); B.col.push(...col); }
  }
  const metric = (p, n, s) => (Math.abs(n[1]) > 0.6 ? [p[0] / s, p[2] / s] : [(p[0] * n[2] - p[2] * n[0]) / s, p[1] / s]);
  // frame: origin c, T to the right seen from outside, n = outward front normal
  const at = (f, u, y, v) => [f.x + f.T[0] * u + f.n[0] * v, y, f.z + f.T[1] * u + f.n[1] * v];
  function obox(B, f, u, y, v, su, sy, sv, col, s = 0) {   // box centred at u, v; y = bottom; s = texture tile size (m) for metric uvs
    const a = u - su / 2, b = u + su / 2, c = v - sv / 2, d = v + sv / 2, t = y + sy, q = (...p) => { const w = p.map((k) => at(f, ...k)); let uv = null;
      if (s) { const n = cross(sub(w[1], w[0]), sub(w[2], w[0])), l = Math.hypot(...n) || 1, m = [n[0] / l, n[1] / l, n[2] / l]; uv = w.map((k) => metric(k, m, s)); } poly(B, w, uv, col); };
    q([a, y, d], [b, y, d], [b, t, d], [a, t, d]); q([b, y, c], [a, y, c], [a, t, c], [b, t, c]); q([b, y, d], [b, y, c], [b, t, c], [b, t, d]); q([a, y, c], [a, y, d], [a, t, d], [a, t, c]);
    q([a, t, d], [b, t, d], [b, t, c], [a, t, c]); q([a, y, c], [b, y, c], [b, y, d], [a, y, d]);
  }
  // wall of cells: c = middle of its foot, n = outward normal, rows = [{ h, cells: [layer...] }] from the bottom up
  function face(c, n, w, y0, rows, H) {
    const T = [n[1], -n[0]]; let y = y0; const top = rows.reduce((s, q) => s + q.h, y0);
    for (const q of rows) { const k = q.cells.length, cw = w / k;
      q.cells.forEach((lay, i) => { const rd = r(), o = F.pos.length / 3;
        for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const u = -w / 2 + (i + a) * cw, yy = y + b * q.h; F.pos.push(c[0] + T[0] * u, yy, c[1] + T[1] * u); F.nor.push(n[0], 0, n[1]);
          F.cuv.push(a, b); F.met.push(u + H.seed * 9, yy - H.y); F.cell.push(lay, rd, q.stone ?? H.stone ? 1 : 0, top - yy); F.tint.push(...H.tint); F.accent.push(...H.accent); }
        F.idx.push(o, o + 1, o + 2, o, o + 2, o + 3); });
      y += q.h; }
  }
  // pitched roof over a (2la x 2lb) plan, ridge along `ax`; hip or gable ends. Returns nothing, writes tiles + eaves + gable walls
  function pitched(c, ax, la, lb, y, H, { hip = false, pitch = 0.44, over = 0.42 } = {}) {
    const bx = [-ax[1], ax[0]], P = (a, b, yy) => [c[0] + ax[0] * a + bx[0] * b, yy, c[1] + ax[1] * a + bx[1] * b], t = 0.16, rise = lb * pitch, lo = y - over * pitch, A = la + (hip ? over : over * 0.6), Bw = lb + over, R = hip ? Math.max(0.01, la - lb) : A;
    const sl = Math.hypot(1, pitch), jit = 0.88 + r() * 0.24, col = [jit * (0.95 + r() * 0.1), jit, jit * (0.95 + r() * 0.1)], uo = r() * 7;
    const tile = (pts, dir) => poly(roof, pts, pts.map((p) => { const a = (p[0] - c[0]) * ax[0] + (p[2] - c[1]) * ax[1], b = (p[0] - c[0]) * bx[0] + (p[2] - c[1]) * bx[1]; return dir ? [b / 3.2 + uo, -(Math.abs(a)) * sl / 2.8] : [a / 3.2 + uo, -(Math.abs(b)) * sl / 2.8]; }), col);
    for (const s of [1, -1]) {
      const e0 = P(-A * s, Bw * s, lo + t), e1 = P(A * s, Bw * s, lo + t), r1 = P(R * s, 0, y + rise + t), r0 = P(-R * s, 0, y + rise + t); tile([e0, e1, r1, r0]);
      poly(trim, [P(-A * s, Bw * s, lo), P(A * s, Bw * s, lo), e1, e0], null, lin(0x8a5a40));                                          // eave edge
      poly(trim, [P(-A * s, lb * s, y), P(A * s, lb * s, y), P(A * s, Bw * s, lo), P(-A * s, Bw * s, lo)], null, lin(0xb09a7a));       // soffit
      if (hip) { tile([P(A * s, Bw * s, lo + t), P(A * s, -Bw * s, lo + t), P(R * s, 0, y + rise + t)], 1); poly(trim, [P(A * s, Bw * s, lo), P(A * s, -Bw * s, lo), P(A * s, -Bw * s, lo + t), P(A * s, Bw * s, lo + t)], null, lin(0x8a5a40)); }
      else {
        for (const q of [1, -1]) { const w = [P(A * s, Bw * q, lo), P(A * s, 0, y + rise), P(A * s, 0, y + rise + t), P(A * s, Bw * q, lo + t)]; poly(trim, q * s > 0 ? w : w.reverse(), null, lin(0x9c6a4c)); }   // verge
        const o = F.pos.length / 3, n = [ax[0] * s, ax[1] * s];                                                                             // gable wall
        for (const [b, yy] of [[-lb * s, y], [lb * s, y], [0, y + rise]]) { const p = P(la * s, b, yy); F.pos.push(...p); F.nor.push(n[0], 0, n[1]); F.cuv.push(0.02 + (b / lb + 1) * 0.05, 0.02 + (yy - y) * 0.03); F.met.push(b + H.seed * 9, yy - H.y); F.cell.push(L.blank, 0.1, H.stone ? 1 : 0, y + rise - yy); F.tint.push(...H.tint); F.accent.push(...H.accent); }
        F.idx.push(o, o + 2, o + 1);
      }
      const k = 0.17; poly(roof, [P(-R * s, k * s, y + rise + t - k * pitch + 0.05), P(R * s, k * s, y + rise + t - k * pitch + 0.05), P(R * s, 0, y + rise + t + 0.09), P(-R * s, 0, y + rise + t + 0.09)], [[0, 0.06], [2 * R / 0.35, 0.06], [2 * R / 0.35, 0.1], [0, 0.1]], col.map((v) => v * 1.12));   // ridge tiles
    }
    return y + rise + t;
  }
  function chimney(f, u, v, y0, y1, H) { const w = 0.55 + r() * 0.3; obox(trim, f, u, y0, v, w, y1 - y0, 0.5, H.tint.map((c) => c * 0.86)); obox(trim, f, u, y1, v, w + 0.16, 0.09, 0.66, PALE); for (const k of [-0.16, 0.16]) obox(trim, f, u + k, y1 + 0.09, v, 0.2, 0.32, 0.2, lin(0xb06a48)); }
  function balcony(f, u, y, w, plants) {
    const d = 0.95; obox(trim, f, u, y - 0.14, d / 2, w, 0.14, d, PALE); for (const k of [-1, 1]) obox(trim, f, u + k * (w / 2 - 0.2), y - 0.42, 0.25, 0.14, 0.28, 0.5, PALE);
    const bar = (a, v, su, sv, y0, h) => obox(trim, f, a, y0, v, su, h, sv, IRON);
    bar(u, d - 0.05, w, 0.05, y + 0.92, 0.045); bar(u, d - 0.05, w, 0.03, y + 0.1, 0.025); for (const k of [-1, 1]) { bar(u + k * (w / 2 - 0.025), d / 2, 0.05, d, y + 0.92, 0.045); for (let q = 0.16; q < d - 0.1; q += 0.19) bar(u + k * (w / 2 - 0.025), q, 0.02, 0.02, y, 0.93); }
    for (let q = -w / 2 + 0.05; q <= w / 2 - 0.04; q += 0.145) bar(u + q, d - 0.05, 0.02, 0.02, y, 0.93);
    if (plants) for (let q = -w / 2 + 0.35; q < w / 2 - 0.2; q += 0.55) if (r() < 0.75) { obox(trim, f, u + q, y, d - 0.24, 0.26, 0.24, 0.26, lin(0xa65a3a)); obox(trim, f, u + q, y + 0.24, d - 0.24, 0.34, 0.3, 0.34, lin(r() < 0.5 ? 0x3f6a2c : 0x56803a)); if (r() < 0.6) obox(trim, f, u + q + 0.04, y + 0.46, d - 0.2, 0.3, 0.12, 0.3, lin(pick([0xc63a44, 0xe27aa0, 0xe8e2d4, 0xd9552e]))); }
  }
  function awning(f, u, y, w, col) {         // striped canvas on an iron frame
    const n = Math.max(6, Math.round(w / 0.3)), d = 1.45, dr = 0.55;
    for (let i = 0; i < n; i++) { const a = u - w / 2 + w * i / n, b = a + w / n, c = i % 2 ? lin(0xefe8d8) : col, p = [at(f, a, y, 0.06), at(f, b, y, 0.06), at(f, b, y - dr, d), at(f, a, y - dr, d)];
      poly(trim, [p[3], p[2], p[1], p[0]], null, c); poly(trim, p, null, c.map((v) => v * 0.6)); const q = [at(f, a, y - dr, d), at(f, b, y - dr, d), at(f, b, y - dr - 0.2, d + 0.01), at(f, a, y - dr - 0.2, d + 0.01)]; poly(trim, [q[3], q[2], q[1], q[0]], null, c); poly(trim, q, null, c.map((v) => v * 0.6)); }
    for (const k of [-1, 1]) obox(trim, f, u + k * (w / 2 - 0.03), y - dr - 0.03, d / 2, 0.03, 0.03, d, IRON);
  }

  const houses = []; let lastTint = -1;
  // a house: f = frame at the middle of its front foot (street level y), body goes back by d
  function house(x, z, n, y, w, d, st, { shops = 0, stoneK = 0.16, free = false, tintI = -1, roofKind = null } = {}) {
    if (Math.hypot(x - keepOff[0], z - keepOff[1]) < 24) return;
    let ti = tintI; while (ti < 0 || (ti === lastTint && tintI < 0)) ti = (r() * STUCCO.length) | 0; lastTint = ti;
    const T = [n[1], -n[0]], f = { x, z, T, n }, H = { tint: STUCCO[ti].map((c) => c * (0.92 + r() * 0.12)), accent: pick(SHUTTER), stone: r() < stoneK, seed: r(), y };
    const c = [x - n[0] * d / 2, z - n[1] * d / 2]; let lo = y;
    for (const [a, b] of [[-w / 2, 0], [w / 2, 0], [-w / 2, -d], [w / 2, -d]]) { const p = at(f, a, 0, b); lo = Math.min(lo, groundHeight(p[0], p[2])); }
    const g = 3.35, up = 2.95 + r() * 0.2, bays = Math.max(2, Math.round(w / 2.9)), sb = Math.max(2, Math.round(d / 3.1)), top = y + g + (st - 1) * up, style = pick([L.open, L.open, L.fine, L.fine, L.arch]);
    const win = () => { const q = r(); return q < 0.62 ? style : q < 0.8 ? (style === L.arch ? L.arch : L.closed) : style === L.arch ? L.arch : L.half; };
    const door = (r() * bays) | 0, bal = st > 1 && r() < 0.6 ? 1 + ((r() * (st - 1)) | 0) : 0, bk = (r() * bays) | 0, wide = bays > 2 && r() < 0.45, parapet = roofKind === 'flat';
    const ground = Array.from({ length: bays }, (_, i) => (i === door ? L.door : shops ? (r() < 0.5 ? L.shop : L.cafe) : r() < 0.2 ? L.store : r() < 0.7 ? L.grille : L.small)), base = ground.slice(), isBal = (s, i) => s === bal && (wide ? i > 0 && i < bays - 1 || bays === 3 && i === 1 : i === bk);
    const plinth = { h: y - lo + 1.2, cells: Array(bays).fill(L.blank), stone: 1 }, rows = [plinth, { h: g, cells: base }];
    for (let s = 1; s < st; s++) rows.push({ h: up, cells: Array.from({ length: bays }, (_, i) => (isBal(s, i) ? L.french : s === st - 1 && r() < 0.12 ? L.small : win())) });
    if (parapet) rows.push({ h: 0.85, cells: Array(bays).fill(L.blank) });
    const side = (blind) => [{ ...plinth, cells: Array(sb).fill(L.blank) }, ...rows.slice(1).map((q, s) => ({ h: q.h, cells: Array.from({ length: sb }, () => (blind || s >= st ? L.blank : r() < 0.45 ? L.blank : s === 0 ? L.small : r() < 0.1 ? L.worn : r() < 0.3 ? L.small : win())) }))];
    const y0 = lo - 1.2; face([x, z], n, w, y0, rows, H); face([x - n[0] * d, z - n[1] * d], [-n[0], -n[1]], w, y0, [{ ...plinth }, ...rows.slice(1).map((q, s) => ({ h: q.h, cells: Array.from({ length: bays }, () => (s && s < st && r() < 0.7 ? win() : L.blank)) }))], H);
    for (const s of [1, -1]) face([c[0] + T[0] * s * w / 2, c[1] + T[1] * s * w / 2], [T[0] * s, T[1] * s], d, y0, side(!free && r() < 0.5), H);
    // mouldings, corner stones, gutter + downpipe
    const mould = H.stone ? lin(0xcbbd9f) : PALE; obox(trim, f, 0, y + g - 0.1, 0.02, w + 0.06, 0.16, 0.12, mould); obox(trim, f, 0, top - 0.24, 0.05, w + 0.12, 0.24, 0.2, mould);
    if (!H.stone && r() < 0.4) for (const s of [-1, 1]) for (let q = y, k = 0; q < top - 0.4; q += 0.42, k++) obox(trim, f, s * (w / 2 - (k % 2 ? 0.15 : 0.22)), q + 0.02, 0.01, k % 2 ? 0.3 : 0.44, 0.38, 0.07, mould);
    obox(trim, f, w / 2 - 0.12, y + 0.1, 0.1, 0.09, top - y - 0.1, 0.09, lin(0x7a5a44));
    for (let s = 1; s < st; s++) if (s === bal) { const cw = w / bays, sp = Array.from({ length: bays }, (_, i) => i).filter((i) => isBal(s, i)); if (sp.length) balcony(f, ((sp[0] + sp[sp.length - 1] + 1) / 2 - bays / 2) * cw, y + g + (s - 1) * up + 0.02, sp.length * cw - (sp.length > 1 ? 0.5 : 0.9), r() < 0.7); }
    if (shops) { const cw = w / bays, col = lin(pick([0xb4372c, 0x2f5f86, 0x3b6b4a, 0xc98a2e])); base.forEach((l, i) => { if (l === L.shop || l === L.cafe) awning(f, (i + 0.5 - bays / 2) * cw, y + 2.95, cw - 0.2, col); }); }
    // roof
    let ridge = top;
    if (parapet) { const t = top + 0.85; poly(trim, [at(f, -w / 2, top, 0), at(f, w / 2, top, 0), at(f, w / 2, top, -d), at(f, -w / 2, top, -d)], null, lin(0xa9694a)); for (const [u, v, su, sv] of [[0, -0.12, w, 0.24], [0, -d + 0.12, w, 0.24], [-w / 2 + 0.12, -d / 2, 0.24, d], [w / 2 - 0.12, -d / 2, 0.24, d]]) { obox(trim, f, u, top, v, su - 0.02, 0.84, sv - 0.02, H.tint); obox(trim, f, u, t, v, su + 0.1, 0.07, sv + 0.1, PALE); }
      for (const u of [-w * 0.32, w * 0.32]) for (const v of [-d * 0.3, -d * 0.75]) obox(trim, f, u, top, v, 0.13, 2.4, 0.13, WOOD); for (let v = -d * 0.8; v < -d * 0.22; v += 0.5) obox(trim, f, 0, top + 2.4, v, w * 0.8, 0.1, 0.09, WOOD); }   // roof terrace with a pergola
    else { const along = w >= d * 0.75; ridge = pitched(c, along ? T : n, (along ? w : d) / 2, (along ? d : w) / 2, top, H, { hip: roofKind === 'hip', pitch: 0.36 + r() * 0.14 });
      for (let k = 1 + (r() * 2 | 0); k-- > 0;) chimney(f, (r() - 0.5) * w * 0.7, -d * (0.25 + r() * 0.5), top - 0.2, ridge + 0.35 + r() * 0.4, H); }
    houses.push({ f, w, d, y, top }); return { f, top, ridge, H };
  }

  // ---- streets: level lines of the hill, resampled by arc length. Street = paved ribbon with a retaining wall on the sea side
  const rowsAt = [];
  function contour(h, zA, zB) {
    const p = []; let x = 466;
    for (let z = zA; z <= zB; z += 2) { let q = 466; while (q < 640 && groundHeight(q, z) < h) q += 0.7; p.push([q, z]); }
    const sm = p.map((_, i) => { let a = 0, n = 0; for (let k = -7; k <= 7; k++) { const q = p[clamp(i + k, 0, p.length - 1)], w = 8 - Math.abs(k); a += q[0] * w; n += w; } return [Math.max(a / n, 468), p[i][1]]; });
    const out = []; let acc = 0; for (let i = 1; i < sm.length; i++) { const [a, b] = [sm[i - 1], sm[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); while (acc <= l) { const k = acc / l; out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); acc += 1; } acc -= l; }
    return out.filter((q) => q[0] < 625);
  }
  function street(p, W = 4.2) {
    const N = p.length, nr = p.map((_, i) => { const a = p[Math.max(0, i - 2)], b = p[Math.min(N - 1, i + 2)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; });   // towards the sea
    let y = p.map((q, i) => Math.max(...[-W / 2, 0, W / 2].map((o) => groundHeight(q[0] + nr[i][0] * o, q[1] + nr[i][1] * o))));
    y = y.map((_, i) => Math.max(...y.slice(Math.max(0, i - 4), i + 5))); y = y.map((_, i) => { const s = y.slice(Math.max(0, i - 6), i + 7); return s.reduce((a, b) => a + b, 0) / s.length + 0.3; });
    const col = [1, 1, 1], P = (i, o, yy) => [p[i][0] + nr[i][0] * o, yy, p[i][1] + nr[i][1] * o];
    for (let i = 0; i < N - 1; i++) { const j = i + 1, q = [P(i, W / 2, y[i]), P(j, W / 2, y[j]), P(j, -W / 2 - 0.6, y[j]), P(i, -W / 2 - 0.6, y[i])]; poly(pave, q, q.map((a) => [a[0] / 4, a[2] / 4]), col);
      const o = W / 2 + 0.35, g = Math.min(groundHeight(...[0, 2].map((k) => P(i, o, 0)[k])), groundHeight(...[0, 2].map((k) => P(j, o, 0)[k]))) - 0.8, tw = 0.85;    // wall: outer face, inner face, coping
      const uv = (a, b, c, d) => [[i / 2.9, a / 3], [j / 2.9, b / 3], [j / 2.9, c / 3], [i / 2.9, d / 3]];
      poly(stone, [P(i, o, g), P(j, o, g), P(j, o, y[j] + tw), P(i, o, y[i] + tw)], uv(g, g, y[j] + tw, y[i] + tw), col); poly(stone, [P(j, W / 2, y[j]), P(i, W / 2, y[i]), P(i, W / 2, y[i] + tw), P(j, W / 2, y[j] + tw)], uv(0, 0, tw, tw), col);
      poly(stone, [P(i, o + 0.05, y[i] + tw + 0.01), P(j, o + 0.05, y[j] + tw + 0.01), P(j, W / 2 - 0.05, y[j] + tw + 0.01), P(i, W / 2 - 0.05, y[i] + tw + 0.01)], uv(0, 0, 0.15, 0.15), [1.15, 1.12, 1.05]); }
    for (let i = 9; i < N; i += 17) { const f = { x: p[i][0], z: p[i][1], T: [nr[i][1], -nr[i][0]], n: nr[i] }; obox(trim, f, 0, y[i], W / 2 - 0.2, 0.08, 3.6, 0.08, IRON); obox(trim, f, 0, y[i] + 3.55, W / 2 - 0.45, 0.05, 0.05, 0.5, IRON); const q = at(f, 0, y[i] + 3.4, W / 2 - 0.65); lamps.push(q); }
    return { p, nr, y, W };
  }
  const LEVELS = [13, 21.5, 30, 38.5];
  for (const [k, h] of LEVELS.entries()) rowsAt.push(street(contour(h, -526 + k * 4, -352 - k * 8)));
  // stairs up to the next street, houses keep clear of them
  const clear = rowsAt.map(() => []);
  for (let k = 0; k < rowsAt.length - 1; k++) for (const fr of [0.14, 0.4, 0.66, 0.9]) {
    const A = rowsAt[k], B = rowsAt[k + 1], i = Math.round(fr * (A.p.length - 1)); let j = 0, best = 1e9; B.p.forEach((q, m) => { const d = Math.hypot(q[0] - A.p[i][0], q[1] - A.p[i][1]); if (d < best) { best = d; j = m; } });
    const a = [A.p[i][0] - A.nr[i][0] * A.W / 2, A.p[i][1] - A.nr[i][1] * A.W / 2], b = [B.p[j][0] + B.nr[j][0] * (B.W / 2 - 0.2), B.p[j][1] + B.nr[j][1] * (B.W / 2 - 0.2)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), dy = B.y[j] - A.y[i]; if (l > 34 || l < 6 || dy < 3) continue;
    clear[k].push(i); const n = Math.round(dy / 0.19), f = { x: a[0], z: a[1], n: [dx / l, dz / l], T: [dz / l, -dx / l] };
    for (let q = 0; q < n; q++) obox(stone, f, 0, A.y[i] + dy * (q + 1) / n - 1.6, l * (q + 0.5) / n, 2.0, 1.6, l / n + 0.02, [1.08, 1.05, 1], 2.9);
    for (const s of [-1, 1]) for (let q = 0; q < 8; q++) obox(stone, f, s * 1.15, A.y[i] + dy * q / 8 - 1.4, l * (q + 0.5) / 8, 0.3, dy / 8 + 2.1, l / 8 + 0.02, [1, 1, 1], 2.9);
  }
  const gaps = [];
  rowsAt.forEach((R, k) => { const N = R.p.length, pg = [0.1, 0.16, 0.26, 0.42][k];
    for (let s = 3; s < N - 4;) { if (r() < pg) { const g = 4 + r() * 7; gaps.push([R, Math.round(s + g / 2)]); s += g; continue; }
      const w = 5.4 + r() * 4.2, i = Math.min(N - 1, Math.round(s + w / 2)), d = 7 + r() * 2.2, bl = clear[k].find((q) => Math.abs(q - i) < w / 2 + 1.7); if (bl != null) { s = Math.max(s + 1, bl + 1.8); continue; } if (s + w > N) break;
      const y = Math.min(R.y[Math.max(0, i - 3)], R.y[Math.min(N - 1, i + 3)]) - 0.02, o = -R.W / 2; house(R.p[i][0] + R.nr[i][0] * o, R.p[i][1] + R.nr[i][1] * o, R.nr[i], y, w + 0.25, d, 2 + (r() * (k < 2 ? 2.3 : 1.7) | 0), { roofKind: r() < 0.14 ? 'flat' : r() < 0.3 ? 'hip' : null }); s += w; } });
  // waterfront row, then two flat streets behind it on the reclaimed land
  const run = (x, z0, z1, opt) => { for (let z = z0; z < z1 - 3.5;) { let w = 5.6 + r() * 3.8; if (z1 - z - w < 4.5) w = z1 - z; house(x, z + w / 2, [-1, 0], 1.5, w + 0.02, 8.5 + r(), opt.st(), { ...opt, roofKind: r() < 0.12 ? 'flat' : null }); z += w; } };
  run(456, -505, -466, { st: () => 3 + (r() * 2 | 0), shops: 1 }); run(456, -396, -349, { st: () => 3 + (r() * 2 | 0), shops: 1 }); run(456, -427, -414, { st: () => 3, shops: 1 });
  run(480, -424, -388, { st: () => 3 + (r() * 2 | 0) }); run(480, -384, -350, { st: () => 2 + (r() * 2 | 0) }); run(503, -404, -350, { st: () => 2 + (r() * 2.5 | 0) });
  house(455, -405, [-1, 0], 1.5, 15, 8.5, 2, { shops: 1, tintI: 6, free: true, roofKind: 'hip' });   // harbour office
  // church: gabled nave with portal and rose window, stone campanile with an open belfry
  { const H = { tint: lin(0xeed9ae), accent: pick(SHUTTER), stone: false, seed: 0.3, y: 1.5 }, n = [-1, 0], w = 12.5, d = 19, x = 465, z = -452.5, f = { x, z, n, T: [0, 1] }, top = 11.5, b = L.blank;
    const rows = (c) => [{ h: 1.6, cells: c.map(() => b), stone: 1 }, ...[[3.6, 1], [3.2, 0], [3.2, 0]].map(([h, g]) => ({ h, cells: c.map((q) => (g ? q[0] : q[1])) }))];
    face([x, z], n, w, -0.1, rows([[b, L.arch], [b, b], [L.door, b], [b, b], [b, L.arch]].map((q) => [q[0], b])), H); face([x + d, z], [1, 0], w, -0.1, rows(Array(4).fill([b, b])), H);
    for (const s of [1, -1]) face([x + d / 2, z + s * w / 2], [0, s], d, -0.1, rows(Array(6).fill([b, L.arch])), H);
    pitched([x + d / 2, z], [1, 0], d / 2, w / 2, top, H, { pitch: 0.42, over: 0.35 });
    for (const s of [-1, 1]) for (const u of [0.96, 0.42]) obox(trim, f, s * u * w / 2, 1.5, 0.06, 0.55, top - 1.7, 0.16, PALE);                                      // pilasters
    obox(trim, f, 0, top - 0.3, 0.12, w + 0.5, 0.35, 0.35, PALE); obox(trim, f, 0, 5.4, 0.1, 3.4, 0.22, 0.3, PALE); for (let k = 0; k < 3; k++) obox(stone, f, 0, 1.4, 0.4 + (2 - k) * 0.35, 4.6 + (2 - k) * 0.7, 0.16 * (k + 1), 0.7, [1.2, 1.16, 1.08], 2.9);
    for (const [R, dep, col] of [[1.25, 0.1, PALE], [0.98, 0.14, lin(0x151a22)]]) { const pts = Array.from({ length: 20 }, (_, i) => at(f, Math.cos(i / 10 * Math.PI) * R, 8.4 + Math.sin(i / 10 * Math.PI) * R, dep)); poly(trim, pts, null, col); }   // rose window
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI, c = Math.cos(a), s = Math.sin(a), q = (t, k) => at(f, c * t - s * k, 8.4 + s * t + c * k, 0.17); poly(trim, [q(-0.98, -0.04), q(0.98, -0.04), q(0.98, 0.04), q(-0.98, 0.04)], null, PALE); }
    const tx = 471, tz = -438.5, S = { ...H, stone: true, tint: [1, 1, 1] }, tw = 5.2;
    for (const q of [[-1, 0], [1, 0], [0, 1], [0, -1]]) { const e = [tx + q[0] * tw / 2, tz + q[1] * tw / 2]; face(e, q, tw, -0.5, [{ h: 5, cells: [b, b] }, { h: 5, cells: [L.small] }, { h: 5, cells: [b, b] }, { h: 4.5, cells: [L.small] }, { h: 4.2, cells: [L.loggia, L.loggia] }], S); }
    const g = { x: tx, z: tz, n, T: [0, 1] }; for (const [y, e, h] of [[8.9, 0.25, 0.25], [18.9, 0.35, 0.3], [23.1, 0.7, 0.4]]) obox(trim, g, 0, y, 0, tw + e, h, tw + e, PALE);
    const apex = pitched([tx, tz], [1, 0], tw / 2, tw / 2, 23.5, S, { hip: true, pitch: 1.15, over: 0.3 }); obox(trim, g, 0, apex - 0.2, 0, 0.09, 1.7, 0.09, IRON); obox(trim, g, 0, apex + 0.85, 0, 0.8, 0.09, 0.09, IRON);
    for (const [R, dep, col] of [[1.05, 0.06, PALE], [0.9, 0.08, lin(0xf4f0e4)]]) poly(trim, Array.from({ length: 24 }, (_, i) => at({ ...g, x: tx - tw / 2 }, Math.cos(i / 12 * Math.PI) * R, 16.6 + Math.sin(i / 12 * Math.PI) * R, dep)), null, col);   // clock
    for (const [a, l] of [[1.05, 0.72], [2.6, 0.5]]) { const h = { ...g, x: tx - tw / 2 }, q = (t, k) => at(h, Math.cos(a) * t - Math.sin(a) * k, 16.6 + Math.sin(a) * t + Math.cos(a) * k, 0.1); poly(trim, [q(0, -0.04), q(l, -0.03), q(l, 0.03), q(0, 0.04)], null, IRON); } }

  // ---- promenade and squares: paving, cafe tables under parasols, benches, planters
  const flat = (x0, z0, x1, z1, y) => { const q = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]]; poly(pave, q, q.map((a) => [a[0] / 4, a[2] / 4]), [1.05, 1.03, 1]); };
  flat(440.5, -509, 457, -346, 1.575); flat(457, -430, 520, -346, 1.52); flat(457, -466, 474, -430, 1.53);
  const W0 = { x: 0, z: 0, T: [0, 1], n: [-1, 0] }, tube = (x, y, z, r0, r1, h, col, n = 10) => { for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, b = (i + 1) / n * 2 * Math.PI, p = (t, R, yy) => [x + Math.cos(t) * R, yy, z + Math.sin(t) * R]; poly(trim, [p(b, r0, y), p(a, r0, y), p(a, r1, y + h), p(b, r1, y + h)], null, col); if (r1 > 0.02) poly(trim, [p(b, r1, y + h), p(a, r1, y + h), [x, y + h, z]], null, col); } };
  for (const [z0, z1] of [[-500, -468], [-394, -352]]) for (let z = z0 + 3; z < z1; z += 5.4 + r() * 2) { if (r() < 0.2) continue; const x = 450.6 + r() * 0.8, c = lin(pick([0xf1ead9, 0xe9dcc0, 0xb9503c, 0x35618a]));
    tube(x, 1.575, z, 0.05, 0.05, 2.5, WOOD, 6); for (let i = 0; i < 8; i++) { const p = (k, R, y) => [x + Math.cos(k / 4 * Math.PI) * R, y, z + Math.sin(k / 4 * Math.PI) * R], a = p(i, 1.5, 3.62), b = p(i + 1, 1.5, 3.62), t = [x, 4.12, z]; poly(trim, [b, a, t], null, c); poly(trim, [a, b, t], null, c.map((v) => v * 0.55)); }
    for (const [ox, oz] of [[0, -0.95], [0, 0.95]]) { const tx = x + ox, tz = z + oz; tube(tx, 1.575, tz, 0.03, 0.03, 0.72, IRON, 5); tube(tx, 2.29, tz, 0.36, 0.36, 0.035, lin(0xe5dfd2), 12);
      for (const s of [-1, 1]) { const f = { ...W0, x: tx + s * 0.62, z: tz, n: [-s, 0], T: [0, s] }; seats.push([f.x, 2.045, tz, -s * Math.PI / 2]); obox(trim, f, 0, 2.0, 0, 0.42, 0.045, 0.42, WOOD); obox(trim, f, 0, 2.05, -0.2, 0.42, 0.44, 0.035, WOOD); for (const a of [-0.18, 0.18]) for (const b of [-0.18, 0.18]) obox(trim, f, a, 1.575, b, 0.03, 0.43, 0.03, IRON); } } }
  for (let z = -489; z < -352; z += 14) { const f = { ...W0, x: 444.6, z }; for (const u of [-0.45, 0.45]) seats.push([444.57, 2.05, z + u, -Math.PI / 2, 1]); obox(trim, f, 0, 1.99, 0, 1.8, 0.06, 0.45, WOOD); obox(trim, f, 0, 2.1, -0.24, 1.8, 0.4, 0.05, WOOD); for (const u of [-0.75, 0.75]) obox(trim, f, u, 1.575, 0, 0.08, 0.42, 0.42, IRON); }
  for (let z = -492; z < -350; z += 14) { tube(446.4, 1.575, z + 3.5, 1.0, 1.05, 0.4, lin(0xb9ae98), 14); }

  // ---- greenery: palms on the promenade, cypresses / olives / bushes in the gaps and gardens
  const plant = (geo, list, mat, to = group) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color(); m.count = list.length;
    list.forEach(([x, y, z, s, sy], i) => { M.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(UP, r() * 6.28), new THREE.Vector3(s, sy ?? s, s)); m.setMatrixAt(i, M); m.setColorAt(i, C.setHSL(0.24 + r() * 0.06, 0.25, 0.85 + r() * 0.3)); }); m.computeBoundingSphere(); m.name = 'townTrees'; to.add(m); return m; };
  const palms = [], cyp = [], olive = [], bush = []; for (let z = -492; z < -350; z += 14) palms.push([446.4, 1.7, z + 3.5, 0.95 + r() * 0.3]); for (const z of [-463, -431]) palms.push([459, 1.5, z, 1.3]);
  const ok = (x, z, m) => !houses.some((h) => { const dx = x - h.f.x, dz = z - h.f.z, u = dx * h.f.T[0] + dz * h.f.T[1], v = -(dx * h.f.n[0] + dz * h.f.n[1]); return Math.abs(u) < h.w / 2 + m && v > -m && v < h.d + m; }) && !rowsAt.some((R) => R.p.some((p) => Math.hypot(p[0] - x, p[1] - z) < 2.6 + m));
  for (const [R, i] of gaps) for (let k = 0; k < 3; k++) { const j = clamp(i + (r() * 5 - 2 | 0), 0, R.p.length - 1), o = -R.W / 2 - 1.5 - r() * 6, x = R.p[j][0] + R.nr[j][0] * o, z = R.p[j][1] + R.nr[j][1] * o; if (ok(x, z, 0.5)) (r() < 0.55 ? cyp : olive).push([x, groundHeight(x, z) - 0.3, z, 0.7 + r() * 0.6]); }
  for (let k = 0; k < 900; k++) { const x = 462 + r() * 156, z = -528 + r() * 190; const h = groundHeight(x, z); if (h < 2.5 || !ok(x, z, 0.9)) continue; const q = r(); if (q < 0.16) cyp.push([x, h - 0.3, z, 0.6 + r() * 0.7]); else if (q < 0.42) olive.push([x, h - 0.3, z, 0.55 + r() * 0.6]); else if (q < 0.75) bush.push([x, h - 0.15, z, 0.6 + r() * 0.6]); }
  const trees = greenery(); plant(palmGeometry(22, 13), palms, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  // full crowns from close by, the few-card ones from across the bay
  const lod = new THREE.LOD(); lod.position.set(540, 0, -430); group.add(lod);
  const [full, few] = [[trees.near, 0], [trees.far, 260]].map(([, from]) => { const g = new THREE.Group(), wrap = new THREE.Group(); g.position.copy(lod.position).negate(); wrap.add(g); lod.addLevel(wrap, from, 0.1); return g; });
  [cyp, olive, bush].forEach((list, k) => { const m = plant(trees.near[k], list, trees.material, full), f = new THREE.InstancedMesh(trees.far[k], trees.material, m.instanceMatrix.count);   // same places, turns and colours
    f.instanceMatrix = m.instanceMatrix; f.instanceColor = m.instanceColor; f.count = m.count; f.boundingSphere = m.boundingSphere; f.name = m.name; few.add(f); });

  // ---- bougainvillea: mats of leaves and flowers climbing the fronts
  { const pos = [], nor = [], col = [], FL = [[0.55, 0.02, 0.22], [0.66, 0.05, 0.32], [0.42, 0.01, 0.2]], LF = [[0.05, 0.13, 0.03], [0.08, 0.19, 0.045]];
    for (let i = 0; i < 150; i++) { const a = r() * 6.28, R = Math.sqrt(r()) * 0.5, x = Math.cos(a) * R, y = Math.sin(a) * R, z = (0.25 - R * R) * 1.4 * r(), s = 0.05 + r() * 0.05, t = r() * 6.28, c = r() < 0.55 ? pick(FL) : pick(LF), nx = (r() - 0.5) * 1.4, ny = r() * 0.9, l = Math.hypot(nx, ny, 1);
      for (const k of [0, 1, 2, 0, 2, 3]) { const b = t + k * Math.PI / 2; pos.push(x + Math.cos(b) * s, y + Math.sin(b) * s, z + (k % 2) * 0.05); nor.push(nx / l, ny / l, 1 / l); col.push(...c); } }
    const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
    const list = []; for (const h of houses) if (r() < 0.3) { const u = (r() < 0.5 ? -1 : 1) * (h.w / 2 - 0.9), H = 2.5 + r() * 3; for (let y = h.y + 0.6; y < Math.min(h.top - 0.5, h.y + H); y += 0.75) list.push([at(h.f, u + (r() - 0.5) * 0.9, y, 0.08), 1.5 + r() * 1.2, h.f]); if (r() < 0.6) for (let q = 0; q < 4; q++) list.push([at(h.f, u - Math.sign(u) * q * 0.8, h.y + 3.0 + r() * 0.5, 0.1), 1.3 + r() * 0.6, h.f]); }
    const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), Math.max(1, list.length)), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color(); m.count = list.length;
    list.forEach(([p, s, f], i) => { M.compose(new THREE.Vector3(...p), Q.setFromAxisAngle(UP, Math.atan2(f.n[0], f.n[1])), new THREE.Vector3(s, s, s)); m.setMatrixAt(i, M); m.setColorAt(i, C.setScalar(0.85 + r() * 0.4)); }); m.computeBoundingSphere(); group.add(m); }

  // ---- meshes
  const fg = new THREE.BufferGeometry(); for (const [k, n, a] of [['position', 'pos', 3], ['normal', 'nor', 3], ['cuv', 'cuv', 2], ['met', 'met', 2], ['cell', 'cell', 4], ['tint', 'tint', 3], ['accent', 'accent', 3]]) fg.setAttribute(k, new THREE.Float32BufferAttribute(F[n], a)); fg.setIndex(F.idx);
  const facade = facadeMaterial(mobile ? 256 : 512, mobile), S = mobile ? 256 : 512;
  const mesh = (B, mat, name) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3)); const m = new THREE.Mesh(g, mat); m.name = name; group.add(m); return m; };
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...o });
  const roofT = surface(S, 3.2, 2.8, TILES, 5 * S / 512, 41), stoneMat = std(surface(S, CW, CH, (P, q) => paintStone(P, CW, CH, q, 8), 12 * S / 512, 42)), paveMat = std(surface(S, 4, 4, PAVING, 10 * S / 512, 43));
  const fm = new THREE.Mesh(fg, facade); fm.name = 'townFacades'; group.add(fm);
  mesh(roof, std(roofT), 'townRoofs'); mesh(trim, std({ roughness: 0.82 }), 'townTrim'); mesh(stone, stoneMat, 'townWalls'); mesh(pave, paveMat, 'townPaving');
  // boxes [x0, y0, z0, x1, y1, z1] in one of these surfaces, for the quay and the moles
  const blocks = (list, mat, s) => { const B = buf(); for (const [x0, y0, z0, x1, y1, z1, c = 1] of list) obox(B, { x: 0, z: 0, T: [1, 0], n: [0, 1] }, (x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, [c, c, c], s); return mesh(B, mat, 'blocks'); };
  return { blocks, pave: paveMat, night: (k) => { facade.userData.U.uNight.value = k; }, lamps, stone: stoneMat, houses, seats };
}
