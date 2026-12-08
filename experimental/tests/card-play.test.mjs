import {
  createRoom,
  fillBotSeats,
  updateRoom,
  viewRoom,
} from "../lib/game/room.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  applyAction,
  botAction,
  cardName,
  effectiveSuit,
  resolveThrow,
  shape,
  validateFollow,
} from "../../lib/game/engine.ts";
import {
  observeCardPlay,
  prepareCardSampler,
  preparePlayDistribution,
} from "../../lib/inference/card-belief.ts";
import {
  cardPlayCandidates,
  searchCardPlay,
  prepareHeuristicRollouts,
} from "../../lib/inference/card-search.ts";
import { seededRandom } from "../../lib/inference/scenarios.ts";
import {
  replayPosition,
  seededPosition,
  startRound,
} from "../scripts/card-play-demo.mjs";

const canonical = (cards) => [...cards].sort((a, b) => a - b);
const dealKey = (hands) => hands.map((h) => canonical(h).join(",")).join("/");
function checkHistory(o, { hands, bottom }) {
  const history = [...o.tricks.map((t) => t.plays), o.trick];
  const initial = hands.map((h) => [...h]);
  for (const p of history.flat()) initial[p.seat].push(...p.cards);
  assert(initial.every((h) => h.length === 25));
  assert.equal(bottom.length, 8);
  assert.equal(new Set([...initial.flat(), ...bottom]).size, 108);
  for (const { seat, cards } of o.calls)
    for (const card of cards)
      assert(
        initial[seat].includes(card) ||
          (seat === o.dealer && bottom.includes(card)),
      );
  for (const card of o.exposedKitty)
    assert(initial[o.dealer].includes(card) || bottom.includes(card));
  if (o.knownBottom)
    assert.deepEqual(canonical(bottom), canonical(o.knownBottom));
  for (const trick of history)
    for (const [i, p] of trick.entries()) {
      const h = initial[p.seat];
      assert(p.cards.every((c) => h.includes(c)));
      if (i) validateFollow(h, p.cards, trick[0].cards, o.trump);
      else {
        const attempt = o.failedThrows[p.cards[0]] ?? p.cards;
        if (shape(attempt, o.trump) === "throw") {
          assert(attempt.every((c) => h.includes(c)));
          assert.deepEqual(
            canonical(resolveThrow(attempt, initial, p.seat, o.trump)),
            canonical(p.cards),
          );
        }
      }
      initial[p.seat] = h.filter((c) => !p.cards.includes(c));
    }
}

test("sampled full deals replay all public obligations, including a reduced throw", () => {
  const g = startRound(966);
  const seat = g.turn;
  const spades = g.hands[seat].filter((c) => effectiveSuit(c, g.trump) === "S");
  let attempt;
  for (const a of spades)
    for (const b of spades)
      if (
        a !== b &&
        shape([a, b], g.trump) === "throw" &&
        resolveThrow([a, b], g.hands, seat, g.trump).length === 1
      )
        attempt = [a, b];
  assert(attempt);
  applyAction(g, seat, { type: "play", cards: attempt }, 0);
  assert(g.events.some((e) => e.type === "failed-throw"));
  const rng = seededRandom(44);
  for (const game of [
    g,
    seededPosition(966, 1),
    seededPosition(966, 17),
    seededPosition(966, 46),
  ]) {
    const o = observeCardPlay(game),
      draw = prepareCardSampler(o);
    let accepted = 0;
    for (let i = 0; i < 1000 && accepted < 24; i++) {
      const world = draw(rng);
      if (world) {
        checkHistory(o, world);
        accepted++;
      }
    }
    assert.equal(accepted, 24);
  }
});

test("a hidden-hand or bottom change cannot change a nondealer's decision", () => {
  const g = seededPosition(966, 46),
    o = observeCardPlay(g);
  assert.notEqual(o.turn, o.dealer);
  const secret = g.hands[o.dealer][0];
  g.hands[o.dealer][0] = g.kitty[0];
  g.kitty[0] = secret;
  g.initialHands = [];
  g.originalKitty = [];
  g.events.find((e) => e.type === "bury").cards = [...g.kitty];
  const other = observeCardPlay(g);
  assert.deepEqual(o, other);
  assert.equal(o.knownBottom, null);
  const before = structuredClone(o);
  assert.deepEqual(
    searchCardPlay(o, { samples: 8 }),
    searchCardPlay(other, { samples: 8 }),
  );
  assert.deepEqual(o, before);
});

