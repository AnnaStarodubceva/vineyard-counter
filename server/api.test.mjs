import { challenges } from "./mail.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { connect } from "./database.mjs";
import { api } from "./api.mjs";

test("registration, sessions, account isolation, team access and blocking", async (t) => {
  const db = connect(":memory:");
  const inbox = new Map();
  const codes = challenges(async (email, purpose, code) => inbox.set(email, code));
  const server = createServer((req, res) => api(db, req, res, origin, req.url, codes));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(() => { server.close(); db.close(); });

  function client(email) {
    let cookie = "";
    let id;
    async function call(action, extra = {}, path = "/api/account", status = 200) {
      const response = await fetch(origin + path, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json",
          "X-Vinea-Profile": id ?? "", "oai-authenticated-user-id": "forged" },
        body: JSON.stringify({ id, action, ...extra }),
      });
      const data = await response.json();
      assert.equal(response.status, status, JSON.stringify(data));
      if (response.headers.has("set-cookie")) {
        assert.match(response.headers.get("set-cookie"), /HttpOnly/);
        cookie = response.headers.get("set-cookie").split(";")[0];
      }
      if (data.id) id = data.id;
      return data;
    }
    const credentials = { email, name: "Иванова Анна Петровна", password: crypto.randomUUID() };
    async function register() {
      await call("request-code", { email, name: credentials.name, purpose: "register" });
      assert.ok((await call("session")).guest);
      return call("register", { ...credentials, code: inbox.get(email) }, undefined, 201);
    }
    return { call, credentials, register };
  }

  const owner = client("owner@example.test");
  const user = client("user@example.test");
  owner.credentials.password = "abcdefgh";
  await owner.call("register", { ...owner.credentials, password: "abcdefg" }, undefined, 400);
  const { id } = await owner.register();
  assert.equal((await owner.call("session")).admin, 0);
  db.prepare("UPDATE accounts SET admin=1 WHERE id=?").run(id);
  const guest = await user.register();
  await user.call("register", user.credentials, undefined, 409);
  await user.call("users", {}, undefined, 403);
  await user.call("access", { target: id, blocked: true }, undefined, 403);
  await owner.call("access", { target: id, blocked: true }, undefined, 403);
  assert.equal((await owner.call("users")).total, 2);
  const code = "R-25ADEF123456789012ABCDEF";
  const device = crypto.randomUUID();
  await owner.call("add-plot", { code, name: "Участок" });
  await owner.call("add-plot", { code, name: "Участок" });
  const plots = (await owner.call("reports")).routes;
  assert.equal(plots.length, 1);
  assert.deepEqual(plots[0].measurements, []);
  const report = { code, device, measurements: [{ row: 1, count: 10, side: "left",
    method: "auto", status: "complete", savedAt: new Date().toISOString() }] };
  const sync = "/api/route-sync";
  assert.equal((await owner.call("", report, sync)).measurements[0].count, 10);
  assert.equal((await user.call("", { code, measurements: [] }, sync)).measurements.length, 0);
  const route = (await owner.call("reports")).routes[0];
  assert.equal(route.code, code);
  assert.equal(route.measurements[0].count, 10);
  assert.deepEqual((await user.call("reports")).routes, []);
  const invite = await owner.call("invite", { device, name: "Участок", code, side: "left" }, "/api/team");
  const other = crypto.randomUUID();
  await user.call("join", { device: other, token: invite.token }, "/api/team");
  const linked = { device: other, code, member: true, measurements: [] };
  assert.equal((await user.call("", linked, sync)).measurements[0].count, 10);
  await owner.call("access", { target: guest.id, blocked: true });
  await user.call("", linked, sync, 401);
  await user.call("login", user.credentials, undefined, 401);
  await owner.call("access", { target: guest.id, blocked: false });
  await user.call("login", user.credentials);
  const email = user.credentials.email;
  await owner.call("request-code", { email, purpose: "reset" });
  const reset = { email, code: inbox.get(email), password: "01234567" };
  await owner.call("reset", { ...reset, password: "0123456" }, undefined, 400);
  await owner.call("reset", reset);
  assert.ok((await user.call("session")).guest);
  await owner.call("reset", reset, undefined, 400);
  await user.call("login", user.credentials, undefined, 401);
  await user.call("login", reset);
  await user.call("logout");
  assert.ok((await user.call("session")).guest);
});

test("code purpose, cooldown, attempts, replacement and expiration", async () => {
  let time = 0;
  let code;
  const codes = challenges(async (_, __, value) => { code = value; }, () => time);
  const request = () => codes.request("a", "register", true, s => s);
  assert.equal(await request(), 200);
  assert.equal(await request(), 429);
  assert.equal(codes.consume("a", "reset", code), false);
  assert.equal(codes.consume("b", "register", code), false);
  for (let i = 0; i < 5; i++) assert.equal(codes.consume("a", "register", "invalid"), false);
  assert.equal(codes.consume("a", "register", code), false);
  time += 60000;
  assert.equal(await request(), 200);
  time += 600000;
  assert.equal(codes.consume("a", "register", code), false);
  assert.equal(await request(), 200);
  assert.equal(codes.consume("a", "register", code), true);
  assert.equal(codes.consume("a", "register", code), false);
});
