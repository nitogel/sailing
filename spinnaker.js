import * as THREE from 'three';

// Asymmetric spinnaker shared by the player's boat (yacht.js) and the other boats (remote.js): flying shape + printed nylon.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const { sin, cos, abs, PI } = Math;

const HEAD = 0.025;                                                             // width of the head patch, fraction of the full width
const girth = (v) => Math.max(HEAD, (0.88 + 0.4 * v) * (1 - v ** 2.4) ** 0.62);   // sail width over the height: wide foot, round shoulders, pointed head

// Fill a (nu+1) x (nv+1) grid. S = { tack, head, chord, bulge } (m); theta = clew direction about +Y, alpha = which side the wind is on,
// jib = the jib's angle: the kite stays outside it, flap 0 drawing .. 1 collapsed, F = hoist 0..1: the head runs up the mast as a narrow streamer, then the sail pops open.
export function shapeSpin(g, nu, nv, S, theta, alpha, jib, flap, F, t) {
  { const a = Math.atan2(sin(theta), cos(theta)), m = Math.max(0, jib * Math.sign(a)) + 0.4; if (abs(a) < m) theta = a < 0 ? -m : m; }
  const pos = g.attributes.position, uv = g.attributes.uv, [tx, ty, tz] = S.tack, [hx, hy, hz] = S.head, W = S.chord, H = hy - ty;
  const up = smooth(0, 0.65, F), fill = smooth(0.5, 1, F), s = clamp(alpha / 0.2, -1, 1) * (1 - flap), d = abs(s) * fill, sg = Math.sign(alpha || 1);
  const sway = sin(t * 0.9) * 0.6 + sin(t * 1.57 + 1) * 0.4, breath = 1 + 0.035 * sin(t * 1.3 + 0.5), curl = Math.max(0, sin(t * 0.71) * 0.5 + sin(t * 0.43 + 2) * 0.6 - 0.15) * d;
  for (let j = 0, i3 = 0; j <= nv; j++) {
    const v = 1 - (1 - j / nv) ** 1.35, k = v * up, gv = girth(v), w = W * gv * (0.1 + 0.9 * fill) * (1 - 0.3 * flap), arch = sin(PI * v);
    const th = theta - sg * d * 0.3 * v * v + 0.035 * sway * v, dx = sin(th), dz = cos(th);
    const fly = S.bulge * 1.5 * Math.max(0, arch) ** 0.65 * breath, luffIn = 0.09 * W * arch * d;     // the body flies out ahead of the tack-head line, the luff rolls to windward
    const cam = (0.19 + 0.15 * v) * breath, win = Math.exp(-(((v - 0.66) / 0.2) ** 2));
    for (let i = 0; i <= nu; i++, i3++) {
      const u = i / nu, q = u ** 0.86, belly = 4 * q * (1 - q);                                     // draft a little ahead of the middle
      let off = -s * fill * (fly * 0.8 + cam * w * belly);
      off += s * curl * 0.1 * w * win * Math.max(0, 1 - u / 0.16) ** 2;                              // the luff curls now and then: trimmed right on the edge
      off += w * d * (0.007 * sin(t * 5.1 - u * 9 + v * 7) + 0.014 * smooth(0.86, 1, u) * sin(t * 15 - v * 21));   // ripples, leech flutter
      off += w * flap * (-0.1 * sg * Math.min(1, u * 4) + (0.08 + 0.92 * u) * (0.13 * sin(t * 6.3 - u * 6 + v * 5) + 0.07 * sin(t * 11.7 - u * 11 - v * 9) + 0.035 * sin(t * 17 + v * 19 - u * 4)));   // collapsed: folds run through it
      off += w * (1 - fill) * 0.35 * sin(u * 24 + v * 13 + t * 4);                                  // streamer: bunched cloth
      const a = w * u - luffIn * (1 - u);
      pos.setXYZ(i3, tx + (hx - tx) * k + dx * a + dz * off,
        ty + H * k + up * ((1 - v) * u * H * (0.09 - 0.06 * flap) - 0.06 * W * 4 * u * (1 - u) * (1 - v) ** 4 * fill),   // clew higher than the tack, rounded foot
        tz + (hz - tz) * k + dz * a - dx * off - fly * 0.35 * fill);
      uv.setXY(i3, 0.5 + (u - 0.5) * gv / 1.02, v);
    }
  }
  pos.needsUpdate = uv.needsUpdate = true;
}

