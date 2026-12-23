// node resume.test.mjs
import assert from 'node:assert/strict';
import { resume } from './resume.js';

const full = { boat: 'sloop', at: { x: 12.5, z: -80, heading: 1.2, speed: 3 }, trim: { sheet: 0.4, mainReef: 2, jibFurl: 1, jibCar: -0.5, vang: 0.7, spinnaker: false },
  wind: { dir: 4, speed: 11 }, moored: true, fenders: true, anchor: { L: 30, x: 5, z: 6, down: true, set: 0.8 } };
assert.deepEqual(resume(JSON.stringify(full)), full, 'everything comes back');

const none = { boat: undefined, at: null, trim: {}, wind: null, moored: false, fenders: false, anchor: null };
for (const t of [null, '', '{"at":{"x":1', '7', 'null', '[]', '{}']) assert.deepEqual(resume(t), none, String(t));

const bad = (o) => resume(JSON.stringify({ ...full, ...o }));
assert.equal(bad({ at: { ...full.at, x: NaN } }).at, null, 'NaN is saved as null');
assert.equal(bad({ at: { ...full.at, z: '3' } }).at, null);
assert.equal(bad({ at: { ...full.at, speed: -2 } }).at.speed, 0, 'going astern: stopped');
assert.equal(bad({ wind: { dir: 1, speed: 90 } }).wind, null);
assert.deepEqual(bad({ trim: { sheet: 5, mainReef: 1, jibCar: null, engineOn: true } }).trim, { mainReef: 1 }, 'known and in range only');
assert.equal(bad({ anchor: { ...full.anchor, L: 0 } }).anchor, null, 'stowed');
console.log('resume ok');
