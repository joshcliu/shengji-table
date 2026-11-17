import { face } from "../lib/game/engine.ts";
import {
  compareModelsExact,
  MODELS,
  sampleConsistentDeals,
  scoreHiddenFaces,
} from "../lib/inference/exact.ts";
import {
  card,
  generateSmallScenario,
  referenceScenarios,
  seededRandom,
} from "../lib/inference/scenarios.ts";

// Entirely separate seeds from the reference cases, pair fixtures and human materials.
const largerDeck = ["S", "H", "D", "C"].flatMap((s) =>
  [3, 5, 10].flatMap((r) => [card(s, r), card(s, r, 1)]),
);
function sampled(o, model, seed) {
  const { deals, stats } = sampleConsistentDeals(
    o,
    model,
    1024,
    2000000,
    seededRandom(seed),
  );
  const faces = [...new Set(o.deck.map(face))];
  const faceCounts = Object.fromEntries(
    faces.map((f) => [f, Array.from({ length: 4 }, () => [0, 0, 0])]),
  );
  for (const hands of deals)
    for (const [seat, hand] of hands.entries()) {
      const counts = Array(54).fill(0);
      for (const c of hand) counts[face(c)]++;
      for (const f of faces) faceCounts[f][seat][counts[f]]++;
    }
  for (const seats of Object.values(faceCounts))
    for (const probs of seats)
      for (let k = 0; k < 3; k++) probs[k] /= stats.accepted;
  return { faceCounts, ...stats };
}
function disagreement(o, models) {
  const known = new Set([
    ...o.hand,
    ...o.history.flatMap((t) => t.flatMap((p) => p.cards)),
  ]);
  const faces = new Set(o.deck.filter((c) => !known.has(c)).map(face));
  let suitShift = 0,
    pairShift = 0;
  for (const f of faces)
    for (let s = 0; s < 4; s++)
      if (s !== o.observer) {
        const [a, b, c] = MODELS.map((m) => models[m].faceCounts[f][s][0]);
        suitShift = Math.max(suitShift, Math.abs(b - a));
        pairShift = Math.max(pairShift, Math.abs(c - b));
      }
  return { suitShift, pairShift };
}
const batches = {};
for (const [label, n] of [
  ["exact", 96],
  ["largerSampled", 24],
]) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const large = label === "largerSampled",
      seed = Math.imul((large ? 510000 : 410000) + i, 2654435761) >>> 0;
    const { observation: o, truth } = generateSmallScenario(
      seed,
      large ? 2 + (i % 3) : 4 + (i % 5),
      i % 4,
      i % 2 ? "pairs-first" : "uniform",
      undefined,
      large ? largerDeck : undefined,
    );
    const models = large
      ? Object.fromEntries(
          MODELS.map((m, j) => [m, sampled(o, m, seed + j + 1)]),
        )
      : compareModelsExact(o);
    const scores = Object.fromEntries(
      MODELS.map((m) => [
        m,
        {
          ...scoreHiddenFaces(o, models[m], truth),
          ...(large
            ? { accepted: models[m].accepted, attempts: models[m].attempts }
            : {}),
        },
      ]),
    );
    rows.push({
      seed,
      observer: o.observer,
      publicPlays: o.history.flat().length,
      leadPolicy: i % 2 ? "pairs-first" : "uniform",
      scores,
      ...(large ? {} : disagreement(o, models)),
    });
  }
  const queries = rows.reduce((s, r) => s + r.scores.frequency.queries, 0);
  const summary = Object.fromEntries(
    MODELS.map((m) => [
      m,
      Object.fromEntries(
        ["presenceBrier", "countBrier"].map((metric) => [
          metric,
          rows.reduce(
            (s, r) => s + (r.scores[m][metric] ?? 0) * r.scores[m].queries,
            0,
          ) / queries,
        ]),
      ),
    ]),
  );
  batches[label] = { histories: n, queries, summary, rows };
}
const sampleValidation = referenceScenarios().map(
  ({ name, observation: o }, i) => {
    const exact = compareModelsExact(o);
    const comparisons = MODELS.map((m, j) => {
      const approx = sampled(o, m, 600000 + i * 3 + j);
      const errors = Object.entries(exact[m].faceCounts).flatMap(([f, seats]) =>
        seats.flatMap((row, s) =>
          row.map((p, k) => Math.abs(p - approx.faceCounts[f][s][k])),
        ),
      );
      return [
        m,
        { accepted: approx.accepted, maxAbsError: Math.max(...errors) },
      ];
    });
    return { name, models: Object.fromEntries(comparisons) };
  },
);
console.log(JSON.stringify({ ...batches, sampleValidation }, null, 2));
