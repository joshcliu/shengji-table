import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  card,
  generateSmallScenario,
  seededRandom,
} from "../lib/inference/scenarios.ts";
import {
  compareMoveModels,
  legalMoves,
  evaluateRollout,
  evaluateSampledRollout,
} from "../lib/inference/rollout.ts";
import { rolloutPositions } from "../lib/inference/rollout-positions.ts";
import {
  MODELS,
  enumerateConsistentDeals,
  sampleConsistentDeals,
  EnumerationLimitError,
  InconsistentObservationError,
} from "../lib/inference/exact.ts";
import { cardName, chooseHeuristicPlay, face, points, winner } from "../lib/game/engine.ts";

test("last seat banks the ten on a partner's ace and saves it on an opponent's ace", () => {
  for (const [i, winningPlay] of [
    [0, "10♠"],
    [1, "7♠"],
  ]) {
    const result = evaluateRollout(rolloutPositions[i].observation);
    assert.equal(result.consistentDeals, 6);
    assert.deepEqual(result.choice.map(cardName), [winningPlay]);
    // Save the ten: partner gets it iff dealt the highest of the three hearts.
    // Spend it now: all ten points go to the partnership that played the ace.
    assert.deepEqual(
      result.scores.map((s) => s.expectedTeamScore),
      [10 / 3, i === 0 ? 10 : 0],
    );
  }
});

test("broken pair evidence, interchangeable copies, and already-captured points", () => {
  const obs = rolloutPositions[2].observation;
  const before = structuredClone(obs);
  const result = evaluateRollout(obs);
  assert.equal(result.consistentDeals, 19);
  assert.equal(result.alreadyCaptured, 5);
  assert.deepEqual(result.choice, obs.hand);
  assert.deepEqual(
    result.scores.map((s) => s.cards.length),
    [1, 2],
  );
  // Two of 19 allocations give an opponent the trump pair. Otherwise the
  // kings capture all 25 remaining points, on top of the five already won.
  assert.equal(result.scores[1].expectedTeamScore, 5 + (25 * 17) / 19);
  assert.deepEqual(obs, before);
  assert.deepEqual(
    evaluateRollout({
      ...obs,
      deck: [...obs.deck].reverse(),
      hand: [...obs.hand].reverse(),
    }),
    result,
  );
});

test("all ways to split nonpaired followers are scored, and a held pair must follow", () => {
  const s = (rank, copy = 0) => card("S", rank, copy);
  const makePosition = (hand) => {
    const lead = [s(3), s(3, 1)];
    return {
      trump: { suit: "C", rank: 2 },
      observer: 1,
      hand,
      deck: [
        ...lead,
        ...hand,
        ...[3, 4, 6, 7, 8, 9, 11].map((r) => card("H", r)),
      ],
      handSizes: [1, 3, 3, 3],
      history: [[{ seat: 0, cards: lead }]],
    };
  };
  const split = evaluateRollout(makePosition([s(4), s(6), s(7)]));
  assert.equal(split.scores.length, 3);
  assert.ok(split.scores.every((s) => s.expectedTeamScore === 0));
  assert.deepEqual(split.choice, [s(4), s(6)]); // All scores tie.
  const forced = evaluateRollout(makePosition([s(4), s(6), s(6, 1)]));
  assert.deepEqual(
    forced.scores.map((s) => s.cards),
    [[s(6), s(6, 1)]],
  );
});

test("rejects out-of-turn, completed, impossible and over-budget positions", () => {
  const obs = rolloutPositions[0].observation;
  assert.throws(
    () => evaluateRollout({ ...obs, observer: 2, hand: [card("H", 3)] }),
    /acts next/,
  );
  assert.throws(
    () => evaluateRollout(obs, { maxDeals: 5 }),
    EnumerationLimitError,
  );
  // A follower who played off-suit cannot be known to still hold a spade.
  const impossible = {
    ...obs,
    observer: 3,
    hand: [card("S", 7)],
    handSizes: [2, 2, 1, 1],
    history: [
      [
        { seat: 2, cards: [card("S", 4)] },
        { seat: 3, cards: [card("H", 4)] },
      ],
    ],
  };
  assert.throws(
    () => evaluateRollout(impossible),
    InconsistentObservationError,
  );
  assert.throws(
    () => evaluateRollout(generateSmallScenario(966, 16).observation),
    /complete/,
  );
});

