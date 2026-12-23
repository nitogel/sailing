import * as THREE from 'three';
import { shapeSpin, spinCloth } from './spinnaker.js';
import { OPTIMIST, PRAM_VH, ART, buildPram, pramMaterials, sailArt, setSprit } from './optimist.js';

// Boat id, read once at load: ?boat=<one of these>; anything else the 10 m sloop.
const _b = new URLSearchParams(globalThis.location?.search ?? '').get('boat');
export const BOAT = ['endeavour', 'comanche', 'hanse460', 'gipsymoth', 'maiden', 'australia2', 'bluenose', 'optimist'].includes(_b) ? _b : 'sloop';
const END = BOAT === 'endeavour', HAN = BOAT === 'hanse460', COM = BOAT === 'comanche', OPT = BOAT === 'optimist';
const RACER = COM || BOAT === 'maiden' || BOAT === 'australia2', OLD = END || BOAT === 'bluenose', CRUISER = !RACER && !OLD;   // RACER: a bare deck; OLD: wood and brass, no electronics; CRUISER: cushions, sprayhood, radar

// ---------------------------------------------------------------------------
// All tunable physical constants. SI units. Model frame: +X starboard, +Y up,
// -Z bow (forward), +Z stern. Model origin = design waterline amidships.
// C0 = the 10 m sloop; the per-boat override (ENDEAVOUR below) is merged over it into C.
// ---------------------------------------------------------------------------
const C0 = {
  g: 9.81, rhoW: 1025, rhoA: 1.225,
  maxSubstep: 1 / 120,

  // rigid body
  mass: 4500,
  com: [0, -0.8, 0.1],                 // low centre of mass (keel bulb ballast)
  box: [3.0, 2.6, 9.4],                // inertia box (beam, height, length)
  inertiaScale: [1.6, 1.15, 2.6],       // [pitch(x), yaw(y), roll(z)] incl. added inertia
  addedMass: [0.8, 0.7, 0.08],         // fraction of mass: [sway, heave, surge]

  // buoyancy sample points (24 = 2 rows x 12)
  buoyStations: 12, buoyZ0: -4.0, buoyZ1: 4.3,
  buoyRowFrac: 0.6,                    // row offset as fraction of hull half-beam
  buoyAreaTotal: 7.6,                  // sum of waterplane area represented by points (m^2); mass / rhoW / (restWL - buoyY), so she floats on her marks
  buoyY: -0.5,                         // point height (hull bottom)
  buoyH: 1.5,                          // depth over which a point goes 0 -> fully submerged: hull bottom to sheer. Less = too little reserve buoyancy, she sinks bodily when heeled
  trimStiff: 2,                        // pitch stiffness multiplier (brings the metacentric height along the boat to ~1.5-2 waterline lengths)
  squat: 2.5,                          // m, lever of the bow-up moment from wave resistance (~0.3 LWL)
  heaveDamp: 800,                      // N s/m per point
  restWL: 0.08,                        // model-y of the waterline at rest

  // hull resistance
  hullFriction: 28,                    // N/(m/s)^2 (hull skin + form; keel/rudder drag come from the foils)
  hullSpeed: 3.7,                      // m/s (1.34*sqrt(LWL ft))
  waveDrag: 750, wavePow: 7,           // N * (u/hullSpeed)^pow
  plane: 0,                            // > 0: a light flat hull climbs over its bow wave, the wave drag above is divided by 1 + plane * (u/hullSpeed)^(pow - 1) and grows only in step with speed from there
  cant: null,                          // canting keel + water ballast, see COMANCHE
  heelDragK: 1.5,                      // extra resistance factor per rad^2 of heel
  hullDragY: -0.3,

  // keel foil (its area includes the side of the hull; cd0 is the fin's friction alone, the hull's is in hullFriction)
  keel: { pos: [0, -1.1, -0.9], area: 3.6, slope: 2.7, stall: 0.30, cd0: 0.004, AR: 3.0, clPost: 1.0, cdPlate: 1.2 },
  // rudder foil
  rudder: { pos: [0, -0.8, 4.55], area: 0.5, slope: 3.8, stall: 0.36, cd0: 0.012, AR: 3.5, clPost: 1.0, cdPlate: 1.2, maxAngle: 35 * Math.PI / 180 },
  foilRamp: 0.45,                      // depth over which foils reach full immersion

  // damping / helm
  yawDamp: 5000, yawDamp2: 12000,      // N m s/rad, N m s^2/rad^2 (hull swept sideways through the water)
  yawDampU: 4000,                      // N m s/rad per m/s ahead: a long hull under way keeps going where it points. Slender hull 1/4 rhoW pi T^2 (L/2)^2, long keel 1/2 rhoW slope area l^2 / 12
  rollDamp: 9000, rollDamp2: 6000,
  pitchDamp: 40000,
  helmHeel: 520,                       // N m s^2/m^2 per rad heel : weather helm from heel

  // sails
  sailSlope: 4.4, sailStall: 0.31, sailClPost: 1.05, sailCd0: 0.05, sailCdPlate: 1.2,
  sailGive: 0.08, sailGiveMax: 20,     // deg of opening per Pa of wind pressure with the sheet hard in (~3 deg at 15 kn apparent, 9 at 26), and its limit
  slideEase: 12,                       // deg let out in a strong wind while she slides sideways
  dumpHeel: 0.5, dumpGain: 150,       // rad of heel where the crew starts to dump the sheets, and deg let out per rad beyond it
  main: { area: 28, AR: 4.2, ceY: 5.4, ceBoom: 1.5, limBase: 5, limRange: 85, rate: 3.0 },
  jib: { area: 22, AR: 4.0, ceY: 4.6, ceZ: -2.9, limBase: 9, limRange: 45, rate: 3.0 },
  // asymmetric spinnaker: auto-trimmed, only draws off the wind (AWA fade awa0..awa1 deg), collapses and flogs above that
  spin: { area: 60, ceY: 6.0, ceZ: -3.2, clMax: 1.5, cd: 0.6, aoa: 0.25, lim: 1.45, rate: 1.0, wn: 4, hyst: 0.17, hoist: 3, douse: 2, awa0: 65, awa1: 85,
    tack: [0, 1.4, -5.8], head: [0, 13.6, -1.0], bulge: 1.0, chord: 7.4, spritLen: 1.5, spritR: 0.035 },
  mastZ: -0.6,
  windageCdA: 2.2, windageY: 2.5,      // hull/rigging windage (m^2)
  // reefing / furling: area fraction per reef level (3 = lowered), animation rates, extra windage of stowed cloth (CdA m^2)
  reef: { area: [1, 0.75, 0.55, 0], rate: 1.5, jibRate: 0.5, jibLuffZ: -3.5, windMain: 0.5, windJib: 0.4 },

  // inboard diesel (~20 kW) + saildrive prop ahead of the rudder
  engine: {
    startTime: 1, idleRpm: 800, maxRpm: 3000,
    Tmax: 3200,                        // N bollard thrust at throttle 1 (astern: throttle -0.6 -> 60%)
    vPitch: 5.0,                       // m/s, thrust fades to 0 at this axial speed
    pos: [0, -0.75, 3.7],              // prop position (model frame)
    washV: 3.0,                        // m/s extra flow over the rudder at full throttle (scales with sqrt|throttle|)
    propWalk: 700,                     // N m yaw torque per unit |throttle| in reverse (stern to port)
    foldDrag: 2,                       // N/(m/s)^2 extra drag with the engine off (folding prop)
    spin: 60,                          // rad/s visual prop speed at full throttle
    k: 1, exh: [0.25, 5.0],            // visual prop scale; exhaust outlet [y, z]
  },

  // safety
  maxSpeed: 25, maxOmega: 4, capsizeHeel: 100 * Math.PI / 180, turtle: 12, recover: 1.4, right: 0.2,   // s she lies upside down before a wave rolls her back, the heel at which that push stops, its lever (x beam)

  // ---- size / look / geometry (cosmetic + sizes other modules read through yacht.dims) ----
  dims: { loa: 10, beam: 3.24, draft: 2.1, wake: [4, 4.5, 1] },   // wake = [Kelvin source ahead of origin, stern foam behind it, width scale] (m)
  wlHull: false,                       // true: buoyancy waterplane follows the visual hull at the waterline
  look: { cloth: { rough: 0.62, trans: 0.7 }, hull: 0xf5f5f1, trim: 0xf5f5f1, anti: 0x15233f, boot: 0xb3212a, cove: 0x13264a, foil: 0x15233f, sail: 0xf6f1e6, canvas: 0x22385a, cushion: 0xcfc8b8, name: 'WINDROSE', no: 'WR 1042', spin: [[0.72, 0.02, 0.035], [0.9, 0.89, 0.86], [0.02, 0.045, 0.16]] },
  // rig geometry (mast, boom, sail cloth, stays); boat-fitting sizes
  rig: {
    mastTop: 14.4, mastBase: 1.5, mastR: [0.05, 0.1], spr: [5.5, 9.5], sw: 0.85, sprR: 0.02, cableR: 0.012, stayF: -4.8, stayA: 4.8,
    boomY: 1.95, boomLen: 4.2, boomOff: 2.15, boomR: [0.05, 0.055],
    mainLuff0: 2.1, mainLuffH: 11.8, mainFoot: 4.15, roach: 0.5,
    jy0: 1.35, jdy: 10.4, jz0: -4.7, jdz: 3.95, jfoot: 3.85, jroach: 0.1,
    capD: 1, flakeLen: 3.8, flakeK: 1, furlR: [0.02, 0.11], windexK: 1, ttK: 1, puffK: 1,
    k: 1, panel: 1.2, panelS: 1.1, sweep: 0,   // sailcloth detail scale / panel widths (main+jib, spinnaker); shroud sweep aft (m)
  },
  // hull-fitting geometry
  geo: {
    keel: { y0: -0.3, depth: 1.52, z0: [-1.75, 0.8], c: [2.1, -1.45], t: 0.11, bulb: [1.8, 0.17, -1.9, -0.62] },   // fin stations; bulb = [len, radius, y, z]
    rudder: { pivot: [0, -0.15, 4.45], st: [[0.06, -0.12, 0.5], [-0.5, -0.11, 0.44], [-1.1, -0.09, 0.36]], t: 0.1 }, // [y, leading-edge z, chord]
    roof: { z0: -2.9, z1: 0.9, H: 0.5, wmax: 1.0, wedge: 0.42, ramp: 0.65, ports: [[-2.0, -1.45], [-1.3, -0.75], [-0.6, -0.05]], hatchZ: -1.9, fhatchZ: -3.55 },
    hullWin: [[-2.3, -1.3, 0.43, 0.075], [-0.95, 0.05, 0.43, 0.075], [0.4, 1.4, 0.43, 0.075]],   // hull windows [z0, z1, below the sheer (or below winY: level with the water), half height]
    sheet: { z: 2.5, y: 0.9, w: 0.62, at: 3.0 }, jcar: [1.32, 0.45], solar: true, cowls: [[0.5, -1.35]],   // mainsheet traveller (z, height, half width; boom fitting m aft of the mast), jib sheet car [x, z]
    hatchK: 1, helmZ: 3.0, helmY: 0.62, helmK: 1, binnacle: true, hardware: true,
    twinHelm: 0, deckGrey: 0, // twinHelm: wheel x offset (two wheels); deckGrey: station from which the deck is teak (grey ahead of it)
    // deck hardware: stanchion stations, bow cleat z, [x,z] cleats / winches, swim platform, rail height
    hw: { SZ: [-3.15, -1.9, -0.65, 0.6, 1.85, 3.1, 4.3], HT: 0.62, cleats: [[1.25, 4.4], [1.4, 0.3]], winches: [[1.22, 1.75], [1.22, 1.15]],
      swim: { w: 1.7, d: 0.55, y: 0.3, z: 5.17, rx: 0.7, r0: [0.28, 5.4], r1: [-0.02, 4.97] }, track: 0 },
  },
};

const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(a[k] ?? {}, b[k]) : b[k]; return o; };

// J-class Endeavour (1934): LOA 39.6 m, LWL ~27 m, beam 6.0, draft 4.5, 143 t with 70 t lead in a long keel, ~50 m mast.
const ENDEAVOUR = {
  mass: 143000,
  com: [0, -2.6, 0.1],                 // ballast low in the long keel
  box: [6.0, 6.5, 36],
  buoyStations: 16, buoyZ0: -12.4, buoyZ1: 13.6, buoyAreaTotal: 117, buoyY: -1.1, buoyH: 3.0, heaveDamp: 12500,
  wlHull: true, trimStiff: 1, squat: 8,
  hullFriction: 210, hullSpeed: 6.5, waveDrag: 18000, heelDragK: 0.6, hullDragY: -1.2,
  keel: { pos: [0, -2.7, -0.5], area: 48, slope: 2.2, AR: 2.4 },
  rudder: { pos: [0, -2.0, 15.3], area: 6, slope: 3.4, AR: 2.3 },
  yawDamp: 1.1e6, yawDamp2: 5.3e6, yawDampU: 1.4e6, rollDamp: 1.0e6, rollDamp2: 7e5, pitchDamp: 1.0e7, helmHeel: 25000,
  main: { area: 700, AR: 4, ceY: 18, ceBoom: 7, rate: 0.9 },   // ceBoom ~ foot/3 of the 19.5 m boom
  jib: { area: 400, AR: 4.5, ceY: 16.9, ceZ: -13.6, rate: 0.9 },
  spin: { area: 1000, ceY: 21.5, ceZ: -13.7, rate: 0.5, wn: 2, hoist: 20, douse: 10, tack: [0, 2.0, -24.0], head: [0, 47.5, -3.5], bulge: 4, chord: 29, spritLen: 4.4, spritR: 0.1 },
  mastZ: -2.6,
  windageCdA: 30, windageY: 9,
  reef: { rate: 0.6, jibRate: 0.25, jibLuffZ: -15.9, windMain: 8, windJib: 6 },
  engine: { startTime: 2, idleRpm: 600, maxRpm: 1800, Tmax: 38000, vPitch: 8.5, pos: [0, -2.1, 13.4], propWalk: 25000, foldDrag: 60, spin: 30, k: 3.5, exh: [1.0, 19.6] },
  hullPts: [                           // grounding points, model frame (x right, y up, z aft)
    [0, -4.35, -5.5], [0, -4.4, -3.5], [0, -4.2, 0], [0, -3.8, 3.5],   // keel
    [0, -1.5, -10], [0, 0.2, -14], [0, 1.4, -19.3], [0, -1.4, 9], [0, 0.2, 14], [0, 1.0, 19.5],   // forefoot .. stem, aft .. transom
    [0, -3.6, 15.4],                   // rudder
    [2.2, -1.3, -2], [-2.2, -1.3, -2], [2.2, -1.3, 4], [-2.2, -1.3, 4]],   // bilges
  dims: { loa: 39.6, beam: 6.0, draft: 4.5, wake: [12.5, 14, 1.9] },
  // 1934 as built: blue topsides with a thin white cove line, varnished-wood underbody, holystoned pale deck with mahogany
  // covering board / skylights, cream spars, brass winches, no lifelines
  look: { cloth: { rough: 0.82, trans: 0.5, scrim: 0 }, hull: 0x223d5c, trim: 0x5a2a16, anti: 0x7a4a26, boot: 0x223d5c, cove: 0xe8e2cc, foil: 0x7a4a26, sail: 0xeee4c8, spin: [[0.93, 0.89, 0.78], [0.80, 0.68, 0.40]],
    deck: 'pale', name: 'ENDEAVOUR', gilt: true, no: 'J K4', wood: 0x5a2a16, spar: 0xd8d2c2, brass: 0xb8923a, railK: 2.4 },
  rig: {
    mastTop: 51, mastBase: 1.2, mastR: [0.1, 0.35], spr: [15, 27, 38], sw: 3.2, sprR: 0.06, cableR: 0.035, capD: 3.5, stayF: -18.6, stayA: 19.4, stayTop: 36.8,   // forestay to the yankee's head, not the masthead
    boomY: 3.0, boomLen: 20, boomOff: 10.05, boomR: [0.15, 0.18],
    mainLuff0: 3.2, mainLuffH: 45.5, mainFoot: 19.5, roach: 1.0,
    jy0: 2.2, jdy: 34.3, jz0: -18.6, jdz: 15.7, jfoot: 8.2, jroach: 0.6, jrise: 4.5,   // yankee: foot rises jrise m from tack to clew
    stay: { y0: 2.4, dy: 25, z0: -13.2, dz: 10.2, foot: 9.6, roach: 0.4 },   // cutter rig: staysail on an inner forestay (cosmetic, trimmed with the jib)
    flakeLen: 18.2, flakeK: 4, furlR: [0.08, 0.44], windexK: 3, ttK: 4, puffK: 3, k: 3, panel: 1.7, panelS: 1.7,
  },
  geo: {
    keel: { y0: -1.0, depth: 3.4, z0: [-11, 6.5], c: [22, -14], t: 0.08, bulb: null },
    rudder: { pivot: [0, 0.5, 15.0], st: [[0.1, -0.9, 2.4], [-1.8, -0.8, 2.0], [-3.7, -0.6, 1.5]], t: 0.09 },
    roof: { z0: 1.5, z1: 8.3, H: 0.6, wmax: 1.7, wedge: 0.8, ramp: 1.4, ports: [], hatchZ: 4.9, fhatchZ: -12.5, flush: true,
      sky: [[-9.0, 1.0, 1.0, 0.3], [1.4, 1.4, 2.6, 0.4], [6.4, 2.0, 3.4, 0.45], [9.8, 0.9, 0.9, 0.3]],   // [z, width, length, height] varnished skylights
      prisms: [[1.3, -5.2], [1.3, -0.6], [1.6, 3.6], [0, -6.4]] },   // deck prisms [x (mirrored), z]
    hullWin: [], sheet: { z: 16.7, y: 1.75, w: 1.3, at: 18.6 }, jcar: [2.35, -2.2], jcar2: [2.0, 0.6], solar: false, cowls: [[1.2, -3.2], [1.2, 3.0], [1.1, -11]],
    hatchK: 2.2, helmZ: 13.6, helmY: 1.05, helmK: 1.7, binnacle: false, hardware: false, classicWheel: true,   // 1934: Sopwith steered with a wheel (Rosenfeld photo, Mystic Seaport)
    lifelines: { SZ: Array.from({ length: 17 }, (_, i) => -16.8 + i * 2.2), HT: 0.75 },   // stanchions + two wires, as sailed today
  },
};
// roof over the Hanse's cockpit: z range, half width, height of its side edges and rise above them, foot of the bows. u runs across, v aft; remote.js draws the same one
export const BIMINI = { z: [4.0, 6.05], w: 1.74, y: 2.12, h: 0.5, foot: 5.2 };
export function biminiAt(B, u, v, off = 0) {
  const a = u * Math.PI, c = Math.cos(a), x = -Math.sign(c) * Math.abs(c) ** 0.62;
  return [x * (B.w + off), B.y + (B.h + off) * Math.sin(a) ** 0.62 - 0.07 * x * x - 0.04 * (2 * v - 1) ** 2, B.z[0] + (B.z[1] - B.z[0]) * v];
}

// Hanse 460 (2021, Berret-Racoupeau): hull 13.87 m (14.60 with the moulded sprit), LWL 13.05, beam 4.79, draft 2.25 (iron fin, bulb running aft), 12.6 t / 3.4 t ballast,
// masthead 21.9 m above the water, main 64 m2 + self-tacking jib 50 m2 (waterline, weight and sails from the builder's specification) + ~150 m2 gennaker, 42 kW saildrive,
// ONE deep rudder with two wheels, split backstay, mainsheet on a bridle over the companionway, lines led aft under the deck. Tests: Yachting Monthly 10/2022, YACHT 8/2023, Sailing Magazine 10/2023.
// Mostly the 10 m sloop scaled by 1.4 (L^3 mass, L^2 areas, L^4 stiffness / damping) with the published numbers. The extra beam sits above the chine: her waterline is no wider for it.
const HANSE460 = {
  mass: 12600,
  com: [0, -1.1, 0.1],                 // B (buoyancy points, y -0.7) sits 0.4 m ABOVE G: lead bulb at -2.0 m + wide form give GM ~1.5 m (heel ~8/17/22 deg at TWS 8/12/16 upwind)
  box: [4.2, 3.4, 12.8],
  buoyStations: 14, buoyZ0: -6.3, buoyZ1: 4.9, buoyAreaTotal: 15.77, buoyY: -0.7,   // z range puts the trimmed COM at ~+0.7 m like the sloop
  buoyH: 1.4, heaveDamp: 1600,
  wlHull: true, squat: 3.7,
  hullFriction: 50, hullSpeed: 4.51, waveDrag: 2520, heelDragK: 1.5, hullDragY: -0.4,
  keel: { pos: [0, -1.25, -1.3], area: 4.2, slope: 2.6, AR: 2.4 },
  rudder: { pos: [0, -0.95, 6.25], area: 1.0, slope: 3.8, AR: 4.5 },
  yawDamp: 16000, yawDamp2: 50000, yawDampU: 10000, rollDamp: 33000, rollDamp2: 30000, pitchDamp: 150000, helmHeel: 1300,
  main: { area: 64, AR: 4.3, ceY: 8.2, ceBoom: 2.4, rate: 2.4 },
  jib: { area: 50, AR: 4.5, ceY: 6.95, ceZ: -3.6, rate: 2.4 },
  spin: { area: 150, ceY: 9.4, ceZ: -5.0, rate: 0.9, wn: 3.2, hoist: 4.5, douse: 3, tack: [0, 1.7, -7.62], head: [0, 20.4, -1.6], bulge: 1.6, chord: 11.4, spritR: 0 },
  mastZ: -1.2,
  windageCdA: 3.5, windageY: 3.2,
  reef: { jibLuffZ: -4.9, windMain: 0.9, windJib: 0.8 },
  engine: { Tmax: 6800, vPitch: 6.3, pos: [0, -0.88, 3.7], washV: 3.5, propWalk: 1700, foldDrag: 5, spin: 55, k: 1.5, exh: [0.4, 6.9] },
  hullPts: [
    [0, -2.17, -0.8], [0, -2.17, 0.2], [0, -2.1, 1.1],                  // keel bulb
    [0, -0.2, -6.8], [0, -0.6, -3.0], [0, -0.55, 3.5], [0, 0.1, 6.9],   // stem .. transom
    [0, -1.8, 6.7],                                                     // rudder
    [1.7, -0.5, 0.5], [-1.7, -0.5, 0.5]],                               // bilges
  dims: { loa: 14, beam: 4.79, draft: 2.25, wake: [5.6, 6.3, 1.4] },
  look: { cloth: { rough: 0.42, trans: 0.85, scrim: 0.07, sun: 0x182c58 }, hull: 0xf4f4f0, trim: 0xf4f4f0, anti: 0x2e3238, boot: 0x6d737a, cove: 0x4b5058, foil: 0x383b40, sail: 0xe2e0d8, canvas: 0x43494f, cushion: 0x958a80, spar: 0xf0f0ec, name: 'MERIDIAN', no: 'H 460', spin: [[0.01, 0.17, 0.46], [0.9, 0.9, 0.88], [0.012, 0.03, 0.08]] },
  rig: {
    mastTop: 22, mastBase: 1.65, mastR: [0.07, 0.13], spr: [8.2, 14.0], sw: 1.2, sprR: 0.03, cableR: 0.016, capD: 1.4,
    stayF: -6.65, stayTop: 18.9, stayA: 6.7, staySplit: 6.2,   // forestay to 6/7 of the mast; backstay split above the cockpit
    boomY: 2.85, boomLen: 6.1, boomOff: 3.05, boomR: [0.07, 0.08],
    mainLuff0: 3.0, mainLuffH: 18.2, mainFoot: 6.0, roach: 1.0,   // the leech just clears the backstay
    jy0: 1.7, jdy: 16.4, jz0: -6.55, jdz: 5.15, jfoot: 4.8, jroach: 0.2,
    flakeLen: 5.4, flakeK: 1.35, furlR: [0.03, 0.16], windexK: 1.2, ttK: 1.3, puffK: 1.4, k: 1.35, panel: 1.5, panelS: 1.4, sweep: 1.0,
  },
  geo: {   // keel, rudder, windows, coachroof and rig stand where the profile drawing has them
    keel: { y0: -0.62, depth: 1.33, z0: [-0.99, 0.1], c: [1.45, -0.08], t: 0.1, bulb: [2.2, 0.23, -1.94, 0.07] },
    rudder: { pivot: [0, 0, 6.12], st: [[0.02, -0.36, 0.78], [-0.9, 0, 0.65], [-1.6, 0.29, 0.44], [-1.83, 0.42, 0.3]], t: 0.12 },
    roof: { z0: -3.99, z1: 2.72, H: 0.56, H0: 0.2, wmax: 1.9, wedge: 0.58, ramp: 0.6, ports: [[-1.45, 1.47, 0.48, 0.3], [1.5, 2.68, 0.24, 0.09]], door: 0.3,   // H0..H: it grows from the nose to the cockpit; ports [z0, z1, middle, half height (shares of the side)]
      hatches: [[0.29, -3.4, 0.55, 0.57], [0.72, -2.47, 0.36, 0.5], [0.215, -0.33, 0.4, 0.42], [0.215, 0.12, 0.4, 0.42], [0, -5.2, 0.66, 0.66]] },   // flush glass [x (mirrored), z, width, length], from the deck plan: cabin, its sides, saloon (two rows), bow locker
    hullWin: [[-4.34, -3.46, 0, 0.11], [-1.3, 0.06, 0, 0.11], [0.12, 1.49, 0, 0.11], [4.06, 4.93, 0, 0.11]], winY: 0.76, winR: 0.03, stripes: [[0.15, 0.175], [0.205, 0.22]],
    sheet: { z: 1.65, y: 2.04, w: 0, at: 3.0, bridle: 0.6 }, jcar: [0.55, -2.1, 1.72], solar: false, cowls: [], table: [4.55, 5.25],
    hatchK: 1.35, helmZ: 5.68, helmY: 0.66, helmK: 1.1, binnacle: false, hardware: true,
    twinHelm: 0.92, sprit: 0.74, coam: 0.48, bench: 5.52, benchW: 0.55, fore: [4.15, 0.36], helmSeat: [6.4, 6.57, 0.5], hood: 0.55, hoodF: 1.95, bimini: BIMINI,   // coam: coaming width; bench: aft end of the cockpit benches; fore: the short leg of the L across the front [aft edge z, inner x]; helmSeat: [z0, z1, inner x]; hood: how far the sprayhood reaches aft of the coachroof, hoodF: its front edge, clear of the mainsheet bridle
    bulwark: 0.1, clean: true, gate: 0.62,   // moulded bulwark (its height, m) for a toe rail; lines and windlass under the deck, liferaft in its locker, teak on the coachroof; opening in the stern rail over the folded bathing platform
    hw: { SZ: [-4.6, -3.1, -1.6, -0.1, 1.4, 2.9, 4.4, 5.6], HT: 0.68, cleats: [[1.98, 6.15], [2.12, 0.5]], winches: [[1.67, 4.62, 0.19], [1.68, 5.6, 0.19]], swim: null, track: 1.5 },   // winches on the coaming: jib sheet, mainsheet by the wheels
  },
};
// Comanche (2014, VPLP / Guillaume Verdier, built by Hodgdon): the 100 ft racer that held the 24 h monohull record (618 nm, 25.75 kn) from 2015 to 2023. LOA 30.5 m, beam 7.8, draft 6.5, 31 t,
// mast 47 m above the water and aft of the middle, main 410 m2 + jib 350, keel canting 35 deg to either side (the whole arc in 25 s), 6.5 t of water ballast a side, twin rudders and wheels,
// daggerboards (Yachting World 12/2015, Boat International 2/2015, designers' notes on Scuttlebutt 12/2014, Wikipedia; livery and deck from photos of 2014/15).
// Not published, so estimated: weight of keel and bulb, waterplane, areas of the foils, freeboard, boom, engine.
const COMANCHE = {
  mass: 33500,                         // 31 t + crew
  com: [0, -0.65, 0.1],                // lower than the real one (about -0.1): the buoyancy points lie on the hull bottom, and only with this does she come up from 90 deg as a real one must
  box: [6.5, 4, 27], inertiaScale: [8, 1.3, 11],   // pitch: the water a flat hull lifts; roll: 47 m of rig and a bulb 6 m down, far outside the box
  addedMass: [0.5, 5, 0.06],           // heave: a 6 m wide flat bottom moves several times her own weight of water
  buoyStations: 16, buoyZ0: -15.2, buoyZ1: 12, buoyAreaTotal: 142, buoyY: -0.15, buoyH: 1.7, heaveDamp: 11500,   // a dish: half a metre deep under 142 m2 of waterplane. z range: the points press evenly, the real stern is shallow, so they stop short of it and her weight comes to z 2.7
  wlHull: true, trimStiff: 1, squat: 9,
  hullFriction: 125, hullSpeed: 6.83, waveDrag: 8300, plane: 0.69, heelDragK: 0, hullDragY: -0.2,   // wave drag / weight 0.3, 1.5, 4.9, 7.2, 9.1 % at Froude 0.3, 0.4, 0.6, 0.8, 1.0. Heel costs nothing: she lifts her windward side out
  keel: { pos: [0, -2.4, -0.1], area: 15, slope: 3.2, AR: 3.6 },   // leeward daggerboard, fin and hull side
  rudder: { pos: [0, -1.4, 14.2], area: 3.3, slope: 4, AR: 5 },    // the leeward one of two, and part of the other
  // m: fin and bulb (kg), arm: from the hinge down to their weight; side: kg m of water ballast and crew moved across with it; max, rate: rad, rad/s; h0..h1: heel at which it starts to go out and is all the way out
  cant: { m: 12000, arm: 5.6, side: 6500 * 3.1 + 2200 * 3.6, max: 35 * Math.PI / 180, rate: 2.8 * Math.PI / 180, h0: 0.09, h1: 0.27 },
  yawDamp: 1.5e5, yawDamp2: 1.5e6, yawDampU: 5e4, rollDamp: 5e5, rollDamp2: 5e5, pitchDamp: 1.2e7, helmHeel: 7000,
  main: { area: 410, AR: 5.5, ceY: 20, ceBoom: 4.8, rate: 0.9 },
  jib: { area: 350, AR: 5, ceY: 15.5, ceZ: -5.1, rate: 0.9 },
  // a flat reaching gennaker: she is so fast that the wind comes from ahead even downwind, so it draws from 40 deg of apparent wind
  spin: { area: 750, ceY: 21, ceZ: -7.5, clMax: 1.3, cd: 0.4, rate: 0.6, wn: 2.2, hoist: 12, douse: 8, awa0: 38, awa1: 55, tack: [0, 2.15, -17.5], head: [0, 45.2, 0.3], bulge: 2.6, chord: 21, spritLen: 2.4, spritR: 0 },
  mastZ: 0.9,
  windageCdA: 20, windageY: 9,
  reef: { rate: 0.6, jibRate: 0.25, jibLuffZ: -11.5, windMain: 8, windJib: 6 },
  engine: { startTime: 2, idleRpm: 700, maxRpm: 2400, Tmax: 14000, vPitch: 7.5, pos: [0, -1.05, 5.5], propWalk: 5000, foldDrag: 12, spin: 40, k: 2, exh: [0.35, 15.3] },
  hullPts: [
    [0, -6.42, -0.6], [0, -6.42, 0.9], [0, -6.42, 2.4],                 // bulb
    [0, -0.1, -15], [0, -0.4, -8], [0, -0.42, 0], [0, -0.3, 8], [0, 0, 15.2],   // stem .. transom
    [2.6, -2.9, 14.2], [-2.6, -2.9, 14.2],                              // rudders
    [2.8, -0.2, 3], [-2.8, -0.2, 3]],                                   // bilges
  dims: { loa: 30.5, beam: 7.8, draft: 6.5, wake: [14, 15.2, 2.3] },
  look: { cloth: { rough: 0.5, trans: 0.12, scrim: 0.25, ink: [0.62, 0.64, 0.67] }, wood: 0x15171b, railK: 1.6, hull: 0x0d0f12, trim: 0xe9ebec, anti: 0x0d0f12, boot: 0x0d0f12, cove: 0x0d0f12, foil: 0x15171b, rudder: 0xb3161c, sail: 0x1b1d21, spar: 0x16181c, deck: 'white', canvas: 0x3b3e42,
    paint: 0xc3141b, ink: 0xe9ebec, name: 'COMANCHE', no: 'USA 12358', spin: [[0.86, 0.89, 0.93], [0.1, 0.11, 0.13]] },
  rig: {
    mastTop: 47, mastBase: 1.7, mastR: [0.13, 0.27], spr: [12, 21, 30, 38.5], sw: 2.5, sprR: 0.05, cableR: 0.026, capD: 1.5, stayF: -14.75, stayTop: 45.5, stayA: 15.05, stays2: 3.5, sweep: 1.8,
    boomY: 3.5, boomLen: 14.4, boomOff: 7.3, boomR: [0.16, 0.24],
    mainLuff0: 3.8, mainLuffH: 42.4, mainFoot: 13.9, roach: 1.7, head: 4,   // head: width of the square top
    jy0: 2.3, jdy: 39.5, jz0: -14.6, jdz: 14.1, jfoot: 14.4, jroach: 1.6,
    flakeLen: 13, flakeK: 3, furlR: [0.06, 0.3], windexK: 2.6, ttK: 3.2, puffK: 2, k: 2.4, panel: 2.6, panelS: 1.7,
  },
  geo: {
    pedestals: [7.4, 8.7],   // grinding pedestals
    keel: { y0: -0.3, depth: 5.95, z0: [0.3, 0.12], c: [1.25, -0.4], t: 0.13, bulb: [4.4, 0.36, -6.1, 0.75], hinge: -0.35 },
    rudder: { pivot: [0, 0, 14.0], st: [[0.45, -0.24, 0.85], [-1.5, -0.17, 0.72], [-3.0, 0.02, 0.36]], t: 0.12, twin: 2.6, cantOut: 0.2 },   // twin: x of the stocks, cantOut: how far they lean out (rad)
    boards: { x: 2.9, z: -0.4, c: 1.15, len: 6.1, up: 4.7, lean: 0.1 },   // daggerboards outboard of the mast: chord, length, how much of it stands above the deck when it is up
    roof: { z0: 2.2, z1: 4.3, flush: true, sky: [], prisms: [], wmax: 1.5, wedge: 0.8, H: 0, fhatchZ: -9.5, hatchZ: 0 }, open: true,   // open: no transom, the cockpit floor runs out over the stern
    hullWin: [], sheet: { z: 14.75, y: 1.02, w: 2.1, at: 13.4 }, jcar: [2.3, 0.2], solar: false, cowls: [],
    hatchK: 1.3, helmZ: 12.3, helmY: 0.72, helmK: 1.35, binnacle: false, hardware: true, twinHelm: 1.8, bench: 10.2, benchW: 0.5,
    hw: { SZ: [-12.6, -10.4, -8.2, -6, -3.8, -1.6, 0.6, 2.8, 5, 7.2, 9.4, 11.6, 13.8], HT: 0.66, cleats: [[3.55, 13.6], [3.6, 1.2]], winches: [[2.62, 6.4], [2.66, 9.6]], wk: 1.8, swim: null, track: 0 },
  },
};
// ---- the three below and Bluenose: published sizes, everything else estimated (hull lines, weights of the parts, foils, freeboard). Sail plans read off the drawings and photos named.
// Gipsy Moth IV (1966, Illingworth & Primrose for Francis Chichester, who sailed her round the world alone, one stop, 226 days at sea): ketch, LOA 16.15 m, LWL 11.73, beam 3.20, draft 2.82, 11.4 t,
// 79 m2 of sail without the genoas, tiller. Tender: 30 deg of heel in 7 Bft, as he complained (Wikipedia, National Historic Ships, YACHT; masts from photos of the boat and of the model at Buckler's Hard).
const GIPSYMOTH = {
  mass: 11400,
  com: [0, -0.9, 0.1], box: [3.0, 3.6, 13.5],
  buoyStations: 14, buoyZ0: -5.5, buoyZ1: 5.8, buoyAreaTotal: 17.1, buoyY: -0.57, buoyH: 1.8, heaveDamp: 1500,
  wlHull: true, squat: 3.4,
  hullFriction: 38, hullSpeed: 4.28, waveDrag: 2200, heelDragK: 1, hullDragY: -0.5,
  keel: { pos: [0, -1.4, -0.9], area: 7.5, slope: 2.2, AR: 1.6 },   // a long keel with the rudder on the end of it: steady, slow to answer
  rudder: { pos: [0, -1.3, 4.0], area: 1.5, slope: 3, AR: 1.8 },
  yawDamp: 35000, yawDamp2: 110000, yawDampU: 25000, rollDamp: 20000, rollDamp2: 18000, pitchDamp: 150000, helmHeel: 1100,
  main: { area: 40, AR: 4.5, ceY: 6.8, ceBoom: 1.25, z0: -0.1, rate: 2.6 },   // mainsail 27 + mizzen 13; z0: the point between the two masts they swing about
  jib: { area: 39, AR: 4.2, ceY: 6.2, ceZ: -4.5, rate: 2.6 },   // jib and staysail
  spin: { area: 95, ceY: 8, ceZ: -5.5, rate: 0.9, wn: 3.4, hoist: 5, douse: 3, tack: [0, 1.95, -8.2], head: [0, 16.4, -2.8], bulge: 1.3, chord: 9, spritR: 0 },
  mastZ: -2.45,
  windageCdA: 4, windageY: 3.4,
  reef: { jibLuffZ: -6, windMain: 0.8, windJib: 0.7 },
  engine: { Tmax: 3600, vPitch: 5.8, pos: [0, -1.0, 4.6], washV: 1.5, propWalk: 1500, foldDrag: 6, spin: 55, k: 1.2, exh: [0.75, 8.0] },
  hullPts: [
    [0, -2.75, -0.2], [0, -2.75, 1.2], [0, -2.7, 2.6], [0, -2.2, 3.9],
    [0, -0.6, -3.5], [0, 0.4, -6.2], [0, 1.3, -8], [0, -0.3, 5], [0, 0.7, 8],
    [1.0, -0.5, 0.5], [-1.0, -0.5, 0.5]],
  dims: { loa: 16.15, beam: 3.2, draft: 2.82, wake: [5.4, 6, 1.1] },
  look: { cloth: { rough: 0.75, trans: 0.6 }, hull: 0xf3f2ec, trim: 0xeeede6, anti: 0x7c1a20, boot: 0x7c1a20, cove: 0x20242a, foil: 0x7c1a20, sail: 0xf1ece0, canvas: 0x8f969c, wood: 0x6b3417, spar: 0xd9dcdf,
    name: 'GIPSY MOTH IV', ink: 0x20242a, deck: 'white', deckCol: 0xdedfd8, no: 'GM IV', spin: [[0.86, 0.86, 0.82], [0.05, 0.2, 0.5], [0.7, 0.04, 0.05]] },
  rig: {
    mastTop: 17.5, mastBase: 1.3, mastR: [0.055, 0.1], spr: [7, 12.2], sw: 0.9, sprR: 0.025, cableR: 0.013, capD: 0.6, stayF: -7.75, stayTop: 17.2, stayA: null,
    boomY: 2.6, boomLen: 4.15, boomOff: 2.12, boomR: [0.055, 0.065],
    mainLuff0: 2.75, mainLuffH: 14.2, mainFoot: 3.95, roach: 0.1,
    jy0: 1.95, jdy: 14.5, jz0: -7.6, jdz: 4.9, jfoot: 4.5, jroach: 0, jrise: 1.3,
    stay: { y0: 1.75, dy: 9.4, z0: -5.7, dz: 3.05, foot: 3.1, roach: 0 },
    mast2: { z: 4.9, top: 11.7, base: 1.1, r: [0.045, 0.075], spr: [6.6], sw: 0.65, boomY: 2.3, boomLen: 3.1, boomOff: 1.6, boomR: [0.04, 0.045], luff0: 2.45, luffH: 8.8, foot: 2.9 },   // mizzen
    wires: [[[0, 11.5, 4.9], [0.45, 1.25, 7.8]], [[0, 11.2, -2.45], [1.2, 1.3, 1.0]]],   // drawn on both sides: mizzen backstays, runners
    flakeLen: 3.7, flakeK: 1, furlR: [0.025, 0.12], windexK: 1.1, ttK: 1.2, puffK: 1.1, k: 1.2, panel: 1.0, panelS: 1.2,
  },
  geo: {
    keel: { y0: -0.6, depth: 2.18, z0: [-2.0, 1.7], c: [5.3, -2.4], t: 0.1, bulb: null },
    rudder: { pivot: [0, -0.4, 3.35], st: [[0, 0, 1.0], [-1.1, -0.18, 0.95], [-2.0, -0.42, 0.85]], t: 0.08 },
    roof: { z0: -1.7, z1: 1.75, H: 0.5, wmax: 0.95, wedge: 0.5, ramp: 0.9, ports: [[-0.5, 0.1], [0.4, 1.0]], hatchZ: -0.9, fhatchZ: -4.4 },
    hullWin: [], sheet: { z: 1.0, y: 1.86, w: 0.3, at: 3.6 }, jcar: [1.15, -0.2], jcar2: [0.95, -2.1], solar: false, cowls: [[0.42, -1.1]], bowName: [-6.1, 0.3, 1.9], vane: 7.5,   // bowName: [z, below the sheer, length]; vane: the sail of the self-steering gear at this z
    binnacle: false, tiller: 1.25, helmZ: 2.35,
    hw: { SZ: [-6.2, -4.6, -3, -1.4, 0.2, 1.8, 3.4, 5, 6.6], HT: 0.65, cleats: [[1.0, 5.6], [1.25, -0.8]], winches: [[1.0, 2.9], [1.02, 2.2]], swim: null, track: 0 },
  },
};

