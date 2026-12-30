import { mergeMeasurements, readTransfer, reportCsv, reviewLabels, rowForPass, snapshot, transferData, validRoute } from "./measurements.mjs";
import { cameraHeading, defaultFieldCode, lowerSideForPass, nextFieldPass, PassTurns } from "./field-route.mjs";
import { CrossingCounter, withinZone } from "./tracking.mjs";
import { detectFrame, loadDetector } from "./vision.mjs";
import { createSharedReport, mergeSharedMeasurements, sharedReportUrl } from "./shared-report.mjs";
import { initDemo, setupPairing } from "./route-workspace.mjs";

const standalone = document.documentElement.hasAttribute("data-accounts");
const account = standalone ? await (await import("./account.mjs")).startAccount() : null;
let launch;
if (standalone) {
  try {
    const request = JSON.parse(sessionStorage.getItem("vinea-launch"));
    sessionStorage.removeItem("vinea-launch");
    const age = Date.now() - request?.created;
    if (account && request?.user === account.id && age >= 0 && age < 30000 &&
        validRoute(request.code) && ["left", "right"].includes(request.side)) launch = request;
  } catch {
    // A missing handoff requires a new start from the dashboard.
  }
  if (!launch) {
    location.replace((account ? "/profile" : "/login") + location.search);
  } else {
    document.body.hidden = false;
  }
}
const legacyServer = location.origin === new URL(sharedReportUrl).origin;
const get = (id) => document.getElementById(id);
const route = get("route");
const side = get("side");
const pass = get("pass");
const lower = get("lower");
const video = get("video");
const photo = get("photo");
const overlay = get("detections");
const inputCanvas = document.createElement("canvas");
const videoPicker = get("video-file");
const measurePicker = get("measure-file");
const limits = [get("top"), get("bottom"), get("line")];
const storagePrefix = account ? "vinea:" + account.id + ":" : "vineyard-prototype-1:";
const volatile = new Map();
const drafts = new Map();
const draftMethods = new Map();
const plurals = new Intl.PluralRules("ru");
const bushForms = { one: "куст", few: "куста", many: "кустов", other: "кустов" };
let stream;
let fileUrl;
let mediaRevision = 0;
let installation;
let analysis;
let cameraPending = false;
let cameraSensors;
let screenLock;
let sharedReport;
let pairing;
let editingRow;
let rowBeforeEdit;
let flashTimer;

function readLocal(key) {
  if (volatile.has(key)) return volatile.get(key);
  try {
    return JSON.parse(localStorage.getItem(storagePrefix + key));
  } catch {
    return null;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(storagePrefix + key, JSON.stringify(value));
    volatile.delete(key);
    return true;
  } catch {
    volatile.set(key, value);
    return false;
  }
}

function message(id, content = "", error = false) {
  const element = get(id);
  if (element.textContent !== content) element.textContent = content;
  element.hidden = !content;
  element.classList.toggle("error", error);
}

function config() {
  const code = route.value.trim().toUpperCase() || defaultFieldCode();
  if (!validRoute(code)) return null;
  const report = readLocal(`report:${code}`);
  const measurements = report ? readTransfer(report).measurements : new Map();
  const row = side.value && pass.validity.valid ? rowForPass(null, pass.valueAsNumber, side.value, lower.value) : null;
  return { code, row, measurements };
}

function settings() {
  writeLocal("settings", { version: 3, code: route.value, side: side.value, pass: pass.value, lower: lower.value });
}

const sideNames = { left: "Левая камера", right: "Правая камера" };
const formatCount = (count) => `${count} ${bushForms[plurals.select(count)]}`;
const routeName = (code) => readLocal(`route-name:${code}`) || code;
const needsReview = (entry) => entry.status === "partial" || Boolean(entry.review);
const routeLocked = () => Boolean(stream || cameraPending || analysis && analysis.mode !== "preview");
const checkpointKey = (code) => `checkpoint:${code}:${side.value}`;
function canEdit(code, entry) {
  const membership = pairing?.membership(code);
  return entry && (membership?.role !== "operator" || membership.side === entry.side);
}

function checkpointFor(c) {
  const row = readLocal(checkpointKey(c.code));
  return c.measurements.get(row)?.status === "partial" ? row : null;
}

function showIncrement(crossings) {
  const tick = get("crossing-tick");
  tick.textContent = `+${crossings}`;
  tick.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { tick.hidden = true; }, 640);
}

function draftKey(c) {
  return `${c.code}:${c.row}`;
}

function countFor(c) {
  return drafts.get(draftKey(c)) ?? c.measurements.get(c.row)?.count ?? 0;
}

function adjustDraft(c, delta, method) {
  const key = draftKey(c);
  const previous = draftMethods.has(key) ? draftMethods.get(key) : c.measurements.get(c.row)?.method;
  drafts.set(key, Math.min(1_000_000, Math.max(0, countFor(c) + delta)));
  draftMethods.set(key, previous && previous !== method ? "mixed" : method);
}

function activeMedia() {
  if (!photo.hidden && photo.complete && photo.naturalWidth) return photo;
  if (!video.hidden && video.readyState >= 2) return video;
  return null;
}

