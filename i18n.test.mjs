// node i18n.test.mjs - every text on the screen has a Ukrainian translation
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import uk from './uk.js';
import { tr } from './i18n.js';
import { PLACES } from './map.js';

assert.equal(tr('OUT|jib'), 'OUT', 'English drops the context');
assert.equal(tr('{1} of {0}', 'a|b', '{0}'), '{0} of a|b', 'values go in untouched');

const SAME = /^(#?[\d.:%°\s\u2212+×&;-]*|English|Українська|S[OT][GW]|COG|TW[SDA]|AWS|HDG|VMG|BRG|DTM|TWA —|°M|CH|DW|TX|RX|HI|16\/9|(CH|SQL|VOL)[▼▲]|Endeavour|Hanse 460|[A-Z]|\W|Language \/ Мова)$/;   // the same in both languages
const used = new Map(), use = (s, where) => { if (!SAME.test(s.trim())) used.set(s, where); };
const STR = /'((?:[^'\\]|\\.)*)'/g, unq = s => s.replace(/\\(.)/g, '$1');
for (const f of readdirSync('.').filter(f => /^[a-z].*\.js$/.test(f) && !['uk.js', 'i18n.js', 'worker.js'].includes(f))) {
  const src = readFileSync(f, 'utf8');
  if (!src.includes("from './i18n.js'")) continue;
  for (const m of src.matchAll(/\btr\(/g)) {   // literals inside tr(...)
    let i = m.index + 3, d = 1, q = false; const a = i;
    for (; d && i < src.length; i++) { const c = src[i]; if (q) { if (c === '\\') i++; else if (c === "'") q = false; } else if (c === "'") q = true; else if (c === '(') d++; else if (c === ')') d--; }
    for (const [, s] of src.slice(a, i - 1).replace(/=== '\w+'/g, '').matchAll(STR)) use(unq(s), f);
  }
  if (src.includes('localize(') && f !== 'howto.js') html(src.replace(/<(\w+)[^<>]*data-i18n.*?<\/\1>/gs, ''), f);
}
function html(s, f) {   // texts and tooltips in markup
  for (const [, t] of s.matchAll(/<\w[^<>]*>([^<>{}$']+)(?=<)/g)) use(t.trim(), f);
  for (const [, t] of s.matchAll(/\b(?:title|aria-label|placeholder)="([^"$]+)"/g)) use(t.replace('\\`', '`'), f);
}
const lits = (f, re) => { for (const [, s] of readFileSync(f, 'utf8').matchAll(re)) use(unq(s), f); };
const page = readFileSync('index.html', 'utf8');
html(page.slice(page.indexOf('<header')).replace(/<(script|noscript|svg)\b.*?<\/\1>/gs, '').replace(/<div class="hbody".*?<\/div>/s, '').replace(/<div id="loader".*?<\/div>/s, ''), 'index.html');
use(page.match(/<title>(.*?)</)[1], 'index.html');
// texts that reach tr() through a variable
lits('main.js', /\b(?:name|spec|desc): '([^']+)'/g); lits('main.js', /'([A-Z][a-z ]+)'(?=[^\n]*(?:Strong breeze|Hurricane))/g);
lits('instruments.js', /\bcap\(g, '([^']+)'/g); lits('instruments.js', /\bcap\(g, '[^']+', '([^']+)'/g); lits('instruments.js', /\b(?:small\(g|row\(\d+), '([^']+)'/g); lits('instruments.js', /'(down|hoist|collapse|drawing|OFF|STARTING|SHALLOW|START|FINISH|TIME|TGT UP|TGT DN)'/g);
lits('throttle.js', /\bmk\('([^']+)'/g); lits('throttle.js', /\bmk\('[^']+', '([^']+)'/g); lits('throttle.js', /'((?:[A-Z]{2,}(?: \d| SAILS)?)(?:\|jib)?)'(?=[^\n]*(?:;|,))/g);
lits('mobile.js', /\bbtn\(\w, '([^']+)'/g); lits('mobile.js', /'([A-Z][^']+\(hold\)|IN|EASE|Steer by[^']+|Sail and[^']+)'/g);
lits('vhf.js', /\[\d+, '([A-Z][^']+)'\]/g); lits('worker.js', /\bdeny\('([^']+)'/g); lits('marina.js', /\{ id: '\w+', name: '([^']+)'/g);
const tour = readFileSync('tour.js', 'utf8');
for (const [, s] of tour.slice(tour.indexOf('const items ='), tour.indexOf('const CSS')).matchAll(STR)) if (/^[A-Z]/.test(s)) use(unq(s), 'tour.js');
for (const p of PLACES) use(p.name, 'map.js');

const missing = [...used].filter(([s]) => !uk[s]);
assert.deepEqual(missing, [], 'no Ukrainian for these');
const holes = s => [...s.matchAll(/\{\d\}/g)].map(String).sort().join();
for (const [en, s] of Object.entries(uk)) if (!/^(help|howto|marina)$/.test(en)) assert.equal(holes(s), holes(en), en);
console.log('i18n ok:', used.size, 'texts');
