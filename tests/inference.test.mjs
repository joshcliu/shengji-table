import test from "node:test";
import assert from "node:assert/strict";
import { face, validateFollow, winner } from "../lib/game/engine.ts";
import {
  MODELS,
  compareModelsExact,
  inferExact,
  enumerateConsistentDeals,
  scoreHiddenFaces,
  InconsistentObservationError,
  EnumerationLimitError,
} from "../lib/inference/exact.ts";
import {
  card,
  referenceScenarios,
  generateSmallScenario,
  smallLegalPlays,
} from "../lib/inference/scenarios.ts";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const key = (hands) =>
  JSON.stringify(hands.map((h) => [...h].sort((a, b) => a - b)));
const trump = { suit: "C", rank: 2 };

// Independent enumeration oracle: permute every unseen card, slice into hands,
// and deduplicate permutations within each hand. Used only on <=7 unseen cards.
function permutationDeals(o) {
  const known = new Set([
    ...o.hand,
    ...o.history.flatMap((t) => t.flatMap((p) => p.cards)),
  ]);
  const unseen = o.deck.filter((c) => !known.has(c));
  const seats = [0, 1, 2, 3].filter((s) => s !== o.observer);
  const out = new Set();
  function permute(prefix, rest) {
    if (rest.length) {
      for (let i = 0; i < rest.length; i++)
        permute(
          [...prefix, rest[i]],
          rest.filter((_, j) => j !== i),
        );
      return;
    }
    const hands = Array.from({ length: 4 }, () => []);
    hands[o.observer] = [...o.hand];
    let offset = 0;
    for (const seat of seats) {
      hands[seat] = prefix.slice(offset, offset + o.handSizes[seat]);
      offset += o.handSizes[seat];
    }
    out.add(key(hands));
  }
  permute([], unseen);
  return out;
}

// A forward replay through the existing game validator checks the reverse-time
// inference filter against a separate implementation and chronology.
function legalForward(o, current) {
  const hands = current.map((h) => [...h]);
  for (const trick of o.history)
    for (const p of trick) hands[p.seat].push(...p.cards);
  try {
    for (const trick of o.history)
      for (let i = 0; i < trick.length; i++) {
        const p = trick[i];
        if (i) validateFollow(hands[p.seat], p.cards, trick[0].cards, o.trump);
        hands[p.seat] = hands[p.seat].filter((c) => !p.cards.includes(c));
      }
    return true;
  } catch {
    return false;
  }
}

test("reference cases have analytically known support sizes and probabilities", () => {
  const expected = [
    [6, 6, 6],
    [30, 24, 24],
    [140, 140, 100],
  ];
  referenceScenarios().forEach((scenario, i) => {
    const r = compareModelsExact(scenario.observation);
    assert.deepEqual(
      MODELS.map((m) => r[m].consistentDeals),
      expected[i],
    );
    for (const m of MODELS) assert.equal(r[m].candidateDeals, expected[i][0]);
  });
  const [, voidCase, pairCase] = referenceScenarios();
  const v = compareModelsExact(voidCase.observation);
  close(v.frequency.cardOwnership[card("S", 4)][1], 1 / 5);
  close(v.frequency.cardOwnership[card("S", 4)][2], 2 / 5);
  assert.equal(v.suit.cardOwnership[card("S", 4)][1], 0);
  const p = compareModelsExact(pairCase.observation);
  close(p.suit.cardOwnership[card("S", 4, 1)][1], 1 / 7);
  assert.equal(p["suit-pair"].cardOwnership[card("S", 4, 1)][1], 0);
  assert.equal(p["suit-pair"].cardOwnership[card("S", 5, 1)][1], 0);
});

test("enumerator agrees with independent permutation oracle and returns independent deals", () => {
  for (const { observation: o } of referenceScenarios()) {
    const deals = [...enumerateConsistentDeals(o, "frequency")];
    assert.deepEqual(new Set(deals.map(key)), permutationDeals(o));
    assert.equal(new Set(deals.map(key)).size, deals.length);
    const second = structuredClone(deals[1]);
    deals[0][0].push(100);
    assert.deepEqual(deals[1], second);
  }
});

