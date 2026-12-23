// clips.mjs - cuts sounds/* out of the CC0 recordings in tools/recordings (not in git; sounds/README.md says where they come from).
// Run by hand after changing a cut: node tools/clips.mjs. Needs ffmpeg. The game only needs the results.
// A loop is written with its first 0.4 s again at the end: audio.js plays 0.1 s .. 0.1 s + CLIPS[name], so silence added by an MP3 decoder cannot open the seam.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { CLIPS } from '../audio.js';
import { bake } from '../soundbake.js';
const SR = 44100, dir = new URL('./recordings/', import.meta.url).pathname, out = new URL('../sounds/', import.meta.url).pathname, files = readdirSync(dir);
const raw = ['-f', 'f32le', '-ar', SR], floats = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const cut = (id, at, sec, ac, af) => floats(execFileSync('ffmpeg', ['-v', 'error', '-ss', at, '-t', sec, '-i', dir + files.find((f) => f.includes(id)), '-af', af, ...raw, '-ac', ac, '-'], { maxBuffer: 1e9 }));
function save(name, x, ac, lufs) {   // as loud as the synthesised sound it stands in for, so levels in the game stay
  const m = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...raw, '-ac', ac, '-i', '-', '-af', 'apad=pad_dur=1,ebur128', '-f', 'null', '-'], { input: Buffer.from(x.buffer), maxBuffer: 1e9 }).stderr.toString();
  const db = lufs - +m.match(/Summary:[\s\S]*?I:\s+(-?[\d.]+) LUFS/)[1];
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...raw, '-ac', ac, '-i', '-', '-map_metadata', '-1', '-af', `volume=${db}dB,alimiter=limit=0.9:level=0:attack=1:release=30`, ...(/wav$/.test(name) ? ['-c:a', 'pcm_s16le'] : ['-q:a', '2']), out + name], { input: Buffer.from(x.buffer), maxBuffer: 1e9 });
}
const slow = (x, r, from = 0) => (t) => { const p = from + t * SR * r, i = Math.floor(p), f = p - i; return i >= 0 && i + 1 < x.length ? x[i] * (1 - f) + x[i + 1] * f : 0; };   // played at r x the speed, by time
const again = (x, ac) => { const y = new Float32Array(x.length + Math.round(0.4 * SR) * ac); y.set(x); y.set(x.subarray(0, y.length - x.length), x.length); return y; };

const baked = {}; bake((name, { sr, ch }) => { (baked[name] ||= []).push((t) => { const i = t * sr | 0; return i >= 0 && i < ch[0].length ? ch[0][i] : 0; }); });   // synthesised layers, by time

// water and halyards: evened out over a few seconds (the game sets the level), the end faded into the start
function steady(name, id, at, ac, af, lufs, over = () => 0) {
  const L = Math.round(CLIPS[name] * SR), X = SR, x = cut(id, at, CLIPS[name] + 1.1, ac, af), W = 3 * SR, e = [0];
  for (let i = 0; i < x.length / ac; i++) { let q = 0; for (let c = 0; c < ac; c++) q += x[i * ac + c] ** 2; e.push(e[i] + q); }
  const n = e.length - 1, mean = e[n] / n, y = new Float32Array(L * ac);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - W / 2), b = Math.min(n, i + W / 2), k = (mean / ((e[b] - e[a]) / (b - a))) ** 0.35; for (let c = 0; c < ac; c++) x[i * ac + c] *= k; }
  for (let i = 0; i < L; i++) for (let c = 0; c < ac; c++) { const a = i / X * Math.PI / 2; y[i * ac + c] = i < X ? x[i * ac + c] * Math.sin(a) + x[(L + i) * ac + c] * Math.cos(a) : x[i * ac + c]; }
  for (let i = 0; i < y.length; i++) y[i] += over(i / ac / SR) * Math.sqrt(mean / ac);   // `over` is in units of the recording's own level
  save(name + '.mp3', again(y, ac), ac, lufs);
}
steady('rush', 360631, 4, 1, 'pan=mono|c0=c0,highpass=f=80', -19.5);   // one microphone of the pair: both together comb
steady('gurgle', 360631, 44, 1, 'pan=mono|c0=c1,highpass=f=150,lowpass=f=1800', -20.6);
steady('lap', 551436, 0, 1, 'highpass=f=380,highpass=f=380,lowpass=f=7000', -19.4);   // an engine hums somewhere below
steady('sea', 371169, 4, 2, 'highpass=f=110,lowpass=f=12000', -17);   // 2.4 dB under the baked one: it is denser, and would bury the slams in a storm
steady('rain', 572429, 199, 2, 'highpass=f=200,highpass=f=200', -14);   // on a lake, where it falls hardest
steady('deck', 'ID 1292', 1, 1, 'highpass=f=180', -21);   // drops on a tight sheet, as on a sprayhood
steady('clink', 360633, 2, 1, 'pan=mono|c0=c0,highpass=f=350', -17, (t) => 12 * baked.clink[0](t % 17));   // masts whistling and rattling; the clinks are far off, so the baked ones go on top

