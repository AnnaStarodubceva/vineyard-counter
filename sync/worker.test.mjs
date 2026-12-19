import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "./worker.mjs";
import { mergeMeasurements, readTransfer } from "../docs/measurements.mjs";

const origin = "https://vineavision.test";
const code = "R-25ADEF123456789012ABCDEF";
const left = crypto.randomUUID();
const right = crypto.randomUUID();
const outsider = crypto.randomUUID();
const stamp = "2026-12-20T08:00:00.000Z";
const row = (row, side, count = 5, status = "complete") => ({ row, side, count, status, savedAt: stamp, method: "auto" });

async function database() {
  const sql = new DatabaseSync(":memory:");
  for (const file of ["0000_vineyard_routes.sql", "0001_field_teams.sql"]) {
    sql.exec(await readFile(new URL(file, import.meta.url), "utf8"));
  }
  return {
    prepare(query) {
      const statement = sql.prepare(query);
      function bound(values) {
        return {
          all: () => ({ results: statement.all(...values) }),
          first: () => statement.get(...values) ?? null,
          run: () => /^\s*SELECT\b/i.test(query) ? { results: statement.all(...values) } : statement.run(...values),
        };
      }
      return { bind: (...values) => bound(values), ...bound([]) };
    },
    batch(statements) {
      sql.exec("BEGIN");
      try {
        const result = statements.map((statement) => statement.run());
        sql.exec("COMMIT");
        return result;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function request(db, endpoint, body, user = "owner") {
  return worker.fetch(new Request(new URL(endpoint, origin), {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, "oai-authenticated-user-id": user },
    body: JSON.stringify(body),
  }), { DB: db });
}

test("a private route joins by one invitation, assigns cameras and isolates other accounts", async () => {
  const db = await database();
  const endpoint = "/api/route-sync";
  const first = { code, device: left, measurements: [row(1, "left")] };
  assert.equal((await request(db, endpoint, first)).status, 200);
  const invitation = await request(db, "/api/team", { action: "invite", code, name: "Северный склон", side: "left", device: left });
  assert.equal(invitation.status, 200);
  const { token } = await invitation.json();
  const join = { action: "join", token, device: right };
  const joined = await request(db, "/api/team", join, "operator");
  assert.equal(joined.status, 200);
  assert.equal((await joined.json()).team.side, "right");
  assert.equal((await request(db, "/api/team", { ...join, device: outsider }, "other")).status, 404);
  assert.equal((await request(db, "/api/team", join, "operator")).status, 200);
  const partner = { code, device: right, member: true, measurements: [row(2, "right", 12)] };
  const saved = await request(db, endpoint, partner, "operator");
  assert.equal(saved.status, 200);
  const shared = await saved.json();
  assert.deepEqual(shared.measurements.map(({ row, count }) => [row, count]), [[1, 5], [2, 12]]);
  assert.deepEqual([...shared.team.sides].sort(), ["left", "right"]);
  assert.equal((await request(db, endpoint, { ...partner, measurements: [row(1, "right")] }, "operator")).status, 403);
  assert.equal((await request(db, endpoint, { ...partner, device: outsider }, "other")).status, 403);
  const observed = await request(db, endpoint, { code, device: outsider, measurements: [] }, "other");
  assert.deepEqual((await observed.json()).measurements, []);
  assert.equal((await request(db, "/api/team", { action: "invite", code, name: "Северный склон", side: "right", device: right }, "operator")).status, 403);
});

test("legacy sync keeps confirmed totals and shares review reasons and previous readings", async () => {
  const db = await database();
  const sync = (measurement) => request(db, "/api/route-sync", { code: "FIELD-OLD", measurements: [measurement] });
  await sync(row(1, "left", 5));
  const partial = await sync({ ...row(1, "left", 12, "partial"), savedAt: "2026-12-20T08:02:00.000Z" });
  assert.equal((await partial.json()).measurements[0].count, 5);
  const corrected = await sync({ ...row(1, "left", 4), savedAt: "2026-12-20T08:03:00.000Z", review: "visibility",
    history: [{ count: 5, method: "auto", status: "complete", savedAt: stamp }] });
  const reading = readTransfer(await corrected.json()).measurements.get(1);
  assert.equal(reading.review, "visibility");
  assert.equal(reading.history[0].count, 5);
  const { merged } = mergeMeasurements(new Map([[1, reading]]), new Map([[1, row(1, "left", 7)]]));
  assert.equal(merged.get(1).review, "conflict");
  assert.equal(merged.get(1).count, 4);
  assert.equal(merged.get(1).history[0].count, 7);
});
