// watch.js - the day/night disc of a wristwatch, in the status panel: a turning disc whose upper half shows through a window: the sun crosses it from sunrise to sunset, the moon from sunset to sunrise.
//   const watch = createWatch(parentEl);  watch.set(tod, az, el)   // hours 0..24; sun azimuth (rad from north, clockwise) and elevation (rad)
const PI = Math.PI, LAT = 43.17 * PI / 180;   // Hvar, as in daynight.js

// Disc angle in degrees: -90 sunrise, 0 noon, 90 sunset, 180 midnight. Day and night each take half a turn, whatever the season.
export function discAngle(az, el, lat = LAT) {
  const dec = Math.asin(Math.sin(lat) * Math.sin(el) + Math.cos(lat) * Math.cos(el) * Math.cos(az));
  const H = Math.atan2(-Math.sin(az) * Math.cos(el), (Math.sin(el) - Math.sin(lat) * Math.sin(dec)) / Math.cos(lat));   // hour angle: 0 noon, + afternoon
  const H0 = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(dec)))), h = Math.abs(H);                     // hour angle of sunset
  return Math.sign(H) * (h < H0 ? h / H0 * 90 : 90 + (h - H0) / (PI - H0) * 90);
}

const ray = (n, a, b, w) => Array.from({ length: n }, (_, i) => `<path d="M0 ${-a}V${-b}" stroke-width="${w}" transform="rotate(${i * 360 / n})"/>`).join('');
const STARS = [[-24, 10, .9], [-17, 21, .7], [-9, 11, .6], [11, 12, .7], [18, 20, .9], [25, 9, .6], [-29, 4, .5], [8, 30, .6], [-11, 30, .8]];

export function createWatch(parent) {
  parent.insertAdjacentHTML('beforeend', `<svg id="watch" viewBox="-50 -50 100 100" aria-hidden="true">
  <defs><linearGradient id="wRim" x2="0" y2="1"><stop stop-color="#8f9aa5"/><stop offset=".5" stop-color="#2b3138"/><stop offset="1" stop-color="#5c6670"/></linearGradient>
  <linearGradient id="wSky" gradientUnits="userSpaceOnUse" x1="0" y1="-34" x2="0" y2="34"><stop stop-color="#3f97dd"/><stop offset=".43" stop-color="#8ccbf0"/><stop offset=".5" stop-color="#f0955a"/><stop offset=".56" stop-color="#262b5c"/><stop offset="1" stop-color="#070d22"/></linearGradient>
  <clipPath id="wWin"><path d="M-34.3 2A34.4 34.4 0 1 1 34.3 2Z"/></clipPath></defs>
  <circle r="49" fill="url(#wRim)"/><circle r="45.5" fill="#0b1118"/>
  <g clip-path="url(#wWin)"><g class="disc"><circle r="35" fill="url(#wSky)"/>
    <g transform="translate(0 -22)" stroke="#ffd85e" stroke-linecap="round"><circle r="6" fill="#ffd85e" stroke="none"/>${ray(8, 8, 10, 1.5)}</g>
    <g fill="#e9eefc">${STARS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}<path transform="translate(0 22) rotate(180)" d="M2.5 -7.1A7.5 7.5 0 1 0 2.5 7.1A8 8 0 0 1 2.5 -7.1Z"/></g></g></g>
  <path d="M-34.3 2A34.4 34.4 0 1 1 34.3 2Z" fill="none" stroke="#8f9aa5" stroke-width=".8"/>
  <g stroke="#eef5fb" stroke-linecap="round">${ray(12, 38.5, 42, 1.4)}${ray(4, 37.5, 42, 2.6)}</g></svg>`);
  const disc = parent.lastElementChild.querySelector('.disc'); let last = -1;
  return { set(tod, az, el) {
    const q = Math.floor(tod * 240); if (q === last) return; last = q;   // redraw four times a game minute (twice a second)
    disc.setAttribute('transform', `rotate(${discAngle(az, el).toFixed(2)})`);
  } };
}
