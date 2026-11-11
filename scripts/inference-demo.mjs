import {
  compareModelsExact,
  MODELS,
  scoreHiddenFaces,
} from "../lib/inference/exact.ts";
import {
  referenceScenarios,
  generateSmallScenario,
} from "../lib/inference/scenarios.ts";

const scenarios = [
  ...referenceScenarios(),
  ...Array.from({ length: 24 }, (_, i) =>
    generateSmallScenario(
      966 + i,
      4 + (i % 3),
      i % 4,
      i < 12 ? "uniform" : "pairs-first",
    ),
  ),
];
const results = scenarios.map((scenario) => {
  // Only the observation enters inference; truth is used afterwards to score.
  const posteriors = compareModelsExact(scenario.observation);
  return {
    name: scenario.name,
    candidateDeals: posteriors.frequency.candidateDeals,
    models: Object.fromEntries(
      MODELS.map((model) => [
        model,
        {
          consistentDeals: posteriors[model].consistentDeals,
          ...scoreHiddenFaces(
            scenario.observation,
            posteriors[model],
            scenario.truth,
          ),
        },
      ]),
    ),
  };
});
const synthetic = results.slice(3);
const summary = Object.fromEntries(
  MODELS.map((model) => {
    const queries = synthetic.reduce(
      (sum, r) => sum + r.models[model].queries,
      0,
    );
    return [
      model,
      {
        scenarios: synthetic.length,
        queries,
        presenceBrier:
          synthetic.reduce(
            (sum, r) =>
              sum +
              (r.models[model].presenceBrier ?? 0) * r.models[model].queries,
            0,
          ) / queries,
        countBrier:
          synthetic.reduce(
            (sum, r) =>
              sum + (r.models[model].countBrier ?? 0) * r.models[model].queries,
            0,
          ) / queries,
      },
    ];
  }),
);
if (process.argv.includes("--json"))
  console.log(
    JSON.stringify(
      { profile: "fixed-trump-singles-pairs-no-bottom-v1", results, summary },
      null,
      2,
    ),
  );
else {
  console.log("Exact hidden-hand inference: hand-checkable reference cases");
  console.table(
    results
      .slice(0, 3)
      .map((r) => ({
        scenario: r.name,
        ...Object.fromEntries(
          MODELS.map((m) => [m, r.models[m].consistentDeals]),
        ),
      })),
  );
  console.log(
    "24 seeded tiny-hand scenarios (12 uniform / 12 pairs-first); query-weighted Brier scores (lower is better)",
  );
  console.table(summary);
  console.log(
    "These are synthetic correctness/smoke checks, not a human-study result. Models ignore action-choice likelihoods.",
  );
}
