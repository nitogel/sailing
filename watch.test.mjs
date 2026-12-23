// node watch.test.mjs
import assert from 'node:assert';
import { discAngle } from './watch.js';

const D = Math.PI / 180, lat = 43.17 * D;
for (const dec of [-23.4, 0, 23.4]) {   // winter, equinox, summer
  const at = H => { H *= D; const d = dec * D, el = Math.asin(Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(H));
    return [discAngle(Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(lat) - Math.cos(d) * Math.cos(H) * Math.sin(lat)), el), el]; };
  assert(Math.abs(at(0.01)[0]) < 0.1, 'noon on top');
  assert(Math.abs(at(179.99)[0] - 180) < 0.1, 'midnight at the bottom');
  let prev = -181;
  for (let H = -179.5; H < 180; H += 0.5) {
    const [a, el] = at(H);
    assert(a > prev && a - prev < 2, 'turns steadily forward'); prev = a;
    if (Math.abs(el) > 0.002) assert.equal(Math.abs(a) < 90, el > 0, 'sun in the window exactly while it is up');
  }
}
console.log('watch ok');
