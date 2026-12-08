import { pathToFileURL } from "node:url";
import { applyAction, botAction } from "../../lib/game/engine.ts";
import { observeCardPlay } from "../../lib/inference/card-belief.ts";
import {
  cardPlayCandidates,
  searchCardPlay,
} from "../../lib/inference/card-search.ts";
import { tableBotAction } from "../lib/game/room.ts";
import { dealRound, startRound } from "./card-play-demo.mjs";

export const CARD_MATCHUPS = [
  "v1-vs-heuristic",
  "win-first-vs-v1",
  "partner-vs-v1",
  "partner-vs-heuristic",
  "mixed-partner-vs-v1",
  "mixed-informed-partner-vs-v1",
  "v2-vs-v1",
  "v2-vs-heuristic",
];

export function pairedCardRounds(
  deckSeed,
  samples,
  maxAttempts,
  matchup = "v1-vs-heuristic",
) {
  if (!CARD_MATCHUPS.includes(matchup))
    throw Error("Unknown card-play matchup.");
  const headToHead = matchup.endsWith("-vs-v1");
  const improved = matchup.includes("partner");
  const fullTable = matchup.startsWith("v2-");
  if (fullTable && samples !== 64)
    throw Error(
      "Use the deployed 64-sample budget for a full-table comparison.",
    );
  const dealer = deckSeed % 4;
  const level = 2 + (deckSeed % 13);
  let starting;
  if (fullTable) starting = dealRound(deckSeed, dealer, level);
  else if (improved) starting = startRound(deckSeed, dealer, level);
  else starting = startRound(deckSeed);
  const rounds = [];
  for (const team of [0, 1]) {
    const game = structuredClone(starting);
    const opposition = matchup.endsWith("heuristic") ? "heuristic" : "v1";
    const style = (seat) => (seat % 2 === team ? "v2" : opposition);
    const opposingSeats = team === 0 ? 0b1010 : 0b0101;
    if (fullTable)
      applyAction(game, game.turn, tableBotAction(game, style(game.turn)), 0);
    let decisions = 0;
    let ply = 0;
    while (game.phase === "play") {
      let action;
      const onTestTeam = game.turn % 2 === team;
      // In the mixed lineup, one fixed heuristic partner plays on each side.
      // The seat swap tests both search agents as dealer-side and attacking players.
      if (fullTable) {
        action = tableBotAction(
          game,
          style(game.turn),
          opposition === "heuristic" ? opposingSeats : 0,
        );
        if (
          onTestTeam &&
          cardPlayCandidates(observeCardPlay(game), 32, true).moves.length > 1
        )
          decisions++;
      } else if (
        (onTestTeam || headToHead) &&
        (!matchup.startsWith("mixed-") || game.turn < 2)
      ) {
        const obs = observeCardPlay(game);
        const { moves } = cardPlayCandidates(obs, 32);
        const cards =
          moves.length === 1
            ? moves[0]
            : searchCardPlay(obs, {
                samples,
                seed: 9871 + ply,
                maxAttempts,
                objective:
                  matchup === "win-first-vs-v1" && onTestTeam
                    ? "wins"
                    : "levels",
                knownHeuristics:
                  matchup === "mixed-informed-partner-vs-v1" ? 0b1100 : 0,
                policy: improved && onTestTeam ? "partnership" : "v1",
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