test("uniform physical deals correctly weight duplicate faces and retain joint pair probabilities", () => {
  const o = {
    deck: [
      card("C", 3),
      card("C", 4),
      ...["S", "H", "D"].flatMap((s) => [card(s, 3), card(s, 3, 1)]),
    ],
    trump,
    observer: 0,
    hand: [card("C", 3), card("C", 4)],
    handSizes: [2, 2, 2, 2],
    history: [],
  };
  const r = inferExact(o, "frequency");
  assert.equal(r.consistentDeals, 90);
  const distribution = r.faceCounts[face(card("S", 3))][1];
  [6 / 15, 8 / 15, 1 / 15].forEach((p, i) => close(distribution[i], p));
  // P(both copies) differs from multiplying their ownership marginals (1/9).
  close(r.cardOwnership[card("S", 3)][1], 1 / 3);
  assert.notEqual(distribution[2], 1 / 9);
});

test("partial suit following also rules out additional led-suit cards", () => {
  const o = {
    deck: [
      card("S", 3),
      card("S", 3, 1),
      card("C", 3),
      card("S", 4),
      card("H", 3),
      card("S", 5),
      card("H", 4),
      card("H", 5),
      card("D", 3),
      card("D", 4),
      card("D", 5),
      card("C", 4),
    ],
    trump,
    observer: 0,
    hand: [card("C", 3)],
    handSizes: [1, 1, 3, 3],
    history: [
      [
        { seat: 0, cards: [card("S", 3), card("S", 3, 1)] },
        { seat: 1, cards: [card("S", 4), card("H", 3)] },
      ],
    ],
  };
  const r = compareModelsExact(o);
  assert.equal(r.suit.cardOwnership[card("S", 5)][1], 0);
  close(r.frequency.cardOwnership[card("S", 5)][1], 1 / 7);
});

test("level cards, declared suit, and jokers all belong to the effective trump suit", () => {
  const hiddenTrumps = [card("S", 2, 1), card("H", 2), card("C", 3), 104, 106];
  const o = {
    deck: [
      card("S", 2),
      card("H", 3),
      card("C", 4),
      card("D", 4),
      ...hiddenTrumps,
      card("H", 4),
      card("H", 5),
      card("D", 3),
    ],
    trump,
    observer: 0,
    hand: [card("C", 4), card("D", 4)],
    handSizes: [2, 2, 3, 3],
    history: [
      [
        { seat: 0, cards: [card("S", 2)] },
        { seat: 1, cards: [card("H", 3)] },
      ],
    ],
  };
  const r = compareModelsExact(o);
  assert.equal(r.frequency.consistentDeals, 560);
  assert.equal(r.suit.consistentDeals, 60);
  for (const c of hiddenTrumps) assert.equal(r.suit.cardOwnership[c][1], 0);
});

test("equal-strength off-suit level cards are different faces, not a pair", () => {
  const original = referenceScenarios()[2].observation;
  const mapping = new Map([
    [card("S", 3), card("C", 3)],
    [card("S", 3, 1), card("C", 3, 1)],
    [card("C", 3), card("D", 6)],
    [card("S", 4), card("S", 2)],
    [card("S", 4, 1), card("S", 2, 1)],
    [card("S", 5), card("H", 2)],
    [card("S", 5, 1), card("H", 2, 1)],
  ]);
  const replace = (cards) => cards.map((c) => mapping.get(c) ?? c);
  const o = {
    ...original,
    deck: replace(original.deck),
    hand: replace(original.hand),
    history: original.history.map((t) =>
      t.map((p) => ({ seat: p.seat, cards: replace(p.cards) })),
    ),
  };
  const r = compareModelsExact(o);
  assert.equal(r.suit.consistentDeals, 140);
  assert.equal(r["suit-pair"].consistentDeals, 100);
});

test("later public plays are restored when checking an earlier void", () => {
  const history = [
    [
      { seat: 0, cards: [card("S", 3)] },
      { seat: 1, cards: [card("H", 3)] },
      { seat: 2, cards: [card("D", 3)] },
      { seat: 3, cards: [card("C", 3)] },
    ],
    [
      { seat: 3, cards: [card("D", 4)] },
      { seat: 0, cards: [card("H", 4)] },
      { seat: 1, cards: [card("S", 4)] },
    ],
  ];
  const o = {
    deck: [...history.flatMap((t) => t.flatMap((p) => p.cards)), card("H", 5)],
    trump,
    observer: 0,
    hand: [],
    handSizes: [0, 0, 1, 0],
    history,
  };
  assert.equal(inferExact(o, "frequency").consistentDeals, 1);
  assert.throws(() => inferExact(o, "suit"), InconsistentObservationError);
});

