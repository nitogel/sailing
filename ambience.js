// ambience.js - the world around the boat: surf on the nearest shore, cicadas in the pines by day, crickets and owls by night, gulls,
// halyards in the marina, other boats going by. Everything has its place; the echo of the hills comes up as the land gets near.
// Usage: const am = createAmbience({ groundHeight, harbour, remotes, net, marina: {x, z} }); am.update(dt, { eye, kn, hs, dark, hour, rain }) ~20 times a second.
import * as audio from './audio.js';
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const RINGS = [12, 25, 40, 60, 90, 130, 180, 250, 340, 460, 620, 850];
export const TUNE = { surf: 1.1, cicada: 0.32, night: 0.4, gull: 0.22, clink: 0.3, craft: 0.55, wash: 1.0 };

// nearest dry land within 850 m of (x, z): { x, y, z, d } or null. Pure, tested in node
export function nearestLand(height, x, z) {
  for (const r of RINGS) for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12 + r, px = x + Math.sin(a) * r, pz = z - Math.cos(a) * r, h = height(px, pz); if (h > 0.25) return { x: px, y: h, z: pz, d: r }; }
  return null;
}

export function createAmbience({ groundHeight, harbour, remotes, net, marina }) {
  let N = null, scanT = 0, gullT = 6, land = null; const shore = { x: 0, y: 0, z: 0, k: 0 };   // k: 1 = there is a shore to hear; it moves smoothly
  audio.whenReady(() => {
    const L = (n, kind, ref, wet) => audio.loop(n, kind, { at: true, ref, wet });
    N = { surf: L('surf', 'water', 26, 0.1), cicada: L('cicada', 'water', 55, 0.2), night: L('night', 'water', 45, 0.35), clink: L('clink', 'water', 22, 0.15), craft: L('idle', 'water', 9, 0.1), wash: [L('rush', 'water', 9, 0.05), L('rush', 'water', 9, 0.05)] };
  });
  function update(dt, { eye, kn, hs, dark, hour, rain }) {
    if (!N) return;
    if ((scanT -= dt) <= 0) { scanT = 1; land = nearestLand(groundHeight, eye.x, eye.z); audio.setSpace(land ? 0.15 + 0.6 * (1 - sm(40, 600, land.d)) : 0.15); }
    if (land) { const f = shore.k < 0.02 ? 1 : 1 - Math.exp(-dt * 0.8); shore.x += (land.x - shore.x) * f; shore.y += (land.y - shore.y) * f; shore.z += (land.z - shore.z) * f; }
    shore.k += ((land ? 1 : 0) - shore.k) * Math.min(1, dt); if (land && shore.k < 0.02) shore.k = 0.02;
    const still = 1 - sm(14, 30, kn), dry = 1 - sm(0.05, 0.4, rain), day = (1 - sm(0.15, 0.6, dark)) * sm(7, 9.5, hour) * (1 - sm(19, 20.5, hour));
    N.surf(TUNE.surf * shore.k * (0.3 + 0.9 * sm(0.05, 2, hs)), { pos: shore, rate: 1 - 0.15 * sm(0.5, 4, hs) }, 0.5);
    N.cicada(TUNE.cicada * shore.k * day * still * dry, { pos: shore }, 1);
    N.night(TUNE.night * shore.k * sm(0.4, 0.8, dark) * still * dry, { pos: shore }, 1);
    N.clink(TUNE.clink * sm(2, 16, kn) * (Math.hypot(marina.x - eye.x, marina.z - eye.z) < 500 ? 1 : 0), { pos: marina }, 0.5);

    if ((gullT -= dt) <= 0) {   // gulls: near the coast by day, more of them round the harbour
      const town = Math.hypot(marina.x - eye.x, marina.z - eye.z) < 350; gullT = (town ? 4 : 9) + (town ? 10 : 28) * Math.random();
      if (land && dark < 0.5 && kn < 34 && rain < 0.5) { const a = Math.random() * 6.283, r = 18 + 60 * Math.random();
        audio.shot('gull', 'water', { gain: TUNE.gull * (0.4 + 0.6 * Math.random()), pos: { x: eye.x + Math.sin(a) * r, y: eye.y + 8 + 14 * Math.random(), z: eye.z - Math.cos(a) * r }, ref: 14, rate: 0.9 + 0.2 * Math.random(), wet: 0.35 }); }
    }

    // the nearest harbour boat under engine, and the two nearest players' boats
    let c = null, best = 160;
    for (const b of harbour.craft) { const p = b.mesh.position, d = Math.hypot(p.x - eye.x, p.z - eye.z); if (!b.sail && b.g.o.v > 0.05 && d < best) { best = d; c = b; } }
    if (c) N.craft(TUNE.craft, { pos: c.mesh.position, rate: (c.L > 8 ? 1.05 : 1.35) + 0.12 * c.g.o.v }); else N.craft(0);
    const near = remotes.list().map((q) => ({ x: q.x, y: 0.5, z: q.z, v: net.peers.get(q.id)?.s?.v || 0, d: Math.hypot(q.x - eye.x, q.z - eye.z) })).filter((q) => q.d < 220).sort((a, b) => a.d - b.d);
    N.wash.forEach((set, i) => { const q = near[i]; if (q) set(TUNE.wash * Math.min(2.2, (Math.abs(q.v) / 4) ** 1.4), { pos: q, rate: 0.8 + 0.04 * Math.abs(q.v) }); else set(0); });
  }
  return { update };
}
