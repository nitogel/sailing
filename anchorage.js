// anchorage.js - pure anchoring maths (no three, runs in node): the practice bay's terrain + shelter, the chain catenary and the anchor's grip.
// Scene, controls and panel are in anchor.js. Heights: metres, 0 = sea level. "lift" = angle of the chain at the anchor above the seabed (deg).
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- bay: a bite out of the north shore of Hvar, so the default SW wind blows off the beach
// (x, z) = middle of the bay on the old shoreline, (ax, az) = unit vector out to sea
export const BAY = { x: 900, z: -833, ax: 0.2588, az: -0.9659, R: 140, slope: 0.08, calm: 0.2, feather: 130 };
export function bayGround(x, z, h) {
  const dx = x - BAY.x, dz = z - BAY.z;
  if (dx * dx + dz * dz > 400 * 400) return h;
  const u = dx * BAY.ax + dz * BAY.az, v = dz * BAY.ax - dx * BAY.az;
  const s = BAY.R + 7 * Math.sin(v * 0.045 + 1) + 4 * Math.sin(u * 0.09 + v * 0.07) - (u < 0 ? Math.hypot(u, v) : Math.abs(v));   // metres in from the beach
  return Math.min(h, s > 0 ? -BAY.slope * s : s > -18 ? -0.12 * s : 2.16 - 0.45 * (s + 18));   // shelving sand, beach, then hillside
}
// ponytail: sheltered whatever the wind direction; make BAY.calm a uniform driven by the wind if an onshore blow should bring waves in
export const bayCalm = (x, z) => BAY.calm + (1 - BAY.calm) * ss(BAY.R, BAY.R + BAY.feather, Math.hypot(x - BAY.x, z - BAY.z));
export const bottomAt = (x, z) => Math.hypot(x - BAY.x, z - BAY.z) < BAY.R + 60 ? { name: 'sand', grip: 1 } : { name: 'rock', grip: 0.25 };

// ---------------------------------------------------------------- chain
// w = chain weight in water (N/m), hold = grip of the fully buried anchor in sand with a flat pull (N), max = chain on board (m)
export const TACKLE = {
  optimist: { w: 1.2, hold: 300, max: 25 },         // a 1.5 kg folding anchor on a light line
  sloop: { w: 12, hold: 6000, max: 60 },            // 8 mm chain, 15 kg anchor
  hanse460: { w: 20, hold: 12000, max: 80 },        // 10 mm, 25 kg
  gipsymoth: { w: 17, hold: 10000, max: 70 },       // 3/8 inch, 20 kg
  maiden: { w: 28, hold: 19000, max: 100 },         // 12 mm, 40 kg
  australia2: { w: 20, hold: 16000, max: 60 },      // 10 mm, 30 kg: the real one was towed home every night
  comanche: { w: 45, hold: 40000, max: 120 },       // 14 mm, 100 kg: a racer carries the least the rules allow
  endeavour: { w: 110, hold: 90000, max: 150 },     // 24 mm, 300 kg
  bluenose: { w: 195, hold: 160000, max: 200 },     // 32 mm, 600 kg
};
const SNUB = 2.2, SET_LEN = 10;                     // snubber stiffness per kg of boat (N/m); metres of dragging that bury the anchor completely

// horizontal bow-to-anchor distance at horizontal tension H, for L m of chain and the bow h m above the seabed (L > h)
export function chainSpread(H, L, h, w) {
  const a = H / w; if (a < 1e-6) return L - h;      // hangs straight down, the rest lies on the seabed
  const s = Math.sqrt(h * h + 2 * h * a);           // length needed to reach the seabed tangentially
  return s <= L ? L - s + a * Math.acosh(1 + h / a) : 2 * a * Math.asinh(Math.sqrt(L * L - h * h) / (2 * a));
}
// vertical pull at the anchor (0 while some chain still lies on the seabed)
function anchorV(H, L, h, w) {
  const a = H / w; if (a < 1e-6 || h * h + 2 * h * a <= L * L) return 0;
  return Math.max(0, w / 2 * (h / Math.tanh(chainSpread(H, L, h, w) / (2 * a)) - L));
}
const bisect = (f, lo, hi) => { for (let i = 0; i < 45; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; } return (lo + hi) / 2; };   // f rising
// share of the grip left when the chain pulls upwards: fits the usual scope table (10:1 100 %, 5:1 77 %, 3:1 53 %, 2:1 35 %)
export const liftFactor = (deg) => Math.min(1, Math.exp((5.7 - deg) / 23));

