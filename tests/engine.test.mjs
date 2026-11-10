import test from "node:test";
import assert from "node:assert/strict";
import {
  newGame,
  shuffledDeck,
  applyAction,
  botAction,
  points,
  rank,
  strength,
  effectiveSuit,
  isTractor,
  validateFollow,
  winner,
  bidOptions,
} from "../lib/game/engine.ts";
import {
  createRoom,
  updateRoom,
  viewRoom,
  exportRound,
} from "../lib/game/room.ts";
const card = (s, r, copy = 0) =>
  (["S", "H", "D", "C"].indexOf(s) * 13 + r - 2) * 2 + copy;
const pair = (s, r) => [card(s, r), card(s, r, 1)];
const trump = { suit: "H", rank: 7 };
function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
test("two physical copies, 108 unique cards, and 200 points", () => {
  const deck = shuffledDeck(rng(3));
  assert.equal(new Set(deck).size, 108);
  assert.equal(points(deck), 200);
  const g = newGame(deck);
  assert.deepEqual(
    g.hands.map((h) => h.length),
    [25, 25, 25, 25],
  );
  assert.equal(g.kitty.length, 8);
});
test("level cards are trump; tractors skip level ranks but not equal off-suit levels", () => {
  assert.equal(effectiveSuit(card("S", 7), trump), "T");
  assert(isTractor([...pair("S", 6), ...pair("S", 8)], trump));
  assert(isTractor([...pair("H", 14), ...pair("S", 7)], trump));
  assert(!isTractor([...pair("S", 7), ...pair("D", 7)], trump));
  assert(isTractor([...pair("S", 7), ...pair("H", 7)], trump));
  assert(isTractor([...pair("H", 7), 104, 105], trump));
  assert(isTractor([104, 105, 106, 107], trump));
});
test("following a pair cannot dodge suit or pair obligations", () => {
  const lead = pair("S", 5),
    hand = [...pair("S", 9), card("S", 8), card("H", 14)];
  assert.throws(
    () => validateFollow(hand, [card("S", 8), card("H", 14)], lead, trump),
    /Follow/,
  );
  assert.throws(
    () => validateFollow(hand, [card("S", 8), card("S", 9)], lead, trump),
    /pair/,
  );
  validateFollow(hand, pair("S", 9), lead, trump);
});
test("partial suit follow uses all cards, and higher unpaired trumps cannot beat a pair", () => {
  validateFollow(
    [card("S", 8), ...pair("H", 14)],
    [card("S", 8), card("H", 14)],
    pair("S", 5),
    trump,
  );
  assert.equal(
    winner(
      [
        { seat: 0, cards: pair("S", 5) },
        { seat: 1, cards: [card("H", 13), card("H", 14)] },
        { seat: 2, cards: pair("H", 3) },
      ],
      trump,
    ),
    2,
  );
});
test("tractor following maximizes pairs; only a matching tractor can win", () => {
  const lead = [...pair("S", 3), ...pair("S", 4)],
    follow = [...pair("S", 10), ...pair("S", 13)];
  validateFollow(follow, follow, lead, trump);
  assert.equal(
    winner(
      [
        { seat: 0, cards: lead },
        { seat: 1, cards: follow },
      ],
      trump,
    ),
    0,
  );
  assert.equal(
    winner(
      [
        { seat: 0, cards: lead },
        { seat: 1, cards: [...pair("H", 3), ...pair("H", 4)] },
      ],
      trump,
    ),
    1,
  );
});
test("equal-strength trumps preserve the first play", () => {
  assert.equal(
    winner(
      [
        { seat: 0, cards: [card("S", 7)] },
        { seat: 1, cards: [card("D", 7)] },
      ],
      trump,
    ),
    0,
  );
});
test("bidding strengths and no-trump declarations", () => {
  const hand = [...pair("S", 7), 104, 105, 106, 107];
  const bid = { seat: 1, cards: pair("D", 7), strength: 2, suit: "D" };
  assert.deepEqual(bidOptions(hand, trump, bid, 0), [
    [104, 105],
    [106, 107],
  ]);
  assert.deepEqual(bidOptions(hand, trump, bid, 1), []);
});
test("declarations give exactly eight bottom cards to the first-round dealer", () => {
  const g = newGame(shuffledDeck(rng(5)));
  const opt = bidOptions(g.hands[0], g.trump, null, 0)[0];
  if (opt) applyAction(g, 0, { type: "bid", cards: opt });
  else applyAction(g, 0, { type: "pass" });
  while (g.phase === "bidding") applyAction(g, g.turn, { type: "pass" });
  assert.equal(g.hands[g.dealer].length, 33);
  assert.throws(
    () =>
      applyAction(g, g.dealer, {
        type: "bury",
        cards: g.hands[g.dealer].slice(0, 7),
      }),
    /eight/,
  );
  applyAction(g, g.dealer, {
    type: "bury",
    cards: g.hands[g.dealer].slice(0, 8),
  });
  assert(g.hands.every((h) => h.length === 25));
});
test("invalid throws reduce to a beatable component and expose the attempt", () => {
  const g = newGame(shuffledDeck(rng(1)));
  g.phase = "play";
  g.turn = 0;
  g.trump = trump;
  g.hands = [[card("S", 3), card("S", 14)], [card("S", 5)], [], []];
  applyAction(g, 0, { type: "play", cards: g.hands[0].slice() });
  assert.deepEqual(g.trick[0].cards, [card("S", 3)]);
  assert(g.events.some((e) => e.type === "failed-throw"));
});
test("final-trick bottom multipliers and 80-point takeover", () => {
  const g = newGame(shuffledDeck(rng(1)));
  g.phase = "play";
  g.turn = 0;
  g.dealer = 0;
  g.trump = { suit: "H", rank: 2 };
  g.hands = [pair("S", 3), pair("H", 3), pair("S", 4), pair("S", 5)];
  g.kitty = [
    card("D", 10),
    card("D", 3),
    card("D", 4),
    card("D", 6),
    card("D", 7),
    card("D", 8),
    card("D", 9),
    card("D", 11),
  ];
  g.points = [0, 30];
  for (let i = 0; i < 4; i++)
    applyAction(g, i, { type: "play", cards: g.hands[i].slice() });
  assert.equal(g.result.kittyBonus, 40);
  assert.equal(g.result.points, 80);
  assert.equal(g.result.winner, 1);
  assert.equal(g.result.advance, 0);
  assert.equal(g.result.nextDealer, 1);
});
test("bots finish 150 seeded rounds without losing cards, points, or legal turns", () => {
  for (let seed = 1; seed <= 150; seed++) {
    const random = rng(seed),
      g = newGame(shuffledDeck(random), seed % 4, [
        2 + (seed % 13),
        2 + (seed % 13),
      ]);
    let count = 0;
    while (g.phase !== "complete") {
      assert(++count < 220, `seed ${seed} stalled`);
      const seat = g.turn;
      applyAction(
        g,
        seat,
        botAction(
          g,
          g.hands[seat],
          seat,
          seed % 2 ? "heuristic" : "random",
          random,
        ),
        count * 2000,
      );
      if (g.phase === "play" || g.phase === "complete") {
        const cards = [
          ...g.hands.flat(),
          ...g.kitty,
          ...g.trick.flatMap((p) => p.cards),
          ...g.tricks.flatMap((t) => t.plays.flatMap((p) => p.cards)),
        ];
        assert.equal(cards.length, 108);
        assert.equal(new Set(cards).size, 108);
      }
    }
    assert.equal(g.points[0] + g.points[1] + points(g.kitty), 200);
    assert(g.result);
  }
});
test("room permissions and hidden-card projection", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui" });
  assert.throws(() => updateRoom(room, "friend", { type: "start" }), /host/);
  updateRoom(room, "host", { type: "bot", seat: 2 });
  updateRoom(room, "host", { type: "bot", seat: 3 });
  updateRoom(room, "host", { type: "start" });
  const spectator = viewRoom(room, "", 3);
  assert.deepEqual(spectator.game.hand, []);
  assert.deepEqual(spectator.game.kitty, []);
  for (const field of ["hands", "initialHands", "originalKitty"])
    assert(!Object.hasOwn(spectator.game, field));
  assert(!JSON.stringify(spectator).includes("hostKey"));
  assert.equal(viewRoom(room, "friend", 3).game.hand.length, 25);
  assert.throws(() => exportRound(room, "host"), /Finish/);
  assert.throws(
    () => updateRoom(room, "stranger", { type: "play", cards: [1] }),
    /Join/,
  );
});
test("team zero passing Ace resets the next match correctly", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  for (let s = 1; s < 4; s++)
    updateRoom(room, "host", { type: "bot", seat: s });
  updateRoom(room, "host", { type: "start" });
  room.game.phase = "complete";
  room.game.result = {
    attackers: 1,
    points: 0,
    winner: 0,
    advance: 3,
    kittyBonus: 0,
    nextDealer: 2,
    matchWinner: 0,
  };
  room.game.levels = [15, 2];
  updateRoom(room, "host", { type: "start" });
  assert.equal(room.game.round, 1);
  assert.deepEqual(room.game.levels, [2, 2]);
});

test("friends can select an open partner seat without displacing players", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 });
  assert.equal(viewRoom(room, "friend", 1).you, 2);
  assert.throws(
    () => updateRoom(room, "third", { type: "join", name: "Third", seat: 2 }),
    /unavailable/,
  );
});