// Maiden (1979, Bruce Farr's design 81, built as Disque d'Or 3): Tracy Edwards and her all-woman crew sailed her in the 1989-90 Whitbread and won two legs; restored in 2018, winner of the 2023-24 Ocean Globe Race.
// As refitted: LOA 17.71 m, LWL 15.24, beam 5.02, draft 3.20, 21.8 t (Yachting World); designed with P 20.7, E 7.7, I 18.45, J 6.05 (Farr's sail plan, farrdesign.com/yacht/81, where mast, boom, sheer and wheel stand too).
const MAIDEN = {
  mass: 21800,
  com: [0, -0.9, 0.1], box: [4.4, 4, 15.5],
  buoyStations: 16, buoyZ0: -6.7, buoyZ1: 7.4, buoyAreaTotal: 36.7, buoyY: -0.5, buoyH: 1.8, heaveDamp: 2700,
  wlHull: true, trimStiff: 1.5, squat: 4.4,
  hullFriction: 50, hullSpeed: 4.87, waveDrag: 4000, heelDragK: 1.2, hullDragY: -0.4,
  keel: { pos: [0, -1.7, -0.4], area: 7.6, slope: 2.7, AR: 2.8 },
  rudder: { pos: [0, -1.2, 6.7], area: 1.5, slope: 3.7, AR: 3.4 },
  yawDamp: 35000, yawDamp2: 130000, yawDampU: 20000, rollDamp: 70000, rollDamp2: 60000, pitchDamp: 340000, helmHeel: 2300,
  main: { area: 87, AR: 5, ceY: 10.3, ceBoom: 2.7, rate: 1.9 },
  jib: { area: 88, AR: 4.2, ceY: 7.9, ceZ: -4.0, rate: 1.9 },
  spin: { area: 210, ceY: 10.5, ceZ: -5.5, rate: 0.8, wn: 2.9, hoist: 6, douse: 4, tack: [0, 2.2, -8.9], head: [0, 21, -2.4], bulge: 1.9, chord: 13, spritR: 0 },
  mastZ: -2.0,
  windageCdA: 4.8, windageY: 4,
  reef: { rate: 1.2, jibRate: 0.4, jibLuffZ: -6.2, windMain: 1.2, windJib: 1 },
  engine: { Tmax: 10000, vPitch: 6.6, pos: [0, -0.95, 4.6], washV: 3.5, propWalk: 3000, foldDrag: 5, spin: 50, k: 1.6, exh: [0.5, 9.0] },
  hullPts: [
    [0, -3.12, -0.5], [0, -3.12, 0.4], [0, -3.12, 1.3],
    [0, -0.5, -4], [0, 0.3, -7], [0, 1.6, -8.6], [0, -0.6, 3], [0, 0.1, 8.4],
    [0, -2.4, 6.9], [1.6, -0.45, 0.5], [-1.6, -0.45, 0.5]],
  dims: { loa: 17.71, beam: 5.02, draft: 3.2, wake: [7, 8, 1.5] },
  look: { cloth: { rough: 0.5, trans: 0.7, scrim: 0.05 }, hull: 0x474c52, trim: 0xe6e7e6, anti: 0xe9eaea, boot: 0xeeeeec, cove: 0x474c52, foil: 0xdfe1e2, sail: 0xf0eee8, canvas: 0, cover: 0xa3202a, deck: 'white', deckCol: 0xd3d6d7, wood: 0xdfe1e2, spar: 0xe4e6e7, grip: 0xd8427e,
    name: 'MAIDEN', ink: 0xf0f0ee, no: 'MAIDEN', spin: [[0.9, 0.9, 0.9], [0.62, 0.05, 0.2], [0.06, 0.065, 0.075]] },
  rig: {
    mastTop: 24.7, mastBase: 1.6, mastR: [0.07, 0.14], spr: [9.3, 15.6], sw: 1.35, sprR: 0.03, cableR: 0.017, capD: 4.2, swept: true, sweep: 0.5, stayF: -8.1, stayTop: 20.3, stayA: 8.1,
    boomY: 3.15, boomLen: 7.95, boomOff: 4.02, boomR: [0.075, 0.095],
    mainLuff0: 3.3, mainLuffH: 20.7, mainFoot: 7.6, roach: 0.8,
    jy0: 2.05, jdy: 17.5, jz0: -8.0, jdz: 5.6, jfoot: 7.6, jroach: 0,
    flakeLen: 7, flakeK: 1.4, furlR: [0.03, 0.18], windexK: 1.4, ttK: 1.5, puffK: 1.4, k: 1.5, panel: 1.6, panelS: 1.5,
  },
  geo: {
    keel: { y0: -0.55, depth: 2.6, z0: [-1.2, 0.75], c: [3.0, -1.2], t: 0.13, bulb: null },
    rudder: { pivot: [0, 0, 6.5], st: [[0.1, -0.2, 1.05], [-1.2, -0.05, 0.8], [-2.4, 0.1, 0.55]], t: 0.11 },
    roof: { z0: -4.4, z1: 0.75, H: 0.34, H0: 0.12, wmax: 1.35, wedge: 1.0, ramp: 1.2, ports: [], hatchZ: -3.2, fhatchZ: -5.8 }, hood: 0,
    hullWin: [], stripes: [[0.62, 0.72, 0x101113], [0.72, 0.84, 0xd99a1f], [0.86, 0.9, 0xc4202a]],   // the bands along her topsides: [from, to, colour]
    sheet: { z: 4.9, y: 1.5, w: 1.1, at: 6.9 }, jcar: [1.75, 0.9], solar: false, cowls: [], bowName: [-6.3, 0.42, 2.6],
    helmZ: 6.1, helmY: 0.75, helmK: 1.15, binnacle: false, twinHelm: 0.72, bench: 5.3, benchW: 0.4, pedestals: [2.6, 3.9],
    hw: { SZ: [-6.6, -4.9, -3.2, -1.5, 0.2, 1.9, 3.6, 5.3, 6.9], HT: 0.66, cleats: [[1.35, 7.4], [2.3, -0.6]], winches: [[1.78, 2.4], [1.72, 4.3]], wk: 1.3, swim: null, track: 0 },
  },
};

// Australia II (KA 6, 1982, Ben Lexcen): the 12 Metre with the winged keel that won the America's Cup in 1983, the first challenger to do so in 132 years. LOA 19.21 m, LWL 13.10, beam 3.64, draft 2.72,
// 21.8 t, 175 m2 (Wikipedia; mast, boom and sails scaled off the side view on Wikimedia Commons, keel and wheels from photos taken in the Western Australian Museum). The real one has no engine.
const AUSTRALIA2 = {
  mass: 21800,
  com: [0, -1.75, 0.1],                // three quarters of her weight is lead, most of it in the lower half of the keel
  box: [3.4, 4.6, 16.5],
  buoyStations: 16, buoyZ0: -6.3, buoyZ1: 6.4, buoyAreaTotal: 28.4, buoyY: -0.67, buoyH: 1.75, heaveDamp: 2300,
  wlHull: true, squat: 3.9,
  hullFriction: 44, hullSpeed: 4.6, waveDrag: 4000, heelDragK: 0.7, hullDragY: -0.6,
  keel: { pos: [0, -1.75, -0.3], area: 8.5, slope: 2.8, AR: 3.4 },   // AR: the wings keep the water from slipping round the tip
  rudder: { pos: [0, -1.2, 5.7], area: 1.3, slope: 3.6, AR: 3 },
  yawDamp: 45000, yawDamp2: 150000, yawDampU: 25000, rollDamp: 65000, rollDamp2: 55000, pitchDamp: 360000, helmHeel: 2300,
  main: { area: 107, AR: 4.2, ceY: 9.7, ceBoom: 3.9, rate: 1.9 },
  jib: { area: 68, AR: 4.4, ceY: 7, ceZ: -3.6, rate: 1.9 },
  spin: { area: 230, ceY: 10.5, ceZ: -5.5, rate: 0.8, wn: 2.9, hoist: 6, douse: 4, tack: [0, 1.75, -10.0], head: [0, 20.5, -3.0], bulge: 2, chord: 13.5, spritR: 0 },
  mastZ: -2.6,
  windageCdA: 4.2, windageY: 4.4,
  reef: { rate: 1.2, jibRate: 0.4, jibLuffZ: -6.4, windMain: 1.4, windJib: 1 },
  engine: { Tmax: 6500, vPitch: 5.8, pos: [0, -0.85, 4.6], washV: 3, propWalk: 2200, foldDrag: 3, spin: 50, k: 1.3, exh: [0.75, 9.4] },
  hullPts: [
    [0, -2.65, -0.9], [0, -2.65, 0.8], [0, -2.6, 2.6], [1.3, -2.5, 2.2], [-1.3, -2.5, 2.2],
    [0, -0.7, -3], [0, 0.2, -6.6], [0, 1.1, -9.5], [0, -0.3, 5], [0, 0.7, 9.4], [0, -2.0, 5.9],
    [1.1, -0.6, 0.5], [-1.1, -0.6, 0.5]],
  dims: { loa: 19.21, beam: 3.64, draft: 2.72, wake: [6, 7, 1.25] },
  look: { cloth: { rough: 0.55, trans: 0.6, scrim: 0.12 }, hull: 0xf4f4f1, trim: 0xf0f0ec, anti: 0xe7e9ea, boot: 0x1f7f9c, cove: 0xe3a51d, foil: 0x1f7f9c, sail: 0xefe7d2, canvas: 0, deck: 'white', deckCol: 0xdfe2de, wood: 0xe3a51d, spar: 0xc9ced4,
    name: 'AUSTRALIA II', ink: 0x14181c, no: 'KA 6', spin: [[0.9, 0.55, 0.03], [0.01, 0.24, 0.1], [0.9, 0.9, 0.88]] },
  rig: {
    mastTop: 24.6, mastBase: 1.1, mastR: [0.07, 0.14], spr: [8.2, 14.2], sw: 1.3, sprR: 0.03, cableR: 0.016, capD: 4, stayF: -9.0, stayTop: 23.6, stayA: 9.2,
    boomY: 2.35, boomLen: 11.3, boomOff: 5.7, boomR: [0.08, 0.11],
    mainLuff0: 2.5, mainLuffH: 21.5, mainFoot: 10.9, roach: 0.3,
    jy0: 1.65, jdy: 15.4, jz0: -8.1, jdz: 5.3, jfoot: 7.6, jroach: 0,
    wires: [[[0, 17.2, -2.6], [1.25, 1.1, 5.6]], [[0, 17.1, -2.75], [0, 1.4, -8.2]]],   // running backstays, jib stay
    flakeLen: 10.4, flakeK: 1.5, furlR: [0.03, 0.18], windexK: 1.4, ttK: 1.6, puffK: 1.3, k: 1.5, panel: 1.5, panelS: 1.5,
  },
  geo: {
    keel: { y0: -0.6, depth: 2.05, z0: [0.1, -1.2], c: [2.7, 1.2], t: 0.14, bulb: null, wings: { y: -2.45, z: 1.0, c: [1.9, 0.9], span: 1.45, droop: 0.33 } },   // longer at the bottom than at the hull, wings on its after half
    rudder: { pivot: [0, 0, 5.4], st: [[0.1, -0.2, 0.95], [-1.1, -0.1, 0.8], [-2.05, 0.05, 0.6]], t: 0.11 },
    roof: { z0: -1.6, z1: -0.2, flush: true, sky: [], prisms: [], wmax: 0.8, wedge: 0.8, H: 0, hatchZ: 0, fhatchZ: -4.6 },
    hullWin: [], sheet: { z: 6.9, y: 1.2, w: 0.75, at: 9.4 }, jcar: [1.42, 0.6], solar: false, cowls: [],
    helmZ: 4.9, helmY: 0.86, helmK: 0.95, binnacle: false, twinHelm: 0.46, bench: 4.4, benchW: 0.32, pedestals: [0.9, 2.3],   // coffee grinders
    hw: { SZ: [], HT: 0, cleats: [[0.95, 7.6], [1.6, -1.4]], winches: [[1.3, 1.4], [1.26, 3.2]], wk: 1.5, swim: null, track: 0 },   // no lifelines
  },
};

// Bluenose (1921, W. J. Roue, Lunenburg): the Grand Banks fishing schooner on Canada's dime, never beaten in a series for the fishermen's trophy. LOA 43.6 m without the bowsprit, LWL 34.1, beam 8.2, draft 4.85, 258 t,
// 930 m2 of sail, mainsail 386 of it, mainmast 38.4 m and foremast 31.3 above the deck, booms 24.7 and 9.9 m, 5.3 m of bowsprit (Wikipedia, wjroue.ca). Gaffs, sheer and place of the masts from W. R. MacAskill's photo of 1921.
// Two 250 hp diesels as in Bluenose II of 1963: 8 kn. ponytail: her masts stand upright, the real ones rake aft by about 4 deg.
const BLUENOSE = {
  mass: 258000,
  com: [0, -1.5, 0.1], box: [8, 9, 38],
  buoyStations: 16, buoyZ0: -16, buoyZ1: 16.6, buoyAreaTotal: 196.6, buoyY: -1.2, buoyH: 3.2, heaveDamp: 19000,
  wlHull: true, trimStiff: 1, squat: 10,
  hullFriction: 280, hullSpeed: 7.29, waveDrag: 34000, heelDragK: 0.6, hullDragY: -1.5,
  keel: { pos: [0, -2.9, -0.4], area: 80, slope: 1.9, AR: 1.8 },
  rudder: { pos: [0, -2.4, 16.2], area: 8.5, slope: 3, AR: 2 },
  yawDamp: 2.2e6, yawDamp2: 1.2e7, yawDampU: 3.2e6, rollDamp: 2e6, rollDamp2: 1.5e6, pitchDamp: 2.3e7, helmHeel: 42000,
  main: { area: 650, AR: 3, ceY: 15, ceBoom: 7.2, z0: -0.9, rate: 0.8 },   // mainsail, foresail and both topsails; z0: the point between the masts they swing about
  jib: { area: 280, AR: 3.6, ceY: 12.5, ceZ: -15.8, rate: 0.8 },
  spin: { area: 620, ceY: 16.5, ceZ: -14.5, rate: 0.45, wn: 2, hoist: 20, douse: 10, tack: [0, 4.3, -27.1], head: [0, 31.4, -9.3], bulge: 3.4, chord: 21, spritLen: 8.6, spritR: 0.2 },
  mastZ: 2.6,
  windageCdA: 58, windageY: 9,
  reef: { rate: 0.6, jibRate: 0.25, jibLuffZ: -20, windMain: 12, windJib: 8 },
  engine: { startTime: 2, idleRpm: 600, maxRpm: 1800, Tmax: 36000, vPitch: 6.5, pos: [0, -2.4, 14.6], propWalk: 40000, foldDrag: 80, spin: 28, k: 3.6, exh: [1.9, 21.9] },
  hullPts: [
    [0, -4.0, -8], [0, -4.5, -2], [0, -4.8, 5], [0, -4.8, 12], [0, -4.6, 16.4],
    [0, -1.6, -12], [0, 0.1, -16.8], [0, 3.0, -21.5], [0, 0.1, 17.5], [0, 1.4, 21.6],
    [3, -1.6, -2], [-3, -1.6, -2], [3, -1.6, 6], [-3, -1.6, 6]],
  dims: { loa: 43.6, beam: 8.2, draft: 4.85, wake: [15.5, 17, 2.4] },
  look: { cloth: { rough: 0.85, trans: 0.45, scrim: 0 }, hull: 0x111315, trim: 0xe9e6dc, anti: 0x6d241c, boot: 0xe9e6dc, cove: 0xc99a2e, foil: 0x6d241c, sail: 0xe9dfc6, canvas: 0, cover: 0xd9ceb2, deck: 'pale', wood: 0x6a3d1c, spar: 0xc9a56a, brass: 0xb8923a, railK: 2, gilt: true,
    name: 'BLUENOSE', no: '1', spin: [[0.9, 0.85, 0.72], [0.82, 0.75, 0.6]] },
  rig: {
    mastTop: 40.2, mastBase: 1.6, mastR: [0.13, 0.27], spr: [24, 24.8], sw: 1.6, sprR: 0.05, cableR: 0.03, capD: 2, stayF: -26.9, stayTop: 30, stayA: null, foreZ: -8.3,   // foreZ: the jibs hang on the foremast
    boomY: 3.95, boomLen: 24.7, boomOff: 12.4, boomR: [0.14, 0.2],
    mainLuff0: 4.2, mainLuffH: 17, mainFoot: 23.6, roach: 0, head: 10.3, rise: 9, topY: 38.6,   // gaff: reaches `head` m out and `rise` m up from its jaws; topY: head of the topsail above it
    jy0: 4.6, jdy: 23.6, jz0: -26.6, jdz: 17.2, jfoot: 14, jroach: 0, jrise: 3.6,
    stay: { y0: 3.9, dy: 16.5, z0: -20.6, dz: 11.6, foot: 8.8, roach: 0 },
    mast2: { z: -8.3, top: 33.2, base: 1.7, r: [0.12, 0.25], spr: [21.6], sw: 1.4, boomY: 3.95, boomLen: 10, boomOff: 5.05, boomR: [0.11, 0.14], luff0: 4.2, luffH: 14.8, foot: 9.6, head: 7.9, rise: 5.6, topY: 31.6 },   // foremast
    wires: [[[0, 32.6, -8.3], [0, 4.2, -26.9]], [[0, 24, 2.6], [3.7, 1.9, 9.5]]],
    flakeLen: 22, flakeK: 2.3, furlR: [0.08, 0.4], windexK: 3, ttK: 4, puffK: 3, k: 3, panel: 0.75, panelS: 1.5,
  },
  geo: {
    keel: { y0: -1.5, depth: 3.3, z0: [-11, 5], c: [24.6, -6.2], t: 0.04, bulb: null },
    rudder: { pivot: [0, -0.2, 16.6], st: [[0.2, -0.1, 1.5], [-2.2, -0.25, 1.9], [-4.3, -0.5, 1.7]], t: 0.12 },
    roof: { z0: 9.6, z1: 14.2, flush: true, sky: [[-13.2, 1.5, 1.5, 0.5], [-2.2, 2.2, 2.2, 0.55], [6.6, 1.8, 2.2, 0.55]], prisms: [], wmax: 1.6, wedge: 1.4, H: 0, hatchZ: 0, fhatchZ: -17.6 }, trunks: [[11.9, 3.6, 4.4, 0.75]],   // hatches of the fish hold; trunks: low cabin tops [z, width, length, height]
    hullWin: [], bulwark: 0.62, sheet: { z: 20.6, y: 2.75, w: 1.0, at: 17.9 }, jcar: [2.9, -5.6], jcar2: [2.4, -8.8], solar: false, cowls: [], bowName: [-17.6, 0.5, 3.4],
    helmZ: 17.2, helmY: 0.95, helmK: 1.6, binnacle: false, hardware: false, classicWheel: true, deckWinch: [5.4, 8.2], hatchK: 2.2,
    lifelines: { SZ: [], HT: 0 },
  },
};
const OVER = { sloop: {}, hanse460: HANSE460, gipsymoth: GIPSYMOTH, maiden: MAIDEN, australia2: AUSTRALIA2, comanche: COMANCHE, endeavour: ENDEAVOUR, bluenose: BLUENOSE, optimist: OPTIMIST };
const C = merge(C0, OVER[BOAT]);

export const _C = C;   // debug/tuning handle
const Y = new THREE.Vector3(0, 1, 0), _sp = new THREE.Vector3();
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MAIN_TWIST = 0.32;  // main twist with the vang at half
const JIB_TWIST = 0.4;   // jib twist with the car mid-track
const GYBE = 0.26;       // rad by the lee at which an eased sail gybes (~15 deg)
const aloft = (y) => Math.pow(Math.max(y, 0.5) / 10, 0.11);   // wind y metres above the sea as a share of the set wind, which is the one at 10 m (usual power law over open sea)
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Shared foil/sail coefficient model: linear to stall, flat-plate beyond.
function coef(a, slope, stall, clPost, cd0, AR, cdPlate) {
  const s = Math.sign(a), x = Math.abs(a);
  const w = smooth(stall, stall + 0.2, x);
  const cl = s * (slope * Math.min(x, stall) * (1 - w) + clPost * Math.sin(2 * x) * w);
  const cd = cd0 + (cl * cl) / (Math.PI * AR * 0.85) * (1 - w) + cdPlate * Math.sin(x) ** 2 * w;
  return [cl, cd];
}

// Hull plan shape used by the physics (buoyancy sample layout). s: 0 bow .. 1 stern.
const HULL_L = 10;
function halfBeam(s) {                           // sloop only; C.wlHull boats use the visual hull at the waterline
  const bow = Math.pow(Math.sin(Math.min(1, s / 0.62) * Math.PI / 2), 0.85);
  const stern = s > 0.72 ? 1 - 0.2 * ((s - 0.72) / 0.28) ** 2 : 1;
  return 1.62 * bow * stern;
}

