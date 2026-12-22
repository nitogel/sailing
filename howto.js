// "HOW TO RACE" overlay + one-time hint toast. createHowTo() -> { open(), close(), isOpen }.
// While open, key events are captured (capture phase, stopped) so the sim never sees them; Esc closes.
const CSS = `
#howto{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;background:rgba(5,10,18,.45);font-family:inherit;color:var(--fg)}
#howto.open{display:flex}
#howto .card{position:relative;background:rgba(14,24,38,.85);border:1px solid var(--line);border-radius:14px;backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);
  box-shadow:0 8px 30px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.12);width:min(620px,92vw);max-height:84vh;overflow:auto;padding:18px 22px;font-size:13px;line-height:1.55}
#howto h2{margin:0 0 6px;font-size:18px;letter-spacing:.08em}
#howto h3{margin:14px 0 3px;font-size:12px;letter-spacing:.12em;color:var(--acc)}
#howto p,#howto ul{margin:0;color:var(--dim)} #howto ul{padding-left:18px} #howto b{color:var(--fg);font-weight:600}
#howto kbd{color:var(--fg);background:rgba(255,255,255,.1);border:1px solid var(--line);border-radius:4px;padding:0 5px;font:inherit}
#howto .x{position:absolute;top:8px;right:12px;font-size:22px;line-height:1;background:none;border:0;color:var(--fg);cursor:pointer;padding:2px 6px}
#hint{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:50;background:rgba(14,24,38,.8);border:1px solid var(--line);border-radius:10px;padding:8px 14px;font-size:12px;color:var(--fg);
  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:opacity .6s;max-width:90vw}
#hint button{font:inherit;color:var(--acc);background:none;border:0;cursor:pointer;text-decoration:underline;padding:0}`;
const BODY = `<button class="x" title="Close (Esc)">&times;</button><h2>HOW TO RACE</h2>
<h3>CALL / JOIN</h3><p>Press <kbd>B</kbd> or <b>CALL RACE</b> to call a race. Everyone online races together: the course, countdown and start are shared. While a race is running <kbd>B</kbd> does nothing - just sail to the line. Offline, the race is yours alone.
Late arrivals can still start: once the gun has gone, cross the line correctly (from the downwind side) and you are in - your time counts from the gun.</p>
<h3>THE START</h3><ul><li>3:00 countdown, horn at 3:00, 2:00, 1:00, 0:30, 0:10 and the gun at 0:00.</li>
<li>The line runs from the committee boat (orange flag) to the pin buoy. Wait on the <b>downwind</b> side, then sail over the line right after the gun.</li>
<li><b>OCS</b> (on course side): if your bow is over the line at the gun you must dip back below it and start again.</li></ul>
<h3>THE COURSE</h3><ul><li>Windward mark: leave it to <b>port</b>. Then the leeward gate (either yellow buoy), repeated per lap, ending upwind at the finish line (same line as the start).</li>
<li>The bright ring and the NEXT / LEG readouts show your next target.</li></ul>
<h3>PENALTIES</h3><p>Touch a buoy or the committee boat and you owe a <b>360&deg; turn</b>. A finish does not count until the turn is done.</p>
<h3>LEADERBOARD &amp; BEST TIME</h3><p>The board under the race panel ranks everybody: finishers by time, the rest by leg and distance to their next mark. You are highlighted. The race ends when all boats finish, 10 minutes after the first finisher, or 45 minutes after the start. Your best time is saved in this browser.</p>
<h3>SAILING TIPS</h3><ul><li>Upwind, steer about 40-45&deg; off the wind and tack (turn through the wind) to zig-zag toward the mark.</li>
<li>Downwind, hoist the spinnaker with <kbd>P</kbd> (or the SPINNAKER button) and bear away.</li>
<li>VHF channel 72 = race control calls. Channel 16 = talk to other players (hold <kbd>O</kbd>).</li>
<li>Press <kbd>/</kbd> for all controls.</li></ul>`;

export function createHowTo() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const ov = document.createElement('div'); ov.id = 'howto'; ov.innerHTML = '<div class="card">' + BODY + '</div>'; document.body.appendChild(ov);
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
  // one-time hint
  let seen = false; try { seen = !!localStorage.getItem('hint.seen'); } catch {}
  if (!seen) {
    const h = document.createElement('div'); h.id = 'hint'; h.innerHTML = 'New here? Press <b>/</b> for controls, or <button>HOW TO RACE</button>'; document.body.appendChild(h);
    const hide = () => { h.style.opacity = 0; setTimeout(() => h.remove(), 700); };
    h.querySelector('button').addEventListener('click', () => { hide(); open(); });
    setTimeout(hide, 14000);
    try { localStorage.setItem('hint.seen', '1'); } catch {}
  }
  return { open, close, get isOpen() { return isOpen; } };
}
