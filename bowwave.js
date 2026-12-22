import * as THREE from 'three';
import { HULL } from './yacht.js';

// Bow wave, per side: (1) a patch of real sea surface (ocean.makePatch: the ocean's own shader, FFT detail, reflections,
// crest glow) raised into a wave that climbs the stem and rolls outward/aft, with churning foam on its crest and along the
// hull. (The old whitewater puff billboards read as steam and were removed.)
//   const bow = createBowWave(scene, yacht, ocean);
//   const st = bow.update(dt, t);   // -> { immersion, slam, slamHit, crest, speed }  (same object every frame; feed to water sound)
// Cosmetic only. Complements the hull contact foam (HullFX) and spray.js; no per-frame allocations.
const KN = 1.943844, G = 9.81;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---- tuning constants ----
export const TUNE = {
  NU: 28, NV: 10,           // grid cells along (aft) / across (outward) per side (getHeight per vertex is the cost)
  lwlK: 0.92,               // LWL ~ lwlK * (stern - bow waterline point)
  hK: 2.5, hRefLwl: 8.5, hExp: 0.85, // H = hK * Fn^2 * (LWL/hRefLwl)^hExp  (sloop Fn 0.4 -> ~0.4 m)
  fnCap: 0.5,               // Fn^2 saturates at fnCap^2
  kn0: 0.8, kn1: 2.2,       // fade in between these speeds (kn)
  lenLo: 0.25, lenHi: 0.5,  // sheet length aft of stem, x LOA, at low / full speed
  spreadK: 4.5, spreadMin: 0.5, // max outward width = spreadK*H + spreadMin
  bowY: 0.08,               // model-y of the waterline at stem (yacht.js C.restWL)
  lee: 0.6, wind: 0.25,     // heel (to 20 deg) enlarges lee crest / shrinks windward crest
  immGain: 0.5, immRef: 0.4,// crest growth with bow immersion (m)
  slamGain: 1.3, slamRate: 1.5, slamDecay: 5, // slam spike: relative bow plunge rate (m/s) -> gain, decay 1/s
  slamHitRate: 0.8, slamCool: 0.18,           // plunge rate (m/s) to emit a slamHit; cooldown (s)
  hMax: 0.08,               // absolute crest cap = hMax * LOA
  hFree: 0.55,              // ...and never more than this share of the freeboard at the stem
  smooth: 4,                // crest low-pass 1/s
  lump: 0.18,               // crest lumpiness, x crest height
};

// crest profile 0..1. A along the sheet: water already high at the stem, peak a little aft, long decay.
// B across it: water piled against the hull + the divergent crest, which peels away from the hull going aft (the V of a
// Kelvin bow wave), smooth fall to the flat sea at the outer edge.
const ridgeV = (u) => 0.16 + 0.42 * u;
const profA = (u) => (0.7 + 0.3 * smooth(0, 0.12, u)) * Math.pow(1 - u, 1.3);
const profB = (u, v) => {
  const rv = ridgeV(u), w = 0.09 + 0.16 * u;
  const pile = (0.9 - 0.35 * smooth(0, 0.5, u)) * (1 - smooth(0, rv + 0.05, v));
  const crest = Math.exp(-(((v - rv) / w) ** 2));
  return Math.max(pile, crest) * (1 - smooth(0.8, 1, v));
};
// where the water is aerated: breaking crest ridge (spreading and thinning aft) + the hull contact line
const foamW = (u, v) => {
  const ridge = ridgeV(u) + 0.02, wid = 0.05 + 0.12 * u;
  const crest = Math.exp(-(((v - ridge) / wid) ** 2)) * smooth(0.04, 0.16, u) * (1 - 0.5 * smooth(0.4, 1, u));
  const hull = (1 - smooth(0, 0.05, v)) * (1 - smooth(0.15, 0.8, u)) * 0.55;
  return clamp(Math.max(crest, hull), 0, 1);
};
// cheap 2D value noise for the crest lumps (JS side)
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x, y) => {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
};


