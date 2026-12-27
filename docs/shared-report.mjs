export const sharedReportUrl = "https://vineavision-field-sync.rhythmictick8.chatgpt.site/";

function order(entry) {
  return [Number(entry.status === "complete"), Date.parse(entry.savedAt), entry.count, entry.side, entry.method];
}

function compareMeasurements(left, right) {
  const leftOrder = order(left);
  const rightOrder = order(right);
  for (let index = 0; index < leftOrder.length; index += 1) {
    if (leftOrder[index] !== rightOrder[index]) return leftOrder[index] > rightOrder[index] ? 1 : -1;
  }
  return 0;
}

export function mergeSharedMeasurements(local, remote) {
  let changed = false;
  for (const [row, measurement] of remote) {
    const current = local.get(row);
    const comparison = current ? compareMeasurements(measurement, current) : 1;
    if (comparison > 0 || comparison === 0 && JSON.stringify(current) !== JSON.stringify(measurement)) {
      local.set(row, measurement);
      changed = true;
    }
  }
  return changed;
}

export function createSharedReport({ readQueue, writeQueue, receive, setStatus, device, profile, membership = () => null }) {
  let activeRoute;
  let running = false;
  let timer;
  let due = Infinity;

  function schedule(delay) {
    if (running) return;
    if (document.hidden || navigator.onLine === false) {
      clearTimeout(timer);
      due = Infinity;
      if (navigator.onLine === false) setStatus("Офлайн. Отправим замеры при подключении.");
      return;
    }
    const next = Date.now() + delay;
    if (due <= next) return;
    clearTimeout(timer);
    due = next;
    timer = setTimeout(() => {
      due = Infinity;
      synchronize();
    }, delay);
  }

  function queue(code, measurements) {
    const team = membership(code);
    if (team?.role === "operator") measurements = measurements.filter((entry) => entry.side === team.side);
    if (!measurements.length) return;
    const pending = readQueue();
    const entries = pending[code] ??= {};
    for (const entry of measurements) {
      const current = entries[entry.row];
      if (!current || compareMeasurements(entry, current) >= 0) entries[entry.row] = entry;
    }
    writeQueue(pending);
    schedule(900);
  }

  function selectRoute(config) {
    const code = config?.code;
    if (activeRoute === code) return;
    activeRoute = code;
    if (config) queue(code, [...config.measurements.values()]);
    schedule(100);
  }

  function acknowledge(code, sent) {
    if (!sent.length) return;
    const pending = readQueue();
    const entries = pending[code];
    if (!entries) return;
    for (const entry of sent) {
      const current = entries[entry.row];
      if (current && compareMeasurements(entry, current) === 0) delete entries[entry.row];
    }
    if (!Object.keys(entries).length) delete pending[code];
    writeQueue(pending);
  }

  async function exchange(code, measurements) {
    const team = membership(code);
    const allowed = team?.role === "operator" ? measurements.filter((entry) => entry.side === team.side) : measurements;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch("/api/route-sync", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-Vinea-Profile": profile, "Content-Type": "application/json" },
        body: JSON.stringify({ code, device, member: team?.role === "operator", measurements: allowed }),
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) throw new Error("Не удалось обновить общий отчёт.");
      const report = await response.json();
      if (report.code !== code) throw new Error("Получен другой маршрут.");
      receive(report);
      acknowledge(code, measurements);
    } finally {
      clearTimeout(deadline);
    }
  }

  async function synchronize() {
    const pending = readQueue();
    const codes = [...new Set([activeRoute, ...Object.keys(pending)].filter(Boolean))].slice(0, 4);
    if (!codes.length) return;
    running = true;
    let retryAt = 6500;
    try {
      for (const code of codes) await exchange(code, Object.values(pending[code] ?? {}).slice(0, 40));
      if (Object.keys(readQueue()).length) {
        setStatus("Отправляем сохранённые замеры…");
        retryAt = 1200;
      } else {
        setStatus("Общий отчёт синхронизирован.");
      }
    } catch {
      setStatus("Общий отчёт пока недоступен. Замеры сохраняются на телефоне.", true);
      retryAt = 10_000;
    } finally {
      running = false;
      schedule(retryAt);
    }
  }

  window.addEventListener("online", () => schedule(0));
  window.addEventListener("offline", () => schedule(0));
  document.addEventListener("visibilitychange", () => schedule(0));
  return { queue, selectRoute };
}
