import { applyAction, botAction, points } from "../../lib/game/engine.ts";
import { partnershipBury } from "../lib/inference/partnership-bury.ts";
import { dealRound } from "./card-play-demo.mjs";

const [deals = 1000, firstSeed = 810003] = process.argv.slice(2).map(Number);
if (
  !Number.isSafeInteger(deals) ||
  deals < 1 ||
  !Number.isSafeInteger(firstSeed)
)
  throw Error("Expected a deal count and seed.");
console.log(
  "seed,old_win,new_win,old_attack_points,new_attack_points,old_levels,new_levels,old_buried_points,new_buried_points",
);
for (let i = 0; i < deals; i++) {
  const seed = (firstSeed + Math.imul(i, 0x9e3779b1)) >>> 0;
  const game = dealRound(seed, i % 4, 2 + (i % 13));
  const dealer = game.dealer,
    outcomes = [];
  for (const improved of [false, true]) {
    const g = structuredClone(game);
    const bury = improved
      ? { type: "bury", cards: partnershipBury(g.hands[dealer], g.trump) }
      : botAction(g, g.hands[dealer], dealer);
    applyAction(g, dealer, bury, 0);
    while (g.phase === "play")
      applyAction(g, g.turn, botAction(g, g.hands[g.turn], g.turn), 0);
    const won = Number(g.result.winner === dealer % 2);
    outcomes.push([
      won,
      g.result.points,
      (won ? 1 : -1) * g.result.advance,
      points(g.kitty),
    ]);
  }
  console.log(
    [seed, ...outcomes[0].flatMap((v, k) => [v, outcomes[1][k]])].join(","),
  );
}
