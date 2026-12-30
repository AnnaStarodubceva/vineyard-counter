import { readTransfer, transferData, validRoute } from "./measurements.mjs";
import { mergeSharedMeasurements } from "./shared-report.mjs";

const get = (id) => document.getElementById(id);
const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const number = new Intl.NumberFormat("ru-RU");
const plural = new Intl.PluralRules("ru-RU");
const units = { one: "куст", few: "куста", many: "кустов" };

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function passes(plot) {
  const grouped = new Map();
  for (const reading of plot.measurements.values()) {
    const pass = Math.ceil(reading.row / 2);
    if (!grouped.has(pass)) grouped.set(pass, { plot, pass, rows: [], count: 0, latest: 0 });
    const drive = grouped.get(pass);
    drive.rows.push(reading.row);
    drive.count += reading.count;
    drive.latest = Math.max(drive.latest, Date.parse(reading.savedAt));
    if (reading.review) drive.review = true;
    if (reading.status === "partial") drive.partial = true;
  }
  return [...grouped.values()];
}

export async function dashboard(profile, api) {
  const prefix = "vinea:" + profile.id + ":";
  const plots = new Map();
  const side = get("drive-side");
  const filter = get("history-filter");
  const message = get("account-message");
  const start = get("start-drive");
  const add = get("add-plot");
  const covers = plotCovers(prefix, message);
  let limit = 6;
  let history = [];

  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(prefix + key));
    } catch {
      return null;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(prefix + key, JSON.stringify(value));
      return true;
    } catch {
      message.textContent = "Не удалось сохранить данные на устройстве. Проверьте свободное место.";
      return false;
    }
  }

  const settings = read("settings") || {};
  let selected = settings.code;
  let preferred = settings.side === "right" ? "right" : "left";
  function getPlot(code) {
    if (!plots.has(code)) {
      plots.set(code, { code, name: read("route-name:" + code) || code, measurements: new Map() });
    }
    return plots.get(code);
  }

  function renderHistory() {
    const items = filter.value === "selected" ? history.filter((entry) => entry.plot.code === selected) : history;
    get("history-empty").hidden = items.length > 0;
    get("history-empty").textContent = "Здесь появятся дата проезда, номера рядов и количество кустов.";
    get("more-drives").hidden = items.length <= limit;
    get("drive-history").replaceChildren(...items.slice(0, limit).map((drive) => {
      const item = document.createElement("li");
      const info = document.createElement("div");
      const rows = drive.rows.sort((a, b) => a - b);
      const label = rows.length === 1 ? "Ряд " + rows[0] : "Ряды " + rows.join("–");
      info.append(element("strong", drive.plot.name), element("small", date.format(drive.latest)),
        element("small", "Проезд " + drive.pass + " · " + label));
      const result = document.createElement("div");
      result.append(element("strong", number.format(drive.count)), element("small", units[plural.select(drive.count)] ?? "кустов"));
      if (drive.partial || drive.review) {
        info.append(element("em", drive.partial ? "Не завершён" : "Требует проверки"));
      }
      item.append(info, result);
      return item;
    }));
  }

  function render() {
    const active = plots.get(selected);
    const team = active && read("team:" + active.code);
    side.value = team?.side || preferred;
    side.disabled = Boolean(team?.side);
    get("active-plot").textContent = active?.name || "Первый проезд";
    get("plot-label").textContent = active ? "Выбранный участок" : "Новый участок";
    get("plots-empty").hidden = plots.size > 0;
    filter.hidden = plots.size < 2;
    get("my-routes").replaceChildren(...Array.from(plots.values(), (plot) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.dataset.plot = plot.code;
      button.setAttribute("aria-pressed", String(selected === plot.code));
      const info = document.createElement("span");
      const count = plot.measurements.size;
      info.append(element("strong", plot.name), element("small", count ? "Рядов с замерами: " + count : "Пока без замеров"));
      button.append(info);
      button.onclick = () => select(plot.code);
      item.append(button);
      return item;
    }));
    const entries = [...(active?.measurements.values() || [])];
    const total = entries.reduce((sum, value) => sum + value.count, 0);
    get("plot-summary").textContent = entries.length
      ? "Рядов с замерами: " + entries.length + "  ·  " + number.format(total) + " " + units[plural.select(total)] +
        (entries.some(value => value.status !== "complete" || value.review) ? " · Есть замеры для проверки" : "")
      : active ? "Участок готов к первому проезду" : "Участок создастся автоматически";
    covers(selected, plots);
    renderHistory();
  }

  function select(code) {
    selected = code;
    limit = 6;
    render();
    save("settings", { version: 3, code, pass: "1", side: side.value, lower: "left" });
  }

  async function publishPlot(code, name) {
    try {
      await api("add-plot", { id: profile.id, code, name });
    } catch {
      message.textContent = "Участок сохранён на телефоне. Повторим отправку при открытии кабинета.";
    }
  }

  function create(name) {
    const code = "R-" + crypto.randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase();
    if (!save("route-name:" + code, name)) return false;
    getPlot(code);
    select(code);
    if (!profile.offline) publishPlot(code, name);
    return true;
  }

  add.disabled = true;
  const params = new URLSearchParams(location.search);
  const token = params.get("invite");
  if (token && !profile.offline) {
    try {
      const { teamRequest } = await import("./route-workspace.mjs");
      const device = read("team-device") || crypto.randomUUID();
      if (!save("team-device", device)) return;
      const { code, team } = await teamRequest(profile.id, device, "join", { token });
      if (!save("team:" + code, { role: team.role, side: team.side }) ||
          !save("route-name:" + code, team.name)) return;
      selected = code;
      save("settings", { version: 3, code, pass: "1", side: team.side, lower: "left" });
      window.history.replaceState(null, "", "/profile");
      message.textContent = "Телефон подключён к участку «" + team.name + "».";
    } catch (error) {
      message.textContent = error.message;
    }
  } else if (token) {
    message.textContent = "Для подключения по приглашению нужен интернет.";
  } else {
    const route = params.get("route");
    const phone = params.get("phone");
    if (validRoute(route)) {
      getPlot(route);
      selected = route;
    }
    if (["left", "right"].includes(phone)) preferred = phone;
  }
  let remote = [];
  if (!profile.offline) {
    try {
      remote = (await api("reports", { id: profile.id })).routes;
    } catch {
      message.textContent = "Сервер недоступен. Показаны замеры на устройстве.";
    }
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const match = /^(?:route-name|report):(.+)$/.exec(key.slice(prefix.length));
      if (match && validRoute(match[1])) getPlot(match[1]);
    }
  } catch {
    message.textContent = "Хранилище браузера недоступно.";
  }
  for (const entry of remote) {
    const plot = getPlot(entry.code);
    if (entry.name) {
      plot.published = true;
      plot.name = entry.name;
      save("route-name:" + plot.code, entry.name);
    }
    plot.remote = readTransfer({ ...entry, version: 2 }).measurements;
  }
  for (const plot of plots.values()) {
    const saved = read("report:" + plot.code);
    try {
      if (saved) plot.measurements = readTransfer(saved).measurements;
    } catch {
      message.textContent = "Не удалось прочитать замеры участка «" + plot.name + "».";
      continue;
    }
    if (plot.remote && mergeSharedMeasurements(plot.measurements, plot.remote)) {
      save("report:" + plot.code, transferData(plot.code, null, plot.measurements));
    }
    const hasCustomName = plot.name !== plot.code && /^R-[A-F0-9]{24}$/.test(plot.code);
    if (hasCustomName && !profile.offline && !read("team:" + plot.code) &&
        !plot.published) publishPlot(plot.code, plot.name);
    history.push(...passes(plot));
  }
  history.sort((a, b) => b.latest - a.latest);
  if (!plots.has(selected)) selected = history[0]?.plot.code || plots.keys().next().value;
  render();
  start.disabled = add.disabled = false;
  filter.onchange = () => { limit = 6; renderHistory(); };
  get("more-drives").onclick = () => { limit += 6; renderHistory(); };
  side.onchange = () => {
    preferred = side.value;
    if (selected) select(selected);
  };
  const dialog = get("plot-dialog");
  add.onclick = () => {
    get("plot-form").reset();
    dialog.showModal();
  };
  get("cancel-plot").onclick = () => dialog.close();
  get("plot-form").onsubmit = (event) => {
    event.preventDefault();
    const input = get("plot-name");
    const name = input.value.trim();
    if (!name) {
      input.value = "";
      input.reportValidity();
      return;
    }
    if (!create(name)) return;
    dialog.close();
  };
  start.onclick = () => {
    if (!selected && !create("Участок от " + new Date().toLocaleDateString("ru-RU"))) return;
    const request = { code: selected, side: side.value, user: profile.id, created: Date.now() };
    try {
      sessionStorage.setItem("vinea-launch", JSON.stringify(request));
    } catch {
      message.textContent = "Для запуска разрешите хранение данных сайта.";
      return;
    }
    location.assign("/field#field-camera");
  };
}