// the engine, recorded at 915 rpm. idle: whole cycles of it. load: the same strokes laid closer, 2200 rpm, so the block keeps its own ring. Recorded inside the engine box; the player hears it closed
{
  const x = cut(264864, 5, 40, 1, 'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=30,treble=g=-9:f=1600'), P = 0.13112 * SR, L = Math.round(CLIPS.idle * SR), X = Math.round(P * 2), y = new Float32Array(L);
  let best = -1, o = 0; for (let s = 0; s < P * 40; s += 3) { let a = 0, p = 0, q = 0; for (let i = 0; i < X; i += 7) { a += x[s + i] * x[s + L + i]; p += x[s + i] ** 2; q += x[s + L + i] ** 2; } if (a / Math.sqrt(p * q) > best) { best = a / Math.sqrt(p * q); o = s; } }
  for (let i = 0; i < L; i++) y[i] = i < X ? x[o + i] * i / X + x[o + L + i] * (1 - i / X) : x[o + i];
  console.log('idle: the ends match', best.toFixed(3)); save('idle.mp3', again(y, 1), 1, -23.9);
  const F = P / 4, G = CLIPS.load * SR / 512, z = new Float32Array(Math.round(CLIPS.load * SR)), A = Math.round(0.003 * SR), D = Math.round(F * 0.95); let t = 0;
  for (let j = 0; j < 512; j++) {   // each stroke from its loudest point, softly in and out
    let at = 0, pk = 0; for (let i = 0; i < F; i++) { const k = Math.round(t + i) + A, v = Math.abs(x[k] + x[k + 1] + x[k + 2] + x[k + 3]); if (v > pk) { pk = v; at = k; } }
    for (let i = -A; i < D; i++) z[(Math.round(j * G) + i + z.length) % z.length] += x[at + i] * (i < 0 ? 1 + i / A : Math.cos(Math.PI / 2 * i / D) ** 2);
    t += F;
  }
  save('load.mp3', again(z, 1), 1, -22.9);
}

// single claps of the cloth, in slots of 0.5 s, with the baked crack on top: this was a rug, sailcloth is stiffer
{
  const at = [0.9, 2.17, 10.83, 15.56, 17.13, 17.37, 17.68, 18.66], dur = [0.45, 0.45, 0.35, 0.45, 0.22, 0.29, 0.45, 0.24], S = SR / 2, y = new Float32Array(S * at.length);
  at.forEach((t, k) => { const x = cut(448975, t - 0.03, 0.5, 1, 'pan=mono|c0=c0,highpass=f=55,treble=g=9:f=1800'); let pk = 0; const n = dur[k] * SR; for (let i = 0; i < n; i++) x[i] *= Math.min(1, i / 300) * Math.min(1, (n - i) / (0.08 * SR)); for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(x[i])); for (let i = 0; i < n; i++) y[k * S + i] = 0.7 * x[i] / pk + 0.45 * baked.flog[k % 6]((i / SR - 0.025) * 1.06 ** (k / 6 | 0)); });
  save('flog.wav', y, 1, -23);
}

