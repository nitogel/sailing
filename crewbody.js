// crewbody.js - one low-poly sailor as a skinned geometry (rest pose: standing, facing -Z, arms down, about 1.78 m).
// Every limb is one lofted tube whose rings blend between the two bones at a joint, so nothing gaps when it bends.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// bones: 0 pelvis 1 spine 2 chest 3 neck 4 head | 5 upper arm 6 forearm 7 hand (left, -x) 8 9 10 (right) | 11 thigh 12 shin 13 foot (left) 14 15 16 | 17 winch handle
export const NB = 18;
export const REST = [
  [0, 0.95, 0], [0, 1.06, 0], [0, 1.24, 0], [0, 1.49, 0.01], [0, 1.585, 0],
  [-0.2, 1.43, 0], [-0.2, 1.135, 0], [-0.2, 0.875, 0], [0.2, 1.43, 0], [0.2, 1.135, 0], [0.2, 0.875, 0],
  [-0.095, 0.915, 0], [-0.095, 0.49, 0], [-0.095, 0.085, 0], [0.095, 0.915, 0], [0.095, 0.49, 0], [0.095, 0.085, 0],
  [0, 0, 0],
].map((p) => new THREE.Vector3(...p));

const _c = new THREE.Color();
// look: { skin, hair, style: 'short' | 'bob' | 'tail' | 'bald', top, legs, shorts, sleeves (long), shoe, hat, hood, glasses, vest, girth }
export function sailorGeometry(look, detail = 1) {
  const parts = [], N = detail > 0.7 ? 12 : 8, girth = look.girth ?? 1;
  const skinned = (g, color, b0, b1 = b0, w1 = 0) => {
    const n = g.attributes.position.count, col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    _c.setHex(color);
    for (let i = 0; i < n; i++) { col.set([_c.r, _c.g, _c.b], i * 3); si.set([b0, b1], i * 4); sw.set([1 - w1, w1], i * 4); }
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    parts.push(g);
  };
  // rings bottom -> top: [y, rx, rz, colour, bone0, bone1, weight of bone1, x = 0, z = 0]
  const loft = (rings, n = N, yAt) => {
    const P = [], C = [], SI = [], SW = [], ix = [];
    for (const [y, rx, rz, color, b0, b1 = b0, w = 0, x = 0, z = 0] of rings) {
      _c.setHex(color);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        P.push(x + Math.cos(a) * rx, yAt ? yAt(y, Math.sin(a)) : y, z + Math.sin(a) * rz); C.push(_c.r, _c.g, _c.b); SI.push(b0, b1, 0, 0); SW.push(1 - w, w, 0, 0);
      }
    }
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + (i + 1) % n;
      ix.push(a, a + n, b, b, a + n, b + n);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    g.setIndex(ix); g.computeVertexNormals(); parts.push(g); return g;
  };
  const indexed = (g) => { if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); return g; };
  const ball = (r, x, y, z, color, bone, sx = 1, sy = 1, sz = 1) => skinned(new THREE.SphereGeometry(r, 7, 5).scale(sx, sy, sz).translate(x, y, z), color, bone);
  const box = (w, h, d, x, y, z, color, bone, rx = 0) => skinned(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), color, bone);
  const stick = (a, b, r, color, bone, seg = 5) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length();
    const g = new THREE.CylinderGeometry(r * 0.9, r, L, seg, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    skinned(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), color, bone);
    ball(r * 0.95, ...b, color, bone);
  };
  const { skin, top, legs, shoe } = look, G = girth;

  // trunk: seat and hips in the trousers, the jacket over them with its own hem
  loft([[0.85, 0.02, 0.02, legs, 0], [0.872, 0.115, 0.082, legs, 0], [0.935, 0.158 * G, 0.11, legs, 0], [1.0, 0.147 * G, 0.1, legs, 0, 1, 0.3], [1.03, 0.135 * G, 0.092, legs, 0, 1, 0.6]]);
  loft([[0.97, 0.135 * G, 0.09, top, 0, 1, 0.2], [0.972, 0.162 * G, 0.115, top, 0, 1, 0.2], [1.06, 0.145 * G, 0.102, top, 1], [1.16, 0.148 * G, 0.104, top, 1, 2, 0.3], [1.26, 0.164 * G, 0.117, top, 2],
    [1.35, 0.184 * G, 0.118, top, 2], [1.425, 0.2 * G, 0.102, top, 2], [1.47, 0.148 * G, 0.085, top, 2], [1.505, 0.07, 0.068, top, 2], [1.506, 0.03, 0.03, top, 2]]);
  loft([[1.47, 0.072, 0.07, top, 2], [1.535, 0.058, 0.062, top, 2, 3, 0.5, 0, 0.006], [1.537, 0.048, 0.05, top, 2, 3, 0.5, 0, 0.006]]);   // collar
  loft([[1.45, 0.05, 0.05, skin, 2], [1.51, 0.047, 0.05, skin, 3], [1.57, 0.046, 0.05, skin, 3, 4, 0.5], [1.62, 0.044, 0.046, skin, 4]]);

  for (const [s, U] of [[-1, 5], [1, 8]]) {   // arms
    const x = 0.2 * s, F = U + 1, H = U + 2, long = look.sleeves, fore = long ? top : skin, k = long ? 1.08 : 0.94;
    loft([[0.868, 0.027, 0.021, skin, F, H, 0.6, x], [0.905, 0.029, 0.024, skin, F, F, 0, x], [0.906, 0.036 * k, 0.033 * k, fore, F, F, 0, x], [0.96, 0.039 * k, 0.037 * k, fore, F, F, 0, x],
      [1.07, 0.044 * k, 0.043 * k, fore, F, F, 0, x], [1.11, 0.042 * k, 0.042 * k, fore, F, U, 0.2, x], [1.135, 0.042 * k, 0.042 * k, fore, F, U, 0.5, x], [1.16, 0.043 * k, 0.043 * k, fore, U, F, 0.2, x],
      [1.21, 0.047 * k, 0.047 * k, fore, U, U, 0, x], [1.212, 0.051, 0.051, top, U, U, 0, x], [1.33, 0.056, 0.057, top, U, U, 0, x], [1.4, 0.058, 0.06, top, U, 2, 0.3, x * 0.97],
      [1.442, 0.046, 0.052, top, U, 2, 0.55, x * 0.91], [1.466, 0.016, 0.03, top, 2, U, 0.3, x * 0.84]], detail > 0.7 ? 10 : 7);
    // hand: palm (back of it +z), four fingers curled toward the palm side, thumb on the inner side
    loft([[0.782, 0.036, 0.013, skin, H, H, 0, x], [0.82, 0.042, 0.018, skin, H, H, 0, x], [0.855, 0.033, 0.022, skin, H, H, 0, x], [0.88, 0.027, 0.022, skin, H, H, 0, x]], 8);
    if (detail > 0.7) for (let f = 0; f < 4; f++) {
      const fx = x + (f - 1.5) * 0.02, l = f === 0 || f === 3 ? 0.85 : 1;
      stick([fx, 0.787, 0], [fx, 0.787 - 0.038 * l, -0.02], 0.0105, skin, H); stick([fx, 0.787 - 0.038 * l, -0.02], [fx, 0.787 - 0.03 * l, -0.05], 0.0095, skin, H);
    } else box(0.075, 0.035, 0.05, x, 0.765, -0.024, skin, H);
    stick([x - s * 0.033, 0.847, -0.008], [x - s * 0.05, 0.805, -0.03], 0.012, skin, H); stick([x - s * 0.05, 0.805, -0.03], [x - s * 0.035, 0.783, -0.052], 0.0105, skin, H);
  }

  for (const [s, T] of [[-1, 11], [1, 14]]) {   // legs and deck shoes
    const x = 0.095 * s, K = T + 1, A = T + 2, sh = look.shorts, low = sh ? skin : legs, k = sh ? 0.92 : 1.08;
    loft([[0.082, 0.038 * k, 0.04 * k, low, K, A, 0.5, x], [0.12, 0.04 * k, 0.042 * k, low, K, K, 0, x], [0.25, 0.05 * k, 0.053 * k, low, K, K, 0, x, 0.004], [0.36, 0.057 * k, 0.062 * k, low, K, K, 0, x, 0.008],
      [0.45, 0.05 * k, 0.052 * k, low, K, T, 0.2, x], [0.49, 0.052 * k, 0.054 * k, low, K, T, 0.5, x], [0.53, 0.054 * k, 0.056 * k, low, T, K, 0.2, x], [0.57, 0.057 * k, 0.058 * k, low, T, T, 0, x],
      [0.572, 0.068, 0.07, legs, T, T, 0, x], [0.68, 0.074 * G, 0.076, legs, T, T, 0, x], [0.82, 0.084 * G, 0.086, legs, T, T, 0, x], [0.9, 0.084 * G, 0.09, legs, T, 0, 0.3, x], [0.96, 0.05, 0.05, legs, 0, T, 0.3, x * 0.8]], detail > 0.7 ? 10 : 7);
    // shoe: lofted along its length, then laid down (y -> -z, z -> y)
    for (const rings of [[[-0.075, 0.015, 0.015, 0.052], [-0.062, 0.042, 0.034, 0.05], [-0.01, 0.049, 0.043, 0.05], [0.06, 0.052, 0.035, 0.044], [0.135, 0.053, 0.027, 0.034], [0.178, 0.04, 0.02, 0.03], [0.192, 0.01, 0.01, 0.028]].map(([y, rx, rz, c]) => [y, rx, rz, shoe, A, A, 0, 0, c]),
      [[-0.076, 0.02, 0.009, 0.011], [-0.06, 0.047, 0.012, 0.012], [0.06, 0.058, 0.012, 0.012], [0.16, 0.052, 0.012, 0.013], [0.196, 0.012, 0.008, 0.016]].map(([y, rx, rz, c]) => [y, rx, rz, 0xd9d6cc, A, A, 0, 0, c])]) {
      const g = loft(rings, 8); g.rotateX(-Math.PI / 2); g.translate(x, 0, 0);
    }
  }

  // head
  const HEAD = [[1.548, 0.022, 0.025, -0.05], [1.567, 0.052, 0.063, -0.022], [1.6, 0.067, 0.084, -0.01], [1.645, 0.077, 0.097, -0.001], [1.695, 0.08, 0.103, 0.004], [1.735, 0.074, 0.095, 0.007], [1.767, 0.05, 0.065, 0.007], [1.783, 0.004, 0.004, 0.007]];
  const shell = (k, color, line, wide = 0) => loft(HEAD.map(([y, rx, rz, z]) => [y + (k - 1) * 0.1 * (y > 1.66 ? 1 : 0), Math.max(rx * k, wide && y < 1.68 ? wide : 0), Math.max(rz * k, wide && y < 1.68 ? wide : 0), color, 4, 4, 0, 0, z + (wide && y < 1.68 ? 0.012 : 0)]), N, line && ((y, sn) => Math.max(y, line(sn))));
  shell(1, skin);
  const front = (sn) => Math.max(0, -sn), back = (sn) => Math.max(0, sn);
  if (look.style !== 'bald') shell(look.hat != null && look.style !== 'bob' ? 1.04 : 1.07, look.hair, look.style === 'bob' ? (sn) => 1.575 + 0.165 * front(sn) ** 0.5 : (sn) => 1.678 + 0.06 * front(sn) - 0.08 * back(sn), look.style === 'bob' ? 0.082 : 0);   // short hair stops above the ears
  if (look.style === 'tail') loft([[1.5, 0.012, 0.012, look.hair, 4, 4, 0, 0, 0.135], [1.57, 0.03, 0.024, look.hair, 4, 4, 0, 0, 0.13], [1.65, 0.034, 0.03, look.hair, 4, 4, 0, 0, 0.11], [1.69, 0.016, 0.016, look.hair, 4, 4, 0, 0, 0.085]], 8);
  if (look.hat != null) {
    shell(1.14, look.hat, (sn) => 1.705 + 0.022 * front(sn) - 0.02 * back(sn));
    box(0.095, 0.007, 0.08, 0, 1.72, -0.132, look.hat, 4, 0.14);
  }
  if (look.hood) shell(1.2, top, (sn) => 1.56 + 0.185 * front(sn) ** 0.5, 0.098);   // up, open at the face
  ball(0.014, 0, 1.64, -0.097, skin, 4, 0.85, 1.4, 1.1);   // nose
  for (const s of [-1, 1]) {
    ball(0.016, s * 0.079, 1.648, 0.012, skin, 4, 0.45, 1.25, 0.9);
    if (look.glasses) { box(0.04, 0.018, 0.005, s * 0.03, 1.668, -0.103, 0x0b0d10, 4); box(0.004, 0.006, 0.1, s * 0.08, 1.668, -0.052, 0x0b0d10, 4); }
    else { ball(0.0085, s * 0.028, 1.666, -0.093, 0x2a1d18, 4, 1.25, 0.8, 0.6); box(0.03, 0.006, 0.01, s * 0.029, 1.686, -0.097, look.hair, 4); }
  }
  if (look.glasses) box(0.02, 0.005, 0.008, 0, 1.674, -0.105, 0x0b0d10, 4);
  box(0.032, 0.007, 0.006, 0, 1.6, -0.092, 0x8a4a42, 4);   // mouth

  if (look.vest != null) {   // inflatable lifejacket: a collar down both sides of the chest
    const pts = [[-0.07, 1.12, -0.122], [-0.085, 1.33, -0.138], [-0.088, 1.47, -0.08], [-0.075, 1.525, 0.04], [0, 1.53, 0.075], [0.075, 1.525, 0.04], [0.088, 1.47, -0.08], [0.085, 1.33, -0.138], [0.07, 1.12, -0.122]].map((p) => new THREE.Vector3(...p));
    skinned(indexed(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.027, 6, false).scale(G, 1, 1)), look.vest, 2);
    for (const p of [pts[0], pts[8]]) ball(0.027, p.x * G, p.y, p.z, look.vest, 2);
    loft([[1.085, 0.152 * G, 0.11, 0x1b1d22, 1], [1.12, 0.153 * G, 0.111, 0x1b1d22, 1]]);
  }

  // winch handle (only the crew member who grinds ever shows it)
  box(0.2, 0.018, 0.03, 0.1, 0.012, 0, 0xc9ced4, 17);
  skinned(new THREE.CylinderGeometry(0.019, 0.019, 0.1, 8).translate(0.2, 0.066, 0), 0x22252b, 17);

  const g = mergeGeometries(parts.map(indexed));
  for (const p of parts) p.dispose();
  return g;
}
