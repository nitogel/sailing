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
