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
async function readyAll(path, players) {
  let view;
  for (const key of players) {
    view = await call(path, key);
    view = await call(path, key, {
      type: "ready",
      ready: true,
      version: view.version,
    });
  }
  return view;
}
// Every visitor resolves to the same shared table, with no empty seats.
const tables = await Promise.all(keys.map((key) => call("/api/table", key)));
assert(
  tables.every((t) => t.code === tables[0].code && t.seats.every(Boolean)),
);
const friendsBoards = await Promise.all(keys.map((key) => call("/api/finding-friends", key)));
assert(tables.every(t => t.mode === "classic" && t.seats.length === 4));
assert(friendsBoards.every(t => t.mode === "friends" && t.code === friendsBoards[0].code));
assert.notEqual(friendsBoards[0].code, tables[0].code);
// Each browser gets exactly one solo table, even across simultaneous first opens.
const solo = "/api/solo";
const [alice, aliceAgain, bob] = await Promise.all(
  [keys[0], keys[0], keys[1]].map((key) => call(solo, key)),
);
assert.equal(alice.code, aliceAgain.code);
assert.equal(new Set([alice.code, bob.code, tables[0].code]).size, 3);
for (const table of [alice, bob]) {
  assert.equal(table.host, true);
  assert.equal(table.canStart, true);
  assert.equal(table.requiresReady, false);
  assert.deepEqual(table.seats.map(s => s.kind), ["human", "v2", "v2", "v2"]);
}
await call("/api/rooms/" + alice.code, keys[1], undefined, 400);
const [alicePlaying, bobPlaying] = await Promise.all([alice, bob].map((table, i) =>
  call(solo, keys[i], { type: "start", version: table.version }),
));
assert.equal(alicePlaying.game.phase, "dealing");
assert.equal(bobPlaying.game.phase, "dealing");
await call(solo, keys[0], { type: "reset", version: alicePlaying.version });
const bobResumed = await call(solo, keys[1]);
assert.equal(bobResumed.game.id, bobPlaying.game.id);
assert.equal(bobResumed.version, bobPlaying.version);
assert.equal((await call(solo + "?export=human", keys[0])).rounds.length, 1);
assert.equal((await call(solo + "?export=human", keys[1])).rounds.length, 0);
assert.equal((await call("/api/table", keys[0])).you, tables[0].you);
// Exercise races in an isolated local table, preserving the shared preview.
let setup = await call("/api/rooms", keys[0], { name: "Setup" }, 201);
const setupPath = "/api/rooms/" + setup.code;
assert.equal(setup.seats.filter((s) => s.kind === "v2").length, 3);
for (const style of ["heuristic", "v2", "v1"]) {
  setup = await call(setupPath, keys[0], {
    type: "set-bot-style",
    style,
    version: setup.version,
  });
  assert.equal(setup.botStyle, style);
  assert.deepEqual(
    setup.seats.map((s) => s.kind),
    ["human", style, style, style],
  );
}
setup = await call(setupPath, keys[0], {
  type: "leave",
  version: setup.version,
});
assert(setup.seats.every((s) => s.kind === "v1"));
const joins = await Promise.all(
  keys.slice(0, 2).map((key, i) =>
    fetch(base + setupPath, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Seat-Key": key },
      body: JSON.stringify({
        type: "join",
        name: `Visitor ${i}`,
        seat: i * 2,
        version: setup.version,
      }),
    }),
  ),
);
assert.deepEqual(joins.map((r) => r.status).sort(), [200, 409]);
const first = joins.findIndex((r) => r.status === 200),
  second = 1 - first;
