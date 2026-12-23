// Server rules: honest races count, faked ones do not, and idle sockets cannot lock players out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session, ipKey, plausible } from './worker.js';
import { layoutCourse } from './course.js';
let now = 1e12; Date.now = () => now;
class Sock { constructor() { this.out = []; } send(d) { if (typeof d === 'string') this.out.push(JSON.parse(d)); } serializeAttachment(a) { this.att = structuredClone(a); } deserializeAttachment() { return this.att; } close(c, r) { this.closed = [c, r]; } }
globalThis.WebSocketPair = class { constructor() { this[0] = new Sock(); this[1] = Sock.last = new Sock(); } };
globalThis.Response = class { constructor(b, o) { Object.assign(this, o); } };
const session = (socks = []) => new Session({ getWebSockets: () => socks, acceptWebSocket() {}, blockConcurrencyWhile: f => f(), storage: { get: async () => null, put() {}, setAlarm() {}, deleteAlarm() {} } }, {});
const say = (S, w, m) => S.webSocketMessage(w, JSON.stringify(m));
const open = (S, ip, hello = true) => { S.fetch({ headers: new Map([['Upgrade', 'websocket'], ['CF-Connecting-IP', ip]]) }); const w = Sock.last; if (hello && !w.closed) say(S, w, { t: 'hello', name: 'x' }); return w; };

{ // every yacht in the menu is known to the server, or the others would see a sloop
  const ids = readFileSync('main.js', 'utf8').match(/FLEET = \{([^}]*)\}/)[1].match(/\w+(?=:)/g), S = session(); assert.ok(ids.length > 7);
  const me = open(S, '9.9.9.9'); ids.forEach((boat, i) => { say(S, open(S, '8.8.8.' + i, false), { t: 'hello', name: 'x', boat }); assert.equal(me.out.findLast(m => m.t === 'join').boat, boat); });
}

