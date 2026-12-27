import { connect } from "./database.mjs";

import { createInterface } from "node:readline/promises";

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const email = (process.argv[2] ?? await prompt.question("Почта зарегистрированного администратора: ")).trim().toLowerCase();
prompt.close();
if (!email) throw Error("Usage: node server/admin.mjs EMAIL");
const db = connect();
const updated = db.prepare("UPDATE accounts SET admin=1 WHERE email=? AND blocked=0").run(email);
db.close();
if (!updated.changes) throw Error("Сначала зарегистрируйте активную учётную запись.");
console.log("Администратор назначен. Обновите страницу.");
