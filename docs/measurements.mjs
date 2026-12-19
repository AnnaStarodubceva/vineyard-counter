export function validRoute(code, rows = null) {
  return typeof code === "string" && /^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(code)
    && (rows === null || (Number.isInteger(rows) && rows >= 1 && rows <= 200));
}

export function rowForPass(rows, pass, side, lowerSide) {
  const row = pass * 2 - Number(side === lowerSide);
  return rows === null || row <= rows ? row : null;
}

export const reviewLabels = {
  interrupted: "Проезд прервался",
  visibility: "Камера теряла ближний ряд",
  "no-crossings": "Автоподсчёт не подтвердил ни одного пересечения",
  conflict: "Есть разные замеры этого ряда",
};

export function snapshot(entry) {
  const { count, savedAt, method, status, author } = entry;
  return { count, savedAt, method, status, ...(author ? { author } : {}) };
}

export function measurementDetails(entry) {
  const review = Object.hasOwn(reviewLabels, entry.review) ? entry.review : undefined;
  const author = typeof entry.author === "string" ? entry.author.slice(0, 80) : "";
  const history = Array.isArray(entry.history) ? entry.history.filter((previous) => previous
    && Number.isSafeInteger(previous.count) && previous.count >= 0 && previous.count <= 1_000_000
    && typeof previous.savedAt === "string" && Number.isFinite(Date.parse(previous.savedAt))
    && ["manual", "auto", "mixed"].includes(previous.method)
    && ["partial", "complete"].includes(previous.status))
    .slice(0, 10).map((previous) => snapshot({
      ...previous, author: typeof previous.author === "string" ? previous.author.slice(0, 80) : "",
    })) : [];
  return {
    ...(review ? { review } : {}),
    ...(author ? { author } : {}),
    ...(history.length ? { history } : {}),
  };
}

export function readTransfer(file) {
  const legacy = file?.version === 1 && Number.isInteger(file.rows);
  if ((!legacy && file?.version !== 2) || !validRoute(file.code, legacy ? file.rows : null) || !Array.isArray(file.measurements)) {
    throw new Error("Нужен JSON-файл замеров из этого приложения.");
  }
  const measurements = new Map();
  for (const entry of file.measurements) {
    if (!entry || !Number.isSafeInteger(entry.row) || entry.row < 1 || (legacy && entry.row > file.rows)
      || !Number.isSafeInteger(entry.count) || entry.count < 0 || entry.count > 1_000_000
      || !["left", "right"].includes(entry.side) || !Number.isFinite(Date.parse(entry.savedAt))
      || measurements.has(entry.row)) {
      throw new Error("В файле есть некорректные или повторяющиеся замеры.");
    }
    const { row, count, side, savedAt, method = "manual", status = "complete" } = entry;
    if (!["manual", "auto", "mixed"].includes(method)) throw new Error("Неизвестный метод подсчёта.");
    if (!["partial", "complete"].includes(status)) throw new Error("Неизвестный статус замера.");
    measurements.set(row, { row, count, side, savedAt, method, status, ...measurementDetails(entry) });
  }
  return { code: file.code, rows: legacy ? file.rows : null, measurements };
}

export function transferData(code, rows, measurements) {
  const ordered = [...measurements.values()].sort((a, b) => a.row - b.row);
  return rows === null ? { version: 2, code, measurements: ordered } : { version: 1, code, rows, measurements: ordered };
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
      const previous = merged.get(row);
      const revisions = previous.history ?? [];
      if (!revisions.some((version) => version.savedAt === entry.savedAt && version.count === entry.count)) {
        merged.set(row, { ...previous, review: "conflict", history: [snapshot(entry), ...revisions].slice(0, 10) });
      }
    } else if (merged.get(row).status === "partial" && entry.status === "complete") {
      merged.set(row, entry);
    }
  }
  return { merged, added, conflicts };
}

export function reportCsv(code, rows, measurements) {
  const lines = ["Маршрут;Ряд;Проезд;Кусты;Статус;Метод"];
  const methods = { manual: "Ручной", auto: "Автоматический", mixed: "С ручной правкой" };
  const reportRows = rows === null ? [...measurements.keys()].sort((a, b) => a - b)
    : Array.from({ length: rows }, (_, index) => index + 1);
  for (const row of reportRows) {
    const entry = measurements.get(row);
    const count = entry?.count;
    const phase = entry?.status === "partial" ? "Незавершённый замер"
      : entry?.review ? "Требует проверки" : "Обследован";
    const status = entry ? `${phase};${methods[entry.method ?? "manual"]}` : "Ожидает замера;";
    lines.push(`${code};${row};${Math.ceil(row / 2)};${count ?? ""};${status}`);
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