// ---------------------------------------------------------------------------
// Visual hull lines (cosmetic only; physics uses halfBeam above). Model frame:
// waterline at y = C.restWL, bow -Z, stern +Z. s: 0 stem .. 1 transom.
// ---------------------------------------------------------------------------
const VH0 = {
  z0: -4.75, z1: 4.85, ov: 0.30, tr: 0.15, ns: 32, R: 20, cpA: 20, cpB: 29, sole: 0.58, rb: 0.6, rbF: 99,
  B: 1.62, bowP: 1.9, sB: 0.62, sK: 0.14,                                      // half-beam at the sheer: max, entry exponent, station of max, stern taper
  fb: 0.95, shB: 0.24, shS: 0.03,                                              // sheer: freeboard, bow rise, stern drop
  yb0: -0.5, rock: 0.08, sF: 0.34, kF: 0.36, pF: 2, sA: 0.7, kA: 0.36, pA: 2,  // keel line: mid depth, rocker, forefoot / stern lift (start, rise, exponent)
  cv: [0.2, 0.12, 0.06],                                                       // cove stripe offsets below the sheer
  chine: 0, foot: 0,                                                           // height of a soft chine that runs from the stem to midships (0 = none), radius of the forefoot
  bowOff: 0.45, foamN: 32, spRef: 4.5, fk: 1,                                  // waterline bow offset from the stem, foam points / speed scale / size scale
};
const VHS = {
  sloop: VH0,
  // Hanse: read off the builder's profile drawing (57.7 px = 1 m, scaled on the 13.87 m hull and the 2.25 m draft): the keel line is one shallow arc, 0.81 m deep, that meets the water
  // at the stem and at the transom; the sheer is all but straight; the chine lies 0.33 m above the water from the stem to midships. The outline from above follows the deck plan within 2 %: full beam to the stern
  hanse460: { ...VH0, z0: -6.95, z1: 6.92, ov: -0.18, tr: 0.14, ns: 40, cpA: 30, cpB: 39, sole: 0.55, rb: 0.9,   // ov < 0: the stem rakes aft going up
    B: 2.395, bowP: 2.6, sB: 0.71, sK: 0, cut: 0.05, fb: 1.49, shB: -0.05, shS: 0.3, yb0: -0.726, rock: 0, sF: 0.54, kF: 0.549, pF: 1.54, sA: 0.54, kA: 0.846, pA: 2,
    chine: 0.41, foot: 0.2, cv: [0.225, 0.205, 0.1], bowOff: 0.05, foamN: 40, spRef: 6.3, fk: 1.4 },
  endeavour: { ...VH0, z0: -19.8, z1: 19.4, ov: 0, tr: 0.4, ns: 48, cpA: 36, cpB: 43, sole: 0.5, rb: 0.9, rbF: 0.45,
    B: 3.0, bowP: 1.6, sB: 0.5, sK: 0.42, fb: 1.22, shB: 0.55, shS: 0.12, yb0: -1.45, rock: 0.25, sF: 0.46, kF: 2.85, pF: 1.5, sA: 0.52, kA: 2.1, pA: 1.25,
    cv: [0.62, 0.5, 0.25], bowOff: 6.8, foamN: 56, spRef: 7.8, fk: 2.2 },
  // plumb stem, full beam carried to the stern, sheer falling aft, a hard chine 0.6 m above the water: from the photos (the transom scaled on her beam)
  comanche: { ...VH0, z0: -15.24, z1: 15.24, ov: -0.35, tr: 0.02, ns: 48, cpA: 31, cpB: 48, sole: 0.85, rb: 0.9,
    B: 3.9, bowP: 1.9, sB: 0.74, sK: 0.02, cut: 0.03, fb: 2.2, shB: -0.3, shS: 0.8, yb0: -0.42, rock: 0, sF: 0.5, kF: 0.34, pF: 1.8, sA: 0.55, kA: 0.42, pA: 1.7,
    chine: 0.6, hard: true, foot: 0.25, cv: [0.2, 0.12, 0.06], bowOff: 0.1, foamN: 56, spRef: 10, fk: 2.1 },
  // the keel lines below cross the water where the published waterline length puts them; pF and pA (how the ends rise) are fitted to that
  gipsymoth: { ...VH0, z0: -8.1, z1: 7.9, ov: 0, tr: 0.25, ns: 40, cpA: 25, cpB: 31, sole: 0.62, rb: 0.95, rbF: 0.55,
    B: 1.6, bowP: 1.75, sB: 0.5, sK: 0.55, fb: 1.18, shB: 0.42, shS: 0.02, yb0: -0.95, rock: 0, sF: 0.5, kF: 2.45, pF: 2.5, sA: 0.5, kA: 1.72, pA: 1.85,
    cv: [0.2, 0.17, 0.08], bowOff: 2.4, foamN: 40, spRef: 5.5, fk: 1.3 },
  maiden: { ...VH0, z0: -8.75, z1: 8.3, ov: 0, tr: 0.7, ns: 40, cpA: 23, cpB: 38, sole: 0.62, rb: 0.85, rbF: 0.5, boot: 0.54,   // boot: top of the stripe over the waterline
    B: 2.51, bowP: 1.7, sB: 0.58, sK: 0.42, fb: 1.42, shB: 0.45, shS: 0.05, yb0: -0.68, rock: 0, sF: 0.5, kF: 2.4, pF: 5, sA: 0.55, kA: 0.95, pA: 1.8,
    cv: [0.2, 0.12, 0.06], bowOff: 1.7, foamN: 40, spRef: 7, fk: 1.5 },
  australia2: { ...VH0, z0: -9.6, z1: 9.4, ov: 0, tr: 0.2, ns: 40, cpA: 20, cpB: 33, sole: 0.34, rb: 0.95, rbF: 0.5,
    B: 1.82, bowP: 1.75, sB: 0.5, sK: 0.5, fb: 1.08, shB: 0.32, shS: 0.08, yb0: -0.88, rock: 0, sF: 0.5, kF: 2.1, pF: 2, sA: 0.45, kA: 1.55, pA: 1.4,
    cv: [0.17, 0.12, 0.05], bowOff: 3.05, foamN: 44, spRef: 6.5, fk: 1.4 },
  bluenose: { ...VH0, z0: -21.8, z1: 21.5, ov: 0, tr: 0.35, ns: 48, cpA: 41, cpB: 46, sole: 1.62, rb: 1.9, rbF: 0.5,
    B: 4.1, bowP: 1.8, sB: 0.48, sK: 0.42, fb: 1.72, shB: 1.7, shS: -0.6, yb0: -2.2, rock: 0, sF: 0.48, kF: 5.3, pF: 3, sA: 0.55, kA: 3.7, pA: 1.86,
    cv: [0.34, 0.24, 0.06], bowOff: 5.2, foamN: 56, spRef: 8, fk: 2.5 },
  optimist: { ...VH0, ...PRAM_VH },   // pram: her own shape functions, flat panels between two transoms
};
const VH = VHS[BOAT];
const vz = (s) => VH.z0 + s * (VH.z1 - VH.z0);
const sOfZ = (z) => clamp((z - VH.z0) / (VH.z1 - VH.z0), 0, 1);
function vB(s) {                                   // half-beam at the sheer: fine entry, max beam aft of mid, wide transom
  if (VH.pram) return VH.pram.B(s);
  const x = Math.min(1, s / VH.sB), a = s > VH.sB ? VH.sK * ((s - VH.sB) / (1 - VH.sB)) ** 1.5 : 0;
  return VH.B * (1 - (1 - x) ** VH.bowP) * (1 - a);
}
const vYd = (s) => VH.pram ? VH.pram.yd(s) : VH.fb + VH.shB * (1 - s) ** 2.2 - VH.shS * s;     // sheer line rising to the bow
function vYb(s) {                                  // keel line: shallow canoe body, slight rocker, forefoot + stern lift
  if (VH.pram) return VH.pram.yb(s);
  let y = VH.yb0 + VH.rock * ((s - 0.5) / 0.5) ** 2;
  if (s < VH.sF) y += VH.kF * ((VH.sF - s) / VH.sF) ** VH.pF;
  if (s > VH.sA) y += VH.kA * ((s - VH.sA) / (1 - VH.sA)) ** VH.pA;
  return y;
}
const crown = (B) => 0.07 * Math.min(1, B / 1.3);
const dk = (s, u) => vYd(s) + crown(vB(s)) * (1 - u * u);               // deck height at fraction u of half-beam
// longitudinal position: plumb-ish raked stem with overhang, reverse-raked transom
// the Hanse's transom is one flat plane; only its edge to the hull side is rounded, by the radius r. How far the corner stands ahead of the plane, over the last station.
// u: share of the half-breadth (1 = the hull side)
export function sternCut(r, s, u) {
  const t = clamp((Math.abs(u) - 0.979) / 0.021, 0, 1);
  return -clamp((s - 0.975) / 0.025, 0, 1) * r * (1 - Math.sqrt(1 - t * t));
}
const STERN_U = [-1, -0.998, -0.993, -0.987, -0.979, -0.85, -0.6, -0.3, 0, 0.3, 0.6, 0.85, 0.979, 0.987, 0.993, 0.998, 1];
// a strip of m rows across the stern, at(row, u) -> point, rows from the bottom up (or from aft forward for a deck): appends to pos, triangles to ix
export function sternGrid(pos, ix, m, at) {
  const o = pos.length / 3, n = STERN_U.length;
  for (let j = 0; j < m; j++) for (const u of STERN_U) pos.push(...at(j, u));
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n - 1; i++) { const a = o + j * n + i, c = a + n; ix.push(a, a + 1, c, a + 1, c + 1, c); }
}
function hz(s, y, yb, yd, u = 1) {
  if (VH.pram) return VH.pram.z(s, y);
  return vz(s) + (VH.cut ? sternCut(VH.cut, s, u) : 0) - VH.ov * Math.max(0, 1 - s / 0.25) ** 2 * clamp((y + 0.1) / 1.3, 0, 1)
    + VH.tr * Math.max(0, (s - 0.8) / 0.2) ** 2 * (1 - clamp((y - yb) / (yd - yb), 0, 1))
    + (VH.foot ? VH.foot * Math.max(0, 1 - s / 0.06) * (1 - Math.sqrt(1 - clamp(1 - (y - yb) / VH.foot, 0, 1) ** 2)) : 0);
}
const _bow = (u, n) => Math.pow(1 - Math.pow(1 - clamp(u, 0, 1), n), 1 / n);   // superellipse quarter, 0 at the keel
function vSecX(s, y) {                             // half-breadth at height y: superellipse bilge + flared topsides
  if (VH.pram) return VH.pram.x(s, y);
  const yb = vYb(s), yd = vYd(s), B = vB(s);
  if (VH.chine) {   // one full curve from the keel to the deck, and ahead of midships the same up to the chine with flat, flared topsides above it
    const n = 1.5 + 1.2 * smooth(0, 0.7, s), arc = (top) => _bow((y - yb) / (1.35 * (top - yb)), n) / _bow(1 / 1.35, n);   // 1.35: it still widens where it ends
    const c = VH.hard ? 1 : 1 - smooth(0.2, 0.62, s), Bc = B * (1 - (VH.hard ? 0.02 : 0.06) - 0.3 * (1 - s) ** 2.5), yc = Math.max(VH.chine, yb + 0.05);
    return B * arc(yd) * (1 - c) + (y <= yc ? Bc * arc(yc) : Bc + (B - Bc) * Math.min(1, (y - yc) / (yd - yc))) * c;
  }
  const rb = Math.min(VH.rb, VH.rbF * (yd - yb));
  const Bw = B * (1 - (0.08 + 0.3 * (1 - s) ** 2.5)), n = 2 + smooth(0.3, 0.8, s);   // firmer bilge aft
  if (y <= yb + rb) { const u = clamp((y - yb) / rb, 0, 1); return Bw * Math.pow(Math.max(0, 1 - Math.pow(1 - u, n)), 1 / n); }
  return Bw + (B - Bw) * Math.pow((y - yb - rb) / (yd - yb - rb), 1.25);
}
const deckAt = (x, z) => { const s = sOfZ(z), B = vB(s); return dk(s, B > 1e-6 ? clamp(x / B, -1, 1) : 0); };
// point on the deck edge inset by `off`, `h` above the deck (stanchions, rails)
function edgePt(sx, s, off, h) {
  const B = vB(s), x = sx * Math.max(0, B - off), y = dk(s, B > 1e-6 ? x / B : 0) + h;
  return [x, y, hz(s, y, vYb(s), vYd(s), B > 1e-6 ? x / B : 0)];
}
// The leeward shrouds, a plane from the mast to the chainplates, stop the boom and hold the mainsail: nothing of the main goes ahead of them.
// k: how far the plane runs aft per metre outboard, gap: room for the wires and spreaders
const SHR = C.rig.bare ? { boom: () => Math.PI / 2, push: () => 0 } : (() => {
  const R = C.rig, cp = edgePt(1, sOfZ(C.mastZ + R.sweep), 0.1, 0.02), k = (R.sweep + 0.05) / cp[0], x = cp[0] * (R.spr[1] - R.boomY) / (R.spr[1] - cp[1]);
  const bag = C.look.canvas ? R.boomR[1] * 0.8 + 0.1 * Math.sqrt(C.dims.loa / 10) : R.boomR[1] * 0.85;
  return { k, gap: 2.73 * R.sprR + 0.015,
    boom: (b) => Math.atan2(1, k) - Math.asin(Math.min(1, (Math.max(bag, 1.3 * (0.04 + 0.22 * b) * R.flakeK) + 2 * R.cableR) / (x * Math.hypot(1, k)))),   // widest boom angle; b = part of the main stowed on it
    push: (x, z, mz = C.mastZ) => Math.max(0, mz + Math.abs(x) * k + SHR.gap - z) };   // how far aft the shrouds push the cloth at (x, z)
})();

function teakTexture(pale = false) {
  if (typeof document === 'undefined') return null;
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const NP = 16, pw = S / NP;
  for (let i = 0; i < NP; i++) {
    const hue = pale ? 40 + rnd() * 6 : 30 + rnd() * 5, sat = pale ? 22 + rnd() * 10 : 28 + rnd() * 9, y0 = rnd() * S, l0 = (pale ? 78 : 50) + rnd() * 9, l1 = (pale ? 78 : 50) + rnd() * 9;
    for (const [a, b, l] of [[0, y0, l0], [y0, S, l1]]) { g.fillStyle = `hsl(${hue},${sat}%,${l}%)`; g.fillRect(i * pw, a, pw, b - a); }
    for (let k = 0; k < 26; k++) { g.fillStyle = `rgba(${rnd() < 0.55 ? '70,44,22' : '214,180,130'},${0.04 + rnd() * 0.1})`; g.fillRect(i * pw + rnd() * pw, rnd() * S, 0.5 + rnd(), S * (0.15 + rnd() * 0.5)); }   // grain
    g.fillStyle = 'rgba(25,15,8,0.9)'; g.fillRect(i * pw, 0, 2, S); g.fillRect(i * pw, y0 - 1, pw, 2);   // caulked seams + butt joint
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// NACA 00xx foil lofted along a span axis (y). st: [{y, z0 (leading edge z), c (chord), t (thickness ratio)}]
function foilGeo(st, NP = 14) {
  const M2 = 2 * NP, p = [], ix = [];
  for (const k of st) for (let j = 0; j < M2; j++) {
    const up = j <= NP, xc = (1 - Math.cos(Math.PI * (up ? j : M2 - j) / NP)) / 2;
    const yt = 5 * k.t * (0.2969 * Math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    p.push((up ? 1 : -1) * yt * k.c, k.y, k.z0 + k.c * xc);
  }
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < M2; j++) {
    const a = i * M2 + j, b = i * M2 + (j + 1) % M2, c = a + M2, d = b + M2; ix.push(a, b, c, b, d, c);
  }
  const ci = p.length / 3, e = (st.length - 1) * M2; let cy = 0, cz = 0;
  for (let j = 0; j < M2; j++) { cz += p[(e + j) * 3 + 2] / M2; cy = p[(e + j) * 3 + 1]; }
  p.push(0, cy, cz);
  for (let j = 0; j < M2; j++) ix.push(ci, e + (j + 1) % M2, e + j);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
  return g;
}

// Sweep a 2D profile [[a (sideways), b (up)]...] along a polyline [[x,y,z]...] (capped, indexed, smooth)
function sweep(path, prof) {
  const pts = path.filter((q, i) => i === 0 || Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1], q[2] - path[i - 1][2]) > 1e-4);
  const n = pts.length, m = prof.length, p = [], ix = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)];
    let tx = c[0] - a[0], ty = c[1] - a[1], tz = c[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const vert = Math.abs(ty) > 0.9;                         // R = T x Y (T x Z for vertical runs)
    let rx = vert ? ty : -tz, ry = vert ? -tx : 0, rz = vert ? 0 : tx;
    const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const ux = ry * tz - rz * ty, uy = rz * tx - rx * tz, uz = rx * ty - ry * tx;      // U = R x T
    for (const [A, B] of prof) p.push(pts[i][0] + rx * A + ux * B, pts[i][1] + ry * A + uy * B, pts[i][2] + rz * A + uz * B);
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) {
    const a = i * m + j, b = i * m + (j + 1) % m, c = a + m, d = b + m; ix.push(a, c, b, b, c, d);
  }
  for (const [ring, flip] of [[0, 1], [n - 1, 0]]) {
    const ci = p.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < m; j++) { cx += p[(ring * m + j) * 3] / m; cy += p[(ring * m + j) * 3 + 1] / m; cz += p[(ring * m + j) * 3 + 2] / m; }
    p.push(cx, cy, cz);
    for (let j = 0; j < m; j++) { const a = ring * m + j, b = ring * m + (j + 1) % m; flip ? ix.push(ci, b, a) : ix.push(ci, a, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
  return g;
}
const circle = (r, n = 6) => Array.from({ length: n }, (_, i) => [r * Math.cos(i / n * 2 * Math.PI), r * Math.sin(i / n * 2 * Math.PI)]);
const rrect = (w, h, c) => [[-w / 2 + c, 0], [w / 2 - c, 0], [w / 2, c], [w / 2, h - c], [w / 2 - c, h], [-w / 2 + c, h], [-w / 2, h - c], [-w / 2, c]];

// Indexed merge (position/normal/uv) so static parts of one material become one draw call.
function mergeGeos(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), UV = new Float32Array(nv * 2), IX = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    P.set(g.attributes.position.array, vo * 3); N.set(g.attributes.normal.array, vo * 3);
    if (g.attributes.uv) UV.set(g.attributes.uv.array, vo * 2);
    for (let k = 0; k < g.index.count; k++) IX[io + k] = g.index.array[k] + vo;
    vo += g.attributes.position.count; io += g.index.count; g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(P, 3)); m.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  m.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); m.setIndex(new THREE.BufferAttribute(IX, 1));
  return m;
}
// per-frame normals for an indexed mesh without three's per-call Vector3 work (sails reshape every frame)
function fastNormals(g) {
  if (!g.attributes.normal) { g.computeVertexNormals(); return; }
  const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array;
  n.fill(0);
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz; n[b] += nx; n[b + 1] += ny; n[b + 2] += nz; n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  g.attributes.normal.needsUpdate = true;
}

// planar "world" UVs (metres) by dominant normal axis, so teak planks keep a constant scale on any face
function worldUV(g) {
  const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, P.getX(i), P.getZ(i)); else if (ax >= az) uv.setXY(i, P.getZ(i), P.getY(i)); else uv.setXY(i, P.getX(i), P.getY(i));
  }
}

// Hull look: (1) reflections pointing below the horizon see dark sea instead of the sky env's bright lower half;
// (2) waterline shimmer: moving bands of sunlight reflected off the waves onto the topsides (emissive add, fades with height).
// (3) wet topsides: uWet = model-space height the paint is wet up to, at bow / midships / stern, port then starboard
const SHIM = { uTime: { value: 0 }, uWaterY: { value: 0 }, uShimH: { value: 0.9 }, uShim: { value: 0.25 }, uSeaCol: { value: new THREE.Color(0x1d4256) },
  uWet: { value: [-9, -9, -9, -9, -9, -9] }, uWetZ: { value: new THREE.Vector2(-5, 5) } };
export const _SHIM = SHIM;   // debug/tuning handle

// ---- sail shape, shared by the cloth, the telltales and other players' boats ----
// d = how the sail is loaded (visual only): flap 0..1, ph = wave phase, depth = belly, e = draft warp (<1 forward), flut = leech flutter
export const SAIL_REST = { flap: 0, ph: 0, depth: 1, e: 0.82, flut: 0 };
export function sailOff(u, v, len, d, s, camber, k) {
  const w = Math.pow(u, d.e);
  let off = -s * camber * d.depth * len * 4 * w * (1 - w) * (1 - 0.35 * v);
  if (d.lace) off *= 1 - v ** 4;   // the head is laced to a straight gaff
  if (d.flap > 0.002) {   // irregular waves running luff -> leech, growing aft; head to wind the whole cloth shakes
    const p = d.ph + k, q = Math.sin(p - u * 8 + v * 3) * 0.55 + Math.sin(p * 1.63 - u * 12 - v * 7 + k) * 0.3 + Math.sin(p * 0.47 - u * 4 + v * 11) * 0.25;
    off += d.flap * len * 0.19 * Math.pow(u, 1.4 - 0.7 * d.flap) * (0.75 + 0.25 * Math.sin(p * 0.23 + v * 5)) * q;
  }
  if (d.flut) off += d.flut * len * 0.006 * u ** 8 * Math.sin(d.ph * 2.3 - v * 26 + k);   // the leech is never quite still
  return off;
}

// ---- sailcloth: procedural seams / patches / tapes / battens + backlit translucency (patched into MeshStandardMaterial) ----
// uv = (metres from luff along the chord, metres of cloth height from the sail's own foot); sl = local chord length in metres.
// sail number and class letters (dark ink on alpha), read by the cloth shader
function markTexture(txt) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const g = cv.getContext('2d'), [a, b = ''] = txt.split(' '); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 118px "Helvetica Neue", Arial, sans-serif'; g.fillText(a, 256, b ? 66 : 128); g.fillText(b, 256, 190); const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; return t;
}
export const SAIL = { trans: 0.7, seam: 0.16, weave: 0.025, foot: 0.12, crease: 3.2 };   // tuning: backlight strength, seam darkness, weave contrast, foot shading, crease depth
// creases that follow the loads, in cloth metres: x from the luff, h up from the sail's own foot, L = local chord
const CREASE = `
uniform vec4 uCr; uniform vec2 uFl; uniform float uCrK;
float sFold(vec2 q, float R, float n, float k) {   // soft ridges radiating from a corner
  float r = length(q), a = atan(q.y, q.x);
  return sin(a * n + 1.7 * sin(r * 0.9 / k + a * 3.0)) * min(r, R) * smoothstep(0.08 * k, 0.5 * k, r) * exp(-r / R);
}
float sCrease(float x, float h, float L) {
  x = max(x, 0.0); L = max(L, 0.01);   // seen edge-on, pixels next to the cloth read far outside it: exp(-x) overflowed there, 0 * inf = NaN, and one such pixel in the mirror flashed the whole sea white
  float H = uSail.x, k = uSail.w, y = h - uCr.w, hard = uCr.x, soft = uCr.y, slack = uCr.z, taut = 1.0 - uFl.x;
  float fine = 1.0 - smoothstep(0.04, 0.12, (fwidth(x) + fwidth(h)) / k);   // fade what the pixels can't hold
  // fans from clew, tack and head; a harder sheet draws them further into the sail
  float c = taut * ((0.006 + 0.014 * hard) * sFold(vec2(L - x, y), H * (0.06 + 0.07 * hard), 15.0, k) + (0.006 + 0.008 * hard) * sFold(vec2(x, y), H * 0.075, 14.0, k)
    + 0.012 * (0.4 + hard) * sFold(vec2(x + 0.03 * k, H - h), H * 0.08, 24.0, k));
  // tension lines: one just inside the leech, and diagonals from the clew toward the luff
  float le = (L - x - 0.1 * L) / (0.035 * L + 0.01), dg = (y - (L - x) * 0.75) / (0.28 * k), dg2 = (y - (L - x) * 1.45) / (0.4 * k), reach = smoothstep(0.0, 0.3 * L, x);
  c += taut * hard * k * (0.012 * exp(-le * le) + reach * (0.022 * exp(-dg * dg) + 0.016 * exp(-dg2 * dg2)));
  // eased or soft halyard: short wrinkles off the luff
  c += taut * soft * 0.022 * k * sin(h * 13.0 / k + 1.8 * sin(h * 2.9 / k) + x * 3.0 / k) * exp(-x / (0.16 * L + 0.05));
  // folds along the foot, and the bundle above the reef line
  c += (0.008 + 0.02 * soft + 0.025 * min(uCr.w, 1.0)) * k * sin(x * 7.0 / k + 2.0 * sin(x * 2.3 / k) + y * 9.0 / k) * exp(-max(y, 0.0) / (0.3 * k)) * smoothstep(0.0, 0.2 * k, y);
  // light air: big slack folds hanging diagonally
  c += slack * 0.06 * k * sin((x * 1.1 + h * 0.65) * 3.2 / k + 2.2 * sin(h * 0.8 / k - x * 0.5 / k)) * sin(3.14159 * clamp(x / max(L, 0.01), 0.0, 1.0));
  // flapping: ripples chasing aft
  c += uFl.x * 0.012 * k * (x / max(L, 0.01)) * sin(uFl.y * 1.7 - x * 7.0 / k + 2.4 * sin(h * 1.9 / k + x / k - uFl.y * 0.6)) * (0.5 + 0.5 * sin(h * 1.3 / k - x * 2.1 / k + uFl.y * 0.45));
  if (uSail.z > 0.5) { float bd = 1e3; for (int i = 1; i < 5; i++) bd = min(bd, abs(h - 0.2 * float(i) * H)); c += 0.011 * k * exp(-pow(bd / (0.09 * k), 2.0)) * smoothstep(0.0, 0.5 * L, x); }   // battens stand proud
  // seams pucker a little
  float P = uSail.y, d = abs(fract(h / P + 0.5) - 0.5) * P;
  return c + fine * 0.0007 * k * sin(x * 38.0 / k + h * 3.0) * exp(-pow(d / (0.05 * k), 2.0));
}
`;
const sailCloth = (mat, o) => {
  const U = { uTrans: { value: SAIL.trans }, uSeamK: { value: SAIL.seam }, uWeaveK: { value: SAIL.weave }, uFootK: { value: SAIL.foot },
    uSail: { value: new THREE.Vector4(o.H, o.panel, o.battens, o.k) },   // sail height, panel spacing, batten pockets (0/1), scale k (sloop = 1)
    uCr: { value: new THREE.Vector4(0.6, 0.2, 0, 0) }, uFl: { value: new THREE.Vector2() }, uScrim: { value: o.scrim || 0 }, uCrK: { value: SAIL.crease }, uReef: { value: new THREE.Vector3(...(o.reefs || [9, 9]), 9) } };   // uReef: reef rows as fractions of the sail height   // creases: sheet/load tension, eased-cloth wrinkles, light-air slack, reefed height; flap amount + phase
  if (o.trans) U.uTrans.value = o.trans;
  mat.userData.sail = U;
  if (o.mark) U.uMark = { value: o.mark };
  if (o.art) { U.uArt = { value: o.art }; U.uArtK = { value: new THREE.Vector3(...ART, o.peak / o.H) }; }   // the whole sail as a picture (optimist.js)
  if (o.sun) U.uSun = { value: new THREE.Color(o.sun) };   // dark strips against the sun: leech and foot of the jib (what stays outside when it is rolled up), upper leech of the main
  mat.customProgramCacheKey = () => 'sailcloth' + (o.ink ?? '') + !!o.art + !!o.mark + !!o.crease + (o.sun ? o.jib ? 'j' : 'm' : '');
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float sl; varying vec2 vSu; varying float vSl;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSu = uv; vSl = sl;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vSu; varying float vSl; uniform vec4 uSail; uniform float uTrans, uSeamK, uWeaveK, uFootK, uScrim; uniform vec3 uReef;${o.mark ? '\nuniform sampler2D uMark;' : ''}${o.art ? '\nuniform sampler2D uArt; uniform vec3 uArtK;' : ''}${o.sun ? '\nuniform vec3 uSun;' : ''}${o.crease ? CREASE : ''}
float sTh = 1.0, sWv = 0.0;
float sLine(float d, float w, float aa) { return 1.0 - smoothstep(w, w + aa, d); }
float sHash(float n) { return fract(sin(n * 127.1) * 43758.5); }
float sFan(vec2 p, float r, float aa) {   // layered triangular corner patches: returns layer count + stitched edge
  float c = 0.0; for (int i = 0; i < 3; i++) { float k = r * (1.0 - 0.28 * float(i)); c += 1.0 - smoothstep(1.0, 1.0 + aa / k, p.x / k + p.y / (k * 1.3)); } return c; }
`).replace('#include <color_fragment>', `#include <color_fragment>
{
  float x = vSu.x, h = vSu.y, L = vSl, H = uSail.x, P = uSail.y, k = uSail.w, aa = fwidth(h) + fwidth(x) + 1e-4;
  // crosscut panels: double-stitched seam, slight per-panel tone
  float pi = floor(h / P), d = abs(fract(h / P + 0.5) - 0.5) * P, sm = max(sLine(abs(d - 0.012 * k), 0.003 * k, aa), 0.35 * sLine(d, 0.012 * k, aa));
  float dk = sm; sTh += 0.9 * sm;
  diffuseColor.rgb *= 1.0 + 0.018 * (sHash(pi + uSail.x) - 0.5) * 2.0;
  // luff tape, leech tape, foot tape
  float lt = sLine(x, 0.05 * k, aa) + sLine(L - x, 0.04 * k, aa) + sLine(h, 0.05 * k, aa) * step(0.5, uSail.z); dk += 0.5 * min(lt, 1.0); sTh += 0.8 * min(lt, 1.0);
  // corner patches: tack (x,h), clew (L-x,h), head (x,H-h); stitched outline
  float r = 0.075 * H + 0.4 * k, pc = sFan(vec2(x, h), r, aa) + sFan(vec2(L - x, h), r, aa) + sFan(vec2(x, H - h), r * 0.8, aa);
  dk += 0.1 * pc; sTh += 0.75 * pc;
  // batten pockets: strips from the leech, partly into the sail
  if (uSail.z > 0.5) { float bd = 1e3; for (int i = 1; i < 5; i++) bd = min(bd, abs(h - 0.2 * float(i) * H)); float inb = (1.0 - smoothstep(0.1 * k, 0.1 * k + aa, bd)) * (1.0 - smoothstep(0.0, aa, (L - x) - min(1.6 * k, 0.3 * L)));
    dk += 0.18 * inb; sTh += 1.2 * inb; }
  // reef rows: a tie eyelet every half metre, reinforced at luff and leech
  for (int i = 0; i < 3; i++) { float ry = h - uReef[i] * H, dx = (fract(x / (0.45 * k)) - 0.5) * 0.45 * k, dot_ = sLine(length(vec2(dx, ry)), 0.022 * k, aa), pt = sLine(length(vec2(min(x, L - x) * 0.7, ry)), 0.17 * k, aa);
    dk += 1.6 * dot_ + 0.25 * sLine(abs(ry), 0.006 * k, aa) + 0.35 * pt; sTh += 0.9 * pt; }
  // weave (fades with distance), large-scale wrinkles near clew/luff, soft foot shade
  sWv = sin(x * 1100.0) * sin(h * 1100.0) * (1.0 - smoothstep(0.004, 0.014, aa));
  float wr = sin(x * 2.3 + h * 1.3) * sin(h * 1.9 - x * 0.9 + 1.7), nr = max((1.0 - smoothstep(0.0, 0.35 * L, L - x)), (1.0 - smoothstep(0.0, 0.1 * L, x)));
  diffuseColor.rgb *= 1.0 - dk * uSeamK + sWv * uWeaveK - 0.05 * wr * nr - uFootK * exp(-h / (0.7 * k * 3.0));
  if (uScrim > 0.0) {   // laminate: load-path yarns glued between films, fanning from the clew and the head
    vec2 a = vec2(L - x, h + 0.4 * k), b = vec2(x + 0.3 * k, H + 0.5 * k - h); float fa = atan(a.y, a.x) * 70.0, fb = atan(b.x, b.y) * 90.0;
    diffuseColor.rgb *= 1.0 - uScrim * (sLine(abs(fract(fa) - 0.5), 0.06, fwidth(fa)) * (1.0 - smoothstep(0.2, 0.6, fwidth(fa))) + sLine(abs(fract(fb) - 0.5), 0.06, fwidth(fb)) * (1.0 - smoothstep(0.2, 0.6, fwidth(fb)))); }
  sTh = max(sTh, 0.0);${o.art ? `
  diffuseColor.rgb *= texture2D(uArt, vec2(0.5 * (x / uArtK.x + (gl_FrontFacing ? 0.0 : 1.0)), h * (1.0 + uArtK.z * x / max(L, 0.01)) / uArtK.y)).rgb;` : ''}${o.sun ? `
  { float w = ${o.jib ? '0.42 * k' : '0.8 * k * clamp((h / H - 0.3) / 0.7, 0.0, 1.0)'}, s = step(0.001, w) * (1.0 - smoothstep(w, w + aa, ${o.jib ? 'min(L - x, h)' : 'L - x'}));
    diffuseColor.rgb = mix(diffuseColor.rgb, uSun * (1.0 - dk * uSeamK), s); sTh += s; }` : ''}${o.mark ? `
  { float w = 0.2 * H, side = gl_FrontFacing ? 1.0 : -1.0; vec2 q = vec2((x - 0.4 * L) / w * side + 0.5, (h - 0.6 * H) / (w * 0.5) + 0.5); vec2 gx = dFdx(vec2(x * side, h * 2.0)) / w, gy = dFdy(vec2(x * side, h * 2.0)) / w;   // number, readable from both sides
    float ink = q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 ? textureGrad(uMark, q, gx, gy).r : 0.0;
    for (int i = 1; i < 4; i++) ink = max(ink, 0.55 * sLine(abs(h - 0.25 * float(i) * H), 0.012 * k, aa) * step(0.12 * L, x) * step(x, 0.94 * L));   // draft stripes
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${o.ink ?? [0.018, 0.03, 0.075]}), ink * 0.85); }` : ''}
}`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor - sWv * 0.07 + (sTh - 1.0) * 0.04, 0.35, 1.0);')
      .replace('#include <normal_fragment_maps>', o.crease ? `#include <normal_fragment_maps>
{ // creases as a height field (metres) bumping the normal, plus a little shade in the hollows
  float c = sCrease(vSu.x, vSu.y, vSl) * uCrK;
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection;
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(c) * r1 + dFdy(c) * r2));
  diffuseColor.rgb *= 1.0 + clamp(c / (0.02 * uSail.w), -1.0, 1.0) * 0.045;
}` : '#include <normal_fragment_maps>')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#if NUM_DIR_LIGHTS > 0
  { float bl = max(0.0, dot(-normal, directionalLights[0].direction));   // sun on the far side of the cloth (normal already faces the viewer)
    totalEmissiveRadiance += directionalLights[0].color * diffuseColor.rgb * vec3(1.0, 0.84, 0.62) * (uTrans * bl * 0.32 * exp(-(sTh - 1.0) * 1.1)); }
#endif`);
  };
  return mat;
};
// shared with remote.js (other players' boats)
export { sailCloth, teakTexture, mergeGeos };
export const liveried = (m) => { addShimmer(m, LIVERY()); return m; };   // ponytail: another Comanche's paint gets wet where ours does; its own uWet if anybody ever sees it
export const LOOKS = Object.fromEntries(Object.entries(OVER).map(([id, o]) => [id, o.look ?? C0.look]));
export const spec = (id) => ({ C: merge(C0, OVER[id]), VH: VHS[id] });   // numbers of any boat, not only the one sailed
// Comanche's topsides: red bow, slashes of white and red, black from there to the stern
const LIVERY = () => { const c = (h) => `vec3(${new THREE.Color(h).toArray().map((v) => v.toFixed(4))})`, L = COMANCHE.look; return `
      { float q = vShL.z - 0.9 * vShL.y, w = fwidth(q);
        #define PAINT(a, b, k) diffuseColor.rgb = mix(diffuseColor.rgb, k, smoothstep(float(a) - w, float(a) + w, q) * (1.0 - smoothstep(float(b) - w, float(b) + w, q)));
        PAINT(-99, -4.5, ${c(L.paint)}) PAINT(-4.5, -3.9, ${c(L.ink)}) PAINT(-3.2, -2.4, ${c(L.paint)}) PAINT(-1.9, -1.65, ${c(L.ink)}) }`; };
function addShimmer(m, paint = '') {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SHIM);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vShW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvShW = (modelMatrix * vec4(transformed, 1.0)).xyz; vShL = transformed;');
    sh.vertexShader = sh.vertexShader.replace('varying vec3 vShW;', 'varying vec3 vShW, vShL;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vShW, vShL;\nuniform float uTime, uWaterY, uShimH, uShim, uWet[6];\nuniform vec2 uWetZ;\nuniform vec3 uSeaCol;\nfloat gWet;')
      // wet paint: a touch darker and mirror-smooth, with a ragged edge and runs draining down from it
      .replace('#include <color_fragment>', `#include <color_fragment>${paint}
      {
        float s = clamp((vShL.z - uWetZ.x) / (uWetZ.y - uWetZ.x), 0.0, 1.0) * 2.0, z = vShL.z;
        float top = mix(mix(mix(uWet[0], uWet[1], min(s, 1.0)), uWet[2], max(s - 1.0, 0.0)), mix(mix(uWet[3], uWet[4], min(s, 1.0)), uWet[5], max(s - 1.0, 0.0)), smoothstep(-0.4, 0.4, vShL.x));
        top += 0.035 * sin(z * 7.3 + sin(z * 2.9) * 2.0) + 0.02 * sin(z * 19.0);
        float run = pow(max(0.0, sin(z * 23.0 + sin(z * 5.7) * 3.0)), 12.0) * 0.16;
        gWet = 1.0 - smoothstep(top - 0.015, top + 0.015 + run, vShL.y);
        diffuseColor.rgb *= 1.0 - 0.24 * gWet;
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.07, gWet);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoatRoughness = mix(material.clearcoatRoughness, 0.025, gWet);\n#endif')
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
        'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );',
        'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );\n\t\tenvMapColor.rgb = mix( envMapColor.rgb, uSeaCol, smoothstep( 0.03, -0.12, reflectVec.y ) );'))
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float h = vShW.y - uWaterY;
        float fade = smoothstep(-0.05, 0.15, h) * (1.0 - smoothstep(0.1, uShimH, h));
        vec2 p = vec2((vShW.x + vShW.z) * 0.9, h * 5.0);
        float w = sin(p.x * 1.3 + uTime * 1.7 + sin(p.y * 0.9 - uTime * 1.1) * 2.0)
                + sin(p.x * 2.1 - uTime * 1.3 + p.y * 0.7 + sin(p.x * 0.7 + uTime * 0.9) * 1.5);
        float c = pow(max(0.0, 1.0 - abs(w) * 0.8), 6.0);
        totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * c * fade * uShim;
      }`);
  };
  m.customProgramCacheKey = () => 'shimmer' + !!paint;
}

