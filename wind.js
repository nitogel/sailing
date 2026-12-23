import * as THREE from 'three';
import { GUST_MAX } from './forecast.js';
import { sailShadow } from './lee.js';

// Wind: mean speed/direction with OU gusts (+-30%) and slow direction shifts (+-10 deg),
// plus a spatial gust field that drifts downwind. dir = compass heading the wind blows TOWARD.
const GUST_TAU = 9, GUST_SIGMA = 0.12;          // speed factor OU
const SHIFT_TAU = 40, SHIFT_SIGMA = 0.06;       // direction OU (rad)
const SPATIAL_AMP = 0.08, SPATIAL_DIR = 0.03;   // spatial variation (fraction / rad)
const BASE_RATE = 1.5;                          // 1/s, how fast base follows setBase()

function wrapPi(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

export class Wind {
  constructor({ speed = 7, dir = Math.PI * 0.25, gust = 1, seed } = {}) {
    this.baseSpeed = speed; this.baseDir = dir;
    this.targetSpeed = speed; this.targetDir = dir;
    this.gust = gust;               // 0 disables gusts/shifts (handy for tests)
    this.gSpeed = 0; this.gDir = 0; this.time = 0;
    let s = (seed ?? (Math.random() * 2 ** 32)) >>> 0;
    this._rand = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  get speed() { return Math.max(0.3, this.baseSpeed * (1 + this.gSpeed)); }
  get dir() { return this.baseDir + this.gDir; }

  setBase(speed, dir) { this.targetSpeed = Math.max(0, speed); this.targetDir = dir; }

  _n() { return Math.sqrt(-2 * Math.log(this._rand() + 1e-12)) * Math.cos(2 * Math.PI * this._rand()); }

  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    this.time += dt;
    const k = 1 - Math.exp(-BASE_RATE * dt);
    this.baseSpeed += (this.targetSpeed - this.baseSpeed) * k;
    this.baseDir += wrapPi(this.targetDir - this.baseDir) * k;
    const a = Math.exp(-dt / GUST_TAU), b = Math.exp(-dt / SHIFT_TAU);
    this.gSpeed = this.gust * Math.max(-0.3, Math.min(0.3, this.gSpeed * a + GUST_SIGMA * Math.sqrt(1 - a * a) * this._n()));
    this.gDir = this.gust * Math.max(-0.17, Math.min(0.17, this.gDir * b + SHIFT_SIGMA * Math.sqrt(1 - b * b) * this._n()));
  }

  // true wind velocity vector (m/s, Y=0) at world (x,z)
  sample(x, z, out = new THREE.Vector3()) {
    const d = this.dir, sx = Math.sin(d), sz = -Math.cos(d);
    const along = x * sx + z * sz - this.baseSpeed * 0.8 * this.time; // gust pattern drifts with wind
    const cross = x * -sz + z * sx;
    const sp = (Math.sin(along * 0.045 + 1.3 + 0.5 * Math.sin(cross * 0.03)) * 0.6 +
                Math.sin(along * 0.11 + cross * 0.07 + 2.1) * 0.4) * SPATIAL_AMP * this.gust;
    const speed = this.speed * (1 + sp);
    const dd = d + Math.sin(along * 0.06 - cross * 0.04) * SPATIAL_DIR * this.gust;
    const f = this.field?.(x, z);   // squalls (weather.js): { gust 0..1, shift rad }, the same for everyone
    const a = f ? dd + f.shift : dd;
    let v = f ? speed * (1 + GUST_MAX * f.gust) : speed;
    if (this.lee) v *= 1 - this.lee.wind(x, z);                       // behind the land (lee.js)
    if (this.boats?.length) v *= 1 - sailShadow(this.boats, x, z);    // behind the sails of the other boats
    return out.set(Math.sin(a) * v, 0, -Math.cos(a) * v);
  }
}
