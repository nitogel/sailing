---
paths:
  - "yacht.js"
  - "optimist.js"
  - "wind.js"
  - "water.js"
  - "fft.js"
  - "anchor.js"
  - "anchorage.js"
  - "forecast.js"
  - "weather.js"
  - "course.js"
  - "race.js"
  - "islands.js"
  - "spinnaker.js"
  - "instruments.js"
  - "tools/physics.html"
---

# Physics: formulas and results

Use these numbers. Do not derive or measure them again unless the code behind them changed.

- Measured 2026-12-23 with the real `yacht.js` in `tools/physics.html?boat=sloop|hanse460|gipsymoth|maiden|australia2|comanche|endeavour|bluenose|optimist` (open it on the dev server; the title says `done` or `FAIL`). It takes about 30 s for the sloop, longer for the bigger boats.
- After changing a constant in `C0` or a boat's own block (`OVER` in `yacht.js`), or `coef`, `_foil`, `_sail`, `_spin`, `_step`: run the page for each boat, update the tables below, and make sure the gybe, wave, gale and capsize checks still say `ok`.
- The constants themselves live in `yacht.js` (`C0` and one block of changes per boat) and are not copied here, except where a result needs them.

## Units and signs

SI and radians in the code, knots and degrees in the HUD and in the tables here. 1 m/s = 1.943844 kn.
Model frame: +X starboard, +Y up, -Z bow. Origin = waterline amidships. Heading 0 = north = -Z, clockwise.
`wind.dir` = where the wind blows TO. TWA and AWA are where it comes FROM: + = starboard. Heel + = to starboard. Leeway + = drifting to starboard. Rudder + = turn to starboard.
Water 1025 kg/m3, air 1.225 kg/m3, g 9.81.

## Forces (per 1/120 s substep, `_step`)

| What | Formula |
|---|---|
| Lift, drag (`coef`) | attached: Cl = slope * a, Cd = cd0 + Cl^2 / (0.85 pi AR). Past `stall` it blends over 0.2 rad into a flat plate: Cl = clPost * sin 2a, Cd = cdPlate * sin^2 a |
| Sail | q = 1/2 * 1.225 * AWS^2 * area. Peak Cl 1.36 at 17.8 deg, so the most a sail gives is 0.221 N per m2 per kn^2 of AWS |
| Wind aloft | set wind * (height above the sea / 10 m)^0.11, taken at the centre of each sail (and of the windage), lower when she heels. The HUD shows the wind at 10 m |
| Own sails | running (AWA 132 to 166 deg) the main takes up to 50 % of the jib's wind when both are on one side, and 20 % of the spinnaker's (143 to 172 deg) |
| Land (`lee.js`) | wind lost = 65 % right behind land of 30 m or more in game height, fading to 1/e over 8 heights. The set wind is what the open sea has |
| Other boats (`sailShadow`) | up to 45 % lost along her apparent wind, fading over 4 mast heights, 0.25 mast + 12 % of the distance wide. 40 m behind a sloop: 25 % less wind |
| On her side | sails give nothing from 80 to 100 deg of heel, and dragging them through the water slows the roll |
| Trim gauge | 0 = 9.7 deg angle of attack, -1 luffing, +1 stalled |
| Boom / jib limit | main 5 + 85 * sheet deg (stopped by the shrouds), jib 9 + 45 * sheet deg, or more when it would stall: the crew eases it to 17.8 deg angle of attack, no further than 5 + 85 * sheet and 54 (on a reach a jib tied to its own range stalled and cost up to 0.4 kn). Both + `sailGive` 0.08 deg per Pa * (1 - sheet)^2, at most 20 |
| Running (over 149 deg AWA) | the boom stays out on its side until the wind is 15 deg by the lee, then it gybes. Without that margin it swung across 95 times in 75 s dead downwind |
| Crew eases the jib only | past 0.5 rad (29 deg) of heel, or when sliding sideways. The main moves only with the wind and the player's sheet and vang |
| Keel, rudder (`_foil`) | q = 1/2 * 1025 * flow^2 * area, flow = relative to the water. Rudder range 35 deg, but it stalls at 20.6 |
| Hull drag | (hullFriction + foldDrag) u^2 + waveDrag (u / hullSpeed)^7, all * (1 + heelDragK * heel^2). Friction of hull, keel, rudder and folded prop together: 40 / 69 / 405 u^2 N, a clean hull by the ITTC line has 41 / 70 / 350. **The keel area includes the side of the hull, so its cd0 is only the fin (0.004).** At 0.008 the friction was counted twice |
| Planing (`plane`, Comanche only) | waveDrag (u / hullSpeed)^7 is divided by 1 + plane * (u / hullSpeed)^6: past hull speed it grows only in step with speed |
| Canting keel (`cant`, `_ballast`, Comanche only) | 12 t on a 5.6 m arm, up to 35 deg to windward at 2.8 deg/s, starting at 5 deg of heel and all the way out at 15. Water ballast (6.5 t) and crew go across with it |
| Rudder in the water or not | its depth is taken from the sea **at the rudder**. Until 2026-12-23 it was the sea amidships: on a steep wave a light 30 m hull lost its helm for a second at a time, rounded up and was knocked flat. The other boats' numbers did not change with the fix |
| Buoyancy | per point: 1025 g * area * min(depth, buoyH), straight up |
| Wave slope | acceleration = -g * slope of the water, averaged over the hull (Froude-Krylov), times the wet share of the hull |
| Added resistance in waves | 8.4e-5 * 1025 g * LWL^3 head on, * on^2 * exp(-1.25 (1.6 LWL on / longest wave)^2), on = cosine to the wave; averaged over the directions of the eight waves, pushing the way each runs. Grows with u up to Froude number 0.325. Nothing from astern |
| Water speed at the foils | orbital velocity averaged over the wet hull points |
| Weather helm from heel | helmHeel * sin(heel) * u^2 |
| Yaw damping | (yawDamp + yawDampU u + yawDamp2 |w|) w. yawDampU: slender hull 1/4 rho pi T^2 (LWL/2)^2, long keel 1/2 rho slope area l^2 / 12 |
| Engine | Tmax * throttle * (1 - u / vPitch); astern half the thrust and 0.7 vPitch; prop wash over the rudder only ahead |