function renderAnalysis(selected) {
  const media = activeMedia();
  const field = analysis?.mode === "field";
  const hasFrame = Boolean(media && fileUrl);
  const hasVideo = Boolean(fileUrl && !video.hidden);
  const canStop = Boolean(analysis && !field);
  const cameraPanel = get("field-camera");
  const live = field && analysis.ready === true;
  const changed = cameraPanel.classList.contains("is-live") !== live;
  cameraPanel.classList.toggle("is-live", live);
  if (standalone && changed) cameraPanel.scrollIntoView({ block: "start", behavior: "instant" });
  get("check-frame").hidden = !hasFrame;
  get("check-frame").disabled = !hasFrame || Boolean(analysis);
  get("start-ai").disabled = media !== video || !selected || video.ended || Boolean(analysis);
  get("start-ai").hidden = !hasVideo;
  get("stop-ai").hidden = !canStop;
  get("analysis-controls").hidden = !hasFrame && !hasVideo && !canStop;
  get("open-video").hidden = Boolean(stream);
  get("next-field-pass").hidden = !field;
  get("pause-field").hidden = !field || !analysis.ready;
  get("pause-field").textContent = analysis?.paused ? "Продолжить" : "Пауза";
  get("next-field-pass").disabled = field && (!analysis.ready || analysis.paused);
  const cameraBusy = cameraPending || Boolean(stream);
  get("camera").disabled = cameraBusy;
  get("camera-viewport-start").disabled = cameraBusy;
}

function render() {
  const c = config();
  const ready = Boolean(c);
  const selected = ready && c.row !== null;
  const count = selected ? countFor(c) : 0;
  const field = analysis?.mode === "field";
  const locked = routeLocked();
  get("account-open").disabled = locked;
  get("login-open").disabled = locked;
  get("register-open").disabled = locked;
  const membership = c && pairing?.membership(c.code);
  for (const control of [route, side, pass, lower]) control.disabled = field || cameraPending;
  side.disabled ||= membership?.role === "operator";
  lower.disabled ||= membership?.role === "operator";
  for (const control of [...limits, get("direction")]) control.disabled = field;
  get("mounting-label").textContent = sideNames[side.value] ?? "Сторона установки телефона";
  const resume = c && side.value ? checkpointFor(c) : null;
  get("camera").textContent = resume ? "Продолжить проезд" : "Начать проезд";
  get("camera-viewport-start").textContent = resume ? "Продолжить ряд" : "Включить камеру";
  get("active-route").textContent = ready ? [routeName(c.code), sideNames[side.value],
    resume ? `Ряд ${resume} · ${formatCount(c.measurements.get(resume).count)} сохранено` : null].filter(Boolean).join(" · ") : "";
  get("new-route").disabled = locked;
  get("route-history").disabled = locked;
  get("pair-phone").hidden = !pairing || membership?.role === "operator";
  get("pair-phone").disabled = locked || !ready || !side.value;
  if (!pairing && ready) {
    const link = new URL(sharedReportUrl);
    link.searchParams.set("route", c.code);
    get("shared-report-link").href = link.href;
  }
  get("row-label").textContent = selected ? `Ряд ${c.row}` : "Ряд не выбран";
  const tally = get("tally");
  if (field && count > Number(tally.value) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    tally.animate?.([{ transform: "scale(1.07)" }, { transform: "scale(1)" }], { duration: 200 });
  }
  tally.value = count;
  get("tally-unit").textContent = bushForms[plurals.select(count)];
  get("minus").disabled = field || !selected || count === 0;
  get("plus").disabled = field || !selected || count === 1_000_000;
  get("save").disabled = field || !selected || analysis?.mode === "auto";
  get("reset-count").disabled = get("save").disabled;
  renderAnalysis(selected);
  get("export-json").disabled = !ready || c.measurements.size === 0;
  get("export-csv").disabled = !ready || c.measurements.size === 0;
  get("import-json").disabled = !ready;
  let routeNote = "";
  if (!c) routeNote = "Введите код маршрута латинскими буквами или цифрами.";
  else if (!side.value) routeNote = "Выберите сторону установки один раз. Телефон запомнит её.";
  else if (c.row === null) routeNote = "Укажите номер проезда в настройках маршрута.";
  message("route-note", routeNote, !ready);
  renderReport(c, locked);
}

function renderReport(c, locked) {
  const entries = [];
  const measurements = c ? [...c.measurements.values()].sort((a, b) => a.row - b.row) : [];
  const filter = get("review-only").checked;
  const countForReview = measurements.filter(needsReview).length;
  const total = measurements.filter((entry) => !needsReview(entry)).reduce((sum, entry) => sum + entry.count, 0);
  for (const measurement of measurements) {
    if (filter && !needsReview(measurement)) continue;
    const { row, count, status, review } = measurement;
    const entry = document.createElement("tr");
    entry.insertCell().textContent = row;
    entry.insertCell().textContent = Math.ceil(row / 2);
    const cell = entry.insertCell();
    cell.textContent = count;
    if (needsReview(measurement)) {
      const note = document.createElement("span");
      note.className = "row-state";
      note.textContent = reviewLabels[review] ?? (status === "partial" ? "Проезд не завершён" : "");
      cell.append(note);
    }
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = needsReview(measurement) ? "Проверить" : "Изменить";
    edit.setAttribute("aria-label", `${edit.textContent} ряд ${row}`);
    const actions = entry.insertCell();
    if (canEdit(c.code, measurement)) {
      edit.disabled = locked;
      edit.addEventListener("click", () => openRow(row));
      actions.append(edit);
    }
    entries.push(entry);
  }
  if (!entries.length) {
    const entry = document.createElement("tr");
    const cell = entry.insertCell();
    cell.colSpan = 4;
    cell.className = "missing";
    cell.textContent = filter ? "Все сохранённые замеры проверены." : "Сохранённых замеров пока нет.";
    entries.push(entry);
  }
  get("report-context").textContent = c ? `${routeName(c.code)} · Подтверждённый итог` : "";
  get("review-count").textContent = `(${countForReview})`;
  get("total").textContent = formatCount(total);
  get("results").replaceChildren(...entries);
}

