# VineaVision — учёт виноградных кустов

PWA обрабатывает кадры с камеры, из видеозаписи или с фотографии. В приложении используется детектор штамбов YOLO v2, обученный в MATLAB на HUMAIN-Lab Vine-Trunk и перенесённый в ONNX. Распознавание запускается в браузере через ONNX Runtime Web. [Документация ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/deploy.html)

**«Проверить кадр»** рисует рамки найденных штамбов и показывает, сколько оснований попало в рабочую зону. Результат проверки кадра не меняет счётчик проезда. **«Начать автоподсчёт»** связывает находки между кадрами и прибавляет куст, когда отслеживаемый штамб пересекает линию. Для продолжения уже начатой траектории допускаются находки с меньшей уверенностью. Зелёная полоса ограничивает учёт по нижней точке рамки. Сторону пересечения можно задать в настройках рабочей зоны.

Это экспериментальная версия. У исходной MATLAB-модели средняя абсолютная ошибка на тестовых фотографиях составила 1,36 штамба на кадр. Точный счёт совпал с разметкой на 25 кадрах из 90. Устойчивость отслеживания и фильтрация дальних рядов требуют испытаний на съёмке с машины.

## Учётные записи и SQL

В версии с сервером Node.js главная страница `/` содержит описание и демо-проезд. Регистрация по почте и паролю доступна на `/register`, вход на `/login`, личный кабинет с участками на `/profile`. В кабинете можно выбрать или создать участок и запустить камеру кнопкой «Начать проезд». На новом телефоне по умолчанию выбрана левая сторона. Подключённый по QR-коду телефон использует назначенную сторону. История объединяет последние сохранённые замеры соседних рядов одного участка по номеру проезда. Время проезда соответствует последнему сохранению. Для работы в поле открывайте `/field`. Подтверждение адреса и восстановление пароля по почте пока отсутствуют. Гостевой режим и каждый профиль используют отдельное локальное хранилище. На общем устройстве выйдите из аккаунта при подключении к сети. Офлайн на телефоне доступны данные последнего вошедшего пользователя.

При запуске из корня проекта сервер применяет миграции из `sync/` в `data/vinea.sqlite`. В переменной `VINEA_DB` можно указать постоянный путь к базе. База и рабочие файлы SQLite исключены из Git. Пароли обрабатываются Argon2id, в базе хранятся хеши паролей и токенов сессий. Сеанс действует 14 дней.

Зарегистрируйте собственный аккаунт, затем в терминале на сервере выполните `node server/admin.mjs` и укажите его почту. Обновите страницу и откройте «Администратор» → «Управление пользователями». Приостановка доступа завершает сеансы пользователя. Сохранённые на телефоне файлы остаются на устройстве.

Для работы с телефонов нужен один HTTPS-адрес. Перед запуском задайте `VINEA_ORIGIN` равным внешнему адресу без завершающего слеша. Обратный прокси должен направлять запросы на 127.0.0.1:8080. Сервер принимает запросы только с настроенного источника. При размещении за прокси лимит входов по адресу применяется ко всему прокси. Для проверки используйте `node --test server/api.test.mjs sync/worker.test.mjs`. Публикация каталога docs на GitHub Pages запускает статическую версию. Описанная ниже закрытая версия синхронизации размещена отдельно и использует прежний вход.

## Запуск на компьютере

Установите Node.js 24.16 или новее, откройте терминал в корне проекта и выполните `node serve.mjs`. Затем откройте `http://localhost:8080`. Камера запросит разрешение при первом запуске. Можно также выбрать локальное фото или видео. Для видеозаписи сначала нажмите «Начать автоподсчёт», затем запустите воспроизведение. При перемотке активный подсчёт останавливается. Для нового прогона используйте «Новый замер».

## Общий отчёт на двух телефонах

