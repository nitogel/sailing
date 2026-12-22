// map.js - the real coast of Split, Brac, Hvar and Vis at 1:10 (heights 1:4.5, so the mountains still look like mountains). No three, runs in node.
// map.bin (made by tools/bake-map.py) = gzip of W x H heights in 0.1 m, row by row from the north-west corner, as zigzag residuals
// against left + up - upleft; all low bytes first, then all high bytes.
const W = 1262, H = 962, RES = 8;
export const MAP = { x0: -3900, z0: -5000, x1: -3900 + W * RES, z1: -5000 + H * RES };
const SEABED = -60;

const url = new URL('./map.bin', import.meta.url);
const file = url.protocol === 'file:' ? new Response(await (await import('node:fs/promises')).readFile(url)) : await fetch(url);
if (!file.ok) throw new Error('map.bin: ' + file.status);
const raw = new Uint8Array(await new Response(file.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
const h = new Int16Array(W * H);
for (let j = 0, k = 0; j < H; j++) for (let i = 0; i < W; i++, k++) {
  const z = raw[k] | raw[k + W * H] << 8, r = z & 1 ? -(z + 1 >> 1) : z >> 1;
  h[k] = r + (j ? (i ? h[k - 1] + h[k - W] - h[k - W - 1] : h[k - W]) : i ? h[k - 1] : 0);
}

// height (m, 0 = sea level) between the grid points
export function mapHeight(x, z) {
  const u = (x - MAP.x0) / RES - 0.5, v = (z - MAP.z0) / RES - 0.5, i = Math.floor(u), j = Math.floor(v);
  if (!(i >= 0 && j >= 0 && i < W - 1 && j < H - 1)) return SEABED;
  const k = j * W + i, a = u - i, b = v - j;
  return ((h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + W] * (1 - a) + h[k + W + 1] * a) * b) * 0.1;
}

// Hvar's waterfront is the marina quay; everything else follows from there
const LAT = 43.1715, LON = 16.4415, at = (lat, lon) => ({ x: 441 + (lon - LON) * 8119, z: -430 - (lat - LAT) * 11110 });
// kind: town (r = radius of the houses, n = how many), land, sea
export const PLACES = [
  ['Split', 43.5075, 16.445, 'town', 330, 420], ['Trogir', 43.5195, 16.251, 'town', 110, 90], ['Omiš', 43.4445, 16.692, 'town', 110, 80],
  ['Makarska', 43.2985, 17.018, 'town', 150, 130], ['Supetar', 43.3825, 16.553, 'town', 110, 80], ['Milna', 43.3265, 16.449, 'town', 80, 50],
  ['Bol', 43.2635, 16.656, 'town', 100, 70], ['Sutivan', 43.384, 16.479, 'town', 70, 40], ['Stari Grad', 43.183, 16.599, 'town', 100, 70],
  ['Jelsa', 43.1615, 16.694, 'town', 80, 55], ['Vis (town)', 43.0605, 16.186, 'town', 120, 80], ['Komiža', 43.0435, 16.092, 'town', 100, 70],
  ['Maslinica', 43.397, 16.209, 'town', 50, 25], ['Hvar (town)', 43.176, 16.4415, 'land'],
  ['Brač', 43.322, 16.64, 'land'], ['Hvar', 43.155, 16.72, 'land'], ['Vis', 43.042, 16.145, 'land'], ['Šolta', 43.373, 16.30, 'land'], ['Čiovo', 43.499, 16.30, 'land'],
  ['Biševo', 42.979, 16.012, 'land'], ['Šćedro', 43.09, 16.70, 'land'], ['Korčula', 42.948, 16.86, 'land'], ['Pakleni', 43.160, 16.375, 'land'], ['Biokovo', 43.335, 17.06, 'land'],
  ['Brački kanal', 43.43, 16.55, 'sea'], ['Hvarski kanal', 43.222, 16.60, 'sea'], ['Viški kanal', 43.10, 16.32, 'sea'], ['Splitska vrata', 43.335, 16.405, 'sea'], ['Kaštelanski zaljev', 43.532, 16.38, 'sea'],
].map(([name, lat, lon, kind, r, n]) => ({ name, kind, r, n, ...at(lat, lon) }));
