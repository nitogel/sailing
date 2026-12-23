// node course.test.mjs - course layout, the committee boat's flags, two hulls touching
import assert from 'node:assert/strict';
import { layoutCourse, signals, segSeg } from './course.js';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m}: ${a} != ${b}`);
{ // wind from the north (blows toward PI): the windward mark is north of the line, the pin to port = west, the committee boat east, the gate south
  const c = layoutCourse(0, 0, Math.PI);
  assert.ok(c.wind.z < c.cz && c.pin.x < c.cx && c.com.x > c.cx && c.g1.z > c.cz && c.g2.z > c.cz);
  assert.ok(c.off.x < c.wind.x, 'the offset mark is to port too, on the way down');
}
{ // start sequence: class flag 3:00-0:00, preparatory 2:00-1:00, recall while somebody is over, blue at the finish
  const on = (...a) => Object.entries(signals(...a)).filter(([, v]) => v).map(([k]) => k).join();
  assert.equal(on('setup', 180), ''); assert.equal(on('countdown', 180), 'cls'); assert.equal(on('countdown', 120.1), 'cls'); assert.equal(on('countdown', 120), 'cls,prep');
  assert.equal(on('countdown', 60.1), 'cls,prep'); assert.equal(on('countdown', 60), 'cls'); assert.equal(on('racing', 0), ''); assert.equal(on('racing', 0, true), 'recall');
  assert.equal(on('racing', 0, false, true), 'finish'); assert.equal(on('finished', 0), 'finish');
}
{ // hull against hull
  const o = {};
  assert.equal(segSeg(-1, 0, 1, 0, 0, -1, 0, 1, o), 0, 'crossing'); near(o.px, 0, 'where'); near(o.pz, 0, 'where');
  near(segSeg(0, 0, 0, 10, 3, 2, 3, 8, o), 3, 'side by side'); near(o.px, 0, 'on the first'); near(o.qx, 3, 'on the second');
  near(segSeg(0, 0, 0, 10, 0, 14, 5, 14, o), 4, 'bow on'); near(o.pz, 10, 'the bow'); near(o.qz, 14, 'her side');
  near(segSeg(0, 0, 0, 0, 3, 4, 3, 4, o), 5, 'two points');
}
console.log('course ok');
