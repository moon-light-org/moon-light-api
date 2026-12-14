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
  publications: {
    create: async (input, target) => ({ input, target }),
    list: async (view) => view,
    decide: async (id, status) => id === "pending" && status === "published",
  },
  listUsers: async () => [{ id: 3 }],
  approveLocation: async (id) => { approved = id; return true; },
  getUserByTelegramId: async (id) => id === "1" ? { id: 3, role: "admin" } : { role: "user" },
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
  const api = new URL("/api/", base);
  const post = (url, credentials, body, method = "POST") => fetch(url, {
    method, headers: { ...credentials, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const auth = { "X-Telegram-Init-Data": telegram };
  const draft = { title: "A guide", body: "Community advice" };
  const articles = new URL("articles", api);
  assert.equal((await post(articles, {}, draft)).status, 401);
  const incomplete = sign({ user: { id: 2, first_name: "Test" }, signature: "AAAA" }, process.env.BOT_TOKEN, new Date());
  assert.equal((await post(articles, { "X-Telegram-Init-Data": incomplete }, draft)).status, 403);
  const submitted = await post(articles, auth, { ...draft, status: "published", author_id: 99, kind: "newsfeed" });
  assert.equal(submitted.status, 201);
  assert.deepEqual(await submitted.json(), { input: { ...draft, source_url: null }, target: { kind: "articles", authorId: 3 } });
  assert.equal((await (await fetch(articles + "?pending=true")).json()).scope, "public");
  const mine = await (await fetch(new URL("users/me/articles", api), { headers: auth })).json();
  assert.equal(mine.scope, "mine");
  assert.equal(mine.authorId, 3);
  assert.equal((await post(base + "/newsfeed", auth, draft)).status, 401);
  assert.equal((await post(base + "/newsfeed", headers, { ...draft, source_url: "javascript:alert(1)" })).status, 400);
  assert.equal((await post(base + "/newsfeed", headers, draft)).status, 201);
  const approve = { status: "published" };
  assert.equal((await post(base + "/articles/pending", auth, approve, "PATCH")).status, 401);
  assert.equal((await post(base + "/articles/pending", headers, approve, "PATCH")).status, 204);
  assert.equal((await post(base + "/articles/closed", headers, approve, "PATCH")).status, 409);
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