function onRouteChange() {
  if (analysis) stopAnalysis("Автоподсчёт остановлен при смене настроек маршрута.");
  const current = config();
  const member = current && pairing?.membership(current.code);
  if (member?.role === "operator") {
    if (side.value !== member.side) {
      side.value = member.side;
      loadGuide();
    }
    if (pass.validity.valid) lower.value = lowerSideForPass(pass.valueAsNumber);
  }
  message("count-note");
  message("report-note");
  message("pair-status");
  message("pair-camera-state");
  settings();
  render();
  sharedReport?.selectRoute(config());
}

route.addEventListener("change", () => {
  route.value = route.value.trim().toUpperCase();
  onRouteChange();
});
side.addEventListener("change", () => {
  get("mounting").open = !side.value;
  onRouteChange();
});
lower.addEventListener("change", onRouteChange);
pass.addEventListener("change", () => {
  if (pass.validity.valid) lower.value = lowerSideForPass(pass.valueAsNumber);
  onRouteChange();
});

function changeTally(delta) {
  const c = config();
  if (!c || c.row === null) return;
  adjustDraft(c, delta, "manual");
  message("count-note");
  render();
}

get("minus").addEventListener("click", () => changeTally(-1));
get("plus").addEventListener("click", () => changeTally(1));
get("reset-count").addEventListener("click", () => {
  const c = config();
  if (!c || c.row === null || analysis && analysis.mode !== "preview") return;
  drafts.set(draftKey(c), 0);
  draftMethods.set(draftKey(c), null);
  message("count-note", "Новый замер начат с нуля.");
  render();
});
function saveEntry(c, entry) {
  c.measurements.set(entry.row, entry);
  const saved = writeLocal(`report:${c.code}`, transferData(c.code, null, c.measurements));
  sharedReport?.queue(c.code, [entry]);
  return saved;
}

function storeMeasurement(c, status, preferredMethod = "manual", review) {
  const method = draftMethods.has(draftKey(c)) ? draftMethods.get(draftKey(c)) ?? "manual" : c.measurements.get(c.row)?.method ?? "manual";
  const previous = c.measurements.get(c.row);
  const count = countFor(c);
  const history = previous?.status === "complete" && previous.count !== count
    ? [snapshot(previous), ...(previous.history ?? [])].slice(0, 10) : previous?.history;
  const entry = {
    row: c.row, count, side: side.value, savedAt: new Date().toISOString(), status,
    method: draftMethods.has(draftKey(c)) || c.measurements.has(c.row) ? method : preferredMethod,
    ...(history?.length ? { history } : {}),
    ...(review ? { review } : {}),
  };
  const saved = saveEntry(c, entry);
  drafts.delete(draftKey(c));
  draftMethods.delete(draftKey(c));
  return saved;
}

get("save").addEventListener("click", () => {
  const c = config();
  if (!c || c.row === null || analysis && analysis.mode !== "preview") return;
  const replaced = c.measurements.has(c.row);
  const saved = storeMeasurement(c, "complete");
  const action = replaced ? "Замер обновлён" : "Замер сохранён";
  message("count-note", saved ? `${action} для ряда ${c.row}.` : "Хранилище недоступно. Скачайте замеры до закрытия страницы.", !saved);
  render();
});

const timeFormat = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });
const methodNames = { manual: "Ручной", auto: "Автоматический", mixed: "С ручной правкой" };

function chooseRoute(code, assignedSide) {
  if (routeLocked() || !validRoute(code)) return false;
  route.value = code;
  if (assignedSide) {
    side.value = assignedSide;
    loadGuide();
    get("mounting").open = false;
  }
  const assigned = pairing?.membership(code);
  if (assigned?.role === "operator" && side.value !== assigned.side) {
    side.value = assigned.side;
    loadGuide();
  }
  pass.value = "1";
  lower.value = "left";
  get("review-only").checked = false;
  onRouteChange();
  return true;
}

function listRouteCodes() {
  const codes = new Set();
  const collect = (key) => {
    const match = /^(?:report|route-name):(.+)$/.exec(key);
    if (match && validRoute(match[1])) codes.add(match[1]);
  };
  for (const key of volatile.keys()) collect(key);
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(storagePrefix)) collect(key.slice(storagePrefix.length));
    }
  } catch {
    // Routes saved in this session are still available.
  }
  return [...codes];
}

get("quick-setup").addEventListener("click", (event) => {
  event.preventDefault();
  const group = get(side.value ? "route-settings" : "mounting");
  group.open = true;
  group.scrollIntoView({ block: "center" });
  (side.value ? route : side).focus({ preventScroll: true });
});
get("new-route").addEventListener("click", () => {
  get("route-form").reset();
  get("new-route-dialog").showModal();
});
get("route-form").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const name = get("route-name").value.trim();
  if (!name || routeLocked()) return;
  const code = `R-${crypto.randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase()}`;
  const saved = writeLocal(`route-name:${code}`, name);
  if (!chooseRoute(code)) return;
  get("new-route-dialog").close();
  if (!saved) message("report-note", "Название сохранено только до закрытия страницы.", true);
});
get("route-history").addEventListener("click", () => {
  const list = get("route-list");
  list.replaceChildren();
  const routes = listRouteCodes().map((code) => {
    const data = readLocal(`report:${code}`);
    const time = Math.max(0, ...(data?.measurements ?? []).map(({ savedAt }) => Date.parse(savedAt)));
    return { code, time };
  }).sort((a, b) => b.time - a.time);
  for (const { code, time } of routes) {
    const select = document.createElement("button");
    select.type = "button";
    select.textContent = time ? `${routeName(code)} · ${timeFormat.format(time)}` : routeName(code);
    select.addEventListener("click", () => {
      if (chooseRoute(code)) get("route-history-dialog").close();
    });
    list.append(select);
  }
  if (!routes.length) list.textContent = "Сохранённых участков пока нет.";
  get("route-history-dialog").showModal();
});