export function createBowWave(scene, yacht, ocean) {
  const P = TUNE, NU = P.NU, NV = P.NV, NVERT = (NU + 1) * (NV + 1);
  const loa = yacht.dims.loa;
  const lwl = P.lwlK * (HULL.sternZ - HULL.bowWL), len0 = HULL.bowWL;
  const free = HULL.sheerY(HULL.bowZ) - P.bowY;   // freeboard at the stem
  const hBase = P.hK * Math.pow(lwl / P.hRefLwl, P.hExp), hCap = Math.min(P.hMax * loa, P.hFree * free);
  const bow = new Float32Array(NVERT * 3), cr = new Float32Array(NVERT), fw = new Float32Array(NVERT), ix = [];
  for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
    const k = i * (NV + 1) + j, u = i / NU, v = j / NV;
    cr[k] = profA(u) * profB(u, v); fw[k] = foamW(u, v);
    bow[k * 3] = u; bow[k * 3 + 1] = v; bow[k * 3 + 2] = fw[k];
    if (i < NU && j < NV) ix.push(k, k + 1, k + NV + 1, k + 1, k + NV + 2, k + NV + 1);
  }
  const mkSide = () => {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(NVERT * 3);
    const pa = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    const na = new THREE.BufferAttribute(new Float32Array(NVERT * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pa); g.setAttribute('normal', na);
    g.setAttribute('aBow', new THREE.BufferAttribute(bow, 3)); g.setIndex(ix);
    const mesh = ocean.makePatch(g);
    mesh.visible = false; mesh.name = 'bowWave';
    scene.add(mesh);
    return { mesh, g, pos, pa, na };
  };
  const S = [mkSide(), mkSide()];   // [0] port (-x), [1] starboard (+x)
  const out = { immersion: 0, slam: 0, slamHit: 0, crest: 0, speed: 0 };
  const r = [0, 0, 0], sk = [0, 0];          // scratch: rotated vector, hull skin point
  const rot = (q, x, y, z) => {              // r = q * (x,y,z)
    const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
    r[0] = x + q.w * tx + q.y * tz - q.z * ty; r[1] = y + q.w * ty + q.z * tx - q.x * tz; r[2] = z + q.w * tz + q.x * ty - q.y * tx;
  };
  let hS = 0, len = 0, prevRel = null, relV = 0, slam = 0, cool = 0, amtS = 0;

  function update(dt, t) {
    dt = clamp(dt || 0, 0, 0.1);
    const T = yacht.telemetry, q = yacht.group.quaternion, gp = yacht.group.position;
    const v = T.speed || 0, kn = v * KN;
    // bow point (world) and its height above the local water surface (rel < 0 = bow immersed)
    rot(q, 0, P.bowY, len0);
    const bx = gp.x + r[0], by = gp.y + r[1], bz = gp.z + r[2];
    const rel = by - ocean.getHeight(bx, bz, t);
    if (prevRel !== null && dt > 0) relV += ((rel - prevRel) / dt - relV) * Math.min(1, dt * 20);   // bow height rate relative to water, smoothed
    prevRel = rel;
    const imm = -rel, plunge = Math.max(0, -relV);                    // plunge rate m/s (bow moving down into water)
    slam = Math.max(slam * Math.exp(-dt * P.slamDecay), clamp(plunge / P.slamRate, 0, 1.5) * smooth(0.3, 1.5, v));
    cool -= dt; let hit = 0;
    if (cool <= 0 && plunge > P.slamHitRate * (0.5 + 0.5 * clamp(v / 3, 0, 1)) && imm > -0.35 * hBase - 0.1 && v > 0.8) { hit = clamp(plunge / (2.5 * P.slamHitRate), 0.15, 1); cool = P.slamCool; }

    const amt = smooth(P.kn0, P.kn1, kn);
    const Fn = v / Math.sqrt(G * lwl), fn2 = Math.min(Fn * Fn, P.fnCap * P.fnCap);
    const wet = smooth(-0.45, 0.05, imm);                             // bow lifted clear of the water -> crest collapses
    const hT = Math.min(hBase * fn2 * (1 + P.immGain * clamp(imm / P.immRef, -0.3, 1) + P.slamGain * slam) * (0.35 + 0.65 * wet), hCap) * amt;
    hS += (hT - hS) * (1 - Math.exp(-dt * (hT > hS ? P.smooth * 3 : P.smooth)));   // quick rise (spike), slower fall
    amtS += (amt - amtS) * Math.min(1, dt * 4);
    const lenT = loa * (P.lenLo + (P.lenHi - P.lenLo) * smooth(0, 0.16, fn2)) * (0.75 + 0.25 * clamp(hS / (hBase * 0.16 + 1e-3), 0, 1.2)); len = len || lenT; len += (lenT - len) * Math.min(1, dt * 3);
    out.immersion = imm; out.slam = slam; out.slamHit = hit; out.crest = hBase > 0 ? clamp(hS / (hBase * 0.2), 0, 1.5) : 0; out.speed = v;

    const vis = hS > 0.004 && amtS > 0.01;
    S[0].mesh.visible = S[1].mesh.visible = vis;
    S[0].mesh.material.uniforms.uBowAmt.value = S[1].mesh.material.uniforms.uBowAmt.value = amtS;

    // horizontal frame from the hull orientation: f = forward (bow), rt = starboard
    rot(q, 0, 0, -1); let fx = r[0], fz = r[2]; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const rx = -fz, rz = fx;
    rot(q, 1, 0, 0); const sbY = r[1];                                 // world-y of local +x: <0 => starboard is the low (lee) side
    const heel = clamp(Math.abs(Math.asin(clamp(sbY, -1, 1))) / 0.35, 0, 1);
    const span = P.spreadK * hS + P.spreadMin;
    // inner edge follows the real hull skin at the live water level, starting at the stem itself (raked stem -> moves fwd when the bow digs in)
    // Where the stem line really crosses the water: walk the model height until the entry point sits on the surface. (A long
    // overhang puts the stem tip metres ahead of it, in the air.)
    const sPerM = 1 / (HULL.sternZ - HULL.bowZ);
    let yW = P.bowY + clamp(imm, -0.3, 0.8 * free), s0 = HULL.entry(yW);
    for (let n = 0; n < 3; n++) {
      HULL.skin(s0, yW, sk); rot(q, 0, yW, sk[1]);
      yW = clamp(yW + 0.7 * (ocean.getHeight(gp.x + r[0], gp.z + r[2], t) - (gp.y + r[1])), P.bowY - 0.3, P.bowY + 0.8 * free); s0 = HULL.entry(yW);
    }
    for (let s = 0; s < 2; s++) {
      const sd = s ? 1 : -1, low = (s ? sbY < 0 : sbY > 0);
      const k = hS * (1 + (low ? P.lee : -P.wind) * heel), sp = span * (1 + (low ? 0.3 : -0.1) * heel), D = S[s], pos = D.pos;
      if (vis) {
        for (let i = 0; i <= NU; i++) {
          const u = i / NU, sw = sp * (0.25 + 0.75 * Math.sqrt(u));
          const st = Math.min(s0 + u * len * sPerM, 0.95);
          HULL.skin(st, yW, sk);
          rot(q, sd * (sk[0] - 0.01), yW, sk[1]);                     // a hair inside the skin: watertight against the hull
          const hx = gp.x + r[0], hz = gp.z + r[2];
          const dz = HULL.bowZ + st / sPerM;                          // the deck edge here: the raised water stays below it
          rot(q, sd * HULL.beam(dz), HULL.sheerY(dz), dz); const rail = gp.y + r[1] - 0.15;
          for (let j = 0; j <= NV; j++) {
            const lat = sd * (j / NV) * sw, kk = i * (NV + 1) + j;
            const x = hx + rx * lat, z = hz + rz * lat;
            const lump = (vnoise(x * 1.7 + t * 0.9, z * 1.7 - t * 0.6) - 0.5 + 0.5 * (vnoise(x * 4.1 - t * 1.6, z * 4.1 + t) - 0.5)) * P.lump * k * (0.3 + fw[kk]);
            const a = kk * 3;
            const sea = ocean.getHeight(x, z, t);
            pos[a] = x; pos[a + 1] = Math.min(sea + k * cr[kk] + lump, Math.max(sea, rail)); pos[a + 2] = z;
          }
        }
        D.pa.needsUpdate = true;
        // normals from the grid's central differences, written straight into the attribute. (three's computeVertexNormals
        // builds every one through Vector3 temporaries: ~0.4 MB of garbage a frame here. The shader flips them to face up.)
        const nrm = D.na.array, W = NV + 1;
        for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
          const a = (Math.min(i + 1, NU) * W + j) * 3, b = (Math.max(i - 1, 0) * W + j) * 3, c = (i * W + Math.min(j + 1, NV)) * 3, d = (i * W + Math.max(j - 1, 0)) * 3;
          const ux = pos[a] - pos[b], uy = pos[a + 1] - pos[b + 1], uz = pos[a + 2] - pos[b + 2], vx = pos[c] - pos[d], vy = pos[c + 1] - pos[d + 1], vz = pos[c + 2] - pos[d + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1, o = (i * W + j) * 3;
          nrm[o] = nx / l; nrm[o + 1] = ny / l; nrm[o + 2] = nz / l;
        }
        D.na.needsUpdate = true;
      }
    }
    return out;
  }
  // the sheet is lit by the scene's lights (ocean shader); setLight kept for daynight.js
  return { update, setLight: () => {} };
}
