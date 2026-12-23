# Sailing Simulator

A 3D sailing simulator that runs in the browser. Trim the sails, race other people live, practise mooring and anchoring.

**Play: [sail.mtrkt.com](https://sail.mtrkt.com)** (free, nothing to install)

![The J-class yacht Endeavour under spinnaker in front of the old town of Hvar](og.jpg)

## What's in it

- **Four yachts:** a 10 m sloop, a Hanse 460 cruiser (14 m), the 100 ft racer *Comanche* (30.5 m, canting keel, planes at over 20 kn) and the J-class *Endeavour* (39.6 m).
- **Sailing physics:** lift and stall on the sails, keel and rudder, buoyancy on real waves, heel, leeway, reefing, spinnaker, telltales on the sails.
- **Multiplayer:** everyone shares one sea and one wind, with voice over VHF or by shouting to boats nearby.
- **Racing:** windward-leeward courses with a 3-minute start sequence, mark roundings, penalties and a live leaderboard. A committee boat with her crew hoists the start flags, shows the countdown on her mast and marks the end of the line. HOW TO RACE has a diagram of the course.
- **Marina:** berths, mooring lines, fenders and an engine with prop walk.
- **Anchoring bay:** an anchor and chain that hold, drag or break out depending on scope, depth and seabed.
- **Croatia at 1:10:** the real coast between Split, Brač, Hvar, Vis and Mount Biokovo, about 10 × 8 km in the game. You start off Hvar.
- **Weather:** haze, fog, rain, squalls and thunderstorms, the same for everyone online. A squall brings real gusts and a wind shift.
- **Crew:** people aboard steer, trim, cross the boat on a tack and duck under the boom.
- **Hvar harbour:** people on the promenade, gulls, and small boats that come and go and keep clear of you.
- **Movie mode:** leave the controls alone for 45 seconds and the camera flies around your yacht, shot after shot, until you touch something. Not while you are racing.
- **Photo mode:** move the camera freely and save a picture.
- **English and Ukrainian:** follows the browser's language, or pick one on the start screen or in the name and yacht panel.
- **Around you:** day and night with short summer nights, a watch with a turning sun and moon disc, a lighthouse, navigation lights, a detailed sea chart that stays sharp at every zoom, dolphins and a car radio with Ukrainian stations.

## Controls

| Keys | Action |
|---|---|
| `A` / `D` or `←` / `→` | Rudder |
| `W` / `S` | Sheet in / out |
| `Shift` + `W` / `S` | Boom vang harder / easier |
| `1` | Reef the main |
| hold `2` / `3` | Jib out / furl |
| `P` | Spinnaker |
| `0` | Stow all sails |
| `I`, then `T` / `G` | Engine on/off, throttle up / down |
| `Q` / `E`, `Z` / `X` or the wind button | Wind direction, wind speed (for everyone online) |
| `4`, `5`, `6` | Next berth, throw / cast off lines, fenders |
| hold `8` / `9` | Lower the anchor / heave in |
| `B` | Start a race |
| hold `O` | Talk on VHF channel 16 |
| `Enter` | Photo mode |
| `Y` | Change yacht |
| `R` or the RESET button | New start in open water, out of the race |
| `?` | Show all the keys |

The browser remembers where you left the boat, with her sails, mooring lines or anchor, and the next visit carries on from there.

Drag to look around and scroll to zoom. On a phone there are on-screen buttons. The `?` button labels everything on the screen; new players see it once by themselves.

## Run it locally

There is no build step: the game is plain ES modules, and three.js comes from a CDN.

```bash
python3 serve.py 8000
```

Then open <http://localhost:8000>. This is single-player.

For multiplayer you also need Node.js, because the server is a Cloudflare Worker:

```bash
npm install
npm run dev
```

Open the address it prints in two tabs to see two boats.

## Try a kind of weather

On `localhost` only, add `?weather=fair`, `haze`, `fog`, `rain`, `squall` or `storm` to the address. `?tod=18.5` sets the time of day.

## Tests

```bash
for t in *.test.mjs; do node "$t"; done
```

## Deploy your own

In `wrangler.jsonc`, replace `account_id` with your Cloudflare account ID and `routes` with your own domain. Then:

```bash
npm run deploy
```

## Where things are

| File | What it does |
|---|---|
| `main.js` | Sets up the scene, camera, input and the main loop |
| `yacht.js` | Yacht physics and 3D models |
| `spinnaker.js` | Spinnaker shape, artwork and cloth |
| `water.js`, `fft.js` | The sea: waves, foam, reflections |
| `wind.js` | Wind, gusts and shifts |
| `lee.js` | Shelter: weaker wind and lower waves behind land, wind shadows of other boats |
| `forecast.js`, `weather.js` | The shared weather schedule, and how it looks and sounds |
| `crew.js`, `crewbody.js`, `crewpose.js` | The people aboard: what they do, their bodies, their arms and legs |
| `harbour.js`, `harbourpaths.js` | People, gulls and small boats in the harbour |
| `camera.js`, `movie.js`, `rigsound.js` | Camera views and photo mode; the shots of movie mode; creaks, ropes and halyards |
| `race.js`, `course.js` | Racing rules, course layout, which flags are up when |
| `committee.js` | The committee boat: model, flags, clock, crew |
| `howto.js` | The racing help with the course diagram |
| `map.js`, `map.bin`, `islands.js` | The real coastline, heights and depths, and the land drawn from them. `tools/bake-map.py` makes `map.bin` |
| `marina.js`, `anchor.js`, `anchorage.js` | Mooring and anchoring |
| `i18n.js`, `uk.js` | The two languages: English is in the code, Ukrainian in `uk.js`. `i18n.test.mjs` lists missing translations |
| `net.js`, `remote.js`, `voice.js` | Multiplayer client, other boats, voice |
| `worker.js` | Multiplayer server: relays positions and voice, runs shared races |

Units are SI. Compass headings start at 0 = north (−Z) and increase clockwise.

## Map data

Coastline © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Heights: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen, Tilezen and their sources). Sea depths: [EMODnet Bathymetry](https://emodnet.ec.europa.eu/en/bathymetry). Changed to fit the game: not for navigation.

## Licence

[MIT](LICENSE)
