import assert from "node:assert/strict";
import { once } from "node:events";
import { sign } from "@tma.js/init-data-node";
import { createApp } from "../dist/app.js";
import { CheckInError } from "../dist/domain/checkIn.js";

process.env.BOT_TOKEN = "123:test-token";
let submitted = null;
let cooldown = false;
const db = {
  async getUserByTelegramId(id) { return id === "123" ? { id: 17 } : null; },
  async listActivity(userId, type, offset, limit) {
    return { userId, type, offset, limit };
  },
  async createLocationCheckIn(input) {
    submitted = input;
    if (cooldown) throw new CheckInError("Come back tomorrow.", 409, "COOLDOWN");
    return { id: 7, checkedInAt: "2026-11-04T00:00:00Z", nextEligibleAt: "2026-11-05T00:00:00Z" };
  },
};
const server = createApp(db).listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}/api/locations/42/check-ins`;
const initData = sign({ user: { id: 123, first_name: "Test" }, signature: "AAAA" }, process.env.BOT_TOKEN, new Date());
const position = { latitude: 51.5, longitude: -0.1, accuracyMeters: 8 };
const post = (body, auth = true) => fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(auth ? { "X-Telegram-Init-Data": initData } : {}) },
  body: JSON.stringify(body),
});

try {
  assert.equal((await post(position, false)).status, 401);
  assert.equal((await post({ ...position, accuracyMeters: null })).status, 201);
  assert.deepEqual(submitted, { telegramId: "123", locationId: 42, ...position, accuracyMeters: null });
  assert.equal((await post({ ...position, accuracyMeters: -1 })).status, 400);
  cooldown = true;
  const conflict = await post(position);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).code, "COOLDOWN");

  const activity = new URL("/api/users/me/activity", url);
  const headers = { "X-Telegram-Init-Data": initData };
  assert.equal((await fetch(activity)).status, 401);
  const preview = await (await fetch(activity, { headers })).json();
  assert.equal(Object.keys(preview).length, 4);
  assert.equal(preview.checkins.limit, 2);
  activity.search = "?type=reviews&userId=99&offset=2";
  assert.deepEqual(await (await fetch(activity, { headers })).json(), {
    reviews: { userId: 17, type: "reviews", offset: 2, limit: 20 },
  });
  activity.search = "?type=invalid";
  assert.equal((await fetch(activity, { headers })).status, 400);
} finally {
  server.close();
}

console.log("check-in route tests passed");
