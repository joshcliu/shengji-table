import { cardName } from "../lib/game/engine.ts";
import { evaluateRollout } from "../lib/inference/rollout.ts";
import { rolloutPositions } from "../lib/inference/rollout-positions.ts";

const label = (cards) => cards.map(cardName).join(" ");
console.log(
  "Expected final partnership points over all suit-and-pair-consistent deals.",
);
console.log(
  "Fixed club trump, level 2. Each seat uses the heuristic after the candidate move.",
);
for (const { name, observation } of rolloutPositions) {
  const result = evaluateRollout(observation);
  console.log(
    `\n${name} (seat ${observation.observer}, hand: ${label(observation.hand)})`,
  );
  for (const trick of observation.history) {
    console.log(
      trick.map((p) => `Seat ${p.seat}: ${label(p.cards)}`).join(" | "),
    );
  }
  console.log(
    `${result.consistentDeals} hidden deals; ${result.alreadyCaptured} team points already won.`,
  );
  for (const { cards, expectedTeamScore } of result.scores)
    console.log(
      `  ${label(cards)}: ${expectedTeamScore.toFixed(2)}${cards === result.choice ? "  ← pick" : ""}`,
    );
}
