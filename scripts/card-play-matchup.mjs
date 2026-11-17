import { pathToFileURL } from "node:url";
import { applyAction, botAction } from "../lib/game/engine.ts";
import { observeCardPlay } from "../lib/inference/card-belief.ts";
import {
  cardPlayCandidates,
  searchCardPlay,
} from "../lib/inference/card-search.ts";
import { startRound } from "./card-play-demo.mjs";

export function pairedCardRounds(
  deckSeed,
  samples,
  maxAttempts,
  matchup = "v1-vs-heuristic",
) {
  if (!["v1-vs-heuristic", "win-first-vs-v1"].includes(matchup))
    throw Error("Unknown card-play matchup.");
  const headToHead = matchup === "win-first-vs-v1";
  const starting = startRound(deckSeed);
  const rounds = [];
  for (const team of [0, 1]) {
    const game = structuredClone(starting);
    let decisions = 0;
    let ply = 0;
    while (game.phase === "play") {
      let action;
      const onTestTeam = game.turn % 2 === team;
      if (onTestTeam || headToHead) {
        const obs = observeCardPlay(game);
        const { moves } = cardPlayCandidates(obs, 32);
        const cards =
          moves.length === 1
            ? moves[0]
            : searchCardPlay(obs, {
                samples,
                seed: 9871 + ply,
                maxAttempts,
                objective: headToHead && onTestTeam ? "wins" : "levels",
              }).choice;
        if (onTestTeam && moves.length > 1) decisions++;
        action = { type: "play", cards };
      } else action = botAction(game, game.hands[game.turn], game.turn);
      applyAction(game, game.turn, action, ++ply);
    }
    const won = game.result.winner === team;
    rounds.push({
      won,
      netLevels: (won ? 1 : -1) * game.result.advance,
      decisions,
    });
  }
  return rounds;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [deals = 8, samples = 8, firstSeed = 30000] = process.argv
    .slice(2)
    .map(Number);
  if (
    ![deals, samples, firstSeed].every(Number.isSafeInteger) ||
    deals < 1 ||
    samples < 1
  )
    throw Error(
      "Usage: npm run research:play-rounds -- [paired deals] [samples per decision] [first deck seed]",
    );
  let wins = 0,
    netLevels = 0,
    decisions = 0;
  for (let i = 0; i < deals; i++) {
    for (const round of pairedCardRounds(firstSeed + i, samples)) {
      wins += Number(round.won);
      netLevels += round.netLevels;
      decisions += round.decisions;
    }
  }
  console.log(
    `${deals} paired post-bury deals, ${samples} samples per decision, ${decisions} searched choices. Search team won ${wins}/${2 * deals} rounds, averaging ${(netLevels / (2 * deals)).toFixed(3)} net levels per round.`,
  );
}