test("rollout policy plays every observer turn in a complete seeded runner hand", () => {
  let decisions = 0;
  const result = generateSmallScenario(966, 16, 3, "pairs-first", (obs) => {
    assert.equal(obs.observer, 3);
    assert.equal("truth" in obs || "hands" in obs, false);
    decisions++;
    return evaluateRollout(obs).choice;
  });
  assert.ok(decisions >= 2);
  assert.deepEqual(result.observation.handSizes, [0, 0, 0, 0]);
  assert.equal(result.observation.history.length, decisions);
});

test("sampling respects pair evidence and reproduces exact physical-deal weights", () => {
  const obs = rolloutPositions[2].observation;
  const key = (deal) =>
    deal.map((hand) => [...hand].sort((a, b) => a - b).join(",")).join("/");
  const support = new Map(
    [...enumerateConsistentDeals(obs, "suit-pair")].map((d) => [key(d), 0]),
  );
  const { deals, stats } = sampleConsistentDeals(
    obs,
    "suit-pair",
    3800,
    50000,
    seededRandom(511),
  );
  for (const d of deals) {
    const k = key(d);
    assert(support.has(k));
    support.set(k, support.get(k) + 1);
  }
  assert(stats.attempts > stats.accepted);
  for (const count of support.values()) assert(Math.abs(count - 200) < 60);
  const sampled = evaluateSampledRollout(obs, { samples: 512, seed: 234 });
  const exact = evaluateRollout(obs);
  assert.deepEqual(sampled.choice, exact.choice);
  for (const [i, s] of sampled.scores.entries())
    assert(
      Math.abs(s.expectedTeamScore - exact.scores[i].expectedTeamScore) < 1.5,
    );
});

test("sampling avoids the enumeration ceiling and reports a depleted attempt budget", () => {
  const obs = {
    deck: Array.from({ length: 28 }, (_, i) => i),
    observer: 0,
    hand: [0, 1, 2, 3, 4, 5, 6],
    handSizes: [7, 7, 7, 7],
    trump: { rank: 2, suit: "C" },
    history: [],
  };
  assert.throws(() => evaluateRollout(obs), EnumerationLimitError);
  const result = evaluateSampledRollout(obs, { samples: 4, maxAttempts: 4 });
  assert.equal(result.sampledDeals, 4);
  assert.equal(result.attempts, 4);
  assert.throws(
    () =>
      evaluateSampledRollout(rolloutPositions[2].observation, {
        samples: 32,
        maxAttempts: 32,
        seed: 1,
      }),
    /budget exhausted/,
  );
});

const readResult = name => JSON.parse(readFileSync(
  new URL("../research/results/" + name, import.meta.url), "utf8",
));

