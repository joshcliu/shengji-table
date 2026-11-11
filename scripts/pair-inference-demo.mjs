import { compareModelsExact, MODELS } from "../lib/inference/exact.ts";
import { expectedHiddenFaceScores } from "../lib/inference/evaluation.ts";
import { pairEvidenceScenarios } from "../lib/inference/pair-scenarios.ts";

const results = pairEvidenceScenarios().map((scenario) => {
  // The legal witness in scenario.truth never enters inference or scoring here.
  const posteriors = compareModelsExact(scenario.observation);
  const reference = posteriors["suit-pair"];
  return {
    id: scenario.id,
    name: scenario.name,
    group: scenario.group,
    explanation: scenario.explanation,
    observation: scenario.observation,
    pairDealsRemoved:
      posteriors.suit.consistentDeals - reference.consistentDeals,
    pairFractionRemoved:
      1 - reference.consistentDeals / posteriors.suit.consistentDeals,
    models: Object.fromEntries(
      MODELS.map((model) => [
        model,
        {
          consistentDeals: posteriors[model].consistentDeals,
          ...expectedHiddenFaceScores(
            scenario.observation,
            posteriors[model],
            reference,
          ),
        },
      ]),
    ),
    focus: scenario.focus.map((query) => ({
      ...query,
      probabilities: Object.fromEntries(
        MODELS.map((model) => {
          const probabilities =
            posteriors[model].faceCounts[query.face][query.seat];
          return [
            model,
            query.event === "pair"
              ? probabilities[2]
              : probabilities[1] + probabilities[2],
          ];
        }),
      ),
    })),
  };
});
const summary = Object.fromEntries(
  ["pair-evidence", "control"].map((group) => {
    const cases = results.filter((r) => r.group === group);
    return [
      group,
      Object.fromEntries(
        MODELS.map((model) => {
          const queries = cases.reduce(
            (sum, r) => sum + r.models[model].queries,
            0,
          );
          return [
            model,
            {
              scenarios: cases.length,
              queries,
              expectedPresenceBrier:
                cases.reduce(
                  (sum, r) =>
                    sum +
                    (r.models[model].presenceBrier ?? 0) *
                      r.models[model].queries,
                  0,
                ) / queries,
              expectedCountBrier:
                cases.reduce(
                  (sum, r) =>
                    sum +
                    (r.models[model].countBrier ?? 0) * r.models[model].queries,
                  0,
                ) / queries,
            },
          ];
        }),
      ),
    ];
  }),
);
const report = {
  profile: "fixed-trump-singles-pairs-no-bottom-v1",
  evaluation:
    "Exact expectation over uniformly weighted full-rule-consistent physical deals; query-weighted across cases. This reference assumption favors the full-rule model by construction and is not a human or gameplay result.",
  results,
  summary,
};
if (process.argv.includes("--json"))
  console.log(JSON.stringify(report, null, 2));
else {
  console.log(
    "Pair-evidence scenarios: surviving exact deals (controls reported separately)",
  );
  console.table(
    results
      .filter((r) => r.group === "pair-evidence")
      .map((r) => ({
        scenario: r.id,
        ...Object.fromEntries(
          MODELS.map((m) => [m, r.models[m].consistentDeals]),
        ),
        "removed beyond suit": `${(r.pairFractionRemoved * 100).toFixed(1)}%`,
      })),
  );
  console.log(
    "Expected Brier error across every full-rule-consistent deal (lower is better)",
  );
  console.table(summary["pair-evidence"]);
  console.log("Selected probability queries");
  console.table(
    results
      .filter((r) => r.group === "pair-evidence")
      .flatMap((r) =>
        r.focus.map((q) => ({
          scenario: r.id,
          query: q.label,
          ...q.probabilities,
        })),
      ),
  );
  console.log("Negative controls");
  console.table(
    results
      .filter((r) => r.group === "control")
      .map((r) => ({
        scenario: r.id,
        ...Object.fromEntries(
          MODELS.map((m) => [m, r.models[m].consistentDeals]),
        ),
      })),
  );
  console.log(report.evaluation);
}
