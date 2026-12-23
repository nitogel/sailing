# Sailing Yacht Simulator — Spec

Plain ES modules, no build step. three.js r170 via importmap (in index.html):

```html
<script type="importmap">
{ "imports": {
  "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
  "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
}}
</script>
```

Served with `python3 -m http.server 8000`. Units: SI (meters, seconds, kg, radians).
World axes: Y up. Compass heading 0 = north = -Z, increasing clockwise (east = +X).
`headingToDir(h) = new Vector3(Math.sin(h), 0, -Math.cos(h))`.

## Files & owners

| File | Exports |
|---|---|
| `index.html` | importmap, `<canvas>`-less body (renderer appends), HUD markup, loads `mobile.js` (HUD layout on every size), which alone imports `main.js`: two importers of a module that waits for `map.bin` break Safari |
| `water.js` | `createOcean(scene, renderer)` |
| `atmo.js` | `createShadows({...})`, `haze`, `HAZE_GLSL`, `SHADOW_GLSL`: haze and the two sun shadow maps, shared by every material |
| `map.js` | `mapHeight(x, z)`, `PLACES`, `MAP`: real coast at 1:10 from `map.bin`; runs in node. Import it only from `islands.js` (it waits for the file) |
| `islands.js` | `groundHeight(x, z)`, `createIslands(scene, mobile)`: land tiles in four grid steps around the camera, woods, coastal towns, foam, grounding |
| `town.js` | `createTown({group, groundHeight, mobile, keepOff})` → `{night(k), lamps, stone, pave, blocks}`: harbour town, facades drawn from a texture array with relief, merged into a few meshes |
| `post.js` | `createPost(renderer)`: HDR target, bloom, sun shafts, ACES + grade (desktop only) |
| `clouds.js` | volumetric clouds, accumulated over frames |
| `forecast.js` | weather schedule: pure function of shared time, `weatherAt(ms)`, `squallAt(x, z, ms, dir, amount)`, `strikeAt(ms)`; no network messages; runs in node |
| `weather.js` | `createWeather({...})`: rain, squall curtains, lightning, thunder, and the numbers for light, haze, clouds and sea. `?weather=` holds a state on localhost |
| `harbour.js`, `harbourpaths.js` | `createHarbour({...})`: moored boats, walkers, gulls, small boats, all from shared time; paths and `giveWay()` (local) run in node |
| `optimist.js` | the Optimist: `OPTIMIST` (numbers), `PRAM` (hull lines), `buildPram()`, `sailArt()`, `setSprit()`, `setHands()`, `SEAT`. Imports only three.js |
| `crew.js`, `crewbody.js`, `crewpose.js` | `createCrew(yacht, {...})`: one skinned mesh for everybody aboard; `crewStatic(spec)` for other players' boats; two-bone IK and steps run in node |
| `camera.js` | `createCameraRig({...})`: views, handheld motion, lens drops, photo mode. `rig.frozen` pauses the world (offline only) |
| `resume.js` | reads what the browser remembers of the boat (`boat.last`, written by `saveBoat` in main.js): place, trim, lines, anchor, wind. Pure, `resume.test.mjs` |
| `movie.js` | movie mode: the list of shots, when it starts (`IDLE` seconds without input) and cuts. Pure, `movie.test.mjs` |
| `soundbake.js` | pure: `bake(emit)` synthesises every loop (`LOOPS`, all at -20 dB) and one-shot (`SHOTS`, in variants) once at load, in a worker. `soundbake.test.mjs` |
| `sounds/` | recordings (CC0, credits in its README) that `audio.js` lays over the baked sounds of the same name: hull, slams, sea, rain, halyards, engine, flapping sails, the gas horn, dolphins' splashes (`CLIPS`). A file that does not load leaves the baked sound. Cut by hand with `tools/clips.mjs` from the originals in `tools/recordings/` (not in git); same loudness as the baked ones |
| `audio.js` | the mixing desk, one `AudioContext`: `loop(name, kind, {at})` → setter, `shot(name, kind, {gain, pos})`, `point()`, `duck()`, `setSpace()`, `setMuted(kind)`, `hush()`. The camera is the listener. Everything but radio, VHF and voice chat plays through it |
| `watersound.js`, `windsound.js`, `enginesound.js`, `horn.js`, `ambience.js` | what plays when: hull and sea; wind and sails; diesel; horns; shore, insects, gulls, marina, other boats. Levels are in each file's `TUNE` |
| `rigsound.js` | `createRigSound(hull)`: rigging and hull noises, synthesised as they happen |
| `course.js` | pure: `layoutCourse(...)` (also run by the server), `signals(state, cd, ocs, last)` = flags on the committee boat, `segSeg(...)` = distance between two hulls. `course.test.mjs` |
| `committee.js` | `createCommittee({mobile})` → `{group, beam, bow, stern, board(), update()}`: the committee boat. Her origin is the signal mast, where the start line ends. `race.js` moves her and makes her solid |
| `wind.js` | `class Wind` |
| `lee.js` | `createLee(height?)`, `sailShadow(boats, x, z)`: what land and other sails do to wind and waves (pure, `lee.test.mjs`) |
| `yacht.js` | `class Yacht` |
| `main.js` | glue: renderer, sky, lights, camera, input, HUD, loop |

