import test from "node:test";
import assert from "node:assert/strict";
import { face, validateFollow } from "../lib/game/engine.ts";
import {
  compareModelsExact,
  enumerateConsistentDeals,
  MODELS,
  scoreHiddenFaces,
} from "../lib/inference/exact.ts";
import { expectedHiddenFaceScores } from "../lib/inference/evaluation.ts";
import { pairEvidenceScenarios } from "../lib/inference/pair-scenarios.ts";
import { card } from "../lib/inference/scenarios.ts";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const key = (hands) =>
  JSON.stringify(hands.map((h) => [...h].sort((a, b) => a - b)));
const scenarios = pairEvidenceScenarios();

// Independent forward replay against the production engine, rather than the
// inference module's reverse-history implementation.
function legalForward(observation, currentHands) {
  const hands = currentHands.map((h) => [...h]);
  for (const trick of observation.history)
    for (const p of trick) hands[p.seat].push(...p.cards);
  try {
    for (const trick of observation.history)
      for (let i = 0; i < trick.length; i++) {
        const p = trick[i];
        if (i)
          validateFollow(
            hands[p.seat],
            p.cards,
            trick[0].cards,
            observation.trump,
          );
        hands[p.seat] = hands[p.seat].filter((c) => !p.cards.includes(c));
      }
    return true;
  } catch {
    return false;
  }
}

test("pair scenario supports match hand-counted cases, including negative controls", () => {
  const expected = {
    "matching-copies": [140, 140, 100],
    // Choose 2 of 10 cards for seat 1, then choose 4 of 8 for seat 2.
    // Full rules exclude exactly two pair hands: (45 - 2) * 70.
    "unplayed-pairs": [3150, 3150, 3010],
    // Each exclusion removes 4 deals, with 1 overlap: 20 - 4 - 4 + 1.
    "two-followers": [20, 20, 13],
    "void-and-pair": [20, 12, 9],
    "mixed-trump": [140, 140, 100],
    "no-trump-jokers": [140, 140, 100],
    "spent-copy": [140, 140, 120],
    "cross-trick-deduction": [12, 9, 3],
    "control-pair-followed": [3150, 3150, 3150],
    "control-single": [560, 560, 560],
    "control-partial-suit": [3150, 1960, 1960],
  };
  assert.equal(scenarios.filter((s) => s.group === "pair-evidence").length, 8);
  assert.equal(scenarios.filter((s) => s.group === "control").length, 3);
  for (const s of scenarios) {
    const r = compareModelsExact(s.observation);
    assert.deepEqual(
      MODELS.map((m) => r[m].consistentDeals),
      expected[s.id],
      s.id,
    );
    if (s.group === "pair-evidence")
      assert.ok(r["suit-pair"].consistentDeals < r.suit.consistentDeals, s.id);
    else {
      assert.deepEqual(r["suit-pair"].faceCounts, r.suit.faceCounts);
      assert.deepEqual(r["suit-pair"].cardOwnership, r.suit.cardOwnership);
    }
  }
});

test("every candidate in every designed scenario agrees with independent forward replay", () => {
  for (const s of scenarios) {
    assert.ok(legalForward(s.observation, s.truth), `${s.id}: illegal witness`);
    const baseline = [...enumerateConsistentDeals(s.observation, "frequency")];
    const oracle = new Set(
      baseline.filter((d) => legalForward(s.observation, d)).map(key),
    );
    const accepted = new Set(
      [...enumerateConsistentDeals(s.observation, "suit-pair")].map(key),
    );
    assert.deepEqual(accepted, oracle, s.id);
    assert.ok(accepted.has(key(s.truth)), `${s.id}: witness excluded`);
  }
});

test("expected Brier formulas equal explicit scoring over every legal deal", () => {
  for (const s of scenarios) {
    const r = compareModelsExact(s.observation);
    const deals = [...enumerateConsistentDeals(s.observation, "suit-pair")];
    for (const model of MODELS) {
      const expected = expectedHiddenFaceScores(
        s.observation,
        r[model],
        r["suit-pair"],
      );
      let presence = 0,
        count = 0;
      for (const truth of deals) {
        const score = scoreHiddenFaces(s.observation, r[model], truth);
        assert.equal(score.queries, expected.queries);
        presence += score.presenceBrier;
        count += score.countBrier;
      }
      close(expected.presenceBrier, presence / deals.length);
      close(expected.countBrier, count / deals.length);
    }
  }
});

test("pair exclusion permits single copies, and combined evidence can force ownership", () => {
  const r = compareModelsExact(
    scenarios.find((s) => s.id === "unplayed-pairs").observation,
  );
  const f = face(card("S", 6));
  close(r.suit.faceCounts[f][1][2], 1 / 45);
  assert.equal(r["suit-pair"].faceCounts[f][1][2], 0);
  close(r["suit-pair"].faceCounts[f][1][1], 16 / 43);
  const combined = compareModelsExact(
    scenarios.find((s) => s.id === "cross-trick-deduction").observation,
  );
  const c = card("S", 4, 1);
  close(combined.frequency.cardOwnership[c][2], 1 / 4);
  close(combined.suit.cardOwnership[c][2], 1 / 3);
  assert.equal(combined["suit-pair"].cardOwnership[c][2], 1);
});

test("seat rotation preserves all scenario supports and marginal predictions", () => {
  for (const s of scenarios) {
    const o = s.observation,
      r = compareModelsExact(o);
    for (let shift = 1; shift <= 3; shift++) {
      const handSizes = [0, 0, 0, 0];
      o.handSizes.forEach((n, seat) => {
        handSizes[(seat + shift) % 4] = n;
      });
      const rotated = {
        ...o,
        observer: (o.observer + shift) % 4,
        handSizes,
        history: o.history.map((t) =>
          t.map((p) => ({ ...p, seat: (p.seat + shift) % 4 })),
        ),
      };
      const result = compareModelsExact(rotated);
      for (const model of MODELS) {
        assert.equal(result[model].consistentDeals, r[model].consistentDeals);
        for (const [c, row] of Object.entries(r[model].cardOwnership))
          for (let seat = 0; seat < 4; seat++)
            close(
              row[seat],
              result[model].cardOwnership[c][(seat + shift) % 4],
            );
        for (const [f, rows] of Object.entries(r[model].faceCounts))
          for (let seat = 0; seat < 4; seat++)
            assert.deepEqual(
              rows[seat],
              result[model].faceCounts[f][(seat + shift) % 4],
            );
      }
    }
  }
});

test("full-rule expected loss improves strictly in targeted cases and ties suit-only in controls", () => {
  for (const s of scenarios) {
    const r = compareModelsExact(s.observation);
    const scores = Object.fromEntries(
      MODELS.map((m) => [
        m,
        expectedHiddenFaceScores(s.observation, r[m], r["suit-pair"]),
      ]),
    );
    for (const metric of ["presenceBrier", "countBrier"]) {
      assert.ok(
        scores["suit-pair"][metric] <= scores.frequency[metric] + 1e-12,
      );
      if (s.group === "pair-evidence")
        assert.ok(
          scores["suit-pair"][metric] < scores.suit[metric],
          `${s.id}: ${metric}`,
        );
      else close(scores["suit-pair"][metric], scores.suit[metric]);
    }
  }
});