test("endgame samples match enumeration and full-engine move values including the bottom", () => {
  const g = seededPosition(965, 64),
    o = observeCardPlay(g);
  assert.equal(o.turn, o.dealer);
  assert.deepEqual(o.sizes, [2, 2, 2, 2]);
  const hidden = [0, 1, 2, 3].filter((seat) => seat !== o.turn);
  // Only the set of six unseen cards is used to enumerate the 90 possible assignments.
  const unseen = hidden.flatMap((s) => g.hands[s]);
  const deals = [];
  function enumerate(i, hands) {
    if (i === unseen.length) {
      const world = { hands, bottom: o.knownBottom };
      try {
        checkHistory(o, world);
      } catch {
        return;
      }
      deals.push(hands.map((h) => canonical(h)));
      return;
    }
    for (const seat of hidden)
      if (hands[seat].length < 2) {
        hands[seat].push(unseen[i]);
        enumerate(i + 1, hands);
        hands[seat].pop();
      }
  }
  const initial = [[], [], [], []];
  initial[o.turn] = [...o.hand];
  enumerate(0, initial);
  assert(deals.length > 1);
  const draw = prepareCardSampler(o),
    rng = seededRandom(4321);
  const counts = new Map(deals.map((d) => [dealKey(d), 0]));
  for (let i = 0; i < 5000; i++) {
    const key = dealKey(draw(rng).hands);
    assert(counts.has(key));
    counts.set(key, counts.get(key) + 1);
  }
  const expected = 5000 / deals.length;
  for (const n of counts.values())
    assert(Math.abs(n - expected) < 5 * Math.sqrt(expected));
  const result = searchCardPlay(o, { samples: 1024 });
  assert(result.exhaustive);
  for (const row of result.scores) {
    let total = 0;
    for (const hands of deals) {
      const game = structuredClone(g);
      game.hands = structuredClone(hands);
      applyAction(game, game.turn, { type: "play", cards: row.cards }, 0);
      while (game.phase === "play")
        applyAction(
          game,
          game.turn,
          botAction(game, game.hands[game.turn], game.turn),
          0,
        );
      total += game.result.points;
    }
    assert(Math.abs(row.expectedAttackingPoints - total / deals.length) < 2);
  }
});

test("opening and mid-trick decisions work on a two-deck replay prefix", () => {
  const g = startRound(966);
  const atStart = observeCardPlay(g);
  const opening = searchCardPlay(atStart, { samples: 2 });
  assert(!opening.exhaustive);
  assert(
    opening.scores.some((row) => shape(row.cards, atStart.trump) === "tractor"),
  );
  assert(
    opening.scores.some((row) => shape(row.cards, atStart.trump) === "throw"),
  );
  while (g.phase === "play")
    applyAction(g, g.turn, botAction(g, g.hands[g.turn], g.turn), g.nextAt);
  const recovered = replayPosition(
    { format: "shengji-table-replay", game: g },
    46,
  );
  const original = seededPosition(966, 46);
  assert.deepEqual(observeCardPlay(recovered), observeCardPlay(original));
  const o = observeCardPlay(recovered),
    { moves, exhaustive } = cardPlayCandidates(o, 32);
  assert(exhaustive);
  for (const cards of moves)
    validateFollow(o.hand, cards, o.trick[0].cards, o.trump);
});

test("win-first V1 trumps to protect the round and breaks equal win rates by net levels", () => {
  const observation = observeCardPlay(seededPosition(969, 46));
  const options = { samples: 64, seed: 9871 + 46 };
  const current = searchCardPlay(observation, options);
  const winFirst = searchCardPlay(observation, { ...options, objective: "wins" });
  assert.deepEqual(current.choice.map(cardName), ["8♣"]);
  assert.deepEqual(winFirst.choice.map(cardName), ["2♥"]);
  const tied = winFirst.scores.filter((row) => row.roundWinProbability === 62 / 64);
  assert(tied.length > 1);
  assert.deepEqual(tied[0].cards, current.choice);
  assert(tied[0].expectedNetLevels > tied[1].expectedNetLevels);
  for (const row of current.scores)
    assert.deepEqual(winFirst.scores.find((r) => r.cards[0] === row.cards[0]), row);
});

test("live table bots choose the search move at 64 samples or the leader's heuristic", () => {
  const g = seededPosition(966, 46);
  const baseline = botAction(g, g.hands[g.turn], g.turn).cards;
  const v1 = searchCardPlay(observeCardPlay(g), {
    samples: 64,
    seed: 9871 + 46,
  }).choice;
  assert.notDeepEqual(v1, baseline);
  const v2 = searchCardPlay(observeCardPlay(g), {
    samples: 64, seed: 9871 + 46, policy: "partnership",
  }).choice;
  for (const [style, expected] of [
    ["v2", v2],
    ["v1", v1],
    ["heuristic", baseline],
  ]) {
    const room = createRoom("ABCDEFGH", "Host", "host");
    if (style !== "v2")
      updateRoom(room, "host", { type: "set-bot-style", style });
    room.game = structuredClone(g);
    assert.throws(
      () => updateRoom(room, "host", { type: "set-bot-style", style }),
      /before starting/,
    );
    updateRoom(room, "host", { type: "tick" }, g.nextAt);
    assert.deepEqual(
      room.game.events.findLast((e) => e.type === "play").cards,
      expected,
    );
  }
});

