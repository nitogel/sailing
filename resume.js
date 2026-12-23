// resume.js - what the browser remembers of the boat, so that a reload carries on where she was. Pure, no imports; unit-tested (resume.test.mjs).
//   resume(text) -> { boat, at: { x, z, heading, speed } | null, trim: {...}, wind: { dir, speed } | null, moored, fenders, anchor: { L, x, z, down, set } | null }
// The text is whatever localStorage holds: missing, cut short or from another version, so only sound values come through. main.js writes it.
const TRIM = { sheet: [0, 1], mainReef: [0, 3], jibFurl: [0, 1], jibCar: [-1, 1], vang: [0, 1] };
const num = (v, lo = -1e6, hi = 1e6) => typeof v === 'number' && v >= lo && v <= hi;   // NaN, null and undefined fail too

export function resume(text) {
  let s = null; try { s = JSON.parse(text); } catch {}
  s = s && typeof s === 'object' ? s : {};
  const p = s.at, w = s.wind, a = s.anchor, trim = {};
  for (const k in TRIM) if (num(s.trim?.[k], ...TRIM[k])) trim[k] = s.trim[k];
  if (typeof s.trim?.spinnaker === 'boolean') trim.spinnaker = s.trim.spinnaker;
  return {
    boat: s.boat, trim, moored: s.moored === true, fenders: s.fenders === true,
    at: p && num(p.x) && num(p.z) && num(p.heading) ? { x: p.x, z: p.z, heading: p.heading, speed: num(p.speed, 0, 15) ? p.speed : 0 } : null,
    wind: w && num(w.dir) && num(w.speed, 0, 33) ? { dir: w.dir, speed: w.speed } : null,
    anchor: a && num(a.L, 0.01, 150) && num(a.x) && num(a.z) && num(a.set, 0, 1) ? { L: a.L, x: a.x, z: a.z, down: a.down === true, set: a.set } : null,
  };
}
