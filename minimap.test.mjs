import assert from 'node:assert/strict';
import { barb } from './minimap.js';
// wind barb feathers by speed: 'pennants barbs halves' (50 / 10 / 5 kn), read off the strokes it draws
const parts = (kn) => {
  const sub = []; let calm = 0;
  barb({ beginPath() {}, stroke() {}, fill() {}, arc() { calm++; }, moveTo() { sub.push([]); }, lineTo(x) { sub.at(-1).push(x); } }, kn);
  const k = sub.map(String), count = (v) => k.filter((s) => s === v).length;
  return calm ? 'calm' : [count('6.5,0'), count('6.5'), count('3.25')].join(' ');
};
for (const [kn, want] of [[1, 'calm'], [5, '0 0 1'], [10, '0 1 0'], [12.4, '0 1 0'], [12.6, '0 1 1'], [25, '0 2 1'], [50, '1 0 0'], [65, '1 1 1'], [105, '2 0 1']])
  assert.equal(parts(kn), want, kn + ' kn');
console.log('minimap ok');