Side force at stall, N, u in m/s: keel 1490 u^2 / 1680 u^2 / 7380 u^2 / 16200 u^2, rudder 350 u^2 / 700 u^2 / 2440 u^2 / 3760 u^2 (sloop / Hanse / Comanche / Endeavour).
Yaw moment of the rudder at stall, N m: 1350 u^2 / 4010 u^2 / 27900 u^2 / 51900 u^2. It grows with u^2, so a slow boat has almost no helm.

## The boats

| | sloop | hanse460 | comanche | endeavour | gipsymoth | maiden | australia2 | bluenose |
|---|---|---|---|---|---|---|---|---|
| mass, kg | 4500 | 12600 | 33500 | 143000 | 11400 | 21800 | 21800 | 258000 |
| with added water: sway / heave / surge, t | 8.1 / 7.65 / 4.86 | 22.7 / 21.4 / 13.6 | 50.3 / 201 / 35.5 | 257 / 243 / 154 | 20.5 / 19.4 / 12.3 | 39.2 / 37.1 / 23.5 | 39.2 / 37.1 / 23.5 | 464 / 439 / 279 |
| inertia pitch / yaw / roll, kg m2 | 5.71e4 / 4.20e4 / 1.54e4 | 2.95e5 / 2.19e5 / 7.97e4 | 1.66e7 / 2.80e6 / 1.79e6 | 2.55e7 / 1.83e7 / 2.42e6 | 2.97e5 / 2.09e5 / 5.42e4 | 7.45e5 / 5.42e5 / 1.67e5 | 8.53e5 / 5.93e5 / 1.55e5 | 5.25e7 / 3.73e7 / 8.11e6 |
| COM z (computed at build time), m | 0.71 | 0.56 | 2.73 | 1.50 | 0.47 | 0.83 | 0.24 | 1.46 |
| GM across / along, m | 1.61 / 19.8 | 1.79 / 22.6 | 12.7 / 175 | 3.15 / 43.4 | 1.11 / 28.2 | 2.54 / 32.6 | 1.99 / 29.8 | 3.01 / 59.3 |
| reserve buoyancy, x weight | 2.6 | 1.8 | 7.4 | 2.5 | 2.8 | 3.1 | 2.3 | 2.5 |
| period roll / pitch / heave, s | 3.1 / 1.8 / 2.1 | 3.9 / 2.0 / 2.4 | 4.2 / 3.4 / 2.5 | 4.8 / 4.5 / 3.1 | 4.3 / 2.3 / 2.3 | 3.6 / 2.4 / 2.1 | 3.9 / 2.6 / 2.4 | 6.7 / 4.2 / 3.1 |
| hull speed, kn | 7.2 | 8.8 | 13.3 (planes past it) | 12.6 | 8.3 | 9.5 | 8.9 | 14.2 |
| hull drag at hull speed, N (upright, folded prop) | 1160 | 3640 | 11300 | 29400 | 3010 | 5300 | 4990 | 53100 |
| engine at 25 / 50 / 75 / 100 %, kn | 5.1 / 5.9 / 6.4 / 6.7 | 5.9 / 6.9 / 7.4 / 7.8 | 5.9 / 7.4 / 8.3 / 8.9 | 6.9 / 8.5 / 9.4 / 10.0 | 4.9 / 5.9 / 6.4 / 6.8 | 6.4 / 7.4 / 8.0 / 8.3 | 5.5 / 6.5 / 7.0 / 7.3 | 5.5 / 6.9 / 7.7 / 8.2 |
| engine full astern (-0.6), kn | 4.8 | 5.7 | 5.9 | 6.8 | 4.7 | 6.1 | 5.3 | 5.4 |
| coasting from hull speed to 1 kn | 186 s, 206 m | 311 s, 365 m | 290 s, 407 m | 620 s, 841 m | 282 s, 326 m | 469 s, 561 m | 507 s, 590 m | 776 s, 1093 m |
| full astern from hull speed to a stop | 12 s, 20 m | 20 s, 38 m | 31 s, 83 m | 52 s, 137 m | 29 s, 51 m | 25 s, 52 m | 35 s, 66 m | 94 s, 256 m |
| full circle at 60 % throttle, helm hard over | 18 s, 13 m | 25 s, 22 m | 36 s, 29 m | 57 s, 49 m | 35 s, 21 m | 24 s, 23 m | 27 s, 23 m | 78 s, 57 m |
| tack at 12 kn, s | 8 | 10 | 10 | 22 | 11 | 9 | 10 | 34 |

Tack of the last four: 45 to 45 deg, sheets in; measured that way the sloop takes 6.4 s and Endeavour 20.7. In 6 kn: 20 / 14 / 15 / 66 s, in 20 kn: 9 / 7 / 8 / 25 s. All of them get through the wind.

Righting arm (m) against heel. Below zero she stays upside down.

| heel | 10 | 20 | 30 | 45 | 60 | 75 | 90 | 110 | 130 | 150 |
|---|---|---|---|---|---|---|---|---|---|---|
| sloop | 0.28 | 0.52 | 0.72 | 0.81 | 0.69 | 0.52 | 0.30 | -0.02 | -0.32 | -0.42 |
| hanse460 | 0.31 | 0.58 | 0.80 | 0.86 | 0.76 | 0.60 | 0.40 | 0.09 | -0.22 | -0.40 |
| comanche | 1.72 | 1.82 | 1.81 | 1.65 | 1.36 | 0.96 | 0.50 | -0.16 | -0.80 | -1.31 |
| endeavour | 0.54 | 1.04 | 1.46 | 1.88 | 1.97 | 1.81 | 1.50 | 0.94 | 0.34 | 0.04 |
| gipsymoth | 0.19 | 0.36 | 0.50 | 0.62 | 0.61 | 0.50 | 0.33 | 0.08 | -0.13 | -0.17 |
| maiden | 0.44 | 0.83 | 1.09 | 1.07 | 0.91 | 0.68 | 0.40 | -0.01 | -0.42 | -0.69 |
| australia2 | 0.34 | 0.66 | 0.93 | 1.22 | 1.32 | 1.25 | 1.08 | 0.74 | 0.38 | 0.15 |
| bluenose | 0.52 | 0.97 | 1.32 | 1.47 | 1.19 | 0.77 | 0.30 | -0.36 | -0.94 | -1.02 |

