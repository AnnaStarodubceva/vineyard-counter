import { mergeMeasurements, readTransfer, reportCsv, rowForPass, transferData, validRoute } from "./measurements.mjs";
import { CrossingCounter, withinZone } from "./tracking.mjs";
import { detectFrame, loadDetector } from "./vision.mjs";

const get = (id) => document.getElementById(id);
const route = get("route");
const rows = get("rows");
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
const storagePrefix = "vineyard-prototype-1:";
const volatile = new Map();
const drafts = new Map();
const draftMethods = new Map();
let stream;
let fileUrl;
let mediaRevision = 0;
let installation;
let analysis;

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
  element.textContent = content;
  element.hidden = !content;
  element.classList.toggle("error", error);
}

function config() {
  const code = route.value.trim().toUpperCase();
  const rowCount = rows.valueAsNumber;
  if (!validRoute(code, rowCount)) return null;
  const report = readLocal(`report:${code}`);
  const conflict = report && report.rows !== rowCount;
  const measurements = report && !conflict ? readTransfer(report).measurements : new Map();
  const row = rowForPass(rowCount, Number(pass.value), side.value, lower.value);
  return { code, rows: rowCount, row, measurements, conflict };
}

function setPassOptions(selected) {
  const lastRow = Number.isInteger(rows.valueAsNumber) && rows.validity.valid ? rows.valueAsNumber : 0;
  const options = [];
  for (let first = 1; first <= lastRow; first += 2) {
    const label = first === lastRow ? `Ряд ${first}` : `Ряды ${first}–${first + 1}`;
    options.push(new Option(label, Math.ceil(first / 2)));
  }
  pass.replaceChildren(...options);
  if (options.some((option) => option.value === selected)) pass.value = selected;
}

function settings() {
  writeLocal("settings", { code: route.value, rows: rows.value, side: side.value, pass: pass.value, lower: lower.value });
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
  get("check-frame").disabled = !media || Boolean(analysis);
  get("start-ai").disabled = media !== video || !selected || video.ended || Boolean(analysis);
  get("stop-ai").hidden = !analysis;
}

function render() {
  const c = config();
  const ready = Boolean(c && !c.conflict);
  const selected = ready && c.row !== null;
  const count = selected ? countFor(c) : 0;
  get("row-label").textContent = selected ? `Ряд ${c.row}` : "Ряд не выбран";
  get("tally").value = count;
  get("minus").disabled = !selected || count === 0;
  get("plus").disabled = !selected || count === 1_000_000;
  get("save").disabled = !selected || analysis?.mode === "auto";
  get("reset-count").disabled = !selected || analysis?.mode === "auto";
  renderAnalysis(selected);
  get("export-json").disabled = !ready || c.measurements.size === 0;
  get("export-csv").disabled = !ready;
  get("import-json").disabled = !ready;
  let routeNote = "";
  if (!c) routeNote = "Укажите код латиницей и число рядов от 1 до 200.";
  else if (c.conflict) routeNote = "С этим кодом уже сохранён маршрут с другим числом рядов. Восстановите число рядов или задайте новый код.";
  else if (c.row === null) routeNote = "На выбранной стороне в этом проезде нет ряда.";
  message("route-note", routeNote, !ready);
  const entries = [];
  let total = 0;
  if (ready) {
    for (let row = 1; row <= c.rows; row += 1) {
      const measured = c.measurements.get(row)?.count;
      const entry = document.createElement("tr");
      entry.insertCell().textContent = row;
      entry.insertCell().textContent = Math.ceil(row / 2);
      const result = entry.insertCell();
      result.textContent = measured ?? "Ожидает замера";
      result.classList.toggle("missing", measured === undefined);
      entries.push(entry);
      total += measured ?? 0;
    }
  }
  const forms = { one: "куст", few: "куста", many: "кустов", other: "кустов" };
  get("total").textContent = `${total} ${forms[new Intl.PluralRules("ru").select(total)]}`;
  get("results").replaceChildren(...entries);
}

function onRouteChange() {
  if (analysis) stopAnalysis("Автоподсчёт остановлен при смене настроек маршрута.");
  message("count-note");
  message("report-note");
  settings();
  render();
}

route.addEventListener("change", () => {
  route.value = route.value.trim().toUpperCase();
  onRouteChange();
});
rows.addEventListener("input", () => {
  setPassOptions(pass.value);
  onRouteChange();
});
side.addEventListener("change", onRouteChange);
lower.addEventListener("change", onRouteChange);
pass.addEventListener("change", () => {
  lower.value = Number(pass.value) % 2 === 1 ? "left" : "right";
  onRouteChange();
});

function changeTally(delta) {
  const c = config();
  if (!c || c.conflict || c.row === null) return;
  adjustDraft(c, delta, "manual");
  message("count-note");
  render();
}

