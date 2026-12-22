// Cloudflare Worker: static assets + one global multiplayer session (Durable Object `Session`).
// Protocol: see net.js. Everything from clients is untrusted: sanitized, clamped, rate-limited.
const MAX_PEERS = 40, MAX_TEXT = 2048, MAX_BIN = 4096, SHOUT_R = 500;
const STATE_RATE = 20, BIN_RATE = 60;                       // per peer, per second (token bucket, burst = 1 s)
const BOATS = new Set(['sloop', 'hanse460', 'endeavour']);
// whitelisted state keys -> max abs value (position is big, angles/fractions small)
const STATE_KEYS = { x: 1e6, z: 1e6, h: 100, hl: 10, p: 10, v: 100, mt: 10, mf: 2, ma: 10, jt: 10, jf: 2, ja: 10, st: 10, sf: 2, sa: 10, mh: 2, jF: 2, sF: 2 };

// ---- shared race (single global race; server is the authority for the lifecycle) ----
const RACE_T = { countdown: 180, tail: 600, max: 2700, results: 120 };       // s: warning->start, after first finish, after start, results shown
const RACE_MIN_FINISH = 20000;                                               // ms: no 2-lap course is sailed faster
export function cleanCourse(c) {   // -> {bx,bz,d,s,rot,laps} or null. All numbers finite and in sane ranges.
  if (!c || typeof c !== 'object') return null;
  const ok = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!ok(c.bx, -1e6, 1e6) || !ok(c.bz, -1e6, 1e6) || !ok(c.d, -100, 100) || !ok(c.s, 0.3, 1.5) || !ok(c.rot, -180, 180) || !ok(c.laps, 1, 4)) return null;
  return { bx: c.bx, bz: c.bz, d: c.d, s: c.s, rot: c.rot, laps: Math.round(c.laps) };
}
// Pure lifecycle step: mutates r, returns true if something changed. T = timers (s).
export function raceTick(r, now, T = RACE_T) {
  if (!r) return false;
  const es = Object.values(r.e);
  if (r.state === 'countdown' && now >= r.startAt) { r.state = 'racing'; return true; }
  if (r.state === 'racing') {
    const done = es.length > 0 && es.every(e => e.f > 0 || e.x);
    if (done || (r.firstFin && now >= r.firstFin + T.tail * 1000) || now >= r.startAt + T.max * 1000) {
      r.state = 'finished'; r.endedAt = now; for (const e of es) if (!e.f) e.x = 1; return true;
    }
  }
  return false;
}
export const raceDeadline = (r, T = RACE_T) => !r ? 0 : r.state === 'countdown' ? r.startAt
  : r.state === 'racing' ? Math.min(r.startAt + T.max * 1000, r.firstFin ? r.firstFin + T.tail * 1000 : Infinity)
  : r.endedAt + T.results * 1000;

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
      return env.SESSION.get(env.SESSION.idFromName('global')).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

const fin = (v, lim, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : d);
export function cleanName(n, fallback) {
  const s = typeof n === 'string' ? n.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\ufeff<>&"'`\\]/g, '').trim().slice(0, 20).trim() : '';
  return s || fallback;
}
export function cleanState(s) {
  if (!s || typeof s !== 'object') return null;
  const o = {};
  for (const k in STATE_KEYS) o[k] = fin(s[k], STATE_KEYS[k]);
  return o;
}
function take(bucket, key, rate, now) { // token bucket on `bucket`; false = over limit
  const t = bucket[key + 'T'] ?? now, n = Math.min(rate, (bucket[key] ?? rate) + (now - t) * rate / 1000);
  bucket[key + 'T'] = now;
  if (n < 1) { bucket[key] = n; return false; }
  bucket[key] = n - 1; return true;
}

export class Session {
  constructor(ctx, env) {
    this.ctx = ctx; this.dbg = !!env.RACE_DEBUG;             // dev only (wrangler dev --var RACE_DEBUG:1): lets a call shorten the timers
    this.race = null; this.T = RACE_T;
    this.peers = new Map();                                 // ws -> {id,name,boat,ready,s,...buckets}
    this.wind = null; this.nextId = 1;
    for (const ws of ctx.getWebSockets()) {                 // woke from hibernation: identity lives in the attachment
      const a = ws.deserializeAttachment();
      if (a) this.peers.set(ws, { ...a, s: null });
    }
    ctx.blockConcurrencyWhile(async () => { this.wind = (await ctx.storage.get('wind')) ?? null; this.race = (await ctx.storage.get('race')) ?? null; this.T = (await ctx.storage.get('raceT')) ?? RACE_T; });
  }

  fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    if (this.peers.size >= MAX_PEERS) { server.close(1013, 'Server full (40 players)'); return new Response(null, { status: 101, webSocket: client }); }
    const id = this.allocId();
    const info = { id, name: 'Sailor-' + (1000 + Math.floor(Math.random() * 9000)), boat: 'sloop', ready: false };
    server.serializeAttachment({ id: info.id, name: info.name, boat: info.boat, ready: false });
    this.peers.set(server, { ...info, s: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  allocId() {
    const used = new Set([...this.peers.values()].map(p => p.id));
    for (let i = 0; i < 65535; i++) { const id = ((this.nextId + i - 1) % 65535) + 1; if (!used.has(id)) { this.nextId = id % 65535 + 1; return id; } }
    return 1; // unreachable with a 40 cap
  }

  send(ws, data) { try { ws.send(data); } catch {} }
  others(ws, data) { for (const [w, p] of this.peers) if (w !== ws && p.ready) this.send(w, data); }

  webSocketMessage(ws, msg) {
    const p = this.peers.get(ws); if (!p) return;
    const now = Date.now();
    if (typeof msg !== 'string') return this.binary(ws, p, msg, now);
    if (msg.length > MAX_TEXT) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      if (p.ready) return;
      p.name = cleanName(m.name, p.name); p.boat = BOATS.has(m.boat) ? m.boat : 'sloop'; p.ready = true;
      ws.serializeAttachment({ id: p.id, name: p.name, boat: p.boat, ready: true });
      const peers = [];
      for (const [w, q] of this.peers) if (w !== ws && q.ready) peers.push({ id: q.id, name: q.name, boat: q.boat, s: q.s });
      this.raceStep(now);
      this.send(ws, JSON.stringify({ t: 'welcome', id: p.id, peers, wind: this.wind, now, race: this.snap() }));
      this.others(ws, JSON.stringify({ t: 'join', id: p.id, name: p.name, boat: p.boat }));
      return;
    }
    if (!p.ready) return;
    if (m.t === 'ping') {
      if (take(p, 'pg', 4, now)) this.send(ws, JSON.stringify({ t: 'pong', c: typeof m.c === 'number' ? m.c : 0, now }));
    } else if (m.t === 'race') this.raceMsg(ws, p, m, now);
    else if (m.t === 'state') {
      if (!take(p, 'st', STATE_RATE, now)) return;
      const s = cleanState(m.s); if (!s) return;
      p.s = s; this.others(ws, JSON.stringify({ t: 'state', id: p.id, s }));
    } else if (m.t === 'wind') {
      if (!take(p, 'wd', 10, now)) return;
      const dir = fin(m.dir, 100), speed = fin(m.speed, 33);
      if (typeof m.dir !== 'number' || typeof m.speed !== 'number') return;
      this.wind = { dir, speed: Math.max(0, speed) };
      this.ctx.storage.put('wind', this.wind);
      this.others(ws, JSON.stringify({ t: 'wind', ...this.wind }));
    } else if (m.t === 'name') {
      if (!take(p, 'nm', 2, now)) return;
      p.name = cleanName(m.name, p.name);
      ws.serializeAttachment({ id: p.id, name: p.name, boat: p.boat, ready: true });
      this.others(ws, JSON.stringify({ t: 'name', id: p.id, name: p.name }));
    }
  }

  binary(ws, p, buf, now) {
    if (!p.ready || !(buf instanceof ArrayBuffer) || buf.byteLength < 2 || buf.byteLength > MAX_BIN) return;
    if (!take(p, 'bn', BIN_RATE, now)) return;
    const kind = new Uint8Array(buf, 0, 1)[0];
    if (kind !== 1 && kind !== 2) return;
    const out = new Uint8Array(buf.byteLength + 2);
    out[0] = kind; out[1] = p.id & 255; out[2] = p.id >> 8; out.set(new Uint8Array(buf, 1), 3);
    if (kind === 2) return this.others(ws, out);
    if (!p.s) return;                                       // shout needs a known position
    for (const [w, q] of this.peers) {
      if (w === ws || !q.ready || !q.s) continue;
      if (Math.hypot(q.s.x - p.s.x, q.s.z - p.s.z) <= SHOUT_R) this.send(w, out);
    }
  }

  // ---- race ----
  snap() {
    const r = this.race; if (!r) return null;
    const byId = new Map([...this.peers.values()].map(q => [q.id, q.name]));
    return { id: r.id, state: r.state, course: r.course, startAt: r.startAt, by: r.by, endedAt: r.endedAt || 0,
      e: Object.entries(r.e).map(([id, e]) => ({ i: +id, n: byId.get(+id) ?? e.n, l: e.l, o: e.o, p: e.p, f: e.f, x: e.x })) };
  }
  raceSave() {
    this.ctx.storage.put('race', this.race);
    const d = raceDeadline(this.race, this.T); this.race && Number.isFinite(d) ? this.ctx.storage.setAlarm(Math.max(d, Date.now() + 50)) : this.ctx.storage.deleteAlarm();
  }
  raceBroadcast() { const m = JSON.stringify({ t: 'race', race: this.snap(), now: Date.now() }); for (const [w, q] of this.peers) if (q.ready) this.send(w, m); }
  raceStep(now) { // run due transitions; persist + broadcast when something changed. Returns true if it did.
    const r = this.race; if (!r) return false;
    let ch = raceTick(r, now, this.T), again = ch;
    while (again) again = raceTick(r, now, this.T);
    if (r.state === 'finished' && now >= r.endedAt + this.T.results * 1000) { this.race = null; ch = true; }
    if (ch) { this.raceSave(); this.raceBroadcast(); }
    return ch;
  }
  alarm() { this.raceStep(Date.now()); if (this.race) this.raceSave(); }
  raceMsg(ws, p, m, now) {
    this.raceStep(now);
    const r = this.race, deny = reason => this.send(ws, JSON.stringify({ t: 'race', op: 'deny', reason }));
    if (m.op === 'call') {
      if (now - (p.rcT || 0) < 5000) return; p.rcT = now;
      if (r && r.state !== 'finished') return deny('Race already in progress');
      const course = cleanCourse(m.course); if (!course) return deny('Bad course');
      if (this.dbg && m.timing && typeof m.timing === 'object') this.T = { ...RACE_T, ...Object.fromEntries(Object.entries(m.timing).filter(([k, v]) => k in RACE_T && fin(v, 1e5) > 0)) };
      else this.T = RACE_T;
      this.ctx.storage.put('raceT', this.T);
      const startAt = now + this.T.countdown * 1000;
      this.race = { id: startAt, state: 'countdown', course, startAt, by: p.name, firstFin: 0, endedAt: 0, e: {} };
      this.raceSave(); this.raceBroadcast(); return;
    }
    if (!r || r.state !== 'racing' || !take(p, 'rp', 4, now)) return;
    const last = 2 * r.course.laps;
    let e = r.e[p.id];
    if (m.op === 'progress') {
      const l = Math.round(fin(m.legIdx, 100, -1));
      if (l < 0 || l > last || (e && (e.f || l < e.l))) return;
      const o = m.ocs === true ? 1 : 0, pn = m.penalty === true ? 1 : 0;
      if (!e) { if (l > 1 && !this.dbg) return; if (l < 1 && !o) return; e = r.e[p.id] = { n: p.name, l: 0, o: 0, p: 0, f: 0, x: 0 }; }
      if (e.l === l && e.o === o && e.p === pn) return;
      e.l = l; e.o = o; e.p = pn;
    } else if (m.op === 'finish') {
      if (!e || e.f || e.l < last || typeof m.ms !== 'number' || !Number.isFinite(m.ms)) return;
      const ms = Math.min(Math.round(m.ms), now - r.startAt);
      if (ms < (this.dbg ? 1 : RACE_MIN_FINISH)) return;
      e.f = ms; e.o = 0; if (!r.firstFin) r.firstFin = now;
    } else return;
    if (!this.raceStep(now)) { this.raceSave(); this.raceBroadcast(); }
  }

  drop(ws) {
    const p = this.peers.get(ws); if (!p) return;
    this.peers.delete(ws);
    if (this.race) {
      const r = this.race, e = r.e[p.id];
      if (![...this.peers.values()].some(q => q.ready)) { this.race = null; this.raceSave(); }   // everyone left: reset
      else if (e && !e.f && !e.x) { e.x = 1; this.raceStep(Date.now()); this.raceSave(); this.raceBroadcast(); }
    }
    if (p.ready) this.others(ws, JSON.stringify({ t: 'leave', id: p.id }));
  }
  webSocketClose(ws, code) { this.drop(ws); try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch {} }
  webSocketError(ws) { this.drop(ws); }
}