test("later public matching copy invalidates an earlier broken pair follow", () => {
  const history = [
    [
      { seat: 0, cards: [card("S", 3), card("S", 3, 1)] },
      { seat: 1, cards: [card("S", 4), card("S", 5)] },
      { seat: 2, cards: [card("D", 3), card("D", 4)] },
      { seat: 3, cards: [card("H", 3), card("H", 4)] },
    ],
    [
      { seat: 0, cards: [card("C", 3)] },
      { seat: 1, cards: [card("S", 4, 1)] },
    ],
  ];
  const o = {
    deck: [
      ...history.flatMap((t) => t.flatMap((p) => p.cards)),
      card("D", 5),
      card("C", 4),
    ],
    trump,
    observer: 0,
    hand: [],
    handSizes: [0, 0, 1, 1],
    history,
  };
  assert.equal(inferExact(o, "suit").consistentDeals, 2);
  assert.throws(() => inferExact(o, "suit-pair"), InconsistentObservationError);
  assert.deepEqual([...enumerateConsistentDeals(o, "suit-pair")], []);
});

test("a matching copy played before the pair lead is no longer an obligation", () => {
  const history = [
    [
      { seat: 1, cards: [card("S", 7)] },
      { seat: 2, cards: [card("H", 3)] },
      { seat: 3, cards: [card("D", 3)] },
      { seat: 0, cards: [card("S", 4, 1)] },
    ],
    [
      { seat: 1, cards: [card("S", 5), card("S", 5, 1)] },
      { seat: 2, cards: [card("H", 4), card("D", 4)] },
      { seat: 3, cards: [card("H", 5), card("D", 5)] },
      { seat: 0, cards: [card("S", 4), card("S", 6)] },
    ],
  ];
  const remaining = [card("C", 3), card("H", 6), card("C", 4), card("C", 5)];
  const o = {
    deck: [...history.flatMap((t) => t.flatMap((p) => p.cards)), ...remaining],
    trump,
    observer: 0,
    hand: [remaining[0]],
    handSizes: [1, 1, 1, 1],
    history,
  };
  assert.equal(inferExact(o, "suit-pair").consistentDeals, 6);
});

test("generated tiny histories agree with engine replay for every candidate deal", () => {
  for (let seed = 966; seed < 990; seed++) {
    const i = seed - 966;
    const { observation: o, truth } = generateSmallScenario(
      seed,
      4 + (i % 3),
      i % 4,
      i < 12 ? "uniform" : "pairs-first",
    );
    assert.ok(legalForward(o, truth));
    const baseline = [...enumerateConsistentDeals(o, "frequency")];
    const expected = new Set(
      baseline.filter((d) => legalForward(o, d)).map(key),
    );
    const actual = [...enumerateConsistentDeals(o, "suit-pair")];
    assert.deepEqual(new Set(actual.map(key)), expected);
    assert.ok(expected.has(key(truth)), `True deal rejected for seed ${seed}`);
    const r = compareModelsExact(o);
    assert.equal(r["suit-pair"].consistentDeals, expected.size);
    assert.ok(
      r["suit-pair"].consistentDeals <= r.suit.consistentDeals &&
        r.suit.consistentDeals <= baseline.length,
    );
    for (const m of MODELS) {
      for (const row of Object.values(r[m].cardOwnership))
        close(
          row.reduce((a, b) => a + b, 0),
          1,
        );
      for (let seat = 0; seat < 4; seat++)
        close(
          Object.values(r[m].cardOwnership).reduce(
            (sum, row) => sum + row[seat],
            0,
          ),
          o.handSizes[seat],
        );
      for (const rows of Object.values(r[m].faceCounts))
        for (const row of rows)
          close(
            row.reduce((a, b) => a + b, 0),
            1,
          );
      const score = scoreHiddenFaces(o, r[m], truth);
      assert.ok(score.presenceBrier >= 0 && score.presenceBrier <= 1);
      assert.ok(score.countBrier >= 0 && score.countBrier <= 2);
    }
  }
});