get("minus").addEventListener("click", () => changeTally(-1));
get("plus").addEventListener("click", () => changeTally(1));
get("reset-count").addEventListener("click", () => {
  const c = config();
  if (!c || c.conflict || c.row === null || analysis?.mode === "auto") return;
  drafts.set(draftKey(c), 0);
  draftMethods.set(draftKey(c), null);
  message("count-note", "Новый замер начат с нуля.");
  render();
});
get("save").addEventListener("click", () => {
  const c = config();
  if (!c || c.conflict || c.row === null || analysis?.mode === "auto") return;
  const replaced = c.measurements.has(c.row);
  const method = draftMethods.has(draftKey(c)) ? draftMethods.get(draftKey(c)) ?? "manual" : c.measurements.get(c.row)?.method ?? "manual";
  c.measurements.set(c.row, { row: c.row, count: countFor(c), side: side.value, savedAt: new Date().toISOString(), method });
  const saved = writeLocal(`report:${c.code}`, transferData(c.code, c.rows, c.measurements));
  drafts.delete(draftKey(c));
  draftMethods.delete(draftKey(c));
  const action = replaced ? "Замер обновлён" : "Замер сохранён";
  message("count-note", saved ? `${action} для ряда ${c.row}.` : "Хранилище недоступно. Скачайте замеры до закрытия страницы.", !saved);
  render();
});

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
  if (!c || c.conflict || c.measurements.size === 0) return;
  const data = transferData(c.code, c.rows, c.measurements);
  download(`${c.code}-${side.value}.json`, JSON.stringify(data, null, 2), "application/json");
});
get("export-csv").addEventListener("click", () => {
  const c = config();
  if (!c || c.conflict) return;
  download(`${c.code}.csv`, reportCsv(c.code, c.rows, c.measurements), "text/csv;charset=utf-8");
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
    if (!c || c.conflict || incoming.code !== c.code || incoming.rows !== c.rows) {
      throw new Error("Код маршрута и число рядов в файле должны совпадать с настройками.");
    }
    const { merged, added, conflicts } = mergeMeasurements(c.measurements, incoming.measurements);
    const saved = writeLocal(`report:${c.code}`, transferData(c.code, c.rows, merged));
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
  stopAnalysis();
  return mediaRevision;
}

function showMedia() {
  get("frame").hidden = false;
  get("empty-view").hidden = true;
  get("close-video").hidden = false;
  message("media-note");
}

get("camera").addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    message("media-note", "Для камеры откройте приложение по HTTPS или на localhost.", true);
    return;
  }
  const request = stopMedia();
  get("close-video").hidden = false;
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
      stopMedia();
      message("media-note", "Камера отключилась. Откройте её снова, чтобы продолжить.", true);
    });
    video.controls = false;
    video.srcObject = stream;
    video.hidden = false;
    showMedia();
    await video.play();
  } catch (error) {
    if (request !== mediaRevision) return;
    stopMedia();
    const detail = error.name === "NotAllowedError" ? "Проверьте разрешение камеры в настройках браузера." : "Проверьте, доступна ли камера на этом устройстве.";
    message("media-note", `Камеру открыть не удалось. ${detail}`, true);
  }
});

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
  stopMedia();
  message("media-note");
});
video.addEventListener("loadedmetadata", () => {
  if (video.videoWidth && video.videoHeight) {
    get("frame").style.setProperty("--ratio", video.videoWidth / video.videoHeight);
  }
});
video.addEventListener("loadeddata", () => render());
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
    ctx.strokeStyle = box.counted ? "#ddeb8c" : box.outside ? "#d7ddd9" : "#ffdb78";
    ctx.strokeRect(x, y, box.w * width, box.h * height);
    ctx.fillStyle = "#202b24";
    ctx.fillRect(x, y, ctx.measureText(text).width + 8, 17);
    ctx.fillStyle = "#fff";
    ctx.fillText(text, x + 4, y + 12);
  }
}

function stopAnalysis(note = "", keepBoxes = false, error = false) {
  analysis = undefined;
  if (!keepBoxes) paintBoxes();
  message("ai-note", note, error);
  render();
}

async function analyze(mode) {
  if (analysis) return;
  const media = activeMedia();
  const c = config();
  if (!media || (mode === "auto" && (media !== video || !c || c.conflict || c.row === null || video.ended))) return;
  const run = { mode, media };
  analysis = run;
  render();
  message("ai-note", "Загрузка модели…");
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

    const key = draftKey(c);
    if (!drafts.has(key)) {
      drafts.set(key, 0);
      draftMethods.set(key, "auto");
    } else if (!draftMethods.get(key)) {
      draftMethods.set(key, "auto");
    }
    render();
    const counter = new CrossingCounter();
    const zone = { ...zoneSettings(), startScore: model.meta.threshold };
    const continuationScore = Math.max(0.2, model.meta.threshold - 0.10);
    let lastTime = -1;
    message("ai-note", video.paused ? "Запустите воспроизведение проезда." : "Автоподсчёт идёт.");
    while (analysis === run) {
      const time = video.currentTime;
      if (!video.paused && !video.seeking && video.readyState >= 2 && time > lastTime) {
        lastTime = time;
        const boxes = await detectFrame(model, video, inputCanvas, continuationScore);
        if (analysis !== run) break;
        const { crossings, tracks } = counter.update(boxes, time, zone);
        paintBoxes(tracks);
        if (crossings) {
          adjustDraft(c, crossings, "auto");
          render();
        }
      }
      await new Promise((done) => setTimeout(done, 90));
    }
  } catch (error) {
    if (analysis !== run) return;
    console.error(error);
    stopAnalysis("Не удалось запустить распознавание. Откройте приложение заново при подключении к интернету.", false, true);
  }
}

get("check-frame").addEventListener("click", () => analyze("preview"));
get("start-ai").addEventListener("click", () => analyze("auto"));
get("stop-ai").addEventListener("click", () => stopAnalysis("Подсчёт остановлен. Результат можно сохранить.", true));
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
  if (analysis?.mode === "auto") stopAnalysis("Видео закончилось. Результат можно сохранить.", true);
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
window.addEventListener("pagehide", stopMedia);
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
if (saved && validRoute(saved.code, Number(saved.rows))) {
  route.value = saved.code;
  rows.value = saved.rows;
  side.value = saved.side;
  lower.value = saved.lower;
}
setPassOptions(saved?.pass);
loadGuide();
render();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    message("media-note", "Автономный режим пока недоступен. Проверьте подключение и перезагрузите страницу.");
  });
}