function openRow(row, proposed) {
  const c = config();
  const entry = c?.measurements.get(row);
  if (routeLocked() || !canEdit(c?.code, entry)) return;
  editingRow = { code: c.code, row, savedAt: entry.savedAt };
  rowBeforeEdit = entry;
  get("row-dialog-title").textContent = `Ряд ${row}`;
  get("row-count").value = proposed ?? entry.count;
  get("row-review-note").textContent = proposed == null
    ? reviewLabels[entry.review] ?? (entry.status === "partial" ? "Проезд не завершён." : `Подтверждено ${formatCount(entry.count)}.`)
    : `Было ${formatCount(entry.count)}. Пересчёт по записи — ${formatCount(proposed)}.`;
  get("undo-row").hidden = !entry.history?.length;
  const history = get("row-versions");
  history.replaceChildren(...[entry, ...(entry.history ?? [])].map((version) => {
    const item = document.createElement("li");
    item.textContent = [formatCount(version.count), timeFormat.format(new Date(version.savedAt)),
      methodNames[version.method], version.author].filter(Boolean).join(" · ");
    return item;
  }));
  if (!get("row-dialog").open) get("row-dialog").showModal();
}

get("row-form").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const c = config();
  const { row, code, savedAt } = editingRow ?? {};
  const previous = c?.measurements.get(row);
  if (routeLocked() || c?.code !== code || !canEdit(code, previous)) return;
  if (previous.savedAt !== savedAt) {
    openRow(row);
    get("row-review-note").textContent = "Получен новый замер с другого телефона. Проверьте обновлённое значение.";
    return;
  }
  const count = get("row-count").valueAsNumber;
  const history = previous.count !== count || previous.status === "partial" || previous.review
    ? [snapshot(previous), ...(previous.history ?? [])].slice(0, 10) : previous.history;
  const { review, author, ...entry } = previous;
  const saved = saveEntry(c, { ...entry, count, history, status: "complete",
    method: previous.method === "auto" && previous.count !== count ? "mixed" : previous.method,
    savedAt: new Date().toISOString() });
  drafts.delete(draftKey({ code, row }));
  draftMethods.delete(draftKey({ code, row }));
  get("row-dialog").close();
  message("report-note", saved ? `Итог для ряда ${row} сохранён.` : "Хранилище недоступно. Скачайте замеры до закрытия приложения.", !saved);
  render();
});

get("undo-row").addEventListener("click", () => {
  const previous = rowBeforeEdit?.history?.[0];
  if (!previous) return;
  get("row-count").value = previous.count;
  get("row-review-note").textContent = `Восстанавливаем ${formatCount(previous.count)}. Подтвердите итог.`;
});
get("recount-row").addEventListener("click", () => {
  const c = config();
  const entry = c?.measurements.get(editingRow?.row);
  if (!entry || routeLocked()) return;
  const membership = pairing?.membership(c.code);
  if (membership?.role === "operator" && membership.side !== entry.side) {
    get("row-review-note").textContent = "Пересчёт этого ряда доступен на второй камере или владельцу маршрута.";
    return;
  }
  side.value = entry.side;
  pass.value = String(Math.ceil(entry.row / 2));
  lower.value = entry.row % 2 ? entry.side : entry.side === "left" ? "right" : "left";
  loadGuide();
  const key = draftKey({ code: c.code, row: entry.row });
  drafts.set(key, 0);
  draftMethods.set(key, "auto");
  get("row-dialog").close();
  onRouteChange();
  get("field-camera").scrollIntoView({ block: "start", behavior: "instant" });
  videoPicker.click();
});
get("review-only").addEventListener("change", render);

function download(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

get("export-json").addEventListener("click", () => {
  const c = config();
  if (!c || c.measurements.size === 0) return;
  const data = transferData(c.code, null, c.measurements);
  download(`${c.code}-${side.value}.json`, JSON.stringify(data, null, 2), "application/json");
});
get("export-csv").addEventListener("click", () => {
  const c = config();
  if (!c) return;
  download(`${c.code}.csv`, reportCsv(c.code, null, c.measurements), "text/csv;charset=utf-8");
});
get("import-json").addEventListener("click", () => measurePicker.click());
measurePicker.addEventListener("change", async () => {
  const [file] = measurePicker.files;
  measurePicker.value = "";
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw new Error("Файл замеров слишком большой.");
    const incoming = readTransfer(JSON.parse(await file.text()));
    const c = config();
    const oldDefault = c && !route.value && !c.measurements.size && incoming.rows !== null
      && incoming.code === defaultFieldCode(incoming.rows);
    if (!c || (!oldDefault && incoming.code !== c.code)) {
      throw new Error("Укажите в настройках код маршрута, который записан в файле.");
    }
    if (oldDefault) {
      route.value = incoming.code;
      settings();
    }
    const { merged, added, conflicts } = mergeMeasurements(c.measurements, incoming.measurements);
    const saved = writeLocal(`report:${incoming.code}`, transferData(incoming.code, null, merged));
    sharedReport?.selectRoute(config());
    sharedReport?.queue(incoming.code, [...merged.values()]);
    const conflictNote = conflicts.length ? ` Сохранены прежние значения для рядов ${conflicts.join(", ")}.` : "";
    const storageNote = saved ? "" : " Хранилище недоступно, скачайте замеры до закрытия страницы.";
    message("report-note", `Добавлено замеров: ${added}.${conflictNote}${storageNote}`, !saved || conflicts.length > 0);
    render();
  } catch (error) {
    message("report-note", error instanceof SyntaxError ? "Не удалось прочитать JSON-файл замеров." : error.message, true);
  }
});

