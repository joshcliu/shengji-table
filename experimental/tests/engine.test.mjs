import test from "node:test";
import assert from "node:assert/strict";
import {
  newGame,
  shuffledDeck,
  applyAction,
  advanceDeal,
  canCompletePlay,
  DEAL_INTERVAL_MS,
  FINAL_CALL_MS,
  turnDeadline,
  TURN_LIMIT_MS,
  BURY_LIMIT_MS,
  botAction,
  points,
  rank,
  strength,
  effectiveSuit,
  isTractor,
  validateFollow,
  winner,
  bidOptions,
} from "../../lib/game/engine.ts";
import {
  createRoom,
  createSharedTable,
  fillBotSeats,
  updateRoom,
  viewRoom,
  exportRound,
} from "../lib/game/room.ts";
function readyPlayers(room) {
  for (const player of room.seats)
    if (player?.kind === "human")
      updateRoom(room, player.key, { type: "ready", ready: true });
}
const card = (s, r, copy = 0) =>
  (["S", "H", "D", "C"].indexOf(s) * 13 + r - 2) * 2 + copy;
const pair = (s, r) => [card(s, r), card(s, r, 1)];
const trump = { suit: "H", rank: 7 };
test("staged cards are highlighted exactly when a server-legal completion exists", () => {
  const hand = [
    ...pair("S", 4),
    ...pair("S", 8),
    card("S", 5),
    ...pair("H", 6),
    card("D", 7),
    104,
  ];
  const subsets = Array.from({ length: 2 ** hand.length }, (_, mask) =>
    hand.filter((_, index) => mask & (1 << index)),
  );
  for (const lead of [
    [card("S", 10)],
    pair("S", 10),
    [...pair("S", 11), ...pair("S", 12)],
    [...pair("S", 10), card("S", 11)],
    [...pair("H", 3), ...pair("H", 4)],
    [...pair("H", 10), ...pair("H", 11), card("H", 12)],
    pair("C", 4),
  ]) {
    const legal = subsets.filter((cards) => {
      if (cards.length !== lead.length) return false;
      try {
        validateFollow(hand, cards, lead, trump);
        return true;
      } catch {
        return false;
      }
    });
    assert(legal.length);
    for (const staged of subsets) {
      assert.equal(
        canCompletePlay(hand, staged, lead, trump),
        legal.some((move) => staged.every((card) => move.includes(card))),
        `lead ${lead}, staged ${staged}`,
      );
    }
  }
  assert(canCompletePlay(hand, [card("H", 6), card("D", 7), 104], [], trump));
  assert(!canCompletePlay(hand, [card("S", 4), card("D", 7)], [], trump));
});
test("a saved deal from the old clock finishes on its original schedule", () => {
  const game = newGame(shuffledDeck(rng(4)), 0, [2, 2], 1, 0);
  game.deal = { dealt: 0, nextAt: 1000, closesAt: 30000, botCheckAt: 1500 };
  advanceDeal(game, 25000);
  assert.equal(game.phase, "calling");
  assert.equal(game.hands[0].length, 25);
  advanceDeal(game, 30000);
  assert.equal(game.phase, "bury");
});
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
  const g = newGame(deck, 0, [2, 2], 1, 0);
  assert.deepEqual(g.hands, [[], [], [], []]);
  advanceDeal(g, 50000);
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
  const g = newGame(shuffledDeck(rng(5)), 0, [2, 2], 1, 0);
  advanceDeal(g, 50000);
  const opt = bidOptions(g.hands[0], g.trump, null, 0)[0];
  if (opt) applyAction(g, 0, { type: "bid", cards: opt }, 50000);
  advanceDeal(g, 60000);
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
test("completed tricks have a two-second display window shared by players and spectators", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  const g = room.game = newGame(shuffledDeck(rng(4)), 0, [2, 2], 1, 0);
  g.phase = "play";
  g.turn = 0;
  g.hands = [3, 4, 5, 6].map((r) => [card("S", r), card("D", r)]);
  const view = (now, key = "host") => viewRoom(room, key, 1, now).game;
  const play = (now) => applyAction(g, g.turn, { type: "play", cards: [g.hands[g.turn][0]] }, now);
  for (let i = 0; i < 3; i++) play(1_000);
  assert.equal(view(1_000).trickDisplayRemainingMs, 0);
  play(2_000);
  assert.equal(view(2_000).trickDisplayRemainingMs, 2_000);
  play(2_500);
  assert.equal(view(2_500, "").trickDisplayRemainingMs, 1_500);
  assert.equal(view(4_000).trickDisplayRemainingMs, 0);
  assert.equal(view(4_000).trick.length, 1);
  for (let i = 0; i < 3; i++) play(5_000);
  assert.equal(g.phase, "complete");
  assert.equal(view(5_500).trickDisplayRemainingMs, 1_500);
  assert.equal(view(7_001).trickDisplayRemainingMs, 0);
  assert.equal(view(7_001).tricks.length, 2);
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
test("attacking level advances cross each forty-point threshold above eighty", () => {
  for (const [total, winningTeam, advance] of [
    [0, 0, 3],
    [5, 0, 2],
    [35, 0, 2],
    [40, 0, 1],
    [75, 0, 1],
    [80, 1, 0],
    [115, 1, 0],
    [120, 1, 1],
    [155, 1, 1],
    [160, 1, 2],
    [195, 1, 2],
    [200, 1, 3],
    [235, 1, 3],
    [240, 1, 4],
  ]) {
    const g = newGame(shuffledDeck(rng(1)));
    g.phase = "play";
    g.turn = 0;
    g.dealer = 0;
    g.trump = { suit: "H", rank: 2 };
    g.hands = [3, 4, 6, 8].map((r) => [card("S", r)]);
    g.kitty = [];
    g.points = [0, total];
    for (let seat = 0; seat < 4; seat++)
      applyAction(g, seat, { type: "play", cards: [...g.hands[seat]] });
    assert.equal(g.result.points, total);
    assert.equal(g.result.winner, winningTeam, `winner at ${total}`);
    assert.equal(g.result.advance, advance, `advance at ${total}`);
    assert.equal(g.levels[winningTeam], 2 + advance);
    assert.equal(g.levels[1 - winningTeam], 2);
  }
});
test("bots finish 150 seeded rounds without losing cards, points, or legal turns", () => {
  for (let seed = 1; seed <= 150; seed++) {
    const random = rng(seed),
      g = newGame(
        shuffledDeck(random),
        seed % 4,
        [2 + (seed % 13), 2 + (seed % 13)],
        1,
        0,
      );
    let count = 0;
    while (g.phase !== "complete") {
      assert(++count < 300, `seed ${seed} stalled`);
      if (g.phase === "dealing" || g.phase === "calling") {
        advanceDeal(g, count * 1000);
        if (g.phase === "dealing" || g.phase === "calling") {
          for (let caller = 0; caller < 4; caller++) {
            const move = botAction(g, g.hands[caller], caller);
            if (move.type === "bid") applyAction(g, caller, move, count * 1000);
          }
        }
        continue;
      }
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
        count * 1000,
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
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 1 });
  assert.throws(() => updateRoom(room, "friend", { type: "start" }), /leader/);
  updateRoom(room, "host", { type: "bot", seat: 2 });
  updateRoom(room, "host", { type: "bot", seat: 3 });
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 0);
  updateRoom(room, "host", { type: "tick" }, 50000);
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
  readyPlayers(room);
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
  readyPlayers(room);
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

test("shared table starts with bots and the first seated player becomes host", () => {
  const room = createSharedTable();
  assert.equal(viewRoom(room, "visitor", 0).you, -1);
  assert(room.seats.every((s) => s.kind === "v2" && s.key === null));
  updateRoom(room, "first", { type: "join", name: "Joshua", seat: 0 });
  updateRoom(room, "second", { type: "join", name: "Jiarui", seat: 2 });
  assert.equal(viewRoom(room, "first", 2).host, true);
  assert.equal(viewRoom(room, "second", 2).host, false);
  updateRoom(room, "first", { type: "leave" });
  assert.equal(viewRoom(room, "second", 3).host, true);
});

test("dealing reveals one card every two seconds and rejects calls using future cards", () => {
  const deck = Array.from({ length: 108 }, (_, i) => i);
  const g = newGame(deck, 0, [2, 2], 1, 100);
  advanceDeal(g, 2099);
  assert(g.hands.every((h) => h.length === 0));
  advanceDeal(g, 2100);
  assert.deepEqual(g.hands, [[0], [1], [2], [3]]);
  assert.throws(
    () => applyAction(g, 2, { type: "bid", cards: [26] }, 2100),
    /from your hand/,
  );
  // Seat 1 can call immediately even though turn initially points at seat 0.
  applyAction(g, 1, { type: "bid", cards: [1] }, 2100);
  assert.equal(g.bid.seat, 1);
  advanceDeal(g, 10100);
  assert(g.hands.every((h) => h.length === 5));
  advanceDeal(g, 10100);
  assert(g.hands.every((h) => h.length === 5));
  const room = createSharedTable();
  updateRoom(room, "host", { type: "join", name: "Host", seat: 0 });
  room.game = g;
  const player = viewRoom(room, "host", 1);
  assert.equal(player.game.hand.length, 5);
  assert(player.game.hand.every((card) => g.hands[0].includes(card)));
  const spectator = viewRoom(room, "", 1);
  assert.deepEqual(spectator.game.hand, []);
  assert.deepEqual(spectator.game.kitty, []);
  assert(!JSON.stringify(spectator).includes("initialHands"));
  assert(!JSON.stringify(spectator).includes("originalKitty"));
  assert(!JSON.stringify(spectator).includes("botCheckAt"));
});

test("late calls leave ten seconds to respond, lock at deadline, and preserve 108 cards", () => {
  const g = newGame(shuffledDeck(rng(5)), 0, [2, 2], 1, 0);
  advanceDeal(g, 50000);
  assert.equal(g.phase, "calling");
  const caller = g.hands.findIndex(
    (h, seat) => bidOptions(h, g.trump, null, seat).length,
  );
  const cards = bidOptions(g.hands[caller], g.trump, null, caller)[0];
  applyAction(g, caller, { type: "bid", cards }, 59500);
  advanceDeal(g, 60000);
  assert.equal(g.phase, "calling");
  assert.throws(
    () => applyAction(g, caller, { type: "bid", cards }, 69500),
    /closed/,
  );
  advanceDeal(g, 69500);
  assert.equal(g.phase, "bury");
  assert.equal(g.dealer, caller);
  assert.equal(g.hands[caller].length, 33);
  assert.equal(new Set(g.hands.flat()).size, 108);
  advanceDeal(g, 80000);
  assert.equal(g.hands[caller].length, 33);
});

test("own single can be reinforced only by its identical level pair", () => {
  const hand = [...pair("S", 2), ...pair("H", 2), 104, 105];
  const bid = { seat: 0, cards: [card("S", 2)], strength: 1, suit: "S" };
  assert.deepEqual(bidOptions(hand, { suit: "S", rank: 2 }, bid, 0), [
    pair("S", 2),
  ]);
  assert.deepEqual(bidOptions([106], trump, null, 0), []);
});

test("a bot waits for a three-card suit lead during the deal even with a legal flip", () => {
  const hearts = [card("H", 2), card("H", 4), card("H", 6), card("H", 8)];
  const draws = [hearts[0], card("S", 8), hearts[1], hearts[2], hearts[3]];
  const others = Array.from({ length: 108 }, (_, i) => i).filter(
    (c) => !draws.includes(c),
  );
  const deck = draws.flatMap((c) => [c, ...others.splice(0, 3)]).concat(others);
  const g = newGame(deck, 0, [2, 2], 1, 0);
  for (let drawn = 1; drawn <= draws.length; drawn++) {
    advanceDeal(g, drawn * DEAL_INTERVAL_MS);
    assert(bidOptions(g.hands[0], g.trump, null, 0).length);
    for (const style of ["heuristic", "random"])
      assert.deepEqual(
        botAction(g, g.hands[0], 0, style),
        drawn === 5 ? { type: "bid", cards: [hearts[0]] } : { type: "pass" },
      );
  }
});

test("bot overcalls use the dominant printed suit, including the level cards", () => {
  const levelPair = pair("H", 7);
  const hand = [
    ...levelPair,
    card("H", 4),
    card("H", 8),
    card("D", 7),
    104,
    105,
  ];
  const bid = { seat: 1, cards: [card("C", 7)], strength: 1, suit: "C" };
  const g = { phase: "calling", bid, trump: { suit: "C", rank: 7 }, trick: [] };
  assert.deepEqual(botAction(g, hand, 0), { type: "bid", cards: levelPair });
  assert.deepEqual(botAction(g, [...hand, card("D", 8)], 0), { type: "pass" });
  // A joker pair can legally beat this bid, but has no printed suit to qualify.
  assert.deepEqual(
    botAction(
      { ...g, bid: { ...bid, cards: pair("C", 7), strength: 2 } },
      hand,
      0,
    ),
    { type: "pass" },
  );
  // The only suited level card here belongs to the minority suit.
  assert.deepEqual(
    botAction(
      { ...g, bid: null },
      [card("D", 7), ...[3, 4, 5, 6].map((r) => card("H", r))],
      0,
    ),
    { type: "pass" },
  );
});

test("a long callable suit can preempt a short suit without a clear lead over second", () => {
  const g = {
    phase: "dealing",
    trump: { rank: 2, suit: null },
    bid: null,
    trick: [],
  };
  const ranks = (s, ...rs) => rs.map((r) => card(s, r));
  const hand = [
    ...ranks("H", 2, 3, 4, 5, 6, 7),
    ...ranks("S", 3, 4, 5, 6, 7),
    ...ranks("D", 3, 4, 5),
    card("C", 3),
  ];
  assert.deepEqual(botAction(g, hand, 0), {
    type: "bid",
    cards: [card("H", 2)],
  }); // 6-5-3-1
  assert.deepEqual(botAction(g, [...hand, card("C", 4)], 0), { type: "pass" }); // 6-5-3-2
  assert.deepEqual(botAction(g, [...hand, card("S", 8)], 0), {
    type: "bid",
    cards: [card("H", 2)],
  }); // tied longest
  assert.deepEqual(
    botAction(
      g,
      hand.map((c) =>
        c === card("H", 2)
          ? card("H", 9)
          : c === card("D", 3)
            ? card("D", 2)
            : c,
      ),
      0,
    ),
    { type: "pass" },
  );
  const paired = [...hand.filter((c) => c !== card("H", 3)), card("H", 2, 1)];
  const other = { seat: 1, strength: 1, suit: "S", cards: [card("S", 2)] };
  assert.deepEqual(botAction({ ...g, bid: other }, paired, 0), {
    type: "pass",
  });
  assert.deepEqual(
    botAction(
      { ...g, bid: { ...other, seat: 0, suit: "H", cards: [card("H", 2)] } },
      paired,
      0,
    ),
    { type: "bid", cards: pair("H", 2) },
  );
});

test("simultaneous calls resolve in acceptance order; stronger calls still overcall", () => {
  const deck = Array.from({ length: 108 }, (_, i) => i);
  const wanted = [
    card("S", 2),
    card("H", 2),
    card("D", 2),
    card("C", 3),
    card("S", 3),
    card("H", 2, 1),
  ];
  const g = newGame(
    [...wanted, ...deck.filter((c) => !wanted.includes(c))],
    0,
    [2, 2],
    1,
    0,
  );
  advanceDeal(g, 4000);
  applyAction(g, 2, { type: "bid", cards: [card("D", 2)] }, 4000);
  assert.throws(
    () => applyAction(g, 0, { type: "bid", cards: [card("S", 2)] }, 4000),
    /cannot overcall/,
  );
  applyAction(g, 1, { type: "bid", cards: pair("H", 2) }, 4000);
  assert.equal(g.bid.seat, 1);
  assert.equal(g.bid.strength, 2);
  assert.equal(g.deal.dealt, 2);
});

test("joining replaces only bots, never humans, and stops at four players", () => {
  const room = createSharedTable();
  for (let i = 0; i < 4; i++) {
    updateRoom(room, `player${i}`, { type: "join", name: `Player ${i}` });
    assert.equal(room.seats.filter((s) => s.kind === "human").length, i + 1);
    for (let j = 0; j <= i; j++)
      assert(viewRoom(room, `player${j}`, 0).you >= 0);
  }
  const before = JSON.stringify(room);
  assert.throws(
    () => updateRoom(room, "fifth", { type: "join", name: "Fifth" }),
    /four seats/,
  );
  assert.equal(JSON.stringify(room), before);
  updateRoom(room, "player0", { type: "join", name: "Duplicate" });
  assert.equal(JSON.stringify(room), before);
});

test("a player takes over a bot's existing hand, and leaving returns control to a bot", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 0);
  advanceDeal(room.game, 60000);
  const before = structuredClone(room.game);
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 }, 61000);
  assert.deepEqual(room.game.hands, before.hands);
  assert.equal(room.game.turn, before.turn);
  assert.equal(room.game.phase, before.phase);
  assert.deepEqual(
    new Set(viewRoom(room, "friend", 2).game.hand),
    new Set(before.hands[2]),
  );
  assert(room.game.events.at(-1).detail.includes("Jiarui"));
  updateRoom(room, "host", { type: "leave" }, 62000);
  assert.equal(room.hostKey, "friend");
  assert.equal(room.seats[0].kind, "v2");
  assert.deepEqual(viewRoom(room, "host", 3).game.hand, []);
  const phase = room.game.phase;
  updateRoom(room, "friend", { type: "tick" }, 65000);
  assert.notEqual(
    room.game.phase,
    phase,
    "the departed dealer is now controlled by a bot",
  );
  updateRoom(room, "friend", { type: "leave" }, 66000);
  assert.equal(room.hostKey, "");
  assert(room.seats.every((s) => s.kind === "v2"));
  updateRoom(room, "newcomer", { type: "join", name: "New host" }, 67000);
  assert.equal(room.hostKey, "newcomer");
});

