// i18n.js - English / Ukrainian. The English text in the code is the key, uk.js has the translations.
// The language is picked in index.html's <head> (the player's choice, else the browser's) and stays until a reload: main.js wires the switchers.
// tr('Too fast ({0} kn)', v)   'OUT|jib': what follows the | only tells two uses of one word apart
import uk from './uk.js';   // static on purpose: Safari and top-level await, see the end of index.html

const on = globalThis.document?.documentElement.lang === 'uk';
export const tr = (s, ...a) => ((on && uk[s]) || s.replace(/\|\w+$/, '')).replace(/\{(\d)\}/g, (_, i) => a[i]);

// translates HTML that is already in the page: texts and tooltips by their English, [data-i18n] as a whole
export function localize(root) {
  if (!on) return;
  for (const e of root.querySelectorAll('[data-i18n]')) e.innerHTML = uk[e.dataset.i18n];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, s = n.data.trim(); if (uk[s]) n.data = n.data.replace(s, () => uk[s]); }
  for (const a of ['title', 'aria-label', 'placeholder']) for (const e of root.querySelectorAll(`[${a}]`)) { const s = uk[e.getAttribute(a)]; if (s) e.setAttribute(a, s); }
}
if (on) { document.title = tr(document.title); localize(document.body); }