function stopMedia() {
  mediaRevision += 1;
  cameraPending = false;
  releaseFieldResources();
  stream?.getTracks().forEach((track) => track.stop());
  stream = undefined;
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
  video.hidden = true;
  photo.hidden = true;
  photo.removeAttribute("src");
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  fileUrl = undefined;
  get("frame").hidden = true;
  get("empty-view").hidden = false;
  get("close-video").hidden = true;
  get("crossing-tick").hidden = true;
  message("field-state");
  stopAnalysis();
  return mediaRevision;
}

function showMedia() {
  get("drive-result").hidden = true;
  get("frame").hidden = false;
  get("empty-view").hidden = true;
  get("close-video").hidden = false;
  get("close-video").textContent = stream ? "Завершить проезд" : "Закрыть";
  message("media-note");
}

function listenForHeading() {
  const sensor = { abort: new AbortController(), heading: null, tick: -Infinity };
  cameraSensors = sensor;
  try {
    globalThis.DeviceOrientationEvent?.requestPermission?.()?.catch(() => {});
  } catch {
    // The manual advance control is available when motion permission is absent.
  }
  window.addEventListener("deviceorientation", (event) => {
    const heading = cameraHeading(event);
    if (heading === null) return;
    sensor.heading = heading;
    sensor.tick = performance.now();
  }, { signal: sensor.abort.signal });
}

async function keepScreenAwake() {
  const run = analysis;
  if (run?.mode !== "field" || !navigator.wakeLock || document.hidden || screenLock) return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (analysis !== run || screenLock) {
      await lock.release();
      return;
    }
    screenLock = lock;
    lock.addEventListener("release", () => {
      if (screenLock === lock) screenLock = undefined;
    }, { once: true });
  } catch {
    // Keep counting if the browser cannot hold the screen awake.
  }
}

function releaseFieldResources() {
  cameraSensors?.abort.abort();
  cameraSensors = undefined;
  screenLock?.release().catch(() => {});
  screenLock = undefined;
}

function selectFieldPass(c, first = 1, resume = false) {
  const checkpoint = resume ? checkpointFor(c) : null;
  const next = checkpoint ? Math.ceil(checkpoint / 2) : nextFieldPass(null, side.value, c.measurements, first);
  pass.value = String(next);
  lower.value = lowerSideForPass(next);
}

function saveFieldRow(c, run, status, reason) {
  const saveReason = reason ?? run.review ?? (status === "complete" && countFor(c) === 0 ? "no-crossings" : undefined);
  const saved = storeMeasurement(c, status, "auto", saveReason);
  if (saved) writeLocal(checkpointKey(c.code), status === "partial" ? c.row : null);
  else message("count-note", "Хранилище недоступно. Скачайте замеры до закрытия приложения.", true);
  return saved;
}

function saveInterruptedField() {
  const c = config();
  if (analysis?.mode !== "field" || !analysis.ready || !c?.row) return null;
  const saved = saveFieldRow(c, analysis, "partial", "interrupted");
  return saved ? `Ряд ${c.row} · сохранено ${formatCount(c.measurements.get(c.row).count)}.` : null;
}

async function openCamera({ retry = true } = {}) {
  if (standalone && !launch) return;
  get("drive-result").hidden = true;
  if (!navigator.mediaDevices?.getUserMedia) {
    message("media-note", "Для камеры откройте приложение по HTTPS или на localhost.", true);
    return;
  }
  const c = config();
  if (!c || !side.value) {
    render();
    if (!c) {
      get("route-settings").open = true;
      route.focus();
    } else {
      get("mounting").open = true;
      side.focus();
    }
    return;
  }
  const request = stopMedia();
  selectFieldPass(c, 1, true);
  cameraPending = true;
  listenForHeading();
  get("close-video").hidden = false;
  get("close-video").textContent = "Закрыть";
  render();
  message("media-note", "Разрешите доступ к камере в браузере.");
  try {
    const incoming = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
    });
    if (request !== mediaRevision) {
      incoming.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = incoming;
    incoming.getVideoTracks()[0].addEventListener("ended", () => {
      if (stream !== incoming) return;
      const checkpoint = saveInterruptedField();
      stopMedia();
      message("media-note", checkpoint ? `Камера отключилась. ${checkpoint} Нажмите «Продолжить проезд».`
        : "Камера отключилась. Откройте её снова, чтобы продолжить.", true);
    });
    video.controls = false;
    video.srcObject = stream;
    video.hidden = false;
    showMedia();
    message("media-note", "Открываем камеру…");
    // Some devices grant the stream before delivering the first playable frame.
    const timeout = setTimeout(() => {
      if (request !== mediaRevision || !cameraPending) return;
      if (retry && !document.hidden) {
        openCamera({ retry: false });
      } else {
        stopMedia();
        message("media-note", "Камера не передаёт кадры. Проверьте подключение и повторите запуск.", true);
      }
    }, 5000);
    try {
      await video.play();
    } finally {
      clearTimeout(timeout);
    }
    if (request !== mediaRevision) return;
    cameraPending = false;
    message("media-note");
    get("field-camera").scrollIntoView({ block: "nearest" });
    startLiveAnalysis();
  } catch (error) {
    if (request !== mediaRevision) return;
    stopMedia();
    const detail = error.name === "NotAllowedError" ? "Проверьте разрешение камеры в настройках браузера." : "Проверьте, доступна ли камера на этом устройстве.";
    message("media-note", `Камеру открыть не удалось. ${detail}`, true);
  }
}