- From 90 deg she is up again in 2.4 / 3.2 / 4.4 s (Comanche 11.7: 47 m of rig), from 150 deg in 37 / 39 / 55 s (Comanche 93). Gipsy Moth / Maiden / Australia II / Bluenose: 2.7 / 3.6 / 2.5 / 5.8 s and 34 / 50 / 26 / 52 s. After 12 s (`turtle`) a steady push of 0.2 beams x weight stands in for the wave that rolls her back.
- 64 kn with full sail lays them down to 88 / 93 / 84 deg and never further, so in play a boat gets knocked flat but does not turn over. The sea has no breaking waves, which is what capsizes a real yacht.
- Turning circles are set by the 35 deg rudder limit and its distance from the keel. Tried and dropped: leaving the sideways added mass out of the centripetal load (circles got tighter, 41 to 34 m for Endeavour).

## Polars

Flat water, steady wind, full sail, the sheet that gives the most speed (tried in steps of 10 %).
Each cell: boat speed kn / heel deg / sheet %. The dead downwind row is rough (Endeavour at TWS 20 has given 10.0 to 10.7).

Sloop:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 3.7 / 4 / 0 | 5.4 / 9 / 0 | 6.2 / 15 / 0 | 6.8 / 23 / 0 |
| 45 | 4.1 / 4 / 0 | 5.8 / 9 / 0 | 6.6 / 16 / 0 | 7.1 / 28 / 0 |
| 52 | 4.3 / 3 / 10 | 6.0 / 9 / 10 | 6.9 / 15 / 10 | 7.5 / 25 / 10 |
| 60 | 4.8 / 4 / 10 | 6.4 / 9 / 10 | 7.1 / 13 / 10 | 7.8 / 21 / 20 |
| 75 | 5.1 / 3 / 20 | 6.6 / 7 / 20 | 7.5 / 11 / 30 | 8.3 / 19 / 30 |
| 90 | 5.1 / 2 / 30 | 6.6 / 4 / 40 | 7.6 / 8 / 40 | 8.5 / 12 / 50 |
| 110 | 4.6 / 1 / 50 | 6.3 / 2 / 60 | 7.3 / 3 / 60 | 8.2 / 5 / 70 |
| 135 | 3.6 / 0 / 100 | 5.5 / 0 / 100 | 6.6 / 2 / 60 | 7.8 / 3 / 70 |
| 150 | 3.1 / 0 / 70 | 4.9 / 0 / 80 | 6.2 / 1 / 80 | 7.5 / 2 / 80 |
| 180 | 2.5 / 0 / 90 | 4.0 / 0 / 90 | 5.3 / 1 / 90 | 6.7 / 2 / 90 |

Hanse 460:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 4.2 / 4 / 0 | 6.1 / 10 / 0 | 7.1 / 16 / 0 | 7.6 / 24 / 0 |
| 45 | 4.8 / 5 / 0 | 6.7 / 11 / 0 | 7.5 / 19 / 0 | 8.0 / 29 / 0 |
| 52 | 5.3 / 5 / 0 | 7.1 / 12 / 0 | 8.0 / 19 / 0 | 8.5 / 26 / 10 |
| 60 | 5.6 / 4 / 10 | 7.5 / 11 / 10 | 8.4 / 19 / 10 | 8.9 / 22 / 20 |
| 75 | 5.9 / 4 / 20 | 7.9 / 9 / 20 | 8.7 / 13 / 20 | 9.5 / 21 / 30 |
| 90 | 5.9 / 3 / 30 | 7.9 / 7 / 30 | 8.8 / 9 / 40 | 9.8 / 14 / 40 |
| 110 | 5.4 / 2 / 40 | 7.6 / 3 / 50 | 8.7 / 4 / 60 | 9.5 / 5 / 70 |
| 135 | 4.1 / 0 / 50 | 6.2 / 1 / 50 | 7.6 / 2 / 60 | 9.1 / 4 / 70 |
| 150 | 3.6 / 0 / 70 | 5.7 / 1 / 70 | 7.1 / 1 / 70 | 8.6 / 4 / 70 |
| 180 | 2.7 / 0 / 70 | 4.3 / 1 / 70 | 5.7 / 2 / 70 | 7.3 / 4 / 70 |

Endeavour:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 5.7 / 5 / 0 | 8.3 / 12 / 0 | 9.7 / 18 / 0 | 10.5 / 23 / 0 |
| 45 | 6.5 / 6 / 0 | 9.2 / 14 / 0 | 10.6 / 21 / 0 | 11.3 / 28 / 0 |
| 52 | 7.4 / 8 / 0 | 10.2 / 17 / 0 | 11.4 / 26 / 0 | 12.1 / 25 / 10 |
| 60 | 8.3 / 9 / 0 | 11.0 / 20 / 0 | 12.0 / 29 / 0 | 12.7 / 30 / 10 |
| 75 | 8.8 / 7 / 10 | 11.7 / 17 / 10 | 13.0 / 27 / 10 | 13.8 / 30 / 20 |
| 90 | 8.7 / 5 / 20 | 11.9 / 13 / 20 | 13.3 / 18 / 20 | 14.6 / 28 / 30 |
| 110 | 8.3 / 3 / 30 | 11.6 / 8 / 30 | 13.3 / 11 / 40 | 15.0 / 14 / 50 |
| 135 | 6.2 / 1 / 60 | 9.0 / 1 / 70 | 11.2 / 2 / 70 | 13.5 / 2 / 100 |
| 150 | 4.7 / 0 / 60 | 7.6 / 1 / 60 | 10.0 / 1 / 70 | 12.5 / 2 / 70 |
| 180 | 3.5 / 0 / 90 | 5.8 / 0 / 90 | 8.0 / 1 / 90 | 10.6 / 2 / 90 |