// chart plotter picture for the helm
function screenTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 160; const g = c.getContext('2d');
  g.fillStyle = '#0b2c44'; g.fillRect(0, 0, 256, 160); g.fillStyle = '#174f6d'; g.beginPath(); g.ellipse(150, 70, 90, 55, 0.4, 0, 7); g.fill(); g.fillStyle = '#c9b56a'; g.beginPath(); g.ellipse(165, 55, 48, 26, 0.5, 0, 7); g.fill(); g.fillStyle = '#6f8a4a'; g.beginPath(); g.ellipse(168, 52, 34, 16, 0.5, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.14)'; for (let i = 32; i < 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 160); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  g.strokeStyle = '#ff5a4a'; g.lineWidth = 2; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(80, 140); g.lineTo(100, 96); g.lineTo(98, 30); g.stroke(); g.setLineDash([]); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(80, 128); g.lineTo(87, 148); g.lineTo(73, 148); g.fill();
  g.fillStyle = 'rgba(0,0,0,.72)'; g.fillRect(0, 0, 58, 160); g.fillStyle = '#8fd0ff'; g.font = '600 10px sans-serif'; for (const [i, s] of ['SOG', 'COG', 'DPT', 'AWS'].entries()) g.fillText(s, 6, 16 + i * 39); g.fillStyle = '#fff'; g.font = '700 19px sans-serif'; for (const [i, s] of ['6.4', '047', '18.2', '14.1'].entries()) g.fillText(s, 6, 35 + i * 39);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Builds hull, deck, cockpit, coachroof, appendages and deck hardware into G. Returns the rudder pivot group.