Откройте [закрытую версию VineaVision](https://vineavision-field-sync.rhythmictick8.chatgpt.site/) и войдите в ChatGPT. В настройках маршрута выберите «Новый участок», задайте название и сторону первого телефона. Нажмите «Подключить второй телефон» и отсканируйте QR-код вторым устройством. Для второго устройства можно использовать тот же аккаунт или отдельный аккаунт, которому уже предоставлен доступ к закрытому сайту. Ссылка действует один час и привязывает устройство к противоположной стороне выбранного маршрута.

Результаты добавляются в общий отчёт автоматически. При потере связи каждый телефон сохраняет замеры в браузере и отправляет их после подключения. В общий отчёт передаются только результаты по рядам. Версия на GitHub Pages сохраняет локальный режим и открывает закрытую версию по ссылке в отчёте.

Старые маршруты по общему коду доступны в прежнем режиме синхронизации под одним аккаунтом.

## Проверка и исправление замеров

На главной странице девятисекундный демо-проезд запускается автоматически без звука при появлении в области просмотра. Это учебная анимация с тремя заранее размеченными штамбами. Она иллюстрирует принцип подсчёта. В рабочем окне проверка и выгрузка замеров доступны в раскрывающемся блоке. Демо не добавляет замеры в рабочий маршрут. Во время проезда доступны пауза и ручной переход. Прерванный ряд сохраняется на телефоне и доступен через «Продолжить проезд».

В итог входят только завершённые замеры без отметки о проверке. В отчёте можно отфильтровать спорные ряды, подтвердить число вручную, пересчитать ряд по записи и открыть историю исправлений. Для проверки точности сравните с ручным счётом полные контрольные проезды на разных участках, включая тень, видимый дальний ряд и разворот. Зафиксируйте отдельно пропуски и двойные срабатывания.

Сервер синхронизации и миграции находятся в `sync/`. Тесты базы и ролей запускаются командой `node --test sync/worker.test.mjs` на Node.js 24 или новее.

## Запуск на двух телефонах

Загрузите проект в свой GitHub-репозиторий. Для публикации приложения в разделе **Settings → Pages** выберите **Deploy from a branch**, ветку `main` и папку `/docs`. Откройте полученный HTTPS-адрес на обоих телефонах и нажмите «Установить». В приложении показаны инструкции для Chrome на Android и Safari на iPhone. После первой загрузки с интернетом проверьте открытие и распознавание кадра в авиарежиме. [Документация GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

1. На каждом телефоне один раз задайте сторону установки. Можно открыть опубликованный адрес с `?phone=left` для левого крепления или `?phone=right` для правого. Приложение запомнит сторону.
2. Нажмите «Включить камеру» на обоих телефонах. Подсчёт начнётся автоматически после загрузки модели. Установите камеры так, чтобы основания кустов ближнего ряда проходили по рабочей зоне. Доступ к ориентации может потребовать отдельного разрешения при первом запуске.
3. Проезжайте пары `1–2`, `3–4`, `5–6` змейкой. VineaVision приостанавливает счёт во время разворота и переходит к следующей паре после смены направления и появления ближнего ряда. Если курс телефона недоступен или следующий ряд не распознан, в настройках есть кнопка «Следующий проезд вручную». Порог разворота и устойчивость на разных креплениях предстоит проверить в поле. [Расчёт направления камеры по ориентации устройства](https://w3c.github.io/deviceorientation/#worked-example-calculating-compass-heading)
4. Замеры сохраняются во время работы. Приложение добавляет ряды по мере проездов. Кнопка «Завершить проезд» закрывает камеру и завершает текущий замер, если камера обнаруживала штамбы в рабочей зоне. Если прервать работу, незавершённый замер остаётся в отчёте с соответствующим статусом.
5. Скачайте JSON на одном телефоне и импортируйте его на втором. Код по умолчанию вычисляется из даты на телефоне. Приложение читает JSON из предыдущих версий. Для второго участка в тот же день задайте новый общий код в настройках. После импорта на втором телефоне можно скачать общий CSV.

Видео обрабатывается локально. Настройки и замеры хранятся в браузере, а выгружаемые файлы содержат результаты подсчёта. При первой загрузке сайт кеширует модель и движок распознавания. Публикуйте на GitHub приложение и файлы из `docs/inference`, оставляя полевые видеозаписи в отдельном хранилище.

## Обновление модели

Скрипт `matlab/exportWebModel.m` извлекает слои и веса из сохранённой MATLAB-модели YOLO v2 со входом RGB и одним классом. Скрипт `matlab/convertWebModel.py` собирает ONNX из этого экспорта и записывает параметры распознавания. Для Python требуется пакет `onnx==1.18.0`.

```matlab
addpath("matlab")
exportWebModel("vine-trunk-yolov2.mat", "export")
```

```powershell
python matlab/convertWebModel.py export docs/inference
```

После обновления модели увеличьте версию кеша в `docs/sw.js`, чтобы устройства получили новые файлы. Экспорт сохраняет параметры детектора. Веб-приложение масштабирует вход бикубической интерполяцией со сглаживанием и нормализацией диапазона, как в MATLAB.

## Иллюстрация

Фотография рядов в новом оформлении `docs/vinea-parcels.webp` создана встроенным ImageGen. Cormorant Garamond, Prata и Manrope загружаются из `docs/fonts`; тексты лицензий лежат в этой же папке.

В мобильной версии используется облегчённая копия того же снимка `docs/vinea-parcels-mobile.webp`. Два золотых штриха на первом экране привязаны к координатам соседних рядов на фотографии. Анимация вступления проигрывается один раз при появлении первого экрана. При системной настройке уменьшенного движения линии и маркеры сразу отображаются статично. Графика не участвует в распознавании кустов.

> Use case: photorealistic-natural. Asset: editorial photo for the right half of a premium vineyard computer vision dashboard, a landscape frame about 4:3. Take an elevated oblique drone photograph looking almost straight down across one small mature vineyard in late summer dusk. Extraordinarily clear, orderly diagonal repeated dark vine rows on warm tawny soil curve very gently through the frame; a narrow cream dirt lane creates a well balanced contrasting diagonal, with a few tiny leaves and cast shadows visible. Burgundy-brown shadows, natural olive-brown foliage, quiet cream highlights. Art-direct it like a refined luxury wine estate's photography, beautiful muted tonal contrast, saturated enough to feel expensive, no sky, no bottle, no farmhouse, no people, no machine, no text, no overlays of any kind, no logo, natural realistic rows and exposure. Make the repeated organic geometry dramatically readable at small sizes.

Главный баннер `docs/vineyard-hero.webp` создан встроенным ImageGen и сохранён в WebP для быстрой загрузки.

> Use case: photorealistic-natural. Asset: website hero photograph for an agricultural field app that counts grapevines. Landscape panorama, extremely wide crop-friendly composition. A real old-world vineyard at golden hour, rows of mature grapevines and warm forested hills in the background. A beautifully detailed, abundant grapevine in the right foreground, with vibrant olive-green and amber leaves, fine curling tendrils and deep purple grapes. Include a single understated dark wine bottle with a plain blank label, partially framed by the right-hand leaves, as a small detail, not the focal point. Keep all primary foreground details clustered within the middle vertical band of the right half so they read when cropped to a wide, shallow header; leave the left third as soft dark vegetation and twilight atmosphere for overlaid light UI text. Rich plum shadows, burgundy tones and honey-gold evening light, editorial wine country photography with convincing botanical detail. No text, logos, UI, watermarks, glasses, or people.

Эмблема VineaVision создана встроенным ImageGen. Иконки приложения сохранены в `docs/vinea-192.png` и `docs/vinea-512.png`.

> Use case: logo-brand. Create one original emblem for the luxury vineyard app Vinea. One square icon plate, perfectly centered. A graceful gold capital-V-like silhouette made of two short curved vine stems, with a small stylized cluster of five gold grape pearls nestled into the upper opening of the shape, and one simple leaf on the upper right. Treat it as a single coherent mark, with clean, confident, generous forms that remain legible at 32 pixels. Warm brushed champagne gold against a solid, very deep aubergine wine-purple background. Subtle elegant foil-stamped feel, clear edges, restrained minimal art direction inspired by a premium wine estate, substantial empty margin of approximately 19 percent on each side for a mobile app icon crop. Flat front view, square canvas fully filled by the dark plain background, no surrounding props, no environment, no reflections outside the gold mark, no typography or text, no border, no watermark. Deliver the finished square emblem only.

## Старт в MATLAB R2025a

Откройте запись командой `videoLabeler("P01_L.mp4")`. Введите класс `trunk` и обведите видимые штамбы прямоугольниками. В кадрах для обучения детектора размечайте также различимые дальние штамбы. Привязку к ближнему ряду проверяем отдельно на контрольных проездах с включённой рабочей зоной. Если куст имеет несколько штамбов у одного посадочного места, зафиксируйте правило одной метки для такого места и применяйте его одинаково.

Для разметки отдельных кадров запустите из папки `matlab`:

```matlab
manifest = sampleFrames("P01_L.mp4", "../data/frames/P01_L", 1);
imageLabeler("../data/frames/P01_L");
```

`sampleFrames` сохраняет один кадр примерно в секунду и записывает исходные отметки времени в `frames.csv`. Интервал можно уменьшить на быстрых проездах. Результат Video Labeler можно экспортировать как `groundTruth` и преобразовать в таблицу для детектора через `objectDetectorTrainingData`. Для первого эксперимента подойдёт Tiny YOLO v4. На проверенной установке MATLAB предобученная модель потребовала дополнение **Computer Vision Toolbox Model for YOLO v4 Object Detection**. Также в этой установке пока недоступна функция `exportONNXNetwork`. Экспорт и совпадение результатов MATLAB и браузера проверяются до длительного обучения. [Video Labeler R2025a](https://www.mathworks.com/help/releases/R2025a/vision/ref/videolabeler-app.html) · [Обучение YOLO v4 в R2025a](https://www.mathworks.com/help/releases/R2025a/vision/ref/trainyolov4objectdetector.html)

## Данные для первого эксперимента

- **VineSet** содержит RGB-фотографии и аннотации штамбов в Pascal VOC. Для RGB-камер начните с цветной части. [Архив VineSet](https://zenodo.org/records/5362354) · [Описание разметки](https://www.mdpi.com/2218-6581/13/2/20)
- **Vineyard Dataset for Pruning** содержит маски штамбов и побегов. Для детектора прямоугольник можно получить по границам маски штамба. На странице опубликована лицензия CC BY 4.0. [Набор данных](https://data.mendeley.com/datasets/n8cs4ns97p/2) · [Публикация авторов](https://pmc.ncbi.nlm.nih.gov/articles/PMC11834064/)
- **HUMAIN-Lab Vine-Trunk** содержит фотографии штамбов с текстовой разметкой. На странице репозитория условия лицензии не указаны. [Репозиторий](https://github.com/humain-lab/vine-trunk)

Для старта снимите три прохода по 30–60 секунд одновременно с обоих телефонов. Первый — с чёткими основаниями кустов, второй — с тенями или дальним рядом, видимым через просветы, третий — по другому участку для контрольного подсчёта. Сохраните пару исходных файлов на каждый проход, например `P01_L.mp4` и `P01_R.mp4`. Снимайте горизонтально основной камерой, начните с 1080p, 30 кадров/с, без ручного зума. Сохраняйте рамку кадра и высоту крепления как при будущем проезде.

Для каждого файла запишите номер ряда, сторону, направление проезда и ручное число кустов на снятом отрезке. Контрольный проезд оставьте целиком для проверки. Когда есть несколько участков, разделяйте материал на обучение, настройку и проверку целыми проездами или участками. Кадры с опорами, просветами, пропусками посадок и частичными перекрытиями пригодятся для анализа ошибок.
