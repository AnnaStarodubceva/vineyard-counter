const get = (id) => document.getElementById(id);
const cacheKey = "vinea-last-profile";

async function api(action, params = {}) {
  const response = await fetch("/api/account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...params }),
    keepalive: action === "add-plot",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(action === "request-code" ? 40000 : 8000),
  }).catch(() => null);
  if (!response) throw new Error("Сервер недоступен. Проверьте соединение и повторите вход.");
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error || "Сервер временно недоступен.");
  }
  return data;
}

function remember(profile) {
  try {
    if (profile) localStorage.setItem(cacheKey, JSON.stringify({ id: profile.id }));
    else localStorage.removeItem(cacheKey);
  } catch {
    // A private browser window may allow only in-memory use.
  }
}

function adminPanel(profile) {
  const panel = get("admin-panel");
  panel.hidden = false;
  let offset = 0;

  async function load(next, change) {
    const message = get("admin-message");
    panel.inert = true;
    message.textContent = "Обновляем список…";
    try {
      if (change) await api("access", { id: profile.id, ...change });
      const data = await api("users", { id: profile.id, offset: next });
      offset = next;
      get("admin-users").replaceChildren(...data.users.map((user) => {
        const item = document.createElement("li");
        const title = document.createElement("strong");
        const details = document.createElement("small");
        title.textContent = user.name + " · " + user.email + (user.id === profile.id ? " · Вы" : "");
        details.textContent = new Date(user.createdAt).toLocaleDateString("ru-RU") +
          " · Участков: " + user.routes + " · Рядов: " + user.rows + " · ID " + user.id.slice(0, 8);
        item.append(title, details);
        if (!user.admin) {
          const button = document.createElement("button");
          button.textContent = user.blocked ? "Разрешить синхронизацию" : "Приостановить синхронизацию";
          button.onclick = () => {
            if (confirm(button.textContent + " для «" + user.name + "»?")) {
              load(offset, { target: user.id, blocked: !user.blocked });
            }
          };
          item.append(button);
        }
        return item;
      }));
      get("admin-back").hidden = !offset;
      get("admin-next").hidden = !data.more;
      message.textContent = "Пользователей: " + data.total + " · Доступ приостановлен: " + data.blocked;
    } catch (error) {
      message.textContent = error.message;
    } finally {
      panel.inert = false;
    }
  }
  get("admin-back").onclick = () => load(offset - 30);
  get("admin-next").onclick = () => load(offset + 30);
  panel.ontoggle = () => { if (panel.open) load(0); };
}

