// Yacht radio ("магнітола"): Ukrainian stations from radioplayer.ua, played with a plain <audio>.
// Keys: K power, [ / ] station, ; / ' volume. Panel buttons do the same.
const STATIONS = [["ЄДИНІ НОВИНИ","https://online-news.radioplayer.ua/RadioNews"],["Радіо БАЙРАКТАР","https://tavr.tvstitch.com/RadioBayraktar"],["Хіт FM","https://tavr.tvstitch.com/HitFM"],["Radio ROKS","https://online.radioroks.ua/RadioROKS"],["Kiss FM","https://tavr.tvstitch.com/KissFM"],["Radio Relax","https://tavr.tvstitch.com/RadioRelax"],["Мелодія FM","https://tavr.tvstitch.com/MelodiaFM"],["Наше Радіо","https://tavr.tvstitch.com/NasheRadio"],["Radio Jazz","https://online.radiojazz.ua/RadioJazz"],["Classic Radio","https://online.classicradio.ua/ClassicRadio"],["Люкс ФМ","https://icecast.luxnet.ua/lux_mp3"],["Радіо МАКСИМУМ","https://icecast.luxnet.ua/maximum_mp3"],["Radio NOSTALGIE","https://icecast.luxnet.ua/nostalgie_mp3"],["Радіо NV","https://online-radio.nv.ua/radionv.mp3"],["Армія FM","https://icecast.armyfm.com.ua:8443/ArmyFM"],["Країна ФМ","https://live2.radioec.com.ua/kiev128s.mp3"],["Українське Радіо","https://radio.ukr.radio/ur1-mp3-m"],["Радіо Промінь","https://radio2.ukr.radio/ur2-mp3-m"],["Радіо Культура","https://radio.ukr.radio/ur3-mp3-m"],["Громадське Радіо","https://hromadske.radio/radio_https_upstream"],["Шлягер FM","https://cast.brg.ua/shanson_main_public_mp3_hq"],["Power FM","https://cast.brg.ua/powerfm_main_public_mp3_hq"],["DJ FM","https://cast.brg.ua/djfm_main_public_mp3_hq"],["Magic Radio","https://cast.brg.ua/business_main_public_mp3_hq"],["Радіо П'ятниця","https://cast.mediaonline.net.ua/radiopyatnica320"],["Авторадіо","https://cast.mediaonline.net.ua/avtoradio320"],["Ми - Україна","https://cast.mediaonline.net.ua/wau320"],["Radio M","https://live.radiom.ua/stream_mp3"],["Київ FM","https://cdn.vsnw.net:8943/kyiv_fm_128k"],["FM Галичина","https://stream320.galychyna.fm/RadioPlayer"],["Львівська Хвиля","https://onair.lviv.fm:8443/lviv.fm"],["Люкс ФМ (Львів)","https://icecast.luxnet.ua/luxlviv_mp3_320"],["Дуже Радіо","https://ipradio.net:8443/duzheHD"],["Радіо ПЕРШЕ","https://live.radio1.com.ua/liveradio320"],["Радіо Трек","https://cast.radiotrek.rv.ua:8433/MP3_128"],["Сфера-ФМ","https://cdn-br2.live-tv.cloud/sferarvFM/320k/icecast.audio"],["Західний Полюс","https://online.z-polus.info/hq"],["Буковинська Хвиля","https://100.cv.ua:8443/play2"],["Радіо 10","https://stream.chv.ua:8443/acc.mp3"],["Радіо C4","https://radio.c4.com.ua:8443/320"],["Тернопільська Хвиля","https://onair.lviv.fm:8443/ternopil.fm"],["Радіо Такт","https://play.radiotakt.com.ua/"],["Місто над Бугом","https://stream.mistonadbugom.com.ua/radiomistonadbugom"],["Радіо NovaLine","https://stream.novaline.net.ua/Novaline_128"],["MFM","https://radio.mfm.ua/online128"],["Радіо Накипіло","https://radiostream.nakypilo.ua/full"],["Слобожанське ФМ","https://globalic.stream:1810/stream"],["Інформатор ФМ","https://main.inf.fm:8101/;"],["ТІМ FM","https://tim-fm.tim.ua/mp3"],["Радіо XON","https://audio.x-on.com.ua:8443/x-on.mp3"],["Радіо БУГ","https://radio.bug.fm:8000/radioBug"],["Радіо Мегаполіс","https://cast.megapolis.fm/listen/kryvyi_rih/radio.mp3"],["Радіо Кривбас","https://onair.kryvbas.fm/RadioKryvbas"],["TopRadio","https://stream.topradio.in.ua/topradio.mp3"],["Бліц ФМ","https://stream.blits-fm.ua/stream128"],["Богуслав-FM","https://complex.in.ua/b320"],["Подільське Радіо","https://podilske.com:8013/p-radio"],["Твоє Радіо","https://complex.in.ua/tvoeRadio"],["Стрий ФМ","https://beta.telelan.com.ua/stryi-fm_mp3"],["Фреш ФМ","https://mu.telelan.com.ua/fresh-fm_mp3"],["Голос Стрия","https://complex.in.ua/struy320"],["Радіо Смак","https://ipradio.net:8443/radiosmakHD"],["Золочів ФМ","https://ipradio.net:8443/zolochivHD"],["Броди ФМ","https://complex.in.ua/brodyHD"],["Вільне Радіо Королівського Міста","https://cast108372.customer.uar.net/live320"],["Жидачів ФМ","https://complex.in.ua/zhudachivHD"],["YANTARNE.FM","https://complex.in.ua/yantarne320"],["Радіо Сяйво","https://stream.ntktv.ua/syaivo.mp3"],["Надвірна ФМ","https://trk-nadvirna.com/radio.php"],["Radio7","https://media2.streambrothers.com:8048/stream"],["Захід ФМ+","https://radio.zfm.com.ua:8443/zfm_128"],["Говорить Новодністровськ","https://online-novodnistrovsk.pp.ua:8443/playHD"],["RELIFE FM","https://stream.relife.media/mp3-320"],["Вишня FM","https://stream.vshn.media/source"],["РАДІОПІХОТА","https://online.pihota.fm/listen/pihota/320"],["Радіо Хартія","https://a9.asurahosting.com/listen/radio_khartia/radio.mp3"],["Гуляй Радіо","https://tavr.tvstitch.com/GuliayRadio"],["Music Radio","https://tavr.tvstitch.com/MusicRadio"],["Radio Gold","https://tavr.tvstitch.com/RadioGold"],["Radio Italiana","https://tavr.tvstitch.com/RadioItaliana"],["Flash Radio","https://tavr.tvstitch.com/FlashRadio"],["Radio Black","https://tavr.tvstitch.com/RadioBlack"],["K-pop Radio","https://tavr.tvstitch.com/KpopRadio"],["Радіо Інді.UA","https://tavr.tvstitch.com/RadioIndieUA"],["Radio Ritmo Latino","https://tavr.tvstitch.com/RadioRitmoLatino"],["Радіоточка","https://radio.ukr.radio/ur5-mp3"],["Радіо Кордон","https://radio.dpsu.gov.ua/"],["Радіо Шансон","https://cast.brg.ua/newshanson_main_public_mp3_hq"],["Бізнес Радіо","https://cast.brg.ua/businessradio_main_public_mp3_hq"],["Lounge FM","https://cast.mediaonline.net.ua/loungefm320"],["NRJ Radio","https://cast.mediaonline.net.ua/nrj320"],["Radio SKOVORODA","https://stream.radioskovoroda.com:8443/radioskovoroda"],["Ми з України","https://stream4.nadaje.com:9889/lux"],["Радіо Сільпо","https://stream.radio.silpo.ua/silpo"],["Хіт FM Українські хіти","https://tavr.tvstitch.com/HitFM_Ukr"],["Хіт FM Найбільші хіти","https://tavr.tvstitch.com/HitFM_Best"],["Хіт FM Сучасні хіти","https://tavr.tvstitch.com/HitFM_Top"],["Radio ROKS Український рок","https://tavr.tvstitch.com/RadioROKS_Ukr"],["Radio ROKS Новий рок","https://tavr.tvstitch.com/RadioROKS_NewRock"],["Radio ROKS Classic Rock","https://tavr.tvstitch.com/RadioROKS_ClassicRock"],["Radio ROKS Hard'n'Heavy","https://tavr.tvstitch.com/RadioROKS_HardnHeavy"],["Radio ROKS Рок-Балади","https://tavr.tvstitch.com/RadioROKS_Ballads"],["Kiss FM Ukrainian","https://tavr.tvstitch.com/KissFM_Ukr"],["Kiss FM Deep","https://tavr.tvstitch.com/KissFM_Deep"],["Kiss FM Digital","https://tavr.tvstitch.com/KissFM_Digital"],["Radio Relax Christmas","https://online.radiorelax.ua/RadioRelax_Christmas"],["Radio Relax Українською","https://tavr.tvstitch.com/RadioRelax_Ukr"],["Radio Relax International","https://tavr.tvstitch.com/RadioRelax_Int"],["Radio Relax Cafe","https://tavr.tvstitch.com/RadioRelax_Cafe"],["Radio Relax Instrumental","https://tavr.tvstitch.com/RadioRelax_Instrumental"],["Мелодія FM International","https://tavr.tvstitch.com/MelodiaFM_Int"],["Мелодія FM Disco","https://tavr.tvstitch.com/MelodiaFM_Disco"],["Мелодія FM Romantic","https://tavr.tvstitch.com/MelodiaFM_Romantic"],["Наше Радіо УкрТоп100","https://online.nasheradio.ua/NasheRadio_Ukr"],["Radio Jazz Christmas","https://online.radiojazz.ua/RadioJazz_Christmas"],["Radio Jazz FromUA","https://tavr.tvstitch.com/RadioJazz_Ukr"],["Radio Jazz Gold","https://tavr.tvstitch.com/RadioJazz_Gold"],["Radio Jazz Light","https://tavr.tvstitch.com/RadioJazz_Light"],["Radio Jazz Cover","https://tavr.tvstitch.com/RadioJazz_Cover"],["Radio Jazz Groove","https://tavr.tvstitch.com/RadioJazz_Groove"],["Люкс ФМ Українські Хіти","https://lux.radio.tvstitch.com/ukrayinski-hiti-sd"],["Люкс ФМ Сучасні Хіти","https://lux.radio.tvstitch.com/suchasni-hiti-sd"],["Люкс ФМ Золоті Хіти","https://lux.radio.tvstitch.com/zoloti-hiti-sd"],["Люкс ФМ Chill & Relax","https://lux.radio.tvstitch.com/chill-sd"],["DJ FM Dance","https://cast.brg.ua/djfmdance_main_public_mp3_hq"]];

