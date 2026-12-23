// "HOW TO RACE" overlay. createHowTo() -> { open(), close(), isOpen }.
// While open, key events are captured (capture phase, stopped) so the sim never sees them; Esc closes.
import { localize, tr } from './i18n.js';
const CSS = `
#howto{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;background:rgba(5,10,18,.45);font-family:inherit;color:var(--fg)}
#howto.open{display:flex}
#howto .card{position:relative;background:rgba(9,15,23,.94);border:1px solid var(--line);border-radius:var(--r);
  width:min(620px,92vw);max-height:84vh;overflow:auto;padding:18px 22px;font-size:13px;line-height:1.55}
#howto h2{margin:0 0 6px;font-size:22px;font-weight:200;letter-spacing:.2em}
#howto h3{margin:14px 0 3px;font-size:12px;letter-spacing:.12em;color:var(--acc)}
#howto p,#howto ul{margin:0;color:var(--dim)} #howto ul{padding-left:18px} #howto b{color:var(--fg);font-weight:600}
#howto kbd{color:var(--fg);background:rgba(255,255,255,.1);border:1px solid var(--line);border-radius:4px;padding:0 5px;font:inherit}
#howto .x{position:absolute;top:8px;right:12px;font-size:22px;line-height:1;background:none;border:0;color:var(--fg);cursor:pointer;width:44px;height:44px;padding:0}
#howto .scheme{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0 4px} #howto figure{flex:1 1 250px;margin:0;background:rgba(92,200,255,.07);border:1px solid var(--line);border-radius:8px;overflow:hidden}
#howto figcaption{padding:7px 12px 0;color:var(--fg);font-weight:600} #howto svg{display:block;width:100%} #howto .scheme text{font-size:11px;fill:#c3d0dc} #howto .scheme .hi{fill:#fff;font-weight:600}
#howto .flags{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:7px 18px;margin:8px 0 6px;color:var(--dim)} #howto .flags div{display:grid;grid-template-columns:34px 36px 1fr;gap:9px;align-items:center;line-height:1.35}
#howto .flags b{font-variant-numeric:tabular-nums} #howto .flags svg{width:36px;border-radius:2px} #howto .flags .dn{opacity:.4}`;
const BODY = `<button class="x" title="Close (Esc)">&times;</button><h2>HOW TO RACE</h2>
<div class="scheme"></div>
<h3>CALL / JOIN</h3><p>Press <kbd>B</kbd> or <b>CALL RACE</b> to call a race. Everyone online races together: the course, countdown and start are shared. While a race is running <kbd>B</kbd> does nothing - just sail to the line. Offline, the race is yours alone.
Late arrivals can still start: once the gun has gone, cross the line correctly (from the downwind side) and you are in - your time counts from the gun.</p>
<h3>THE START</h3><div class="flags"></div><ul><li>3:00 countdown, horn at 3:00, 2:00, 1:00, 0:30, 0:10 and the gun at 0:00. The clock on the committee boat's mast shows it too.</li>
<li>The line runs from the committee boat (orange flag) to the pin buoy. Wait on the <b>downwind</b> side, then sail over the line right after the gun.</li>
<li><b>OCS</b> (on course side): if your bow is over the line at the gun you must dip back below it and start again.</li></ul>
<h3>THE COURSE</h3><ul><li>Windward mark: leave it to <b>port</b>. Then sail down through the line to the leeward gate, round either yellow buoy, and go up to the windward mark again.</li>
<li>After the last windward mark, <b>finish downwind</b>: cross the start line from the course side.</li>
<li>The bright ring and the NEXT / LEG readouts show your next target.</li></ul>
<h3>PENALTIES</h3><p>Touch a buoy or the committee boat and you owe a <b>360&deg; turn</b>. A finish does not count until the turn is done.</p>
<h3>LEADERBOARD &amp; BEST TIME</h3><p>The board under the race panel ranks everybody: finishers by time, the rest by leg and distance to their next mark. You are highlighted. The race ends when all boats finish, 10 minutes after the first finisher, or 45 minutes after the start. Your best time is saved in this browser.</p>
<h3>SAILING TIPS</h3><ul><li>Upwind, steer about 40-45&deg; off the wind and tack (turn through the wind) to zig-zag toward the mark.</li>
<li>Downwind, hoist the spinnaker with <kbd>P</kbd> (or the SPINNAKER button) and bear away.</li>
<li>VHF channel 72 = race control calls. Channel 16 = talk to other players (hold <kbd>O</kbd>).</li>
<li>Press <kbd>/</kbd> for all controls.</li></ul>`;