// the yacht's name in paint (gilt on Endeavour) for a plane 8 times as wide as it is high; userData.set(text) repaints it
export function nameMaterial(gilt, text, ink = 0x1b2c47) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), t = new THREE.CanvasTexture(c); c.width = 1024; c.height = 128; t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ color: gilt ? 0xd9b45a : ink, alphaMap: t, transparent: true, roughness: 0.4, metalness: gilt ? 0.7 : 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  m.userData.set = (txt) => {
    const font = (px) => { g.font = `600 ${px}px ${gilt ? 'Georgia, serif' : '"Avenir Next", "Helvetica Neue", sans-serif'}`; if ('letterSpacing' in g) g.letterSpacing = px * 0.12 + 'px'; };
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    font(92); font(Math.min(92, 92 * 980 / g.measureText(txt).width)); g.fillText(txt, 512, 68); t.needsUpdate = true;   // long names in smaller letters
  };
  m.userData.set(text); return m;
}
const DWIN = C.geo.deckWinch ?? [6.5, 8.8];   // z of the big deck winches (boats without `hardware`)
function buildBoat(G, M) {
  if (OPT) {
    M.name = nameMaterial(false, C.look.name, C.look.ink); const m = M.pram = pramMaterials(C.look), P = buildPram(m, mergeGeos, M.name); G.add(P.group);
    addShimmer(m.hull); M.ss = m.alu; M.blk = m.dark; M.r1 = M.r2 = M.r3 = m.line; M.foil = m.foil;
    P.rudder.userData = { turn: [P.rudder], wheels: [], bimini: new THREE.Group(), pram: P }; return P.rudder;
  }
  const DS = THREE.DoubleSide, V3 = THREE.Vector3, NS = VH.ns, R = VH.R, W = 2 * R + 1;
  const phys = (c, o) => new THREE.MeshPhysicalMaterial({ color: c, ...o });
  M.gel = phys(C.look.hull, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
  M.gelDS = M.gel.clone(); M.gelDS.side = DS; M.gelDS.color.setHex(C.look.trim);
  M.gelIn = M.gel.clone(); M.gelIn.side = DS;
  M.anti = new THREE.MeshStandardMaterial({ color: C.look.anti, roughness: 0.8 }); addShimmer(M.anti);
  M.boot = phys(C.look.boot, { roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.08 });
  M.cove = phys(C.look.cove, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 });
  for (const m of [M.gel, M.boot, M.cove]) addShimmer(m, C.look.paint && m !== M.boot ? LIVERY() : '');
  const white = RACER || C.look.deck === 'white', tex = white ? null : teakTexture(C.look.deck === 'pale');
  M.teak = new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : 0x9a6a3a, map: tex, roughness: 0.75, side: DS });
  M.glass = phys(0x0b121a, { roughness: 0.04, metalness: 0.2, clearcoat: 1, side: DS });
  M.ss = new THREE.MeshStandardMaterial({ color: 0xd2d6db, roughness: 0.22, metalness: 0.95, side: DS });
  M.foil = new THREE.MeshStandardMaterial({ color: C.look.foil, roughness: 0.55, side: DS });
  M.blk = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.6, side: DS });
  M.deckG = new THREE.MeshStandardMaterial({ color: 0x8e949a, roughness: 0.92, side: DS });
  const grip = (() => { if (typeof document === 'undefined') return null; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#fff'; g.lineWidth = 5; for (let i = -64; i < 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9); t.anisotropy = 8; return t; })();   // moulded diamond non-skid
  M.teak.bumpMap = tex; M.teak.bumpScale = 1.2; M.deckG.bumpMap = grip; M.deckG.bumpScale = 0.8; M.grip = new THREE.MeshStandardMaterial({ color: 0xc4c9cc, roughness: 0.9, bumpMap: grip, bumpScale: 0.8, side: DS });
  M.canvas = new THREE.MeshStandardMaterial({ color: C.look.canvas ?? C.look.sail, roughness: 0.92, side: DS }); M.cushion = new THREE.MeshStandardMaterial({ color: C.look.cushion ?? 0xb9a27c, roughness: 0.95 });
  M.vinyl = phys(0x27313a, { roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.12, side: DS });
  for (const [n, c] of [['r1', 0xd9d6cc], ['r2', 0xa8322c], ['r3', 0x2f5fa0], ['buoy', 0xe3ae1c], ['flagA', 0x17407c], ['flagB', 0xf0eee6]]) M[n] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, side: DS });
  M.wood = C.look.wood ? phys(C.look.wood, { roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1, side: DS }) : M.teak;   // varnished mahogany trim
  M.brass = C.look.brass ? new THREE.MeshStandardMaterial({ color: C.look.brass, roughness: 0.3, metalness: 0.9, side: DS }) : M.ss;   // grey non-slip deck (only used when geo.deckGrey)

  if (white) { M.teak = M.grip.clone(); M.teak.color.setHex(C.look.deckCol ?? 0xe3e6e8); }   // white non-slip deck
  if (COM) {   // dark cockpit floor with white seams, red foils and bowsprit
    M.paint = phys(C.look.paint, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 });
    let map = null; if (typeof document !== 'undefined') { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128; g.fillStyle = '#3a3e44'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#d5d8da'; for (const x of [0, 43, 86]) g.fillRect(x, 0, 2, 128); map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; }
    M.sole = new THREE.MeshStandardMaterial({ color: map ? 0xffffff : 0x3a3e44, map, roughness: 0.9, side: DS });
  }
  let wheelRef, keel = null; const open = C.geo.open, buckets = new Map();
  const put = (mat, g, m4) => { if (m4) g.applyMatrix4(m4); if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  const T = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));
  const bx = (mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => put(mat, new THREE.BoxGeometry(w, h, d), T(x, y, z, rx, ry, rz));
  const cy = (mat, r0, r1, h, x, y, z, rx = 0, ry = 0, rz = 0, n = 12) => put(mat, new THREE.CylinderGeometry(r0, r1, h, n), T(x, y, z, rx, ry, rz));
  const rod = (mat, a, b, r, n = 6) => {
    const d = new V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); d.divideScalar(L || 1);
    const m = new THREE.Matrix4().compose(new V3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d), new V3(1, 1, 1));
    put(mat, new THREE.CylinderGeometry(r, r, L, n), m);
  };
  const bxAB = (mat, a, b, w, h) => {                      // box from a to b (length along the run), centred on the line
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], hl = Math.hypot(dx, dz);
    put(mat, new THREE.BoxGeometry(w, h, Math.hypot(dx, dy, dz)), T((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, -Math.atan2(dy, hl), Math.atan2(dx, dz), 0));
  };
  const indexed = (p, ix) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  const addQuads = (p, ix, a, b, c, d) => { const o = p.length / 3; p.push(...a, ...b, ...c, ...d); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };

  // ---- hull: 33 stations x 41 points, one indexed mesh, smooth normals, 4 material groups ----
  {
    const lo = C.restWL - 0.035, hi = C.restWL + (VH.boot ?? 0.035);   // antifouling top / boot stripe top, around the design waterline
    const pos = [], zone = [[], [], [], []];
    const levels = (s) => {                              // where the keel line rises above the waterline (overhangs) the waterline bands ride on it
      const yb = vYb(s), yd = vYd(s), ys = [], l0 = Math.max(lo, yb + 0.02), h0 = VH.boot ? Math.max(hi, l0 + 0.01) : l0 + (hi - lo);
      for (let m = 0; m <= 11; m++) ys.push(yb + (l0 - yb) * (1 - Math.cos(m / 11 * Math.PI / 2)));
      ys.push(h0); const cl = yd - VH.cv[0], yc = VH.chine; for (let q = 1; q <= 5; q++) ys.push(!yc ? h0 + (cl - h0) * q / 5 : q < 3 ? h0 + (yc - h0) * q / 2 : yc + (cl - yc) * (q - 2) / 3);   // with a chine, one row runs along it
      ys.push(yd - VH.cv[1], yd - VH.cv[2], yd);
      for (let k = 1; k < ys.length; k++) ys[k] = clamp(ys[k], ys[k - 1], yd);   // stem: hull thinner than the stripes
      return ys;
    };
    for (let i = 0; i <= NS; i++) {
      const s = i / NS, ys = levels(s), yb = vYb(s), yd = vYd(s);
      for (let p = 0; p < W; p++) {
        const k = p <= R ? R - p : p - R, y = ys[k];
        pos.push((p < R ? -1 : 1) * vSecX(s, y), y, hz(s, y, yb, yd));
      }
    }
    for (let i = 0; i < NS; i++) for (let p = 0; p < W - 1; p++) {
      const ks = p < R ? R - p - 1 : p - R, z = ks < 12 && vYb(i / NS) > hi ? 2 : ks < 11 ? 0 : ks === 11 ? 1 : ks === 17 ? 3 : 2;
      const a = i * W + p, b = a + 1, c = a + W, d = c + 1; zone[z].push(a, b, c, b, d, c);
    }
    // transom: its own vertices (hard edge), rows at the heights of the last ring, the top one along the crown of the deck
    const yb = vYb(1), yd = vYd(1), ys = levels(1);
    if (open) for (const sx of [-1, 1]) {   // no wall across the cockpit: only the ends of the side decks reach up to the deck
      const o = pos.length / 3, a = 0.6 * vB(1), p = (x, y) => pos.push(sx * x, y, hz(1, y, yb, yd, x > a ? 1 : 0));
      p(a, VH.sole); p(vSecX(1, VH.sole), VH.sole); p(vB(1), dk(1, 1)); p(a, dk(1, 0.6)); zone[2].push(...(sx > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => o + k));
    }
    sternGrid(pos, zone[2], ys.length + 1, (j, u) => { const y = open ? Math.min(ys[j] ?? yd, VH.sole) : ys[j] ?? dk(1, u); return [u * vSecX(1, Math.min(y, yd)), y, hz(1, y, yb, yd, u)]; });
    const g = indexed(pos, [].concat(...zone)); let o = 0;
    zone.forEach((z, gi) => { g.addGroup(o, z.length, gi); o += z.length; });
    const mesh = new THREE.Mesh(g, [M.anti, M.boot, M.gel, M.cove]); mesh.castShadow = mesh.receiveShadow = true; G.add(mesh);
  }

  // ---- deck (teak) with cockpit well, cockpit lining ----
  {
    const U = [-1, -0.85, -0.6, -0.3, 0, 0.3, 0.6, 0.85, 1], NU = 8, p = [], ix = [];
    for (let i = 0; i <= NS; i++) {
      const s = i / NS, B = vB(s), yb = vYb(s), yd = vYd(s);
      for (const u of U) { const y = dk(s, u); p.push(u * B, y, hz(s, y, yb, yd, u)); }
    }
    const gix = [], DG = C.geo.deckGrey;   // grey non-slip foredeck + coachroof centre; teak side decks aft of station DG, teak everywhere aft of the cockpit start
    for (let i = 0; i < NS; i++) for (let j = 0; j < NU; j++) {
      if (i >= VH.cpA && i < VH.cpB && j >= 2 && j < 6 || VH.cut && !open && i === NS - 1) continue;
      const a = i * (NU + 1) + j, c = a + NU + 1, grey = DG && (i < DG || (i < VH.cpA && j >= 2 && j < 6));
      (grey ? gix : ix).push(a, c, a + 1, a + 1, c, c + 1);
    }
    if (VH.cut && !open) { const a = [], b = []; sternGrid(a, b, 2, (j, u) => { const s = 1 - j / NS, y = dk(s, u); return [u * vB(s), y, hz(s, y, vYb(s), vYd(s), u)]; }); put(M.gelDS, indexed(a, b)); }   // the teak stops short of the stern
    put(M.teak, indexed(p, ix)); if (gix.length) put(M.deckG, indexed(p.slice(), gix));
    const q = [], qi = [], wq = [], wi = [], A = VH.cpA, Bn = VH.cpB, top = (s, u) => [u * vB(s), dk(s, u), vz(s)], sole = (s, u) => [u * vB(s), VH.sole, vz(s)];
    for (let i = A; i < Bn; i++) {
      const s0 = i / NS, s1 = (i + 1) / NS;
      for (const u of [-0.6, 0.6]) addQuads(wq, wi, top(s0, u), top(s1, u), sole(s1, u), sole(s0, u));       // side walls
      addQuads(q, qi, sole(s0, -0.6), sole(s1, -0.6), sole(s1, 0.6), sole(s0, 0.6));                        // sole
    }
    for (const i of open ? [A] : [A, Bn]) { const s = i / NS; for (let j = 2; j < 6; j++) addQuads(wq, wi, top(s, U[j]), top(s, U[j + 1]), sole(s, U[j + 1]), sole(s, U[j])); }
    put(M.sole ?? M.teak, indexed(q, qi)); put(OLD ? M.wood : M.gelDS, indexed(wq, wi));
    // coamings (gelcoat) + teak benches
    const sA = A / NS, sB = Bn / NS, cw = C.geo.coam ?? 0.07, prof = rrect(0.07, 0.2, 0.015), benchZ = C.geo.bench ?? vz(sB) - 0.1, BW = C.geo.benchW ?? 0.34, bw = (z) => 0.6 * vB(sOfZ(z)) - BW / 2;
    for (const sx of [-1, 1]) {
      const path = []; for (let i = C.geo.fore ? Math.round(sOfZ(C.geo.roof.z1) * NS) : A; i <= Bn; i++) { const s = i / NS; path.push([sx * (0.6 * vB(s) + cw / 2), dk(s, 0.6) - (cw > 0.1 ? 0.03 : 0.01), vz(s)]); }
      put(M.gelDS, sweep(path, cw > 0.1 ? rrect(cw, 0.21, 0.04) : prof));
      if (cw > 0.1) { const at = (z) => [sx * (0.6 * vB(sOfZ(z)) + cw / 2), dk(sOfZ(z), 0.6) + 0.182, z]; bxAB(M.teak, at(5.9), at(6.5), cw - 0.1, 0.014); }   // teak pads behind the winches
      bxAB(M.teak, [sx * bw(vz(sA)), VH.sole + 0.22, vz(sA) + 0.1], [sx * bw(benchZ), VH.sole + 0.22, benchZ], BW, 0.05);
      bxAB(M.gelDS, [sx * bw(vz(sA)), VH.sole + 0.11, vz(sA) + 0.1], [sx * bw(benchZ), VH.sole + 0.11, benchZ], BW - 0.04, 0.2);
      if (C.geo.fore) { const [z1, x0] = C.geo.fore, z0 = vz(sA), x1 = bw(z0), w = x1 - x0, x = sx * (x0 + w / 2); bx(M.teak, w, 0.05, z1 - z0, x, VH.sole + 0.22, (z0 + z1) / 2); bx(M.gelDS, w - 0.02, 0.2, z1 - z0 - 0.02, x, VH.sole + 0.11, (z0 + z1) / 2 - 0.01); }   // the L's short leg, across the front
    }
    if (C.geo.helmSeat) {   // seats behind the wheels, a step between them up to the stern
      const [z0, z1, xi] = C.geo.helmSeat, w = 0.6 * vB(sOfZ(z1)) - xi, zc = (z0 + z1) / 2;
      for (const sx of [-1, 1]) { bx(M.gelDS, w, 0.44, z1 - z0, sx * (xi + w / 2), VH.sole + 0.22, zc); bx(M.teak, w - 0.03, 0.035, z1 - z0 - 0.03, sx * (xi + w / 2), VH.sole + 0.455, zc); }
      bx(M.gelDS, 2 * xi - 0.08, 0.3, 0.26, 0, VH.sole + 0.15, vz(sB) - 0.13); bx(M.teak, 2 * xi - 0.1, 0.03, 0.24, 0, VH.sole + 0.31, vz(sB) - 0.13);
    }
    if (!open) put(M.gelDS, sweep([[-0.6 * vB(sB) - 0.035, dk(sB, 0.6) - 0.01, vz(sB) + 0.04], [0.6 * vB(sB) + 0.035, dk(sB, 0.6) - 0.01, vz(sB) + 0.04]], prof));
    // helm: stainless binnacle on the sole (z=HZ), compass + grab bar, throttle; wheel plane 0.14 m aft of the column, axle at HY
    const HZ = C.geo.helmZ, HY = VH.sole + C.geo.helmY, HT = VH.sole + 0.8, WR = 0.45, TW = C.geo.twinHelm;
    M.helm = new THREE.MeshStandardMaterial({ color: 0xe4e7ea, roughness: 0.2, metalness: 1 });
    M.leather = new THREE.MeshStandardMaterial({ color: C.look.grip ?? 0x15161a, roughness: 0.7 });
    M.dome = new THREE.MeshStandardMaterial({ color: 0xbfd4e0, roughness: 0.05, transparent: true, opacity: 0.35, side: DS, depthWrite: false, forceSinglePass: true });
    if (C.geo.tiller);   // built with the wheels, below
    else if (TW) for (const sx of [-1, 1]) { put(M.gelDS, sweep([[sx * TW, VH.sole, HZ - 0.02], [sx * TW, HY + 0.16, HZ - 0.1]], [[-0.17, -0.1], [0.17, -0.1], [0.14, 0.14], [-0.14, 0.14]])); cy(M.helm, 0.022, 0.022, 0.2, sx * TW, HY, HZ + 0.07, Math.PI / 2); }   // moulded consoles, wheel axle
    else if (!C.geo.binnacle) cy(C.geo.classicWheel ? M.wood : M.helm, 0.12, 0.2, HY - VH.sole, 0, VH.sole + (HY - VH.sole) / 2, HZ - 0.05, 0, 0, 0, 20);   // plain pedestal
    else {
    cy(M.helm, 0.075, 0.095, 0.8, 0, VH.sole + 0.4, HZ, 0, 0, 0, 24);
    put(M.helm, new THREE.SphereGeometry(0.075, 20, 10, 0, 2 * Math.PI, 0, Math.PI / 2), T(0, HT, HZ));
    cy(M.blk, 0.085, 0.085, 0.05, 0, HT + 0.05, HZ, 0, 0, 0, 24);                                     // compass base
    put(M.dome, new THREE.SphereGeometry(0.075, 20, 10, 0, 2 * Math.PI, 0, Math.PI / 2), T(0, HT + 0.07, HZ));
    put(M.helm, new THREE.TorusGeometry(0.13, 0.013, 8, 24, Math.PI), T(0, HT + 0.03, HZ));          // grab bar arching over the compass
    for (const sx of [-1, 1]) rod(M.helm, [sx * 0.13, HT + 0.03, HZ], [sx * 0.07, HT - 0.06, HZ], 0.013, 8);
    cy(M.helm, 0.022, 0.022, 0.14, 0, HY, HZ + 0.07, Math.PI / 2, 0, 0, 12);                             // axle stub aft
    rod(M.blk, [0.085, HT - 0.22, HZ + 0.02], [0.15, HT - 0.08, HZ + 0.02], 0.009, 8);                  // throttle lever (starboard)
    put(M.blk, new THREE.SphereGeometry(0.022, 10, 8), T(0.15, HT - 0.08, HZ + 0.02));
    cy(M.helm, 0.03, 0.03, 0.03, 0.085, HT - 0.22, HZ + 0.02, 0, 0, Math.PI / 2, 12);
    }
    // wheel(s): rotating groups (axle = local z), animated in _updateVisuals via rp.userData.wheels. Steel parts merged into one mesh, grip separate.
    wheelRef = [];
    if (C.geo.tiller) {   // on the rudder head, its end at the helmsman's hand
      const L = C.geo.tiller, g = new THREE.Group(), m = new THREE.Mesh(sweep([[0, 0, 0.12], [0, 0.03, -0.3 * L], [0, 0.12, -0.7 * L], [0, 0.14, -L]], circle(0.024, 8)), M.wood); m.castShadow = true;
      g.position.set(0, HY - 0.14, HZ + 0.14 * C.geo.helmK + L); g.add(m); G.add(g); g.userData.tiller = true; wheelRef.push(g); cy(M.ss, 0.04, 0.05, HY - 0.1 - VH.sole, 0, (HY - 0.1 + VH.sole) / 2, g.position.z);
    } else for (const wx of TW ? [-TW, TW] : [0]) {
      const wheel = new THREE.Group(); wheel.position.set(wx, HY, HZ + 0.14 * C.geo.helmK); wheel.scale.setScalar(C.geo.helmK);
      const wm = (g, m4) => { if (m4) g.applyMatrix4(m4); return g; }, steel = [];
      if (C.geo.classicWheel) {   // varnished wooden wheel: 8 spokes ending in turned handles beyond the rim, brass hub
        const wood = [new THREE.TorusGeometry(WR, 0.038, 10, 56)], brass = [wm(new THREE.CylinderGeometry(0.085, 0.085, 0.11, 20), T(0, 0, -0.02, Math.PI / 2, 0, 0)), new THREE.TorusGeometry(WR - 0.045, 0.009, 6, 56)];
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4, c = Math.cos(a), sn = Math.sin(a), L = WR + 0.15 - 0.07;
          wood.push(wm(new THREE.CylinderGeometry(0.016, 0.024, L, 8), T(c * (0.07 + L / 2), sn * (0.07 + L / 2), 0, 0, 0, a - Math.PI / 2)));
          wood.push(wm(new THREE.CylinderGeometry(0.022, 0.03, 0.12, 10), T(c * (WR + 0.1), sn * (WR + 0.1), 0, 0, 0, a - Math.PI / 2)));   // handle
          wood.push(wm(new THREE.SphereGeometry(0.03, 10, 8), T(c * (WR + 0.165), sn * (WR + 0.165), 0)));
        }
        for (const [mat, g] of [[M.wood, mergeGeos(wood)], [M.brass, mergeGeos(brass)]]) { const m = new THREE.Mesh(g, mat); m.castShadow = true; wheel.add(m); }
        G.add(wheel); wheelRef.push(wheel); continue;
      }
      steel.push(new THREE.TorusGeometry(WR, 0.024, 16, 64));
      { const sp = [], N = 5;
        for (let k = 0; k < N; k++) {
          const a = k * 2 * Math.PI / N, c = Math.cos(a), sn = Math.sin(a), A = new V3(c * 0.05, sn * 0.05, -0.04), B = new V3(c * (WR - 0.01), sn * (WR - 0.01), 0), d = B.clone().sub(A), L = d.length();
          const g = new THREE.CylinderGeometry(0.009, 0.017, L, 8); g.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.divideScalar(L).negate()), new V3(1, 1, 1))); sp.push(g);
        }
        steel.push(mergeGeos(sp)); }
      steel.push(wm(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 20), T(0, 0, -0.03, Math.PI / 2, 0, 0)));      // hub
      steel.push(wm(new THREE.SphereGeometry(0.045, 16, 8, 0, 2 * Math.PI, 0, Math.PI / 2), T(0, 0, 0.005, Math.PI / 2, 0, 0))); // hub cap
      steel.push(wm(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6), T(0, 0, 0.05, Math.PI / 2, 0, 0)));    // centre nut
      for (const [mat, g] of [[M.helm, mergeGeos(steel)], [M.leather, wm(new THREE.TorusGeometry(WR, 0.028, 12, 48, 5.2), T(0, 0, 0, 0, 0, Math.PI / 2 + 0.54))]]) {   // grip, gap at 12 o'clock
        const m = new THREE.Mesh(g, mat); m.castShadow = true; wheel.add(m);
      }
      G.add(wheel); wheelRef.push(wheel);
    }
  }

  // ---- toe rail ----
  for (const sx of [-1, 1]) {
    const path = []; for (let i = NS >> 4; i <= NS; i++) { const s = i / NS, B = vB(s), x = sx * (B - (C.geo.bulwark ? 0.045 : 0.025)), y = dk(s, x / B) + 0.005; path.push([x, y, hz(s, y, vYb(s), vYd(s), x / B)]); }
    const rk = C.look.railK ?? 1; if (!(C.geo.bulwark > 0.3)) put(C.geo.bulwark ? M.gelDS : M.wood, sweep(path, C.geo.bulwark ? rrect(0.1, 0.11, 0.018) : rrect(0.045 * rk, 0.07 * rk, 0.012 * rk)));
    if (C.geo.bulwark > 0.3) {   // a schooner's: painted planks standing on the deck edge, a wooden rail on top
      const h = C.geo.bulwark, at = (y0) => Array.from({ length: NS + 1 }, (_, i) => edgePt(sx, Math.max(0.006, i / NS), 0.07, y0));
      put(M.gelIn, sweep(at(0), rrect(0.1, h, 0.01))); put(M.wood, sweep(at(h), rrect(0.26, 0.09, 0.02)));
      if (sx > 0) for (const [m, y0, p] of [[M.gelIn, 0, rrect(0.1, h, 0.01)], [M.wood, h, rrect(0.26, 0.09, 0.02)]]) { const e = edgePt(1, 1, 0.07, y0); put(m, sweep([[-e[0], e[1], e[2]], [0, e[1], e[2]], e], p)); }   // across the stern
    }
    if (C.geo.roof.flush && !RACER) { const mp = []; for (let i = NS / 16; i <= NS; i++) { const s = i / NS, B = vB(s), x = sx * Math.max(0, B - 0.55), y = dk(s, B > 1e-6 ? x / B : 0) + 0.004; mp.push([x, y, hz(s, y, vYb(s), vYd(s))]); } put(M.wood, sweep(mp, rrect(0.16, 0.012, 0.004))); }   // margin plank
  }

  // ---- coachroof with portlights, hatches ----
  const RF = C.geo.roof, hk = C.geo.hatchK, NZ = 16, ZC0 = RF.z0, ZC1 = RF.z1, H = RF.H;
  const cWb = (z) => Math.min(vB(sOfZ(z)) - RF.wedge, RF.wmax), cH = (z) => RF.flush ? 0 : Math.max(0.012, (H + ((RF.H0 ?? H) - H) * clamp((ZC1 - z) / (ZC1 - ZC0), 0, 1)) * smooth(ZC0, ZC0 + RF.ramp, z));
  const cBase = (z) => dk(sOfZ(z), cWb(z) / vB(sOfZ(z))) - 0.03;
  const cSide = (z, f, sx, off = 0) => {       // point on the sloped side (f 0..1 base->shoulder), pushed out along the normal
    const wb = cWb(z), dx = 0.8 * wb - wb, dy = cH(z) * 0.92, l = Math.hypot(dx, dy);
    return [sx * (wb + dx * f + off * dy / l), cBase(z) + dy * f - off * dx / l, z];
  };
  if (!RF.flush) {
    const rows = []; const p = [], ix = [];
    for (let i = 0; i <= NZ; i++) {
      const z = ZC0 + (ZC1 - ZC0) * (i / NZ) ** 0.9, wb = cWb(z), wt = 0.8 * wb, h = cH(z), y0 = cBase(z);
      const half = [[wb, 0], [wb + (wt - wb) / 3, 0.92 * h / 3], [wb + 2 * (wt - wb) / 3, 0.92 * h * 2 / 3], [wt, 0.92 * h]];
      for (const u of [2 / 3, 1 / 3, 0]) half.push([wt * u, h * (0.92 + 0.08 * (1 - u * u))]);
      const ring = []; for (let k = 0; k < half.length; k++) ring.push([-half[k][0], half[k][1]]);
      for (let k = half.length - 2; k >= 0; k--) ring.push(half[k]);
      rows.push(ring.map(([x, y]) => [x, y0 + y, z]));
    }
    const m = rows[0].length;
    for (const r of rows) for (const q of r) p.push(...q);
    for (let i = 0; i < NZ; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, c = a + m; ix.push(a, c, a + 1, a + 1, c, c + 1); }
    const last = rows[NZ], q = [], qi = [];                       // aft face
    const fc = [0, last[0][1] + H / 2, ZC1];
    q.push(...fc); last.forEach((v) => q.push(...v));
    for (let j = 0; j < m; j++) qi.push(0, 1 + j, 1 + (j + 1) % m);
    put(M.gelDS, indexed(p, ix)); put(M.gelDS, indexed(q, qi));
  }
  const cTop = (z) => cBase(z) + cH(z);
  const roofY = (x, z) => cBase(z) + cH(z) * (0.92 + 0.08 * (1 - (x / (0.8 * cWb(z))) ** 2));
  if (!RF.flush && !RF.hatches) { const z = RF.hatchZ; bx(M.gelDS, 0.72 * hk, 0.04, 0.72 * hk, 0, cTop(z), z); bx(M.glass, 0.6 * hk, 0.012, 0.6 * hk, 0, cTop(z) + 0.022, z); }   // coachroof hatch / skylight
  if (!RF.hatches) { const z = RF.fhatchZ, y = deckAt(0, z); bx(M.gelDS, 0.46 * hk, 0.04, 0.46 * hk, 0, y + 0.01, z); bx(M.glass, 0.36 * hk, 0.012, 0.36 * hk, 0, y + 0.036, z); } // foredeck hatch
  if (C.geo.hw.track) { const z = C.mastZ - 0.9, y = cTop(z) + 0.02; bx(M.ss, 2 * C.geo.hw.track * 0.5, 0.02, 0.05, 0, y, z); bx(M.blk, 0.14, 0.05, 0.12, 0, y + 0.03, z); }   // self-tacking jib track + car, just ahead of the mast
  if (!RF.flush && !RF.door) bx(M.blk, 0.66 * hk, H * 0.8, 0.03, 0, cBase(ZC1) + H * 0.4, ZC1 + 0.03);                                             // companionway
  if (!RF.flush && !RF.door) for (const y of [0.2 * H, 0.52 * H]) bx(M.ss, 0.7 * hk, 0.012, 0.012, 0, cBase(ZC1) + y, ZC1 + 0.05);
  { const mk = C.rig.mastR[1] / 0.1; cy(M.ss, 0.13 * mk, 0.13 * mk, 0.07 * mk, 0, cTop(C.mastZ) + 0.02 * mk, C.mastZ, 0, 0, 0, 16); }   // mast collar
  if (RF.flush) {   // J-class flush deck: varnished skylights with pitched glass lids, deck prisms in brass rims
    for (const [z, w, l, h] of RF.sky) {
      const y = deckAt(0, z); bx(M.wood, w, h, l, 0, y + h / 2, z);
      for (const sx of [-1, 1]) bx(M.glass, w * 0.5, 0.025, l * 0.88, sx * w * 0.23, y + h + 0.045 * w, z, 0, 0, sx * 0.35);
      bx(M.wood, 0.06, 0.06, l * 0.92, 0, y + h + 0.09 * w, z);
      for (let k = -2; k <= 2; k++) bx(M.brass, w * 0.98, 0.015, 0.015, 0, y + h + 0.06 * w, z + k * l * 0.2);   // guard bars
    }
    for (const [x, z] of RF.prisms) for (const sx of x ? [-1, 1] : [1]) { const y = deckAt(sx * x, z); cy(M.brass, 0.14, 0.14, 0.03, sx * x, y + 0.008, z, 0, 0, 0, 16); cy(M.glass, 0.1, 0.1, 0.034, sx * x, y + 0.01, z, 0, 0, 0, 16); }
  }
  if (!RF.flush) for (const sx of [-1, 1]) {                                                                                           // grab rails
    const x = RF.hatches ? 0.74 : 0.42 * hk, za = ZC0 + (RF.hatches ? 2 : 1.4), zb = ZC1 - (RF.hatches ? 1.6 : 0.6), a = [sx * x, roofY(x, za) + 0.07 * hk, za], b = [sx * x, roofY(x, zb) + 0.07 * hk, zb];
    rod(M.ss, a, b, 0.014); rod(M.ss, a, [a[0], a[1] - 0.07 * hk, a[2]], 0.012); rod(M.ss, b, [b[0], b[1] - 0.07 * hk, b[2]], 0.012);
  }

  // ---- keel fin (NACA 00xx), optional torpedo bulb ----
  {
    const K = C.geo.keel, st = [], n = 8; for (let i = 0; i <= n; i++) { const k = i / n; st.push({ y: K.y0 - K.depth * k, z0: K.z0[0] + K.z0[1] * k, c: K.c[0] + K.c[1] * k, t: K.t }); }
    if (K.hinge) { keel = new THREE.Group(); keel.position.y = K.hinge; G.add(keel); }   // swings about its hinge, see _updateVisuals
    const fin = (g, m4) => { if (!keel) return put(M.foil, g, m4); if (m4) g.applyMatrix4(m4); const m = new THREE.Mesh(g.translate(0, -K.hinge, 0), M.foil); m.castShadow = true; keel.add(m); };
    fin(foilGeo(st));
    if (K.wings) { const w = K.wings; for (const sx of [-1, 1]) fin(foilGeo([[0, 0, w.c[0]], [1, w.c[0] - w.c[1], w.c[1]]].map(([k, z0, c]) => ({ y: -k * w.span, z0, c, t: 0.1 })), 10), T(0, w.y, w.z, 0, 0, sx * (Math.PI / 2 - w.droop))); }
    if (K.bulb) {
    const pr = [], [L, Rb, by, bz] = K.bulb;
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, r = t < 0.4 ? Rb * Math.sqrt(Math.max(0, 1 - ((0.4 - t) / 0.4) ** 2)) : Rb * Math.pow(Math.max(0, 1 - ((t - 0.4) / 0.6) ** 2), 0.75);
      pr.push(new THREE.Vector2(r, (t - 0.45) * L));
    }
    fin(new THREE.LatheGeometry(pr, 20), T(0, by, bz, Math.PI / 2, 0, 0));
    }
  }

  // ---- stemhead, cleats, winches, chainplates, swim platform ----
  if (C.geo.hardware) {
    const hzs = (s, y) => hz(s, y, vYb(s), vYd(s));
    const cleat = (x, z) => { const y = deckAt(x, z); bx(M.ss, 0.03, 0.02, 0.17, x, y + 0.045, z); for (const dz of [-0.055, 0.055]) bx(M.ss, 0.03, 0.04, 0.03, x, y + 0.02, z + dz); };
    const wk = C.geo.hw.wk ?? 1, winch = (x, z, h = 0) => { const y = deckAt(x, z) + h, c = (m, a, b, l, o, n) => cy(m, a * wk, b * wk, l * wk, x, y + o * wk, z, 0, 0, 0, n); c(M.blk, 0.085, 0.095, 0.03, 0.015); c(M.ss, 0.062, 0.075, 0.1, 0.08, 16); c(M.blk, 0.075, 0.075, 0.025, 0.145, 16); c(M.ss, 0.012, 0.012, 0.05, 0.18, 6); };
    if (!COM) { const s = 0.02, y = dk(s, 0), z = hzs(s, y) - (C.geo.sprit ? C.geo.sprit + 0.05 : 0);                       // stemhead fitting: plate, bow roller, cheeks, forestay tang
      bx(M.ss, 0.08, 0.02, 0.42, 0, y + 0.012, z + 0.05); cy(M.ss, 0.032, 0.032, 0.13, 0, y + 0.05, z - 0.12, 0, 0, Math.PI / 2);
      for (const sx of [-1, 1]) bx(M.ss, 0.012, 0.07, 0.12, sx * 0.07, y + 0.05, z - 0.12);
       if (!C.geo.sprit) cy(M.ss, 0.012, 0.012, 0.15, 0, y + 0.1, z + 0.12, 0, 0, 0, 6); }
    if (C.geo.sprit) {   // moulded bowsprit: wide where it grows out of the foredeck, narrow at the tack, hollowed below for the anchor
      const g = new THREE.BoxGeometry(0.4, 0.16, C.geo.sprit + 0.6, 1, 1, 8), P = g.attributes.position, L = C.geo.sprit + 0.6;
      for (let i = 0; i < P.count; i++) { const f = 0.5 - P.getZ(i) / L; P.setX(i, P.getX(i) * (1 - 0.55 * f)); if (P.getY(i) < 0) P.setY(i, -0.08 + 0.07 * f * f); }   // f: 0 at the deck, 1 at the tip
      g.computeVertexNormals(); put(M.gelDS, g, T(0, dk(0.01, 0) - 0.03, VH.z0 - C.geo.sprit + L / 2));
    }
    const bz = hzs(0.07, 1.2), HW = C.geo.hw;
    for (const sx of [-1, 1]) { cleat(sx * 0.17, bz); for (const [x, z] of HW.cleats) cleat(sx * x, z); for (const [x, z, h] of HW.winches) winch(sx * x, z, h); }
    for (const sx of [-1, 1]) { const e = edgePt(sx, sOfZ(C.mastZ + C.rig.sweep), 0.1, 0); bx(M.ss, 0.03, 0.01, 0.12, e[0], e[1] + 0.008, e[2]); }   // shroud chainplates
    if (HW.swim) { const W = HW.swim; bx(M.teak, W.w, 0.045, W.d, 0, W.y, W.z);                                                                  // swim platform
      for (const sx of [-1, 1]) rod(M.ss, [sx * W.rx, W.r0[0], W.r0[1]], [sx * W.rx, W.r1[0], W.r1[1]], 0.012); }
  }

  // ---- stanchions, lifelines, bow pulpit, stern pushpit ----
  const LL = C.geo.lifelines ?? (C.geo.hardware && C.geo.hw);
  if (LL?.HT) {
    const SZ = LL.SZ, HT = LL.HT, tubeR = 0.011 * Math.sqrt(C.dims.loa / 10), lineR = 0.0055 * Math.sqrt(C.dims.loa / 10), off = 0.1;
    const s0 = sOfZ(SZ[0]), s1 = sOfZ(SZ[SZ.length - 1]), sf = 0.075, sa = 0.985;
    for (const sx of [-1, 1]) {
      for (const z of SZ) { const s = sOfZ(z), b = edgePt(sx, s, off, 0), t = edgePt(sx, s, off, HT); rod(M.ss, b, t, tubeR); cy(M.ss, 0.028, 0.028, 0.012, b[0], b[1] + 0.006, b[2]); }
      for (const h of [HT, HT / 2]) put(M.ss, sweep(SZ.map((z) => edgePt(sx, sOfZ(z), off, h)), circle(lineR, 5)));
    }
    for (const h of [HT, HT / 2]) {
      const pp = [], k = 6; for (let i = 0; i <= k; i++) pp.push(edgePt(-1, s0 + (sf - s0) * i / k, off, h));
      if (C.geo.sprit) for (const sx of [-1, 1]) put(M.ss, sweep(pp.map(([x, y, z]) => [-sx * x, y, z]), circle(tubeR, 7)));   // open ahead: you step out on the sprit
      else { const e = pp[pp.length - 1]; pp.push([e[0] * 0.5, e[1], e[2] - 0.17], [0, e[1], e[2] - 0.22], [-e[0] * 0.5, e[1], e[2] - 0.17]);
      for (let i = k; i >= 0; i--) pp.push(edgePt(1, s0 + (sf - s0) * i / k, off, h));
      put(M.ss, sweep(pp, circle(tubeR, 7))); }
      if (C.geo.gate || open) { const e = edgePt(1, sa, off, h), g = C.geo.gate ?? 0.64 * vB(1);   // two corner rails, a wire across the way to the platform
        for (const sx of [-1, 1]) put(M.ss, sweep([...[0, 1, 2, 3].map((i) => edgePt(sx, s1 + (sa - s1) * i / 3, off, h)), [sx * g, e[1], e[2]], ...(h === HT ? [[sx * g, deckAt(g, e[2]), e[2]]] : [])], circle(tubeR, 7)));
        if (!open) rod(M.ss, [-g, e[1], e[2]], [g, e[1], e[2]], lineR, 5); continue; }
      const q = []; for (let i = 0; i <= 3; i++) q.push(edgePt(-1, s1 + (sa - s1) * i / 3, off, h));
      for (let i = 3; i >= 0; i--) q.push(edgePt(1, s1 + (sa - s1) * i / 3, off, h));
      put(M.ss, sweep(q, circle(tubeR, 7)));
    }
    for (const sx of [-1, 1]) { for (const [s, h] of [[sf, HT], [sa, HT]]) rod(M.ss, edgePt(sx, s, off, 0), edgePt(sx, s, off, h), tubeR); }
  }

  if (!C.geo.hardware) for (const sx of [-1, 1]) for (const z of DWIN) {           // big deck winches by the deckhouse
    const x = sx * (vB(sOfZ(z)) - 0.65), y = deckAt(x, z);
    cy(M.blk, 0.3, 0.34, 0.1, x, y + 0.05, z); cy(M.brass, 0.22, 0.27, 0.35, x, y + 0.27, z, 0, 0, 0, 16); cy(M.blk, 0.26, 0.26, 0.08, x, y + 0.48, z, 0, 0, 0, 16);
  }

  for (const [z, w, l, h] of C.geo.trunks ?? []) {   // low cabin tops: painted sides, a wooden roof edge, small windows, a hatch at the after end
    const y = deckAt(w / 2, z) - 0.02; bx(M.gelDS, w, h, l, 0, y + h / 2, z); bx(M.wood, w + 0.14, 0.07, l + 0.14, 0, y + h, z); bx(M.gelDS, w - 0.05, 0.05, l - 0.05, 0, y + h + 0.05, z); bx(M.wood, 0.95, 0.4, 1.1, 0, y + h + 0.2, z + l / 2 - 0.5);
    for (const sx of [-1, 1]) for (const k of [-0.28, 0.05, 0.36]) cy(M.glass, 0.13, 0.13, 0.03, sx * w / 2, y + h * 0.55, z + k * l, 0, 0, Math.PI / 2, 18);
  }
  fitOut();

  // ---- everything that makes a hull a boat: windows, sprayhood, cushions, tackle, lines, ground tackle, stern gear, name
  function fitOut() {
    const K = C.dims.loa / 10, k = Math.sqrt(K), GE = C.geo, zA = vz(VH.cpA / NS), zB = vz(VH.cpB / NS), SO = VH.sole;
    const skin = (sx, z, y, off) => { const s = sOfZ(z); return [sx * (vSecX(s, y) + off), y, hz(s, y, vYb(s), vYd(s))]; };
    const tube = (mat, path, r, n = 7) => put(mat, sweep(path, circle(r, n)));
    const arc = (c, R, a0, a1, n, f) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return f(c, Math.cos(a) * R, Math.sin(a) * R); });
    const grid = (nu, nv, f) => { const p = [], ix = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); } return indexed(p, ix); };
    const coil = (mat, x, y, z, R, rx = 0, rz = 0) => { for (let i = 0; i < 4; i++) put(mat, new THREE.TorusGeometry(R * (1 - 0.05 * i), 0.011 * k, 5, 22), T(x, y, z, rx, 0, rz).multiply(T((i % 2) * 0.012, (i % 3) * 0.01, i * 0.018 * k, 0, 0, i))); };
    // a window from z0 to z1, h half height, r corner radius (in the units of y), laid on the surface at(z, y); points crowd toward the corners
    const pane = (z0, z1, h, r, at) => grid(26, 2, (u, v) => { const t = Math.sin((u - 0.5) * Math.PI), d = Math.min(r, (1 - Math.abs(t)) * (z1 - z0) / 2); return at((z0 + z1) / 2 + t * (z1 - z0) / 2, (v * 2 - 1) * (h - r + Math.sqrt(r * r - (r - d) ** 2))); });
    // hull windows, let into the topsides; steel rubbing strake under the toe rail
    for (const [z0, z1, d, h] of GE.hullWin) for (const sx of [-1, 1]) for (const [mat, g, off] of [[M.blk, 0.018, 0.003], [M.glass, 0, 0.007]])
      put(mat, pane(z0 - g, z1 + g, h + g, GE.winR ?? h + g, (z, y) => skin(sx, z, (GE.winY ?? vYd(sOfZ(z))) - d + y, off)));
    if (!RF.flush) for (const [z0, z1, m = 0.51, h = 0.21] of RF.ports) for (const sx of [-1, 1]) put(M.glass, pane(z0, z1, h, Math.min(h, 0.08), (z, y) => cSide(z, m + y, sx, 0.008)));   // cabin windows, height as a share of the coachroof side
    for (const [a, b, c] of GE.stripes ?? []) for (const sx of [-1, 1]) put(c ? M['line' + c] ??= phys(c, { roughness: 0.3 }) : M.boot, grid(160, 1, (u, v) => { const y = a + (b - a) * v, s0 = Math.max(0.004, HULL.entry(y)); return skin(sx, vz(s0 + (0.998 - s0) * (sx < 0 ? u : 1 - u)), y, 0.006); }));   // thin lines above the boot top
    if (GE.clean) for (const sx of [-1, 1]) { const at = (z) => [sx * (0.6 * vB(sOfZ(z)) + GE.coam + 0.004), dk(sOfZ(z), 0.6) + 0.075, z]; for (let i = 0, a = ZC1 + 0.06, n = 4, d = (4.48 - a) / n; i < n; i++, a += d) bxAB(M.glass, at(a), at(a + d), 0.01, 0.07); }   // the window line runs on along the coaming
    if (COM) racer(tube);
    for (const z of GE.pedestals ?? []) {
      cy(M.blk, 0.07, 0.11, 0.85, 0, SO + 0.42, z, 0, 0, 0, 16); cy(M.ss, 0.05, 0.05, 0.3, 0, SO + 0.88, z, 0, 0, Math.PI / 2, 12);
      for (const sx of [-1, 1]) { bx(M.blk, 0.025, 0.36, 0.05, sx * 0.16, SO + 0.88 + sx * 0.16, z); cy(M.blk, 0.022, 0.022, 0.3, sx * 0.32, SO + 0.88 + sx * 0.32, z, 0, 0, Math.PI / 2, 10); }
    }
    if (CRUISER && !GE.bulwark) for (const sx of [-1, 1]) tube(M.ss, Array.from({ length: 41 }, (_, i) => { const z = vz(0.02 + 0.975 * i / 40); return skin(sx, z, vYd(sOfZ(z)) - 0.035, 0.004); }), 0.014 * k, 6);
    // name on the transom, outlets
    if (typeof document !== 'undefined') { M.name = nameMaterial(!!C.look.gilt, C.look.name, C.look.ink);
      const yb = vYb(1), yd = vYd(1), y = END ? (yb + yd) / 2 : open ? 0.56 : yd - 0.2 * k, w = Math.min(1.75 * K ** 0.6, vB(1) * 1.5, (yd - yb) * 8); put(M.name, new THREE.PlaneGeometry(w, w / 8), T(0, y, hz(1, y, yb, yd, 0) + 0.02, -Math.atan(VH.tr / (yd - yb)))); }
    const bow = GE.bowName && M.name && nameMaterial(!!C.look.gilt, C.look.name, C.look.ink);   // the yacht's own name; the one on the stern becomes the player's
    if (bow) for (const sx of [-1, 1]) {   // on both bows, laid on the planking
      const [z, d, w] = GE.bowName, g = new THREE.PlaneGeometry(w, w / 8, 16, 2), P = g.attributes.position;
      for (let i = 0; i < P.count; i++) { const q = z - sx * P.getX(i); P.setXYZ(i, ...skin(sx, q, vYd(sOfZ(q)) - d + P.getY(i), 0.01)); }
      g.computeVertexNormals(); put(bow, g);
    }
    if (GE.vane) { const z = GE.vane, y = deckAt(0, z); rod(M.ss, [0, y, z], [0, y + 1.5, z], 0.025, 10); put(M.gelDS, new THREE.BoxGeometry(0.02, 1.25, 0.8), T(0, y + 2.0, z + 0.25, 0, 0.25, 0)); for (const sx of [-1, 1]) rod(M.ss, [sx * 0.3, y, z - 0.25], [0, y + 1.1, z], 0.013); }
    const zE = vz(1) + VH.tr * 0.7;
    const xE = vB(1) * (GE.gate ? 0.67 : 0.55);   // clear of the platform's seam
    if (vYd(1) - vYb(1) > 0.5 || BOAT === 'endeavour') { cy(M.ss, 0.045 * k, 0.045 * k, 0.05, xE, C.engine.exh[0] + 0.02, zE + 0.01, Math.PI / 2, 0, 0, 14); cy(M.blk, 0.033 * k, 0.033 * k, 0.055, xE, C.engine.exh[0] + 0.02, zE + 0.012, Math.PI / 2, 0, 0, 14); }   // a stern thinner than that has no room for the pipe

    // cockpit: cushions on the benches, back pads, table
    if (CRUISER) { for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { const L = (GE.bench ?? zB - 0.1) - zA - 0.2, a = zA + 0.16 + L * i / 3, b = a + L / 3 - 0.03, W = GE.benchW ?? 0.34, x = (z) => sx * (0.6 * vB(sOfZ(z)) - W / 2);
        put(M.cushion, sweep([[x(a), SO + 0.245, a], [x((a + b) / 2), SO + 0.245, (a + b) / 2], [x(b), SO + 0.245, b]], rrect(W - 0.02, 0.075, 0.026)));
        const w = (z) => sx * (0.6 * vB(sOfZ(z)) - 0.03); put(M.cushion, sweep([[w(a), SO + 0.36, a], [w(b), SO + 0.36, b]], rrect(0.05, Math.max(0.1, dk(sOfZ(a), 0.6) - SO - 0.3), 0.018))); }
      if (GE.fore) { const [b, x0] = GE.fore, a = zA + 0.12, x1 = 0.6 * vB(sOfZ(b)) - GE.benchW - 0.01, z = (a + b) / 2, h = Math.max(0.1, dk(sOfZ(a), 0.6) - SO - 0.3); for (const sx of [-1, 1]) {
        put(M.cushion, sweep([[sx * x0, SO + 0.245, z], [sx * x1, SO + 0.245, z]], rrect(b - a, 0.075, 0.026))); put(M.cushion, sweep([[sx * (x0 + 0.02), SO + 0.36, zA + 0.05], [sx * (x1 + GE.benchW - 0.06), SO + 0.36, zA + 0.05]], rrect(0.05, h, 0.018))); } }
      if (GE.table) { const [a, b] = GE.table, z = (a + b) / 2, x = 0.44; for (const sx of [-1, 1]) {   // a table on each side, the way through between them
        bx(M.gelDS, 0.1, 0.56, b - a - 0.4, sx * x, SO + 0.28, z); bx(M.gelDS, 0.34, 0.03, b - a, sx * x, SO + 0.575, z); bx(M.teak, 0.31, 0.02, b - a - 0.03, sx * x, SO + 0.6, z);
        tube(M.ss, [[sx * 0.3, SO + 0.05, a - 0.03], [sx * 0.3, SO + 0.72, a - 0.03], [sx * 0.58, SO + 0.72, a - 0.03], [sx * 0.58, SO + 0.05, a - 0.03]], 0.014); } } }
    // plotter(s) at the helm; a brass binnacle on the J
    const HZ = GE.helmZ, HY = SO + GE.helmY; let pod;
    if (OLD) { cy(M.wood, 0.2, 0.26, 0.95, 0, SO + 0.48, HZ - 1.1, 0, 0, 0, 20); cy(M.brass, 0.21, 0.21, 0.08, 0, SO + 0.98, HZ - 1.1, 0, 0, 0, 24); put(M.brass, new THREE.SphereGeometry(0.2, 20, 10, 0, 6.3, 0, Math.PI / 2), T(0, SO + 1.0, HZ - 1.1)); for (const sx of [-1, 1]) put(M.brass, new THREE.SphereGeometry(0.075, 14, 10), T(sx * 0.3, SO + 0.85, HZ - 1.1)); }
    else if (!GE.tiller) {
      const t = screenTexture(); M.screen = new THREE.MeshStandardMaterial({ color: 0x050608, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: t ? 0.5 : 0, roughness: 0.15 });
      pod = (x, y, z, w, h, rx) => { const m = T(x, y, z, rx); put(M.blk, sweep([[0, 0, -0.035], [0, 0, 0.03]], rrect(w + 0.05, h + 0.05, 0.025)).translate(0, -h / 2 - 0.025, 0), m.clone()); put(M.screen, new THREE.PlaneGeometry(w, h), m.clone().multiply(T(0, 0, 0.034))); };
      if (GE.twinHelm) for (const sx of [-1, 1]) { bx(M.gelDS, 0.36, 0.2, 0.2, sx * GE.twinHelm, HY + 0.2, HZ - 0.12, -0.5); pod(sx * GE.twinHelm, HY + 0.32, HZ - 0.06, 0.27, 0.17, -0.55); }
      else { pod(0, SO + 1.05, HZ - 0.02, 0.27, 0.17, -0.3); for (const sx of [-1, 1]) rod(M.helm, [sx * 0.11, SO + 0.84, HZ], [sx * 0.11, SO + 1.0, HZ - 0.03], 0.012); }
    }
    if (RF.door) {   // the bulkhead slopes from the coachroof down to the cockpit's front wall; one strip of smoked glass is hatch, slope and doors, down to a teak sill; a display each side
      const zb = zA + 0.03, yb = dk(sOfZ(zb), 0.6) + 0.17, w0 = 0.8 * cWb(ZC1), w1 = 0.6 * vB(sOfZ(zb)) + 0.02, ys = SO + RF.door, X = 0.34;
      const at = (x, t, h = 0) => { const y = roofY(clamp(x, -w0, w0), ZC1); return [x, y + (yb - y) * t + h, ZC1 + (zb - ZC1) * t]; }, w = (t) => w0 + (w1 - w0) * t;
      put(M.gelDS, grid(8, 4, (a, t) => at((2 * a - 1) * w(t), t))); put(M.gelDS, grid(1, 1, (a, v) => [(2 * a - 1) * w1, yb - 0.3 * v, zb]));
      for (const sx of [-1, 1]) put(M.gelDS, grid(1, 6, (a, t) => { const p = at(sx * w(t), t); return a ? [p[0], dk(sOfZ(p[2]), 0.6) - 0.03, p[2]] : p; }));
      const P = [[0, roofY(0, GE.hoodF) + 0.03, GE.hoodF], [0, roofY(0, ZC1) + 0.03, ZC1], at(0, 1, 0.03), [0, yb, zb + 0.03], [0, ys, zb + 0.03]];
      for (let i = 0; i < 4; i++) put(M.glass, grid(1, 1, (a, v) => [(2 * a - 1) * X, P[i][1] + (P[i + 1][1] - P[i][1]) * v, P[i][2] + (P[i + 1][2] - P[i][2]) * v]));
      for (const sx of [-1, 1]) { tube(M.gelDS, P.map(([, y, z]) => [sx * (X + 0.01), y, z]), 0.028); const [x, y, z] = at(sx * 0.8, 0.5); if (M.screen) pod(x, y, z, 0.3, 0.3, Math.atan2(zb - ZC1, roofY(0, ZC1) - yb) * -1); }
      bx(M.teak, 0.8, 0.03, 0.12, 0, ys - 0.015, zb + 0.03);
    }
    // traveller with car, tail of the mainsheet
    const SH = GE.sheet, HB = 0.6 * vB(sOfZ(SH.z)); if (SH.bridle) for (const sx of [-1, 1]) { const y = roofY(SH.bridle, SH.z); rod(M.blk, [sx * SH.bridle, y, SH.z], [0, SH.y, SH.z], 0.011 * k, 7); cy(M.ss, 0.03 * k, 0.035 * k, 0.03, sx * SH.bridle, y + 0.01, SH.z); }   // fixed bridle over the companionway
    else bx(M.blk, OLD ? 2 * SH.w + 0.3 : Math.min(2 * HB, 2 * SH.w + 0.5), 0.045 * k, 0.05 * k, 0, SH.y - 0.03 * k, SH.z); if (OLD) for (const sx of [-1, 1]) cy(M.brass, 0.05, 0.05, SH.y - deckAt(sx * 1.4, SH.z), sx * 1.4, (SH.y + deckAt(sx * 1.4, SH.z)) / 2, SH.z);
    if (!GE.clean) coil(M.r1, 0.32 * K, SO + 0.03, zA + (OLD ? 1.2 : 0.35), 0.13 * k, Math.PI / 2); if (!GE.clean) coil(M.r3, -0.3 * K, SO + 0.03, zA + (OLD ? 1.6 : 0.5), 0.12 * k, Math.PI / 2);
    // jib sheet tracks, cars, and the sheets led aft to the winches
    if (GE.jcar.length < 3) for (const [cx, cz] of [GE.jcar, GE.jcar2].filter(Boolean)) for (const sx of [-1, 1]) { const y = deckAt(cx, cz), L = 0.9 * k; bx(M.blk, 0.035 * k, 0.018, 2 * L, sx * cx, y + 0.01, cz); cy(M.ss, 0.045 * k, 0.045 * k, 0.03 * k, sx * cx, y + 0.07 * k, cz, 0, 0, Math.PI / 2, 14); bx(M.blk, 0.05 * k, 0.05 * k, 0.11 * k, sx * cx, y + 0.03 * k, cz);
      const w = GE.hardware ? GE.hw.winches[0] : [vB(sOfZ(DWIN[0])) - 0.65, DWIN[0]]; rod(M.r1, [sx * cx, y + 0.06 * k, cz], [sx * (w[0] + 0.05), deckAt(w[0], w[1]) + (OLD ? 0.3 : 0.08), w[1]], 0.008 * k, 5); }
    // windlass / capstan, chain to the stem; furler drum
    if (!COM) { const z = VH.z0 + (GE.clean ? 0.085 : 0.1) * (VH.z1 - VH.z0), y = deckAt(0, z), m = OLD ? M.brass : M.ss; if (!GE.clean) cy(m, 0.055 * K ** 0.7, 0.08 * K ** 0.7, 0.16 * K ** 0.7, 0, y + 0.08 * K ** 0.7, z, 0, 0, 0, 18); if (!GE.clean) cy(M.blk, 0.1 * K ** 0.7, 0.11 * K ** 0.7, 0.04, 0, y + 0.02, z, 0, 0, 0, 18); if (!GE.clean) cy(m, 0.075 * K ** 0.7, 0.075 * K ** 0.7, 0.025 * K ** 0.7, 0, y + 0.17 * K ** 0.7, z, 0, 0, 0, 18);
      for (let q = z - 0.12 * k, i = 0; q > VH.z0 + 0.2; q -= 0.055 * k, i++) put(M.ss, new THREE.TorusGeometry(0.02 * k, 0.006 * k, 4, 8), T(0, deckAt(0, q) + 0.02 * k, q, i % 2 ? 0 : Math.PI / 2, i % 2 ? Math.PI / 2 : 0, 0)); }
    if (!OLD) { const J = C.rig; cy(M.blk, 0.085 * k, 0.085 * k, 0.09 * k, 0, J.jy0 - 0.13 * k, J.jz0 - 0.04, 0.33, 0, 0, 20); for (const o of [-0.05, 0.05]) cy(M.ss, 0.1 * k, 0.1 * k, 0.012, 0, J.jy0 - 0.13 * k + o * k, J.jz0 - 0.04 + o * 0.33 * k, 0.33, 0, 0, 20); }
    // cowl ventilators on teak boxes
    for (const [x, z] of GE.cowls) for (const sx of [-1, 1]) { const y = RF.flush ? deckAt(x, z) : cTop(z) - 0.02, q = OLD ? 1.9 : 1, m = OLD ? M.brass : M.ss; bx(M.wood, 0.17 * q, 0.09 * q, 0.24 * q, sx * x, y + 0.045 * q, z); cy(m, 0.042 * q, 0.05 * q, 0.13 * q, sx * x, y + 0.15 * q, z - 0.03 * q, 0, 0, 0, 16);
      put(m, new THREE.SphereGeometry(0.078 * q, 18, 12, 0, 6.3, 0, 1.9), T(sx * x, y + 0.23 * q, z - 0.04 * q, 1.35)); put(m, new THREE.TorusGeometry(0.075 * q, 0.008 * q, 6, 20), T(sx * x, y + 0.225 * q, z - 0.065 * q)); }

    if (!RF.flush) {
      // non-skid panels and solar cells on the coachroof, control lines from the mast to the clutches
      const wt = (z) => 0.8 * cWb(z), zf = GE.hoodF ?? ZC1 - 1.1 * K ** 0.7, za = DECK.hoodZ, topY = (z, u) => cBase(z) + cH(z) * (0.92 + 0.08 * (1 - u * u)), a0 = ZC0 + RF.ramp + 0.1;
      for (const sx of [-1, 1]) for (const [m, u0, u1, z0, z1, h] of [...(GE.clean ? [[M.teak, 0, 0.86, ZC0 + 0.2, ZC1 - 0.5, 0.005]] : [[M.grip, 0.42, 0.95, a0, zf - 0.12, 0.004]]), ...(GE.solar ? [[M.gelDS, 0.5, 0.9, C.mastZ + 0.22, C.mastZ + 0.72, 0.01], [M.glass, 0.52, 0.88, C.mastZ + 0.24, C.mastZ + 0.7, 0.014]] : [])]) if (z1 > z0) put(m, grid(4, 12, (a, b) => { const u = u0 + (u1 - u0) * a, z = z0 + (z1 - z0) * b; return [sx * u * wt(z), topY(z, u) + h, z]; }));
      for (const [hx, z, w, l] of RF.hatches ?? []) for (const sx of hx ? [-1, 1] : [1]) for (const [m, g, h] of [[M.blk, 0.03, 0.012], [M.glass, 0, 0.017]])   // flush hatches: glass level with the deck in a dark seal
        put(m, grid(3, 5, (a, b) => { const x = sx * hx + (a - 0.5) * (w + g), q = z + (b - 0.5) * (l + g); return [x, (q > ZC0 ? roofY(x, q) : deckAt(x, q)) + h, q]; }));
      const mats = [M.r1, M.r2, M.r3, M.r1]; if (!GE.clean) for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) { const p = [[sx * 0.07 * k, 0, C.mastZ + 0.12], [sx * (0.2 + i * 0.035) * k, 0, C.mastZ + 0.2 + i * 0.03], [sx * (0.2 + i * 0.05) * k, 0, zf - 0.1]].map(([x, , z]) => [x, topY(z, Math.min(1, Math.abs(x) / wt(z))) + 0.022, z]); tube(mats[i], p, 0.0065 * k, 5); bx(M.blk, 0.036 * k, 0.05 * k, 0.15 * k, p[2][0], p[2][1] + 0.012, zf - 0.1); bx(mats[(i + 1) % 4], 0.024 * k, 0.014 * k, 0.09 * k, p[2][0], p[2][1] + 0.045 * k, zf - 0.07, 0.15); }
      if (!GE.clean) for (const sx of [-1, 1]) { const x = sx * 0.62 * wt(zf), y = topY(zf - 0.18, 0.62); cy(M.blk, 0.075 * k, 0.082 * k, 0.03, x, y + 0.015, zf - 0.18); cy(M.ss, 0.05 * k, 0.062 * k, 0.09 * k, x, y + 0.07 * k, zf - 0.18, 0, 0, 0, 18); cy(M.blk, 0.062 * k, 0.062 * k, 0.022, x, y + 0.125 * k, zf - 0.18, 0, 0, 0, 18); }
      if (GE.hood !== 0) {   // sprayhood: canvas over two steel bows, vinyl windows
      const top = Math.min(C.rig.boomY - C.rig.boomR[1] * 1.3 - 0.08, cTop(ZC1) + 0.7), W0 = 0.86 * wt(zf), W1 = 0.6 * vB(sOfZ(za)) + 0.02, y0 = topY(zf, 0.8) - 0.03, y1 = dk(sOfZ(za), 0.6) + 0.16;
      const hood = (t, a, o = 0) => { const e = Math.sin(Math.min(1, t * 1.15) * Math.PI / 2) ** 0.75, w = W0 + (W1 - W0) * Math.min(1, t * 1.25), b = y0 + (y1 - y0) * t ** 2, h = (top - b) * e + 0.03, c = Math.cos(a), s = Math.sin(a); return [-Math.sign(c) * Math.abs(c) ** 0.5 * (w + o), b + (h + o) * s ** 0.62, zf + (za - zf) * t]; };
      put(M.canvas, grid(28, 12, (u, v) => hood(v, u * Math.PI)));
      for (const [a, b] of [[0.32, 0.98], [1.08, 2.06], [2.16, 2.82]]) put(M.vinyl, grid(10, 6, (u, v) => hood(0.24 + 0.44 * v, a + (b - a) * u, 0.008)));
      for (const [t, r] of [[1, 0.013], [0.7, 0.008]]) tube(t === 1 ? M.ss : M.canvas, Array.from({ length: 33 }, (_, i) => hood(t, i / 32 * Math.PI, 0.008)), r * k);
      tube(M.ss, Array.from({ length: 13 }, (_, i) => { const p = hood(1, 0.9 + i / 12 * 1.34, -0.03); return [p[0], p[1] - (i % 12 ? 0.05 : 0), p[2] + (i % 12 ? 0.05 : 0)]; }), 0.012 * k);   // grab rail for the crew
      }
      if (GE.bimini) {   // roof over the cockpit on two folding bows, under the boom; its own meshes, so the helm view can look through it
        const B = GE.bimini, cloth = M.canvas.clone(), steel = M.ss.clone(), px = 0.6 * vB(sOfZ(B.foot)) + 0.4, foot = (sx) => [sx * px, dk(sOfZ(B.foot), 0.6) + 0.1, B.foot]; cloth.userData.bimini = steel.userData.bimini = true;
        put(cloth, grid(32, 8, (u, v) => biminiAt(B, u, v)));
        for (const v of [0, 1]) tube(cloth, Array.from({ length: 33 }, (_, i) => biminiAt(B, i / 32, v)), 0.02);   // hems
        for (const v of [0.06, 0.94]) tube(steel, [foot(-1), ...Array.from({ length: 25 }, (_, i) => biminiAt(B, i / 24, v, -0.025)), foot(1)], 0.0125 * k);
        for (const sx of [-1, 1]) rod(steel, biminiAt(B, sx < 0 ? 0 : 1, 0.94), edgePt(sx, sOfZ(6.4), 0.1, C.geo.hw.HT), 0.01 * k);   // stays to the stern rail
      }
    } else if (END) {   // the J: spinnaker pole and coils on deck, hatch, runner tackles
      rod(M.canvas, [1.75, deckAt(1.75, -11.5) + 0.22, -11.5], [2.3, deckAt(2.3, 0.5) + 0.22, 0.5], 0.13, 14); for (const z of [-10, -5, -0.5]) bx(M.wood, 0.4, 0.14, 0.12, 1.78 + (z + 11.5) * 0.046, deckAt(1.9, z) + 0.06, z);
      for (const [x, z] of [[1.0, -7.6], [-1.2, -1.2], [1.4, 9.6], [-1.4, 9.6], [-1.7, 5]]) coil(M.r1, x, deckAt(x, z) + 0.03, z, 0.26, Math.PI / 2);
      for (const sx of [-1, 1]) bx(M.wood, 0.55, 0.32, 1.3, sx * 1.55, deckAt(1.55, 12) + 0.16, 11.6);
    }
    // stern rail: horseshoe buoy, liferaft canister, coil, ensign staff
    const LL = GE.lifelines ?? GE.hw, h = LL.HT, zs = vz(0.985);
    if (h) { const p = edgePt(-1, 0.93, 0.1, h * 0.62), q = edgePt(1, 0.95, 0.12, h * 0.55), R = 0.2 * k ** 0.6; put(M.buoy, new THREE.TorusGeometry(R, 0.055 * k ** 0.6, 10, 26, 4.9), T(p[0] + 0.05, p[1], p[2], 0, Math.PI / 2, 0).multiply(T(0, 0, 0, 0, 0, Math.PI / 2 + 0.7)));
      if (!GE.clean) { const cap = new THREE.CapsuleGeometry(0.15 * k ** 0.6, 0.42 * k ** 0.6, 6, 16); put(M.gelDS, cap, T(q[0] - 0.12, q[1] - 0.05, q[2] - 0.25, Math.PI / 2)); for (const o of [-0.14, 0.14]) put(M.blk, new THREE.TorusGeometry(0.153 * k ** 0.6, 0.012, 5, 20), T(q[0] - 0.12, q[1] - 0.05, q[2] - 0.25 + o)); }
      if (!open) coil(M.r2, p[0] * 0.55, p[1] - 0.04, zs + 0.02, 0.11 * k); }
    if (GE.gate) {   // bathing platform, folded up to close the stern: its seam, hinges and teak top edge
      const yb = vYb(1), yd = vYd(1), y0 = yb + 0.2, w = 1.4, at = (x, y) => [x, y, hz(1, y, yb, yd, x / vSecX(1, y)) + 0.004], y1 = yd - 0.02;
      const seam = [[1.78, y1], [1.55, y0 + 0.2], [1.29, y0]];   // narrower below, its lower corners cut off: from a photo of the stern
      tube(M.blk, [...seam.map(([x, y]) => at(-x, y)), ...seam.reverse().map(([x, y]) => at(x, y))], 0.008, 5);
      for (const sx of [-1, 1]) cy(M.ss, 0.022, 0.022, 0.2, sx * w * 0.4, y0, at(w * 0.4, y0)[2] + 0.012, 0, 0, Math.PI / 2, 10);
      bx(M.teak, 2 * w, 0.03, 0.2, 0, yd + 0.075, vz(1) - 0.1);
    }
    if (!COM && !C.rig.mast2) { const b = [vB(1) * 0.45, vYd(1) + 0.05, zs], L = 1.35 * k, t = [b[0], b[1] + L * 0.93, b[2] + L * 0.36]; rod(M.wood, b, t, 0.014 * k, 8); put(OLD ? M.brass : M.ss, new THREE.SphereGeometry(0.028 * k, 10, 8), T(...t));   // ensign, drooping and folded by the wind
      const fw = 0.72 * k, fh = 0.46 * k, f = (u, v) => { const d = 1 - 0.06 - v * fh / L; return [b[0] + Math.sin(u * 5.5 + v) * 0.07 * k * u, b[1] + (t[1] - b[1]) * d - u * u * 0.22 * k, b[2] + (t[2] - b[2]) * d + u * fw * 0.92]; };
      put(M.flagA, grid(12, 5, (u, v) => f(u, v * 0.5))); put(M.flagB, grid(12, 5, (u, v) => f(u, 0.5 + v * 0.5))); }
  }

  // Comanche: bowsprit held by struts and a bobstay, hatches at the front of the cockpit, slots of the daggerboards
  function racer(tube) {
    const [, ty, tz] = C.spin.tack, zA = vz(VH.cpA / NS), tip = [0, ty - 0.12, tz], SO = VH.sole;
    tube(M.paint, [[0, dk(0.01, 0) + 0.02, VH.z0 + 0.5], tip], 0.085, 14);
    for (const sx of [-1, 1]) tube(M.paint, [edgePt(sx, 0.045, 0.05, -0.05), [sx * 0.05, tip[1], tz + 0.35]], 0.05, 10);
    rod(M.blk, [0, tip[1] - 0.05, tz + 0.15], [0, 0.45, VH.z0 + 0.12], 0.02, 8);
    for (const sx of [-1, 1]) {
      const x = sx * 0.95, y = deckAt(x, zA - 0.7); bx(M.blk, 0.95, 0.14, 1.2, x, y + 0.05, zA - 0.62); bx(M.glass, 0.8, 0.02, 0.95, x, y + 0.125, zA - 0.62);
      bx(M.blk, 0.85, dk(sOfZ(zA), 0) - SO - 0.12, 0.03, x, (dk(sOfZ(zA), 0) + SO) / 2, zA + 0.02);   // way down below
      const D = C.geo.boards, bz = D.z + D.c / 2; bx(M.blk, 0.34, 0.05, D.c + 0.35, sx * D.x, deckAt(D.x, bz) + 0.01, bz);
    }
  }

  // ---- rudder (NACA 00xx) on its pivot; twin rudders lean out ----
  const RG = C.geo.rudder, rp = new THREE.Group(), stock = C.look.rudder ? M.paint : M.foil; rp.position.set(...RG.pivot); G.add(rp);
  rp.userData.turn = RG.twin ? [-1, 1].map((sx) => { const lean = new THREE.Group(), t = new THREE.Group(); lean.position.x = sx * RG.twin; lean.rotation.z = sx * RG.cantOut; rp.add(lean); lean.add(t); return t; }) : [rp];
  for (const t of rp.userData.turn) { const m = new THREE.Mesh(foilGeo(RG.st.map(([y, z0, c]) => ({ y, z0, c, t: RG.t })), 12), stock); m.castShadow = m.receiveShadow = true; t.add(m); }
  rp.userData.wheels = wheelRef; rp.userData.keel = keel;
  if (C.geo.boards) { const D = C.geo.boards, y0 = deckAt(D.x, D.z) + D.up;   // drawn hoisted; let down by _updateVisuals
    rp.userData.boards = [-1, 1].map((sx) => { const g = new THREE.Group(), m = new THREE.Mesh(foilGeo([[0, 1], [0.8, 1], [1, 0.6]].map(([k, c]) => ({ y: -k * D.len, z0: D.c * (1 - c) / 2, c: D.c * c, t: 0.11 })), 12), M.blk); g.position.set(sx * (D.x - D.up * D.lean), y0, D.z); g.rotation.z = sx * D.lean; m.castShadow = true; g.add(m); g.userData.sx = sx; G.add(g); return m; }); }

  // ---- flush merged static parts ----
  const bim = rp.userData.bimini = new THREE.Group(); G.add(bim);
  for (const [mat, list] of buckets) {
    const g = mergeGeos(list); if (mat === M.teak || mat === M.deckG || mat === M.grip || mat === M.sole) worldUV(g);
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; (mat.userData.bimini ? bim : G).add(m);
  }
  return rp;
}