test("a non-leader reset ends an unfinished game, keeps seats and completed history, and starts fresh", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 });
  const completed = newGame(shuffledDeck(rng(4)), 0, [2, 2], 1, 0);
  completed.phase = "complete";
  room.previous = completed;
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 100);
  advanceDeal(room.game, 20100);
  room.game.levels = [8, 6];
  const seats = structuredClone(room.seats);
  assert.throws(() => updateRoom(room, "spectator", { type: "reset" }), /Join/);
  updateRoom(room, "friend", { type: "reset" }, 22000);
  assert.equal(room.game, null);
  assert.deepEqual(room.seats, seats);
  assert.equal(room.hostKey, "host");
  assert.equal(room.previous, completed);
  assert.equal(viewRoom(room, "host", 3).canExport, true);
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 23000);
  assert.equal(room.game.phase, "dealing");
  assert.equal(room.game.round, 1);
  assert.deepEqual(room.game.levels, [2, 2]);
  assert(room.game.hands.every((h) => !h.length));
  assert.equal(room.previous, completed);
});

test("older empty seats become bots without replacing existing players or their game", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  room.seats[1] = null;
  room.seats[3] = null;
  const host = room.seats[0];
  fillBotSeats(room);
  assert.equal(room.seats[0], host);
  assert(room.seats.every(Boolean));
  assert.equal(room.seats[1].kind, "v2");
  assert.equal(room.seats[3].kind, "v2");
});

