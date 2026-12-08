import { winner } from "../../lib/game/engine.ts";
import { generateSmallScenario } from "../../lib/inference/scenarios.ts";
import { rolloutPositions } from "../../lib/inference/rollout-positions.ts";
import {
  evaluateRollout,
  evaluateSampledRollout,
} from "../../lib/inference/rollout.ts";

// Deterministic evaluation corpus: 3 fixtures plus 24 generated decisions with a
// real choice (exclude forced moves and ties between every option).
const positions = rolloutPositions.map(({ observation }) => observation);
for (let seed = 31000; positions.length < 27 && seed < 32000; seed++) {
  const plays = 4 + (seed % 4),
    policy = seed % 2 ? "uniform" : "pairs-first";
  const make = (seat) =>
    generateSmallScenario(seed, plays, seat, policy).observation;
  const ob = make(0);
  if (ob.handSizes.every((n) => n === 0)) continue;
  const last = ob.history.at(-1);
  const actor =
    last.length === 4 ? winner(last, ob.trump) : (last.at(-1).seat + 1) % 4;
  const pos = actor === 0 ? ob : make(actor);
  const { scores } = evaluateRollout(pos);
  if (new Set(scores.map((s) => s.expectedTeamScore)).size > 1)
    positions.push(pos);
}
const exact = positions.map((pos) => evaluateRollout(pos));
console.log(
  `${positions.length} nontrivial small-hand positions; ties for best count as agreement. Each budget uses 8 seeds per position.`,
);
for (const samples of [16, 64, 256]) {
  let trials = 0,
    agree = 0,
    regret = 0,
    error = 0,
    actions = 0,
    accepted = 0,
    attempts = 0;
  for (const [i, pos] of positions.entries()) {
    const oracle = exact[i].scores;
    const best = Math.max(...oracle.map((row) => row.expectedTeamScore));
    for (let rep = 0; rep < 8; rep++) {
      const result = evaluateSampledRollout(pos, {
        samples,
        seed: (3109 + i * 4099 + rep * 104729) >>> 0,
      });
      accepted += samples;
      attempts += result.attempts;
      const idx = result.scores.findIndex((s) => s.cards === result.choice);
      const loss = best - oracle[idx].expectedTeamScore;
      agree += Number(loss === 0);
      regret += loss;
      trials++;
      for (const [j, row] of result.scores.entries()) {
        error += Math.abs(row.expectedTeamScore - oracle[j].expectedTeamScore);
        actions++;
      }
    }
  }
  console.log(
    `${samples} deals/move: agreement ${agree}/${trials}, mean regret ${(regret / trials).toFixed(3)} team points, mean absolute score error ${(error / actions).toFixed(3)}, accepted ${((100 * accepted) / attempts).toFixed(1)}% of proposals.`,
  );
}
