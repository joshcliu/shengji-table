import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyAction, botAction, cardName } from "../../lib/game/engine.ts";
import { tableBotAction, createRoom, updateRoom } from "../lib/game/room.ts";
import {
  humanRound,
  participantId,
  roundArchive,
} from "../lib/game/human-dataset.ts";
import {
  preparePartnershipPolicy,
  publicCounts,
  topThrows,
} from "../../lib/inference/partnership-play.ts";
import { preferSafeThrow } from "../lib/inference/safe-throw.ts";
import { partnershipBury } from "../lib/inference/partnership-bury.ts";
import { searchCardPlay } from "../../lib/inference/card-search.ts";
import { dealRound, seededPosition } from "../scripts/card-play-demo.mjs";
import {
  compareExpertRound,
  datasetReplay,
  eligibility,
} from "../scripts/expert-comparison.mjs";

const positions = JSON.parse(
  readFileSync(
    new URL("./fixtures/shengji-plus-positions.json", import.meta.url),
  ),
);
// Shan, ShengJi+, Appendix 7.1. Positions reconstructed under this table's rules.
test("published play examples cash a master, feed a partner, and take control with the smaller joker", () => {
  for (const [id, expected] of [
    ["5.1", "K♦"],
    ["5.3", "10♦"],
    ["7.2", "小王"],
  ]) {
    const o = positions[id];
    const decision = searchCardPlay(o, {
      policy: "partnership",
      samples: 64,
      seed: 9871 + 4 * o.tricks.length + o.trick.length,
    });
    assert.deepEqual(decision.choice.map(cardName), [expected], id);
  }
});

test("partnership continuations bank a winning ten on the last seat and preserve a pair on a losing follow", () => {
  const trump = { suit: "C", rank: 2 };
  const heart = (r) => (13 + r - 2) * 2;
  const trick = (r) =>
    [r, 4, 6].map((rank, i) => ({ seat: i, cards: [heart(rank)] }));
  const choose = preparePartnershipPolicy(trump);
  const chooseLast = (r, hand) =>
    choose(hand, trick(r), 3, publicCounts([], trick(r)), []);
  assert.deepEqual(chooseLast(9, [heart(10), heart(11)]), [heart(10)]);
  assert.deepEqual(chooseLast(14, [heart(3), heart(3) + 1, heart(8)]), [
    heart(8),
  ]);
});

test("public throws can combine a master single with an independently safe lower pair", () => {
  const trump = { rank: 2, suit: "C" };
  const seen = new Uint8Array(54).fill(1);
  const hand = [24, 4, 5];
  seen[2] = 2;
  assert.deepEqual(topThrows(hand, seen, [], trump), [hand]);
  seen[8] = 2;
  assert.deepEqual(topThrows(hand, seen, [], trump), []);
});

test("safe throws judge pairs as played and use only publicly accounted-for cards plus the dealer's bury", () => {
  // Both spade aces and queens are in hand. One spade king is in the known bottom.
  const hand = [24, 25, 20, 21, 2, 4];
  const o = {
    hand,
    trump: { suit: "D", rank: 2 },
    trick: [],
    tricks: [],
    knownBottom: [22],
  };
  assert.deepEqual(preferSafeThrow(o, [24, 25, 20, 21, 2]), [24, 25, 20, 21]);
  // A lone queen in the lead can still be challenged by the outstanding king.
  assert.deepEqual(preferSafeThrow(o, [24, 25, 20, 2]), [24, 25]);
  assert.deepEqual(
    preferSafeThrow({ ...o, knownBottom: null }, [24, 25, 20, 21, 2]),
    [24, 25],
  );
  assert.deepEqual(preferSafeThrow(o, [2, 4]), [2, 4]);
  const following = { ...o, trick: [{ seat: 0, cards: [8, 9, 10] }] };
  assert.deepEqual(preferSafeThrow(following, [24, 25, 2]), [24, 25, 2]);
});

