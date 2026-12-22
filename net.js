// net.js - multiplayer client (WebSocket to /ws on the same origin). Never throws; offline = single player.
// createNet({name, boat}) -> { id, connected, peers: Map<id,{id,name,boat,s,ts}>, sendState(s), sendWind(dir,speed),
//   sendAudio(kind, Uint8Array), setName(name), on(event, fn) }
// events (fn args): 'welcome'(msg) 'join'(msg) 'leave'(msg) 'state'(msg{id,s}) 'wind'(msg{dir,speed}) 'name'(msg{id,name})
//   'race'(msg{race|op:'deny',reason}) 'audio'(kind, fromId, Uint8Array payload)  'status'(connected:boolean)
// peer.ts = performance.now()/1000 of the last state received.
// Server clock estimate from ping/pong: offset = serverNow - clientNow, taken from the min-RTT sample (error <= rtt/2).
// The best RTT ages upward 1 ms per rejected sample so the estimate can follow clock drift. Pure; unit-tested.
export function createClock(local = Date.now) {
  let off = 0, best = Infinity, has = false;
  return {
    provisional(srv) { if (!has) off = srv - local(); },                 // one-way guess (welcome): good to ~RTT/2, until a ping lands
    sample(t0, t1, srv) { const rtt = t1 - t0; if (!(rtt >= 0)) return; if (rtt <= best + 2) { best = rtt; off = srv + rtt / 2 - t1; has = true; } else best += 1; },
    now: () => local() + off,
    get offset() { return off; }, get synced() { return has; },
  };
}

export function createNet({ name = '', boat = 'sloop' } = {}) {
  const peers = new Map(), handlers = {}, clock = createClock();
  let ws = null, id = 0, connected = false, tries = 0, timer = 0, myName = name;
  const emit = (e, ...a) => { for (const f of handlers[e] || []) { try { f(...a); } catch (err) { console.error(err); } } };
  const now = () => performance.now() / 1000;
  const sendJson = (o) => { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(o)); return true; } catch {} } return false; };
  const setConn = (c) => { if (c !== connected) { connected = c; emit('status', c); } };

  function connect() {
    clearTimeout(timer);
    try {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    } catch { return retry(); }
    ws.binaryType = 'arraybuffer';
    const me = ws; let full = false;
    me.onopen = () => { tries = 0; sendJson({ t: 'hello', name: myName, boat }); };
    me.onmessage = (ev) => {
      if (typeof ev.data !== 'string') {
        const b = new Uint8Array(ev.data); if (b.length < 3) return;
        emit('audio', b[0], b[1] | (b[2] << 8), b.subarray(3)); return;
      }
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      switch (m.t) {
        case 'welcome':
          id = m.id; peers.clear();
          for (const p of m.peers || []) peers.set(p.id, { id: p.id, name: p.name, boat: p.boat, s: p.s || null, ts: p.s ? now() : 0 });
          if (Number.isFinite(m.now)) clock.provisional(m.now);
          setConn(true); emit('welcome', m); ping(); setTimeout(ping, 400); setTimeout(ping, 1200); setTimeout(ping, 2500); break;
        case 'pong': if (typeof m.c === 'number' && Number.isFinite(m.now)) clock.sample(m.c, Date.now(), m.now); break;
        case 'race': emit('race', m); break;
        case 'join': peers.set(m.id, { id: m.id, name: m.name, boat: m.boat, s: null, ts: 0 }); emit('join', m); break;
        case 'leave': peers.delete(m.id); emit('leave', m); break;
        case 'state': { const p = peers.get(m.id); if (p) { p.s = m.s; p.ts = now(); } emit('state', m); break; }
        case 'wind': emit('wind', m); break;
        case 'name': { const p = peers.get(m.id); if (p) p.name = m.name; emit('name', m); break; }
      }
    };
    me.onclose = (ev) => {
      if (ws !== me) return;
      full = ev.code === 1013;
      id = 0; setConn(false);
      for (const pid of [...peers.keys()]) { peers.delete(pid); emit('leave', { t: 'leave', id: pid }); }
      retry(full);
    };
    me.onerror = () => {};   // onclose follows
  }
  const ping = () => sendJson({ t: 'ping', c: Date.now() });
  setInterval(() => { if (connected) ping(); }, 8000);
  function retry(slow) { tries++; timer = setTimeout(connect, Math.min(30000, (slow ? 10000 : 1000) * Math.pow(1.6, Math.min(tries, 8) - 1)) * (0.8 + Math.random() * 0.4)); }
  connect();

  return {
    get id() { return id; }, get connected() { return connected; }, peers,
    sendState: (s) => connected && sendJson({ t: 'state', s }),
    clock, sendRace: (o) => connected && sendJson({ t: 'race', ...o }),
    sendWind: (dir, speed) => connected && sendJson({ t: 'wind', dir, speed }),
    sendAudio(kind, payload) {
      if (!connected || ws.bufferedAmount > 262144) return false;
      const b = new Uint8Array(payload.length + 1); b[0] = kind; b.set(payload, 1);
      try { ws.send(b); return true; } catch { return false; }
    },
    setName(n) { myName = n; sendJson({ t: 'name', name: n }); },
    on(e, fn) { (handlers[e] ||= []).push(fn); },
  };
}
