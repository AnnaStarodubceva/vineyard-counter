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
  get("account-open").hidden = !profile;
  if (field) {
    document.querySelector(".brand").href = "/";
    const invite = new URL(location.href).searchParams.get("invite");
    const suffix = invite ? "?invite=" + encodeURIComponent(invite) : "";
    get("guest-actions").hidden = Boolean(profile);
    get("login-open").onclick = () => location.assign("/login" + suffix);
    get("register-open").onclick = () => location.assign("/register" + suffix);
    get("account-open").onclick = () => location.assign("/profile");
    if (!profile && invite && navigator.onLine) location.replace("/login" + suffix);
  } else {
    get("login-open").hidden = Boolean(profile);
    get("register-open").hidden = Boolean(profile);
  }
  return profile;
}

export function setupAuth(register, destination) {
  const form = get("auth-form");
  form.onsubmit = async (event) => {
    event.preventDefault();
    form.inert = true;
    try {
      await api(register ? "register" : "login", Object.fromEntries(new FormData(form)));
      location.replace(destination);
    } catch (error) {
      get("account-message").textContent = error.message;
      form.inert = false;
    }
  };
}

async function showReports(profile) {
  const prefix = "vinea:" + profile.id + ":";
  const routes = new Map();
  let localOnly = true;
  if (!profile.offline) {
    try {
      const data = await api("reports", { id: profile.id });
      for (const route of data.routes) routes.set(route.code, route);
      localOnly = false;
    } catch {
      get("account-message").textContent = "Серверные отчёты временно недоступны.";
    }
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix + "report:")) continue;
      const { code, measurements } = JSON.parse(localStorage.getItem(key));
      const previous = routes.get(code);
      const name = JSON.parse(localStorage.getItem(prefix + "route-name:" + code));
      const latest = Math.max(0, ...measurements.map((row) => Date.parse(row.savedAt)));
      routes.set(code, { code, name: name || previous?.name, rows: Math.max(previous?.rows || 0, measurements.length),
        latest: Math.max(previous?.latest || 0, latest) });
    }
  } catch {
    get("account-message").textContent = "Не удалось прочитать все замеры на устройстве.";
  }
  get("report-summary").textContent = localOnly ? "Замеры на этом устройстве" :
    routes.size ? "Участков с замерами: " + routes.size : "После первого проезда здесь появится отчёт.";
  for (const route of [...routes.values()].sort((a, b) => b.latest - a.latest)) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = "/field?route=" + encodeURIComponent(route.code) + "#field-camera";
    link.textContent = route.name || route.code;
    const detail = document.createElement("small");
    detail.textContent = "Рядов: " + route.rows + " · " + new Date(route.latest).toLocaleDateString("ru-RU");
    item.append(link, detail);
    get("my-routes").append(item);
  }
}

export async function setupProfile(profile) {
  get("profile-content").hidden = false;
  const status = get("account-message");
  if (profile.offline) {
    get("account-form").hidden = true;
    get("account-logout").hidden = true;
    status.textContent = "Офлайн. Для изменения профиля и выхода подключитесь к сети.";
    return showReports(profile);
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
      status.textContent = "Имя сохранено.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  if (profile.admin) adminPanel(profile);
  await showReports(profile);
}