// scratch objects
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();
const _r = new THREE.Vector3(), _v = new THREE.Vector3(), _Fw = new THREE.Vector3(), _Tw = new THREE.Vector3();
const _Fl = new THREE.Vector3(), _Tl = new THREE.Vector3(), _vL = new THREE.Vector3(), _vrel = new THREE.Vector3();
const TT_N = 6, TT_LEN = 0.42 * C.rig.ttK, TT_W = 0.02 * C.rig.ttK, TT_OFF = 0.03 * C.rig.ttK, // ponytail: oversized vs real (25cm) so they read from the chase cam
  _tp = new THREE.Vector3(), _tq = new THREE.Vector3(),
  TT_COL = [[1.6, 0.08, 0.05], [0.05, 1.5, 0.25], [0.5, 0.3, 0.28], [0.27, 0.42, 0.3]];   // port, stbd, port/stbd seen through the cloth
const _cover = new THREE.Color(C.look.cover ?? 0x2b4a78), _WL = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _ax = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Hull / water interaction visuals (cosmetic only, no physics).
//  * water mask: closed hull-interior volume, colorWrite off, drawn after the boat -> ocean fails depth test inside it
//  * contact foam ribbon on the hull at the live waterline + bow-wave cushion
// ---------------------------------------------------------------------------
export const HULL = { bowZ: VH.z0, bowWL: VH.z0 + VH.bowOff, sternZ: VH.z1, beam: (z) => vB(sOfZ(z)), sheerY: (z) => vYd(sOfZ(z)), sOfZ, rollerZ: VH.z0 - (C.geo.sprit ? C.geo.sprit - 0.1 : 0.15 * Math.sqrt(C.dims.loa / 10)),   // rollerZ: anchor roller
  // first station from the stem whose keel reaches down to model height y: where an overhanging bow actually meets the water
  entry: (y) => { let a = 0, b = VH.sF; if (vYb(0) <= y) return 0; for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (vYb(m) > y) a = m; else b = m; } return b; },
  // hull skin at station s (0 stem .. 1 transom), model height y (clamped to the side): o = [half-breadth x, z]. Bow wave hugs this.
  skin: (s, y, o) => { const yb = vYb(s), yd = vYd(s); y = clamp(y, yb + 0.02, yd - 0.02); o[0] = vSecX(s, y); o[1] = hz(s, y, yb, yd); return o; } };

// where the crew (crew.js) stands, sits and pulls: the numbers buildBoat draws the deck with
export const DECK = {
  at: deckAt, sole: VH.sole, zA: vz(VH.cpA / VH.ns), zB: vz(VH.cpB / VH.ns), well: (z) => 0.6 * HULL.beam(z),   // cockpit well: floor, ends, half width
  seat: VH.sole + (CRUISER ? 0.32 : 0.245), benchW: C.geo.benchW ?? 0.34, fore: C.geo.fore,
  wheelX: C.geo.twinHelm ? [-C.geo.twinHelm, C.geo.twinHelm] : [0], wheelY: VH.sole + C.geo.helmY, wheelZ: C.geo.helmZ + 0.14 * C.geo.helmK, wheelR: 0.45 * C.geo.helmK,
  tiller: C.geo.tiller && [VH.sole + C.geo.helmY, C.geo.helmZ + 0.14 * C.geo.helmK + C.geo.tiller, C.geo.tiller],   // height of its end, z of the rudder head, length
  winches: C.geo.hardware ? C.geo.hw.winches.map(([x, z, h = 0]) => [x, deckAt(x, z) + 0.17 * (C.geo.hw.wk ?? 1) + h, z]) : DWIN.map((z) => { const x = HULL.beam(z) - 0.65; return [x, deckAt(x, z) + 0.54, z]; }),   // [x (mirrored), top y, z]
  sheet: C.geo.sheet, boomY: C.rig.boomY, boomR: C.rig.boomR[1] * 1.35, boomLen: C.rig.boomLen, mastZ: C.mastZ,
  hoodZ: C.geo.roof.flush ? C.geo.roof.z1 : C.geo.roof.z1 + (C.geo.hood ?? 0.42 * (C.dims.loa / 10) ** 0.7),   // aft edge of the sprayhood
  lifeline: (C.geo.lifelines ?? (C.geo.hardware && C.geo.hw))?.HT ?? 0,
};

function buildWaterMask() {
  const NS = VH.ns, K = 5, IN = C.geo.maskIn ?? 0.06, p = [], ix = [], ringN = 2 * (K + 1);
  for (let i = 0; i <= NS; i++) {
    const s = i / NS, yb = vYb(s) + 0.04, yd = vYd(s);
    const top = Math.max(C.geo.open && i >= VH.cpA ? VH.sole - 0.04 : yd - (VH.pram ? 0.02 : 0.07), yb + 0.05);   // just under the deck, straight across the open cockpit: no sea in the well when she heels or a crest passes. With an open stern only up to the floor: you see the sea through the opening
    const dz = i === 0 ? 0.08 : i === NS ? -0.08 : 0;
    const ring = [];
    for (let k = 0; k <= K; k++) { const y = yb + (top - yb) * k / K; ring.push([Math.max(0, vSecX(s, y) - IN), y, hz(s, y, vYb(s), yd) + dz]); }
    for (let k = 0; k <= K; k++) p.push(-ring[k][0], ring[k][1], ring[k][2]);          // port, bottom -> top
    for (let k = K; k >= 0; k--) p.push(ring[k][0], ring[k][1], ring[k][2]);           // starboard, top -> bottom
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < ringN; j++) {
    const a = i * ringN + j, b = i * ringN + (j + 1) % ringN, c = a + ringN, d = b + ringN;
    ix.push(a, b, c, b, d, c);
  }
  for (const [i, flip] of [[0, 0], [NS, 1]]) {                 // end caps: fans around a centre vertex
    const c = p.length / 3, o = i * ringN; let cy = 0, cz = 0;
    for (let j = 0; j < ringN; j++) { cy += p[(o + j) * 3 + 1] / ringN; cz += p[(o + j) * 3 + 2] / ringN; }
    p.push(0, cy, cz);
    for (let j = 0; j < ringN; j++) ix.push(c, o + j, o + (j + 1) % ringN);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide }));
  m.renderOrder = 10; m.frustumCulled = false; m.name = 'waterMask';   // last of the opaque pass: the cockpit under the lid is already drawn, only the (transparent-pass) sea is blocked
  return m;
}

function noiseTex(w, h, fn) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = Math.round(255 * clamp(fn(x / w, y / h), 0, 1)), o = (y * w + x) * 4; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255; }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

const FOAM_N = VH.foamN;                              // points per side
class HullFX {
  constructor(scene, group) {
    this.group = group;
    group.add(this.mask = buildWaterMask());
    // ribbon: 2 sides x N stations x (lower, upper) vertices, world-space positions rewritten each frame
    const nv = 2 * FOAM_N * 2, pos = new Float32Array(nv * 3), col = new Float32Array(nv * 4).fill(1), uv = new Float32Array(nv * 2), ix = [];
    for (let sd = 0; sd < 2; sd++) for (let i = 0; i < FOAM_N; i++) {
      const v = (sd * FOAM_N + i) * 2; uv[v * 2] = i / 4; uv[v * 2 + 1] = 0; uv[v * 2 + 2] = i / 4; uv[v * 2 + 3] = 1;
      if (i < FOAM_N - 1) ix.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
    const g = new THREE.BufferGeometry();
    this.posA = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage); this.colA = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posA); g.setAttribute('color', this.colA); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix);
    this.noise = noiseTex(64, 8, (u, v) => 0.35 + 0.65 * Math.abs(Math.sin(u * 40 + v * 7) * Math.sin(u * 17 - v * 5) + 0.4 * Math.sin(u * 91 + v * 13)));
    this.ribbon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, alphaMap: this.noise, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.ribbon.frustumCulled = false; this.ribbon.renderOrder = 2; this.ribbon.name = 'hullFoam';
    // bow cushion: flat radial-gradient quad on the water at the stem
    const tex = noiseTex(32, 32, (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5) * 2; return (1 - smooth(0.25, 1, r)) * (0.75 + 0.25 * Math.sin(u * 50) * Math.sin(v * 43)); });
    const cg = new THREE.PlaneGeometry(1, 1); cg.rotateX(-Math.PI / 2);
    this.cushion = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0xffffff, alphaMap: tex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.cushion.frustumCulled = false; this.cushion.renderOrder = 2; this.cushion.visible = false;
    scene.add(this.ribbon, this.cushion);
    this._M = new THREE.Matrix4(); this._v = new THREE.Vector3(); this._u = new THREE.Vector3(); this._sp = 0;
  }

  update(yacht, t, dt) {
    const o = yacht.ocean, T = yacht.telemetry, v = this._v, M = this._M, e = M.elements;
    M.compose(yacht.group.position, yacht.group.quaternion, _one);
    const sp = this._sp += (clamp(T.speed / VH.spRef, 0, 1) - this._sp) * Math.min(1, dt * 3);
    const pa = this.posA.array, ca = this.colA.array;
    const up = (0.07 + 0.08 * sp) * VH.fk, base = 0.22 + 0.7 * sp;
    for (let sd = 0; sd < 2; sd++) {
      const sx = sd ? 1 : -1;
      for (let i = 0; i < FOAM_N; i++) {
        const s = 0.004 + 0.99 * i / (FOAM_N - 1), yb = vYb(s), yd = vYd(s), vi = (sd * FOAM_N + i) * 2;
        let y = C.restWL, err = 1;
        for (let k = 0; k < 3; k++) {                  // find model y where the hull skin crosses the live water surface
          v.set(sx * vSecX(s, y), y, hz(s, y, yb, yd)).applyMatrix4(M);
          err = o.getHeight(v.x, v.z, t) - v.y;
          y = clamp(y + err / Math.max(0.3, e[5]), yb + 0.02, yd - 0.03);
        }
        const ok = Math.abs(err) < 0.06 && Number.isFinite(y);
        const w = 1 - 0.55 * smooth(0.45, 1, s);       // thinner foam aft
        for (let r = 0; r < 2; r++) {
          const yy = r ? Math.min(yd - 0.01, y + up * (1 + (1 - s))) : Math.max(yb, y - 0.03);
          v.set(sx * (vSecX(s, yy) + 0.02), yy, hz(s, yy, yb, yd)).applyMatrix4(M);
          const a = (vi + r) * 3, b = (vi + r) * 4;
          pa[a] = v.x; pa[a + 1] = v.y; pa[a + 2] = v.z;
          ca[b + 3] = ok ? (r ? 0 : base * w * (0.8 + 0.2 * Math.sin(t * 5 + i))) : 0;
        }
      }
    }
    this.posA.needsUpdate = this.colA.needsUpdate = true;
    this.ribbon.material.alphaMap.offset.x -= dt * (0.2 + 0.5 * sp);
    // cushion at the stem
    const c = this.cushion, r = VH.spRef / 4.5, vis = smooth(1.2 * r, 5 * r, T.speed);
    c.visible = vis > 0.02;
    if (c.visible) {
      v.set(0, C.restWL, VH.z0 + VH.bowOff + 0.05).applyMatrix4(M);
      c.position.set(v.x, o.getHeight(v.x, v.z, t) + 0.03, v.z);
      c.rotation.set(0, -(T.heading || 0), 0);
      c.scale.set((1.3 + 0.5 * vis) * VH.fk, 1, (1.5 + 1.2 * vis) * VH.fk);
      c.material.opacity = 0.85 * vis * (0.85 + 0.15 * Math.sin(t * 9));
    }
  }
}
const _one = new THREE.Vector3(1, 1, 1), _wp = new THREE.Vector3();

export class Yacht {
  constructor(scene, ocean) {
    this.ocean = ocean;
    this.id = BOAT; this.dims = C.dims; this.exhaust = C.engine.exh; this.hullPts = C.hullPts;   // hullPts: islands.js grounding points (sloop: its own default list)
    this.group = new THREE.Group();
    this.group.name = 'yacht';
    scene.add(this.group);
    this.com = new THREE.Vector3(...C.com); this.mass = C.mass;
    this.tow = null;                         // external pull (anchor chain): { at: model-frame point, f: world force (N) }
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.w = new THREE.Vector3();            // angular velocity, body frame
    this.mvec = new THREE.Vector3(C.mass * (1 + C.addedMass[0]), C.mass * (1 + C.addedMass[1]), C.mass * (1 + C.addedMass[2]));
    const [bx, by, bz] = C.box, m = C.mass, k = C.inertiaScale;
    this.I = new THREE.Vector3(m / 12 * (by * by + bz * bz) * k[0], m / 12 * (bx * bx + bz * bz) * k[1], m / 12 * (bx * bx + by * by) * k[2]);
    this.sails = {
      main: { theta: 0, alpha: 0, flap: 0, trim: 0, side: 1, lim: 0.1 },
      jib: { theta: 0, alpha: 0, flap: 0, trim: 0, side: 1, lim: 0.1 },
      spin: { theta: 0, alpha: 0, flap: 0, trim: 0, side: 1, lim: 0.1, e: 1, vel: 0, snap: true },   // e = drawing effectiveness 0..1
    };
    this.scene = scene;
    this.reefM = 0; this.jibF = 0; this.spinF = 0; this.jibCar = 0; this.vang = 0.5; this.vangOpen = 0;           // animated main reef level 0..3 and jib furl 0..1
    this.mainFrac = 1; this.mainH = 1;       // main area fraction / height fraction
    this.eng = { on: false, start: 0, running: false, thr: 0, rpm: 0, ang: 0 };
    this._thr = 0; this._running = false; this._puffAcc = 0;
    this.rudderAngle = 0;
    this.heel = 0; this.pitch = 0; this.heading = 0;
    this._buildPoints();
    this._buildModel();
    this.hullFX = new HullFX(scene, this.group);
    this.telemetry = { speed: 0, heading: 0, heel: 0, pitch: 0, aws: 0, awa: 0, tws: 0, twa: 0, vmg: 0, sailAngle: 0, leeway: 0, luff: 0, rudder: 0, sheet: 0, jibTrim: 0, mainTrim: 0 };
    this._wake = 0;
    this.reset();
  }

  // ----- state ------------------------------------------------------------
  reset({ x = 0, z = 0, heading = 0, speed = 0 } = {}) {
    this.q.setFromAxisAngle(Y, -heading);
    const wh = this.ocean.getHeight(x, z, 0);
    this.pos.set(x, wh - C.restWL + this.com.y, z);
    this.vel.set(Math.sin(heading), 0, -Math.cos(heading)).multiplyScalar(speed);
    this.w.set(0, 0, 0); this.spinF = 0; this.dry = 1; this.over = 0; this.cant = 0;
    for (const s of Object.values(this.sails)) { s.theta = 0; s.alpha = 0; s.flap = 0; s.trim = 0; }
    this.sails.main.side = this.sails.jib.side = 0;    // unknown: _sail takes the leeward side. A jib left on the old side would stay backed close-hauled
    this._syncGroup();
  }

  _syncGroup() {
    this.group.quaternion.copy(this.q);
    _r.copy(this.com).applyQuaternion(this.q);
    this.group.position.copy(this.pos).sub(_r);
  }

  _buildPoints() {
    this.pts = [];
    const n = C.buoyStations;
    const bs = [], zs = [];
    for (let i = 0; i < n; i++) {
      const z = C.buoyZ0 + (C.buoyZ1 - C.buoyZ0) * i / (n - 1);
      zs.push(z); bs.push(C.wlHull ? vSecX(sOfZ(z), C.restWL) : halfBeam((z + HULL_L / 2) / HULL_L));
    }
    const bsum = bs.reduce((a, b) => a + b, 0) * 2;
    // trim: put the COM longitudinally at the centroid of buoyancy so the boat floats level
    this.com.z = zs.reduce((a, z, i) => a + z * bs[i], 0) / (bsum / 2);
    for (let i = 0; i < n; i++) for (const sx of [-1, 1]) {
      const a = C.buoyAreaTotal * bs[i] / bsum;
      this.pts.push({ a, r: new THREE.Vector3(sx * C.buoyRowFrac * bs[i], C.buoyY, zs[i]).sub(this.com) });
    }
    this.ptA = this.pts.reduce((s, p) => s + p.a, 0); this.ptXX = this.pts.reduce((s, p) => s + p.a * p.r.x ** 2, 0); this.ptZZ = this.pts.reduce((s, p) => s + p.a * p.r.z ** 2, 0);
  }

  // ----- physics ----------------------------------------------------------
  update(dt, t, wind, controls = {}) {
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    SHIM.uTime.value = t; { const p = this.group.position, h = this.ocean.getHeight(p.x, p.z, t); if (Number.isFinite(h)) SHIM.uWaterY.value = h; }
    const rud = clamp(controls.rudder || 0, -1, 1);
    const sheet = clamp(controls.sheet ?? 0.3, 0, 1);
    this.rudderAngle = rud * C.rudder.maxAngle;
    this.sheet = sheet;
    this._wind = wind;
    // reef / furl animation (main ~2 s for 0..3, jib 0..1 in 2 s)
    const tm = clamp(Math.round(controls.mainReef || 0), 0, 3), tj = clamp(controls.jibFurl || 0, 0, 1);
    this.reefM += clamp(tm - this.reefM, -C.reef.rate * dt, C.reef.rate * dt);
    this.jibF += clamp(tj - this.jibF, -C.reef.jibRate * dt, C.reef.jibRate * dt); if (!C.jib.area) this.jibF = 1;   // no jib: rolled up for good
    // jib sheet car: -1 forward (sheet pulls down -> tight leech, little twist), +1 aft (sheet pulls back -> open, twisted head)
    this.jibCar += clamp(clamp(controls.jibCar || 0, -1, 1) - this.jibCar, -dt * 0.8, dt * 0.8);
    this.jibMesh.twist = JIB_TWIST * (1 + 0.85 * this.jibCar);
    // boom vang: 0 eased .. 1 hard, 0.5 neutral. It holds the boom down once the sheet is out (sheeted in, the sheet does that):
    // eased, the boom lifts and the leech twists open (less power aloft); hard, the leech closes (more power, stalls sooner)
    this.vang += clamp(clamp(controls.vang ?? 0.5, 0, 1) - this.vang, -dt * 0.8, dt * 0.8);
    this.vangOpen = (1 - 2 * this.vang) * smooth(0.08, 0.4, clamp(controls.sheet ?? 0.5, 0, 1));
    this.mainMesh.twist = MAIN_TWIST * (1 + 0.8 * this.vangOpen);
    this.spinF += clamp((controls.spinnaker && C.spin.area ? 1 : 0) - this.spinF, -dt / C.spin.douse, dt / C.spin.hoist);
    { const a = C.reef.area, i = Math.min(2, Math.floor(this.reefM)); this.mainFrac = a[i] + (a[i + 1] - a[i]) * (this.reefM - i); this.mainH = Math.sqrt(this.mainFrac); }
    // engine: ignition, starter delay, throttle, rpm
    {
      const e = this.eng, E = C.engine, want = !!controls.engineOn;
      if (want && !e.on) e.start = 0;
      e.on = want; e.start = want ? e.start + dt : 0;
      e.running = want && e.start >= E.startTime;
      e.thr = e.running ? clamp(controls.throttle || 0, -0.6, 1) : 0;
      const rpm = e.running ? E.idleRpm + (E.maxRpm - E.idleRpm) * Math.abs(e.thr) : want ? 250 : 0;
      e.rpm += (rpm - e.rpm) * Math.min(1, dt * 6);
      e.ang += e.thr * E.spin * dt;
      this._thr = e.thr; this._running = e.running;
    }
    if (dt > 0) {
      const n = Math.ceil(dt / C.maxSubstep), h = dt / n, t0 = t - dt;
      for (let i = 0; i < n; i++) this._step(h, t0 + (i + 1) * h, wind, sheet);
      if (!this._finite()) {
        this.reset({ x: Number.isFinite(this.pos.x) ? this.pos.x : 0, z: Number.isFinite(this.pos.z) ? this.pos.z : 0, heading: Number.isFinite(this.heading) ? this.heading : 0 });
      }
    }
    this._syncGroup();
    this._updateTelemetry(wind);
    this._updateVisuals(t, dt);
    this.simT = t;
    this.hullFX.update(this, t, dt);
    this._wetHull(t, dt);
  }

  // the sea wets the topsides as high as it reaches (plus spray, more at the bow and when it is surging up); dries in ~20 s
  _wetHull(t, dt) {
    const wet = SHIM.uWet.value, last = this._wl ??= [], M = this.hullFX._M, up = Math.max(0.3, M.elements[5]);
    const v = Math.min(this.telemetry.speed || 0, 6);
    SHIM.uWetZ.value.set(HULL.bowWL, HULL.sternZ);
    for (let i = 0; i < 6; i++) {
      const bow = i % 3 === 0, z = HULL.bowWL + (HULL.sternZ - HULL.bowWL) * [0.08, 0.5, 0.95][i % 3];
      _wp.set((i < 3 ? -1 : 1) * HULL.beam(z), C.restWL, z).applyMatrix4(M);
      const wl = C.restWL + (this.ocean.getHeight(_wp.x, _wp.z, t) - _wp.y) / up;     // model height of the water there
      if (!Number.isFinite(wl)) continue;
      const rise = dt > 0 && last[i] !== undefined ? Math.max(0, wl - last[i]) / dt : 0;
      last[i] = wl;
      const top = Math.min(wl + 0.05 + v * (bow ? 0.05 : 0.018) + Math.min(rise * 0.2, bow ? 0.45 : 0.2), C.restWL + 0.65 * (HULL.sheerY(z) - C.restWL));   // green water goes higher, but a dry strake keeps the edge readable
      wet[i] = Math.max(top, wet[i] - 0.035 * dt);
    }
  }