## water.js

```js
export function createOcean(scene, renderer) -> {
  mesh,                         // THREE.Mesh added to scene
  setWind(speed, dirRad),       // m/s + compass heading wind blows TOWARD; rescales wave amplitude/wavelength/direction smoothly (lerp over a few seconds in update)
  update(t, camera),            // t = elapsed seconds; recenters mesh under camera (snap to grid step to avoid swimming), updates uniforms
  getHeight(x, z, t) -> number, // world Y of surface at world (x,z), MUST match the vertex shader displacement
  getNormal(x, z, t) -> Vector3,
  getVelocity(x, z, t) -> Vector3 // orbital water particle velocity at surface (for drag)
}
```

- Sum of ~8 Gerstner waves (directional spread around wind dir, wavelengths ~4..60 m, steepness tuned so no loops).
  Dispersion `w = sqrt(g*k)`. Amplitudes scale with wind (Pierson–Moskowitz-ish: significant height ~0.022*U^2, clamp).
- Vertex shader displaces a large high-res plane (e.g. 2000 m, LOD via denser center or just 512x512 segments).
- `getHeight` must invert the horizontal Gerstner displacement: do 3–4 fixed-point iterations to find source point p such that p + D_xz(p) = (x,z), then return D_y(p).
- Fragment: fresnel reflection of sky colour, deep/shallow water colour, sun specular, subsurface tint on wave crests, foam on steep crests (Jacobian / height based), distance fog to horizon blend.
- Use `scene.fog` colour if present. Sun direction uniform (export or accept via `ocean.mesh.material.uniforms.sunDir`).

## wind.js

```js
export class Wind {
  constructor({ speed = 7, dir = Math.PI*0.25 })  // dir = compass heading wind blows TOWARD (rad)
  update(dt)                       // evolves gusts (OU/noise, ±30%) and slow direction shifts (±10°)
  sample(x, z) -> Vector3          // true wind velocity (m/s, Y=0) at position, includes spatial gust variation
  speed, dir                       // current mean values (getters fine)
  setBase(speed, dir)              // user controls
}
```

## yacht.js

```js
export class Yacht {
  constructor(scene, ocean)        // builds procedural ~10 m sloop: hull (lathe/extrude, white), deck, keel, rudder, mast ~14 m, boom, mainsail + jib (cloth-like curved meshes), adds to scene
  group                            // THREE.Group, world transform of boat
  update(dt, t, wind, controls)    // controls = { rudder: -1..1 (+ = turn starboard/right), sheet: 0..1 (0 = sheeted in tight, 1 = fully eased) }
  telemetry -> { speed, heading, heel, pitch, aws, awa, tws, twa, vmg, sailAngle, leeway }  // m/s, rad
}
```

