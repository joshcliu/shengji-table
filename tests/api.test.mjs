// Run against a local preview: SHENGJI_TEST_URL=http://127.0.0.1:5178 npm run test:api
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const base = process.env.SHENGJI_TEST_URL || "http://127.0.0.1:5178";
const keys = Array.from({ length: 4 }, () => randomBytes(32).toString("hex"));
async function call(path, key, body, expected = 200) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Seat-Key": key },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  assert.equal(r.status, expected, JSON.stringify(data));
  return data;
}
let v = await call("/api/rooms", keys[0], { name: "API host" }, 201);
const path = "/api/rooms/" + v.code;
for (let i = 1; i < 4; i++)
  v = await call(path, keys[i], {
    type: "join",
    name: "API player " + i,
    version: v.version,
  });
await call(path, keys[1], { type: "start", version: v.version }, 400);
v = await call(path, keys[0], { type: "start", version: v.version });
assert.deepEqual(v.game.handCounts, [25, 25, 25, 25]);
const views = await Promise.all(keys.map((k) => call(path, k)));
assert.equal(new Set(views.flatMap((r) => r.game.hand)).size, 100);
const spectator = await call(path, "");
assert.equal(spectator.game.hand.length, 0);
assert.equal(spectator.game.kitty.length, 0);
assert(!JSON.stringify(spectator).includes(keys[0]));
await call(path + "?export=1", keys[0], undefined, 400);
await call(path, keys[0], { type: "pass", version: -1 }, 409);
// Race the same valid turn: one commit must succeed, exactly one must conflict.
const before = v.version,
  actor = v.game.turn;
const race = await Promise.all(
  [0, 1].map(() =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Seat-Key": keys[actor],
      },
      body: JSON.stringify({ type: "auto", version: before }),
    }),
  ),
);
assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
v = await call(path, keys[0]);
let actions = 0;
while (v.game.phase !== "complete") {
  assert(++actions < 220);
  v = await call(path, keys[v.game.turn], { type: "auto", version: v.version });
}
const archive = await call(path + "?export=all", keys[0]);
assert.equal(archive.rounds.length, 1);
assert.equal(archive.rounds[0].game.phase, "complete");
assert(!JSON.stringify(archive).includes(keys[0]));
assert.equal(archive.rounds[0].game.initialHands.flat().length, 100);
await call(path + "?export=all", "", undefined, 400);
v = await call(path, keys[0], { type: "start", version: v.version });
assert.equal(v.game.round, 2);
assert.equal((await call(path + "?export=all", keys[0])).rounds.length, 1);
console.log(
  JSON.stringify({
    ok: true,
    checks: [
      "four players join",
      "server permission checks",
      "individual hidden hands",
      "spectator redaction",
      "concurrent move conflict",
      "full round through API",
      "persistent replay archive",
      "next round",
    ],
    actions,
  }),
);