get("camera").addEventListener("click", openCamera);
get("camera-viewport-start").addEventListener("click", openCamera);
get("open-video").addEventListener("click", () => videoPicker.click());
videoPicker.addEventListener("change", () => {
  const [file] = videoPicker.files;
  videoPicker.value = "";
  if (!file) return;
  stopMedia();
  fileUrl = URL.createObjectURL(file);
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|avif)$/i.test(file.name)) {
    photo.hidden = false;
    photo.src = fileUrl;
  } else {
    video.hidden = false;
    video.controls = true;
    video.src = fileUrl;
  }
  showMedia();
});
get("close-video").addEventListener("click", () => {
  let completed = false;
  if (analysis?.mode === "field" && analysis.ready) {
    const c = config();
    if (c?.row) {
      completed = saveFieldRow(c, analysis, "complete", analysis.observed ? undefined : "no-crossings");
    }
  }
  stopMedia();
  message("media-note");
  if (completed) {
    const c = config();
    const result = get("drive-result");
    result.textContent = "Проезд завершён · Ряд " + c.row + " · " + formatCount(c.measurements.get(c.row).count);
    result.hidden = false;
    result.scrollIntoView({ block: "nearest" });
  }
});
video.addEventListener("loadedmetadata", () => {
  if (video.videoWidth && video.videoHeight) {
    get("frame").style.setProperty("--ratio", video.videoWidth / video.videoHeight);
  }
});
function startLiveAnalysis() {
  if (stream && cameraSensors && !cameraPending && !analysis && !video.paused && activeMedia() === video) {
    analyze("field");
  }
}

video.addEventListener("loadeddata", () => {
  render();
  startLiveAnalysis();
});
video.addEventListener("playing", startLiveAnalysis);
photo.addEventListener("load", () => {
  if (photo.hidden) return;
  get("frame").style.setProperty("--ratio", photo.naturalWidth / photo.naturalHeight);
  render();
});
photo.addEventListener("error", () => {
  if (photo.hidden) return;
  stopMedia();
  message("media-note", "Фото открыть не удалось. Попробуйте JPEG или PNG.", true);
});
video.addEventListener("error", () => {
  if (!fileUrl || video.hidden) return;
  stopMedia();
  message("media-note", "Браузер не воспроизвёл запись. Попробуйте файл MP4 с кодеком H.264.", true);
});

function zoneSettings() {
  const [top, bottom, line] = limits.map((input) => input.valueAsNumber / 100);
  return { top, bottom, line, direction: get("direction").value };
}

function paintBoxes(boxes = []) {
  const width = overlay.clientWidth;
  const height = overlay.clientHeight;
  overlay.width = width || 1;
  overlay.height = height || 1;
  const ctx = overlay.getContext("2d");
  ctx.font = "bold 12px system-ui";
  ctx.lineWidth = 2;
  for (const box of boxes) {
    const x = box.x * width;
    const y = box.y * height;
    const text = box.id ? `№${box.id} ${box.counted ? "✓" : ""}` : `${Math.round(box.score * 100)}%`;
    ctx.strokeStyle = box.counted ? "#cbe7b9" : box.outside ? "#d7ddd9" : "#f2c372";
    ctx.strokeRect(x, y, box.w * width, box.h * height);
    ctx.fillStyle = "#202b24";
    ctx.fillRect(x, y, ctx.measureText(text).width + 8, 17);
    ctx.fillStyle = "#fff";
    ctx.fillText(text, x + 4, y + 12);
  }
}

function stopAnalysis(note = "", keepBoxes = false, error = false) {
  if (analysis?.mode === "field") releaseFieldResources();
  analysis = undefined;
  if (!keepBoxes) paintBoxes();
  message("ai-note", note, error);
  render();
}

function advanceField(run, c, manual = false) {
  if (!saveFieldRow(c, run, "complete")) {
    run.paused = true;
    message("field-state", "Пауза");
    render();
    return false;
  }
  selectFieldPass(c, pass.valueAsNumber + 1);
  run.counter = new CrossingCounter();
  run.observed = false;
  run.review = undefined;
  run.lastSeen = undefined;
  if (manual) run.turns = new PassTurns();
  message("ai-note", `Ряд ${c.row} сохранён. Подсчёт продолжается.`);
  render();
  return true;
}

