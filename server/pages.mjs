const titles = {
  "/": "Учёт виноградных кустов",
  "/login": "Вход",
  "/register": "Регистрация",
  "/profile": "Личный кабинет",
};

function home() {
  return `<main>
    <section class="welcome">
      <div class="hero-visual" aria-label="Как работает VineaVision" role="group"></div>
      <div class="welcome-inner">
        <h1>Учёт <em>виноградных кустов</em></h1>
        <p>VineaVision считает кусты по видео с двух телефонов во время обрезки виноградника. За один проезд машина обследует два соседних ряда.</p>
      </div>
    </section>
    <section class="overview" id="demo-run">
      <video id="demo-video" controls playsinline muted preload="auto" aria-label="Учебная анимация. Три штамба последовательно пересекают линию подсчёта." src="demo.mp4"></video>
      <div>
        <h2>Как работает подсчёт</h2>
        <p class="demo-caption">Демо-проезд · Учебная анимация · 9 секунд</p>
        <p>Система находит штамб — ствол виноградного куста — и отслеживает его от кадра к кадру. Когда штамб пересекает золотую линию, счётчик прибавляет один куст.</p>
        <p>В подсчёт попадают только кусты, основания которых находятся в рабочей зоне кадра. Её границы можно настроить под угол установки телефона.</p>
      </div>
    </section>
    <section class="technology">
      <div>
        <h2>Два телефона, один проезд</h2>
        <p>Телефоны крепятся по обе стороны машины. Левая и правая камеры следят за соседними рядами. После разворота система переходит к следующей паре.</p>
        <p>Телефоны связываются по QR-коду. Если связь пропадает, каждый сохраняет замеры у себя и отправляет их после подключения.</p>
      </div>
      <div>
        <h2>Распознавание на устройстве</h2>
        <p>Нейросеть YOLO v2 обучена в MATLAB на снимках из набора HUMAIN-Lab Vine-Trunk. С помощью ONNX Runtime Web она обрабатывает кадры прямо в браузере телефона.</p>
        <p>Для подсчёта подходит видео с камеры или сохранённая запись. На фотографии можно проверить, какие штамбы распознаёт модель. В общий отчёт передаются только результаты замеров.</p>
      </div>
    </section>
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
        <label>Пароль<input name="password" type="password" minlength="10" maxlength="256"
          autocomplete="${register ? "new-password" : "current-password"}" placeholder="От 10 символов" required></label>
        <label hidden>Код из письма<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="6 цифр" required disabled></label>
        <button class="primary" type="submit">${register ? "Получить код" : "Войти"}</button>
        <button type="button" class="auth-link" id="resend" hidden>Отправить код повторно</button>
        <button type="button" class="auth-link" id="edit-email" hidden>Изменить данные</button>
        ${register ? "" : '<button type="button" class="auth-link" id="forgot">Забыли пароль?</button>'}
      </form>
      <p id="account-message" role="status"></p>
      <p>${register ? 'Уже есть аккаунт? <a href="/login">Войти</a>' : 'Впервые здесь? <a href="/register">Зарегистрироваться</a>'}</p>
    </div>
    <div class="auth-photo"></div>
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
          <div class="drive-options">
            <button class="field-link" id="start-drive" disabled><span aria-hidden="true"></span>Начать проезд</button>
            <select aria-label="Сторона установки телефона" id="drive-side">
              <option value="left">Левая камера</option>
              <option value="right">Правая камера</option>
            </select>
          </div>
        </div>
      </section>
      <div class="estate">
        <section aria-labelledby="plots-title">
          <div class="section-header">
            <h2 id="plots-title">Мои участки</h2>
            <button type="button" id="add-plot">+ Добавить</button>
          </div>
          <p id="plots-empty" hidden>Добавьте участок или начните проезд. Первый участок создастся автоматически.</p>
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
      <a href="/" ${path === "/" ? 'aria-current="page"' : ""}>Главная</a>
      ${path === "/" || path === "/register" ? "" : '<a href="/field">Камера</a>'}
      <a href="/login" id="login-open">Войти</a>
      <a href="/register" id="register-open">Регистрация</a>
      <a href="/profile" id="account-open" hidden>Личный кабинет</a>
    </nav>
  </header>
  ${content}
</body>
</html>`;
}