Comanche:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 6.5 / 4 / 0 | 9.5 / 7 / 0 | 11.2 / 10 / 0 | 12.0 / 12 / 0 |
| 45 | 7.5 / 5 / 0 | 10.6 / 9 / 0 | 12.5 / 12 / 0 | 12.7 / 29 / 0 |
| 52 | 8.6 / 5 / 0 | 12.0 / 10 / 0 | 13.2 / 29 / 0 | 14.6 / 13 / 10 |
| 60 | 9.6 / 6 / 0 | 13.3 / 12 / 0 | 14.6 / 12 / 10 | 15.4 / 12 / 20 |
| 75 | 11.0 / 7 / 0 | 14.7 / 24 / 0 | 16.1 / 11 / 20 | 18.1 / 13 / 30 |
| 90 | 10.9 / 5 / 10 | 15.6 / 11 / 10 | 18.4 / 14 / 20 | 20.0 / 12 / 40 |
| 110 | 10.3 / 3 / 20 | 14.9 / 8 / 20 | 18.2 / 10 / 30 | 23.1 / 13 / 40 |
| 135 | 7.3 / 1 / 50 | 11.5 / 2 / 50 | 14.3 / 2 / 90 | 17.1 / 6 / 40 |
| 150 | 5.3 / 0 / 50 | 8.5 / 1 / 50 | 11.3 / 1 / 60 | 14.9 / 2 / 60 |
| 180 | 3.5 / 0 / 70 | 5.9 / 1 / 70 | 8.1 / 1 / 70 | 11.0 / 2 / 70 |

Gipsy Moth IV:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 3.7 / 4 / 0 | 5.4 / 11 / 0 | 6.4 / 17 / 0 | 6.9 / 27 / 0 |
| 45 | 4.1 / 5 / 0 | 5.9 / 12 / 0 | 6.8 / 20 / 0 | 7.2 / 30 / 0 |
| 52 | 4.3 / 4 / 10 | 6.2 / 10 / 10 | 7.2 / 18 / 10 | 7.7 / 29 / 10 |
| 60 | 4.9 / 5 / 10 | 6.7 / 11 / 10 | 7.5 / 18 / 10 | 8.1 / 30 / 10 |
| 75 | 5.2 / 4 / 20 | 6.9 / 9 / 20 | 7.8 / 13 / 30 | 8.7 / 24 / 30 |
| 90 | 5.2 / 3 / 30 | 6.9 / 6 / 40 | 8.1 / 10 / 40 | 8.9 / 14 / 50 |
| 110 | 4.8 / 1 / 50 | 6.6 / 3 / 60 | 7.8 / 4 / 60 | 8.7 / 6 / 70 |
| 135 | 3.7 / 0 / 100 | 5.5 / 1 / 60 | 6.9 / 2 / 60 | 8.2 / 4 / 70 |
| 150 | 3.2 / 0 / 70 | 5.0 / 0 / 80 | 6.5 / 1 / 80 | 7.9 / 3 / 80 |
| 180 | 2.5 / 0 / 90 | 4.0 / 1 / 90 | 5.3 / 1 / 90 | 6.9 / 2 / 90 |

Maiden:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 4.8 / 3 / 0 | 6.9 / 8 / 0 | 7.9 / 12 / 0 | 8.7 / 18 / 0 |
| 45 | 5.5 / 4 / 0 | 7.5 / 9 / 0 | 8.5 / 14 / 0 | 9.2 / 22 / 0 |
| 52 | 6.1 / 4 / 0 | 8.0 / 10 / 0 | 9.0 / 16 / 0 | 9.6 / 27 / 0 |
| 60 | 6.4 / 4 / 0 | 8.3 / 9 / 10 | 9.3 / 15 / 10 | 10.1 / 25 / 10 |
| 75 | 6.9 / 4 / 10 | 8.6 / 7 / 20 | 9.7 / 12 / 20 | 10.5 / 17 / 30 |
| 90 | 7.0 / 3 / 20 | 8.7 / 6 / 30 | 9.6 / 7 / 40 | 10.9 / 13 / 40 |
| 110 | 6.4 / 1 / 40 | 8.3 / 3 / 50 | 9.4 / 3 / 60 | 10.5 / 5 / 60 |
| 135 | 4.8 / 0 / 70 | 7.1 / 0 / 100 | 8.3 / 1 / 60 | 9.8 / 3 / 60 |
| 150 | 4.0 / 0 / 70 | 6.3 / 0 / 70 | 7.8 / 1 / 70 | 9.4 / 1 / 80 |
| 180 | 3.0 / 0 / 80 | 4.8 / 0 / 80 | 6.4 / 1 / 80 | 8.1 / 2 / 80 |

Australia II:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 5.0 / 4 / 0 | 6.8 / 10 / 0 | 7.7 / 15 / 0 | 8.3 / 22 / 0 |
| 45 | 5.6 / 5 / 0 | 7.3 / 11 / 0 | 8.2 / 18 / 0 | 8.7 / 27 / 0 |
| 52 | 6.2 / 6 / 0 | 7.7 / 12 / 0 | 8.6 / 19 / 0 | 9.1 / 24 / 10 |
| 60 | 6.4 / 5 / 0 | 8.0 / 11 / 10 | 8.9 / 18 / 10 | 9.5 / 29 / 10 |
| 75 | 6.8 / 5 / 10 | 8.3 / 9 / 20 | 9.2 / 14 / 20 | 10.0 / 20 / 30 |
| 90 | 6.9 / 4 / 20 | 8.4 / 7 / 30 | 9.2 / 9 / 40 | 10.3 / 14 / 40 |
| 110 | 6.3 / 2 / 40 | 8.0 / 3 / 50 | 9.0 / 4 / 60 | 9.9 / 5 / 70 |
| 135 | 5.0 / 0 / 70 | 7.0 / 1 / 80 | 8.2 / 0 / 90 | 9.4 / 4 / 60 |
| 150 | 4.1 / 0 / 60 | 6.2 / 0 / 70 | 7.6 / 1 / 70 | 9.0 / 1 / 80 |
| 180 | 3.2 / 0 / 100 | 5.1 / 0 / 100 | 6.6 / 0 / 100 | 8.1 / 1 / 100 |