test("concealed hands and the private bottom cannot change a V2 nondealer decision", () => {
  const g = seededPosition(966, 46);
  assert.notEqual(g.turn, g.dealer);
  const a = tableBotAction(g, "v2");
  [g.kitty[0], g.hands[g.dealer][0]] = [g.hands[g.dealer][0], g.kitty[0]];
  assert.deepEqual(a, tableBotAction(g, "v2"));
});

test("the actual table uses V2 for the dealer and for bot play", () => {
  const room = createRoom("ABCDEFGH", "Test", "host");
  updateRoom(room, "host", { type: "set-bot-style", style: "v2" });
  const g = (room.game = dealRound(415, 1, 9));
  assert.notEqual(g.dealer, 0);
  const expected = partnershipBury(g.hands[g.turn], g.trump);
  assert.deepEqual(tableBotAction(g, "v2").cards, expected);
  updateRoom(room, "host", { type: "tick" }, g.nextAt);
  assert.deepEqual(g.kitty, expected);
  const play = tableBotAction(g, "v2");
  updateRoom(room, "host", { type: "tick" }, g.nextAt);
  const event = g.events.findLast((e) => e.type === "play");
  assert.equal(event.source, "bot");
  assert.equal(event.policy, "v2");
  assert(event.cards.every((c) => play.cards.includes(c)));
});

test("research projections omit personal fields and label legacy provenance honestly", async () => {
  const room = createRoom("ABCDEFGH", "Private test name", "secret");
  const g = (room.game = seededPosition(966, 20));
  const archive = roundArchive(room, g, "reset");
  g.events.push({
    type: "seat-change",
    seat: 0,
    at: 50,
    detail: "Private test name left",
  });
  const row = humanRound(archive, "round", 51);
  assert.equal(row.status, "reset");
  assert(row.events.some((e) => e.type === "play" && e.source === "unknown"));
  assert(!JSON.stringify(row).includes("Private test name"));
  assert(!JSON.stringify(row).includes("secret"));
  archive.players.forEach((p) => (p.kind = "v1"));
  assert(humanRound(archive, "round", 51)); // a human left this old game
  g.events = g.events.filter((e) => e.type !== "seat-change");
  assert.equal(humanRound(archive, "round", 51), null);
  assert.notEqual(
    await participantId("GAMEONE", "key"),
    await participantId("GAMETWO", "key"),
  );
});

test("a completed annotated test replay runs through the duplicate-deal expert scorer; assisted rounds are excluded", () => {
  const room = createRoom("ABCDEFGH", "Test only", "host");
  room.seats[0].participant = "qa";
  room.seats.slice(1).forEach((p) => (p.kind = "heuristic"));
  const g = (room.game = dealRound(966));
  // Synthetic human moves exercise the scorer only. They are not expert observations.
  while (g.phase !== "complete") {
    const seat = g.turn,
      from = g.events.length;
    const a =
      seat === 0 && g.phase === "play"
        ? tableBotAction(g, "v2", 14)
        : botAction(g, g.hands[seat], seat);
    applyAction(g, seat, a, 0);
    for (const e of g.events.slice(from))
      if (e.type === a.type) {
        e.source = seat === 0 ? "manual" : "bot";
        if (seat === 0) e.hintConsulted = false;
      }
  }
  const replay = datasetReplay(
    humanRound(roundArchive(room, g, "completed"), "qa", 100),
  );
  assert.equal(eligibility(replay, "qa"), null);
  const result = compareExpertRound(replay, "qa");
  assert.deepEqual(result.human, result.v2);
  assert(result.human);
  const e = replay.game.events.find((e) => e.type === "play" && e.seat === 0);
  e.hintConsulted = true;
  assert.match(eligibility(replay, "qa"), /assisted/);
  e.hintConsulted = false;
  e.source = "autoplay";
  assert.match(eligibility(replay, "qa"), /automatic/);
});