test("only the current leader can pass leadership, and only to a seated human", () => {
  const room = createSharedTable();
  updateRoom(room, "first-key", { type: "join", name: "First", seat: 3 });
  updateRoom(room, "second-key", { type: "join", name: "Second", seat: 0 });
  assert.equal(viewRoom(room, "", 1).leaderSeat, 3);
  assert.throws(
    () => updateRoom(room, "visitor", { type: "transfer-leader", seat: 0 }),
    /Join/,
  );
  assert.throws(
    () => updateRoom(room, "second-key", { type: "transfer-leader", seat: 0 }),
    /leader/,
  );
  for (const target of [undefined, -1, 4, 0.5, 3])
    assert.throws(
      () =>
        updateRoom(room, "first-key", {
          type: "transfer-leader",
          seat: target,
        }),
      /another seated player/,
    );
  assert.throws(
    () => updateRoom(room, "first-key", { type: "transfer-leader", seat: 1 }),
    /human player/,
  );
  updateRoom(room, "first-key", { type: "transfer-leader", seat: 0 });
  const view = viewRoom(room, "first-key", 2);
  assert.equal(view.host, false);
  assert.equal(view.leaderSeat, 0);
  assert(!JSON.stringify(view).includes("second-key"));
  assert.throws(
    () => updateRoom(room, "first-key", { type: "start" }),
    /leader/,
  );
  updateRoom(room, "first-key", { type: "reset" });
  assert.throws(
    () => updateRoom(room, "first-key", { type: "transfer-leader", seat: 3 }),
    /leader/,
  );
  readyPlayers(room);
  updateRoom(room, "second-key", { type: "start" }, 1000);
  assert.equal(room.game.phase, "dealing");
  const game = structuredClone(room.game);
  updateRoom(room, "second-key", { type: "transfer-leader", seat: 3 });
  assert.deepEqual(room.game, game, "handoff does not change the current hand");
  assert.equal(viewRoom(room, "first-key", 3).host, true);
  updateRoom(room, "first-key", { type: "reset" });
  updateRoom(room, "first-key", { type: "leave" });
  assert.equal(viewRoom(room, "second-key", 4).leaderSeat, 0);
});