Bluenose:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 4.3 / 2 / 0 | 6.7 / 5 / 0 | 8.5 / 9 / 0 | 9.9 / 12 / 0 |
| 45 | 4.9 / 3 / 0 | 7.7 / 6 / 0 | 9.7 / 10 / 0 | 11.2 / 14 / 0 |
| 52 | 5.6 / 3 / 0 | 8.8 / 7 / 0 | 10.9 / 12 / 0 | 12.5 / 18 / 0 |
| 60 | 6.0 / 2 / 10 | 9.3 / 6 / 10 | 11.8 / 12 / 0 | 13.4 / 21 / 0 |
| 75 | 6.5 / 2 / 20 | 10.0 / 5 / 20 | 12.2 / 9 / 20 | 14.3 / 16 / 20 |
| 90 | 6.9 / 2 / 20 | 10.1 / 4 / 30 | 12.6 / 7 / 30 | 14.8 / 13 / 30 |
| 110 | 6.4 / 1 / 40 | 10.0 / 3 / 40 | 12.0 / 3 / 50 | 14.3 / 6 / 50 |
| 135 | 4.7 / 0 / 70 | 7.6 / 0 / 80 | 10.3 / 1 / 80 | 12.7 / 1 / 90 |
| 150 | 3.9 / 0 / 70 | 6.4 / 0 / 70 | 8.8 / 0 / 70 | 11.6 / 1 / 70 |
| 180 | 3.2 / 0 / 100 | 5.2 / 0 / 100 | 7.2 / 0 / 100 | 9.9 / 0 / 100 |

Best speed made good to windward, TWA deg / VMG kn:

| | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| sloop | 45 / 2.9 | 42 / 4.1 | 39 / 4.8 | 39 / 5.2 |
| hanse460 | 45 / 3.4 | 42 / 4.7 | 42 / 5.4 | 39 / 5.9 |
| comanche | 48 / 5.3 | 48 / 7.5 | 48 / 8.9 | 42 / 9.5 |
| endeavour | 48 / 4.6 | 45 / 6.5 | 42 / 7.5 | 42 / 8.1 |
| gipsymoth | 45 / 2.9 | 42 / 4.2 | 42 / 4.9 | 39 / 5.3 |
| maiden | 48 / 3.9 | 42 / 5.3 | 42 / 6.1 | 39 / 6.6 |
| australia2 | 45 / 3.9 | 42 / 5.2 | 39 / 5.9 | 39 / 6.4 |
| bluenose | 48 / 3.5 | 48 / 5.5 | 48 / 6.8 | 45 / 7.9 |

