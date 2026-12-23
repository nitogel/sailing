// Race course geometry, pure: used by the game (race.js) and by the server (worker.js) to check reported mark roundings.
// Course layout. d = wind.dir (blows toward); rot rotates the whole course about the boat; s scales distances.
export function layoutCourse(bx, bz, d, s = 1, rot = 0, o = {}) {
  const dd = d + rot, wx = Math.sin(dd), wz = -Math.cos(dd), ux = -wx, uz = -wz; // downwind / upwind
  const px = uz, pz = -ux;  // unit "along the line" = (cos dd, sin dd) = to PORT when facing upwind
  const W = (o.width ?? 175) * s, cx = bx + wx * (o.lineDist ?? 150) * s, cz = bz + wz * (o.lineDist ?? 150) * s;
  const P = (x, z, k, l) => ({ x: x + ux * k + px * l, z: z + uz * k + pz * l });
  const wm = P(cx, cz, (o.upDist ?? 800) * s, 0), gd = -(o.gateDown ?? 50) * s, gw = (o.gate ?? 60) * s / 2;
  return {
    ux, uz, cx, cz, half: W / 2, heading: Math.atan2(ux, -uz), // heading = compass direction pointing upwind
    pin: P(cx, cz, 0, W / 2), com: P(cx, cz, 0, -W / 2),      // pin = port end, committee boat = starboard end
    wind: wm, off: P(wm.x, wm.z, 0, 60 * s),
    g1: P(cx, cz, gd, gw), g2: P(cx, cz, gd, -gw),
  };
}

// Flags the committee boat shows besides the orange one that marks her end of the line. cd: seconds to the start; last: on the leg to the finish.
export function signals(state, cd, ocs = false, last = false) {
  const seq = state === 'countdown' && cd > 0, racing = state === 'racing';
  return { cls: seq, prep: seq && cd <= 120 && cd > 60, recall: racing && ocs, finish: racing && last || state === 'finished' };
}

// Closest points of two segments in the plane, a..b and c..d: returns their distance and leaves the points in `out` (two hulls meeting).
export function segSeg(ax, az, bx, bz, cx, cz, dx, dz, out = {}) {
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz, D = ux * vz - uz * vx;
  if (Math.abs(D) > 1e-9) {
    const s = (vx * wz - vz * wx) / D, t = (ux * wz - uz * wx) / D;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) { out.px = out.qx = ax + ux * s; out.pz = out.qz = az + uz * s; return 0; }   // they cross
  }
  let best = Infinity;
  const end = (px, pz, x0, z0, ex, ez, swap) => {   // an end of one against the other
    const l = ex * ex + ez * ez, k = l > 0 ? Math.min(1, Math.max(0, ((px - x0) * ex + (pz - z0) * ez) / l)) : 0, qx = x0 + ex * k, qz = z0 + ez * k, d = Math.hypot(px - qx, pz - qz);
    if (d < best) { best = d; [out.px, out.pz, out.qx, out.qz] = swap ? [qx, qz, px, pz] : [px, pz, qx, qz]; }
  };
  end(ax, az, cx, cz, vx, vz); end(bx, bz, cx, cz, vx, vz); end(cx, cz, ax, az, ux, uz, true); end(dx, dz, ax, az, ux, uz, true);
  return best;
}
