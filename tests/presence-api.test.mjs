import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const base = process.env.SHENGJI_TEST_URL || "http://127.0.0.1:5178";
assert(
  ["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname),
  "Local tests only",
);
const keys = Array.from({ length: 4 }, () => randomBytes(32).toString("hex"));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function call(path, key, body, status = 200) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Seat-Key": key },
    body: body ? JSON.stringify(body) : undefined,
  });
  const v = await r.json();
  assert.equal(r.status, status, JSON.stringify(v));
  return v;
}
let v = await call("/api/rooms", keys[0], { name: "Presence dealer" }, 201);
const path = "/api/rooms/" + v.code;
for (let seat = 1; seat < 4; seat++)
  v = await call(path, keys[seat], {
    type: "join",
    name: "Presence " + seat,
    seat,
    version: v.version,
  });
let activeKeys = [...keys];
const heartbeat = setInterval(() => {
  for (const key of activeKeys)
    fetch(base + path, { headers: { "X-Seat-Key": key } }).catch(() => {});
}, 3000);
heartbeat.unref();
try {
  for (const key of keys)
    v = await call(path, key, {
      type: "ready",
      ready: true,
      version: v.version,
    });
  v = await call(path, keys[0], { type: "start", version: v.version });
  while (["dealing", "calling"].includes(v.game.phase)) {
    await pause(500);
    v = await call(path, keys[1], { type: "tick", version: v.version });
  }
  assert.equal(v.game.phase, "bury");
  assert.equal(v.game.dealer, 0);
  const id = v.game.id,
    initialVersion = v.version;
  // Heartbeats alone must not invalidate any submitted game version.
  const refreshed = await call(path, keys[0]);
  assert.equal(refreshed.version, initialVersion);
  assert(refreshed.seats.every((s) => !s.disconnected));
  activeKeys = keys.slice(1);
  const deadline = Date.now() + 22000;
  do {
    await pause(500);
    v = await call(path, keys[1]);
    assert(Date.now() < deadline, "disconnect detection timed out");
  } while (!v.seats[0].disconnected);
  assert.equal(v.seats[0].kind, "human");
  assert(v.seats[0].botControlled);
  assert.equal(v.game.turnRemaining, null);
  await call(
    path,
    randomBytes(32).toString("hex"),
    { type: "join", name: "Intruder", seat: 0, version: v.version },
    400,
  );
  v = await call(path, keys[1], { type: "tick", version: v.version });
  assert.equal(v.game.phase, "play");
  assert.deepEqual(v.game.handCounts, [25, 25, 25, 25]);
  assert.equal(v.game.id, id);
  assert.equal(v.game.turn, 0);
  assert.equal(
    v.game.events.filter((e) => e.type === "disconnected" && e.seat === 0)
      .length,
    1,
  );
  assert.equal(v.game.kitty.length, 0, "other players cannot see the bottom");
  const successor = v.leaderSeat;
  assert([1, 2, 3].includes(successor));
  const reservedVersion = v.version;
  // Reconnect using the same capability: no join, no new deal, no replacement seat.
  activeKeys = [...keys];
  v = await call(path, keys[0]);
  assert.equal(v.you, 0);
  assert.equal(v.version, reservedVersion);
  assert.equal(v.game.hand.length, 25);
  assert.equal(v.seats[0].disconnected, false);
  assert.equal(v.seats[0].botControlled, false);
  v = await call(path, keys[0], { type: "tick", version: v.version });
  assert.equal(v.leaderSeat, successor);
  assert.equal(v.host, false);
  assert.equal(v.game.id, id);
  assert.equal(v.game.turn, 0);
  assert.equal(v.game.hand.length, 25);
  assert(v.game.turnRemaining >= 59);
  assert.equal(v.game.trick.length, 0);
  assert.equal(
    v.game.events.filter((e) => e.type === "reconnected" && e.seat === 0)
      .length,
    1,
  );
  const seats = v.seats.map((s) => s.name);
  await call(
    path,
    randomBytes(32).toString("hex"),
    { type: "restart", version: v.version },
    400,
  );
  v = await call(path, keys[1], { type: "restart", version: v.version });
  assert.equal(v.game, null);
  assert.equal(v.allReady, false);
  const dataset = await call(path + "?export=human", keys[1]);
  assert.equal(dataset.rounds.length, 1);
  const round = dataset.rounds[0];
  assert.equal(round.status, "reset");
  const coveredBury = round.events.find((e) => e.type === "bury");
  assert.equal(coveredBury.source, "cover");
  assert.equal(coveredBury.policy, "v1");
  assert.equal(coveredBury.participant, round.finalSeats[0].participant);
  await call(path, keys[0], { type: "start", version: v.version }, 400);
  assert.deepEqual(
    v.seats.map((s) => s.name),
    seats,
  );
  v = await call(path, keys[2], { type: "reset", version: v.version });
  assert.equal(v.game, null);
  assert.deepEqual(
    v.seats.map((s) => s.name),
    seats,
  );
  // Give seat zero leadership again to exercise a second handoff in the lobby.
  v = await call(path, keys[successor], {
    type: "transfer-leader",
    seat: 0,
    version: v.version,
  });
  activeKeys = keys.slice(1, 3);
  const cleanupDeadline = Date.now() + 22000;
  do {
    await pause(500);
    v = await call(path, keys[1]);
    assert(
      Date.now() < cleanupDeadline,
      "waiting-table disconnect detection timed out",
    );
  } while (!v.seats[0].disconnected || !v.seats[3].disconnected);
  assert(v.needsPresenceSync);
  v = await call(path, keys[1], { type: "tick", version: v.version });
  const lobbyLeader = v.leaderSeat;
  assert([1, 2].includes(lobbyLeader));
  v = await call(path, keys[1], { type: "reset", version: v.version });
  assert.equal(v.game, null);
  assert.equal(v.leaderSeat, lobbyLeader);
  assert.deepEqual(
    v.seats.map((s) => s.kind),
    ["v1", "human", "human", "v1"],
  );
  assert.deepEqual(
    v.seats.slice(1, 3).map((s) => s.name),
    seats.slice(1, 3),
  );
  assert.equal((await call(path, keys[0])).you, -1);
  await call(
    path,
    keys[0],
    { type: "ready", ready: true, version: v.version },
    400,
  );
  v = await call(path, keys[0], {
    type: "join",
    name: "Rejoining player",
    seat: 0,
    version: v.version,
  });
  assert.equal(v.you, 0);
  assert.equal(v.host, false);
  console.log(
    JSON.stringify({
      ok: true,
      checks: [
        "heartbeats do not change game version",
        "15-second disconnect detection",
        "reserved seat and connected successor in play and the lobby",
        "bot buries for absent dealer",
        "same-seat reconnect and fresh turn timer",
        "hidden cards stay private",
        "non-leader reset preserves seats and requires fresh readiness",
        "waiting-table reset clears disconnected players, releases seats, and hands off leadership",
      ],
    }),
  );
} finally {
  clearInterval(heartbeat);
}