test("generated scenarios are deterministic, support empty/full history, and expose no truth in observations", () => {
  assert.deepEqual(generateSmallScenario(966), generateSmallScenario(966));
  const s = generateSmallScenario(966, 0);
  assert.deepEqual(Object.keys(s.observation).sort(), [
    "deck",
    "hand",
    "handSizes",
    "history",
    "observer",
    "trump",
  ]);
  const before = structuredClone(s.observation);
  const result = inferExact(s.observation, "frequency");
  assert.equal(result.consistentDeals, 34650);
  assert.deepEqual(s.observation, before);
  const completed = generateSmallScenario(966, 16);
  assert.deepEqual(completed.observation.handSizes, [0, 0, 0, 0]);
  const p = inferExact(completed.observation, "suit-pair");
  assert.equal(p.consistentDeals, 1);
  assert.deepEqual(
    scoreHiddenFaces(completed.observation, p, completed.truth),
    { queries: 0, presenceBrier: null, countBrier: null },
  );
});

test("Brier scoring has a hand-computed reference and rejects invalid truth", () => {
  const { observation: o, truth } = referenceScenarios()[0];
  const r = inferExact(o, "frequency");
  const scores = scoreHiddenFaces(o, r, truth);
  assert.equal(scores.queries, 9);
  close(scores.presenceBrier, 2 / 9);
  close(scores.countBrier, 4 / 9);
  assert.throws(
    () => scoreHiddenFaces(o, r, [truth[0], truth[1], truth[1], truth[3]]),
    /partition/,
  );
});

test("invalid observations fail explicitly instead of producing a plausible posterior", () => {
  const o = referenceScenarios()[2].observation;
  assert.throws(
    () => inferExact({ ...o, deck: [...o.deck, o.deck[0]] }, "frequency"),
    /unique/,
  );
  assert.throws(
    () => inferExact({ ...o, hand: [o.history[0][0].cards[0]] }, "frequency"),
    /only once/,
  );
  assert.throws(
    () => inferExact({ ...o, handSizes: [1, 1, 3, 2] }, "frequency"),
    /balanced|Deck size/,
  );
  assert.throws(
    () => inferExact({ ...o, observer: 4 }, "frequency"),
    /Observer/,
  );
  assert.throws(
    () => inferExact({ ...o, trump: { suit: "C", rank: 15 } }, "frequency"),
    /trump/,
  );
  assert.throws(() => inferExact(o, "llm"), /Unknown/);
  assert.throws(() => inferExact(o, "frequency", { maxDeals: 0 }), /maxDeals/);
  const badOrder = structuredClone(o);
  badOrder.history[0][1].seat = 3;
  assert.throws(() => inferExact(badOrder, "frequency"), /play order/);
  const badLead = structuredClone(o);
  badLead.history[0][0].cards[1] = card("C", 3);
  assert.throws(() => inferExact(badLead, "frequency"), /identical-pair/);
  const brokenHistory = generateSmallScenario(966, 6).observation;
  brokenHistory.history[1][0].seat =
    (winner(brokenHistory.history[0], trump) + 1) % 4;
  assert.throws(() => inferExact(brokenHistory, "frequency"), /winner/);
});

test("enumeration cap is checked before traversal and never silently truncates", () => {
  const o = referenceScenarios()[2].observation;
  assert.throws(
    () => compareModelsExact(o, { maxDeals: 139 }),
    EnumerationLimitError,
  );
  assert.equal(
    compareModelsExact(o, { maxDeals: 140 }).frequency.consistentDeals,
    140,
  );
  const large = {
    deck: Array.from({ length: 108 }, (_, i) => i),
    trump,
    observer: 0,
    hand: Array.from({ length: 27 }, (_, i) => i),
    handSizes: [27, 27, 27, 27],
    history: [],
  };
  assert.throws(() => inferExact(large, "frequency"), EnumerationLimitError);
});

test("tiny action enumeration includes every legal pair response", () => {
  const hand = [card("S", 4), card("S", 5), card("S", 6), card("H", 3)];
  const trick = [{ seat: 0, cards: [card("S", 3), card("S", 3, 1)] }];
  assert.equal(smallLegalPlays(hand, trick, trump).length, 3);
});