test("players can switch with bots and swap human seats before starting", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 1 });
  updateRoom(room, "friend", { type: "switch-seat", seat: 2 });
  assert.equal(viewRoom(room, "friend", 0).you, 2);
  assert.equal(room.seats[1].kind, "v2");
  assert.equal(room.seats[0].key, "host");
  updateRoom(room, "third", { type: "join", name: "Third", seat: 1 });
  updateRoom(room, "fourth", { type: "join", name: "Fourth", seat: 3 });
  const before = room.seats.map((s) => ({ ...s }));
  const presence = { host: 10, friend: 20, third: 30, fourth: 40 };
  updateRoom(room, "friend", { type: "switch-seat", seat: 0 }, 40, presence);
  assert.deepEqual(room.seats, before, "request alone must not move anyone");
  const requestId = viewRoom(room, "host", 0).swapRequests[0].id;
  assert.equal(viewRoom(room, "host", 0).swapRequests[0].incoming, true);
  assert.equal(viewRoom(room, "friend", 0).swapRequests[0].incoming, false);
  assert.deepEqual(viewRoom(room, "third", 0).swapRequests, []);
  assert.deepEqual(viewRoom(room, "", 0).swapRequests, []);
  assert(!JSON.stringify(viewRoom(room, "host", 0)).includes('"fromKey"'));
  for (const key of ["friend", "third", "fourth"])
    for (const type of ["accept-seat-swap", "decline-seat-swap"])
      assert.throws(
        () => updateRoom(room, key, { type, requestId }),
        /invited player/,
      );
  assert.throws(
    () => updateRoom(room, "host", { type: "cancel-seat-swap", requestId }),
    /requester/,
  );
  updateRoom(
    room,
    "host",
    { type: "accept-seat-swap", requestId },
    40,
    presence,
  );
  assert.deepEqual(room.seats, [before[2], before[1], before[0], before[3]]);
  assert.deepEqual(viewRoom(room, "host", 0).swapRequests, []);
  assert.throws(
    () => updateRoom(room, "host", { type: "accept-seat-swap", requestId }),
    /no longer available/,
  );
  const friend = viewRoom(room, "friend", 1, 40, presence);
  const host = viewRoom(room, "host", 1, 40, presence);
  assert.equal(friend.you, 0);
  assert.equal(friend.host, false);
  assert.equal(host.you, 2);
  assert.equal(host.host, true);
  assert.equal(friend.leaderSeat, 2);
  assert.equal(friend.seats[friend.you].disconnected, false);
  assert(!JSON.stringify(friend).includes('"key"'));
  assert.equal(new Set(room.seats.map((s) => s.key)).size, 4);
  assert.throws(() => updateRoom(room, "friend", { type: "start" }), /leader/);
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 100);
  assert.equal(room.game.phase, "dealing");
});

test("swap requests can be declined or canceled without changing seats", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 1 });
  const seats = structuredClone(room.seats);
  for (const [type, key] of [
    ["decline-seat-swap", "friend"],
    ["cancel-seat-swap", "host"],
  ]) {
    updateRoom(room, "host", { type: "switch-seat", seat: 1 });
    const { id: requestId } = viewRoom(room, "friend", 0).swapRequests[0];
    assert.throws(
      () => updateRoom(room, "host", { type: "switch-seat", seat: 1 }),
      /pending seat swap/,
    );
    assert.throws(
      () => updateRoom(room, "friend", { type: "switch-seat", seat: 0 }),
      /pending seat swap/,
    );
    updateRoom(room, key, { type, requestId });
    assert.deepEqual(room.seats, seats);
    assert.deepEqual(viewRoom(room, "host", 0).swapRequests, []);
  }
});