test("bot preference is shared, survives seat replacement, and upgrades old default bots", () => {
  const room = createRoom("ABCDEFGH", "Host", "host");
  delete room.botStyle;
  room.seats[1].kind = "heuristic";
  room.seats[2] = null;
  fillBotSeats(room);
  assert.equal(room.seats[1].kind, "v2");
  assert.equal(room.seats[2].kind, "v2");
  updateRoom(room, "friend", { type: "join", name: "Friend", seat: 1 });
  assert.throws(
    () =>
      updateRoom(room, "friend", { type: "set-bot-style", style: "heuristic" }),
    /leader/,
  );
  assert.throws(
    () => updateRoom(room, "host", { type: "set-bot-style", style: "bad" }),
    /Choose Heuristic, V1, or V2/,
  );
  updateRoom(room, "host", { type: "set-bot-style", style: "heuristic" });
  updateRoom(room, "friend", { type: "leave" });
  fillBotSeats(room);
  const publicView = viewRoom(room, "guest", 0);
  assert.equal(publicView.botStyle, "heuristic");
  assert.deepEqual(
    publicView.seats.map((s) => s.kind),
    ["human", "heuristic", "heuristic", "heuristic"],
  );
});

test("archival model supports agree with forward suit and pair obligations", () => {
  // Check candidate parent worlds independently by restoring all public cards
  // and evaluating each obligation at the original turn.
  const rng = seededRandom(9661129);
  let ruledOutBySuit = 0, ruledOutByPair = 0;
  for (const [seed, turn] of [[965, 33], [966, 46], [969, 24], [970, 38], [972, 48]]) {
    const o = observeCardPlay(seededPosition(seed, turn));
    const [freq, suit, pair] = ["frequency", "suit", "suit-pair"].map(m => preparePlayDistribution(o, m));
    const history = [...o.tricks.map(t => t.plays), o.trick].filter(t => t.length);
    function obligations(world) {
      const hands = world.hands.map(h => [...h]);
      for (const p of history.flat()) hands[p.seat].push(...p.cards);
      let suits = true, pairs = true;
      for (const trick of history) for (const [i, p] of trick.entries()) {
        if (i) {
          const led = trick[0].cards;
          const inSuit = c => effectiveSuit(c, o.trump) === effectiveSuit(led[0], o.trump);
          const h = hands[p.seat];
          if (p.cards.filter(inSuit).length !== Math.min(led.length, h.filter(inSuit).length)) suits = false;
          try { validateFollow(h, p.cards, led, o.trump); } catch { pairs = false; }
        }
        hands[p.seat] = hands[p.seat].filter(c => !p.cards.includes(c));
      }
      return [suits, pairs];
    }
    for (let i = 0; i < 45; i++) {
      const a = freq.draw(rng), b = suit.draw(rng), c = pair.draw(rng);
      for (const world of [a,b,c]) {
        const [suits, pairs] = obligations(world);
        assert.equal(suit.acceptsFollowing(world.hands), suits);
        assert.equal(pair.acceptsFollowing(world.hands), pairs);
      }
      assert(suit.acceptsFollowing(b.hands));
      assert(pair.acceptsFollowing(c.hands));
      ruledOutBySuit += Number(!suit.acceptsFollowing(a.hands));
      ruledOutByPair += Number(!pair.acceptsFollowing(b.hands));
    }
  }
  assert(ruledOutBySuit > 0 && ruledOutByPair > 0);
});

test("archival rollout returns the same point values as direct full-engine play", () => {
  const g = seededPosition(965, 64);
  const o = observeCardPlay(g);
  const {moves} = cardPlayCandidates(o, 32, true);
  const world = preparePlayDistribution(o, "suit-pair").draw(seededRandom(6174));
  const scores = prepareHeuristicRollouts(o, moves)(world.hands, world.bottom);
  for (const [i, cards] of moves.entries()) {
    const game = structuredClone(g);
    game.hands = structuredClone(world.hands);
    game.kitty = [...world.bottom];
    applyAction(game, game.turn, {type: "play", cards}, 0);
    while (game.phase === "play") applyAction(game, game.turn, botAction(game, game.hands[game.turn], game.turn), 0);
    assert.equal(scores[i], game.result.points);
  }
});