export async function startAccount() {
  window.addEventListener("storage", (event) => {
    if (event.key === cacheKey && event.oldValue !== event.newValue) location.reload();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
  const field = document.documentElement.hasAttribute("data-accounts");
  let profile;
  try {
    profile = await api("session");
    if (profile.guest) profile = null;
    remember(profile);
  } catch {
    try {
      const last = JSON.parse(localStorage.getItem(cacheKey));
      if (last?.id && !navigator.onLine) profile = { id: last.id, offline: true };
    } catch {
      // Storage is optional in guest mode.
    }
  }
  get("account-open").hidden = !profile || location.pathname === "/profile";
  if (field) {
    document.querySelector(".brand").href = "/";
    const invite = new URL(location.href).searchParams.get("invite");
    const suffix = invite ? "?invite=" + encodeURIComponent(invite) : "";
    get("guest-actions").hidden = Boolean(profile);
    get("login-open").onclick = () => location.assign("/login" + suffix);
    get("register-open").onclick = () => location.assign("/register" + suffix);
    get("account-open").onclick = () => location.assign("/profile");
  } else {
    for (const link of document.querySelectorAll("#login-open, #register-open")) {
      link.hidden = Boolean(profile);
    }
  }
  return profile;
}

export function setupAuth(register, destination) {
  const form = get("auth-form");
  const { email, password, code } = form.elements;
  const name = form.elements.namedItem("name");
  const message = get("account-message");
  const title = document.querySelector(".auth-content h1");
  const note = title.nextElementSibling;
  const submit = form.querySelector("[type=submit]");
  const forgot = get("forgot");
  const resend = get("resend");
  let mode = register ? "register" : "login";
  const reveal = get("reveal");
  function showPassword(visible) {
    password.type = visible ? "text" : "password";
    reveal.setAttribute("aria-pressed", String(visible));
    reveal.setAttribute("aria-label", visible ? "Скрыть пароль" : "Показать пароль");
  }
  reveal.onclick = () => showPassword(password.type === "password");
  let verifying = false;
  let timer;

  function show(input, visible) {
    if (!input) return;
    input.disabled = !visible;
    input.closest(".password-field, label").hidden = !visible;
  }

  function render() {
    const reset = mode === "reset";
    title.textContent = verifying ? "Проверьте почту" : register ? "Регистрация" : reset ? "Сброс пароля" : "Вход";
    note.textContent = verifying
      ? (reset ? "Если аккаунт существует, код придёт на " : "Код отправлен на ") + email.value + ". Он действует 10 минут."
      : register ? "Укажите свои данные. Мы пришлём код подтверждения на почту."
      : reset ? "Введите почту, которую указали при регистрации." : "Войдите, чтобы продолжить работу со своими участками.";
    showPassword(false);
    show(name, !verifying);
    show(email, !verifying);
    show(code, verifying);
    show(password, reset ? verifying : !verifying);
    if (reset) form.insertBefore(code.parentElement, password.closest(".password-field"));
    get("password-label").textContent = reset ? "Новый пароль" : "Пароль";
    password.autocomplete = mode === "login" ? "current-password" : "new-password";
    if (forgot) {
      forgot.hidden = verifying;
      forgot.textContent = reset ? "Вернуться ко входу" : "Забыли пароль?";
    }
    resend.hidden = get("edit-email").hidden = !verifying;
    submit.textContent = mode === "login" ? "Войти" : !verifying ? "Получить код"
      : reset ? "Сохранить пароль" : "Подтвердить и войти";
    message.textContent = "";
    code.value = "";
  }

  function back(next) {
    clearInterval(timer);
    if (mode !== next) password.value = "";
    mode = next;
    verifying = false;
    render();
    email.focus();
  }
  if (forgot) forgot.onclick = () => back(mode === "login" ? "reset" : "login");
  get("edit-email").onclick = () => back(mode);
  async function run(task) {
    if (form.inert) return;
    form.inert = true;
    message.textContent = "Подождите…";
    try {
      const target = await task();
      form.inert = false;
      target?.focus();
    } catch (error) {
      form.inert = false;
      message.textContent = error.message;
    }
  }
  async function requestCode() {
    await api("request-code", { purpose: mode, email: email.value, name: name?.value });
    verifying = true;
    render();
    const end = Date.now() + 60000;
    function tick() {
      const seconds = Math.ceil((end - Date.now()) / 1000);
      resend.disabled = seconds > 0;
      resend.textContent = seconds > 0 ? "Повторная отправка через " + seconds + " с" : "Отправить код повторно";
      if (seconds <= 0) clearInterval(timer);
    }
    timer = setInterval(tick, 1000);
    tick();
    return code;
  }
  resend.onclick = () => run(requestCode);
  form.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      if (mode !== "login" && !verifying) return requestCode();
      await api(mode, { email: email.value, name: name?.value, code: code.value, password: password.value });
      if (mode !== "reset") return location.replace(destination);
      back("login");
      message.textContent = "Пароль изменён. Войдите с новым паролем.";
      return password;
    });
  };
  render();
}

export async function setupProfile(profile) {
  get("profile-content").hidden = false;
  const status = get("settings-message");
  const { dashboard } = await import("./dashboard.mjs");
  function showName(name) {
    get("display-name").textContent = name;
    const parts = name.trim().split(/\s+/);
    document.querySelector(".profile-heading h1").textContent = profile.offline ? "Личный кабинет" : "Здравствуйте, " + (parts[1] || parts[0]);
    get("initial").textContent = name.slice(0, 1).toUpperCase();
  }
  showName(profile.name || "Профиль");
  get("profile-settings").onclick = () => get("settings-dialog").showModal();
  get("dock-profile").onclick = () => get("profile-settings").click();
  if (profile.offline) {
    get("account-form").hidden = true;
    get("account-logout").hidden = true;
    get("account-message").textContent = "Офлайн. Для изменения профиля и выхода подключитесь к сети.";
    return dashboard(profile, api);
  }
  get("account-logout").onclick = async () => {
    try {
      await api("logout");
      remember(null);
      location.replace("/");
    } catch (error) {
      status.textContent = error.message;
    }
  };
  get("account-info").textContent = profile.email;
  get("account-form").hidden = false;
  get("account-logout").hidden = false;
  const input = get("account-name");
  input.value = profile.name;

  get("account-form").onsubmit = async (event) => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      const saved = await api("rename", { name: input.value, id: profile.id });
      input.value = saved.name;
      showName(saved.name);
      status.textContent = "Имя сохранено.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  if (profile.admin) adminPanel(profile);
  await dashboard(profile, api);
}