export class Tackle {
  constructor(spec, mass, groundHeight) { this.spec = spec; this.k = SNUB * mass; this.ground = groundHeight; this.stow(); }
  stow() { this.L = 0; this.down = false; this.x = this.z = 0; this.set = 0; this.H = this.V = this.lift = this.cap = this.drag = this.X = 0; this.h = 0; }
  // windlass: dir +1 pays out, -1 heaves in (slows down under load, stalls at 30 % of the anchor's full grip)
  winch(dir, dt) {
    const S = this.spec, r = Math.sqrt(S.max / 60);
    this.L = clamp(this.L + dt * r * (dir > 0 ? 1 : dir < 0 ? -0.7 * clamp(1 - this.H / (0.3 * S.hold), 0, 1) : 0), 0, S.max);
  }
  capAt(H) {   // grip (N) when pulled with H
    const lift = Math.atan2(anchorV(H, this.L, this.h, this.spec.w), Math.max(H, 1e-6)) * 180 / Math.PI;
    return this.spec.hold * bottomAt(this.x, this.z).grip * (0.1 + 0.9 * this.set) * liftFactor(lift);
  }
  // bow = bow roller position {x, y, z}. Leaves H (horizontal) and V (downward) = the chain's pull on the bow, and moves the anchor when it drags.
  step(bow, dt) {
    const w = this.spec.w;
    if (!this.L) { this.stow(); this.h = bow.y - this.ground(bow.x, bow.z); return; }
    if (!this.down) { this.x = bow.x; this.z = bow.z; }
    const h = this.h = bow.y - this.ground(this.x, this.z), L = this.L;
    this.down = L > h && h > 0;
    if (!this.down) { this.x = bow.x; this.z = bow.z; this.set = this.H = this.lift = this.cap = this.drag = this.X = 0; this.V = w * L; return; }
    const dx = bow.x - this.x, dz = bow.z - this.z, X = Math.hypot(dx, dz), reach = (H) => chainSpread(H, L, h, w) + H / this.k;
    let H = X <= L - h ? 0 : bisect((q) => reach(q) - X, 0, this.k * (X - (L - h))), moved = 0;
    if (H > this.capAt(H)) {   // drags towards the boat until the chain pulls no harder than the anchor grips
      H = bisect((q) => q - this.capAt(q), 0, H); moved = Math.max(0, X - reach(H));
      this.x += dx / X * moved; this.z += dz / X * moved;
    }
    const Va = anchorV(H, L, h, w), a = H / w;
    this.H = H; this.V = w * Math.min(L, Math.sqrt(h * h + 2 * h * a)) + Va; this.X = X - moved;
    this.lift = Math.atan2(Va, Math.max(H, 1e-6)) * 180 / Math.PI; this.cap = this.capAt(H);
    if (dt > 0) this.drag += (moved / dt - this.drag) * Math.min(1, dt * 2);   // dt 0: paused (photo mode)
    // ponytail: burial ignores the pull's direction (modern anchors turn with the boat); add a heading if wind shifts should trip it
    this.set = clamp(this.set + moved / SET_LEN * Math.min(clamp((12 - this.lift) / 6, -1, 1), clamp(2 - this.drag, -1, 1)), 0, 1);   // flat, slow pull digs in; steep or fast (> 2 m/s) ploughs out
  }
  // chain point d metres down from the bow: out[0] = horizontal distance towards the anchor, out[1] = drop below the bow
  point(d, out) {
    const a = Math.max(this.H / this.spec.w, 1e-4), sT = this.V / this.spec.w, s = sT - d;
    if (this.down && s < 0) { out[0] = Math.min(this.X, a * Math.asinh(sT / a) - s); out[1] = this.h; return out; }   // lying on the seabed
    out[0] = a * (Math.asinh(sT / a) - Math.asinh(s / a)); out[1] = Math.sqrt(a * a + sT * sT) - Math.sqrt(a * a + s * s);
    if (!this.down) { out[0] = 0; out[1] = d; }
    return out;
  }
}