let shared = await call(setupPath, keys[second]);
shared = await call(setupPath, keys[second], {
  type: "join",
  name: "Second",
  seat: second * 2,
  version: shared.version,
});
assert.equal(shared.host, false);
assert.equal(shared.leaderSeat, first * 2);
await call(
  setupPath,
  keys[second],
  { type: "transfer-leader", seat: second * 2, version: shared.version },
  400,
);
shared = await call(setupPath, keys[first], {
  type: "transfer-leader",
  seat: second * 2,
  version: shared.version,
});
assert.equal(shared.host, false);
assert.equal(shared.leaderSeat, second * 2);
await call(
  setupPath,
  keys[first],
  { type: "start", version: shared.version },
  400,
);
shared = await readyAll(setupPath, keys.slice(0, 2));
shared = await call(setupPath, keys[second], {
  type: "start",
  version: shared.version,
});
assert.equal(shared.host, true);
assert.equal(shared.game.phase, "dealing");
assert.deepEqual(
  (await call(setupPath + "?export=human", keys[second])).rounds,
  [],
);
await call(setupPath + "?export=human", "", undefined, 400);
shared = await call(setupPath, keys[second], {
  type: "reset",
  version: shared.version,
});
const resetData = await call(setupPath + "?export=human", keys[second]);
assert.equal(resetData.rounds.length, 1);
assert.equal(resetData.rounds[0].status, "reset");
assert.equal(
  resetData.rounds[0].events[0].lineup.filter((p) => p.kind === "human").length,
  2,
);
assert.equal(
  (await call(setupPath + "?export=all", keys[second])).rounds.length,
  0,
);
shared = await call(setupPath, keys[second], {
  type: "transfer-leader",
  seat: first * 2,
  version: shared.version,
});

shared = await call(setupPath, keys[first], {
  type: "leave",
  version: shared.version,
});
assert.equal((await call(setupPath, keys[second])).host, true);
await call(setupPath, keys[second], {
  type: "leave",
  version: shared.version,
});

let v = await call("/api/rooms", keys[0], { name: "API host" }, 201);
const path = "/api/rooms/" + v.code;
const keepConnected = setInterval(() => {
  for (const key of keys)
    fetch(base + path, { headers: { "X-Seat-Key": key } }).catch(() => {});
}, 4000);
keepConnected.unref();
for (let i = 1; i < 4; i++)
  v = await call(path, keys[i], {
    type: "join",
    name: "API player " + i,
    seat: i,
    version: v.version,
  });
