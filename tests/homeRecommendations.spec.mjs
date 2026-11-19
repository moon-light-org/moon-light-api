import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../dist/app.js";
import { rankHomePlaces } from "../dist/domain/homeRecommendations.js";
import { resolveHomePosition } from "../dist/domain/homePosition.js";

const place = (id, distance_km, checkin_count, review_count) => ({
  id, distance_km, checkin_count, review_count, name: `Place ${id}`,
});
const ranked = rankHomePlaces([
  place(1, 1, 0, 0), place(2, 5, 1, 0), place(3, 2, 0, 3), place(4, 3, 0, 0),
]);
assert.deepEqual(ranked.nearby.map(({ id }) => id), [1, 3, 4, 2]);
assert.deepEqual(ranked.popular.map(({ id }) => id), [3, 2]);
assert.deepEqual(ranked.firstCheckIn.map(({ id }) => id), [1, 3, 4]);

assert.deepEqual(resolveHomePosition({}, {}), { center: null, source: "none" });
assert.deepEqual(resolveHomePosition({}, { "x-vercel-ip-latitude": "51.5", "x-vercel-ip-longitude": "-0.1" }),
  { center: { latitude: 51.5, longitude: -0.1 }, source: "ip" });
assert.deepEqual(resolveHomePosition({}, { "x-vercel-ip-latitude": "100", "x-vercel-ip-longitude": "-0.1" }),
  { center: null, source: "none" });
assert.deepEqual(resolveHomePosition({ lat: "40", lon: "-73" }, { "x-vercel-ip-latitude": "51.5", "x-vercel-ip-longitude": "-0.1" }),
  { center: { latitude: 40, longitude: -73 }, source: "precise" });
assert.throws(() => resolveHomePosition({ lat: "91", lon: "0" }, {}));

let requestedCenter = null;
let mockPlaces = [place(1, 1, 0, 0), place(2, 5, 1, 0), place(3, 2, 0, 3)];
const db = { async listHomePlaces(center) { requestedCenter = center; return mockPlaces; } };
const server = createApp(db).listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}/api/home`;
try {
  const home = await fetch(`${base}?lat=40&lon=-73`).then((res) => res.json());
  assert.deepEqual(requestedCenter, { latitude: 40, longitude: -73 });
  assert.equal(home.source, "precise");
  assert.deepEqual(home.popular.map(({ id }) => id), [3, 2]);
  assert.deepEqual(home.firstCheckIn.map(({ id }) => id), [1, 3]);
  const ipHome = await fetch(base, { headers: { "x-vercel-ip-latitude": "51.5", "x-vercel-ip-longitude": "-0.1" } }).then((res) => res.json());
  assert.equal(ipHome.source, "ip");
  assert.deepEqual(requestedCenter, { latitude: 51.5, longitude: -0.1 });
  const unknownHome = await fetch(base, { headers: { "x-vercel-ip-latitude": "bad", "x-vercel-ip-longitude": "-0.1" } }).then((res) => res.json());
  assert.equal(unknownHome.source, "none");
  assert.equal(requestedCenter, null);
  const section = await fetch(`${base}/first-check-in?offset=1`).then((res) => res.json());
  assert.deepEqual(section.places.map(({ id }) => id), [3]);
  assert.equal(section.total, 2);
  mockPlaces = Array.from({ length: 25 }, (_, index) => place(index + 1, index, 1, 0));
  const firstPage = await fetch(`${base}/popular`).then((res) => res.json());
  const secondPage = await fetch(`${base}/popular?offset=20`).then((res) => res.json());
  assert.equal(firstPage.places.length, 20);
  assert.equal(firstPage.nextOffset, 20);
  assert.equal(secondPage.places.length, 5);
  assert.equal(secondPage.nextOffset, null);
  assert.equal((await fetch(`${base}?lat=99&lon=0`)).status, 400);
  assert.equal((await fetch(`${base}/popular?offset=-1`)).status, 400);
} finally {
  server.close();
}
console.log("home recommendation tests passed");