// ---- the course from above, wind from the top; not to scale. The leg numbers are the ones the race panel counts (LEG 1/4).
const YOU = '#5cc8ff', ORANGE = '#ff6a1f', GOLD = '#ffd400';
const buoy = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="#0a1420" stroke-width="1.5"/>`;
const tip = (x, y, deg) => `<path d="M0-7 5 5 0 2-5 5Z" fill="${YOU}" transform="translate(${x} ${y})rotate(${deg})"/>`;
const leg = (x, y, n) => `<circle cx="${x}" cy="${y}" r="9" fill="${YOU}"/><text x="${x}" y="${y + 4}" text-anchor="middle" style="fill:#08111b;font-weight:700">${n}</text>`;
const say = (x, y, s, at = 'middle', cls = '') => s.split('/').map((l, i) => `<text x="${x}" y="${y + i * 13}" text-anchor="${at}" class="${cls}">${l}</text>`).join('');
const path = (d, more = '') => `<path d="${d}" fill="none" stroke="${YOU}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" ${more}/>`;
const yacht = (x, y, deg) => `<path d="M0-11C5-4 5 4 3.500 9H-3.500C-5 4-5-4 0-11Z" fill="#fff" stroke="#0a1420" transform="translate(${x} ${y})rotate(${deg})"/>`;
const chart = (title, line, extra) => `<figure><figcaption>${title}</figcaption><svg viewBox="0 0 270 350" role="img" aria-label="${title}">`
  + `<g stroke="#e8f1f8" stroke-width="2" fill="none"><path d="M246 14V52M240 44 246 53 252 44"/></g>${say(246, 68, tr('WIND'))}`
  + `<path d="M66 250H202" stroke="#fff" stroke-width="1.5" stroke-dasharray="5 4"/>${say(148, 244, line, 'start')}`
  + say(135, 16, tr('Windward mark'), 'middle', 'hi') + say(6, 60, tr('offset/mark'), 'start') + buoy(84, 64, 5, ORANGE) + buoy(135, 64, 7, ORANGE)
  + buoy(60, 250, 5, ORANGE) + say(44, 270, tr('Pin buoy')) + buoy(110, 300, 6, GOLD) + buoy(161, 300, 6, GOLD)
  + `<g transform="translate(210 250)"><path d="M0-17C6-9 6-2 5 12H-5C-6-2-6-9 0-17Z" fill="#17406b" stroke="#fff" stroke-width="1.3"/><path d="M0 0V-1H11V7H0Z" fill="${ORANGE}"/></g>` + say(224, 280, tr('Committee/boat')) + extra + '</svg></figure>';
const ROUND = 'L152 83C160 60 150 38 130 38H88C66 38 60 56 60 82L50 150';   // up the right side, round the mark with it to port, away down the left
const scheme = () => chart(tr('Start and first lap'), tr('start line'),
  '<path d="M8 254H262V342H8Z" fill="#fff" opacity=".05"/>' + path('M172 283 124 235 214 145' + ROUND + 'L128 272C136 288 134 306 142 318C152 332 182 326 183 300')
  + path('M134 300C132 318 124 326 112 326C96 326 88 316 88 302', 'stroke-dasharray="2 5"') + tip(169, 190, 45) + tip(107, 38, -90) + tip(90, 212, 147) + tip(183, 299, 0) + tip(88, 301, 0) + yacht(172, 283, -45)
  + leg(182, 66, 1) + leg(135, 300, 2) + say(12, 300, tr('wait on this/side for/the gun'), 'start') + say(148, 344, tr('Gate: round either buoy'), 'middle', 'hi'))
  + chart(tr('Last lap and finish'), tr('finish line'), path('M183 296 122 235 214 143' + ROUND + 'L122 262') + tip(169, 188, 45) + tip(107, 38, -90) + tip(76, 190, 147) + tip(124, 266, 147) + yacht(183, 296, -45)
  + leg(182, 66, 3) + leg(94, 266, 4) + say(135, 336, tr('Finish: cross the line downwind'), 'middle', 'hi'));
// ---- the flags she shows (course.js signals(), committee.js)
const flag = (d) => `<svg viewBox="0 0 36 24" aria-hidden="true">${d}</svg>`, plain = (c) => `<path d="M0 0H36V24H0Z" fill="${c}"/>`;
const F = plain('#f4f4f0') + '<path d="M18 2 33 12 18 22 3 12Z" fill="#cf1f2b"/>', PREP = plain('#1747a8') + '<path d="M11 7H25V17H11Z" fill="#f4f4f0"/>', RECALL = plain('#f4f4f0') + '<path d="M14.500 0H21.500V24H14.500ZM0 8.500H36V15.500H0Z" fill="#1747a8"/>';
const flags = () => [['3:00', F, tr('Class flag up')], ['2:00', PREP, tr('Preparatory flag up')], ['1:00', PREP, tr('Preparatory flag down: one minute'), 1], ['0:00', F, tr('Class flag down: go!'), 1],
  ['', plain('#ff5a00'), tr('Always up: this end of the line')], ['', RECALL, tr('You started too early: go back')], ['', plain('#1747a8'), tr('Finish here')]]
  .map(([t, d, s, down]) => `<div><b>${t}</b><span${down ? ' class="dn"' : ''}>${flag(d)}</span><span>${s}</span></div>`).join('');

export function createHowTo() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const ov = document.createElement('div'); ov.id = 'howto'; ov.innerHTML = '<div class="card" data-i18n="howto">' + BODY + '</div>'; localize(ov); ov.querySelector('.scheme').innerHTML = scheme(); ov.querySelector('.flags').innerHTML = flags(); document.body.appendChild(ov);
  let isOpen = false;
  const close = () => { isOpen = false; ov.classList.remove('open'); };
  const open = () => { dispatchEvent(new Event('blur')); isOpen = true; ov.classList.add('open'); };  // blur: main.js releases held keys
  ov.addEventListener('pointerdown', e => { e.stopPropagation(); if (e.target === ov) close(); });
  ov.querySelector('.x').addEventListener('click', close);
  for (const ev of ['keydown', 'keyup']) addEventListener(ev, e => {
    if (!isOpen) return;
    e.stopImmediatePropagation(); e.preventDefault();                 // capture phase on window: runs before main.js's listeners
    if (ev === 'keydown' && e.code === 'Escape') close();
  }, true);
  return { open, close, get isOpen() { return isOpen; } };
}