// Keep a single resized cover per plot, separate from measurement storage.
function plotCovers(prefix, message) {
  const input = get("cover-file");
  const banner = document.querySelector(".drive-banner");
  const images = new Map();
  let selected;
  const database = new Promise((resolve, reject) => {
    const open = indexedDB.open("vinea-covers", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("photos");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  database.catch(() => { input.parentElement.hidden = true; });

  async function photo(code, blob) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("photos", blob ? "readwrite" : "readonly");
      const store = tx.objectStore("photos");
      const query = blob ? store.put(blob, prefix + code) : store.get(prefix + code);
      tx.oncomplete = () => resolve(query.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  function paint(code, blob) {
    if (blob) {
      if (images.get(code)) URL.revokeObjectURL(images.get(code));
      images.set(code, URL.createObjectURL(blob));
    }
    const url = images.get(code);
    if (!url) return;
    for (const el of get("my-routes").querySelectorAll("button")) {
      if (el.dataset.plot === code) el.style.setProperty("--cover", "url(" + url + ")");
    }
    if (selected === code) banner.style.setProperty("--cover", "url(" + url + ")");
  }

  input.onchange = async () => {
    const file = input.files[0];
    const code = selected;
    if (!code || !file) return;
    input.value = "";
    try {
      if (file.size > 20000000 || !/^image\/(jpeg|webp|png)$/.test(file.type)) throw Error();
      const image = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .84));
      if (!blob) throw Error();
      await photo(code, blob);
      paint(code, blob);
      const note = "Фото сохранено на этом устройстве.";
      message.textContent = note;
      setTimeout(() => { if (message.textContent === note) message.textContent = ""; }, 3500);
    } catch {
      message.textContent = "Не удалось сохранить фото. Выберите JPEG, PNG или WebP до 20 МБ и проверьте свободное место.";
    }
  };
  return (current, plots) => {
    selected = current;
    input.parentElement.hidden = !current;
    banner.style.removeProperty("--cover");
    for (const code of plots.keys()) {
      if (images.has(code)) paint(code);
      else {
        images.set(code, null);
        photo(code).then(blob => { if (!images.get(code)) paint(code, blob); })
          .catch(() => { input.parentElement.hidden = true; });
      }
    }
  };
}