test("moving, leaving, starting, and resetting invalidate pending swaps", () => {
  for (const action of [
    { type: "switch-seat", seat: 2 },
    { type: "leave" },
    { type: "start" },
    { type: "reset" },
  ]) {
    const room = createRoom("ABCDEFGH", "Joshua", "host");
    updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 1 });
    updateRoom(room, "host", { type: "switch-seat", seat: 1 });
    const { id: requestId } = viewRoom(room, "friend", 0).swapRequests[0];
    if (action.type === "start") readyPlayers(room);
    updateRoom(room, "host", action);
    assert.deepEqual(viewRoom(room, "friend", 0).swapRequests, []);
    assert.throws(
      () => updateRoom(room, "friend", { type: "accept-seat-swap", requestId }),
      /no longer available/,
    );
    if (action.type === "leave") {
      updateRoom(room, "replacement", {
        type: "join",
        name: "Replacement",
        seat: 0,
      });
      assert.throws(
        () =>
          updateRoom(room, "friend", { type: "accept-seat-swap", requestId }),
        /no longer available/,
      );
    }
  }
});

test("two independent pairs can request swaps without exposing session keys", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  for (let seat = 1; seat < 4; seat++)
    updateRoom(room, `key${seat}`, {
      type: "join",
      name: `Player ${seat}`,
      seat,
    });
  updateRoom(room, "host", { type: "switch-seat", seat: 1 });
  updateRoom(room, "key2", { type: "switch-seat", seat: 3 });
  const first = viewRoom(room, "key1", 0).swapRequests[0].id;
  const second = viewRoom(room, "key3", 0).swapRequests[0].id;
  assert.notEqual(first, second);
  assert.throws(
    () =>
      updateRoom(room, "key3", { type: "accept-seat-swap", requestId: first }),
    /invited player/,
  );
  updateRoom(room, "key1", { type: "accept-seat-swap", requestId: first });
  assert.equal(viewRoom(room, "key3", 0).swapRequests[0].id, second);
  updateRoom(room, "key3", { type: "accept-seat-swap", requestId: second });
  assert.deepEqual(
    room.seats.map((s) => s.key),
    ["key1", "host", "key3", "key2"],
  );
  assert.equal(viewRoom(room, "host", 0).host, true);
  assert(viewRoom(room, "", 0).seats.every((s) => !s.swapPending));
});

test("seat switching rejects spectators, invalid seats, and an existing game", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  const before = structuredClone(room);
  assert.throws(
    () => updateRoom(room, "visitor", { type: "switch-seat", seat: 1 }),
    /Join/,
  );
  for (const seat of [undefined, -1, 4, 1.5, "1", 0])
    assert.throws(
      () => updateRoom(room, "host", { type: "switch-seat", seat }),
      /another seat/,
    );
  assert.deepEqual(room, before);
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 100);
  for (const phase of ["dealing", "calling", "bury", "play", "complete"]) {
    room.game.phase = phase;
    const existing = structuredClone(room);
    assert.throws(
      () => updateRoom(room, "host", { type: "switch-seat", seat: 1 }),
      /End the current game/,
    );
    assert.deepEqual(room, existing);
  }
  updateRoom(room, "host", { type: "reset" });
  updateRoom(room, "host", { type: "switch-seat", seat: 1 });
  assert.equal(viewRoom(room, "host", 1).you, 1);
});

test("every human including the leader must ready up, while bots are automatically ready", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  assert.deepEqual(
    viewRoom(room, "host", 0).seats.map((s) => s.ready),
    [false, true, true, true],
  );
  assert.equal(viewRoom(room, "host", 0).allReady, false);
  assert.throws(
    () => updateRoom(room, "host", { type: "start" }),
    /Every player must be ready/,
  );
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 });
  updateRoom(room, "host", { type: "ready", ready: true, seat: 2 });
  assert.equal(
    viewRoom(room, "host", 0).seats[2].ready,
    false,
    "cannot ready another seat",
  );
  assert.throws(
    () => updateRoom(room, "host", { type: "start" }),
    /Every player must be ready/,
  );
  updateRoom(room, "friend", { type: "ready", ready: true });
  assert.equal(viewRoom(room, "host", 0).allReady, true);
  assert.throws(() => updateRoom(room, "friend", { type: "start" }), /leader/);
  updateRoom(room, "friend", { type: "ready", ready: false });
  assert.equal(viewRoom(room, "host", 0).allReady, false);
  updateRoom(room, "friend", { type: "ready", ready: true });
  updateRoom(room, "host", { type: "start" }, 100);
  assert.equal(room.game.phase, "dealing");
  assert(room.seats.filter((s) => s.kind === "human").every((s) => !s.ready));
  assert.throws(
    () => updateRoom(room, "host", { type: "ready", ready: true }),
    /before a new game/,
  );
  room.game.phase = "complete";
  assert.equal(viewRoom(room, "host", 0).allReady, false);
  assert.throws(
    () => updateRoom(room, "host", { type: "start" }),
    /Every player must be ready/,
  );
  readyPlayers(room);
  assert.equal(viewRoom(room, "host", 0).allReady, true);
  updateRoom(room, "host", { type: "start" }, 200);
  assert.equal(room.game.phase, "dealing");
});

test("the leader can continue the same match without another ready-up", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 });
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 100);
  room.game.phase = "complete";
  room.game.levels = [5, 3];
  room.game.result = {
    attackers: 1,
    points: 0,
    winner: 0,
    advance: 3,
    kittyBonus: 0,
    nextDealer: 2,
    matchWinner: null,
  };
  const view = viewRoom(room, "host", 0);
  assert.equal(view.requiresReady, false);
  assert.equal(view.allReady, false);
  assert.equal(view.canStart, true);
  assert(room.seats.filter((s) => s.kind === "human").every((s) => !s.ready));
  assert.throws(() => updateRoom(room, "friend", { type: "start" }), /leader/);
  assert.throws(
    () => updateRoom(room, "host", { type: "ready", ready: true }),
    /before a new game/,
  );
  updateRoom(room, "host", { type: "start" }, 200);
  assert.equal(room.game.round, 2);
  assert.equal(room.game.dealer, 2);
  assert.deepEqual(room.game.levels, [5, 3]);
  assert.equal(viewRoom(room, "host", 1).canStart, false);
  updateRoom(room, "friend", { type: "reset" });
  assert.equal(viewRoom(room, "host", 2).requiresReady, true);
  assert.equal(viewRoom(room, "host", 2).canStart, false);
});

