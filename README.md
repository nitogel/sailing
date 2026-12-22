# Sailing Simulator

A 3D sailing simulator that runs in the browser. Trim the sails, race other people live, practise mooring and anchoring.

**Play: [sail.mtrkt.com](https://sail.mtrkt.com)** (free, nothing to install)

![A J-class yacht under full sail](og.jpg)

## What's in it

- **Three yachts:** a 10 m sloop, a Hanse 460 cruiser (14 m) and the J-class *Endeavour* (39.6 m).
- **Sailing physics:** lift and stall on the sails, keel and rudder, buoyancy on real waves, heel, leeway, reefing, spinnaker, telltales on the sails.
- **Multiplayer:** everyone shares one sea and one wind, with voice over VHF or by shouting to boats nearby.
- **Racing:** windward-leeward courses with a 3-minute start sequence, mark roundings, penalties and a live leaderboard.
- **Marina:** berths, mooring lines, fenders and an engine with prop walk.
- **Anchoring bay:** an anchor and chain that hold, drag or break out depending on scope, depth and seabed.
- **Croatia at 1:10:** the real coast between Split, Brač, Hvar, Vis and Mount Biokovo, about 10 × 8 km in the game. You start off Hvar.
- **Around you:** day and night, a lighthouse, navigation lights, a chart, dolphins and a car radio with Ukrainian stations.

## Controls

| Keys | Action |
|---|---|
| `A` / `D` or `←` / `→` | Rudder |
| `W` / `S` | Sheet in / out |
| `1` | Reef the main |
| hold `2` / `3` | Jib out / furl |
| `P` | Spinnaker |
| `0` | Stow all sails |
| `I`, then `T` / `G` | Engine on/off, throttle up / down |
| `Q` / `E`, `Z` / `X` | Wind direction, wind speed (for everyone online) |
| `4`, `5`, `6` | Next berth, throw / cast off lines, fenders |
| hold `8` / `9` | Lower the anchor / heave in |
| `B` | Start a race |
| hold `O` | Talk on VHF channel 16 |
| `Y` | Change yacht |
| `R` | Reset the boat |
| `?` | Show all the keys |

Drag to look around and scroll to zoom. On a phone there are on-screen buttons.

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
| `water.js`, `fft.js` | The sea: waves, foam, reflections |
| `wind.js` | Wind, gusts and shifts |
| `race.js`, `course.js` | Racing rules and course layout |
| `map.js`, `map.bin`, `islands.js` | The real coastline, heights and depths, and the land drawn from them. `tools/bake-map.py` makes `map.bin` |
| `marina.js`, `anchor.js`, `anchorage.js` | Mooring and anchoring |
| `net.js`, `remote.js`, `voice.js` | Multiplayer client, other boats, voice |
| `worker.js` | Multiplayer server: relays positions and voice, runs shared races |

Units are SI. Compass headings start at 0 = north (−Z) and increase clockwise.

## Map data

Coastline © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Heights: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen, Tilezen and their sources). Sea depths: [EMODnet Bathymetry](https://emodnet.ec.europa.eu/en/bathymetry). Changed to fit the game: not for navigation.

## Licence

[MIT](LICENSE)