test("published decisions replay legally and the pilot exposes only the acting seat's view", () => {
  const key = readResult("move-comparison.json");
  const { positions } = readResult("move-pilot-positions.json");
  assert.equal(key.deals.length, 24);
  const observations = new Map();
  const saved = new Map();
  let choices = 0, turns = 0;
  for (const source of [...key.deals, ...key.pairReserve.searches.map(r => r.found), key.ownerReserve.found].filter(Boolean)) {
    const hands = structuredClone(source.initialHands);
    const history = [], scored = [0, 0];
    let turn = 0, seat = 0;
    for (const trick of source.tricks) {
      const current = [];
      for (const p of trick) {
        assert.equal(p.seat, seat);
        const options = legalMoves(hands[seat], current, source.trump);
        assert.ok(options.some(cards => cards.join() === p.cards.join()));
        const observation = {deck: key.deck, trump: source.trump, observer: seat, hand: [...hands[seat]],
          handSizes: hands.map(h => h.length), history: structuredClone(current.length ? [...history, current] : history)};
        const decision = source.decisions?.[turn];
        if (decision) {
          turns++;
          choices += Number(options.length > 1);
          assert.deepEqual(options, decision.moves);
          assert.deepEqual(decision.played, p.cards);
          assert.equal(decision.seat, p.seat);
          if (decision.contrasts.length) {
            observations.set(decision.id, observation);
            saved.set(decision.id, decision);
          }
        } else if (source.id.endsWith("-T" + String(turn + 1).padStart(2, "0"))) {
          observations.set(source.id, observation);
          saved.set(source.id, source);
        }
        hands[seat] = hands[seat].filter(c => !p.cards.includes(c));
        current.push(p);
        seat = (seat + 1) % 4;
        turn++;
      }
      seat = winner(trick, source.trump);
      scored[seat % 2] += points(trick.flatMap(p => p.cards));
      history.push(trick);
    }
    assert.deepEqual(hands, [[], [], [], []]);
    assert.deepEqual(scored, source.teamPoints);
    assert.equal(scored[0] + scored[1], 45);
  }
  assert.equal(turns, key.summary.turns);
  assert.equal(choices, key.summary.choices);
  for (const suit of ["S", "H", "D", "C"]) {
    const deals = key.deals.filter(d => d.trump.suit === suit);
    assert.equal(deals.length, 6);
    assert.equal(deals.filter(d => d.stratum === "unrestricted").length, 3);
  }
  assert.equal(positions.length, observations.size);
  for (const item of positions) {
    assert.deepEqual(Object.keys(item).sort(), ["id", "legalMoves", "observation"]);
    assert.deepEqual(item.observation, observations.get(key.pilotIndex[item.id]));
    const entry = saved.get(key.pilotIndex[item.id]);
    const { moves, models, equalOwners } = compareMoveModels(item.observation, entry.equalOwners.map(o => o.card));
    assert.deepEqual(models, entry.models);
    assert.deepEqual(equalOwners, entry.equalOwners);
    assert.deepEqual(item.legalMoves, moves);
    for (const model of MODELS) {
      const independent = evaluateRollout(item.observation, {model});
      assert.equal(models[model].deals, independent.consistentDeals);
      const scores = independent.scores.map(s => s.expectedTeamScore);
      scores.forEach((x, i) => assert.ok(Math.abs(x - models[model].expectedTeamPoints[i]) < 1e-10));
      assert.deepEqual(models[model].best, scores.flatMap((x, i) => x === Math.max(...scores) ? [i] : []));
    }
  }
});

test("equal-owner reweighting keeps within-owner deal weights and changes a unique best move", () => {
  const key = readResult("move-comparison.json");
  const items = readResult("move-pilot-positions.json").positions;
  const {observation: obs} = items.find(p => key.pilotIndex[p.id] === "D17-T03");
  const focal = obs.deck.find(c => face(c) === face(card("H", 14)) && !obs.hand.includes(c));
  const {moves, models, equalOwners: [owner]} = compareMoveModels(obs, [focal]);
  const grouped = Array.from({length: 4}, () => []);
  for (const deal of enumerateConsistentDeals(obs, "suit-pair")) {
    const scores = moves.map(first => {
      const hands = structuredClone(deal);
      let seat = obs.observer, trick = structuredClone(obs.history[0]), play = first, score = 0;
      while (true) {
        trick.push({seat, cards: play});
        hands[seat] = hands[seat].filter(c => !play.includes(c));
        if (trick.length === 4) {
          seat = winner(trick, obs.trump);
          if (seat % 2 === obs.observer % 2) score += points(trick.flatMap(p => p.cards));
          if (!hands[seat].length) return score;
          trick = [];
        } else seat = (seat + 1) % 4;
        play = chooseHeuristicPlay(legalMoves(hands[seat], trick, obs.trump), trick, obs.trump, seat);
      }
    });
    grouped[deal.findIndex(h => h.includes(focal))].push(scores);
  }
  assert.deepEqual(owner.dealsBySeat, grouped.map(g => g.length));
  assert.deepEqual(owner.dealsBySeat, [105, 105, 0, 210]);
  const possible = grouped.filter(g => g.length);
  moves.forEach((_, i) => {
    const expected = possible.reduce((s, g) => s + g.reduce((sum, row) => sum + row[i], 0) / g.length, 0) / possible.length;
    assert.ok(Math.abs(expected - owner.expectedTeamPoints[i]) < 1e-10);
  });
  assert.deepEqual(owner.best.map(i => moves[i].map(cardName)), [["3♠", "3♣"]]);
  assert.deepEqual(models["suit-pair"].best.map(i => moves[i].map(cardName)), [["3♠", "A♦"]]);
  assert.throws(() => compareMoveModels(obs, [obs.hand[0]]), /only unseen copy/);
  assert.throws(() => compareMoveModels(obs, [], {maxDeals: 1}), EnumerationLimitError);
});