test("a finished match requires fresh readiness for the next new game", () => {
  for (const winner of [0, 1]) {
    const room = createRoom("ABCDEFGH", "Joshua", "host");
    readyPlayers(room);
    updateRoom(room, "host", { type: "start" });
    room.game.phase = "complete";
    room.game.levels = winner === 0 ? [15, 7] : [7, 15];
    room.game.result = {
      attackers: 1,
      points: 0,
      winner,
      advance: 3,
      kittyBonus: 0,
      nextDealer: 2,
      matchWinner: winner,
    };
    assert.equal(viewRoom(room, "host", 0).requiresReady, true);
    assert.equal(viewRoom(room, "host", 0).canStart, false);
    assert.throws(
      () => updateRoom(room, "host", { type: "start" }),
      /Every player must be ready/,
    );
    readyPlayers(room);
    assert.equal(viewRoom(room, "host", 0).canStart, true);
    updateRoom(room, "host", { type: "start" });
    assert.equal(room.game.round, 1);
    assert.deepEqual(room.game.levels, [2, 2]);
  }
});

test("lineup changes clear readiness but a pending or declined swap does not", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  readyPlayers(room);
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 1 });
  assert(room.seats.filter((s) => s.kind === "human").every((s) => !s.ready));
  readyPlayers(room);
  updateRoom(room, "host", { type: "switch-seat", seat: 1 });
  let id = viewRoom(room, "friend", 0).swapRequests[0].id;
  assert.equal(viewRoom(room, "host", 0).allReady, true);
  updateRoom(room, "friend", { type: "decline-seat-swap", requestId: id });
  assert.equal(viewRoom(room, "host", 0).allReady, true);
  updateRoom(room, "host", { type: "switch-seat", seat: 1 });
  id = viewRoom(room, "friend", 0).swapRequests[0].id;
  updateRoom(room, "friend", { type: "accept-seat-swap", requestId: id });
  assert(room.seats.filter((s) => s.kind === "human").every((s) => !s.ready));
  readyPlayers(room);
  updateRoom(room, "friend", { type: "switch-seat", seat: 2 });
  assert(room.seats.filter((s) => s.kind === "human").every((s) => !s.ready));
  readyPlayers(room);
  updateRoom(room, "friend", { type: "leave" });
  assert.equal(viewRoom(room, "host", 0).allReady, false);
  assert.equal(
    viewRoom(room, "host", 0).seats[2].ready,
    true,
    "replacement bot is ready",
  );
});

test("spectators and invalid inputs cannot ready up, and bot coverage cannot ready a disconnected human", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 });
  assert.throws(
    () => updateRoom(room, "visitor", { type: "ready", ready: true }),
    /Join/,
  );
  for (const ready of [undefined, "true", 1])
    assert.throws(
      () => updateRoom(room, "host", { type: "ready", ready }),
      /Choose ready/,
    );
  readyPlayers(room);
  const presence = { host: 20000, friend: 0 };
  assert.equal(
    viewRoom(room, "host", 0, 20000, presence).seats[2].ready,
    false,
  );
  assert.equal(viewRoom(room, "host", 0, 20000, presence).allReady, false);
  assert.throws(
    () => updateRoom(room, "host", { type: "start" }, 20000, presence),
    /ready and connected/,
  );
  presence.friend = 20000;
  assert.equal(viewRoom(room, "host", 0, 20000, presence).allReady, true);
});

test("player levels follow their partnerships, including face ranks", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  updateRoom(room, "friend", { type: "join", name: "Jiarui", seat: 2 });
  assert.deepEqual(
    viewRoom(room, "host", 0).seats.map((s) => s.level),
    [2, 2, 2, 2],
  );
  room.game = newGame(shuffledDeck(rng(2)), 0, [13, 11], 5, 0);
  assert.deepEqual(
    viewRoom(room, "host", 1).seats.map((s) => s.level),
    [13, 11, 13, 11],
  );
  updateRoom(room, "host", { type: "reset" });
  assert.deepEqual(
    viewRoom(room, "host", 2).seats.map((s) => s.level),
    [2, 2, 2, 2],
  );
});

function timedHumanRoom() {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  for (let seat = 1; seat < 4; seat++)
    updateRoom(
      room,
      `player${seat}`,
      { type: "join", name: `Player ${seat}`, seat },
      0,
    );
  room.game = newGame(
    shuffledDeck(rng(5)),
    0,
    [2, 2],
    1,
    30000 - (25 * DEAL_INTERVAL_MS + FINAL_CALL_MS),
  );
  advanceDeal(room.game, 30000);
  return room;
}

test("burying gets exactly five minutes; another player advances a timed-out dealer", () => {
  const room = timedHumanRoom();
  const game = room.game,
    deadline = turnDeadline(game),
    dealer = game.turn;
  assert.equal(deadline, 30000 + BURY_LIMIT_MS);
  assert.equal(viewRoom(room, "host", 0, 30000).game.turnRemaining, 300);
  updateRoom(room, "player1", { type: "tick" }, 90000);
  assert.equal(game.phase, "bury", "burying must continue past the play limit");
  assert.equal(viewRoom(room, "host", 0, deadline - 1).game.turnRemaining, 1);
  assert.equal(viewRoom(room, "host", 0, deadline - 1).game.needsTick, false);
  const before = JSON.stringify(game);
  updateRoom(room, "player1", { type: "tick" }, deadline - 1);
  assert.equal(JSON.stringify(game), before);
  assert.equal(viewRoom(room, "host", 0, deadline).game.needsTick, true);
  updateRoom(room, "player1", { type: "tick" }, deadline);
  assert.equal(game.phase, "play");
  assert.equal(game.kitty.length, 8);
  assert.equal(game.hands[dealer].length, 25);
  assert.equal(game.events.filter((e) => e.type === "timeout").length, 1);
  assert.equal(viewRoom(room, "host", 1, deadline).game.turnRemaining, 60);
  assert.equal(room.seats[dealer].kind, "human");
  const after = JSON.stringify(game);
  updateRoom(room, "player1", { type: "tick" }, deadline);
  assert.equal(
    JSON.stringify(game),
    after,
    "duplicate ticks must not play another action",
  );
});

test("manual action before expiry resets the clock; late actions cannot bypass it", () => {
  const room = timedHumanRoom();
  const firstDeadline = turnDeadline(room.game);
  updateRoom(room, "host", { type: "auto" }, firstDeadline - 1);
  assert.equal(room.game.phase, "play");
  const secondDeadline = turnDeadline(room.game);
  assert.equal(secondDeadline, firstDeadline - 1 + TURN_LIMIT_MS);
  assert.throws(
    () => updateRoom(room, "host", { type: "auto" }, secondDeadline),
    /time is up/,
  );
  updateRoom(room, "player1", { type: "tick" }, secondDeadline);
  assert.equal(room.game.trick.length, 1);
  assert.equal(room.game.events.filter((e) => e.type === "timeout").length, 1);
  assert.equal(turnDeadline(room.game), secondDeadline + TURN_LIMIT_MS);
  const viewed = viewRoom(room, "player2", 1, secondDeadline + 20000);
  assert.equal(viewed.game.turnRemaining, 40);
  assert.equal(
    viewRoom(room, "player2", 1, secondDeadline + 20000).game.turnRemaining,
    40,
    "reconnect reads cannot restart a turn",
  );
  assert.throws(
    () =>
      updateRoom(
        room,
        "spectator",
        { type: "tick" },
        secondDeadline + TURN_LIMIT_MS,
      ),
    /Join/,
  );
});