Physics (rigid body, semi-implicit Euler, substep to dt<=1/120):
- State: position, quaternion, linear vel, angular vel. Mass ~4500 kg, inertia tensor from box approx.
- **Buoyancy**: ~24 hull sample points (two rows along length, plus keel bulb ballast low). Each point: submerged depth d = ocean.getHeight(x,z,t) - y; force = rho*g*V_i*clamp(d/h,0,1) up, applied at point → natural heave/pitch/roll on waves. Plus damping relative to `ocean.getVelocity`.
- **Waves push sideways too**: the slope of the water, averaged over the hull, accelerates the boat as it does the water (`-g * slope`), and keel and rudder see the hull-averaged orbital velocity. Without the first the helm goes dead in a gale.
- **Waves cost speed**: added resistance from towing-tank measurements on yacht hulls, summed over a Pierson-Moskowitz sea; nothing from seas astern.
- **Planing** (Comanche, `C.plane`): above hull speed the wave drag stops climbing with the 7th power and grows only in step with speed.
- **Canting keel** (Comanche, `C.cant`, `_ballast`): with heel the bulb swings up to 35 deg to windward at 2.8 deg/s and takes the water ballast and crew along; it swings back when she tacks.
- **Wind grows with height** (`(y / 10 m)^0.11`): each sail gets the wind at its own centre of effort, the set wind is the one at 10 m.
- **Shelter** (`lee.js`): behind land the wind is weaker and the waves are lower, because they grow with the open water upwind. A 40 m grid over the map, solved in one sweep when the wind changes; `Wind.sample`, `calmAt` and the ocean shaders all read it. The sea there is not the open one made flat but a short, steep one: `shelter()` cuts off the long waves and gives their share of the height to the short ones (`seaHere` in `water.js` is its GLSL twin, keep both the same); ripples and whitecaps shrink only with the root of the height. Harbour and bay walls (`calmF`) just lower whatever arrives.
- **Wind shadows of sails**: other players' boats take the wind downwind of their apparent wind; running, the main takes half of the jib's wind.
- **Running**: an eased sail stays out on its side until the wind is ~15 deg by the lee, then gybes.
- **Boats**: every boat is `C0` (the sloop) with the changes in `OVER[id]` and hull lines in `VHS[id]`; `spec(id)` gives both for any boat. A new boat also needs a line in `FLEET` (main.js, plus a start-screen card), `BOATS` (worker.js), `RIG` (navlights.js), `TACKLE` (anchorage.js), `BERTHS` (marina.js), `DRESS` (crew.js), `uk.js` and the `boatSel` list in index.html. remote.js builds the light model from `spec(id)`.
- **Optimist** (`optimist.js`): her numbers, hull lines, parts, sail picture and hands are in a file of her own; yacht.js, remote.js, crew.js and camera.js take them from there. `VHS.optimist.pram` replaces the hull formulas, `rig.bare` = a mast with no wires or fittings, `rig.peak` = how far the spritsail's head rises, `rig.chord` = its width at each height. The sailor is ballast (`cant.side`, no `cant.m`), paddles instead of an engine (`engine.paddle`, `exh: null`), and rights her after a capsize (`capsizeHeel`, `turtle`, `recover`, `right`).
- **Second mast** (Gipsy Moth IV, Bluenose, `rig.mast2`): its sail is drawn on its own, but its force is a share of the main's: same angle, gusts and reefs. A gaff sail is `rig.head` + `rig.rise`. A tiller is `geo.tiller`.
- Results (polars, periods, stopping distances, gale handling) are in `.claude/rules/physics.md`; `tools/physics.html` measures them again.
- **Ballast righting**: centre of mass low (keel bulb), so heel produces righting moment via buoyancy shift + explicit righting arm term if needed.
- **Hydrodynamics** in boat frame: forward drag (skin + wave-making rising steeply near hull speed 1.34*sqrt(LWL_ft) ≈ 4 m/s), large lateral resistance from keel as a foil (lift ∝ leeway angle, gives realistic leeway 3–6°), yaw damping.
- **Rudder**: foil at stern, lift ∝ water flow speed² × rudder angle (±35°) → yaw torque; ineffective when stopped.
- **Sail aerodynamics**: apparent wind = true wind − boat velocity. Boom rotates freely within ±(sheet*85° + 5°) limit, swings to leeward (sail settles where wind pushes it, clamped by sheet; luffs if pointed into wind). Angle of attack α between apparent wind and sail chord. Cl(α) ~ 2π·α rising to ~1.4 at ~20°, stall beyond, Cd = 0.05 + Cl²/(π·AR) + stall drag (~1.2 at 90°). Force = 0.5·ρ_air·A·|AWS|²·(Cl,Cd), applied at centre of effort ~6 m above deck → heel moment. Main 25 m², jib 15 m² (jib follows main sheet). Luffing sails flap visually (vertex jitter) and produce ~no lift. No-go zone emerges naturally (~40° to true wind).
- Sail meshes visually bulge with the force and rotate with boom.
- **Knockdown and capsize**: past 80 deg the sails are in the water and stop driving, so wind alone lays her flat but no further and she comes up. Past ~110 deg she stays upside down until the sea rolls her back (12 s, then a steady push). Never reset for heel.
- **Turning**: besides the rudder and yaw damping, a hull under way resists being turned in proportion to her speed.
- Clamp everything against NaN; reset if NaN.

## main.js

- WebGLRenderer (ACES tone mapping, sRGB), `Sky` from addons with sun, PMREM env from sky for reflections, directional sun light + hemisphere.
- Third-person camera: orbits behind/above boat (default ~22 m behind, 7 m up), mouse drag orbits, wheel zooms, smooth follow (lerp), camera never goes below water surface (+1 m).
- Input: A/D or ←/→ rudder (spring back to center when released, gradual), W/S or ↑/↓ sheet in/out (stays), Q/E rotate true wind dir, Z/X wind speed −/+ , R reset boat.
- HUD (top-left, monospace, semi-transparent): boat speed (kn), heading (°), heel (°), TWS/TWA, AWS/AWA, sheet %, rudder. Small compass/wind arrow widget (SVG or canvas) showing true + apparent wind relative to the bow. Controls help bottom-left.
- Wind telltale: masthead arrow (Windex) on yacht driven by apparent wind is a nice touch, and wind streak particles drifting with true wind near camera.
- Loop: `dt = min(clock.getDelta(), 0.05)`; wind.update → ocean.setWind(wind.speed, wind.dir) → ocean.update → yacht.update → camera → render.

## Chart, vang, name
- `minimap.js` draws the chart in 64 px tiles at the screen's own sharpness, afresh for each zoom step: `chartPixel` turns a height and its slope into depth colours, contours and the coast line, so edges stay one pixel wide at any zoom. At most ~4 ms of tiles per frame, over a coarse picture of the whole area. Houses, quays and pontoons come from `islands.houses`, `marina.houses`, `marina.solid`.
- `controls.vang`: 0 eased .. 1 hard, 0.5 neutral (`Shift` + `W` / `S`, or the VANG button). Eased, the boom lifts and the leech opens; hard, the leech closes. It works once the sheet is out. The boom moves only with the wind and the player's sheet and vang: the crew tends the jib alone.
- The transom carries the player's name (`nameMaterial` in `yacht.js`, `yacht.setName`), on other players' boats too.
