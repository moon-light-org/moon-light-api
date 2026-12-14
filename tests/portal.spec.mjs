import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { sign } from "@tma.js/init-data-node";
import { createApp } from "../dist/app.js";

const password = randomBytes(24).toString("hex");
process.env.ADMIN_USERNAME = "test-admin";
process.env.ADMIN_PASSWORD = password;
process.env.ADMIN_SESSION_SECRET = randomBytes(32).toString("hex");
process.env.BOT_TOKEN = "123:test-token";

let approved = null;
const server = createApp({
  listPortalPage: async (...args) => ({ items: [], total: 75, args }),
  listUsers: async () => [{ id: 3 }],
  approveLocation: async (id) => { approved = id; return true; },
  getUserByTelegramId: async () => ({ role: "admin" }),
}).listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + "/api/portal";
const login = (password) => fetch(base + "/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "test-admin", password }),
});
const now = Date.now;
try {
  const telegram = sign({ user: { id: 1, first_name: "Test" }, signature: "AAAA" }, process.env.BOT_TOKEN, new Date());
  assert.equal((await fetch(base + "/members", { headers: { "X-Telegram-Init-Data": telegram } })).status, 401);
  assert.equal((await login("wrong")).status, 401);
  const { token } = await (await login(password)).json();
  const headers = { Authorization: "Bearer " + token };
  assert.deepEqual(await (await fetch(base + "/members", { headers })).json(), [{ id: 3 }]);
  const page = await fetch(base + "/locations?page=3&size=10&pending=true", { headers });
  assert.deepEqual(await page.json(), { items: [], total: 75, args: ["locations", 20, 10, true, null] });
  const reviews = await fetch(base + "/locations/42/reviews?page=2", { headers });
  assert.deepEqual((await reviews.json()).args, ["reviews", 25, 25, false, 42]);
  assert.equal((await fetch(base + "/members?page=0", { headers })).status, 400);
  assert.equal((await fetch(base + "/reports?page=1&size=500", { headers })).status, 400);
  const url = base + "/locations/42/approve";
  assert.equal((await fetch(url, { method: "PATCH", headers: { Authorization: "Bearer " + token + "x" } })).status, 401);
  assert.equal(approved, null);
  assert.equal((await fetch(url, { method: "PATCH", headers })).status, 204);
  assert.equal(approved, 42);
  Date.now = () => now() + 31 * 60 * 1000;
  assert.equal((await fetch(base + "/members", { headers })).status, 401);
  Date.now = now;
  for (let i = 0; i < 8; i++) assert.equal((await login("wrong")).status, 401);
  assert.equal((await login(password)).status, 429);
} finally {
  Date.now = now;
  server.close();
}
console.log("Portal authentication and moderation tests passed");