  _finite() {
    return Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.vel.x + this.vel.y + this.vel.z + this.w.x + this.w.y + this.w.z + this.q.x + this.q.y + this.q.z + this.q.w);
  }

  _addL(Fx, Fy, Fz, rx, ry, rz) {   // local force at COM-relative local point
    _Fl.x += Fx; _Fl.y += Fy; _Fl.z += Fz;
    _Tl.x += ry * Fz - rz * Fy; _Tl.y += rz * Fx - rx * Fz; _Tl.z += rx * Fy - ry * Fx;
  }

  _foil(f, rx, ry, rz, delta, imm, wash = 0) {
    const w = this.w;
    const vx = _vrel.x + (w.y * rz - w.z * ry), vz = _vrel.z + (w.x * ry - w.y * rx) - wash; // wash = prop slipstream, + = aft flow
    const ux = -vz, sp2 = ux * ux + vx * vx;
    if (sp2 < 1e-6) return;
    const sp = Math.sqrt(sp2);
    let a = wrapPi(Math.atan2(vx, ux) + delta);
    if (Math.abs(a) > Math.PI / 2) a = Math.sign(a) * (Math.PI - Math.abs(a));
    const [cl, cd] = coef(a, f.slope, f.stall, f.clPost, f.cd0, f.AR, f.cdPlate);
    const q = 0.5 * C.rhoW * sp2 * f.area * imm;
    // lift: straight sideways while attached (small angles), square to the flow once stalled. Sideways-only lift would leave a sliding keel
    // with nothing but drag along the boat: a brake as strong as the sails' drive, which pins her stalled
    const k = smooth(f.stall, f.stall + 0.2, Math.abs(a)), d = ux < 0 ? -1 : 1;
    this._addL(-cl * q * (1 - k + k * Math.abs(ux) / sp) - cd * q * vx / sp, 0, (-cl * k * d * vx - cd * vz) * q / sp, rx, ry, rz);
  }

  _sail(key, S, sheet, wl_vL, h) {
    const sl = this.sails[key], w = this.w, com = this.com;
    let mx, my, mz;
    // reefed main: head comes down, CE drops; furled jib: clew rolls toward the luff, CE moves forward
    if (key === 'main') { mx = S.ceBoom * Math.sin(sl.theta); my = C.rig.boomY + (S.ceY - C.rig.boomY) * this.mainH * (1 - 0.06 * this.vangOpen); mz = (S.z0 ?? C.mastZ) + S.ceBoom * Math.cos(sl.theta); }
    else { mx = 0; my = S.ceY * (1 - 0.08 * this.jibCar); mz = C.reef.jibLuffZ + (S.ceZ - C.reef.jibLuffZ) * (1 - this.jibF); }
    const rx = mx - com.x, ry = my - com.y, rz = mz - com.z;
    // apparent wind at CE in body frame (mast axis component ignored)
    const k = aloft(my * Math.cos(this.heel)), wx = _WL.x * k - (wl_vL.x + (w.y * rz - w.z * ry));
    const wz = _WL.z * k - (wl_vL.z + (w.x * ry - w.y * rx));
    const sp2 = wx * wx + wz * wz;
    if (sp2 < 1e-4) return;
    const sp = Math.sqrt(sp2), fx = wx / sp, fz = wz / sp;
    const phi = Math.atan2(fx, fz);
    // wind load stretches a hard-in sheet and twists the leech open, so the sail spills instead of pinning the boat stalled on her side
    // The main is the player's alone: her boom moves with the wind and the player's sheet, nothing else. The crew only tends the jib.
    const give = Math.min(C.sailGiveMax, C.sailGive * 0.5 * C.rhoA * sp2) * (1 - sheet) ** 2 + (key === 'main' ? 0
      : C.slideEase * Math.min(1, sp2 / 200) * smooth(0.25, 0.6, Math.atan2(Math.abs(wl_vL.x), Math.abs(wl_vL.z))) * smooth(0.3, 0.8, Math.abs(wl_vL.x))   // keel stalled, sliding sideways: eased until she gathers way
      + clamp((Math.abs(this.heel) - C.dumpHeel) * C.dumpGain, 0, 45));   // knocked down: the crew lets the sheet run until she is back up
    let open = S.limBase + sheet * S.limRange;
    // one sheet for both sails, but the jib opens less than the main and would stall on a reach: the crew eases it until it draws, no further than the main
    if (key === 'jib') open = Math.max(open, Math.min(S.limBase + S.limRange, C.main.limBase + sheet * C.main.limRange, (Math.abs(phi) - C.sailStall) * 180 / Math.PI));
    let lim = (open + give) * Math.PI / 180;
    // too slow for the rudder and the helm hard over: the crew helps her head up by letting the jib fly
    const slow = 1 - smooth(1, 1.8, -wl_vL.z), assist = slow * smooth(0.2, 0.5, Math.abs(this.rudderAngle));
    if (assist && key === 'jib' && this.rudderAngle * phi < 0) lim += (1.1 - lim) * assist;
    if (key === 'main') lim = Math.min(lim, SHR.boom(1 - this.mainFrac));
    sl.lim = lim;
    // boom/sheet kinematics: sail weathervanes to leeward, limited by the sheet
    let target; sl.side ||= phi < 0 ? -1 : 1;
    if (Math.abs(phi) > 2.6) { if (sl.side * fx < -Math.sin(Math.min(lim, GYBE))) sl.side = -sl.side; target = sl.side * lim; }   // running: stays out on her side until the wind gets behind the cloth
    else if (key === 'jib') {
      // one working sheet: through a tack the old sheet stays made fast, so the jib backs and pushes the bow onto the new tack;
      // the crew lets it fly (switches sides) once the wind is ~31 deg onto the new side
      const ws = phi < 0 ? -1 : 1;
      if (ws !== sl.side && Math.abs(phi) > 0.55) sl.side = ws;
      // in irons (head to wind, no way on, so the rudder is dead) with the helm over: the crew backs the jib to push the bow the way you steer
      const irons = Math.abs(this.rudderAngle) > 0.25 && Math.abs(phi) < 0.35 && -wl_vL.z < 1;
      if (irons) sl.side = -Math.sign(this.rudderAngle);
      target = ws === sl.side && !irons ? clamp(phi, -lim, lim) : sl.side * Math.min(lim, 15 * Math.PI / 180);   // backed: clew held near the shrouds
    }
    else { sl.side = phi < 0 ? -1 : 1; target = clamp(phi, -lim, lim); }
    const dmax = S.rate * h;
    sl.theta += clamp(target - sl.theta, -dmax, dmax);
    const alpha = wrapPi(sl.theta - phi);
    sl.alpha = alpha;
    // twist changes the mean angle of attack over the height: car aft or vang eased depowers (and luffs aloft), car forward or vang hard powers up (and stalls sooner)
    const ae = Math.sign(alpha) * Math.max(0, Math.abs(alpha) - 0.08 * (key === 'jib' ? this.jibCar : this.vangOpen));
    const [cl, cd] = coef(ae, C.sailSlope, C.sailStall, C.sailClPost, C.sailCd0, S.AR, C.sailCdPlate);
    // running, the jib hangs in the wind shadow of the main
    const lee = key === 'jib' && this.sails.main.side === sl.side ? 1 - 0.5 * this.mainFrac * smooth(2.3, 2.9, Math.abs(phi)) : 1;
    const q = 0.5 * C.rhoA * sp2 * lee * lee * S.area * (key === 'main' ? this.mainFrac : 1 - this.jibF) * this.dry;
    this._addL(q * (-cl * fz + cd * fx), 0, q * (cl * fx + cd * fz), rx, ry, rz);
  }

  // asymmetric spinnaker: auto-trimmed to a fixed AoA, so only AWA decides lift/drag; collapses upwind.
  // Own smoothed state: theta = unwrapped clew angle (0 aft, +pi/2 starboard, wraps round the FRONT on a gybe), critically damped + rate-limited.
  _spin(wl_vL, h, t) {
    const S = C.spin, sl = this.sails.spin, w = this.w, com = this.com, F = this.spinF;
    if (F < 0.005) { sl.snap = true; return; }
    const rx = -com.x, ry = S.ceY - com.y, rz = S.ceZ - com.z;
    const k = aloft(S.ceY * Math.cos(this.heel)), wx = _WL.x * k - (wl_vL.x + (w.y * rz - w.z * ry));
    const wz = _WL.z * k - (wl_vL.z + (w.x * ry - w.y * rx));
    const sp2 = wx * wx + wz * wz;
    if (sp2 < 1e-4) return;
    const sp = Math.sqrt(sp2), fx = wx / sp, fz = wz / sp;
    if (sl.side * fx < -S.hyst) sl.side = -sl.side;                // leeward side; flips only once the wind is > ~10 deg across
    const awa = Math.acos(clamp(fz, -1, 1));
    // clew angle: target on the leeward side; the -side route (2pi - mag) swings it forward of the forestay
    const mag = clamp(Math.abs(Math.atan2(fx, fz)) - S.aoa, 0.3, S.lim), tg = sl.side > 0 ? mag : 2 * Math.PI - mag;
    if (sl.snap) { sl.snap = false; sl.theta = tg; sl.vel = 0; }
    sl.vel = clamp(sl.vel + (S.wn * S.wn * (tg - sl.theta) - 2 * S.wn * sl.vel) * h, -S.rate, S.rate);
    sl.theta += sl.vel * h;
    const sf = clamp(1.5 * Math.sin(sl.theta), -1, 1);              // continuous side factor: 0 while the clew is ahead of the bow
    const e = sl.e = smooth(S.awa0 * Math.PI / 180, S.awa1 * Math.PI / 180, awa) * (1 - smooth(0.3, 1.2, Math.abs(tg - sl.theta)));
    const d = smooth(1.45, 2.9, awa);                              // dead downwind: less lift, more drag
    const cl = S.clMax * e * (1 - 0.9 * d);
    const cd = S.cd * e * (1 + 0.8 * d) + (1 - e) * 0.12 * (0.6 + 0.4 * Math.sin(t * 19) * Math.sin(t * 7.3));
    const lee = 1 - 0.2 * this.mainFrac * smooth(2.5, 3, awa), q = 0.5 * C.rhoA * sp2 * lee * lee * S.area * F * this.dry;   // flown ahead of the main, so it loses less
    this._addL(q * (cl * sf * fz + cd * fx), 0, q * (-cl * sf * fx + cd * fz), rx, ry, rz);
    sl.alpha = -sf * S.aoa;
  }

  // Canting keel and water ballast. The crew swings them to windward as far as she heels, and starts back as soon as the bow comes up to the wind in a tack; laid flat they let the keel hang,
  // upside down they swing it to one side, which is how such boats are brought up again.
  // this.cant: + = bulb to starboard
  _ballast(heel, h) {
    const K = C.cant, aw = this._awLocal, lee = aw ? clamp(6 * aw.x / (Math.hypot(aw.x, aw.z) + 1), -1, 1) : 0;   // + = the wind blows to starboard; fades within 10 deg of head to wind
    const want = -K.max * lee * smooth(K.h0, K.h1, heel * Math.sign(lee)) * (1 - smooth(1, 1.3, Math.abs(heel))) + (K.m ? K.max * Math.sign(heel) * smooth(1.9, 2.4, Math.abs(heel)) : 0);
    this.cant += clamp(want - this.cant, -K.rate * h, K.rate * h);
    const s = Math.sin(this.cant), x = K.m * K.arm * s + K.side * s / Math.sin(K.max), y = K.m * K.arm * (1 - Math.cos(this.cant));   // kg m out to the side, and up
    _Tl.z -= C.g * (x * Math.cos(heel) + y * Math.sin(heel));
  }

  _step(h, t, wind, sheet) {
    const o = this.ocean, q = this.q, vel = this.vel, w = this.w, g = C.g;
    _qi.copy(q).invert();
    _Fw.set(0, -C.mass * g, 0); _Tw.set(0, 0, 0);
    _w.copy(w).applyQuaternion(q);                     // angular velocity (world)

    // --- buoyancy at sample points; on the way, the water's slope and velocity averaged over the hull ---
    const hang = C.buoyH * Math.max(0, -_ax.set(0, 1, 0).applyQuaternion(q).y);   // m; upside down the hull hangs below the points on its bottom
    let wet = 0, sx = 0, sz = 0, cx = 0, cy = 0, cz = 0;
    for (const p of this.pts) {
      _r.copy(p.r).applyQuaternion(q);
      const px = this.pos.x + _r.x, py = this.pos.y + _r.y, pz = this.pos.z + _r.z;
      const wy = o.getHeight(px, pz, t), d = wy - py + hang;
      sx += p.a * p.r.x * wy; sz += p.a * p.r.z * wy;
      if (d <= 0) continue;
      let f = C.rhoW * g * p.a * Math.min(d, C.buoyH);
      const vw = o.getVelocity(px, pz, t);
      wet += p.a; if (vw) { cx += p.a * vw.x; cy += p.a * vw.y; cz += p.a * vw.z; }
      const pvy = vel.y + (_w.z * _r.x - _w.x * _r.z);
      f += C.heaveDamp * ((vw ? vw.y : 0) - pvy) * Math.min(1, d * 4);
      if (f < 0) f = 0;
      _Fw.y += f;
      _Tw.x += -_r.z * f; _Tw.z += _r.x * f;
    }

    // the sample points carry only part of the real waterplane, so on their own she trims by the bow too easily: scale their pitching moment (zero when level with the water)
    _ax.set(1, 0, 0).applyQuaternion(q); _Tw.addScaledVector(_ax, (C.trimStiff - 1) * _Tw.dot(_ax));

    // --- body-frame kinematics ---
    _vL.copy(vel).applyQuaternion(_qi);
    _vrel.copy(_vL);
    if (wet) _vrel.sub(_t.set(cx, cy, cz).divideScalar(wet).applyQuaternion(_qi));
    _ax.set(0, 1, 0).applyQuaternion(_qi);             // world up in body frame
    const heel = Math.atan2(-_ax.x, _ax.y);
    const uf = -_vrel.z;
    const wh = o.getHeight(this.pos.x, this.pos.z, t);

    _Fl.set(0, 0, 0); _Tl.set(0, 0, 0);
    const com = this.com;
    // the slope of a wave pushes the hull exactly as it pushes the water (Froude-Krylov), so she moves with the orbital flow. Without it the flow
    // past keel and rudder swings by the full orbital speed (+-2.5 m/s in a gale) and the helm goes dead on every other wave
    const push = g * wet / this.ptA;
    _Fl.x -= this.mvec.x * push * sx / this.ptXX; _Fl.z -= this.mvec.z * push * sz / this.ptZZ;

    // --- hull resistance ---
    const au = Math.abs(uf);
    const Rw = C.waveDrag * Math.pow(au / C.hullSpeed, C.wavePow) / (1 + C.plane * Math.pow(au / C.hullSpeed, C.wavePow - 1));
    let R = (C.hullFriction + (this._running ? 0 : C.engine.foldDrag)) * au * au + Rw;
    R *= 1 + C.heelDragK * heel * heel;
    this._addL(0, 0, Math.sign(uf) * R, -com.x, C.hullDragY - com.y, -com.z);
    _Tl.x += Math.sign(uf) * Rw * C.squat;             // she climbs her own bow wave and the stern settles

    // --- keel & rudder ---
    const kp = C.keel.pos, rp = C.rudder.pos;
    const immK = clamp((wh - (this.pos.y + _r.set(0, kp[1] - com.y, 0).applyQuaternion(q).y)) / C.foilRamp + 0.5, 0, 1);
    this._foil(C.keel, kp[0] - com.x, kp[1] - com.y, kp[2] - com.z, 0, immK);
    const thr = this._thr, E = C.engine;
    _r.set(rp[0] - com.x, rp[1] - com.y, rp[2] - com.z).applyQuaternion(q);
    const immR = clamp((o.getHeight(this.pos.x + _r.x, this.pos.z + _r.z, t) - (this.pos.y + _r.y)) / C.foilRamp + 0.5, 0, 1);   // the sea at the rudder, not amidships: on a steep wave that is metres higher
    this._foil(C.rudder, rp[0] - com.x, rp[1] - com.y, rp[2] - com.z, this.rudderAngle, immR, thr > 0 ? E.washV * Math.sqrt(thr) : 0);   // astern the prop throws water forward, away from the rudder

    if (C.cant) this._ballast(heel, h);

    // --- propeller: thrust fades with axial speed, applied at the prop below the hull; prop walk in reverse ---
    if (thr) {
      const back = thr < 0, f = clamp(1 - Math.sign(thr) * uf / (back ? 0.7 * E.vPitch : E.vPitch), -0.3, 1.3);   // the blades are shaped for going ahead: astern they push less and run out of speed sooner
      this._addL(0, 0, -thr * E.Tmax * f * (back ? 0.5 : 1), E.pos[0] - com.x, E.pos[1] - com.y, E.pos[2] - com.z);
      if (thr < 0) _Tl.y += E.propWalk * thr;   // negative yaw = bow to starboard, stern to port
    }

    // --- sails (true wind in body frame) ---
    wind.sample(this.pos.x, this.pos.z, _WL);
    _WL.applyQuaternion(_qi);
    // Added resistance: pitching into the sea costs way. The Delft tank measured force / (rho g LWL A^2) = 0.28 at its worst on yacht hulls, for waves 1.42 waterlines
    // long (Bordogna 2013, fig. 4.7-4.10, Fn 0.325). Summed over a Pierson-Moskowitz sea with this peak that makes 8.4e-5 rho g LWL^3 head on. Not taken from the
    // eight waves one by one: they leave gaps where a real sea has none. Only their directions are used, each with an eighth of the sea
    this.waveR = 0;                                    // N, the part straight against her
    if (o.waves && uf > 0) {
      const L = (C.hullSpeed / 1.249) ** 2, S = o.waves, n = S.K.length, peak = 2 * Math.PI / S.K[0];
      const k = 8.4e-5 / n * C.rhoW * g * L ** 3 * o.calmAt(this.pos.x, this.pos.z) ** 2 * Math.min(1, uf / (0.325 * Math.sqrt(g * L)));
      _t.set(0, 0, 1).applyQuaternion(q);
      for (let i = 0; i < n; i++) {
        const on = S.dx[i] * _t.x + S.dz[i] * _t.z;    // 1 = straight on the bow
        if (on < 0) continue;                          // ponytail: seas from astern cost nothing, there are no measurements here for them
        const F = k * on * on * Math.exp(-1.25 * (1.6 * L * on / peak) ** 2);
        _Fw.x += F * S.dx[i]; _Fw.z += F * S.dz[i]; this.waveR += F * on;
      }
    }
    this._sail('main', C.main, sheet, _vL, h);
    this._sail('jib', C.jib, sheet, _vL, h);
    this._spin(_vL, h, t);
    (this._awLocal ??= new THREE.Vector3()).set(_WL.x - _vL.x, 0, _WL.z - _vL.z);
    // windage of hull + rigging
    {
      const a = aloft(C.windageY), wx = _WL.x * a - _vL.x, wz = _WL.z * a - _vL.z, sp = Math.hypot(wx, wz);
      const k = 0.5 * C.rhoA * (C.windageCdA + C.reef.windMain * (1 - this.mainFrac) + C.reef.windJib * this.jibF) * sp;
      this._addL(k * wx, 0, k * wz, -com.x, C.windageY - com.y, -com.z);
    }

    if (this.tow) {
      const F = this.tow.f; _r.copy(this.tow.at).sub(com).applyQuaternion(q);
      _Fw.add(F); _Tw.x += _r.y * F.z - _r.z * F.y; _Tw.y += _r.z * F.x - _r.x * F.z; _Tw.z += _r.x * F.y - _r.y * F.x;
    }

    // --- helm from heel, damping ---
    _Tl.y += C.helmHeel * Math.sin(heel) * uf * Math.abs(uf);
    _Tl.y -= (C.yawDamp + C.yawDampU * Math.abs(uf) + C.yawDamp2 * Math.abs(w.y)) * w.y;
    _Tl.z -= C.rollDamp * w.z + C.rollDamp2 * Math.abs(w.z) * w.z;
    _Tl.x -= C.pitchDamp * w.x;

    if (this.over > C.turtle) _Tl.z += Math.sign(heel) * C.mass * g * C.right * C.dims.beam;
    // --- integrate ---
    _t.copy(_Fw).applyQuaternion(_qi); _Fl.add(_t);
    _t.copy(_Tw).applyQuaternion(_qi); _Tl.add(_t);
    _t.set(_Fl.x / this.mvec.x, _Fl.y / this.mvec.y, _Fl.z / this.mvec.z).applyQuaternion(q);
    vel.addScaledVector(_t, h);
    w.x += _Tl.x / this.I.x * h; w.y += _Tl.y / this.I.y * h; w.z += _Tl.z / this.I.z * h;
    const sp = vel.length(); if (sp > C.maxSpeed) vel.multiplyScalar(C.maxSpeed / sp);
    // on her side: masthead and sails in the water give no drive, and dragging them through it slows the roll (implicit, the drag is stiff)
    this.dry = 1 - smooth(1.4, 1.75, Math.abs(heel));
    if (this.dry < 1) w.z /= 1 + (1 - this.dry) * 0.5 * C.rhoW * (C.main.area * this.mainFrac * C.main.ceY ** 3 + C.jib.area * (1 - this.jibF) * C.jib.ceY ** 3) * Math.abs(w.z) * h / this.I.z;
    // past the point of no return she lies upside down. ponytail: a steady push stands in for the wave that rolls her back up; the real wait depends on the sea
    this.over = Math.abs(heel) > C.capsizeHeel ? this.over + h : Math.abs(heel) < C.recover ? 0 : this.over;
    const wm = w.length(); if (wm > C.maxOmega) w.multiplyScalar(C.maxOmega / wm);
    this.pos.addScaledVector(vel, h);
    if (wm > 1e-9) { _dq.setFromAxisAngle(_ax.copy(w).divideScalar(wm), wm * h); q.multiply(_dq).normalize(); }
    this.heel = heel;
  }

  // ----- telemetry --------------------------------------------------------
  _updateTelemetry(wind) {
    const q = this.q, T = this.telemetry;
    _v.set(0, 0, -1).applyQuaternion(q);
    const h = Math.atan2(_v.x, -_v.z);
    this.heading = (h + 2 * Math.PI) % (2 * Math.PI);
    this.pitch = Math.asin(clamp(_v.y, -1, 1));
    const fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
    const tw = wind.sample(this.pos.x, this.pos.z, _t.set(0, 0, 0));
    const vx = this.vel.x, vz = this.vel.z;
    const ax = tw.x - vx, az = tw.z - vz;
    T.speed = Math.hypot(vx, vz);
    T.heading = this.heading; T.heel = this.heel; T.pitch = this.pitch;
    T.tws = Math.hypot(tw.x, tw.z); T.aws = Math.hypot(ax, az);
    T.twa = Math.atan2(-(tw.x * rx + tw.z * rz), -(tw.x * fx + tw.z * fz));  // + = wind from starboard
    T.awa = Math.atan2(-(ax * rx + az * rz), -(ax * fx + az * fz));
    T.vmg = T.speed * Math.cos(T.twa);                                       // + = toward the wind source
    T.sailAngle = this.sails.main.theta;                                     // + = boom to starboard
    T.leeway = T.speed > 0.3 ? Math.atan2(vx * rx + vz * rz, vx * fx + vz * fz) : 0; // + = drifting to starboard
    T.capsized = Math.abs(this.heel) > C.capsizeHeel;
    T.luff = Math.max(this.sails.main.flap, C.jib.area ? this.sails.jib.flap : 0);
    T.rudder = this.rudderAngle; T.sheet = this.sheet;
    T.spin = this.spinF; T.spinCollapsed = this.spinF > 0.005 ? this.sails.spin.flap : 0;
    T.mainReef = this.reefM; T.mainFrac = this.mainFrac; T.jibFurl = this.jibF; T.jibCar = this.jibCar; T.vang = this.vang;
    T.engineOn = this.eng.on; T.engineRunning = this.eng.running; T.rpm = this.eng.rpm; T.throttle = this.eng.thr;
  }

  // ----- visuals ----------------------------------------------------------
  _buildModel() {
    const G = this.group, M = {};
    const std = (c, r = 0.5, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    M.alu = C.look.spar ? std(C.look.spar, 0.45, 0) : std(0xc9ced4, 0.3, 0.8); M.rope = std(0x888e96, 0.5, 0.6);   // hull/deck materials are created in buildBoat
    const add = (geo, mat, x = 0, y = 0, z = 0, parent = G) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };

    this.rudderPivot = buildBoat(G, M); ({ turn: this.rudders, keel: this.keelPivot, boards: this.boards } = this.rudderPivot.userData); this.setName = (n) => M.name.userData.set(n); this.wheels = this.rudderPivot.userData.wheels; this.bimini = this.rudderPivot.userData.bimini;
    // mast, boom, rigging
    const RG = C.rig, mz = C.mastZ, mTop = RG.mastTop, [sp0, sp1] = RG.spr;
    const oval = (g, a, b) => RG.bare ? g : g.scale(a, 1, b), rk = RG.k, dl = Math.sqrt(C.dims.loa / 10), swept = COM || RG.swept, fz = RG.foreZ ?? mz;   // fz: the mast the jibs hang on
    add(oval(new THREE.CylinderGeometry(RG.mastR[0], RG.mastR[1], mTop - RG.mastBase, 20), 0.92, 1.4), M.alu, 0, RG.mastBase + (mTop - RG.mastBase) / 2, mz);   // oval extrusion
    this.boomPivot = new THREE.Group(); this.boomPivot.position.set(0, RG.boomY, mz); G.add(this.boomPivot);
    { const bg = oval(new THREE.CylinderGeometry(RG.boomR[0], RG.boomR[1], RG.boomLen, 18), 0.85, 1.35); bg.rotateX(Math.PI / 2); bg.translate(0, 0, RG.boomOff); add(bg, M.alu, 0, 0, 0, this.boomPivot); }
    const tip = (y) => { const cp = edgePt(1, sOfZ(mz + RG.sweep), 0.1, 0.02), f = (mTop - RG.capD - y) / (mTop - RG.capD - cp[1]); return [cp[0] * f, RG.sweep * f]; };   // where a swept spreader ends on the cap shroud: [out, aft]
    for (const y of RG.spr) {
      for (const sx of [-1, 1]) { const [w, a] = swept ? [Math.hypot(...tip(y)), Math.atan2(...tip(y).reverse())] : [RG.sw, 0], sp = add(oval(new THREE.CylinderGeometry(RG.sprR * 0.8, RG.sprR * 1.3, w, 12), 0.55, 2.1), M.alu, sx * w / 2 * Math.cos(a), y, mz + w / 2 * Math.sin(a)); sp.rotation.set(0, -sx * a, -sx * Math.PI / 2); }   // airfoil spreaders
    }
    const cable = (a, b, r = RG.cableR, mat = M.rope, parent = G) => {
      if (RG.bare) return;                             // a mast that stands by itself
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
      const m = add(new THREE.CylinderGeometry(r, r, d.length(), 5), mat, 0, 0, 0, parent);
      m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(Y, d.normalize()); m.castShadow = false;
    };
    const top = [0, mTop - 0.2, mz], tack = [0, deckAt(0, RG.stayF) + 0.12, RG.stayF];
    cable(RG.stayTop ? [0, RG.stayTop, fz] : top, tack);                                         // forestay
    for (const [a, b] of RG.wires ?? []) for (const sx of b[0] ? [-1, 1] : [1]) cable([sx * a[0], a[1], a[2]], [sx * b[0], b[1], b[2]]);
    if (RG.stayA !== null) { const a = [0, deckAt(0, RG.stayA) + 0.05, RG.stayA + 0.05], y = RG.staySplit;           // backstay, split into two legs if it says so
      if (RG.stays2) this._runners = [-1, 1].map((sx) => { const m = add(new THREE.CylinderGeometry(RG.cableR, RG.cableR, 1, 5).translate(0, 0.5, 0), M.rope); m.userData.sx = sx; m.castShadow = false; return m; });   // one to each corner of the stern, see _updateRopes
      else if (!y) cable(top, a); else { const m = [0, y, top[2] + (a[2] - top[2]) * (top[1] - y) / (top[1] - a[1])]; cable(top, m); for (const sx of [-1, 1]) cable(m, edgePt(sx, sOfZ(RG.stayA), 0.35, 0.05)); } }
    for (const sx of [-1, 1]) {
      const cz = mz + RG.sweep, cp = edgePt(sx, sOfZ(cz), 0.1, 0.02);   // chainplate on the deck edge (swept aft by RG.sweep)
      cable([0, mTop - RG.capD, mz], cp);                      // cap shroud
      if (swept) { RG.spr.forEach((y, i) => { const [x, z] = tip(y); cable([sx * x, y, mz + z], [0, RG.spr[i + 1] ?? mTop - RG.capD, mz]); }); cable([0, sp0, mz], [cp[0], cp[1], cz - 0.1]); continue; }   // a diagonal in every panel
      cable([sx * 0.0, sp1, mz], [cp[0], cp[1], cz + 0.05]);   // lower via spreader
      cable([sx * RG.sw, sp0, mz], [cp[0], cp[1], cz - 0.1]);
      cable([sx * RG.sw, sp0, mz], [0, sp1, mz]);
      cable([sx * RG.sw, sp0, mz], [0, RG.mastBase, mz]);
    }
    // turnbuckles at the chainplates, mast track, halyards, masthead gear, radar, mast winches
    for (const sx of [-1, 1]) { const cz = mz + RG.sweep, cp = edgePt(sx, sOfZ(cz), 0.1, 0.02); for (const [p, q] of [[[0, mTop - RG.capD, mz], cp], [[0, sp1, mz], [cp[0], cp[1], cz + 0.05]], [[sx * RG.sw, sp0, mz], [cp[0], cp[1], cz - 0.1]]]) { const A = new THREE.Vector3(...p), B = new THREE.Vector3(...q), e = B.clone().addScaledVector(A.sub(B).normalize(), 0.42 * dl); cable(e.toArray(), q, RG.cableR * 1.9, M.ss); } }
    cable([0, RG.boomY + 0.1, mz + RG.mastR[1] * 1.36], [0, mTop - 0.2, mz + RG.mastR[0] * 1.36], 0.012 * dl, M.blk);
    for (const [x, m] of [[-0.55, M.r1], [0.6, M.r3], [0.15, M.r2]]) cable([x * RG.mastR[1] * 1.3, RG.mastBase + 0.1, mz - RG.mastR[1] * 1.36], [x * RG.mastR[0] * 1.3, mTop - 0.3, mz - RG.mastR[0] * 1.45], 0.007 * dl, m);
    if (!RG.bare) for (const sx of [-1, 1]) { const w = add(new THREE.CylinderGeometry(0.045 * dl, 0.055 * dl, 0.11 * dl, 16), C.look.brass ? M.brass : M.ss, sx * (RG.mastR[1] + 0.05 * dl), RG.boomY - 0.45 * dl, mz); w.rotation.z = -sx * Math.PI / 2; }
    if (COM) { add(new THREE.CylinderGeometry(0.004, 0.007, 0.95 * dl, 5), M.blk, 0.05, mTop + 0.45 * dl, mz + 0.05);
      const red = nameMaterial(false, C.look.name, C.look.paint); for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(3.6, 0.45), red, sx * (0.85 * RG.boomR[1] + 0.012), -0.02, 5.2, this.boomPivot).rotation.y = sx * Math.PI / 2; }   // her name on the boom
    else if (!OLD && !RG.bare) { const y = mTop * 0.37, z = mz - RG.mastR[1] * 1.3; if (CRUISER && !RG.mast2) { add(new THREE.CylinderGeometry(0.22 * dl, 0.24 * dl, 0.16 * dl, 28), M.gelDS, 0, y, z - 0.3 * dl); add(new THREE.SphereGeometry(0.22 * dl, 28, 8, 0, 6.3, 0, Math.PI / 2).scale(1, 0.3, 1), M.gelDS, 0, y + 0.08 * dl, z - 0.3 * dl); add(new THREE.BoxGeometry(0.1 * dl, 0.03 * dl, 0.42 * dl), M.alu, 0, y - 0.1 * dl, z - 0.16 * dl); }   // radar
      add(new THREE.CylinderGeometry(0.004, 0.007, 0.95 * dl, 5), M.blk, 0.05, mTop + 0.45 * dl, mz + 0.05); add(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 12), M.gelDS, -0.05, mTop + 0.05, mz + 0.03); cable([0, mTop + 0.02, mz - 0.03], [0, mTop + 0.18, mz - 0.55 * dl], 0.008, M.alu); add(new THREE.SphereGeometry(0.03, 10, 8), M.blk, 0, mTop + 0.2, mz - 0.55 * dl); }
    else if (END) for (const sx of [-1, 1]) cable([0, RG.stayTop, mz], [sx * 2.3, deckAt(2.3, 10.5) + 0.1, 10.5]);   // running backstays
    // stack-pack sail bag along the boom with lazy jacks, vang; mainsheet, vang and jib sheets are re-stretched every frame
    if (C.look.canvas && !COM && !RG.bare) {
      const L = RG.mainFoot * 0.97, N = 16; for (const sx of [-1, 1]) { const p = [], ix = []; for (let i = 0; i <= N; i++) { const u = i / N, z = 0.16 + (L - 0.16) * u, t = (0.4 - 0.2 * u) * dl * Math.min(1, 0.4 + u * 6), s = (1 + 0.12 * Math.sin(u * 19 + sx)) * Math.min(1, 0.4 + u * 6); p.push(sx * RG.boomR[1] * 0.8, 0.02, z, sx * (RG.boomR[1] * 0.8 + 0.09 * dl * s), t * 0.45, z, sx * 0.075 * dl * s, t, z); }
          for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); add(g, M.canvas, 0, 0, 0, this.boomPivot);
        for (const u of [0.3, 0.58, 0.86]) cable([sx * 0.04, (sp0 - RG.boomY) * 1.02, 0.12], [sx * 0.085 * dl, (0.4 - 0.2 * u) * dl, u * L], 0.004 * dl, M.r1, this.boomPivot); } }
    { const seg = (rr, mat, off = [0]) => { const gs = off.map((x) => new THREE.CylinderGeometry(rr, rr, 1, 6).translate(x, 0.5, 0)); return add(gs.length > 1 ? mergeGeos(gs) : gs[0], mat); }, d = 0.022 * dl;
      this._ropes = { main: seg(0.007 * dl, M.r1, [-d, 0, d]), vang: seg(0.022 * dl, M.ss), jib: seg(0.009 * dl, M.r3), stay: RG.stay && seg(0.009 * dl, M.r3), spin: seg(0.011 * dl, M.r2), tackL: seg(0.012 * dl, M.r1), haly: seg(0.01 * dl, M.r2) }; this._ropes.vang.visible = !RG.rise && !RG.bare;   // no strut under the boom of a gaff sail or a dinghy
      for (const o of RG.bare ? [C.geo.sheet.at] : [C.geo.sheet.at, 0.24 * RG.mainFoot]) add(new THREE.CylinderGeometry(0.04 * dl, 0.04 * dl, 0.035 * dl, 14).rotateZ(Math.PI / 2), M.blk, 0, -RG.boomR[1] * 1.35 - 0.04 * dl, o, this.boomPivot);
      this.sheetCar = add(new THREE.BoxGeometry(0.11 * dl, 0.07 * dl, 0.1 * dl), M.ss, 0, C.geo.sheet.y + 0.02 * dl, C.geo.sheet.z); this.sheetCar.visible = !RG.bare; }
    const S2 = RG.mast2; this.booms = [this.boomPivot];
    if (S2) {   // second mast (a ketch's mizzen, a schooner's foremast). Its sail is a share of C.main: same angle, same gusts, same reefs
      const { z, top: t2 } = S2, cp = edgePt(1, sOfZ(z), 0.1, 0.02), b2 = new THREE.Group(); b2.position.set(0, S2.boomY, z); G.add(b2); this.booms.push(b2);
      add(oval(new THREE.CylinderGeometry(...S2.r, t2 - S2.base, 18), 0.92, 1.4), M.alu, 0, (S2.base + t2) / 2, z);
      add(oval(new THREE.CylinderGeometry(...S2.boomR, S2.boomLen, 16), 0.85, 1.35).rotateX(Math.PI / 2).translate(0, 0, S2.boomOff), M.alu, 0, 0, 0, b2);
      for (const sx of [-1, 1]) { const y = S2.spr[0], w = S2.sw; add(new THREE.CylinderGeometry(RG.sprR * 0.8, RG.sprR * 1.2, w, 10).rotateZ(Math.PI / 2), M.alu, sx * w / 2, y, z);
        cable([0, t2 - 0.3, z], [sx * w, y, z]); cable([sx * w, y, z], [sx * cp[0], cp[1], z]); for (const d of [-0.35, 0.35]) cable([0, y, z], [sx * cp[0], cp[1], z + d * dl]); }
      const at = S2.boomLen * 0.93, m = add(new THREE.CylinderGeometry(0.008 * dl, 0.008 * dl, 1, 6).translate(0, 0.5, 0), M.r1); this._ropes.main2 = m; m.userData = { at, z, y: deckAt(0, Math.min(z + at, VH.z1)) + 0.05 };
    }
    // Windex
    this.windex = new THREE.Group(); this.windex.position.set(0, mTop + 0.25 * RG.windexK, mz); this.windex.scale.setScalar(RG.windexK); G.add(this.windex);
    {
      add(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 5), M.alu, 0, -0.12, 0, this.windex);
      const shaft = new THREE.CylinderGeometry(0.012, 0.012, 0.8, 6); shaft.rotateX(Math.PI / 2);
      add(shaft, std(0xdddddd, 0.4), 0, 0, 0, this.windex);
      const head = new THREE.ConeGeometry(0.05, 0.16, 8); head.rotateX(-Math.PI / 2); // tip toward -z (bow)
      add(head, std(0xe03030, 0.4), 0, 0, -0.45, this.windex);
      add(new THREE.BoxGeometry(0.01, 0.22, 0.2), std(0xe8c820, 0.5), 0, 0.02, 0.36, this.windex);
    }

    // sails (deformable grid cloth)
    const clothMat = new THREE.MeshStandardMaterial({ color: C.look.sail, roughness: 0.85, side: THREE.DoubleSide });   // furled jib roll (no seams)
    const mark = RG.bare ? null : markTexture(C.look.no), art = RG.bare && sailArt(C.look.no), dacron = (H, battens, panel = RG.panel) => sailCloth(new THREE.MeshStandardMaterial({ color: C.look.sail, roughness: C.look.cloth.rough, side: THREE.DoubleSide }), { H, panel, battens, k: RG.k, mark: battens ? mark : null, jib: !battens, crease: true, reefs: battens ? C.reef.area.slice(1, 3).map((a) => 1 - Math.sqrt(a)) : null, art, peak: RG.peak, ...C.look.cloth });
    const mk = (nu, nv, mat) => {
      const p = new Float32Array((nu + 1) * (nv + 1) * 3), ix = [];
      for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const a = v * (nu + 1) + u, c = a + nu + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(ix); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((nu + 1) * (nv + 1) * 2), 2)); g.setAttribute('sl', new THREE.BufferAttribute(new Float32Array((nu + 1) * (nv + 1)), 1));
      const m = new THREE.Mesh(g, mat); m.castShadow = true; m.frustumCulled = false; G.add(m);
      return { mesh: m, nu, nv };
    };
    const Lb = RG.mainFoot;
    this.mainMesh = mk(16, 26, dacron(RG.mainLuffH, RG.bare ? 0 : 1));
    // v = 0..1 over the visible cloth; reefed: the part of the sail above the reef line, head lowered by mainH
    this.mainMesh.luff = (v, o) => o.set(0, RG.mainLuff0 + v * RG.mainLuffH * this.mainH, mz);
    this.mainMesh.chord = (v) => { const w = 1 - this.mainH + v * this.mainH; return RG.chord ? RG.chord(w) : Lb + ((RG.head ?? 0) - Lb) * w + RG.roach * Math.sin(Math.PI * w) * (1 - w * 0.5) * 0.9; };
    this.mainMesh.hm = (v) => (1 - this.mainH + v * this.mainH) * RG.mainLuffH;   // cloth height from the sail's own foot (reef-invariant)
    this.mainMesh.camber = 0.13; this.mainMesh.twist = MAIN_TWIST; this.mainMesh.d = { ...SAIL_REST, x: 0.5, vx: 0, slow: 0.5, lift: 0, tw: 1 };
    if (S2) { const s2 = this.main2 = mk(12, 18, dacron(S2.luffH, 0));
      s2.luff = (v, o) => o.set(0, S2.luff0 + v * S2.luffH * this.mainH, S2.z);
      s2.chord = (v) => { const w = 1 - this.mainH + v * this.mainH; return S2.foot + ((S2.head ?? 0) - S2.foot) * w; };
      s2.hm = (v) => (1 - this.mainH + v * this.mainH) * S2.luffH; s2.camber = 0.12; s2.twist = MAIN_TWIST; s2.d = this.mainMesh.d; s2.mz = S2.z; }
    if (RG.peak) this.mainMesh.rise = (v) => RG.peak * v;   // spritsail: the head runs up to the end of the sprit
    this.mainMesh.mz = mz; this.gaffs = []; this.pram = this.rudderPivot.userData.pram;
    for (const [sm, z, y0, S, br] of [[this.mainMesh, mz, RG.mainLuff0 + RG.mainLuffH, RG, RG.boomR[1]], [this.main2, S2?.z, S2?.luff0 + S2?.luffH, S2, S2?.boomR[1]]]) if (S?.rise) {   // gaff: the spar the head is laced to, a three-cornered topsail over it
      const L = S.topY - y0, ts = mk(8, 10, dacron(L, 0)); sm.d.lace = 1; sm.rise = (v) => S.rise * v;
      ts.luff = (v, o) => o.set(0, y0 + v * L, z); ts.chord = (v) => S.head * 0.96 * (1 - v); ts.rise = (v) => (S.rise + 0.35) * (1 - v); ts.hm = (v) => v * L; ts.camber = 0.06; ts.twist = 0; ts.d = Object.create(this.mainMesh.d, { lace: { value: 0 } });
      this.gaffs.push({ sm, ts, z, y: S.boomY + 5 * br, L: Math.hypot(S.head, S.rise), spar: add(new THREE.CylinderGeometry(br * 0.5, br * 0.8, 1, 12).translate(0, 0.5, 0), M.alu) });
    }
    this.jibMesh = mk(12, 20, dacron(Math.hypot(RG.jdy, RG.jdz), 0));
    this.jibMesh.luff = (v, o) => o.set(0, RG.jy0 + v * RG.jdy, RG.jz0 + v * RG.jdz);
    this.jibMesh.chord = (v) => (RG.jfoot * (1 - v) + RG.jroach * Math.sin(Math.PI * v)) * (1 - this.jibF);   // furling shrinks the chord toward the luff
    this.jibMesh.hm = (v) => v * Math.hypot(RG.jdy, RG.jdz);
    this.jibMesh.camber = 0.12; this.jibMesh.twist = JIB_TWIST; this.jibMesh.d = { ...this.mainMesh.d };
    if (RG.jrise) this.jibMesh.rise = (v) => RG.jrise * (1 - v) * (1 - this.jibF);
    if (RG.stay) {   // cutter staysail: shares the jib's sheet angle / furl state (its area is folded into C.jib)
      const S = RG.stay, L = Math.hypot(S.dy, S.dz), ss = this.staysail = mk(6, 10, dacron(L, 0));
      ss.luff = (v, o) => o.set(0, S.y0 + v * S.dy, S.z0 + v * S.dz);
      ss.chord = (v) => (S.foot * (1 - v) + S.roach * Math.sin(Math.PI * v)) * (1 - this.jibF);
      ss.hm = (v) => v * L; ss.camber = 0.12; ss.twist = JIB_TWIST; ss.d = this.jibMesh.d;
      cable([0, S.y0 - 0.05 * S.dy, S.z0 - 0.05 * S.dz], [0, S.y0 + 1.03 * S.dy, S.z0 + 1.03 * S.dz]);   // inner forestay
    }
    // asymmetric spinnaker (shape and artwork in spinnaker.js) on its bowsprit
    {
      const S = C.spin, [, ty, tz] = S.tack, sm = this.spinMesh = mk(28, 44, spinCloth(C.look, S));
      sm.mesh.visible = false;
      if (S.spritR) add(new THREE.CylinderGeometry(S.spritR, S.spritR * 1.35, S.spritLen, 18).rotateX(-Math.PI / 2), OLD ? M.alu : M.blk, 0, ty - 0.03 * S.chord, tz + S.spritLen / 2);          // bowsprit to the tack
    }
    // reefed foot bunch / flaked sail on the boom: lumpy tube along the boom, scaled by amount of stowed cloth
    {
      const fg = new THREE.CylinderGeometry(0.25, 0.25, RG.flakeLen, 12, 30), fp = fg.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        const x = fp.getX(i), y = fp.getY(i), z = fp.getZ(i), a = Math.atan2(z, x);
        const k = (1 + 0.2 * Math.sin(y * 7.3 + a * 2) + 0.12 * Math.sin(y * 13 + 1.7)) * (0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - (y / (RG.flakeLen / 2)) ** 8)));
        fp.setXYZ(i, x * k, y, z * k);
      }
      fg.rotateX(Math.PI / 2); fg.translate(0, 0, RG.boomOff); fg.computeVertexNormals();
      this.flakeMat = new THREE.MeshStandardMaterial({ color: C.look.sail, roughness: 0.9 });
      this.flakes = [add(fg, this.flakeMat, 0, 0.1, 0, this.boomPivot)];
      if (S2) this.flakes.push(add(fg.clone().translate(0, 0, -RG.boomOff).scale(1, 1, S2.foot * 0.95 / RG.flakeLen).translate(0, 0, S2.boomOff), this.flakeMat, 0, 0.1, 0, this.booms[1]));
    }
    // rolled jib on the forestay
    {
      const A = new THREE.Vector3(0, RG.jy0, RG.jz0), B = new THREE.Vector3(0, RG.jy0 + RG.jdy, RG.jz0 + RG.jdz), d = B.clone().sub(A);
      this.furlLen = d.length();
      this.furl = add(new THREE.CylinderGeometry(1, 1, 1, 8), clothMat, 0, 0, 0);
      this.furl.position.copy(A).add(B).multiplyScalar(0.5); this.furl.quaternion.setFromUnitVectors(Y, d.normalize()); this.furl.visible = false;
    }
    // saildrive leg + 3-blade prop ahead of the rudder
    {
      const [px, py, pz] = C.engine.pos, k = C.engine.k, d = HAN ? -k : k, bronze = std(0xb08d57, 0.35, 0.9);
      add(new THREE.BoxGeometry(0.1 * k, 0.5 * k, 0.3 * k), M.foil, px, py + 0.27 * k, pz + 0.1 * d);
      const pod = new THREE.CylinderGeometry(0.06 * k, 0.04 * k, 0.4 * k, 10); pod.rotateX(Math.PI / 2);
      add(pod, M.foil, px, py, pz + 0.12 * d);
      this.propRot = new THREE.Group(); this.propRot.position.set(px, py, pz - 0.1 * d); G.add(this.propRot);
      for (let i = 0; i < 3; i++) {
        const arm = new THREE.Group(); arm.rotation.z = i * 2 * Math.PI / 3; this.propRot.add(arm);
        const bl = add(new THREE.BoxGeometry(0.08 * k, 0.2 * k, 0.012 * k), bronze, 0, 0.12 * k, 0, arm); bl.rotation.y = 0.6;
      }
      add(new THREE.SphereGeometry(0.04 * k, 8, 6), bronze, 0, 0, 0, this.propRot);
    }
    // exhaust puffs (world-space sprites, a handful)
    {
      let tex = null;
      if (typeof document !== 'undefined') {
        const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d');
        const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 32, 32); tex = new THREE.CanvasTexture(cv);
      }
      this.puffs = Array.from({ length: 8 }, () => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x8a8a8a, transparent: true, opacity: 0, depthWrite: false }));
        s.visible = false; this.scene.add(s);
        return { s, age: 9, life: 1, v: new THREE.Vector3() };
      });
    }
    this._lines = null;
    this._buildTelltales(G);
  }

  // Telltales: flat ribbons (TT_N points) sewn to the cloth. side: +1 starboard (green), -1 port (red), 0 = leech (leeward side).
  _buildTelltales(G) {
    this._tt = [];
    const def = (key, sm, ph, v, u, side) => this._tt.push({ key, sm, ph, v, u, side, lee: 1, ag: 0, col: 0,
      f1: 2.1 + (this._tt.length * 0.37) % 1.3, f2: 3.7 + (this._tt.length * 0.53) % 1.7, f3: 0.9 + (this._tt.length * 0.29) % 0.8,
      sp: 1 + (this._tt.length % 3) * 0.2, o: this._tt.length * 1.9 });
    for (const [v, u] of [[0.25, 0.35], [0.5, 0.25], [0.75, 0.15]]) for (const side of [-1, 1]) def('jib', this.jibMesh, 2.1, v, u, side);
    for (const v of [0.2, 0.4, 0.6, 0.8]) def('main', this.mainMesh, 0, v, 1, 0);
    for (const side of [-1, 1]) def('main', this.mainMesh, 0, 0.4, 0.15, side);
    const n = this._tt.length, vp = TT_N * 2, idx = [];
    for (let i = 0; i < n; i++) for (let k = 0; k < TT_N - 1; k++) { const a = i * vp + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * vp * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * vp * 3), 3));
    g.setIndex(idx);
    this._ttMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
    this._ttMesh.frustumCulled = false; G.add(this._ttMesh);
  }

  // Viewer position in boat-local coordinates (set once per frame from main), used to hide telltales on the far side.
  setViewer(camera) { (this.viewL ||= new THREE.Vector3()).copy(camera.position); this.group.worldToLocal(this.viewL); }

  // running lines between moving points (boat frame): mainsheet, vang, jib sheets
  _stretch(m, ax, ay, az, bx, by, bz) { if (!m) return; m.position.set(ax, ay, az); _tq.set(bx - ax, by - ay, bz - az); const l = _tq.length() || 1e-3; m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(Y, _tq.multiplyScalar(1 / l)); }
  _updateRopes(th, jt, lift) {
    const R = this._ropes, S = C.geo.sheet, RG = C.rig, s = Math.sin(th), c = Math.cos(th), y = RG.boomY - RG.boomR[1] * 1.35 - 0.05, cx = clamp(s * S.at * 0.4, -S.w, S.w), v = 0.24 * RG.mainFoot;
    this.sheetCar.position.x = cx; this._stretch(R.main, cx, S.y + 0.05, S.z, s * S.at, y + lift * S.at, C.mastZ + c * S.at); if (R.main2) { const { at, z, y } = R.main2.userData; this._stretch(R.main2, 0, y, Math.min(z + at, VH.z1 - 0.1), s * at, RG.mast2.boomY + lift * at, z + c * at); } this._stretch(R.vang, 0, RG.mastBase + 0.12, C.mastZ + RG.mastR[1] * 1.4, s * v, y + lift * v, C.mastZ + c * v);
    if (this._runners) for (const m of this._runners) {   // backstays: the windward one is tight, the leeward one is let go and pulled forward to the shrouds, clear of the mainsail
      const sx = m.userData.sx, k = smooth(0.02, 0.08, sx * th), z = RG.stayA + (C.mastZ + RG.sweep + 0.7 - RG.stayA) * k; this._stretch(m, 0, RG.mastTop - 0.2, C.mastZ, sx * RG.stays2, deckAt(RG.stays2, z) + 0.05, z);
    }
    for (const [m, sm, car] of [[R.jib, this.jibMesh, C.geo.jcar], [R.stay, this.staysail, C.geo.jcar2]]) { if (!m) continue; m.visible = sm.mesh.visible && this.jibF < 0.9; if (!m.visible) continue;
      const p = sm.mesh.geometry.attributes.position, i = sm.nu, x = Math.sign(jt || 1) * car[0]; this._stretch(m, x, (car[2] ?? deckAt(x, car[1])) + 0.07, car[1], p.getX(i), p.getY(i), p.getZ(i)); }
  }

  // spinnaker sheet (clew to the quarter), tack line and halyard
  _updateSpinLines() {
    const R = this._ropes, sm = this.spinMesh, S = C.spin, on = sm.mesh.visible, p = sm.mesh.geometry.attributes.position, c = sm.nu, h = p.count - 1 - (c >> 1);
    R.spin.visible = on && Math.abs(p.getX(c)) > 0.1 * S.chord; R.tackL.visible = R.haly.visible = on; if (!on) return;
    const q = edgePt(Math.sign(p.getX(c)) || 1, 0.9, 0.1, 0.12);
    this._stretch(R.spin, q[0], q[1], q[2], p.getX(c), p.getY(c), p.getZ(c));
    this._stretch(R.tackL, S.tack[0], S.tack[1] - 0.03 * S.chord, S.tack[2], p.getX(0), p.getY(0), p.getZ(0));
    this._stretch(R.haly, 0, Math.min(C.rig.mastTop - 0.1, S.head[1] + 0.03 * S.chord), (C.rig.foreZ ?? C.mastZ) - C.rig.mastR[0] * 1.5, p.getX(h), p.getY(h), p.getZ(h));
  }

  // Updates ribbon vertices in place; uses the same cloth formulas as _shapeSail. No allocations.
  _updateTelltales(t, dt, aws) {
    const P = _tp, Q = _tq, pos = this._ttMesh.geometry.attributes.position, col = this._ttMesh.geometry.attributes.color;
    const wk = smooth(0.4, 3, aws);                          // weak wind -> ribbons hang
    const vp = TT_N * 2, seg = TT_LEN / (TT_N - 1), ft = this._ttT = (this._ttT || 0) + dt * (1 + 0.4 * Math.min(aws, 14));   // flutter clock: runs faster in more wind
    this._tt.forEach((tt, i) => {
      const sl = this.sails[tt.key], sm = tt.sm, { alpha, theta, flap, trim } = sl;
      let v = tt.v, u = tt.u, hide;
      if (tt.key === 'main') { const hf = this.mainH; v = (v - (1 - hf)) / hf; hide = hf < 0.06 || v < 0.03; }   // below the reef line: cloth tucked away
      else { u /= Math.max(0.02, 1 - this.jibF); hide = u > 0.95; }                                   // furled past the telltale
      if (hide) { for (let k = 0; k < vp; k++) pos.setXYZ(i * vp + k, 0, 0, 0); return; }
      const s = clamp(alpha / 0.2, -1, 1) * (1 - flap), len = sm.chord(v);
      sm.luff(v, P);
      const d = sm.d, gap = TT_OFF * (1 + 3 * d.flap), tw = sm.twist * d.tw, lift = tt.key === 'main' ? d.lift : 0, th = theta - Math.sign(alpha || 1) * Math.abs(s) * tw * v * v * 0.6, dx = Math.sin(th), dz = Math.cos(th);
      const off = sailOff(u, v, len, d, s, sm.camber, tt.ph);
      P.y += (sm.rise ? sm.rise(v) * u : 0) + lift * len * u * (1 - v);
      // side normal n = (dz, 0, -dx) points to starboard; leeward side flips with the sign of alpha
      if (Math.abs(alpha) > 0.04) tt.lee = alpha > 0 ? -1 : 1;
      const sd = tt.side || tt.lee, isLee = sd === tt.lee;
      // Flow state at this telltale's own height. Twist opens the head, so aloft the angle of attack is smaller:
      // the top windward telltale lifts first (the usual "slightly top-first" set-up). Puffs/lulls make the ones
      // near the edge break intermittently, like the real thing. Leech: the head is most loaded, so it curls first.
      const gust = 0.2 * (Math.sin(t * 0.83 + tt.o) * 0.6 + Math.sin(t * 2.1 + tt.o * 1.3) * 0.4);
      const lt = clamp((Math.abs(alpha) - Math.abs(s) * sm.twist * v * v * 0.6 - 0.17) / 0.14 + gust, -1, 1);
      const deep = smooth(0.7, 1.2, Math.abs(alpha));      // running / deep reach: no attached flow on either side
      const target = !tt.side ? Math.max(clamp(trim + 0.7 * v - 0.4 + gust, 0, 1), flap * 0.6)
        : isLee ? Math.max(lt, 0) : Math.max(-lt, deep * 0.7, flap * 0.5);
      tt.ag += (target - tt.ag) * Math.min(1, dt * 5);
      const ag = tt.ag, nx = sd * dz, nz = -sd * dx;
      let sh = tt.key === 'main' ? SHR.push(P.x + dx * len * u + dz * off, P.z + dz * len * u - dx * off) : 0;   // the ribbon moves with cloth lying on the shrouds
      let px = P.x + dx * len * u + dz * off + nx * gap, py = P.y, pz = P.z + dz * len * u - dx * off + nz * gap;
      // side telltales only show from their own side of the cloth (the sail hides the other one; also stops them poking through)
      // Test against the true cloth normal at the attachment (chord normal tilted by the camber slope), with a small
      // grazing margin in favour of showing, so a telltale never vanishes while you look at its own side.
      // From the other side you see it the way sailors do: a dim shadow through the translucent cloth.
      const cv = this.viewL;
      let shadow = false;
      if (tt.side && cv) {
        const w = Math.pow(u, d.e), dOff = -s * sm.camber * d.depth * len * 4 * (1 - 2 * w) * d.e * w / u * (1 - 0.35 * v);       // d(off)/du
        const tx = dx * len + dz * dOff, tz = dz * len - dx * dOff, tl = Math.hypot(tx, tz) || 1;
        const qx = cv.x - px, qz = cv.z - pz;
        shadow = sd * (qx * tz - qz * tx) / tl < -0.06 * Math.hypot(qx, qz);
      }
      const c = (sd > 0 ? 1 : 0) + (shadow ? 2 : 0);
      if (c !== tt.col || !tt.init) { tt.col = c; tt.init = 1; const k3 = TT_COL[c]; for (let k = 0; k < vp; k++) col.setXYZ(i * vp + k, k3[0], k3[1], k3[2]); col.needsUpdate = true; }
      sm.luff(v - 0.02, Q); const dvdy = -0.02 / ((Q.y - P.y) || -1e-3);
      for (let k = 0; k < TT_N; k++) {
        const kf = k / (TT_N - 1), kk = Math.min(k, TT_N - 2);
        const n1 = Math.sin(ft * tt.f1 + tt.o - kk * 0.9) * 0.6 + Math.sin(ft * tt.f2 + tt.o * 1.7 - kk * 1.3) * 0.4;   // ripples run out to the tip
        const n2 = Math.sin(ft * tt.f3 * 1.7 + tt.o * 0.6 - kk * 1.1);
        const beta = Math.min(2.6, 0.05 + 0.05 * (n1 * 0.5 + 0.5) * kf + ag * (0.7 + 0.5 * kf + 0.4 * n1));
        const stream = 1.5 * n2;                             // flutter direction
        // leech curls to leeward; leeward stalled droops and wanders; windward lifts and spins (or hangs limp when running)
        const bad = !tt.side ? t * 4 * tt.sp + tt.o + kk * 1.1 : isLee || deep > 0.5 ? -1.1 + 1.1 * n2 : t * 8 * tt.sp + tt.o + kk * 0.9;
        const chi = stream * (1 - ag) + bad * ag;
        const sb = Math.sin(beta), cb = Math.cos(beta), cc = Math.cos(chi) * sb, sc = Math.sin(chi) * sb;
        let ddx = dx * cb + nx * cc, ddy = sc + 0.4 * n1 * kf - (1 - wk) * 1.2 - 0.05, ddz = dz * cb + nz * cc;
        ddx *= wk; ddz *= wk;
        const il = 1 / (Math.hypot(ddx, ddy, ddz) || 1);
        ddx *= il; ddy *= il; ddz *= il;
        // ribbon width along cross(d, n)
        let wx = ddy * nz, wy = ddz * nx - ddx * nz, wz = -ddy * nx;
        const wl = TT_W / (Math.hypot(wx, wy, wz) || 1); wx *= wl; wy *= wl; wz *= wl;
        // keep the ribbon on its own side of the curved cloth, sampled at the ribbon point's own height
        // (the ribbon droops, and the luff slants, so the cloth below the attachment sits elsewhere)
        let ox = px, oz = pz;                                // output point (shadow is pressed onto the near face)
        if (k || shadow) {
          const vk = clamp(v + (py - P.y) * dvdy, 0, 1); sm.luff(vk, Q);
          const lk = sm.chord(vk), tk = theta - Math.sign(alpha || 1) * Math.abs(s) * tw * vk * vk * 0.6, ex = Math.sin(tk), ez = Math.cos(tk);
          const uu = ((px - Q.x) * ex + (pz - Q.z) * ez) / lk;
          if (uu > 0 && uu < 1) {
            const rb = (px - Q.x) * ez - (pz - Q.z) * ex;
            const oc = sailOff(uu, vk, lk, d, s, sm.camber, tt.ph);
            if (tt.key === 'main') sh = SHR.push(Q.x + ex * lk * uu + ez * oc, Q.z + ez * lk * uu - ex * oc);
            const push = sd * (oc - rb) + gap;             // > 0: ribbon is inside its clearance
            if (push > 0 && k) { px += sd * ez * push; pz -= sd * ex * push; }
            if (shadow) { const d = oc - sd * 0.5 * gap - (px - Q.x) * ez + (pz - Q.z) * ex; ox = px + ez * d; oz = pz - ex * d; }
          }
        }
        const vi = i * vp + k * 2;
        pos.setXYZ(vi, ox - wx, py - wy, oz - wz + sh); pos.setXYZ(vi + 1, ox + wx, py + wy, oz + wz + sh);
        px += ddx * seg; py += ddy * seg; pz += ddz * seg;
      }
    });
    pos.needsUpdate = true;
  }

  // What the eye sees of the load: a spring behind the apparent wind, so a gust or a sail filling overshoots a little.
  _loadSail(sm, flap, aws, dt) {
    const d = sm.d, k = C.rig.k, want = Math.min(1.4, (aws / 11) ** 2) * (1 - flap), w = 6.5 / Math.sqrt(k), h = Math.min(dt, 0.05);
    d.vx += (w * w * (want - d.x) - 0.7 * w * d.vx) * h; d.x += d.vx * h; d.slow += (want - d.slow) * Math.min(1, h / 4);
    const x = clamp(d.x, 0, 1.3), gust = clamp((d.x - d.slow) * 2.5, 0, 1), hard = clamp(1.1 - this.sheet * 1.5, 0, 1), slack = (1 - smooth(2.5, 6.5, aws)) * (1 - flap);
    d.flap = flap; d.ph += dt * (5 + 0.8 * aws) / Math.sqrt(k); d.flut = clamp(aws / 9, 0, 1.5) * (1 - flap);
    d.depth = 0.55 + 0.45 * Math.min(1, x) + 0.16 * gust; d.e = 0.76 + 0.2 * x + 0.12 * gust;
    d.tw = 1 + 0.8 * gust + 0.25 * Math.max(0, x - 0.6);
    d.lift = 0.05 * this.vangOpen + 0.012 * x + 0.03 * gust + flap * Math.min(1, aws / 8) * 0.012 * Math.sin(d.ph * 0.6);
    const u = sm.mesh.material.userData.sail;
    u.uCr.value.set(clamp((0.2 + 0.8 * hard) * x * (1 + 0.6 * gust), 0, 1.5), clamp((1 - hard) * 0.8 + 0.5 * slack, 0, 1), slack, sm.hm(0));
    u.uFl.value.set(flap, d.ph);
  }

  _shapeSail(sm, theta, alpha, flap, t, phase) {
    const pos = sm.mesh.geometry.attributes.position, uv = sm.mesh.geometry.attributes.uv, sl = sm.mesh.geometry.attributes.sl, { nu, nv } = sm;
    const s = clamp(alpha / 0.2, -1, 1) * (1 - flap);       // camber sign/amount (side opposite to the wind)
    const P = _sp, d = sm.d, tw = sm.twist * (d ? d.tw : 1), lift = sm.mz === undefined ? 0 : d.lift;
    for (let j = 0; j <= nv; j++) {
      const v = j / nv; sm.luff(v, P);
      const len = sm.chord(v), th = theta - Math.sign(alpha || 1) * Math.abs(s) * tw * v * v * 0.6;
      const dx = Math.sin(th), dz = Math.cos(th), hm = sm.hm(v);
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const off = d ? sailOff(u, v, len, d, s, sm.camber, phase)
          : -s * sm.camber * len * 4 * u * (1 - u) * (1 - 0.35 * v) + flap * len * 0.16 * Math.pow(u, 1.4) *
            (Math.sin(t * 13 + phase + u * 7 - v * 3) * 0.6 + Math.sin(t * 21 + phase * 1.7 - u * 4 + v * 6) * 0.4);
        uv.setXY(j * (nu + 1) + i, len * u, hm); sl.setX(j * (nu + 1) + i, len);
        const x = P.x + dx * len * u + dz * off, z = P.z + dz * len * u - dx * off;
        pos.setXYZ(j * (nu + 1) + i, x, P.y + (sm.rise ? sm.rise(v) * u : 0) + lift * len * u * (1 - v), sm.mz !== undefined && i ? z + SHR.push(x, z, sm.mz) : z);
      }
    }
    pos.needsUpdate = uv.needsUpdate = sl.needsUpdate = true; fastNormals(sm.mesh.geometry);
  }

  _updatePuffs(dt) {
    if (!C.engine.exh) return;
    const e = this.eng, w = this._wind;
    this._puffAcc += (e.running ? 3 + 6 * Math.abs(e.thr) : 0) * dt;
    for (const p of this.puffs) {
      if (p.age >= p.life) {
        if (this._puffAcc < 1) { p.s.visible = false; continue; }
        this._puffAcc -= 1; p.age = 0; p.life = 1 + Math.random() * 0.8;
        p.s.position.set((Math.random() - 0.5) * 0.1, C.engine.exh[0], C.engine.exh[1]).applyQuaternion(this.group.quaternion).add(this.group.position);
        const tw = w ? w.sample(p.s.position.x, p.s.position.z, _t) : _t.set(0, 0, 0);
        p.v.set(tw.x * 0.6, 0.5, tw.z * 0.6); p.s.visible = true;
      }
      p.age += dt; const k = p.age / p.life;
      p.s.position.addScaledVector(p.v, dt); p.s.scale.setScalar((0.2 + 0.7 * k) * C.rig.puffK); p.s.material.opacity = 0.22 * (1 - k) * Math.min(1, k * 8);
    }
  }

  _updateVisuals(t, dt) {
    const m = this.sails.main, j = this.sails.jib;
    for (const s of [m, j]) {
      // luffing: tiny angle of attack while the boom is free
      const target = 1 - smooth(0.03, 0.2, Math.abs(s.alpha));
      s.flap += (target - s.flap) * Math.min(1, dt * 6);
    }
    { const s = this.sails.spin; s.flap += ((1 - s.e) - s.flap) * Math.min(1, dt * 6); }
    // trim: -1 too eased/luffing, 0 optimum (~10 deg AoA), +1 oversheeted/stalled (stall = C.sailStall)
    for (const s of [m, j]) s.trim += (clamp((Math.abs(s.alpha) - 0.17) / 0.14, -1, 1) - s.trim) * Math.min(1, dt * 4);
    this.telemetry.mainTrim = m.trim; this.telemetry.jibTrim = j.trim;
    const aw = this._awLocal, aws = aw ? Math.hypot(aw.x, aw.z) : 0;
    this._loadSail(this.mainMesh, m.flap, aws, dt); this._loadSail(this.jibMesh, j.flap, aws, dt);
    const follow = (sm, lead) => { const u = sm.mesh.material.userData.sail, f = lead.mesh.material.userData.sail; u.uCr.value.copy(f.uCr.value).setW(0); u.uFl.value.copy(f.uFl.value); };   // same creases and flutter
    if (this.staysail) follow(this.staysail, this.jibMesh);
    for (const b of this.booms) { b.rotation.order = 'YXZ'; b.rotation.set(-this.mainMesh.d.lift, m.theta, 0); }
    for (const w of this.wheels) if (w.userData.tiller) w.rotation.y = this.rudderAngle; else w.rotation.z = -7 * this.rudderAngle;   // helm wheel(s), clockwise (seen from aft) for starboard rudder
    if (this.keelPivot) this.keelPivot.rotation.z = this.cant;
    if (this.boards) for (const b of this.boards) b.position.y = -clamp(-2 * b.parent.userData.sx * this.cant / C.cant.max, 0, 1) * (C.geo.boards.up - 0.25);   // the leeward one goes down as the keel goes out to windward
    for (const r of this.rudders) r.rotation.y = this.rudderAngle;   // +rudder = turn to starboard: the trailing edge swings to starboard, the end of a tiller to port
    this.mainMesh.mesh.visible = this.mainH > 0.06;
    if (this.mainMesh.mesh.visible) this._shapeSail(this.mainMesh, m.theta, m.alpha, m.flap, t, 0);
    if (this.main2) { const s2 = this.main2; if (s2.mesh.visible = this.mainH > 0.06) { this._shapeSail(s2, m.theta, m.alpha, m.flap, t, 1.1); follow(s2, this.mainMesh); } }
    for (const { sm, ts, spar, z, y, L } of this.gaffs) {
      const p = sm.mesh.geometry.attributes.position, a = sm.nv * (sm.nu + 1), b = a + sm.nu;
      if (sm.mesh.visible) this._stretch(spar, p.getX(a), p.getY(a), p.getZ(a), p.getX(b), p.getY(b), p.getZ(b)); else this._stretch(spar, 0, y, z, Math.sin(m.theta) * L, y, z + Math.cos(m.theta) * L);   // lowered: lies on the boom
      if (ts.mesh.visible = this.mainFrac > 0.99) { this._shapeSail(ts, Math.atan2(p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a)), m.alpha, m.flap, t, 4.4); follow(ts, this.mainMesh); }   // topsails come in with the first reef
    }
    this.jibMesh.mesh.visible = this.jibF < 0.97;
    if (this.jibMesh.mesh.visible) this._shapeSail(this.jibMesh, j.theta, j.alpha, j.flap, t, 2.1);
    if (this.staysail) { this.staysail.mesh.visible = this.jibF < 0.97; if (this.staysail.mesh.visible) this._shapeSail(this.staysail, j.theta, j.alpha, j.flap, t, 3.2); }
    this._updateRopes(m.theta, j.theta, this.mainMesh.d.lift);
    this.spinMesh.mesh.visible = this.spinF > 0.02;
    if (this.spinMesh.mesh.visible) { const s = this.sails.spin; const g = this.spinMesh.mesh.geometry; shapeSpin(g, this.spinMesh.nu, this.spinMesh.nv, C.spin, s.theta, s.alpha, j.theta * (1 - this.jibF), s.flap, this.spinF, t); fastNormals(g); }
    this._updateSpinLines();
    // stowed main on the boom, rolled jib on the forestay, prop, exhaust
    { const b = 1 - this.mainFrac, fk = C.rig.flakeK, rad = (0.04 + 0.22 * b) * fk, k = rad / 0.25;
      for (const f of this.flakes) { f.visible = b > 0.005; f.scale.set(k, k * 0.85, 1); f.position.y = 0.06 * fk + rad * 0.8; }
      if (C.look.canvas) this.flakeMat.color.setHex(C.look.canvas); else this.flakeMat.color.setHex(C.look.sail).lerp(_cover, smooth(2, 3, this.reefM)); }
    if (this.pram) setSprit(this.pram.sprit, this.mainMesh.mesh.geometry.attributes.position, m.theta, -clamp(m.alpha / 0.2, -1, 1), this.mainH);
    this.furl.visible = this.jibF > 0.005 && C.jib.area > 0;
    { const [r0, r1] = C.rig.furlR, r = r0 + (r1 - r0) * this.jibF; this.furl.scale.set(r, this.furlLen, r);
      const sun = this.jibMesh.mesh.material.userData.sail.uSun; if (sun) this.furl.material.color.setHex(C.look.sail).lerp(sun.value, smooth(0.6, 0.97, this.jibF)); }   // rolled up, only the sun strip shows
    this.propRot.rotation.z = this.eng.ang;
    this._updatePuffs(dt);
    this._updateTelltales(t, dt, aws);
    // Windex points into the apparent wind (body frame)
    if (aw) { const a = Math.atan2(aw.x, aw.z); this._wx = (this._wx ?? a) + wrapPi(a - (this._wx ?? a)) * Math.min(1, dt * 8); this.windex.rotation.y = this._wx; }
  }
}
