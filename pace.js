// pace.js - which screen refreshes to draw on, and whether the machine keeps up. Pure, no imports; unit-tested (pace.test.mjs).
export function createPace(capFps) {
  const ms = 1000 / capFps;
  let last = -1e9, tick = -1e9, sum = 0, n = 0;
  return {
    // Draw now? Yes on the refresh that lands nearest to the target interval, i.e. unless waiting for the next one would land nearer.
    // ("Not before the interval is over" halved the rate of every screen a little faster than the cap: 75 Hz ran at 37.5 fps.)
    // 0.8 ms of slack: between 90 Hz (drawn at 90) and 100 Hz (at 50), so rounded timestamps don't make either flicker between two rates.
    due(now) {
      const refresh = now - tick; tick = now;
      if (now - last < ms - 0.8 - refresh / 2) return false;
      last = now; return true;
    },
    // One call per drawn frame, s = its duration. True once per ~2 s of frames that were too slow on average. A long frame counts
    // as 0.1 s: a single hitch can't tip the average, a machine that is steadily that slow does.
    slow(s) {
      sum += Math.min(s, 0.1); n++; if (sum < 2) return false;
      const r = sum / n > ms / 1000 * 1.35; sum = n = 0; return r;
    },
  };
}