// ---- artwork: drawn once per boat type in cloth metres (x from the middle, y from the foot) ----
const css = ([r, g, b], k = 1) => new THREE.Color().setRGB(r * k, g * k, b * k).getStyle();
function canvas(W, H, cw) {
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = cw * 2;
  const c = cv.getContext('2d'); c.setTransform(cw / W, 0, 0, -cw * 2 / H, cw / 2, cw * 2); c.lineCap = 'round'; return c;
}
const texture = (c, srgb) => { const t = new THREE.CanvasTexture(c.canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
function rose(c, y, r, a, b) {                    // compass rose
  c.save(); c.translate(0, y); c.lineWidth = r * 0.05; c.strokeStyle = b;
  for (const k of [0.98, 0.62]) { c.beginPath(); c.arc(0, 0, r * k, 0, 2 * PI); c.stroke(); }
  for (const [n, o, len] of [[4, PI / 4, 0.8], [4, 0, 1.22]]) for (let i = 0; i < n; i++) for (const m of [-1, 1]) {
    c.save(); c.rotate(o + i * PI / 2); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, r * len); c.lineTo(m * r * 0.17, r * 0.17); c.closePath(); c.fillStyle = m > 0 ? a : b; c.fill(); c.restore();
  }
  c.restore();
}
function globe(c, y, r, a) {                      // meridians and parallels
  c.save(); c.translate(0, y); c.strokeStyle = a; c.lineWidth = r * 0.055; c.beginPath(); c.arc(0, 0, r, 0, 2 * PI); c.stroke(); c.clip();
  for (const k of [0, 0.36, 0.72]) { c.beginPath(); c.ellipse(0, 0, Math.max(1e-3, r * k), r, 0, 0, 2 * PI); c.stroke(); }
  for (const k of [-0.5, 0, 0.5]) { c.beginPath(); c.moveTo(-r, r * k); c.lineTo(r, r * k); c.stroke(); }
  c.restore();
}
const CW = globalThis.matchMedia?.('(pointer: coarse)').matches ? 512 : 1024, arts = {};   // px across; phones get half to save memory. Artwork is shared by all boats of a type
function artwork(look, W, H) {
  if (arts[look.name]) return arts[look.name];
  const [A, B, N] = look.spin, plain = !N, c = canvas(W, H, CW), b = canvas(W, H, CW), f = girth(0) * W / 2 / 1.02, rh = 0.4 * H, rc = 0.34 * H;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seam = (p) => { for (const [g, w, col] of [[c, 0.03, 'rgba(20,20,30,.13)'], [c, 0.006, 'rgba(20,20,30,.3)'], [b, 0.09, 'rgba(255,255,255,.05)'], [b, 0.06, 'rgba(255,255,255,.07)'], [b, 0.035, 'rgba(0,0,0,.1)'], [b, 0.018, 'rgba(0,0,0,.12)']]) { g.lineWidth = w * Math.sqrt(W / 7); g.strokeStyle = col; g.beginPath(); p(g); g.stroke(); } };
  b.fillStyle = '#808080'; b.fillRect(-W, 0, 2 * W, H);
  // cross-cut body
  const n = 14; for (let i = 0; i < n; i++) { c.fillStyle = css(plain ? A : B, 0.97 + 0.05 * rnd()); c.fillRect(-W, i * H / n, 2 * W, H / n + 0.02 * H); }
  if (!plain) for (const [y, h, col] of [[0.335, 0.03, N], [0.375, 0.012, A]]) { c.fillStyle = css(col); c.fillRect(-W, y * H, 2 * W, h * H); }
  for (let i = 1; i < n; i++) seam((g) => { g.moveTo(-W, i * H / n); g.quadraticCurveTo(0, i * H / n - 0.02 * H, W, i * H / n); });
  // radial panels from the three corners (tri-radial cut)
  for (const [x, y, r, a0, a1, m] of [[-f, 0, rc, 0, PI * 0.62, 7], [f, 0, rc, PI * 0.38, PI, 7], [0, H, rh, -PI, 0, 14]]) {
    const at = (i) => a0 + (a1 - a0) * i / m;
    b.fillStyle = '#808080'; b.beginPath(); b.moveTo(x, y); b.arc(x, y, r, a0, a1); b.fill();   // no cross-cut seams under the radial panels
    for (let i = 0; i < m; i++) { const alt = i % 2; c.beginPath(); c.moveTo(x, y); c.arc(x, y, r, at(i), at(i + 1) + 0.004); c.closePath(); c.fillStyle = plain ? css(A, 0.96 + 0.06 * rnd()) : css(A, alt ? 0.8 : 1); c.fill(); }
    if (!plain) { c.lineWidth = 0.022 * H; c.strokeStyle = css(N); c.beginPath(); c.arc(x, y, r, a0, a1); c.stroke(); }
    for (let i = 0; i <= m; i++) seam((g) => { g.moveTo(x, y); g.lineTo(x + r * cos(at(i)), y + r * sin(at(i))); });
    seam((g) => g.arc(x, y, r, a0, a1));
    for (let i = 0; i < 26; i++) {                 // tension creases fan out of the corner
      const a = a0 + (a1 - a0) * rnd(), l = r * (0.35 + 0.75 * rnd()), up = rnd() < 0.5;
      const ink = b.createRadialGradient(x, y, 0, x, y, l), k = up ? 255 : 0; ink.addColorStop(0, `rgba(${k},${k},${k},.1)`); ink.addColorStop(0.45, `rgba(${k},${k},${k},.07)`); ink.addColorStop(1, `rgba(${k},${k},${k},0)`); b.strokeStyle = ink;
      for (const w of [0.2, 0.15, 0.1, 0.05]) { b.lineWidth = w * Math.sqrt(W / 7); b.beginPath(); b.moveTo(x, y); b.lineTo(x + l * cos(a), y + l * sin(a)); b.stroke(); }
    }
    for (let i = 3; i > 0; i--) { c.beginPath(); c.arc(x, y, r * 0.075 * i, 0, 2 * PI); c.fillStyle = `rgba(12,16,30,${plain ? 0.07 : 0.2})`; c.fill(); }   // layered corner patch
  }
  if (!plain) { if (look.name === 'WINDROSE') rose(c, 0.485 * H, 0.17 * W, css(A), css(N)); else globe(c, 0.485 * H, 0.17 * W, css(A)); }
  // luff / leech / foot tapes
  for (const [w, col] of [[0.1, css(plain ? B : N)], [0.012, 'rgba(255,255,255,.35)']]) for (const m of [-1, 1]) {
    c.lineWidth = w * Math.sqrt(W / 7); c.strokeStyle = col; c.beginPath(); c.moveTo(0, 0.01 * w); c.lineTo(m * f, 0.01 * w);
    for (let i = 0; i <= 90; i++) { const v = 1 - (1 - i / 90) ** 2; c.lineTo(m * girth(v) * W / 2 / 1.02, v * H); } c.stroke();
  }
  return arts[look.name] = { map: texture(c, true), bump: texture(b, false) };
}

// light nylon: glossier and far more see-through than the working sails, ripstop grid close up
export function spinCloth(look, S) {
  const W = S.chord * 1.02, H = Math.hypot(S.head[0] - S.tack[0], S.head[1] - S.tack[1], S.head[2] - S.tack[2]);
  const art = typeof document === 'undefined' ? {} : artwork(look, W, H);
  const mat = new THREE.MeshStandardMaterial({ map: art.map, roughness: 0.42, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'spincloth';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCloth = { value: new THREE.Vector3(W, H, 0.17 * Math.sqrt(W / 7)) }; sh.uniforms.uCrease = { value: art.bump };   // size, crease height (m)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uCloth; uniform sampler2D uCrease;')
      .replace('#include <map_fragment>', `#include <map_fragment>
{ vec2 m = vMapUv * uCloth.xy / 0.05, a = fwidth(m), l = 1.0 - smoothstep(vec2(0.05), vec2(0.05) + a, abs(fract(m) - 0.5));
  diffuseColor.rgb *= 1.0 - 0.1 * max(l.x, l.y) * (1.0 - smoothstep(0.15, 0.5, max(a.x, a.y))); }`)
      .replace('#include <normal_fragment_maps>', `{   // creases and puckered seams, slopes in real metres (three's bumpMap works per pixel, so it fades close up)
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1), h0 = texture2D(uCrease, vMapUv, 1.5).r;
  vec2 dh = (vec2(texture2D(uCrease, vMapUv + dFdx(vMapUv), 1.5).r, texture2D(uCrease, vMapUv + dFdy(vMapUv), 1.5).r) - h0) * uCloth.z * faceDirection;
  normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2)); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#if NUM_DIR_LIGHTS > 0
  { float bl = max(0.0, dot(-normal, directionalLights[0].direction));   // sun shining through from the far side
    totalEmissiveRadiance += directionalLights[0].color * diffuseColor.rgb * (0.3 * bl + 0.05 * bl * bl); }
#endif`);
  };
  return mat;
}
