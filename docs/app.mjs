import { mergeMeasurements, readTransfer, reportCsv, rowForPass, transferData, validRoute } from "./measurements.mjs";
import { cameraHeading, defaultFieldCode, lowerSideForPass, nextFieldPass, PassTurns } from "./field-route.mjs";
import { CrossingCounter, withinZone } from "./tracking.mjs";
import { detectFrame, loadDetector } from "./vision.mjs";
import { createSharedReport, mergeSharedMeasurements, sharedReportUrl } from "./shared-report.mjs";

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
const storagePrefix = "vineyard-prototype-1:";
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
  get("field-camera").classList.toggle("is-live", field && analysis.ready === true);
  get("check-frame").hidden = !hasFrame;
  get("check-frame").disabled = !hasFrame || Boolean(analysis);
  get("start-ai").disabled = media !== video || !selected || video.ended || Boolean(analysis);
  get("start-ai").hidden = !hasVideo;
  get("stop-ai").hidden = !canStop;
  get("analysis-controls").hidden = !hasFrame && !hasVideo && !canStop;
  get("open-video").hidden = Boolean(stream);
  get("next-field-pass").hidden = !field;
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
  for (const control of [route, side, pass, lower]) control.disabled = field || cameraPending;
  for (const control of [...limits, get("direction")]) control.disabled = field;
  get("mounting-label").textContent = side.value === "left" ? "Левая камера" : side.value === "right" ? "Правая камера" : "Сторона установки телефона";
  get("row-label").textContent = selected ? `Ряд ${c.row}` : "Ряд не выбран";
  get("tally").value = count;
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
  const entries = [];
  let total = 0;
  if (ready) {
    const measurements = [...c.measurements.values()].sort((a, b) => a.row - b.row);
    for (const { row, count: measured, status } of measurements) {
      const entry = document.createElement("tr");
      entry.insertCell().textContent = row;
      entry.insertCell().textContent = Math.ceil(row / 2);
      entry.insertCell().textContent = status === "partial" ? `${measured} · в работе` : measured;
      entries.push(entry);
      total += measured;
    }
    if (entries.length === 0) {
      const entry = document.createElement("tr");
      const cell = entry.insertCell();
      cell.colSpan = 3;
      cell.className = "missing";
      cell.textContent = "Сохранённых замеров пока нет.";
      entries.push(entry);
    }
  }
  get("total").textContent = `${total} ${bushForms[plurals.select(total)]}`;
  get("results").replaceChildren(...entries);
}

function onRouteChange() {
  if (analysis) stopAnalysis("Автоподсчёт остановлен при смене настроек маршрута.");
  message("count-note");
  message("report-note");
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
function storeMeasurement(c, status, preferredMethod = "manual") {
  const method = draftMethods.has(draftKey(c)) ? draftMethods.get(draftKey(c)) ?? "manual" : c.measurements.get(c.row)?.method ?? "manual";
  c.measurements.set(c.row, {
    row: c.row, count: countFor(c), side: side.value, savedAt: new Date().toISOString(), status,
    method: draftMethods.has(draftKey(c)) || c.measurements.has(c.row) ? method : preferredMethod,
  });
  const saved = writeLocal(`report:${c.code}`, transferData(c.code, null, c.measurements));
  sharedReport?.queue(c.code, [c.measurements.get(c.row)]);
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
  stopAnalysis();
  return mediaRevision;
}

function showMedia() {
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

function selectFieldPass(c) {
  const next = nextFieldPass(null, side.value, c.measurements);
  pass.value = String(next);
  lower.value = lowerSideForPass(next);
}

async function openCamera() {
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
  selectFieldPass(c);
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
      stopMedia();
      message("media-note", "Камера отключилась. Откройте её снова, чтобы продолжить.", true);
    });
    video.controls = false;
    video.srcObject = stream;
    video.hidden = false;
    showMedia();
    await video.play();
    if (request !== mediaRevision) return;
    cameraPending = false;
    get("field-camera").scrollIntoView({ block: "nearest" });
    if (activeMedia() === video) analyze("field");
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
  if (analysis?.mode === "field" && analysis.observed) {
    const c = config();
    if (c?.row) {
      storeMeasurement(c, "complete", "auto");
      completed = true;
    }
  }
  stopMedia();
  message("media-note");
  if (completed) get("field-report").scrollIntoView({ block: "nearest" });
});
video.addEventListener("loadedmetadata", () => {
  if (video.videoWidth && video.videoHeight) {
    get("frame").style.setProperty("--ratio", video.videoWidth / video.videoHeight);
  }
});
video.addEventListener("loadeddata", () => render());
video.addEventListener("playing", () => {
  if (stream && cameraSensors && !cameraPending && !analysis) analyze("field");
});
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
  if (analysis?.mode === "field") releaseFieldResources();
  analysis = undefined;
  if (!keepBoxes) paintBoxes();
  message("ai-note", note, error);
  render();
}

function advanceField(run, c, manual = false) {
  storeMeasurement(c, "complete", "auto");
  selectFieldPass(c);
  run.counter = new CrossingCounter();
  run.observed = false;
  if (manual) run.turns = new PassTurns();
  message("ai-note", `Ряд ${c.row} сохранён. Подсчёт продолжается.`);
  render();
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
    message("ai-note", "Разворот. Счёт приостановлен.");
    return;
  }
  if (phase === "advance") advanceField(run, c);
  if (phase === "resume") run.counter = new CrossingCounter();
  const current = phase === "advance" ? config() : c;
  const { crossings, tracks } = run.counter.update(boxes, time, zone);
  run.observed ||= seen || crossings > 0;
  paintBoxes(tracks);
  if (crossings) {
    adjustDraft(current, crossings, "auto");
    const saved = storeMeasurement(current, "partial", "auto");
    if (!saved) message("count-note", "Хранилище недоступно. Скачайте замеры до закрытия приложения.", true);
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
    }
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
        if (mode === "field") countFieldFrame(run, boxes, time, zone);
        else {
          const { crossings, tracks } = run.counter.update(boxes, time, zone);
          paintBoxes(tracks);
          if (crossings) {
            adjustDraft(c, crossings, "auto");
            render();
          }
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
get("next-field-pass").addEventListener("click", () => {
  const c = config();
  if (analysis?.mode !== "field" || !c?.row) return;
  advanceField(analysis, c, true);
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) keepScreenAwake();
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
const phone = url.searchParams.get("phone");
if (["left", "right"].includes(phone)) {
  side.value = phone;
  settings();
  url.searchParams.delete("phone");
  history.replaceState(null, "", url);
}
get("mounting").open = !side.value;
loadGuide();
render();
if (location.origin === new URL(sharedReportUrl).origin) {
  sharedReport = createSharedReport({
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
        if (config()?.code === incoming.code) render();
      }
    },
  });
  message("shared-report-status", "Подключаем общий отчёт…");
  sharedReport.selectRoute(config());
} else {
  const link = get("shared-report-link");
  link.href = sharedReportUrl;
  link.hidden = false;
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    message("media-note", "Автономный режим пока недоступен. Проверьте подключение и перезагрузите страницу.");
  });
}
