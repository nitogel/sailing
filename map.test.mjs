import assert from 'node:assert/strict';
import { MAP, PLACES, mapHeight } from './map.js';
const p = (n) => PLACES.find((q) => q.name === n), h = (n) => mapHeight(p(n).x, p(n).z);
for (const n of ['Brač', 'Hvar', 'Vis', 'Šolta', 'Čiovo', 'Biševo', 'Šćedro', 'Korčula']) assert(h(n) > 1, `${n} is land: ${h(n)}`);
for (const q of PLACES.filter((q) => q.kind === 'sea')) assert(h(q.name) < -8, `${q.name} is deep: ${h(q.name)}`);
assert(h('Biokovo') > 150, 'Biokovo is a mountain: ' + h('Biokovo'));
assert(mapHeight(0, 0) < -15, 'start in deep water'); assert.equal(mapHeight(MAP.x0 - 1, 0), -60); assert.equal(mapHeight(NaN, 0), -60);
// every coastal town has dry ground for houses and water a boat can come in on
for (const q of PLACES.filter((q) => q.kind === 'town')) {
  let dry = 0, deep = 0; for (let x = -q.r; x <= q.r; x += 8) for (let z = -q.r; z <= q.r; z += 8) { const y = mapHeight(q.x + x, q.z + z); if (y > 2) dry++; if (y < -5) deep++; }
  assert(dry > 30 && deep > 10, `${q.name}: ${dry} dry, ${deep} deep`);
}
console.log('map ok');