With the spinnaker up, boat speed kn at TWS 6 / 10 / 14. It fades in between 65 and 85 deg AWA (Comanche's gennaker: 38 and 55).

| TWA | sloop | hanse460 | comanche | endeavour | gipsymoth | maiden | australia2 | bluenose |
|---|---|---|---|---|---|---|---|---|
| 90 | 4.8 / 6.5 / 7.5 | 5.7 / 7.8 / 8.7 | 10.4 / 15.1 / 17.3 | 8.5 / 11.7 / 13.0 | 5.0 / 6.8 / 8.0 | 6.5 / 8.6 / 9.5 | 6.6 / 8.3 / 9.1 | 6.4 / 10.0 / 12.5 |
| 110 | 4.6 / 6.5 / 8.0 | 5.4 / 7.6 / 9.0 | 10.0 / 14.7 / 18.6 | 8.1 / 11.0 / 13.2 | 4.7 / 6.8 / 8.4 | 6.3 / 8.2 / 9.7 | 6.2 / 7.9 / 9.3 | 6.3 / 10.0 / 11.9 |
| 135 | 4.8 / 6.8 / 7.9 | 5.4 / 7.9 / 9.2 | 8.9 / 13.8 / 18.6 | 6.6 / 10.2 / 13.1 | 5.0 / 7.1 / 8.3 | 5.7 / 8.4 / 10.0 | 5.7 / 8.3 / 9.6 | 5.7 / 9.3 / 12.0 |
| 150 | 4.1 / 6.0 / 7.2 | 4.9 / 7.0 / 8.4 | 7.7 / 11.3 / 13.8 | 6.1 / 9.5 / 11.9 | 4.1 / 6.2 / 7.5 | 5.4 / 7.6 / 9.0 | 5.6 / 7.5 / 8.7 | 4.8 / 7.8 / 10.2 |
| 180 | 3.0 / 4.8 / 6.1 | 3.3 / 5.3 / 6.9 | 4.0 / 6.6 / 9.1 | 3.9 / 6.5 / 8.9 | 3.0 / 4.8 / 6.3 | 3.5 / 5.7 / 7.4 | 3.7 / 5.8 / 7.4 | 3.5 / 5.7 / 7.9 |

Upwind at TWA 50, flat water / in the sea of that wind, kn (added resistance along her track, N):

| TWS, sails | sloop | hanse460 | comanche | endeavour | gipsymoth | maiden | australia2 | bluenose |
|---|---|---|---|---|---|---|---|---|
| 10, full, sheet 10 % | 5.9 / 5.7 (129) | 6.7 / 6.7 (254) | 10.2 / 9.9 (220) | 9.1 / 9.1 (233) | 6.0 / 5.7 (198) | 7.4 / 7.2 (299) | 7.3 / 7.2 (281) | 7.7 / 7.8 (141) |
| 15, full, sheet 10 % | 6.9 / 6.8 (186) | 7.9 / 7.6 (554) | 12.6 / 11.6 (3179) | 11.0 / 10.5 (2780) | 7.2 / 6.8 (416) | 8.8 / 8.4 (823) | 8.4 / 8.3 (614) | 10.1 / 9.6 (3034) |
| 20, full, sheet 20 % | 7.2 / 7.0 (197) | 8.1 / 7.9 (626) | 11.8 / 10.4 (5657) | 10.7 / 10.2 (4563) | 7.4 / 7.1 (462) | 8.9 / 8.6 (972) | 8.6 / 8.4 (702) | 9.9 / 9.2 (6376) |
| 25, one reef, sheet 20 % | 7.4 / 7.3 (200) | 8.4 / 8.2 (648) | 12.2 / 10.8 (6803) | 11.0 / 10.5 (5364) | 7.6 / 7.4 (475) | 9.3 / 9.0 (1019) | 8.9 / 8.7 (728) | 10.2 / 9.3 (8099) |
| 38, two reefs, jib 60 %, sheet 30 % | 6.5 / 6.3 (198) | 7.4 / 6.9 (608) | 11.2 / 6.8 (4259) | 8.9 / 7.6 (3894) | 6.5 / 5.9 (402) | 8.3 / 7.6 (970) | 7.7 / 7.4 (710) | 7.0 / 5.4 (4612) |

Where the wave drag comes from: tank tests of two yacht hulls (Bordogna, TU Delft 2013, fig. 4.7 to 4.10, Fn 0.325, head seas) gave force / (rho g LWL A^2) = 0.205, 0.265, 0.278, 0.184, 0.097 at wave length / LWL = 1.17, 1.32, 1.46, 1.75, 2.05 (mean of both hulls). Fit: 0.28 exp(-(ln(x / 1.42) / 0.36)^2), summed over a Pierson-Moskowitz sea.
Two versions were tried and dropped: damping power of the hull (too strong in waves shorter than the hull: the sloop lost 1.3 kn at 10 kn) and the curve on the eight waves one by one (almost no loss from 10 to 25 kn, they leave gaps in the sea).

Certified speeds (ORC velocity prediction, keelindex.com, read 2026-12-23), kn at TWS 6 / 10 / 14 / 20. Racing sails and crew; the two Firsts are the sloop's size (4.8 t and 3.75 t, LWL 8.7 and 8.8 m) but carry bigger genoas. Compare 110 deg and more with the spinnaker table.

| TWA | First 33.7 | First 31.7 | Hanse 460 |
|---|---|---|---|
| 52 | 4.9 / 6.4 / 7.0 / 7.1 | 4.8 / 6.3 / 6.9 / 7.0 | 6.1 / 7.8 / 8.3 / 8.4 |
| 60 | 5.1 / 6.6 / 7.1 / 7.3 | 5.1 / 6.5 / 7.0 / 7.2 | 6.5 / 8.1 / 8.5 / 8.7 |
| 75 | 5.3 / 6.7 / 7.3 / 7.7 | 5.2 / 6.7 / 7.2 / 7.6 | 6.7 / 8.3 / 8.8 / 9.2 |
| 90 | 5.2 / 6.8 / 7.3 / 7.9 | 5.3 / 6.9 / 7.5 / 7.9 | 6.6 / 8.3 / 9.0 / 9.6 |
| 110 | 5.3 / 7.0 / 7.7 / 8.3 | 5.2 / 6.9 / 7.7 / 8.8 | 6.3 / 8.3 / 9.3 / 10.1 |
| 135 | 4.6 / 6.5 / 7.4 / 8.6 | 4.5 / 6.5 / 7.4 / 8.8 | 5.4 / 7.7 / 8.8 / 10.3 |
| 150 | 3.9 / 5.9 / 7.1 / 8.1 | 3.8 / 5.8 / 7.0 / 8.2 | 4.5 / 6.8 / 8.3 / 9.5 |

Until 2026-12-23 the sloop was about 20 % slow at 6 kn of wind and about 10 % at 10 kn. No such figures were found for Endeavour.
Real Hanse 460, tests: about 7.5 kn in 12 to 14 kn on a flat sea at just under 30 deg AWA (Yachting Monthly, estimated by the tester because the log under-read), just over 7 kn in 16 to 20 kn and high waves (YACHT). Here at 13 kn flat: 6.9 / 7.1 / 7.4 kn at TWA 40 / 42.5 / 45 (AWA 25 to 28).
Real Comanche (Yachting World, VPLP, Sailing Scuttlebutt, Boat International): 31 t, 30.5 x 7.8 m, draft 6.5 to 6.8, keel +-35 deg, main 410 m2, 760 m2 upwind; 27 kn in 26 kn of wind; 618 nm in 24 h (25.75 kn). Here on flat water in 26 kn with one reef: 26.3 / 25.5 / 24.6 kn at TWA 110 / 125 / 135. No polar is published, and her weight split, foil areas, freeboard and engine are estimates.
Gipsy Moth IV, Maiden, Australia II, Bluenose: length, waterline, beam, draft, weight and sail area are published (Wikipedia; National Historic Ships and YACHT for Gipsy Moth; Farr Yacht Design no. 81 and Yachting World for Maiden; the 12 Metre drawing on Wikimedia Commons for Australia II; W. J. Roue's site for Bluenose). **Estimated: hull lines, weight split, foils, freeboard, inertia, damping, anchor gear.** No polar was found for any of them. Not like the originals: Australia II and Bluenose had no engine (Bluenose has the one of Bluenose II, 8 kn here), Bluenose's masts stand upright (real rake about 4 deg) and she sets six sails of eight.
Bluenose's centre of mass (`com` y) is -1.5 so that she comes up from 90 deg; higher and the arm there is negative.
Hanse 460: waterline 13.05 m, 12.6 t, main 64 m2 and jib about 50 m2 are the builder's figures. Hull lines, keel, rudder and rig follow the builder's profile drawing, the outline from above the deck plan; the hull's volume and stability come out as before (GM 1.79 m).

## Optimist (`optimist.js`)

Measured 2026-12-23 with `tools/physics.html?boat=optimist` (her gale is 25 kn, not 38; her wave check is the 10 kn row, longer seas she rides like a cork; no jib, no spinnaker).

| | |
|---|---|
| mass, kg | 95: hull 35, rig and foils 10 (estimate), a child of 45 kg in wet clothes and gear |
| with added water: sway / heave / surge, kg | 143 / 124 / 105 |
| inertia pitch / yaw / roll, kg m2 | 238 / 82.5 / 61.2 |
| COM z, m | 0.26 |
| GM across / along, m | 0.88 / 5.1 |
| reserve buoyancy, x weight | 6.3 |
| period roll / pitch / heave, s | 2.2 / 2.3 / 0.8 |
| hull speed, kn | 3.4 (planes past it) |
| paddle at 25 / 50 / 75 / 100 %, astern, kn | 1.4 / 1.7 / 1.9 / 2.0, 1.3 |
| coasting from hull speed to 1 kn | 17 s, 15 m |
| full astern from hull speed to a stop | 9 s, 6 m |
| full circle paddling, helm hard over | 22 s, 5 m |

Righting arm (m) at 10 / 20 / 30 / 45 / 60 / 75 / 90 / 110 / 130 / 150 deg: 0.15 / 0.11 / 0.03 / -0.10 / -0.22 / -0.32 / -0.40 / -0.47 / -0.48 / -0.43, with the sailor amidships. Hiking out adds 38 kg m (`cant.side`), 0.4 m of arm: all in by 9 deg of heel, across in about a second.

Speed kn / heel deg / best sheet %, flat water:

| TWA | TWS 6 | TWS 10 | TWS 14 | TWS 20 |
|---|---|---|---|---|
| 40 | 1.3 / 2 / 10 | 2.0 / 3 / 10 | 2.5 / 4 / 10 | 3.2 / 7 / 0 |
| 45 | 1.6 / 2 / 10 | 2.4 / 3 / 10 | 3.1 / 5 / 10 | 3.9 / 8 / 10 |
| 52 | 1.8 / 2 / 10 | 2.6 / 3 / 10 | 3.3 / 4 / 20 | 4.4 / 7 / 10 |
| 60 | 2.1 / 2 / 20 | 3.0 / 3 / 20 | 3.9 / 4 / 20 | 5.3 / 8 / 20 |
| 75 | 2.3 / 2 / 30 | 3.2 / 3 / 30 | 4.1 / 4 / 40 | 5.7 / 5 / 40 |
| 90 | 2.3 / 1 / 50 | 3.4 / 2 / 50 | 4.6 / 3 / 50 | 6.6 / 5 / 50 |
| 110 | 2.3 / 1 / 70 | 3.4 / 2 / 70 | 4.5 / 2 / 70 | 6.5 / 3 / 70 |
| 135 | 2.1 / 0 / 100 | 3.1 / 1 / 70 | 4.1 / 1 / 70 | 5.7 / 2 / 70 |
| 150 | 2.0 / 0 / 80 | 3.0 / 0 / 80 | 3.9 / 0 / 80 | 5.4 / 1 / 80 |
| 180 | 1.8 / 0 / 100 | 2.8 / 0 / 100 | 3.7 / 0 / 100 | 5.1 / 1 / 100 |

- Best to windward at 48 deg: VMG 1.2 / 1.7 / 2.2 / 2.8 kn. Upwind at TWA 50, flat / in waves: 10 kn 2.6 / 2.1, 15 kn 3.5 / 3.3, 20 kn 4.0 / 4.0, 25 kn one reef 4.2 / 4.2.
- Real ones, good young racers with GPS (Sports 2024, 9, 18; read through a summary, check before quoting), VMG upwind / running at 5 to 8 kn of wind 1.6 / 3.1, at 8 to 12 kn 1.6 / 3.4, at 12 to 15 kn 1.9 / 4.0. Downwind in light air she is about 1 kn slow here: they pump and heel to windward, which the steady sail force has no terms for.
- Capsizing, 90 s in gusts at TWA 50: full sail and sheet at 10 % she goes over from 18 kn of wind, one reef and sheet at 30 % not even in 30. On a beam reach at 50 % sheet she stands 26 kn and goes over in 30.
- Over she stays (`recover` 0.45: she counts as up only under 26 deg) until the sailor on the daggerboard has pushed for a while (`right` 0.65 beams x weight, after `turtle` 8 s): 19 s from 90 and from 150 deg. The capsize check allows her 30 s where a yacht gets 5.
- **Keep `addedMass` y at 0.3.** 4 is right for a flat bottom, but the step has no terms that couple heave and surge, and with 4 she nearly stood still upwind in a small chop.
- Sizes: 2018 class rules (hull, spars, sail, foils) and their drawing; beam, hull weight and sailor: Wikipedia. Estimated: transom widths, flare, everything inside, drag, damping, paddle.
- Anchor: 1.2 N/m of line and chain, 300 N in sand, grip 62 / 91 / 100 % at 3:1 / 5:1 / 7:1.

## Wind and sea

- Gusts +-30 % at most (sd 12 %, 9 s), shifts +-9.7 deg (sd 3.4 deg, 40 s), over the water +-8 % and +-1.7 deg. A squall adds up to 60 % and 15 deg. The player can set 0 to 33 m/s (64 kn).
- The sea follows the set wind, not the gusts, and is nearly there after 30 to 40 s.
- Behind land the waves are lower (`lee.js`): height = the root of the share of the full sea's energy that the open water upwind can raise (JONSWAP, Hs = 0.0016 U sqrt(X / g), X = 10 x the game distance), averaged over a fan of +-40 deg about the wind. At 14 kn from SW: start 0.8 of the open sea's height, Brac channel 0.4, Hvar channel 0.15, anchoring bay 0.1.
- Those lower waves are also short (`shelter` in `lee.js`): with r of the height the peak is r^1.32 of the length (JONSWAP: length ~ fetch^0.66). At 24 kn, Hs / longest waves left: open sea 2.9 m / 124 m, r 0.4 1.2 / 41, r 0.15 0.44 / 9, r 0.06 0.2 / 5. Until 2026-12-23 all eight waves shrank alike, so 24 kn behind land was a 124 m swell 0.4 m high: it looked like glass.
- Upwind in that chop against the old flattened swell (TWA 50, gusts, r 0.6 to 0.06): Optimist up to 0.5 kn slower at 10 kn of wind (2.0, as in the open sea) and 0.2 at 20 to 25; sloop within 0.2 kn at 10 to 38 kn, heel peaks up to 5 deg higher at 38; Comanche no slower than in the open sea. None went off course or over. The open sea (r = 1) is unchanged.
- `lee.js` works on a 40 m grid, one sweep takes 2 to 3 ms and runs only while the wind changes. No measurable cost per frame (8.4 ms against 8.5 before).
- Eight Gerstner waves. Per wave: omega^2 = g k, phase speed = g / omega, orbital speed = A * omega, slope = A * k. The FFT ripples are drawn only; the boat does not feel them.

| Wind kn | Bft | Hs m | longest wave m | its period s | its speed kn | orbital speed, rms / all waves in step m/s |
|---|---|---|---|---|---|---|
| 5 | 2.0 | 0.2 | 6 | 1.9 | 6 | 0.2 / 0.8 |
| 10 | 3.2 | 0.7 | 22 | 3.8 | 11 | 0.3 / 1.3 |
| 15 | 4.2 | 1.2 | 50 | 5.6 | 17 | 0.4 / 1.3 |
| 20 | 5.1 | 2.1 | 88 | 7.5 | 23 | 0.5 / 1.7 |
| 25 | 6.0 | 3.0 | 138 | 9.4 | 29 | 0.6 / 1.9 |
| 30 | 7.0 | 4.0 | 150 (cap) | 9.8 | 30 | 0.7 / 2.3 |
| 38 | 8.1 | 5.6 | 150 (cap) | 9.8 | 30 | 1.0 / 3.3 |
| 45 | 9.0 | 7.1 | 150 (cap) | 9.8 | 30 | 1.3 / 4.2 |
| 64 | 11.5 | 13.0 | 150 (cap) | 9.8 | 30 | 2.4 / 7.6 |

## Handling in a gale (38 kn, full sea, gusts, holding TWA 50)

- **Keep the wave slope force.** Until 2026-12-23 the hull was dragged by the orbital flow but not pushed by the slope that causes it. The flow over the rudder then swung by the whole orbital speed, and the sloop rounded up, stalled and was knocked down in a loop, reefed or not.
- Sloop: with the sheets at 20 to 30 % she holds course and bears away in 3 s. At 15 % under full sail she is off course 10 % of the time; hard in she is overpowered, which is meant to be so.
- Hanse: holds course from 15 % sheet up. Full sail at 15 % bears away in 19 s, at 20 % in 14 s, at 30 % in 6 s.
- Endeavour: holds course, but under full sail with the sheets at 15 to 30 % she will not bear away. **Put the helm over and let the sheets out to 70 %: she turns in 10 s, under any sail plan** (sloop 3 s, Hanse 4 s). Two reefs and 40 % of the jib rolled: 24 s at 30 % sheet.
- Comanche (two reefs, 40 % of the jib rolled): holds course at 20 and 30 % sheet. **She has to be eased to bear away**: with the sheets left at 30 % she reaches 20 kn, broaches at about 90 deg and comes back up, eased to 70 % she turns in 5 to 17 s, now and then 30 (her gale check eases, the others' does not). At 50 % sheet she loses way close-hauled and can end up head to wind or on her side.
- Gipsy Moth / Maiden / Australia II / Bluenose hold course and bear away in 5.3 / 4.2 / 6.0 / 20 s with two reefs, 40 % of the jib rolled and the sheets left at 30 %.
- Sheets already at 70 % while close-hauled: the sails flap, she slows to half speed and answers late (Endeavour 11 to 20 s).
- Tried and dropped: a jib that always opens as far as the main. It flapped upwind in a gale and cost 1 to 2 kn at 30 % sheet.
- The HUD says so: `LET THE SHEET OUT (S) TO TURN AWAY` when the helm is hard away from the wind, heel over 20 deg and sheet under 70 %. Otherwise `EASE (S) / REEF (1)`.
- Tried and not worth it: stopping the rudder at its stall angle, less helm from heel, and no jib dumping. None of them restored control.
- `reset()` leaves the sail sides unknown and `_sail` picks the leeward one. Before that a boat put down close-hauled could sail on with the jib backed, 1.4 kn slow. A normal tack brings the jib over by itself in 7 to 15 s.
- Speed in the telemetry is over the ground, so it swings with the waves: about +-1.7 kn at 15 kn of wind for the sloop.

## Anchor (`anchorage.js`)

Chain weight in water w, scope = chain length L / height h of the bow roller above the seabed. The chain starts to lift off the anchor at H = w (L^2 - h^2) / (2 h).

| | w N/m | full grip in sand N | grip at 3:1 / 5:1 / 7:1, h = 6 m | chain lifts at 3:1 / 5:1 / 7:1 N |
|---|---|---|---|---|
| sloop | 12 | 6000 | 59 / 84 / 99 % | 288 / 864 / 1728 |
| hanse460 | 20 | 12000 | 58 / 83 / 98 % | 480 / 1440 / 2880 |
| comanche | 45 | 40000 | 57 / 82 / 95 % | 1080 / 3240 / 6480 |
| endeavour | 110 | 90000 | 57 / 82 / 96 % | 2640 / 7920 / 15840 |
| gipsymoth | 17 | 10000 | 58 / 83 / 98 % | 408 / 1224 / 2448 |
| maiden | 28 | 19000 | 58 / 83 / 97 % | 672 / 2016 / 4032 |
| australia2 | 20 | 16000 | 57 / 82 / 96 % | 480 / 1440 / 2880 |
| bluenose | 195 | 160000 | 57 / 82 / 96 % | 4680 / 14040 / 28080 |

Grip for a fully buried anchor; rock holds 25 % of that, an anchor just dropped 10 %. It buries over 10 m of slow dragging.

## Clock, weather, course

- A game day is 48 real minutes: 1 real minute = 30 game minutes. The sun is always the one of 21 June at Hvar (up 05:20 to 20:32).
- Weather spells last 10 minutes. Over time: fair 71 %, fog 9 %, rain 6 %, squall 6 %, haze 6 %, storm 2 %.
- Coast 1:10, heights 1:4.5. One degree of longitude = 8119 m, of latitude = 11110 m in the game.
- Race course at full scale: line 175 m wide, 150 m downwind of the boat, windward mark 800 m above it, gate 60 m wide 50 m below it. Scaled to 0.75, 0.55 or 0.4 where the land leaves no room.
