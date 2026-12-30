const titles = {
  "/": "Учёт виноградных кустов",
  "/login": "Вход",
  "/register": "Регистрация",
  "/profile": "Личный кабинет",
};

function icon(path) {
  return `<svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

function home() {
  return `<main id="landing">
    <section class="welcome">
      <div class="hero-visual" aria-label="Как работает VineaVision" role="group"></div>
      <div class="welcome-inner">
        <span class="kicker">Машинное зрение для виноградников</span>
        <h1>Каждая лоза <em>имеет значение</em></h1>
        <p>VineaVision считает виноградные кусты по видео с двух телефонов. За один проезд машина обследует два соседних ряда.</p>
      </div>
      <a class="scroll-cue" href="#demo-run" aria-label="Перейти к демонстрации">${icon("M16 4v23m-8-8 8 8 8-8")}</a>
    </section>
    <section class="overview" id="demo-run">
      <div class="film">
        <video id="demo-video" controls playsinline muted preload="auto" aria-label="Учебная анимация подсчёта виноградных кустов" src="demo.mp4"></video>
        <small>Демонстрация проезда · Анимация · 9 секунд</small>
      </div>
      <div>
        <span class="kicker">Технология</span>
        <h2>Как работает подсчёт</h2>
        <p>Нейросеть находит ствол куста и следит за ним в каждом кадре. Когда он пересекает золотую линию, счётчик прибавляет один куст.</p>
        <p>Границы рабочей зоны можно подстроить под угол камеры, чтобы исключить дальние ряды.</p>
        <details><summary>О модели распознавания</summary><p>Модель YOLO v2 обучена в MATLAB на фотографиях HUMAIN-Lab Vine-Trunk. ONNX Runtime Web обрабатывает кадры на телефоне. Точность подсчёта в движении предстоит проверить в поле.</p></details>
      </div>
    </section>
    <section class="method">
      <span class="kicker">В поле</span><h2>От установки до результата</h2>
      <ol>
        <li>${icon("M3 4h10v23H3zM19 4h10v23H19zM7 23h2m14 0h2M5 10l5-3m11 3 5-3")}<h3>Закрепите телефоны</h3><p>Установите по телефону с каждой стороны машины. Направьте камеры на основания кустов ближайшего ряда.</p></li>
        <li>${icon("M4 11V4h7m10 0h7v7M4 21v7h7m10 0h7v-7M2 16h28M10 24l3-16m9 16L19 8")}<h3>Начните проезд</h3><p>Запустите камеру из кабинета. Свяжите телефоны по QR-коду. На разворотах приложение приостанавливает подсчёт.</p></li>
        <li>${icon("M5 4v24h23M11 22v-7m7 7V6m7 16V11")}<h3>Сверьте результаты</h3><p>Откройте историю участка. Проверьте отмеченные замеры и сохраните таблицу в формате CSV.</p></li>
      </ol>
    </section>
    <footer class="benefits"><div><strong>VineaVision</strong><span>Автоподсчёт</span><span>Работа офлайн</span><span>Синхронизация камер</span><span>История замеров</span></div></footer>
  </main>`;
}

function auth(register) {
  return `<main class="auth-page">
    <div class="auth-content">
      <h1>${register ? "Регистрация" : "Вход"}</h1>
      <p>${register ? "Создайте профиль для совместных замеров с двух телефонов." : "Войдите, чтобы продолжить работу со своими участками."}</p>
      <form id="auth-form" method="post">
        ${register ? '<label>ФИО<input name="name" placeholder="Фамилия Имя Отчество" autocomplete="name" maxlength="60" required></label>' : ""}
        <label>Электронная почта<input name="email" type="email" autocomplete="username" maxlength="254" required></label>
        <div class="password-field"><label id="password-label" for="auth-password">Пароль</label><div class="password-wrap"><input id="auth-password" name="password" type="password" minlength="8" maxlength="256"
          autocomplete="${register ? "new-password" : "current-password"}" placeholder="От 8 символов" required>
          <button type="button" id="reveal" aria-label="Показать пароль" aria-pressed="false">${icon("M2 16Q16-3 30 16Q16 35 2 16ZM20 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0")}</button></div></div>
        <label hidden>Код из письма<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="6 цифр" required disabled></label>
        <button class="primary" type="submit">${register ? "Получить код" : "Войти"}</button>
        <button type="button" class="auth-link" id="resend" hidden>Отправить код повторно</button>
        <button type="button" class="auth-link" id="edit-email" hidden>Изменить данные</button>
        ${register ? "" : '<button type="button" class="auth-link" id="forgot">Забыли пароль?</button>'}
      </form>
      <p id="account-message" role="status"></p>
      <p>${register ? 'Уже есть аккаунт? <a href="/login">Войти</a>' : 'Впервые здесь? <a href="/register">Зарегистрироваться</a>'}</p>
    </div>
    <div class="auth-photo"><span>Точность начинается<br>с каждой лозы.</span></div>
  </main>`;
}

function profile() {
  return `<main class="profile-page">
    <p id="account-message" role="status"></p>
    <div id="profile-content" hidden>
      <div class="profile-heading">
        <h1>Личный кабинет</h1>
        <button id="profile-settings" aria-label="Настройки профиля"><span id="initial"></span><span id="display-name"></span></button>
      </div>
      <section class="drive-banner" aria-labelledby="active-plot">
        <div>
          <p id="plot-label">Выбранный участок</p>
          <h2 id="active-plot">Первый проезд</h2>
          <p id="plot-summary"></p><div class="drive-options">
            <button class="field-link" id="start-drive" disabled><span aria-hidden="true"></span>Начать проезд</button>
            <select aria-label="Сторона установки телефона" id="drive-side">
              <option value="left">Левая камера</option>
              <option value="right">Правая камера</option>
            </select>
          </div>
        </div>
        <label class="cover-control" hidden>${icon("M3 9h6l3-4h8l3 4h6v17H3ZM22 17a6 6 0 1 1-12 0 6 6 0 1 1 12 0")}<span>Фото участка</span><input id="cover-file" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Фото участка на этом устройстве"></label>
      </section>
      <nav class="dock" aria-label="Кабинет">
        <a href="#profile-content">${icon("M3 15 16 4l13 11m-23-2v15h7v-9h6v9h7V13")}Обзор</a>
        <a href="#plots-title">${icon("M2 24 12 6h8l10 18ZM12 24l3-18m5 18L17 6M4 14h24")}Участки</a>
        <a href="#history-title">${icon("M3 14a13 13 0 1 1 3 11M3 6v8h8m5-6v9l6 3")}История</a>
        <button type="button" id="dock-profile">${icon("M22 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM5 28a11 9 0 0 1 22 0")}Профиль</button>
      </nav>
      <div class="estate">
        <section aria-labelledby="plots-title">
          <div class="section-header">
            <h2 id="plots-title">Мои участки</h2>
            <button type="button" id="add-plot">+ Добавить</button>
          </div>
          <p id="plots-empty" hidden>Здесь появятся ваши участки.</p>
          <ul id="my-routes"></ul>
        </section>
        <section aria-labelledby="history-title">
          <div class="section-header">
            <h2 id="history-title">История проездов</h2>
            <select id="history-filter" aria-label="Фильтр истории" hidden>
              <option value="all">Все участки</option>
              <option value="selected">Выбранный участок</option>
            </select>
          </div>
          <p id="history-empty">Загружаем замеры…</p>
          <ol id="drive-history"></ol>
          <button id="more-drives" hidden>Показать ещё</button>
        </section>
      </div>
      <dialog id="plot-dialog" aria-labelledby="plot-title">
        <h2 id="plot-title">Новый участок</h2>
        <form id="plot-form" method="dialog">
          <label>Название участка<input id="plot-name" placeholder="Например, Южный склон" maxlength="64" required></label>
          <div class="actions"><button class="primary">Добавить</button><button type="button" id="cancel-plot">Отмена</button></div>
        </form>
      </dialog>
      <dialog id="settings-dialog" aria-labelledby="settings-title">
        <form method="dialog" class="section-header"><h2 id="settings-title">Мой профиль</h2><button aria-label="Закрыть">×</button></form>
        <p id="account-info"></p>
        <form id="account-form" method="post">
          <label>ФИО<input id="account-name" autocomplete="name" maxlength="60" required></label>
          <button class="primary">Сохранить имя</button>
        </form>
        <p id="settings-message" role="status"></p>
        <button id="account-logout">Выйти</button>
      </dialog>
      <details class="panel" id="admin-panel" hidden>
        <summary>Управление пользователями</summary>
        <p id="admin-message" role="status"></p>
        <ul id="admin-users"></ul>
        <button id="admin-back" hidden>Назад</button>
        <button id="admin-next" hidden>Далее</button>
      </details>
    </div>
  </main>`;
}

export function renderPage(path) {
  if (!Object.hasOwn(titles, path)) return null;
  const content = path === "/" ? home() : path === "/profile" ? profile() : auth(path === "/register");
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#2d1428">
  <title>${titles[path]} · VineaVision</title>
  <link rel="manifest" href="/manifest.webmanifest?v=2">
  <link rel="icon" href="/vinea-192.png">
  <link rel="apple-touch-icon" href="/vinea-512.png?v=2">
  ${path === "/" ? '<link rel="preload" as="image" href="/vinea-parcels.webp" media="(min-width: 45.01rem)"><link rel="preload" as="image" href="/vinea-parcels-mobile.webp" media="(max-width: 45rem)">' : ""}
  <link rel="stylesheet" href="/styles.css">
  <script type="module" src="/pages.mjs"></script>
</head>
<body class="site">
  <header class="page-header">
    <nav class="top-bar" aria-label="Основная навигация">
      <a class="brand" href="/" aria-label="VineaVision — главная">
        <span class="brand-initial" aria-hidden="true">V<img src="/vinea-192.png" alt="" width="192" height="192"></span><span>ineaVision</span>
      </a>
      ${path === "/" ? '<a class="how-link" href="#demo-run">Как это работает</a>' : '<a href="/">Главная</a>'}
      ${path === "/login" ? "" : '<a href="/login" id="login-open">Войти</a>'}
      ${path === "/register" ? "" : '<a href="/register" id="register-open">Регистрация</a>'}
      <a href="/profile" id="account-open" hidden>Личный кабинет</a>
    </nav>
  </header>
  ${content}
</body>
</html>`;
}