test("winning the fourth play gives the same player a fresh minute for the next lead", () => {
  const room = timedHumanRoom(),
    g = room.game;
  g.phase = "play";
  g.turn = 0;
  g.trump = { suit: "H", rank: 2 };
  g.hands = [
    [card("S", 3), card("D", 3)],
    [card("S", 4), card("D", 4)],
    [card("S", 5), card("D", 5)],
    [card("S", 14), card("D", 6)],
  ];
  for (let seat = 0; seat < 4; seat++)
    applyAction(
      g,
      seat,
      { type: "play", cards: [g.hands[seat][0]] },
      40000 + seat * 1000,
    );
  assert.equal(g.turn, 3);
  assert.equal(g.trick.length, 0);
  assert.equal(turnDeadline(g), 43000 + TURN_LIMIT_MS);
});

test("dealing and calling keep their shared windows; bots stay fast and older games have stable deadlines", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 0);
  assert.equal(viewRoom(room, "host", 0, 1000).game.turnRemaining, null);
  advanceDeal(room.game, 50000);
  assert.equal(viewRoom(room, "host", 0, 50000).game.turnRemaining, null);
  advanceDeal(room.game, 60000);
  delete room.game.turnExpiresAt;
  const legacyDeadline = turnDeadline(room.game);
  updateRoom(room, "friend", { type: "join", name: "Friend", seat: 2 }, 70000);
  assert.equal(
    turnDeadline(room.game),
    legacyDeadline,
    "unrelated joins must not renew the clock",
  );
  updateRoom(room, "host", { type: "leave" }, 75000);
  assert.equal(viewRoom(room, "friend", 0, 75000).game.turnRemaining, null);
  updateRoom(room, "friend", { type: "tick" }, 75000);
  assert.equal(
    room.game.phase,
    "play",
    "bots need not wait for the human timer",
  );
  updateRoom(
    room,
    "replacement",
    { type: "join", name: "Replacement", seat: room.game.turn },
    76000,
  );
  assert.equal(turnDeadline(room.game), 76000 + TURN_LIMIT_MS);
  updateRoom(room, "friend", { type: "reset" }, 77000);
  assert.equal(room.game, null);
});

test("taking over the dealer bot grants five minutes to bury", () => {
  const room = timedHumanRoom();
  updateRoom(room, "host", { type: "leave" }, 40000);
  updateRoom(
    room,
    "replacement",
    { type: "join", name: "Replacement", seat: 0 },
    45000,
  );
  assert.equal(turnDeadline(room.game), 45000 + BURY_LIMIT_MS);
  assert.equal(viewRoom(room, "replacement", 0, 45000).game.turnRemaining, 300);
});

test("only the dealer can bury; exact manual cards stay hidden and the dealer leads", () => {
  const room = timedHumanRoom(),
    g = room.game;
  const chosen = g.hands[0].slice(0, 8);
  for (let seat = 1; seat < 4; seat++) {
    const before = JSON.stringify(g);
    assert.throws(
      () =>
        updateRoom(
          room,
          `player${seat}`,
          { type: "bury", cards: g.hands[seat].slice(0, 8) },
          31000,
        ),
      /Only the dealer/,
    );
    assert.equal(JSON.stringify(g), before);
  }
  updateRoom(room, "host", { type: "bury", cards: chosen }, 32000);
  assert.equal(g.phase, "play");
  assert.equal(g.turn, g.dealer);
  assert.deepEqual(g.kitty, chosen);
  assert(g.hands.every((h) => h.length === 25));
  assert.equal(turnDeadline(g), 32000 + TURN_LIMIT_MS);
  assert.deepEqual(viewRoom(room, "player1", 1, 32000).game.kitty, []);
  assert(
    !viewRoom(room, "player1", 1, 32000).game.events.some(
      (e) => e.type === "bury",
    ),
  );
});

test("disconnect grace reserves the human seat and lets a bot bury before the five-minute limit", () => {
  const room = timedHumanRoom(),
    g = room.game;
  const presence = {
    host: 30000,
    player1: 45000,
    player2: 45000,
    player3: 45000,
  };
  assert.equal(
    viewRoom(room, "player1", 0, 44999, presence).seats[0].disconnected,
    false,
  );
  updateRoom(room, "player1", { type: "tick" }, 44999, presence);
  assert.equal(g.phase, "bury");
  const offline = viewRoom(room, "player1", 0, 45000, presence);
  assert.equal(offline.seats[0].disconnected, true);
  assert.equal(offline.seats[0].kind, "human");
  assert.equal(offline.game.turnRemaining, null);
  assert.equal(offline.game.botTurn, true);
  assert.equal(offline.game.needsTick, true);
  assert.throws(
    () =>
      updateRoom(
        room,
        "newcomer",
        { type: "join", name: "New", seat: 0 },
        45000,
        presence,
      ),
    /taken|unavailable/,
  );
  updateRoom(room, "player1", { type: "tick" }, 45000, presence);
  assert.equal(g.phase, "play");
  assert.equal(g.hands[0].length, 25);
  assert.equal(room.seats[0].key, "host");
  const successor = room.hostKey;
  assert(["player1", "player2", "player3"].includes(successor));
  assert.equal(g.events.filter((e) => e.type === "disconnected").length, 1);
  assert.equal(g.events.filter((e) => e.type === "timeout").length, 0);
  const hand = [...g.hands[0]];
  presence.host = 46000;
  updateRoom(room, "host", { type: "tick" }, 46000, presence);
  assert.equal(room.hostKey, successor);
  assert.equal(room.seats[0].botCover, false);
  assert.deepEqual(g.hands[0], hand);
  assert.equal(turnDeadline(g), 46000 + TURN_LIMIT_MS);
  assert.equal(viewRoom(room, "host", 1, 46000, presence).game.botTurn, false);
  assert.equal(g.events.filter((e) => e.type === "reconnected").length, 1);
  updateRoom(room, "host", { type: "tick" }, 46500, presence);
  assert.equal(
    turnDeadline(g),
    46000 + TURN_LIMIT_MS,
    "normal heartbeats cannot extend the turn",
  );
});

