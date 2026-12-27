import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { connect } from "./database.mjs";
import { api } from "./api.mjs";

test("registration, sessions, account isolation, team access and blocking", async (t) => {
  const db = connect(":memory:");
  const server = createServer((req, res) => api(db, req, res, origin, req.url));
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
    const credentials = { email, name: "Анна", password: crypto.randomUUID() };
    return { call, credentials };
  }

  const owner = client("owner@example.test");
  const user = client("user@example.test");
  const { id } = await owner.call("register", owner.credentials, undefined, 201);
  assert.equal((await owner.call("session")).admin, 0);
  db.prepare("UPDATE accounts SET admin=1 WHERE id=?").run(id);
  const guest = await user.call("register", user.credentials, undefined, 201);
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
  await user.call("logout");
  assert.ok((await user.call("session")).guest);
});
