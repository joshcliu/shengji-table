// Run against a local preview: SHENGJI_TEST_URL=http://127.0.0.1:5178 npm run test:api
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const base = process.env.SHENGJI_TEST_URL || "http://127.0.0.1:5178";
assert(
  ["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname),
  "API tests require a local preview; never run them on the live shared table.",
);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
// First visits converge on one empty table, including simultaneous initialization.
const tables = await Promise.all(keys.map((key) => call("/api/table", key)));
assert(
  tables.every(
    (t) => t.code === tables[0].code && t.version === tables[0].version,
  ),
);
assert(
  tables[0].seats.every((seat) => seat === null),
  "Local shared table must be empty for this test.",
);
const joins = await Promise.all(
  keys.slice(0, 2).map((key, i) =>
    fetch(base + "/api/table", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Seat-Key": key },
      body: JSON.stringify({
        type: "join",
        name: `Visitor ${i}`,
        seat: i * 2,
        version: tables[0].version,
      }),
    }),
  ),
);
assert.deepEqual(joins.map((r) => r.status).sort(), [200, 409]);
const first = joins.findIndex((r) => r.status === 200),
  second = 1 - first;
let shared = await call("/api/table", keys[second]);
shared = await call("/api/table", keys[second], {
  type: "join",
  name: "Second",
  seat: second * 2,
  version: shared.version,
});
assert.equal(shared.host, false);
shared = await call("/api/table", keys[first], {
  type: "leave",
  version: shared.version,
});
assert.equal((await call("/api/table", keys[second])).host, true);
await call("/api/table", keys[second], {
  type: "leave",
  version: shared.version,
});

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
assert.equal(v.game.phase, "dealing");
assert.deepEqual(v.game.handCounts, [0, 0, 0, 0]);
let lastCount = 0;
while (v.game.phase === "dealing") {
  await delay(500);
  v = await call(path, keys[0], { type: "tick", version: v.version });
  const n = v.game.handCounts[0];
  assert(n >= lastCount && n <= 25);
  assert(v.game.handCounts.every((count) => count === n));
  assert.equal(v.game.hand.length, n);
  const hidden = await call(path, "");
  assert.equal(hidden.game.hand.length, 0);
  assert(!JSON.stringify(hidden).includes("initialHands"));
  lastCount = n;
}
assert.equal(v.game.phase, "calling");
assert.deepEqual(v.game.handCounts, [25, 25, 25, 25]);
// A caller other than the initial turn can flip without waiting for any pass.
const callers = await Promise.all(keys.map((k) => call(path, k)));
const caller = callers.findIndex(
  (r, i) => i !== v.game.turn && r.game.bidOptions.length,
);
if (caller >= 0) {
  v = await call(path, keys[caller], {
    type: "bid",
    cards: callers[caller].game.bidOptions[0],
    version: v.version,
  });
  assert.equal(v.game.bid.seat, caller);
}
while (v.game.phase === "calling") {
  await delay(500);
  v = await call(path, keys[0], { type: "tick", version: v.version });
}
const views = await Promise.all(keys.map((k) => call(path, k)));
assert.equal(new Set(views.flatMap((r) => r.game.hand)).size, 108);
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
      "shared-table initialization and simultaneous joins",
      "host transfer when leaving",
      "four players join",
      "timed deal and undealt-card redaction",
      "out-of-turn calling",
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
