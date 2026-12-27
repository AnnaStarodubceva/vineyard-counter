const titles = {
  "/": "Учёт виноградных кустов",
  "/login": "Вход",
  "/register": "Регистрация",
  "/profile": "Личный кабинет",
};

function home() {
  return `<main>
    <section class="welcome">
      <div class="welcome-inner">
        <h1>Учёт <em>виноградных кустов</em></h1>
        <p>VineaVision распознаёт кусты через камеру телефона во время проезда и собирает результаты по каждому ряду.</p>
        <div class="welcome-actions">
          <button id="play-demo"><span aria-hidden="true"></span>Демо-проезд</button>
          <a href="/field">Начать работу</a>
        </div>
      </div>
    </section>
    <section class="overview">
      <img src="/vinea-trunks.webp" alt="Основания виноградных кустов в ряду" loading="lazy" width="1360" height="907">
      <div>
        <h2>Два ряда за один проезд</h2>
        <p>Закрепите телефоны по обе стороны машины. Каждая камера следит за ближайшим рядом. Когда основание куста пересекает линию в кадре, счётчик увеличивается.</p>
        <p>Соедините телефоны по QR-коду для общего отчёта. Без сети замеры сохраняются на устройстве и синхронизируются после подключения.</p>
        <a href="/field#field-report">Открыть отчёт по рядам</a>
      </div>
    </section>
  </main>
  <dialog id="demo-run" aria-labelledby="demo-title">
    <h2 id="demo-title">Демо-проезд</h2>
    <p>Учебный пример на двух кустах. Камера не требуется.</p>
    <div class="demo-frame" aria-hidden="true">
      <img src="/vinea-trunks.webp" alt="" width="1360" height="907">
      <span class="demo-line"></span><span id="demo-mark" hidden></span>
    </div>
    <div class="demo-score"><span>Ряд 1</span><output id="demo-total" aria-live="polite">0 кустов</output></div>
    <p class="notice" id="demo-note" role="status"></p>
    <div class="demo-result" id="demo-result" hidden>Отчёт по демо · ряд 1 · 2 куста</div>
    <form class="actions" method="dialog"><button type="button" id="restart-demo">Повторить</button><button>Закрыть</button></form>
  </dialog>`;
}

function auth(register) {
  return `<main class="auth-page">
    <div class="auth-content">
      <h1>${register ? "Регистрация" : "Вход"}</h1>
      <p>${register ? "Создайте профиль для совместных замеров с двух телефонов." : "Войдите, чтобы продолжить работу со своими участками."}</p>
      <form id="auth-form" method="post">
        ${register ? '<label>Имя в отчётах<input name="name" autocomplete="name" maxlength="60" required></label>' : ""}
        <label>Электронная почта<input name="email" type="email" autocomplete="username" maxlength="254" required></label>
        <label>Пароль<input name="password" type="password" minlength="12" maxlength="256"
          autocomplete="${register ? "new-password" : "current-password"}" placeholder="От 12 символов" required></label>
        <button class="primary">${register ? "Зарегистрироваться" : "Войти"}</button>
      </form>
      <p id="account-message" role="status"></p>
      <p>${register ? 'Уже есть аккаунт? <a href="/login">Войти</a>' : 'Впервые здесь? <a href="/register">Зарегистрироваться</a>'}</p>
    </div>
    <div class="auth-photo"></div>
  </main>`;
}

function profile() {
  return `<main class="profile-page">
    <h1>Личный кабинет</h1>
    <p id="account-message" role="status"></p>
    <div id="profile-content" hidden>
      <section class="panel">
        <h2>Мой профиль</h2>
        <p id="account-info"></p>
        <form id="account-form" method="post">
          <label>Имя в отчётах<input id="account-name" autocomplete="name" maxlength="60" required></label>
          <button>Сохранить имя</button>
        </form>
        <button id="account-logout">Выйти</button>
      </section>
      <section class="panel">
        <h2>Мои участки</h2>
        <p id="report-summary"></p>
        <ul id="my-routes"></ul>
        <a class="field-link" href="/field">Начать проезд</a>
      </section>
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
  <link rel="stylesheet" href="/styles.css">
  <script type="module" src="/pages.mjs"></script>
</head>
<body class="site">
  <header class="page-header">
    <nav class="top-bar" aria-label="Основная навигация">
      <a class="brand" href="/" aria-label="VineaVision — главная">
        <img src="/vinea-192.png" width="42" height="42" alt="">VineaVision
      </a>
      <a href="/" ${path === "/" ? 'aria-current="page"' : ""}>Главная</a>
      <a href="/field">Камера</a>
      <a href="/login" id="login-open">Войти</a>
      <a href="/register" id="register-open">Регистрация</a>
      <a href="/profile" id="account-open" hidden>Личный кабинет</a>
    </nav>
  </header>
  ${content}
</body>
</html>`;
}