// Concurrent swaps are serialized; a full table keeps all four identities.
const swaps = await Promise.all(
  [1, 2].map((i) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Seat-Key": keys[i] },
      body: JSON.stringify({
        type: "switch-seat",
        seat: 0,
        version: v.version,
      }),
    }),
  ),
);
assert.deepEqual(swaps.map((r) => r.status).sort(), [200, 409]);
const swappedViews = await Promise.all(keys.map((key) => call(path, key)));
assert.equal(new Set(swappedViews.map((view) => view.you)).size, 4);
assert.equal(swappedViews[0].host, true);
assert.equal(swappedViews[0].you, 0, "requests do not move the recipient");
const invited = swappedViews[0].swapRequests[0];
const sender = invited.fromSeat;
await call(
  path,
  keys[sender],
  {
    type: "accept-seat-swap",
    requestId: invited.id,
    version: swappedViews[0].version,
  },
  400,
);
v = await call(path, keys[0], {
  type: "accept-seat-swap",
  requestId: invited.id,
  version: swappedViews[0].version,
});
assert.equal(v.you, sender);
assert.equal(v.host, true);
assert.equal(v.swapRequests.length, 0);
// Restore the original seat order for the round-play checks below.
for (let i = 0; i < 4; i++) {
  v = await call(path, keys[i]);
  if (v.you !== i) {
    const target =
      v.seats[i].name === "API host" ? 0 : Number(v.seats[i].name.slice(-1));
    v = await call(path, keys[i], {
      type: "switch-seat",
      seat: i,
      version: v.version,
    });
    v = await call(path, keys[target], {
      type: "accept-seat-swap",
      requestId: v.swapRequests[0].id,
      version: v.version,
    });
  }
}
await call(
  path,
  randomBytes(32).toString("hex"),
  { type: "switch-seat", seat: 1, version: v.version },
  400,
);
await call(path, keys[1], { type: "start", version: v.version }, 400);
await call(path, keys[0], { type: "start", version: v.version }, 400);
await call(
  path,
  randomBytes(32).toString("hex"),
  { type: "ready", ready: true, version: v.version },
  400,
);
v = await readyAll(path, keys.slice(0, 3));
assert.equal(v.allReady, false);
await call(path, keys[0], { type: "start", version: v.version }, 400);
v = await readyAll(path, keys.slice(3));
assert.equal(v.allReady, true);
const readyVersion = v.version;
v = await call(path, keys[1], {
  type: "ready",
  ready: false,
  version: v.version,
});
await call(path, keys[0], { type: "start", version: readyVersion }, 409);
await call(path, keys[0], { type: "start", version: v.version }, 400);
v = await readyAll(path, [keys[1]]);
v = await call(path, keys[0], { type: "start", version: v.version });
assert.equal(v.game.phase, "dealing");
await call(
  path,
  keys[1],
  { type: "switch-seat", seat: 0, version: v.version },
  400,
);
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
// Burying receives five minutes; finish it manually, then time a real card play.
assert(v.game.turnRemaining >= 298 && v.game.turnRemaining <= 300);
const buryDealer = v.game.dealer;
for (let seat = 0; seat < 4; seat++) {
  if (seat === buryDealer) continue;
  const denied = await call(
    path,
    keys[seat],
    {
      type: "bury",
      cards: views[seat].game.hand.slice(0, 8),
      version: v.version,
    },
    400,
  );
  assert.match(denied.error, /Only the dealer/);
}
const dealerView = views[buryDealer];
assert.equal(dealerView.game.hand.length, 33);
const buried = dealerView.game.hand.slice(0, 8);
v = await call(path, keys[buryDealer], {
  type: "bury",
  cards: buried,
  version: v.version,
});
assert.equal(v.game.phase, "play");
assert.equal(v.game.turn, buryDealer);
assert.deepEqual(v.game.kitty, buried);
assert.equal(v.game.hand.length, 25);
assert.deepEqual(v.game.handCounts, [25, 25, 25, 25]);
assert.deepEqual((await call(path, keys[(buryDealer + 1) % 4])).game.kitty, []);
// Exercise a real one-minute human turn with a different player doing the polling.
const timedSeat = v.game.turn;
const observingKey = keys[(timedSeat + 1) % 4];
const timedVersion = v.version;
assert(v.game.turnRemaining >= 58 && v.game.turnRemaining <= 60);
const early = await call(path, observingKey, {
  type: "tick",
  version: v.version,
  now: Date.now() + 120000,
});
assert.equal(
  early.version,
  timedVersion,
  "client timestamps cannot force an early timeout",
);
assert.equal(early.game.phase, "play");
while (v.game.turnRemaining > 0) {
  await delay(1000);
  v = await call(path, observingKey);
  assert.equal(v.game.phase, "play");
}
const timeoutRace = await Promise.all(
  [0, 1].map(() =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Seat-Key": observingKey,
      },
      body: JSON.stringify({ type: "tick", version: v.version }),
    }),
  ),
);
assert.deepEqual(timeoutRace.map((r) => r.status).sort(), [200, 409]);
v = await call(path, observingKey);
assert.equal(v.game.phase, "play");
assert.equal(v.game.events.filter((e) => e.type === "timeout").length, 1);
assert.equal(v.game.events.find((e) => e.type === "timeout").seat, timedSeat);
assert.equal(v.game.trick.length, 1);
assert(v.game.turnRemaining >= 59 && v.game.turnRemaining <= 60);
assert(v.seats.every((s) => s.kind === "human"));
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
  const turnKey = keys[v.game.turn];
  if (actions <= 2) {
    const actorView = await call(path, turnKey);
    v = await call(path, turnKey, {
      type: "play",
      cards: actorView.game.suggested,
      hintConsulted: actions === 1,
      version: v.version,
    });
  } else v = await call(path, turnKey, { type: "auto", version: v.version });
}
const archive = await call(path + "?export=all", keys[0]);
assert.equal(archive.rounds.length, 1);
assert.equal(archive.rounds[0].game.phase, "complete");
const dataset = await call(path + "?export=human", keys[0]);
assert.equal(dataset.rounds.length, 1);
const logged = dataset.rounds[0];
assert.equal(logged.status, "completed");
assert.deepEqual(logged.result, archive.rounds[0].game.result);
assert.deepEqual(logged.initialHands, archive.rounds[0].game.initialHands);
const moves = logged.events.filter((e) => e.type === "play");
assert(
  moves.every(
    (e) =>
      e.participant && ["manual", "autoplay", "timeout"].includes(e.source),
  ),
);
assert.deepEqual(
  moves.filter((e) => e.source === "manual").map((e) => e.hintConsulted),
  [true, false],
);
assert.equal(moves.filter((e) => e.source === "timeout").length, 1);
assert(!JSON.stringify(dataset).includes("API host"));
assert(keys.every((k) => !JSON.stringify(dataset).includes(k)));
assert(!JSON.stringify(archive).includes(keys[0]));
assert.equal(archive.rounds[0].game.initialHands.flat().length, 100);
await call(path + "?export=all", "", undefined, 400);
assert.equal(v.allReady, false);
assert.equal(v.requiresReady, false);
assert.equal(v.canStart, true);
await call(path, keys[1], { type: "start", version: v.version }, 400);
v = await call(path, keys[0], { type: "start", version: v.version });
assert.equal(v.game.round, 2);
assert.equal((await call(path + "?export=all", keys[0])).rounds.length, 1);
// Leave mid-deal, let a newcomer inherit that exact hand, then reset.
await delay(2100);
v = await call(path, keys[0], { type: "tick", version: v.version });
const oldHand = (await call(path, keys[2])).game.hand;
v = await call(path, keys[2], { type: "leave", version: v.version });
assert.equal(v.seats[2].kind, "v2");
assert.deepEqual(v.game.hand, []);
const newcomer = randomBytes(32).toString("hex");
v = await call(path, newcomer, {
  type: "join",
  name: "Late joiner",
  version: v.version,
});
assert.equal(v.you, 2);
assert.deepEqual(v.game.hand, oldHand);
await call(
  path,
  randomBytes(32).toString("hex"),
  { type: "join", name: "Fifth", version: v.version },
  400,
);
await call(path, "", { type: "reset", version: v.version }, 400);
const seatsBeforeReset = v.seats;
v = await call(path, newcomer, { type: "reset", version: v.version });
assert.equal(v.game, null);
const finished = await call(path + "?export=human", newcomer);
assert.deepEqual(
  finished.rounds.map((r) => r.status),
  ["completed", "reset"],
);
const seatChanges = finished.rounds[1].events.filter(
  (e) => e.type === "seat-change",
);
assert.equal(seatChanges.length, 2);
assert.equal(seatChanges[1].lineup[2].participant, v.participant);
assert(!JSON.stringify(finished).includes("Late joiner"));
assert.deepEqual(
  v.seats.map(({ name, kind }) => ({ name, kind })),
  seatsBeforeReset.map(({ name, kind }) => ({ name, kind })),
);
assert(v.seats.every((s) => s.level === 2));
assert.equal((await call(path + "?export=all", keys[0])).rounds.length, 1);
assert.equal(v.allReady, false);
v = await readyAll(path, [keys[0], keys[1], newcomer, keys[3]]);
v = await call(path, keys[0], { type: "start", version: v.version });
assert.equal(v.game.round, 1);
assert.deepEqual(v.game.levels, [2, 2]);
assert.deepEqual(v.game.handCounts, [0, 0, 0, 0]);
console.log(
  JSON.stringify({
    ok: true,
    checks: [
      "shared-table initialization and simultaneous joins",
      "leader-only start and explicit leadership handoff",
      "leader transfer when leaving",
      "four players join",
      "new-game readiness, unready withdrawal, stale-start rejection, and next round without ready-up",
      "simultaneous swap requests and recipient-only acceptance",
      "timed deal and undealt-card redaction",
      "out-of-turn calling",
      "server permission checks",
      "individual hidden hands",
      "only dealer can manually bury eight cards and lead",
      "spectator redaction",
      "concurrent move conflict",
      "real 60-second timeout observed by another player",
      "duplicate timeout protection and renewed countdown",
      "full round through API",
      "persistent replay archive",
      "next round",
      "mid-round bot takeover and leave",
      "four-human limit",
      "non-leader reset with saved archive retained",
    ],
    actions,
  }),
);
