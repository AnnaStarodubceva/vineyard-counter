import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import nodemailer from "nodemailer";
import { randomInt, timingSafeEqual } from "node:crypto";

// The Windows setup dialog stores a per-user DPAPI secret outside the web root.
let cachedSecret;
function localPassword(host, user) {
  if (process.platform !== "win32" || !user) return;
  const file = host === "smtp.yandex.ru" ? "data/yandex.dpapi" :
    host === "smtp.gmail.com" ? "data/gmail.dpapi" : null;
  if (!file) return;
  try {
    const encrypted = readFileSync(file, "utf8").trim();
    if (cachedSecret?.encrypted !== encrypted) {
      const script = '$ErrorActionPreference="Stop"; Add-Type -AssemblyName System.Security; ' +
        '$data=[Convert]::FromBase64String([Console]::ReadLine()); ' +
        '$bytes=[Security.Cryptography.ProtectedData]::Unprotect($data,$null,"CurrentUser"); ' +
        '[Console]::Write([Text.Encoding]::UTF8.GetString($bytes))';
      const value = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
        { input: encrypted + "\n", encoding: "utf8", windowsHide: true, timeout: 6000, stdio: "pipe" });
      cachedSecret = { encrypted, value };
    }
    return cachedSecret.value;
  } catch {
    return undefined;
  }
}

export function smtpConnection(env = process.env) {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: password, SMTP_FROM: from = user } = env;
  const pass = password || localPassword(host, user);
  if (!host || !user || !pass || !from) return null;
  const port = Number(env.SMTP_PORT || 465);
  const smtp = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: true, auth: { user, pass },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return { smtp, from };
}

export function createMailer(env = process.env) {
  const connection = smtpConnection(env);
  if (!connection) return null;
  const { smtp, from } = connection;
  return async (email, purpose, code) => {
    const subject = purpose === "register" ? "Подтверждение почты" : "Восстановление доступа";
    await smtp.sendMail({
      from: { name: "VineaVision", address: from }, to: { address: email, name: "" },
      subject: subject + " · VineaVision",
      text: subject + "\n\nВаш код VineaVision — " + code +
        "\n\nКод действует 10 минут. Никому его не сообщайте. Если вы не запрашивали код, проигнорируйте письмо.",
    });
  };
}

// Ephemeral challenges for the single-process SQLite server. Restart invalidates pending codes.
export function challenges(sender, now = Date.now, getMailer = () => sender) {
  const pending = new Map();
  const key = (email, purpose) => purpose + ":" + email;
  return {
    async request(email, purpose, eligible, send) {
      const deliver = getMailer();
      if (!deliver) return send(503, { error: "Отправка писем ещё не настроена. Обратитесь к администратору VineaVision." });
      const id = key(email, purpose);
      const time = now();
      for (const [k, entry] of pending) if (entry.expires <= time) pending.delete(k);
      if (pending.get(id)?.retry > time || pending.size >= 5000) {
        return send(429, { error: "Запросите новый код через минуту." });
      }
      const entry = { retry: time + 60000, expires: time + 600000, tries: 5 };
      pending.set(id, entry);
      const code = String(randomInt(1000000)).padStart(6, "0");
      const dispatch = async () => {
        try {
          await deliver(email, purpose, code);
          entry.code = Buffer.from(code);
          return true;
        } catch {
          console.warn("SMTP delivery failed");
          return false;
        }
      };
      if (purpose === "reset") {
        // Do not expose whether this address has an account through SMTP latency.
        if (eligible) void dispatch();
      } else if (!await dispatch()) {
        return send(503, { error: "Не удалось отправить письмо. Проверьте адрес и повторите через минуту." });
      }
      return send(200, { requested: true });
    },
    consume(email, purpose, value) {
      const id = key(email, purpose);
      const entry = pending.get(id);
      if (!entry?.code || entry.expires <= now() || entry.tries <= 0) return false;
      entry.tries--;
      if (typeof value !== "string" || !/^\d{6}$/.test(value) ||
          !timingSafeEqual(entry.code, Buffer.from(value))) return false;
      pending.delete(id);
      return true;
    },
  };
}

// Read the current configuration for each request so setup needs no restart.
export const emailCodes = challenges(null, Date.now, createMailer);