// the bow landing: small waves slapping a hull, slowed down, which makes them big ones: once for the slap, once much slower for the weight under it. Then foam from the bow wave.
// Slots of 2.4 s, silent at the end; every variant is as loud as the others
{
  const HITS = [[59.6, 0.45], [43.9, 0.5], [60.25, 0.35], [48.49, 0.4], [14.45, 0.42]], WASH = [7.4, 44.2, 24.5, 36.9, 71.8], S = 2.4 * SR, W = 0.02 * SR;   // where in the recordings, and how long
  const hit = HITS.map(([t, d]) => {   // [samples, its loudest moment]
    const x = cut(371169, t - 0.05, d + 0.05, 1, 'pan=mono|c0=c0,highpass=f=90'), n = x.length; let top = 0, at = 0;
    for (let i = 0; i + W < n; i += 50) { let q = 0; for (let k = 0; k < W; k++) q += x[i + k] ** 2; if (q > top) { top = q; at = i; } }
    return [x.map((v, i) => v / Math.sqrt(top / W) * Math.min(1, (n - i) / (0.4 * n)) ** 1.5), at];
  });
  const wash = WASH.map((t) => { const x = cut(360631, t, 3, 1, 'pan=mono|c0=c1,highpass=f=220,highpass=f=220'); let q = 0; for (const v of x) q += v * v; return x.map((v) => v / Math.sqrt(q / x.length)); });
  for (const [name, big, lufs] of [['slam1', 0, -27], ['slam2', 0.5, -23.5], ['slam3', 1, -20.5]]) {
    const N = CLIPS[name], y = new Float32Array(S * N), lp = (f) => 1 - Math.exp(-2 * Math.PI * f / SR), c = lp(190), h = lp(120);
    for (let k = 0; k < N; k++) {
      const [x, p] = hit[k], [X, P] = hit[(k + 2 * big) % N], ra = 0.85 - 0.3 * big, rb = 0.3 - 0.06 * big, a = slow(x, ra, p - 0.03 * SR * ra), b = slow(X, rb, P - 0.03 * SR * rb), w = slow(wash[k], 0.95 - 0.25 * big), rise = 0.1 + 0.16 * big, fall = 0.28 + 0.34 * big, z = new Float32Array(S);
      let l1 = 0, l2 = 0, l3 = 0, q = 0;
      for (let i = 0; i < S; i++) {
        const t = i / SR, soft = Math.min(1, t / 0.02), foam = t < rise ? Math.sin(Math.PI / 2 * t / rise) ** 2 : Math.exp(-(t - rise) / fall);
        l1 += (b(t) - l1) * c; l2 += (l1 - l2) * c;   // of the slow one only the bottom, and not for long: it must not ring
        z[i] = (soft * (a(t) + (1.6 + 1.6 * big) * l2 * Math.exp(-t / (0.1 + 0.12 * big))) + (0.3 + 0.15 * big) * foam * w(t)) * Math.min(1, Math.max(0, S - 0.08 * SR - i) / (0.3 * SR));
        l3 += (z[i] - l3) * h; q += (z[i] - l3) ** 2;
      }
      for (let i = 0; i < S; i++) y[k * S + i] = 0.02 * z[i] / Math.sqrt(q / S);
    }
    save(name + '.mp3', y, 1, lufs);
  }
}

// dolphins falling back into the sea: a big stone into a big tank. One recording, begun and played in three ways, each as loud as the others
{
  const S = 2.4 * SR, y = new Float32Array(S * CLIPS.splash), x = cut('ID 1521', 0, 3, 1, 'highpass=f=160,acompressor=threshold=0.05:ratio=3:attack=3:release=120,treble=g=4:f=1500');   // less of the tank's thump, more of the water falling back: at sea there is a hull rushing along as well
  [[0.12, 1], [0.31, 0.95], [0.12, 0.9]].forEach(([at, speed], k) => {   // the second one starts with the plunge
    const v = slow(x, speed, at * SR), z = Float32Array.from({ length: S }, (_, i) => v(i / SR) * Math.min(1, i / 200) * Math.min(1, Math.max(0, 2.2 - i / SR) / 0.9) ** 1.5); let q = 0; for (const w of z) q += w * w;
    z.forEach((w, i) => { y[k * S + i] = 0.05 * w / Math.sqrt(q / S); });
  });
  save('splash.mp3', y, 1, -24);
}

// the gas horn, one long blast: its own start, then from 0.3 s on it goes round for as long as it is held (audio.js, held). Evened out, or the round would be heard
{
  const L = Math.round(CLIPS.horn * SR), X = Math.round(0.03 * SR), E = Math.round(0.25 * SR), W = Math.round(0.05 * SR), x = cut('ID 1049', 0.042, 1.25, 1, 'highpass=f=150');
  const e = [0]; for (const v of x) e.push(e.at(-1) + v * v); const rms = (i) => Math.sqrt((e[i + W] - e[i - W]) / 2 / W), ref = rms(E);
  const f = (i) => x[i] * (i < W ? 1 : ref / rms(i)), at = (n) => { let a = 0, p = 0, q = 0; for (let i = n + E - X; i < n + E; i += 3) { a += f(i) * f(i - n); p += f(i) ** 2; q += f(i - n) ** 2; } return a / Math.sqrt(p * q); };
  let n = L; for (let k = L - 400; k < L + 400; k++) if (at(k) > at(n)) n = k;   // whole waves
  console.log('horn: the ends match', at(n).toFixed(3), 'at', (n / SR).toFixed(5), 's');
  save('horn.mp3', Float32Array.from({ length: n + Math.round(0.4 * SR) }, (_, i) => { const u = Math.min(1, Math.max(0, (i - (n + E - X)) / X)); return u < 1 ? f(i) * (1 - u) + (u && f(i - n) * u) : f(i - n); }), 1, -18);
}
