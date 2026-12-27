import nodemailer from "nodemailer";
import { randomInt, timingSafeEqual } from "node:crypto";

export function createMailer(env = process.env) {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass, SMTP_FROM: from = user } = env;
  if (!host || !user || !pass || !from) return null;
  const port = Number(env.SMTP_PORT || 465);
  const smtp = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: true, auth: { user, pass },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
    disableFileAccess: true, disableUrlAccess: true,
  });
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
export function challenges(deliver, now = Date.now) {
  const pending = new Map();
  const key = (email, purpose) => purpose + ":" + email;
  return {
    async request(email, purpose, eligible, send) {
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

export const emailCodes = challenges(createMailer());