test("disconnected players are covered during calling and keep private hands", () => {
  const room = timedHumanRoom();
  room.game = newGame(shuffledDeck(rng(5)), 0, [2, 2], 1, 0);
  advanceDeal(room.game, 50000);
  const absent = room.game.hands.findIndex(
    (hand, seat) => bidOptions(hand, room.game.trump, null, seat).length,
  );
  assert(absent >= 0);
  const keys = ["host", "player1", "player2", "player3"];
  const presence = Object.fromEntries(
    keys.map((key, seat) => [key, seat === absent ? 0 : 50000]),
  );
  updateRoom(room, keys[(absent + 1) % 4], { type: "tick" }, 50000, presence);
  assert.equal(room.game.bid.seat, absent);
  const spectator = viewRoom(room, "", 0, 50000, presence);
  assert.deepEqual(spectator.game.hand, []);
  assert(!JSON.stringify(spectator).includes('"key"'));
  assert(room.seats.every((s) => s.kind === "human"));
});

test("reset and restart clear disconnected humans, preserve connected seats, and hand off an absent leader", () => {
  for (const type of ["reset", "restart"]) {
    const room = timedHumanRoom();
    const archive = structuredClone(room.game);
    room.previous = archive;
    const presence = { host: 0, player1: 20000, player2: 19000, player3: 0 };
    updateRoom(room, "player1", { type }, 20000, presence);
    assert.equal(room.game, null);
    assert.deepEqual(room.previous, archive);
    assert.deepEqual(
      room.seats.map((s) => s.kind),
      ["v2", "human", "human", "v2"],
    );
    assert.deepEqual(
      room.seats.map((s) => s.key),
      [null, "player1", "player2", null],
    );
    assert(["player1", "player2"].includes(room.hostKey));
    assert.equal(viewRoom(room, "host", 0, 20000, presence).you, -1);
    assert.equal(viewRoom(room, room.hostKey, 0, 20000, presence).host, true);
    assert.equal(viewRoom(room, "player1", 0, 20000, presence).allReady, false);
    updateRoom(
      room,
      "replacement",
      { type: "join", name: "New player", seat: 0 },
      20001,
    );
    assert.equal(viewRoom(room, "replacement", 0).you, 0);
    assert.throws(
      () => updateRoom(room, "host", { type: "ready", ready: true }),
      /Join/,
    );
  }
});

test("lobby leadership is drawn from connected humans, even for an already covered offline leader", (t) => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  for (const [seat, key] of [
    [1, "first"],
    [3, "second"],
  ])
    updateRoom(room, key, { type: "join", name: key, seat });
  room.seats[0].botCover = true;
  const presence = { host: 0, first: 15000, second: 15000 };
  const random = t.mock.method(Math, "random", () => 0);
  for (const [draw, expected] of [
    [0, "first"],
    [0.999, "second"],
  ]) {
    const table = structuredClone(room);
    random.mock.mockImplementation(() => draw);
    assert(viewRoom(table, "first", 0, 15000, presence).needsPresenceSync);
    updateRoom(table, "first", { type: "tick" }, 15000, presence);
    assert.equal(table.hostKey, expected);
    assert.equal(table.seats[0].key, "host");
    assert(!viewRoom(table, "first", 1, 15000, presence).needsPresenceSync);
    assert.throws(
      () =>
        updateRoom(
          table,
          expected,
          { type: "transfer-leader", seat: 0 },
          15000,
          presence,
        ),
      /connected/,
    );
  }
  // Once the last connected leader leaves, an offline human's seat is still reserved.
  const alone = { host: 0, first: 15000, second: 0 };
  updateRoom(room, "first", { type: "tick" }, 15000, alone);
  updateRoom(room, "first", { type: "leave" }, 15000, alone);
  assert.equal(room.hostKey, "");
  alone.second = 16000;
  updateRoom(room, "second", { type: "tick" }, 16000, alone);
  assert.equal(room.hostKey, "second");
});

test("waiting-table reset clears offline seats and pending swaps but uses fresh presence", () => {
  const room = createRoom("ABCDEFGH", "Joshua", "host");
  for (let seat = 1; seat < 4; seat++)
    updateRoom(room, `player${seat}`, {
      type: "join",
      name: `Player ${seat}`,
      seat,
    });
  updateRoom(room, "player2", { type: "switch-seat", seat: 1 });
  room.seats[0].botCover = true;
  room.seats[3].botCover = true;
  const presence = {
    host: 20000,
    player1: 20000,
    player2: 5000,
    player3: 5001,
  };
  updateRoom(room, "player1", { type: "reset" }, 20000, presence);
  assert.equal(room.game, null);
  assert.equal(room.hostKey, "host", "reconnected leader retains leadership");
  assert.equal(
    room.seats[2].kind,
    "v2",
    "15 seconds without a heartbeat is disconnected",
  );
  assert.equal(
    room.seats[3].key,
    "player3",
    "a recent heartbeat overrides old bot-coverage state",
  );
  assert.deepEqual(viewRoom(room, "player1", 0).swapRequests, []);
  assert.equal(room.seats.filter((s) => s.kind === "human").length, 3);
});

test("any seated player can reset, but a restart requires everyone to ready up again", () => {
  const room = timedHumanRoom();
  const seats = JSON.stringify(room.seats);
  room.game.levels = [7, 10];
  assert.throws(
    () => updateRoom(room, "spectator", { type: "restart" }, 31000),
    /Join/,
  );
  assert.throws(
    () => updateRoom(room, "spectator", { type: "reset" }, 31000),
    /Join/,
  );
  updateRoom(room, "player1", { type: "restart" }, 32000);
  assert.equal(room.game, null);
  assert.equal(viewRoom(room, "host", 0).allReady, false);
  assert.throws(
    () => updateRoom(room, "host", { type: "start" }),
    /Every player must be ready/,
  );
  assert.equal(JSON.stringify(room.seats), seats);
  updateRoom(room, "player2", { type: "reset" }, 33000);
  assert.equal(room.game, null);
  assert.equal(JSON.stringify(room.seats), seats);
  assert.throws(
    () => updateRoom(room, "player3", { type: "restart" }, 33500),
    /leader must start/,
  );
  readyPlayers(room);
  updateRoom(room, "host", { type: "start" }, 34000);
  assert.equal(room.game.phase, "dealing");
});
