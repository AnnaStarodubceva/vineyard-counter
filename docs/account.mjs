const get = (id) => document.getElementById(id);
const cacheKey = "vinea-last-profile";

async function api(action, params = {}) {
  const response = await fetch("/api/account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...params }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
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
  const dialog = get("account-dialog");
  const trigger = get("account-open");
  const status = get("account-message");
  const auth = get("auth-form");
  window.addEventListener("storage", (event) => {
    if (event.key === cacheKey && event.oldValue !== event.newValue) location.reload();
  });
  const guestActions = get("guest-actions");
  trigger.onclick = () => dialog.showModal();
  let registering = false;
  function setMode(register) {
    registering = register;
    get("register-name").hidden = !registering;
    auth.elements.namedItem("name").required = registering;
    auth.elements.password.autocomplete = registering ? "new-password" : "current-password";
    get("auth-submit").textContent = registering ? "Зарегистрироваться" : "Войти";
    get("auth-mode").textContent = registering ? "Уже есть аккаунт" : "Создать аккаунт";
    get("account-title").textContent = registering ? "Регистрация" : "Личный кабинет";
    status.textContent = "";
  }
  function openAuth(register) {
    setMode(register);
    dialog.showModal();
  }
  get("auth-mode").onclick = () => setMode(!registering);
  get("login-open").onclick = () => openAuth(false);
  get("register-open").onclick = () => openAuth(true);
  auth.onsubmit = async (event) => {
    event.preventDefault();
    auth.inert = true;
    try {
      await api(registering ? "register" : "login", Object.fromEntries(new FormData(auth)));
      location.reload();
    } catch (error) {
      status.textContent = error.message;
      auth.inert = false;
    }
  };
  let profile;
  try {
    profile = await api("session");
  } catch (error) {
    trigger.hidden = false;
    status.textContent = error.message;
    if (!navigator.onLine) {
      try {
        const last = JSON.parse(localStorage.getItem(cacheKey));
        if (last?.id) {
          auth.hidden = true;
          status.textContent = "Офлайн. Открыты замеры последнего профиля на этом устройстве.";
          return last;
        }
      } catch {
        return null;
      }
    }
    return null;
  }
  if (profile.guest) {
    remember(null);
    guestActions.hidden = false;
    function showLinkedForm() {
      if (location.hash !== "#register") return;
      history.replaceState(null, "", location.pathname + location.search);
      openAuth(true);
    }
    window.addEventListener("hashchange", showLinkedForm);
    showLinkedForm();
    if (!dialog.open && new URL(location.href).searchParams.has("invite")) openAuth(false);
    return null;
  }
  trigger.hidden = false;
  remember(profile);
  auth.hidden = true;
  get("account-logout").onclick = async () => {
    try {
      await api("logout");
      remember(null);
      location.reload();
    } catch (error) {
      status.textContent = error.message;
    }
  };
  trigger.setAttribute("aria-label", "Профиль " + profile.name);
  get("account-title").textContent = profile.admin ? "Администратор" : "Мой профиль";
  get("account-info").textContent = profile.email;
  get("account-form").hidden = false;
  get("account-logout").hidden = false;
  const input = get("account-name");
  input.value = profile.name;
  status.textContent = "";
  get("account-form").onsubmit = async (event) => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      const saved = await api("rename", { name: input.value, id: profile.id });
      input.value = saved.name;
      status.textContent = "Имя сохранено.";
      trigger.setAttribute("aria-label", "Профиль " + saved.name);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  if (profile.admin) adminPanel(profile);
  return { id: profile.id };
}
