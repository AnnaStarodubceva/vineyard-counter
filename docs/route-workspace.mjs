import qrcode from "./qrcode.mjs";

const get = (id) => document.getElementById(id);

export function initDemo() {
  const dialog = get("demo-run");
  const image = dialog.querySelector("img");
  const mark = get("demo-mark");
  const count = get("demo-total");
  const result = get("demo-result");
  const note = get("demo-note");
  const trunks = [{ x: .415, y: .66, width: .093, height: .40 }, { x: .744, y: .91, width: .15, height: .66 }];
  let frame;

  function finish() {
    mark.hidden = true;
    count.value = "2 куста";
    result.hidden = false;
    note.textContent = "Пример замера появился в отчёте демо.";
  }

  function play() {
    cancelAnimationFrame(frame);
    count.value = "0 кустов";
    result.hidden = true;
    note.textContent = "Рамка следует за кустом до линии подсчёта.";
    image.style.left = "0";
    image.style.top = "0";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    let start;
    const draw = (now) => {
      start ??= now;
      const time = (now - start) / 1000;
      if (time >= 5.8) {
        finish();
        return;
      }
      const offset = .09 + time * .195;
      const depth = .86 + Math.min(.63, time * .12);
      const coordinates = trunks.map((trunk) => ({ ...trunk, projected: trunk.x * 2.1 - offset }));
      const bushes = coordinates.filter(({ projected }) => projected <= .5).length;
      const caption = ["0 кустов", "1 куст", "2 куста"][bushes];
      if (count.value !== caption) {
        count.value = caption;
        note.textContent = "Штамб пересёк линию, счётчик прибавил один куст.";
      }
      const focus = coordinates.reduce((a, b) => Math.abs(a.projected - .49) < Math.abs(b.projected - .49) ? a : b);
      mark.hidden = focus.projected < .12 || focus.projected > .93;
      mark.classList.toggle("counted", focus.projected <= .5 && focus.projected >= .37);
      mark.style.left = `${(focus.projected - focus.width / 2) * 100}%`;
      mark.style.top = `${(focus.y * 2.52 - depth - focus.height) * 100}%`;
      mark.style.width = `${focus.width * 100}%`;
      mark.style.height = `${focus.height * 100}%`;
      image.style.left = `${-offset * 100}%`;
      image.style.top = `${-depth * 100}%`;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  }

  get("play-demo").addEventListener("click", () => {
    dialog.showModal();
    play();
  });
  get("restart-demo").addEventListener("click", play);
  dialog.addEventListener("close", () => cancelAnimationFrame(frame));
}

function paintInvite(canvas, url) {
  const code = qrcode(0, "M");
  code.addData(url);
  code.make();
  const count = code.getModuleCount();
  const dot = Math.floor(canvas.width / (count + 8));
  const start = Math.floor((canvas.width - count * dot) / 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#261423";
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (code.isDark(row, col)) ctx.fillRect(start + col * dot, start + row * dot, dot, dot);
    }
  }
}

export function setupPairing({ profile, config, readLocal, writeLocal, chooseRoute, nameFor, side, message, render }) {
  let device = readLocal("team-device");
  if (!device) {
    device = crypto.randomUUID();
    writeLocal("team-device", device);
  }
  const dialog = get("pair-dialog");
  const qr = get("invite-qr");
  get("pair-phone").hidden = false;

  function membership(code) {
    return readLocal(`team:${code}`);
  }

  async function request(action, payload) {
    const response = await fetch("/api/team", {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      headers: { "X-Vinea-Profile": profile, "Content-Type": "application/json" },
      body: JSON.stringify({ action, device, ...payload }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error ?? "Не удалось подключиться к общему отчёту.");
    }
    return response.json();
  }

  function status(code, team) {
    if (team?.role) {
      writeLocal(`team:${code}`, { role: team.role, side: team.side });
      if (team.name) writeLocal(`route-name:${code}`, team.name);
    }
    if (config()?.code !== code) return;
    const paired = team?.sides ?? [];
    const detail = paired.length === 2 ? "Обе стороны готовы."
      : paired.length === 1 ? "Ждём подключения второго телефона." : "";
    message("pair-status", detail);
    message("pair-camera-state", detail);
  }

  get("pair-phone").addEventListener("click", async () => {
    const c = config();
    if (!c || !side.value || membership(c.code)?.role === "operator") return;
    get("invite-field").hidden = true;
    get("copy-invite").hidden = true;
    qr.hidden = true;
    dialog.showModal();
    if (!/^R-[A-F0-9]{24}$/.test(c.code)) {
      message("invite-note", "Создайте именованный маршрут через «Новый участок», чтобы подключить второй телефон.");
      return;
    }
    message("invite-note", "Создаём приглашение…");
    try {
      const data = await request("invite", { code: c.code, name: nameFor(c.code), side: side.value });
      const link = new URL(location.pathname, location.origin);
      link.searchParams.set("invite", data.token);
      get("invite-url").value = link.href;
      paintInvite(qr, link.href);
      qr.hidden = false;
      get("invite-field").hidden = false;
      get("copy-invite").hidden = false;
      message("invite-note", "Отсканируйте QR-код вторым телефоном. Приглашение действует 1 час.");
      status(c.code, data.team);
      render();
    } catch (error) {
      message("invite-note", error.message, true);
    }
  });
  get("copy-invite").addEventListener("click", async () => {
    const input = get("invite-url");
    try {
      await navigator.clipboard.writeText(input.value);
      message("invite-note", "Ссылка скопирована.");
    } catch {
      input.select();
    }
  });

  async function join() {
    const url = new URL(location.href);
    const token = url.searchParams.get("invite");
    if (!token) return;
    dialog.showModal();
    message("invite-note", "Подключаем телефон к маршруту…");
    try {
      const data = await request("join", { token });
      status(data.code, data.team);
      if (!chooseRoute(data.code, data.team.side)) throw new Error("Завершите текущий проезд и откройте приглашение снова.");
      status(data.code, data.team);
      url.searchParams.delete("invite");
      history.replaceState(null, "", url);
      const camera = data.team.side === "left" ? "левая" : "правая";
      message("invite-note", `${data.team.name} · ${camera} камера подключена.`);
      render();
    } catch (error) {
      message("invite-note", error.message, true);
    }
  }

  return { device, membership, status, join };
}
