# Проверка Edinstvo Glass #1–#4

## Стенд

Соберите кандидат и три релиза из тегов. Стенд открывается по адресу
[http://127.0.0.1:4173/demo/optics.html](http://127.0.0.1:4173/demo/optics.html).
Под каждой сценой показаны движок, тип и размер подложки. Выбор **Fixed
parameters** подставляет один набор оптических свойств во все сравниваемые
сборки. Снимите флажок **Use material dispersion** для контрольного кадра
с нулевой дисперсией. Ползунок меняет направление света. Скролл внутри
рамки двигает фон под неподвижной капсулой и панелью. Нижние фигуры можно
перетаскивать и соединять.

```sh
npm ci
npm run build
node test/prepare-optics.mjs
node demo/serve.mjs
```

Фото в сцене снято экипажем Apollo 17 и доступно как материал NASA.
[The Blue Marble, NASA Johnson Space Center](https://science.nasa.gov/resource/the-blue-marble/).
Динамика линзы, свет и реакция на взаимодействие ориентированы на описание
Liquid Glass в WWDC25. [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/).

## #4. Источник, fallback и восстановление

- На 1.1.6 Chromium нарисовал красный canvas, переключился на CSS после
  синтаксической ошибки селектора и остался на CSS после смены источника.
  Кандидат сохраняет CSS до успешного кадра и показывает синие пиксели
  на том же элементе после исправления. Явный `invalidate()` повторяет
  захват после отсутствовавшего селектора и временного сбоя DOM-capture.
  WebGL с `source=auto` отдельно проверен на сплошной подложке 1×1.
  [Результат 1.1.6](chrome-1.1.6-recovery.json) · [кандидат](chrome-dpr1.json).
- В изолированной копии сборки сайта `edinstvo-glass-site@7395277` круг
  на оранжевой сетке проверен с 1.1.6 и кандидатом при 1280×900, DPR 1.
  В кандидате `source=auto` нашёл canvas 920×2991. Центральный пиксель
  совпал с явно указанным canvas и с 1.1.6: RGBA (250, 114, 55, 255).
  В этой конфигурации потеря источника не воспроизвелась. Плотная
  заливка видна при исправном WebGL, а пресет Clear делает края заметнее.
  [1.1.6](playground-baseline-auto.jpg) · [кандидат](playground-candidate-auto.jpg) ·
  [Clear](playground-candidate-clear.jpg) · [диагностика](playground-chrome.json).
- Эмуляция forced colors в Chrome активировала CSS с системными цветами
  и скрыла канвас. После снятия эмуляции WebGL восстановился.
  [Результат](chrome-forced-colors.json).

## #2. Regular и Clear

- Сравнение использует одну 44 px капсулу и широкую панель на сетке,
  светлом, тёмном и фотографическом фоне. Кадры при DPR 1 и 2 включают
  нативные настройки релизов, одинаковый набор свойств, два пресета и
  движение фона после поворота света. [Сетка](dpr1-grid-regular-clear.jpg) ·
  [светлый](dpr1-light-regular-clear.jpg) · [тёмный](dpr1-dark-regular-clear.jpg) ·
  [фото](dpr1-photo-regular-clear.jpg) · [скролл](dpr2-scrolled-light.jpg).
- На сетке при DPR 1 максимальное краевое смещение панели при одинаковых
  свойствах выросло с 4,02 CSS px в 1.1.4 до 5,65 в 1.1.5. В 1.1.6
  нативные настройки уже дают 5,65 CSS px, против 0,41 в 1.1.4.
  Кадр кандидата с нативными настройками совпал по замерам с 1.1.6.
  Потеря геометрической силы линзы при переходе между этими версиями
  на стенде не воспроизвелась. [Кадры 1.1.4 и 1.1.5](dpr1-grid-1.1.4-fixed-1.1.5-fixed.jpg) ·
  [1.1.6 и кандидат](dpr1-grid-1.1.6-native.jpg).
- Regular даёт 11,58 CSS px краевого смещения, Clear даёт 14,37 CSS px
  при DPR 1. Центр Clear ближе по цвету к исходной сетке: средняя разница
  5,20 из 255 на канал против 24,21 у Regular. Clear сохраняет детали и
  использует локальную подложку под текстом на фото. На проверенной
  светлой панели доля полностью белых внутренних сэмплов Clear не
  превышала 0,19%. Свойства обоих пресетов можно переопределять.
  [Метрики](browser-metrics.json).
- В тесте на движущейся панели медиана вызова `Renderer.draw` была
  0,1 мс у обоих вариантов при DPR 1 и 0,2 мс при DPR 2. P90 для
  1.1.6 и Regular составил 2,1 и 4,3 мс при DPR 1, 4,0 и 9,8 мс
  при DPR 2. Это время вызова в тестовом Chromium, включая возможное
  ожидание GPU. Хвост кадров требует отдельной проверки на боевом GPU.
  [Замеры](browser-metrics.json).

## #3. Переходы

- Масштаб, профиль края и направленный свет формируются вместе.
  Ограниченная фаза композитинга действует у момента полного скрытия.
  Переключение show → hide → show завершает и вытесненные промисы.
  При reduced motion сразу используется конечное состояние. После
  успокоения отрисовка прекращается.
- В роликах слева 1.1.6, справа кандидат с теми же нативными настройками.
  Контрольные кадры сняты через каждые 40 мс по виртуальным часам.
  [Светлый фон](motion-light.mp4) · [тёмный фон](motion-dark.mp4) ·
  [слияние после перетаскивания](motion-merge-grid.jpg) ·
  [проверка reduced motion](chrome-reduced-motion.json).

## #1. Первый запуск

- [Цельный пример](../../examples/first-glass/index.html) и [README](../../README.md)
  используют опубликованный `@edinstvo/glass@1.1.6`. В двух чистых папках
  прошли статический запуск через import map, запуск через Vite 6.4.5 и
  `npx vite build`. При отключении WebGL подпись видна на светлой CSS-подложке,
  регистрируется тот же элемент, канвас рендера скрыт.
  [WebGL](quickstart-no-build-webgl.jpg) · [CSS](quickstart-no-build-css.jpg) ·
  [результаты четырёх запусков](quickstart-chrome.jsonl).
- Синхронизация страниц Installation и Your first glass относится к
  отдельному репозиторию сайта. В этом PR канонические инструкции и пример
  находятся в репозитории пакета.

## Команды проверок

В среде использовался установленный Google Chrome 158 (сборки 158.0.8127.89 и 158.0.8127.108) и Playwright
Core 1.62.1. Чтобы повторить команды без добавления зависимости в репозиторий,
установите Playwright в отдельную папку и передайте путь к модулю и браузеру.

```sh
npm test
pw_dir=$(mktemp -d)
npm install --prefix "$pw_dir" --no-save playwright-core@1.62.1
export PLAYWRIGHT_MODULE="$pw_dir/node_modules/playwright-core/index.mjs"
export CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
DPR=1 GLASS_RESULT=test/evidence/chrome-dpr1.json npm run test:browser -- chrome
DPR=2 GLASS_RESULT=test/evidence/chrome-dpr2.json npm run test:browser -- chrome
GLASS_CASE=motion REDUCED_MOTION=1 GLASS_RESULT=test/evidence/chrome-reduced-motion.json npm run test:browser -- chrome
GLASS_CASE=recovery GLASS_BASELINE=1.1.6 GLASS_RESULT=test/evidence/chrome-1.1.6-recovery.json npm run test:browser -- chrome
node test/optics.browser.mjs test/evidence
node test/motion-evidence.browser.mjs test/evidence
node test/quickstart.browser.mjs http://127.0.0.1:8000 http://127.0.0.1:5173 test/evidence
```

Для последней команды запустите оба сервера примеров из README. Для
`motion-evidence.browser.mjs` нужен `ffmpeg` в PATH. Сравнение Playground
воспроизводится командой `node test/playground.browser.mjs BASELINE_URL
CANDIDATE_URL test/evidence` на двух копиях сайта с заменёнными
`dist/glass/*.js` из исторической и текущей сборок.

Команда `npm test` завершила 23 проверки. В Chromium с WebGL 2 прошли 49/49 при DPR 1 и
49/49 при DPR 2, reduced motion 7/7. На 1.1.6 ожидается ненулевой выход для
проверки восстановления. Safari 27.0.1 отказал в создании WebDriver-сеанса
из-за отключённого Allow remote automation. Проверки Safari, iPhone и
известных сбоев Safari 27.2 остаются открытыми.
