// Ukrainian texts by their English originals (see i18n.js). i18n.test.mjs lists whatever is missing here.
// Left in English on purpose: SOG, COG, TWA... on the instruments, light characters on the chart, OCS / DNF, and what the VHF says aloud.
export default {
  // ---- index.html
  'Sailing Simulator Online – Free 3D Multiplayer Yacht Game': 'Симулятор вітрильника онлайн – безкоштовна 3D-гра про яхти',
  'Sailing Simulator – free 3D multiplayer yacht game': 'Симулятор вітрильника – безкоштовна 3D-гра про яхти з іншими гравцями',
  'Sail a realistic yacht in your browser: trim the main and jib with telltales, use the engine and fenders to moor in the marina, race other sailors live and talk on VHF channel 16. No install, no sign-up.':
    'Керуйте реалістичною яхтою просто в браузері: налаштовуйте грот і стаксель за чаклунками, швартуйтеся в марині під двигуном і з кранцями, змагайтеся з іншими наживо та розмовляйте на 16 каналі УКХ. Без встановлення та реєстрації.',
  'CHOOSE YOUR YACHT': 'ОБЕРІТЬ ЯХТУ',
  'Pick a boat and the name other sailors will see above it.': 'Оберіть яхту та ім’я, яке інші яхтсмени бачитимуть над нею.',
  'YACHT': 'ЯХТА', 'Yacht': 'Яхта', 'YOUR NAME': 'ВАШЕ ІМ’Я', 'Sailor': 'Моряк', 'SET SAIL': 'ВИЙТИ В МОРЕ',
  'Source on GitHub': 'Код на GitHub',
  'SEA': 'ВІТЕР', 'TIME': 'ЧАС', 'ONLINE': 'ОНЛАЙН', 'offline': 'офлайн', 'SHEET': 'ШКОТ',
  'SETUP': 'ПІДГОТОВКА', 'NEXT': 'ДАЛІ', 'LEG': 'ЕТАП', 'POS': 'МІСЦЕ', 'BEST': 'РЕКОРД', 'RESULT': 'РЕЗУЛЬТАТ',
  'Call a race for everyone online (B)': 'Оголосити гонку для всіх онлайн (B)', 'CALL RACE': 'ПОЧАТИ ГОНКУ', 'HOW TO RACE': 'ПРАВИЛА',
  'RESET': 'ПОЧАТИ СПОЧАТКУ', 'New start in open water, out of the race (R)': 'Новий старт на відкритій воді, поза гонкою (R)',
  'Wind (Q E Z X)': 'Вітер (Q E Z X)', 'STRENGTH': 'СИЛА', 'FROM': 'ЗВІДКИ', 'The same wind for everyone online.': 'Вітер спільний для всіх онлайн.',
  'Panels': 'Панелі', 'Sound': 'Звук', 'Radio (K)': 'Радіо (K)', 'VHF radio (U)': 'Рація УКХ (U)', 'Marina (4 5 6)': 'Марина (4 5 6)', 'Anchor (8 9)': 'Якір (8 9)',
  'Name and yacht': 'Ім’я, яхта, мова', 'Photo mode (Enter)': 'Режим фото (Enter)', 'Help: what is on the screen': 'Довідка: що є на екрані',
  'SOUND': 'ЗВУК', 'SKIPPER': 'ШКІПЕР', 'NAME': 'ІМ’Я',
  'Your name, shown above your boat to other players. Click to edit, Enter to save.': 'Ваше ім’я, його бачать інші гравці над вашою яхтою. Клацніть, щоб змінити, Enter – зберегти.',
  'YACHT (reloads)': 'ЯХТА (перезапуск)', 'LANGUAGE (reloads)': 'МОВА (перезапуск)',
  'Optimist 2.3 m': 'Оптиміст, 2,3 м', 'Sloop 10 m': 'Шлюп, 10 м', 'Hanse 460 14 m': 'Hanse 460, 14 м', 'Gipsy Moth IV 16.2 m': 'Gipsy Moth IV, 16,2 м', 'Maiden 17.7 m': 'Maiden, 17,7 м', 'Australia II 19.2 m': 'Australia II, 19,2 м', 'Bluenose 43.6 m': 'Bluenose, 43,6 м', 'Comanche 30.5 m': 'Comanche, 30,5 м', 'Endeavour J-class 39.6 m': 'Endeavour, клас J, 39,6 м',
  'HOTKEYS': 'КЛАВІШІ',
  help: `<kbd>Y</kbd> наступна яхта (з перезавантаженням)<br>
  <kbd>A</kbd>/<kbd>D</kbd> або <kbd>&larr;</kbd>/<kbd>&rarr;</kbd> стерно<br>
  <kbd>W</kbd>/<kbd>S</kbd> або <kbd>&darr;</kbd>/<kbd>&uarr;</kbd> вибрати / потравити шкоти &nbsp; з <kbd>Shift</kbd>: відтяжка гіка тугіше / вільніше<br>
  <kbd>Q</kbd>/<kbd>E</kbd> напрямок вітру &nbsp; <kbd>Z</kbd>/<kbd>X</kbd> сила вітру (кнопка вітру)<br>
  <kbd>1</kbd> рифи грота (повний/1/2/прибрано) &nbsp; <kbd>0</kbd> прибрати все &nbsp; <kbd>P</kbd> спінакер &nbsp; тримати <kbd>H</kbd>: гудок<br>
  тримати <kbd>2</kbd>/<kbd>3</kbd>: розкрутити / закрутити стаксель &nbsp; тримати <kbd>J</kbd>/<kbd>L</kbd>: каретка стакселя вперед / назад (твіст)<br>
  <kbd>I</kbd> двигун увімк./вимк. &nbsp; <kbd>T</kbd>/<kbd>G</kbd> газ &nbsp; <kbd>Space</kbd> нейтраль<br>
  <kbd>7</kbd> час доби: авто (спільний годинник) / день / ніч<br>
  <kbd>4</kbd> наступне місце <kbd>5</kbd> подати / віддати швартови <kbd>6</kbd> кранці (кнопка марини)<br>
  тримати <kbd>8</kbd>: віддати якір / травити ланцюг &nbsp; тримати <kbd>9</kbd>: вибирати (кнопка якоря)<br>
  <kbd>B</kbd> почати гонку (спільну для всіх онлайн; офлайн – самостійну) &nbsp; кнопка <b>ПРАВИЛА</b> на панелі гонки<br>
  гра з іншими: море і вітер спільні (<kbd>Q</kbd>/<kbd>E</kbd>/<kbd>Z</kbd>/<kbd>X</kbd> змінюють їх для всіх)<br>
  <kbd>N</kbd> карта <kbd>F</kbd> велика карта <kbd>V</kbd> вектори <kbd>=</kbd>/<kbd>-</kbd> масштаб карти <kbd>C</kbd> компас &nbsp; <kbd>M</kbd> вимкнути вітер і воду (або кнопка звуку) &nbsp; <kbd>R</kbd> почати спочатку, поза гонкою &nbsp; тягнути: огляд &nbsp; коліщатко: наближення<br>
  тримати <kbd>O</kbd>: говорити на 16 каналі УКХ (на будь-якій відстані) &nbsp; <kbd>\`</kbd> мікрофон (увімкнений = гукати яхтам поруч)<br>
  <kbd>\\</kbd> камера: позаду / за стерном / кіно &nbsp; <kbd>Tab</kbd> сховати / показати панелі<br>
  <kbd>Enter</kbd> або кнопка камери: режим фото (<kbd>Enter</kbd> зберігає, <kbd>Esc</kbd> повертає)<br>
  45 секунд без жодної дії: режим кіно, камера облітає вашу яхту; будь-яка клавіша, дотик або рух миші повертає до гри<br>
  <kbd>K</kbd> радіо <kbd>[</kbd>/<kbd>]</kbd> станція <kbd>;</kbd>/<kbd>'</kbd> гучність &nbsp; <kbd>U</kbd> рація <kbd>,</kbd>/<kbd>.</kbd> канал &nbsp; клацніть або прокрутіть прилади внизу, щоб змінити сторінку`,

  // ---- main.js
  'Calm': 'Штиль', 'Light air': 'Тихий', 'Light breeze': 'Легкий', 'Gentle breeze': 'Слабкий', 'Moderate breeze': 'Помірний', 'Fresh breeze': 'Свіжий', 'Strong breeze': 'Сильний',
  'Near gale': 'Міцний', 'Gale': 'Дуже міцний', 'Strong gale': 'Шторм', 'Storm': 'Сильний шторм', 'Violent storm': 'Жорстокий шторм', 'Hurricane force': 'Ураган',
  'AGROUND': 'НА МІЛИНІ', 'CAPSIZED': 'ПЕРЕКИНУЛИСЯ', 'EASE (S) / REEF (1)': 'ПОТРАВТЕ (S) / РИФ (1)', 'LET THE SHEET OUT (S) TO TURN AWAY': 'ПОТРАВТЕ ШКОТ (S), ЩОБ УВАЛИТИСЯ', '● {0} online': '● {0} онлайн',
  'Race in progress - join at the start': 'Гонка триває – приєднуйтеся на старті',
  'No deep water for a course here - sail away from the islands, press B': 'Тут замілко для дистанції – відійдіть від островів і натисніть B',
  'Race already in progress': 'Гонка вже триває', 'Bad course': 'Непридатна дистанція',
  'Wind': 'Вітер', 'Water': 'Вода', 'Boat': 'Яхта', 'wind sound': 'звук вітру', 'water sound': 'звук води', 'yacht sounds (engine, horn)': 'звуки яхти (двигун, гудок)',
  'Mute {0}': 'Вимкнути {0}', 'Unmute {0}': 'Увімкнути {0}',
  'W|mark': 'Н', 'G|mark': 'В', 'Pin': 'Пін', 'RC': 'ГК',   // on the chart: навітряний знак, ворота, пін-буй, судно гоночного комітету
  'Optimist': 'Оптиміст', '2.3 m · 1.1 m beam': '2,3 м · ширина 1,1 м', 'The boat most sailors started in, at the age of eight. One sail, one child, no engine but a paddle. Best under 20 knots of wind.': 'Човен, з якого у вісім років починає більшість яхтсменів. Одне вітрило, одна дитина, замість двигуна – весло. Найкраще до 20 вузлів вітру.',
  'Sloop': 'Шлюп', '10 m · 3.2 m beam': '10 м · ширина 3,2 м', 'Nimble and forgiving. Quick to tack. The best boat to learn on.': 'Спритний і вибачливий. Швидко робить оверштаг. Найкращий вибір для навчання.',
  '14 m · 4.8 m beam': '14 м · ширина 4,8 м', 'Modern cruiser-racer. More power and momentum, still easy to handle.': 'Сучасна круїзно-гоночна яхта. Потужніша та інертніша, але керувати нею все ще легко.',
  'Gipsy Moth IV': 'Gipsy Moth IV', '16.2 m · 3.2 m beam': '16,2 м · ширина 3,2 м', 'Francis Chichester sailed her alone around the world in 1966–67. Two masts, a long keel and a tiller.': 'На ній Френсіс Чичестер у 1966–67 роках сам обійшов навколо світу. Дві щогли, довгий кіль і румпель.',
  'Maiden': 'Maiden', '17.7 m · 5.0 m beam': '17,7 м · ширина 5,0 м', 'Raced around the world in 1989–90 by the first all-woman crew. Stiff and fast in a blow.': 'У 1989–90 роках на ній пройшла навколосвітню гонку перша повністю жіноча команда. Стійка і швидка у свіжий вітер.',
  'Australia II': 'Australia II', '19.2 m · 3.6 m beam': '19,2 м · ширина 3,6 м', 'Took the America’s Cup from New York in 1983, after 132 years. The secret was the wings on her keel.': 'У 1983 році забрала Кубок Америки з Нью-Йорка, де він пробув 132 роки. Секретом були крила на кілі.',
  'Bluenose': 'Bluenose', '43.6 m · 8.2 m beam': '43,6 м · ширина 8,2 м', 'The fishing schooner on Canada’s ten-cent coin. 258 tonnes under gaff sails: think well ahead.': 'Рибальська шхуна з канадської монети в десять центів. 258 тонн під гафельними вітрилами: думайте заздалегідь.',
  'Comanche': 'Comanche', '30.5 m · 7.8 m beam': '30,5 м · ширина 7,8 м', 'Record-breaking ocean racer. Swings her keel to windward and planes at over 20 knots.': 'Океанська гоночна яхта, що била рекорди. Відхиляє кіль на вітер і глісує швидше за 20 вузлів.',
  'Endeavour J-class': 'Endeavour, клас J', '39.6 m · 6.0 m beam': '39,6 м · ширина 6,0 м', 'Classic 1934 racer. Huge sails, long overhangs, slow to turn.': 'Класична гоночна яхта 1934 року. Величезні вітрила, довгі звиси, повільні повороти.',
  'The game reloads to switch yachts.': 'Щоб змінити яхту, гра перезавантажиться.',

  // ---- mobile.js
  'TILT': 'НАХИЛ', 'Steer by tilting the phone': 'Керувати нахилом телефона', 'SAILS': 'ВІТРИЛА', 'Sail and engine controls': 'Вітрила та двигун',
  'Rudder to port (hold)': 'Стерно ліворуч (тримайте)', 'Rudder to starboard (hold)': 'Стерно праворуч (тримайте)',
  'IN': 'ВИБРАТИ', 'Sheet in (hold)': 'Вибрати шкоти (тримайте)', 'EASE': 'ТРАВИТИ', 'Ease the sheet (hold)': 'Потравити шкоти (тримайте)',

  // ---- tour.js
  'What is on the screen': 'Що є на екрані', 'Welcome aboard': 'Вітаємо на борту',
  'Hold the arrows to steer. IN pulls the sails in, EASE lets them out. Drag to look around.': 'Тримайте стрілки, щоб кермувати. ВИБРАТИ підтягує вітрила, ТРАВИТИ відпускає. Проведіть пальцем, щоб роззирнутися.',
  'Steer with {0} {1}. Pull the sails in with {2}, let them out with {3}. Drag to look around, scroll to zoom.': 'Кермуйте клавішами {0} {1}. {2} підтягує вітрила, {3} відпускає. Тягніть мишею, щоб роззирнутися, прокручуйте, щоб наблизити.',
  'ALL KEYS': 'УСІ КЛАВІШІ', 'SET OFF': 'ВПЕРЕД', 'SHOW ME': 'ПОКАЖІТЬ', 'SKIP': 'ПРОПУСТИТИ', 'DONE': 'ГОТОВО',
  'Rudder': 'Стерно', 'Hold to steer left or right.': 'Тримайте, щоб повертати ліворуч чи праворуч.',
  'Tilt': 'Нахил', 'Steer by turning the phone like a wheel.': 'Кермуйте, повертаючи телефон, як штурвал.',
  'Sheets': 'Шкоти', 'IN pulls the sails in, EASE lets them out. Sail towards the wind: pull in. Away from it: let out.': 'ВИБРАТИ підтягує вітрила, ТРАВИТИ відпускає. Йдете до вітру – вибирайте, від вітру – травіть.',
  'Telltales': 'Чаклунки', 'Ribbons that show the wind on the sail. Streaming straight back: good. Lifting or drooping: use {0} or steer a little.': 'Стрічки, що показують вітер на вітрилі. Летять рівно назад – добре. Піднімаються чи опадають – {0} або трохи підкермуйте.',
  'IN / EASE': 'ВИБРАТИ / ТРАВИТИ',
  'Instruments': 'Прилади', 'Wind and boat speed. On the wind dial, orange is the wind you feel: you cannot sail straight into it. Tap a display to change it.': 'Вітер і швидкість яхти. Помаранчева стрілка – вітер, який ви відчуваєте: прямо проти нього йти не можна. Торкніться приладу, щоб змінити його.',
  'Wind, boat speed, heading, depth. On the wind dial, orange is the wind you feel: you cannot sail straight into it. Click a display to change it.': 'Вітер, швидкість яхти, курс, глибина. Помаранчева стрілка – вітер, який ви відчуваєте: прямо проти нього йти не можна. Клацніть прилад, щоб змінити його.',
  'Status': 'Стан', 'Wind strength, time, players online. SHEET is how far the sails are let out.': 'Сила вітру, час, гравці онлайн. ШКОТ – наскільки потравлені вітрила.',
  'Races': 'Гонки', 'Shows the way to the start. CALL RACE starts one for everybody online.': 'Показує шлях до старту. ПОЧАТИ ГОНКУ запускає її для всіх онлайн.',
  'Next mark': 'Наступний знак', 'The way to the start line or the next buoy, and how far.': 'Напрямок і відстань до стартової лінії чи наступного буя.',
  'Chart': 'Карта', 'You, the race marks and the depths. ⤢ makes it big.': 'Ви, знаки дистанції та глибини. ⤢ збільшує її.', 'You, the race marks and the depths. ⤢ makes it big, + and − zoom.': 'Ви, знаки дистанції та глибини. ⤢ збільшує її, + і − змінюють масштаб.',
  'Compass': 'Компас', 'The way your bow points.': 'Куди дивиться ніс яхти.',
  'Sails': 'Вітрила', 'Make the mainsail smaller in strong wind, roll the jib away, hoist the spinnaker. STOW takes everything down.': 'Зменшіть грот у сильний вітер, закрутіть стаксель, підніміть спінакер. ПРИБРАТИ знімає все.',
  'Sails and engine': 'Вітрила та двигун', 'Swaps the displays for the sail buttons and the engine lever.': 'Замінює прилади кнопками вітрил і важелем двигуна.',
  'Engine': 'Двигун', 'Tap the top to start it. Lever up: ahead, down: astern.': 'Натисніть угорі, щоб запустити. Важіль угору – вперед, униз – назад.',
  'Lights and horn': 'Вогні та гудок', 'Hold HORN to sound it.': 'Тримайте ГУДОК, щоб сигналити.',
  'Day and night': 'День і ніч', 'Sun by day, moon by night. A whole day takes 48 minutes.': 'Удень сонце, вночі місяць. Доба триває 48 хвилин.',
  'Buttons': 'Кнопки', 'Microphone': 'Мікрофон', 'Talk to the boats near you.': 'Розмова з яхтами поруч.',
  'Menu': 'Меню', 'Races, reset, wind, sound, radio, marina, anchor, your name and yacht, photos and this help.': 'Гонки, новий старт, вітер, звук, радіо, марина, якір, ваше ім’я, яхта та мова, фото і ця довідка.',
  'Wind: strength and direction': 'Вітер: сила й напрямок', 'Microphone: talk to boats near you': 'Мікрофон: розмова з яхтами поруч', 'Sounds on and off': 'Увімкнути чи вимкнути звуки', 'Music radio': 'Музичне радіо', 'VHF: talk to everybody': 'Рація: розмова з усіма',
  'Marina: berths, lines, fenders': 'Марина: місця, швартови, кранці', 'Anchor': 'Якір', 'Your name and yacht': 'Ваше ім’я, яхта, мова', 'Photo mode': 'Режим фото', 'This help': 'Ця довідка',

  // ---- howto.js
  'Windward mark': 'Навітряний знак', 'offset/mark': 'відвідний/знак', 'Pin buoy': 'Пін-буй', 'Committee/boat': 'Судно/комітету', 'Start and first lap': 'Старт і перше коло', 'Last lap and finish': 'Останнє коло і фініш',
  'start line': 'старт', 'finish line': 'фініш', 'wait on this/side for/the gun': 'чекайте/сигналу з/цього боку', 'Gate: round either buoy': 'Ворота: обійдіть будь-який буй', 'Finish: cross the line downwind': 'Фініш: перетніть лінію за вітром',
  'Class flag up': 'Прапор класу піднято', 'Preparatory flag up': 'Підготовчий прапор піднято', 'Preparatory flag down: one minute': 'Підготовчий прапор спущено: одна хвилина', 'Class flag down: go!': 'Прапор класу спущено: старт!',
  'Always up: this end of the line': 'Завжди піднятий: тут край лінії', 'You started too early: go back': 'Ви стартували зарано: поверніться', 'Finish here': 'Фініш тут',
  'Close (Esc)': 'Закрити (Esc)',
  howto: `<button class="x" title="Закрити (Esc)">&times;</button><h2>ПРАВИЛА ГОНКИ</h2>
<div class="scheme"></div>
<h3>ЯК ПОЧАТИ</h3><p>Натисніть <kbd>B</kbd> або <b>ПОЧАТИ ГОНКУ</b>. Усі, хто онлайн, змагаються разом: дистанція, відлік і старт спільні. Поки гонка триває, <kbd>B</kbd> не діє – просто йдіть до лінії. Офлайн ви змагаєтеся самі.
Стартувати можна й із запізненням: після сигналу перетніть лінію правильно (з підвітряного боку) – і ви в гонці, а час рахується від сигналу.</p>
<h3>СТАРТ</h3><div class="flags"></div><ul><li>Відлік 3:00, гудок на 3:00, 2:00, 1:00, 0:30, 0:10 і стартовий сигнал на 0:00. Його показує й годинник на щоглі судна комітету.</li>
<li>Лінія проходить від судна гоночного комітету (помаранчевий прапор) до пін-буя. Чекайте з <b>підвітряного</b> боку і перетинайте лінію одразу після сигналу.</li>
<li><b>OCS</b> (фальстарт): якщо в момент сигналу ніс за лінією, поверніться за неї та стартуйте знову.</li></ul>
<h3>ДИСТАНЦІЯ</h3><ul><li>Навітряний знак залишайте з <b>лівого борту</b>. Далі вниз за вітром через лінію до підвітряних воріт, обійдіть будь-який жовтий буй – і знову вгору до навітряного знака.</li>
<li>Після останнього навітряного знака <b>фінішуйте за вітром</b>: перетніть стартову лінію з боку дистанції.</li>
<li>Яскраве кільце та рядки ДАЛІ / ЕТАП показують наступну ціль.</li></ul>
<h3>ШТРАФИ</h3><p>Торкнулися буя чи судна комітету – зробіть <b>оберт на 360&deg;</b>. Без нього фініш не зараховується.</p>
<h3>ТАБЛИЦЯ ТА РЕКОРД</h3><p>Таблиця під панеллю гонки показує всіх: спершу тих, хто фінішував, за часом, решту – за етапом і відстанню до наступного знака. Вас виділено. Гонка закінчується, коли фінішують усі, через 10 хвилин після першого фінішу або через 45 хвилин після старту. Ваш найкращий час зберігається в цьому браузері.</p>
<h3>ПОРАДИ</h3><ul><li>Проти вітру тримайте 40-45&deg; до нього та йдіть зигзагом до знака, роблячи оверштаги (повороти носом через вітер).</li>
<li>За вітром підніміть спінакер клавішею <kbd>P</kbd> (або кнопкою СПІНАКЕР) і увалюйтеся.</li>
<li>72 канал УКХ – оголошення гоночного комітету (англійською). 16 канал – розмова з іншими гравцями (тримайте <kbd>O</kbd>).</li>
<li>Натисніть <kbd>/</kbd>, щоб побачити всі клавіші.</li></ul>`,

  // ---- race.js
  'Start line': 'Стартова лінія', 'Windward mark (to port)': 'Навітряний знак (лівим бортом)', 'Leeward gate': 'Підвітряні ворота', 'Finish line': 'Фінішна лінія',
  'Course laid. Press B to start the countdown': 'Дистанцію встановлено. Натисніть B, щоб почати відлік',
  'Class flag up. Course: {0}{1}Sail to the downwind side of the line.': 'Прапор класу піднято. {0}{1}Ідіть на підвітряний бік лінії.', 'shortened, ': 'Дистанцію скорочено. ', 'rotated {0} deg. ': 'Дистанцію повернуто на {0}°. ',
  'Race over - press B to call a new race': 'Гонку завершено – натисніть B, щоб почати нову',
  'Race called by {0}. Class flag up - be on the downwind side of the line.': 'Гонку оголошує {0}. Прапор класу піднято – будьте з підвітряного боку лінії.',
  'Race in progress - cross the line to start (late start)': 'Гонка триває – перетніть лінію, щоб стартувати (із запізненням)',
  'Race is over': 'Гонку завершено', 'Race ended': 'Гонка закінчилася',
  'Touched mark - do a 360 turn': 'Торкнулися знака – зробіть оберт на 360°', 'Penalty turn complete': 'Штрафний оберт виконано',
  'Prep flag up': 'Підготовчий прапор піднято', 'One minute': 'Одна хвилина', '30 seconds': '30 секунд',
  'OCS - return': 'OCS – поверніться за лінію', 'Start! Cross the line and head upwind': 'Старт! Перетинайте лінію та йдіть проти вітру', 'Cleared - now cross the line to start': 'Добре, тепер перетніть лінію, щоб стартувати',
  'Started - go upwind, leave the windward mark to port': 'Ви стартували – йдіть проти вітру, навітряний знак залиште з лівого борту',
  'Windward mark rounded - to the finish': 'Навітряний знак обійдено – до фінішу', 'Windward mark rounded - run to the gate': 'Навітряний знак обійдено – за вітром до воріт', 'Gate rounded - back upwind': 'Ворота пройдено – знову проти вітру',
  'Finish not counted - do your 360 turn first': 'Фініш не зараховано – спершу зробіть оберт на 360°', 'Finished - new best time!': 'Фініш – новий рекорд!', 'Finished!': 'Фініш!',
  'Press B to set up a race': 'Натисніть B, щоб підготувати гонку', 'FINISHED': 'ФІНІШ', 'RACE OVER': 'ГОНКУ ЗАВЕРШЕНО', 'COUNTDOWN': 'ВІДЛІК', 'SETUP - press B': 'ПІДГОТОВКА – натисніть B',
  'RACING': 'ГОНКА', 'RACING - OCS': 'ГОНКА – OCS', 'RACING - PENALTY': 'ГОНКА – ШТРАФ', 'Start': 'Старт', 'kn': 'вуз', 'km': 'км', 'm': 'м', 'nm': 'миль',

  // ---- leaderboard.js
  'LEADERBOARD': 'ТАБЛИЦЯ', 'called by {0}': 'оголошує {0}', 'start': 'старт', 'leg {0}/{1}': 'етап {0}/{1}', 'Boats appear here once they cross the line': 'Яхти з’являться тут, щойно перетнуть лінію',

  // ---- instruments.js
  'WIND': 'ВІТЕР', 'TRUE WIND': 'ІСТИННИЙ ВІТЕР', 'kn  ° from': 'вуз  °', 'collecting…': 'збір даних…', '5 min': '5 хв', 'DEPTH': 'ГЛИБИНА', 'SHALLOW': 'МІЛКО',
  'S|side': 'П', 'P|side': 'Л', 'TGT UP': 'ЦІЛЬ ПРОТИ', 'TGT DN': 'ЦІЛЬ ЗА', 'ERR': 'ВІДХ',
  'HEEL': 'КРЕН', 'PITCH': 'ДИФЕРЕНТ', 'LEEWAY': 'ДРЕЙФ', 'Heel +S / −P': 'Крен +П / −Л', 'RUDDER': 'СТЕРНО',
  'SAILS / ENG': 'ВІТРИЛА / ДВИГУН', 'MAIN': 'ГРОТ', 'JIB': 'СТАКСЕЛЬ', 'JIB|ins': 'СТАКС', 'SPIN': 'СПІНАКЕР', 'ENGINE': 'ДВИГУН', 'THROTTLE': 'ГАЗ',
  'Full': 'Повн.', 'Reef 1': 'Риф 1', 'Reef 2': 'Риф 2', 'Down': 'Приб.', 'vang {0}%': 'відт {0}', 'car mid': 'кар. сер.', 'car F{0}': 'кар. Н{0}', 'car A{0}': 'кар. К{0}',
  'down': 'прибрано', 'hoist': 'підйом', 'collapse': 'склався', 'drawing': 'працює', 'OFF': 'ВИМК', 'STARTING': 'ПУСК', 'rpm': 'об/хв', 'F|gear': 'ВП', 'R|gear': 'ЗХ', 'N|gear': 'Н',
  'RACE': 'ГОНКА', 'no race (B)': 'гонки немає (B)', 'START': 'СТАРТ', 'FINISH': 'ФІНІШ', 'LEG {0}': 'ЕТАП {0}', 'finished': 'фініш', 'TRIP': 'ПРОЙДЕНО', 'AVG': 'СЕР', 'MAX': 'МАКС',

  // ---- throttle.js
  'Engine: drag the lever (T / G keys, Space = neutral). Double-click = neutral.': 'Двигун: тягніть важіль (клавіші T / G, Space – нейтраль). Подвійне клацання – нейтраль.',
  'Paddle: drag the lever for harder strokes (T / G keys, Space = stop)': 'Весло: тягніть важіль, щоб гребти сильніше (клавіші T / G, Space – стоп)', 'PADDLING': 'ГРЕБЕМО', 'PADDLE OFF': 'БЕЗ ВЕСЛА',
  'ENGINE OFF': 'ДВИГ. ВИМК', 'STARTING…': 'ПУСК…', '{0} RPM': '{0} ОБ/ХВ', 'AHD': 'ВПЕР', 'AST': 'НАЗ', 'NEUTRAL': 'НЕЙТРАЛЬ', 'AHEAD {0}%': 'ВПЕРЕД {0}%', 'ASTERN {0}%': 'НАЗАД {0}%',
  'Mainsail: full / reef 1 / reef 2 / down (key 1)': 'Грот: повний / риф 1 / риф 2 / прибрано (клавіша 1)', 'Jib: unfurl / furl (hold 2 / 3 for partial)': 'Стаксель: розкрутити / закрутити (тримайте 2 / 3, щоб частково)',
  'VANG': 'ВІДТЯЖКА', 'Boom vang: eased / half / hard (Shift + W / S for anything between)': 'Відтяжка гіка: вільно / наполовину / туго (Shift + W / S для проміжних значень)',
  'SPINNAKER': 'СПІНАКЕР', 'Spinnaker: hoist / douse (key P)': 'Спінакер: підняти / прибрати (клавіша P)', 'ALL SAILS': 'УСІ ВІТРИЛА', 'Stow all sails / set them again (key 0)': 'Прибрати всі вітрила / поставити знову (клавіша 0)',
  'FULL': 'ПОВНИЙ', 'REEF 1': 'РИФ 1', 'REEF 2': 'РИФ 2', 'DOWN': 'ЗНЯТО', 'OUT|jib': 'СТОЇТЬ', 'FURLED': 'ЗАКРУЧ.', 'UP': 'СТОЇТЬ', 'HOISTING': 'ПІДЙОМ', 'DOUSING': 'ПРИБИР.', 'EASED': 'ВІЛЬНО', 'HARD': 'ТУГО', 'SET SAILS': 'ПОСТАВИТИ', 'STOW': 'ПРИБРАТИ',
  'LIGHTS': 'ВОГНІ', 'Navigation lights on / off': 'Навігаційні вогні', 'HORN': 'ГУДОК', 'Hold to sound the horn (key H)': 'Тримайте, щоб сигналити (клавіша H)', 'ON': 'УВІМК',

  // ---- radio.js, vhf.js, voice.js
  'Radio power': 'Увімкнути радіо', 'Previous station': 'Попередня станція', 'Next station': 'Наступна станція', 'STEREO': 'СТЕРЕО', 'TUNING': 'ПОШУК', 'NO SIGNAL': 'НЕМАЄ СИГНАЛУ', 'BUFFER': 'БУФЕР',
  'INTERSHIP SAFETY': 'БЕЗПЕКА МІЖ СУДНАМИ', 'INTERSHIP': 'МІЖ СУДНАМИ', 'CALL/LEISURE': 'ВИКЛИК/ДОЗВІЛЛЯ', 'COAST GUARD OPS': 'БЕРЕГОВА ОХОРОНА', 'PORT OPS': 'ПОРТ', 'BRIDGE-BRIDGE': 'МІСТОК-МІСТОК', 'PORT OPS 2': 'ПОРТ 2',
  'DISTRESS/CALL': 'ЛИХО/ВИКЛИК', 'SAR WORKING': 'РЯТУВАЛЬНИКИ', 'YACHT WORKING': 'ЯХТИ', 'RACE CTRL': 'ГОНОЧНИЙ КОМІТЕТ', 'PORT/MARINA': 'ПОРТ/МАРИНА', 'WEATHER': 'ПОГОДА',
  'VHF power': 'Увімкнути рацію', 'hold O': 'тримайте O', 'PTT (hold O) - ch 16': 'ГОВОРИТИ (тримайте O) – к. 16',
  'Microphone (`)': 'Мікрофон (`)', 'Microphone permission denied': 'Немає доступу до мікрофона', 'Mic muted - click or ` to talk to nearby boats': 'Мікрофон вимкнено – клацніть або `, щоб говорити з яхтами поруч', 'Mic live (shout) - click or ` to mute': 'Мікрофон увімкнено (вас чують поруч) – клацніть або `, щоб вимкнути',

  // ---- marina.js
  'Visitor B7 (finger berth)': 'Гостьове B7 (біля понтона)', 'Visitor A7 (finger berth)': 'Гостьове A7 (біля понтона)', 'Fuel / visitor quay (alongside)': 'Паливний / гостьовий причал (лагом)', 'Superyacht quay (alongside)': 'Причал для суперяхт (лагом)',
  'MARINA': 'МАРИНА', 'Marina': 'Марина', 'GO TO MARINA': 'ДО МАРИНИ', 'Teleport to the harbour entrance, under engine, sails stowed': 'Перенестися до входу в гавань, під двигуном, вітрила прибрано',
  'TARGET': 'МІСЦЕ', '4 NEXT': '4 НАСТУПНЕ', 'Cycle target berth (4)': 'Обрати інше місце (4)', 'LINES': 'ШВАРТОВИ', 'not secured': 'не закріплено', 'SECURED {0}': 'ЗАКРІПЛЕНО {0}',
  '5 THROW LINES': '5 ПОДАТИ ШВАРТОВИ', '5 CAST OFF': '5 ВІДДАТИ ШВАРТОВИ', 'Throw / cast off mooring lines (5)': 'Подати / віддати швартови (5)', 'FENDERS': 'КРАНЦІ', 'STOWED': 'ПРИБРАНО', 'OUT': 'ЗА БОРТОМ', '6 FENDERS': '6 КРАНЦІ', 'Fenders out / stowed (6)': 'Кранці за борт / прибрати (6)',
  marina: `Підходьте повільно під двигуном (важіль на нейтраль / назад – зважайте, що гвинт заносить корму). Заходьте між червоним (ліворуч) і зеленим (праворуч) вогнями, цільтеся в зелений контур, зупиніться рівно (&lt; 0.5 вуз) і натисніть <b>5</b>, щоб подати швартови. Кранці за бортом (<b>6</b>) пом’якшують дотики.`,
  'Hard contact! ({0} kn)': 'Сильний удар! ({0} вуз)', 'Target: {0}': 'Місце: {0}', 'Fenders out': 'Кранці за бортом', 'Fenders stowed': 'Кранці прибрано',
  'At the harbour entrance - sail down, paddle in hand. Aim between the lights.': 'Ви біля входу в гавань: вітрило спущене, весло в руках. Цільтеся між вогнями.', 'At the harbour entrance - engine on, sails stowed. Aim between the lights.': 'Ви біля входу в гавань – двигун працює, вітрила прибрано. Прямуйте між вогнями.',
  'Not in a berth - bring the boat inside the green outline first': 'Ви не на місці – спершу заведіть яхту в зелений контур', 'Too fast to throw lines ({0} kn, max 0.5)': 'Зашвидко, щоб подати швартови ({0} вуз, найбільше 0.5)', 'Not aligned with the berth ({0} deg off, max {1})': 'Яхта стоїть криво (відхилення {0}°, найбільше {1}°)',
  'Lines secured': 'Швартови закріплено', 'Lines cast off': 'Швартови віддано', 'Harbour entered - mooring timer running': 'Ви в гавані – час швартування пішов', 'Fenders still out - stow them (6) when under way': 'Кранці досі за бортом – на ходу їх прибирають (6)',
  'Score': 'Бали', 'Entrance to lines': 'Від входу до швартовів', 'n/a (started inside)': '– (почали всередині)', 'Max contact speed': 'Найсильніший дотик', 'Contacts (hard)': 'Дотики (удари)', 'Alignment error': 'Відхилення', '{0} deg, {1} m off-centre': '{0}°, {1} м від осі',
  'Fenders': 'Кранці', 'out before entering (+5)': 'вивішено до входу (+5)', 'not out at entry': 'не вивішено до входу', ', left out at sea (-5)': ', не прибрано в морі (-5)', 'CLOSE': 'ЗАКРИТИ', 'CAST OFF': 'ВІДДАТИ ШВАРТОВИ',

  // ---- anchor.js
  'ANCHOR': 'ЯКІР', 'GO TO THE BAY': 'ДО БУХТИ', 'Teleport to the anchorage, under engine, sails stowed': 'Перенестися на якірну стоянку, під двигуном, вітрила прибрано', '8 LOWER': '8 ВІДДАТИ', 'Hold to lower the anchor / pay out chain (hold 8)': 'Тримайте, щоб віддати якір / травити ланцюг (клавіша 8)',
  '9 HEAVE IN': '9 ВИБИРАТИ', 'Hold to heave in (hold 9)': 'Тримайте, щоб вибирати ланцюг (клавіша 9)', 'BOW TO BED': 'НІС – ДНО', 'CHAIN / SCOPE': 'ЛАНЦЮГ : ГЛИБИНА', 'PULL / GRIP': 'ТЯГА / ТРИМАННЯ', 'Anchoring bay': 'Якірна бухта',
  '{0} m, {1}': '{0} м, {1}', '> 50 m': '> 50 м', 'sand': 'пісок', 'rock': 'скеля', 'stowed': 'прибрано', '{0} kN': '{0} кН',
  'Too deep to anchor here: {0} m of chain on board.': 'Тут заглибоко для якоря: на борту {0} м ланцюга.', 'Shallow enough. Turn into the wind and stop the boat.': 'Глибина підходить. Станьте проти вітру та зупиніть яхту.', 'Stopped: hold 8 to lower the anchor.': 'Стоїмо: тримайте 8, щоб віддати якір.',
  'All chain out and no bottom. Heave in (9).': 'Увесь ланцюг витравлено, а дна немає. Вибирайте (9).', 'Hanging, {0} m above the seabed.': 'Якір висить за {0} м над дном.',
  'DRAGGING: the chain pulls the anchor up. Ease the engine, pay out more (8).': 'ЯКІР ПОВЗЕ: ланцюг тягне його вгору. Зменште газ і потравіть ще (8).', 'DRAGGING on rock. Heave in and try the sandy bay.': 'ЯКІР ПОВЗЕ по скелі. Вибирайте та спробуйте піщану бухту.', 'DRAGGING too fast to bite. Throttle to neutral.': 'ЯКІР ПОВЗЕ зашвидко, щоб забрати. Газ на нейтраль.', 'Digging in...': 'Якір забирає…',
  'Drift back and pay out chain to 5:1 ({0} m).': 'Дрейфуйте назад і травіть ланцюг до 5:1 ({0} м).', 'SET: tested to {0} kN. Engine to neutral, you are anchored.': 'ЯКІР ТРИМАЄ: перевірено до {0} кН. Газ на нейтраль, ви на якорі.',
  'Chain coming tight: build up astern slowly to 60 %, then hold it.': 'Ланцюг натягується: повільно додайте задній хід до 60 % і тримайте.', 'Now set it: once the chain leads ahead, go gently astern.': 'Тепер закріпіть якір: коли ланцюг піде вперед, дайте малий назад.',

  // ---- camera.js, daynight.js
  'PHOTO': 'ФОТО', 'mm': 'мм', 'Back to sailing (Esc)': 'Назад до гри (Esc)', 'Close photo mode': 'Закрити режим фото', 'Lens': 'Об’єктив', 'Exposure': 'Експоз.', 'Tilt|photo': 'Нахил', 'Time': 'Час', 'Water on the lens': 'Краплі на об’єктиві', 'Camera shake while sailing': 'Тремтіння камери під час гри', 'SAVE PHOTO': 'ЗБЕРЕГТИ ФОТО',
  'Drag to look, WASD / arrows to move, Q / E down / up, wheel to zoom. Enter saves, Esc returns.': 'Тягніть, щоб роззирнутися, WASD / стрілки – рух, Q / E – вниз / вгору, коліщатко – наближення. Enter зберігає, Esc повертає.',
  'The world is paused.': 'Світ на паузі.', 'Live: your boat keeps sailing.': 'Наживо: ваша яхта йде далі.',
  'Time: AUTO (a day lasts {0} min)': 'Час: АВТО (доба триває {0} хв)', 'Time: DAY (fixed 12:30)': 'Час: ДЕНЬ (завжди 12:30)', 'Time: NIGHT (fixed 23:00)': 'Час: НІЧ (завжди 23:00)', 'DAY': 'ДЕНЬ', 'NIGHT': 'НІЧ',

  // ---- minimap.js, map.js
  'Maximise / minimise chart': 'Збільшити / зменшити карту', 'Zoom in': 'Наблизити', 'Zoom out': 'Віддалити', 'OVERSTOOD': 'ЗА ЛЕЙЛАЙНОМ', 'on layline': 'на лейлайні',
  'Split': 'Спліт', 'Trogir': 'Трогір', 'Omiš': 'Оміш', 'Makarska': 'Макарська', 'Supetar': 'Супетар', 'Milna': 'Мілна', 'Bol': 'Бол', 'Sutivan': 'Сутіван', 'Stari Grad': 'Старі Град', 'Jelsa': 'Єлса', 'Vis (town)': 'Віс (місто)', 'Komiža': 'Коміжа', 'Maslinica': 'Маслиниця',
  'Hvar (town)': 'Хвар (місто)', 'Brač': 'Брач', 'Hvar': 'Хвар', 'Vis': 'Віс', 'Šolta': 'Шолта', 'Čiovo': 'Чіово', 'Biševo': 'Бішево', 'Šćedro': 'Щедро', 'Korčula': 'Корчула', 'Pakleni': 'Паклені', 'Biokovo': 'Біоково',
  'Brački kanal': 'Брацька протока', 'Hvarski kanal': 'Хварська протока', 'Viški kanal': 'Віська протока', 'Splitska vrata': 'Сплітські Ворота', 'Kaštelanski zaljev': 'Каштеланська затока',
};