function countFieldFrame(run, boxes, time, zone) {
  const c = config();
  if (!c?.row) return;
  const now = performance.now();
  const heading = cameraSensors && now - cameraSensors.tick < 1500 ? cameraSensors.heading : null;
  const seen = boxes.some((box) => box.score >= zone.startScore && withinZone(box, zone));
  const phase = run.turns.update({ heading, time, seen });
  if (phase === "turn") {
    paintBoxes();
    run.lastSeen = undefined;
    message("field-state", "Разворот");
    message("ai-note", "Разворот. Счёт приостановлен.");
    return;
  }
  if (phase === "advance" && !advanceField(run, c)) return;
  if (phase === "resume") run.counter = new CrossingCounter();
  const current = phase === "advance" ? config() : c;
  const { crossings, tracks } = run.counter.update(boxes, time, zone);
  run.observed ||= seen || crossings > 0;
  if (seen) run.lastSeen = time;
  else if (run.lastSeen != null && time - run.lastSeen >= 5) run.review ||= "visibility";
  message("field-state", "Считаем");
  paintBoxes(tracks);
  if (crossings) {
    adjustDraft(current, crossings, "auto");
    saveFieldRow(current, run, "partial");
    showIncrement(crossings);
    render();
  }
  const missingHeading = heading === null && now - run.startedAt > 3000;
  message("ai-note", missingHeading ? "Курс недоступен. Для смены ряда используйте «Следующий проезд вручную» в настройках." : "Автоподсчёт идёт.");
}

async function analyze(mode) {
  if (analysis) return;
  const media = activeMedia();
  const c = config();
  if (!media || (mode !== "preview" && (media !== video || !c || c.row === null || video.ended))) return;
  const run = { mode, media };
  analysis = run;
  render();
  if (mode === "field") keepScreenAwake();
  message("ai-note", "Загрузка модели…");
  if (mode === "field") message("field-state", "Подготовка камеры");
  try {
    const model = await loadDetector();
    if (analysis !== run) return;
    if (mode === "preview") {
      const boxes = await detectFrame(model, media, inputCanvas);
      if (analysis !== run) return;
      const zone = zoneSettings();
      const marked = boxes.map((box) => ({ ...box, outside: !withinZone(box, zone) }));
      paintBoxes(marked);
      stopAnalysis(`Штамбов в кадре: ${marked.length}. В рабочей зоне: ${marked.filter((box) => !box.outside).length}.`, true);
      return;
    }

    if (mode === "auto") {
      const key = draftKey(c);
      if (!drafts.has(key)) drafts.set(key, 0);
      if (!draftMethods.get(key)) draftMethods.set(key, "auto");
    }
    run.ready = true;
    render();
    run.counter = new CrossingCounter();
    if (mode === "field") {
      run.turns = new PassTurns();
      run.startedAt = performance.now();
      run.observed = c.measurements.get(c.row)?.status === "partial";
      run.review = c.measurements.get(c.row)?.review;
    }
    const zone = { ...zoneSettings(), startScore: model.meta.threshold };
    const continuationScore = Math.max(0.2, model.meta.threshold - 0.10);
    let lastTime = -1;
    message("ai-note", video.paused ? "Запустите воспроизведение проезда." : "Автоподсчёт идёт.");
    while (analysis === run) {
      const time = video.currentTime;
      if (!run.paused && !document.hidden && !video.paused && !video.seeking && video.readyState >= 2 && time > lastTime) {
        lastTime = time;
        const boxes = await detectFrame(model, video, inputCanvas, continuationScore);
        if (analysis !== run) break;
        if (run.paused || document.hidden) continue;
        if (mode === "field") countFieldFrame(run, boxes, time, zone);
        else {
          const { crossings, tracks } = run.counter.update(boxes, time, zone);
          paintBoxes(tracks);
          if (crossings) {
            adjustDraft(c, crossings, "auto");
            showIncrement(crossings);
            render();
          }
        }
      }
      await new Promise((done) => setTimeout(done, 90));
    }
  } catch (error) {
    if (analysis !== run) return;
    console.error(error);
    if (mode === "field") message("field-state", "Подсчёт недоступен");
    stopAnalysis("Не удалось запустить распознавание. Откройте приложение заново при подключении к интернету.", false, true);
  }
}

get("check-frame").addEventListener("click", () => analyze("preview"));
get("start-ai").addEventListener("click", () => analyze("auto"));
get("stop-ai").addEventListener("click", () => stopAnalysis("Подсчёт остановлен. Результат можно сохранить.", true));
get("next-field-pass").addEventListener("click", () => {
  const c = config();
  if (analysis?.mode !== "field" || !analysis.ready || analysis.paused || !c?.row) return;
  advanceField(analysis, c, true);
});
get("pause-field").addEventListener("click", () => {
  const run = analysis;
  if (run?.mode !== "field" || !run.ready) return;
  run.paused = !run.paused;
  run.counter = new CrossingCounter();
  run.lastSeen = undefined;
  message("field-state", run.paused ? "Пауза" : "Считаем");
  if (run.paused) {
    const c = config();
    const saved = c?.row && saveFieldRow(c, run, "partial");
    message("ai-note", saved ? "Подсчёт на паузе. Текущий ряд сохранён на телефоне." : "Подсчёт на паузе.");
    paintBoxes();
  } else message("ai-note", "Автоподсчёт идёт.");
  render();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && analysis?.mode === "field" && analysis.ready && !analysis.paused) {
    const checkpoint = saveInterruptedField();
    analysis.paused = true;
    analysis.review ||= "interrupted";
    analysis.lastSeen = undefined;
    message("field-state", "Пауза");
    message("ai-note", checkpoint ? `${checkpoint} Нажмите «Продолжить».` : "Подсчёт на паузе. Нажмите «Продолжить».");
    render();
  } else if (document.hidden && analysis?.mode === "auto") video.pause();
  else if (!document.hidden) keepScreenAwake();
});
video.addEventListener("play", () => {
  if (analysis?.mode === "auto") message("ai-note", "Автоподсчёт идёт.");
});
video.addEventListener("pause", () => {
  if (analysis?.mode === "auto" && !video.ended) message("ai-note", "Видео на паузе.");
});
video.addEventListener("seeking", () => {
  if (analysis?.mode === "auto") stopAnalysis("При перемотке подсчёт остановлен. Для повторного проезда начните новый замер.");
});
video.addEventListener("ended", () => {
  if (analysis?.mode === "auto") {
    const c = config();
    stopAnalysis("Видео закончилось. Результат можно сохранить.", true);
    if (c?.measurements.has(c.row)) openRow(c.row, countFor(c));
  }
  else render();
});

