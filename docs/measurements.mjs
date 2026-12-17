export function validRoute(code, rows) {
  return typeof code === "string" && /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(code)
    && Number.isInteger(rows) && rows >= 1 && rows <= 200;
}

export function rowForPass(rows, pass, side, lowerSide) {
  const row = pass * 2 - Number(side === lowerSide);
  return row <= rows ? row : null;
}

export function readTransfer(file) {
  if (file?.version !== 1 || !validRoute(file.code, file.rows) || !Array.isArray(file.measurements)) {
    throw new Error("Нужен JSON-файл замеров из этого приложения.");
  }
  const measurements = new Map();
  for (const entry of file.measurements) {
    if (!entry || !Number.isInteger(entry.row) || entry.row < 1 || entry.row > file.rows
      || !Number.isSafeInteger(entry.count) || entry.count < 0 || entry.count > 1_000_000
      || !["left", "right"].includes(entry.side) || !Number.isFinite(Date.parse(entry.savedAt))
      || measurements.has(entry.row)) {
      throw new Error("В файле есть некорректные или повторяющиеся замеры.");
    }
    const { row, count, side, savedAt, method = "manual", status = "complete" } = entry;
    if (!["manual", "auto", "mixed"].includes(method)) throw new Error("Неизвестный метод подсчёта.");
    if (!["partial", "complete"].includes(status)) throw new Error("Неизвестный статус замера.");
    measurements.set(row, { row, count, side, savedAt, method, status });
  }
  return { code: file.code, rows: file.rows, measurements };
}

export function transferData(code, rows, measurements) {
  return { version: 1, code, rows, measurements: [...measurements.values()].sort((a, b) => a.row - b.row) };
}

export function mergeMeasurements(existing, incoming) {
  const merged = new Map(existing);
  let added = 0;
  const conflicts = [];
  for (const [row, entry] of incoming) {
    if (!merged.has(row)) {
      merged.set(row, entry);
      added += 1;
    } else if (merged.get(row).count !== entry.count) {
      conflicts.push(row);
    } else if (merged.get(row).status === "partial" && entry.status === "complete") {
      merged.set(row, entry);
    }
  }
  return { merged, added, conflicts };
}

export function reportCsv(code, rows, measurements) {
  const lines = ["Маршрут;Ряд;Проезд;Кусты;Статус;Метод"];
  const methods = { manual: "Ручной", auto: "Автоматический", mixed: "С ручной правкой" };
  for (let row = 1; row <= rows; row += 1) {
    const entry = measurements.get(row);
    const count = entry?.count;
    const phase = entry?.status === "partial" ? "Незавершённый замер" : "Обследован";
    const status = entry ? `${phase};${methods[entry.method ?? "manual"]}` : "Ожидает замера;";
    lines.push(`${code};${row};${Math.ceil(row / 2)};${count ?? ""};${status}`);
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
