// Live race leaderboard (inside the #race panel). rankEntries is pure + unit-tested (leaderboard.test.mjs).
// entry: {i:id, n:name, l:legIdx, o:ocs, p:penalty, f:finishMs (0 = racing), x:dnf}. dist(entry) = metres to its next mark.
import { tr } from './i18n.js';
export function rankEntries(entries, dist = () => Infinity) {
  const d = new Map(entries.map(e => [e, e.f || e.x ? 0 : dist(e)]));
  return [...entries].sort((a, b) => (!!a.x - !!b.x) || (!a.f - !b.f) || ((a.f && b.f) ? a.f - b.f : (b.l - a.l) || (d.get(a) - d.get(b)) || a.i - b.i));
}
const hms = ms => { const s = ms / 1000, m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0'); };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

export function createLeaderboard(root) { // root: container element (#rBoard)
  let last = '';
  return {
    update(snap, meId, dist, legCount) {
      const rows = snap && snap.e.length ? rankEntries(snap.e, dist) : [];
      const html = !snap ? '' : `<div class="bh">${tr('LEADERBOARD')} <span>${esc(tr('called by {0}', snap.by))}</span></div>` + (rows.length ? rows.map((e, k) =>
        `<div class="br${e.i === meId ? ' me' : ''}"><b>${k + 1}</b><i>${esc(e.n)}</i><span>${e.f ? hms(e.f) : e.x ? 'DNF' : e.l < 1 ? tr('start') : tr('leg {0}/{1}', e.l, legCount)}</span><u>${e.o ? 'OCS' : e.p ? '360' : ''}</u></div>`).join('')
        : `<div class="br"><i>${tr('Boats appear here once they cross the line')}</i></div>`);
      if (html !== last) {
        last = html; root.innerHTML = html; root.style.display = html ? '' : 'none';
        const k = rows.findIndex(e => e.i === meId), pos = document.getElementById('rPos'); if (pos) pos.textContent = k < 0 ? '--' : `${k + 1}/${rows.length}`;
      }
    },
  };
}