function paintGuide() {
  const [top, bottom, line] = limits.map((input) => input.valueAsNumber);
  const guide = get("guide");
  guide.style.top = `${top}%`;
  guide.style.bottom = `${100 - bottom}%`;
  guide.firstElementChild.style.left = `${line}%`;
}

for (const input of limits) {
  input.addEventListener("input", () => {
    const [top, bottom] = limits;
    if (top.valueAsNumber > bottom.valueAsNumber - 5) {
      if (input === top) bottom.value = top.valueAsNumber + 5;
      else top.value = bottom.valueAsNumber - 5;
    }
    saveGuide();
  });
}

function loadGuide() {
  const guide = readLocal(`guide:${side.value}`) ?? [42, 85, 50];
  limits.forEach((input, index) => { input.value = guide[index]; });
  get("direction").value = guide[3] ?? "both";
  paintGuide();
}

function saveGuide() {
  if (analysis) stopAnalysis("Подсчёт остановлен при изменении рабочей зоны.");
  paintGuide();
  writeLocal(`guide:${side.value}`, [...limits.map((limit) => limit.value), get("direction").value]);
}

get("direction").addEventListener("change", saveGuide);
side.addEventListener("change", loadGuide);
window.addEventListener("pagehide", () => {
  saveInterruptedField();
  stopMedia();
});
window.addEventListener("storage", (event) => {
  if (event.key?.startsWith(`${storagePrefix}report:`)) render();
});
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installation = event;
  get("install").hidden = false;
});
get("install-setup").addEventListener("click", () => get("install-help").showModal());
get("install").addEventListener("click", () => {
  if (!installation) return;
  get("install-help").close();
  installation.prompt();
  installation = undefined;
  get("install").hidden = true;
});
window.addEventListener("appinstalled", () => {
  installation = undefined;
  get("install").hidden = true;
});

const saved = readLocal("settings");
if (saved && validRoute(saved.code || defaultFieldCode())) {
  const legacyDemo = ![2, 3].includes(saved.version) && saved.code === "DEMO-01" && !readLocal("report:DEMO-01");
  const oldRows = Number(saved.rows);
  const oldDefault = validRoute(defaultFieldCode(), oldRows) ? defaultFieldCode(oldRows) : null;
  const oldReport = oldDefault && readLocal(`report:${oldDefault}`);
  route.value = legacyDemo ? "" : saved.code || (oldReport ? oldDefault : "");
  pass.value = saved.pass ?? "1";
  if (!pass.validity.valid) pass.value = "1";
  if (["left", "right"].includes(saved.side)) side.value = saved.side;
  if (["left", "right"].includes(saved.lower)) lower.value = saved.lower;
}
const url = new URL(location.href);
if (launch) {
  route.value = launch.code;
  side.value = launch.side;
  settings();
}
const phone = url.searchParams.get("phone");
if (["left", "right"].includes(phone)) {
  side.value = phone;
  settings();
  url.searchParams.delete("phone");
  history.replaceState(null, "", url);
}
const linkedRoute = url.searchParams.get("route");
if (validRoute(linkedRoute) && (standalone || legacyServer)) {
  route.value = linkedRoute;
  pass.value = "1";
  lower.value = "left";
  settings();
  url.searchParams.delete("route");
  history.replaceState(null, "", url);
}
get("mounting").open = !side.value;
loadGuide();
initDemo();
if (launch || legacyServer) {
  pairing = setupPairing({ profile: account?.id, config, readLocal, writeLocal, chooseRoute, nameFor: routeName, side, message, render });
  const initial = config();
  const member = initial && pairing.membership(initial.code);
  if (member?.role === "operator") {
    side.value = member.side;
    get("mounting").open = false;
    loadGuide();
  }
  sharedReport = createSharedReport({
    device: pairing.device,
    profile: account?.id,
    membership: pairing.membership,
    readQueue: () => readLocal("sync-outbox") ?? {},
    writeQueue: (queue) => writeLocal("sync-outbox", queue),
    setStatus: (status, error) => message("shared-report-status", status, error),
    receive(data) {
      const incoming = readTransfer(data);
      const key = `report:${incoming.code}`;
      const savedReport = readLocal(key);
      const measurements = savedReport ? readTransfer(savedReport).measurements : new Map();
      if (mergeSharedMeasurements(measurements, incoming.measurements)) {
        writeLocal(key, transferData(incoming.code, null, measurements));
      }
      pairing.status(data.code, data.team);
      if (config()?.code === incoming.code) render();
    },
  });
  message("shared-report-status", "Подключаем общий отчёт…");
  sharedReport.selectRoute(config());
  if (!standalone) pairing.join();
} else if (!standalone) {
  const link = get("shared-report-link");
  link.href = sharedReportUrl;
  link.hidden = false;
}
render();
if (launch) {
  get("field-camera").scrollIntoView({ block: "start" });
  openCamera();
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(standalone ? "./sw.js?accounts" : "./sw.js").catch(() => {
    message("media-note", "Автономный режим пока недоступен. Проверьте подключение и перезагрузите страницу.");
  });
}
