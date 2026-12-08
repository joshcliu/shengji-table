import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  advanceDeal,
  applyAction,
  botAction,
  cardName,
  newGame,
  shuffledDeck,
  RULES_VERSION,
} from "../../lib/game/engine.ts";
import { seededRandom } from "../../lib/inference/scenarios.ts";
import { observeCardPlay } from "../../lib/inference/card-belief.ts";
import { searchCardPlay } from "../../lib/inference/card-search.ts";

export function dealRound(seed, dealer = 0, level = 2) {
  const game = newGame(
    shuffledDeck(seededRandom(seed)),
    dealer,
    [level, level],
    level === 2 ? 1 : 2,
    0,
  );
  for (
    let now = 1000;
    game.phase === "dealing" || game.phase === "calling";
    now += 1000
  ) {
    advanceDeal(game, now);
    if (game.phase === "bury" || now < game.deal.botCheckAt) continue;
    game.deal.botCheckAt = now + 1000;
    for (let offset = 0; offset < 4; offset++) {
      const seat = (game.dealer + offset) % 4;
      const action = botAction(game, game.hands[seat], seat);
      if (action.type === "bid") {
        applyAction(game, seat, action, now);
        break;
      }
    }
  }
  return game;
}

export function startRound(seed, dealer = 0, level = 2) {
  const game = dealRound(seed, dealer, level);
  applyAction(
    game,
    game.turn,
    botAction(game, game.hands[game.turn], game.turn),
    game.nextAt,
  );
  return game;
}
export function seededPosition(seed, plays) {
  const game = startRound(seed);
  for (let i = 0; i < plays && game.phase === "play"; i++)
    applyAction(
      game,
      game.turn,
      botAction(game, game.hands[game.turn], game.turn),
      game.nextAt,
    );
  return game;
}

export function replayPosition(replay, plays) {
  const archived = replay.game;
  if (
    replay.format !== "shengji-table-replay" ||
    archived?.rulesVersion !== RULES_VERSION ||
    !archived.result
  )
    throw Error("Expected a completed replay using the current table rules.");
  const bury = archived.events.findIndex((e) => e.type === "bury");
  if (bury < 0) throw Error("No bury event in replay.");
  const game = structuredClone(archived);
  game.levels[archived.result.winner] -= archived.result.advance;
  game.phase = "bury";
  game.turn = game.dealer;
  game.result = null;
  game.hands = structuredClone(game.initialHands);
  game.hands[game.dealer].push(...game.originalKitty);
  game.kitty = [...game.originalKitty];
  game.tricks = [];
  game.trick = [];
  game.points = [0, 0];
  game.events = game.events.slice(0, bury);
  const buryEvent = archived.events[bury];
  applyAction(
    game,
    game.turn,
    { type: "bury", cards: buryEvent.cards },
    buryEvent.at,
  );
  let count = 0,
    attempted;
  for (const e of archived.events.slice(bury + 1)) {
    if (count === plays) break;
    if (e.type === "failed-throw") attempted = e.cards;
    if (e.type === "play") {
      applyAction(
        game,
        e.seat,
        { type: "play", cards: attempted ?? e.cards },
        e.at,
      );
      count++;
      attempted = undefined;
    }
  }
  return game;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [source = "966", plies = "48", budget = "64", roundIndex = "0"] =
    process.argv.slice(2);
  const plays = Number(plies),
    samples = Number(budget);
  if (!Number.isSafeInteger(plays) || plays < 0)
    throw Error("Play count must be a nonnegative integer.");
  let game;
  if (/^\d+$/.test(source)) game = seededPosition(Number(source), plays);
  else {
    const file = JSON.parse(readFileSync(source, "utf8"));
    const replay =
      file.format === "shengji-table-archive"
        ? file.rounds[Number(roundIndex)]
        : file;
    if (!replay) throw Error("Round index is outside this archive.");
    game = replayPosition(replay, plays);
  }
  if (game.phase !== "play")
    throw Error("The round ended before this decision. Use fewer prior plays.");
  const obs = observeCardPlay(game);
  const result = searchCardPlay(obs, { samples });
  const label = (cards) => cards.map(cardName).join(" ");
  console.log(
    `Seat ${obs.turn} (${obs.turn % 2 === obs.dealer % 2 ? "defending" : "attacking"}), trump ${obs.trump.suit ?? "none"} at level ${obs.trump.rank}; ${plays} prior plays.\nHand: ${label(obs.hand)}\nTrick: ${obs.trick.map((p) => p.seat + " played " + label(p.cards)).join(", ") || "on lead"}`,
  );
  console.log(
    `Search picks ${label(result.choice)}. Heuristic picks ${label(botAction(game, obs.hand, obs.turn).cards)}. ${result.samples} shared deals; ${result.exhaustive ? "all distinct plays" : "limited candidate set"}.`,
  );
  console.table(
    result.scores.map((r) => ({
      play: label(r.cards),
      "net levels": r.expectedNetLevels.toFixed(3),
      "round wins": (100 * r.roundWinProbability).toFixed(1) + "%",
      "attacking points": r.expectedAttackingPoints.toFixed(1),
    })),
  );
}
