import { smtpConnection } from "./mail.mjs";

const connection = smtpConnection();
if (!connection) {
  console.error("Укажите SMTP_HOST, SMTP_USER и SMTP_PASS в .env.");
  process.exitCode = 1;
} else {
  try {
    await connection.smtp.verify();
    console.log("Почтовый сервер подтвердил подключение. Письма не отправлялись.");
  } catch (error) {
    console.error("Не удалось подключиться к почтовому серверу.", error.code || "SMTP");
    process.exitCode = 1;
  } finally {
    connection.smtp.close();
  }
}
