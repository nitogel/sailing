import assert from 'node:assert/strict';
import { barb, placeLabels, chartPixel, sounding } from './minimap.js';
// wind barb feathers by speed: 'pennants barbs halves' (50 / 10 / 5 kn), read off the strokes it draws
const parts = (kn) => {
  const sub = []; let calm = 0;
  barb({ beginPath() {}, stroke() {}, fill() {}, arc() { calm++; }, moveTo() { sub.push([]); }, lineTo(x) { sub.at(-1).push(x); } }, kn);
  const k = sub.map(String), count = (v) => k.filter((s) => s === v).length;
  return calm ? 'calm' : [count('6.5,0'), count('6.5'), count('3.25')].join(' ');
};
for (const [kn, want] of [[1, 'calm'], [5, '0 0 1'], [10, '0 1 0'], [12.4, '0 1 0'], [12.6, '0 1 1'], [25, '0 2 1'], [50, '1 0 0'], [65, '1 1 1'], [105, '2 0 1']])
  assert.equal(parts(kn), want, kn + ' kn');
// labels: the more important of two touching ones stays, a later batch avoids the first
const box = (p, x, y = 0) => ({ p, x, y, w: 10, h: 5 }), taken = [];
assert.deepEqual(placeLabels([box(3, 0), box(1, 5), box(2, 40)], taken).map((l) => l.p), [1, 2]);
assert.deepEqual(placeLabels([box(0, 45), box(0, 0, 20)], taken).map((l) => l.y), [20]);
// the chart: shoal water is bluer, land is not blue, the coast is a dark line of the same width (2 px) at any zoom, flat ground is never a blot
const px = (h, g) => chartPixel(h, g, g, 0, [5, 20], 1, [0, 0, 0]);
assert.ok(px(-1, 0.01)[0] < px(-7, 0.01)[0] && px(-7, 0.01)[0] < px(-30.5, 0.01)[0]);
assert.ok(px(12, 0.01)[0] > px(12, 0.01)[2]);
for (const g of [0.02, 0.2, 2]) { let dark = 0; for (let i = -4; i < 5; i++) if (px(i * g, g)[2] < 120) dark++; assert.ok(dark >= 1 && dark <= 3, 'coast ' + dark + ' px at slope ' + g); }
assert.ok(px(-5, 0)[2] > 240);
assert.deepEqual([sounding(3.27), sounding(7), sounding(24.9)], [['3', '2'], ['7', '0'], ['24', '']]);
console.log('minimap ok');
