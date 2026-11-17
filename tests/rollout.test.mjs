import assert from "node:assert/strict";
import test from "node:test";
import {
  card,
  generateSmallScenario,
  seededRandom,
} from "../lib/inference/scenarios.ts";
import {
  evaluateRollout,
  evaluateSampledRollout,
} from "../lib/inference/rollout.ts";
import { rolloutPositions } from "../lib/inference/rollout-positions.ts";
import {
  enumerateConsistentDeals,
  sampleConsistentDeals,
  EnumerationLimitError,
  InconsistentObservationError,
} from "../lib/inference/exact.ts";
import { cardName } from "../lib/game/engine.ts";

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
