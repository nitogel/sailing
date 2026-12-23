// node tour.test.mjs
import assert from 'node:assert';
import { place, layout, link } from './tour.js';

assert.deepEqual(link({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 30, w: 10, h: 10 }), [5, 10, 5, 30], 'straight down where they overlap');
assert.deepEqual(link({ x: 0, y: 0, w: 10, h: 10 }, { x: 30, y: 30, w: 10, h: 10 }), [10, 10, 30, 30], 'corner to corner where they do not');

// the bottom row of a 1440 x 900 window: every label finds a spot inside the screen, clear of every element and label
const W = 1440, H = 900, over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const row = [[12, 206, 232], [224, 138, 128], [364, 672, 128], [1040, 84, 128], [1127, 70, 128], [1203, 226, 226]].map(([x, w, h]) => ({ x, w, h, y: H - 10 - h }));
const spots = layout(row.map(r => ({ w: 190, h: 70, r })), row, W, H);
assert(spots, 'everything fits');
spots.forEach((s, i) => {
  assert(s.x >= 0 && s.y >= 0 && s.x + s.w <= W && s.y + s.h <= H, 'on the screen');
  assert(![...row, ...spots.slice(0, i)].some(r => over(s, r)), 'covers nothing');
});
assert.equal(place(190, 70, row[0], [{ x: 0, y: 0, w: W, h: H }], [], W, H), null, 'says so when nothing is free');
console.log('tour ok');