// ---- race ----
const course = { bx: 100, bz: -50, d: .7, s: .4, rot: 20, laps: 2 }, c = layoutCourse(100, -50, .7, .4, 20 * Math.PI / 180);
const L = { x: c.cx, z: c.cz }, W = c.wind, G = c.g1;
const start = async () => { const S = session(); await 0; await 0; const w = open(S, '1.1.1.1'), other = open(S, '2.2.2.2'); say(S, w, { t: 'race', op: 'call', course }); assert.equal(S.race.state, 'countdown'); now = S.race.startAt; return { S, w, other, e: () => S.race.e[S.peers.get(w).id] }; };
const at = (S, w, p) => say(S, w, { t: 'state', s: { x: p.x, z: p.z } });
const leg = (S, w, legIdx) => say(S, w, { t: 'race', op: 'progress', legIdx });
const fin = (S, w, ms) => say(S, w, { t: 'race', op: 'finish', ms });
{ // honest: sails every leg; 300 ms of lag is corrected
  const { S, w, e } = await start();
  now += 3000; at(S, w, L); leg(S, w, 1);
  for (const [i, p] of [[2, W], [3, G], [4, W]]) { now += 60000; at(S, w, { x: p.x + 80, z: p.z }); leg(S, w, i); assert.equal(e().l, i); }
  now += 60000; at(S, w, L); const t = now - S.race.startAt; fin(S, w, t - 300); assert.equal(e().f, t - 300);
}
{ // cheats
  const { S, w, e } = await start();
  now += 3000; at(S, w, W); leg(S, w, 1); assert.equal(e(), undefined, 'starts away from the line');
  at(S, w, L); leg(S, w, 1); assert.equal(e().l, 1);
  now += 60000; leg(S, w, 2); assert.equal(e().l, 1, 'claims a mark from the start line');
  at(S, w, W); leg(S, w, 4); assert.equal(e().l, 1, 'skips legs');
  leg(S, w, 2); assert.equal(e().l, 2); at(S, w, G); leg(S, w, 3); now += 1000; at(S, w, W); leg(S, w, 4); assert.equal(e().l, 4);
  fin(S, w, 60000); assert.equal(e().f, 0, 'finishes at the windward mark');
  now += 60000; at(S, w, L); fin(S, w, 21000); assert.equal(e().f, now - S.race.startAt - 2000, 'fake time is replaced by the server clock');
}
{ // teleports round the course faster than any boat
  const { S, w, e } = await start();
  now += 1000; at(S, w, L); leg(S, w, 1); now += 1000; at(S, w, W); leg(S, w, 2); assert.equal(e().l, 1);
}
{ // a reset leaves the race: the others sail on, she may start again, and with nobody left in it the race is gone
  const { S, w, other } = await start(), leave = x => { now += 1000; say(S, x, { t: 'race', op: 'leave' }); }, id = w.out[0].id;
  now += 3000; at(S, w, L); leg(S, w, 1); assert.ok(S.race.e[id]);
  leave(w); assert.equal(S.race.state, 'racing'); assert.equal(S.race.e[id], undefined, 'not on the board');
  leg(S, w, 1); assert.ok(S.race.e[id], 'back in from the start line'); leave(other); assert.ok(S.race, 'she is still racing');
  leave(w); assert.equal(S.race, null); assert.equal(other.out.at(-1).race, null, 'and everybody hears it');
  now += 5000; say(S, w, { t: 'race', op: 'call', course }); assert.equal(S.race.state, 'countdown', 'a new one can be called at once');
  leave(w); S.webSocketClose(other, 1000); assert.equal(S.race, null, 'the last one in it closed the page');
}
{ // a finish stays on the board
  const { S, w, other } = await start(), id = w.out[0].id; S.race.e[id] = { n: 'x', l: 4, o: 0, p: 0, f: 300000, x: 0 }; S.race.e[99] = { n: 'y', l: 2, o: 0, p: 0, f: 0, x: 0 };
  say(S, w, { t: 'race', op: 'leave' }); assert.equal(S.race.e[id].f, 300000);
}
for (const s of [.3, .4, 1]) { // a parked boat can never be at two neighbouring marks; one rounding at 60 m and reporting 5 s late at 9 m/s always counts
  const k = { ...course, s }, q = layoutCourse(k.bx, k.bz, k.d, s, k.rot * Math.PI / 180), T = 1e7, P = d => ({ x: q.cx + q.ux * d, z: q.cz + q.uz * d });
  for (let d = -400; d <= 1000; d += 2) { const n = [0, 1, 2].map(i => plausible(k, i, T, P(d))); assert.ok(!(n[1] && (n[0] || n[2])), `s ${s}: both ends from ${d} m`); }
  for (const [i, m] of [[1, q.wind], [2, q.g1], [2, q.g2]]) for (let a = 0; a < 6.3; a += .3) assert.ok(plausible(k, i, T, { x: m.x + 100 * Math.sin(a), z: m.z + 100 * Math.cos(a) }), `s ${s}: honest at ${i}`);
  for (const e of [q.pin, q.com]) assert.ok(plausible(k, 0, T, { x: e.x + q.ux * 60, z: e.z + q.uz * 60 }));
}
// ---- places ----
{
  const S = session(); await 0; await 0;
  const idle = Array.from({ length: 60 }, (_, i) => open(S, '10.0.0.' + i, false));      // sockets that never say hello
  assert.ok(S.peers.size <= 20); assert.ok(idle[0].closed); const me = open(S, '3.3.3.3'); assert.equal(me.out[0]?.t, 'welcome', 'a player still gets in');
  now += 11000; open(S, '3.3.3.4'); assert.equal(S.peers.size, 2, 'silent sockets are cleared');
  const many = Array.from({ length: 12 }, () => open(S, '4.4.4.4')); assert.equal(many.filter(w => w.closed).length, 2, 'ten per address');
  for (let i = 0; i < 40; i++) open(S, '5.0.0.' + i); assert.equal(S.readyCount(), 40); assert.equal(open(S, '6.6.6.6').closed[0], 1013);
  now += 100000; say(S, me, { t: 'ping', c: 1 }); assert.equal(me.att.seen, now); now += 100000; open(S, '6.6.6.6'); assert.equal(S.readyCount(), 2, 'ghosts leave, pinging players stay'); assert.ok(!me.closed);
  const woke = session([me]); assert.equal(woke.peers.get(me).ready, true); assert.equal(woke.peers.get(me).ip, '3.3.3.3');
}
assert.equal(ipKey('2001:db8::1'), '2001:db8:0:0'); assert.equal(ipKey('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2'); assert.equal(ipKey('1.2.3.4'), '1.2.3.4');
console.log('worker ok');