import { tr, localize } from './i18n.js';
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem('radio.' + k); localStorage.setItem('radio.' + k, v); } catch {} };

export function createRadio() {
  const audio = new Audio(); audio.preload = 'none';
  let on = false, idx = +(store('idx') || 2) % STATIONS.length, vol = +(store('vol') || 0.6), msg = '', msgT = 0, noiseCtx;

  const box = document.createElement('div');
  box.innerHTML = `
<style>
#radio{pointer-events:auto;width:248px;box-sizing:border-box;padding:8px 10px 10px;border-radius:var(--r);
  background:var(--metal);border:1px solid var(--line);
  font:11px/1.2 ui-monospace,Menlo,monospace;color:#a9bac8;user-select:none}
#radio .lcd{background:#06141e;border:1px solid #000;border-radius:5px;padding:5px 7px;height:34px;overflow:hidden;
  color:#8fdcff;text-shadow:0 0 6px rgba(92,200,255,.6);box-shadow:inset 0 0 8px #000}
#radio.off .lcd{color:#17303f;text-shadow:none}
#radio .top{display:flex;justify-content:space-between;font-size:10px;opacity:.85}
#radio .name{font-size:14px;white-space:nowrap;margin-top:3px}
#radio .row{display:flex;gap:5px;margin-top:7px;align-items:center}
#radio button{flex:1;min-height:28px;font:inherit;color:#ccd;background:linear-gradient(#3a3e46,#24272d);border:1px solid #000;border-radius:3px;
  padding:3px 0;cursor:pointer;box-shadow:inset 0 1px 0 #555}
#radio button:active{background:#1b1d22}
#radio .pwr{color:#f66}#radio:not(.off) .pwr{color:var(--acc)}
#radio .vol{flex:2;height:5px;background:#06141e;border:1px solid #000;border-radius:3px;overflow:hidden}
#radio .vol i{display:block;height:100%;background:var(--acc)}
</style>
<div id="radio" class="off">
  <div class="lcd"><div class="top"><span class="ch"></span><span class="st"></span></div><div class="name"></div></div>
  <div class="row"><button class="pwr" title="K" aria-label="Radio power"><svg class="ic" aria-hidden="true"><use href="#i-power"/></svg></button><button data-d="-1" title="[" aria-label="Previous station"><svg class="ic" aria-hidden="true"><use href="#i-left"/></svg></button><button data-d="1" title="]" aria-label="Next station"><svg class="ic" aria-hidden="true"><use href="#i-right"/></svg></button>
  <button data-v="-1" title=";">−</button><div class="vol"><i></i></div><button data-v="1" title="'">+</button></div>
</div>`;
  localize(box); document.body.appendChild(box);
  const el = box.querySelector('#radio'), $ = s => el.querySelector(s);

  function draw() {
    el.classList.toggle('off', !on);
    $('.ch').textContent = `CH ${String(idx + 1).padStart(3, '0')}/${STATIONS.length}`;
    $('.st').textContent = !on ? tr('OFF') : msg || (audio.paused ? '' : tr('STEREO'));
    $('.name').textContent = on ? STATIONS[idx][0] : '';
    $('.vol i').style.width = vol * 100 + '%';
  }
  function hiss() {   // short tuning static between stations
    try {
      noiseCtx ||= new AudioContext();
      const n = noiseCtx.sampleRate * 0.35, b = noiseCtx.createBuffer(1, n, noiseCtx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) * 0.25 * vol;
      const s = noiseCtx.createBufferSource(); s.buffer = b; s.connect(noiseCtx.destination); s.start();
    } catch {}
  }
  function tune() {
    msg = tr('TUNING'); draw();
    if (!on) { audio.pause(); return; }
    hiss();
    audio.src = STATIONS[idx][1]; audio.volume = vol;
    audio.play().catch(() => { msg = tr('NO SIGNAL'); draw(); });
    store('idx', idx);
  }
  audio.addEventListener('playing', () => { msg = ''; draw(); });
  audio.addEventListener('waiting', () => { msg = tr('BUFFER'); draw(); });
  audio.addEventListener('error', () => { if (on) { msg = tr('NO SIGNAL'); draw(); } });

  const api = {
    power() { on = !on; if (on) tune(); else { audio.pause(); audio.removeAttribute('src'); audio.load(); } draw(); },
    step(d) { idx = (idx + d + STATIONS.length) % STATIONS.length; if (on) tune(); else draw(); },
    volume(d) { vol = Math.min(1, Math.max(0, Math.round((vol + d * 0.1) * 10) / 10)); audio.volume = vol; store('vol', vol); draw(); },
  };
  $('.pwr').onclick = api.power;
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => api.step(+b.dataset.d));
  el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => api.volume(+b.dataset.v));
  el.addEventListener('mousedown', e => e.stopPropagation());   // don't orbit the camera when pressing buttons
  addEventListener('keydown', e => {
    if (e.repeat && e.code === 'KeyK') return;
    if (e.code === 'KeyK') api.power();
    else if (e.code === 'BracketLeft') api.step(-1);
    else if (e.code === 'BracketRight') api.step(1);
    else if (e.code === 'Semicolon') api.volume(-1);
    else if (e.code === 'Quote') api.volume(1);
  });
  draw();
  return api;
}
