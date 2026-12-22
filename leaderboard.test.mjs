import assert from 'node:assert/strict';
import { rankEntries } from './leaderboard.js';
import { createClock } from './net.js';
const E = (i, l, f = 0, x = 0) => ({ i, n: 'b' + i, l, o: 0, p: 0, f, x });
const dist = { 1: 50, 2: 10, 3: 99, 4: 5, 5: 1, 6: 1 };
const r = rankEntries([E(1, 2), E(2, 2), E(3, 3), E(4, 0, 90000), E(5, 1, 0, 1), E(6, 0, 80000)], e => dist[e.i]);
assert.deepEqual(r.map(e => e.i), [6, 4, 3, 2, 1, 5]);   // finishers by time, then leg, then distance, dnf last
// clock: min-RTT sample wins; offset error <= rtt/2
let t = 1000; const c = createClock(() => t);
c.provisional(5000);                       // offset 4000
c.sample(1000, 1400, 5200 + 0);            // rtt 400, off = 5200+200-1400 = 4000
c.sample(2000, 2020, 6010 + 0);            // rtt 20, true off = 6010+10-2020 = 4000
assert.equal(c.offset, 4000);
c.sample(3000, 3500, 9999);                // slow sample ignored
assert.equal(c.offset, 4000); assert.ok(c.synced);
t = 7000; assert.equal(c.now(), 11000);
console.log('ok');
