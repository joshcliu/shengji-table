import {
  advanceDeal,
  applyAction,
  botAction,
  BOT_SHORT_SUIT_MARGIN,
  chooseBotDeclaration,
  newGame,
  shuffledDeck,
} from "../../lib/game/engine.ts";
import { seededRandom } from "../../lib/inference/scenarios.ts";

// Crossover: replay each opening deal with the two declaration policies swapped.
const mode = process.argv[5] ?? "opening";
const n = Number(process.argv[2] ?? 1000);
const margin = Number(process.argv[3] ?? BOT_SHORT_SUIT_MARGIN);
const seed = Number(process.argv[4] ?? 966);
if (
  !["opening", "match"].includes(mode) ||
  !Number.isSafeInteger(n) ||
  n < 2 ||
  !Number.isSafeInteger(margin) ||
  margin < 1 ||
  !Number.isSafeInteger(seed)
)
  throw Error(
    "Usage: npm run research:flips -- [deals>=2] [spread>=1] [seed] [opening|match]",
  );
const rng = seededRandom(seed);
const samples =
  mode === "match"
    ? { matchWinRate: [] }
    : { winRate: [], finalCallShare: [], netLevels: [] };
let changed = 0;
function round(deck, dealer, team, teamLevels = [2, 2], roundNumber = 1) {
  const g = newGame(deck, dealer, teamLevels, roundNumber, 0);
  let now = 0;
  while (g.phase === "dealing" || g.phase === "calling") {
    now += 1000;
    advanceDeal(g, now);
    if (g.phase === "bury" || now < g.deal.botCheckAt) continue;
    g.deal.botCheckAt = now + 1000;
    for (let offset = 0; offset < 4; offset++) {
      const seat = (dealer + offset) % 4;
      const bid = chooseBotDeclaration(
        g.hands[seat],
        g.trump,
        g.bid,
        seat,
        seat % 2 === team ? margin : null,
      );
      if (bid.type === "bid") {
        applyAction(g, seat, bid, now);
        break;
      }
    }
  }
  while (g.phase !== "complete") {
    applyAction(g, g.turn, botAction(g, g.hands[g.turn], g.turn), ++now);
  }
  const win = Number(g.result.winner === team);
  return {
    win,
    nextDealer: g.result.nextDealer,
    matchWinner: g.result.matchWinner,
    teamLevels: g.levels,
    levels: (2 * win - 1) * g.result.advance,
    call: g.bid ? Number(g.bid.seat % 2 === team) : 0.5,
    contract: [g.dealer, g.trump.suit].join(":"),
  };
}
for (let i = 0; i < n; i++) {
  if (mode === "match") {
    const decks = [];
    const playMatch = (team) => {
      let dealer = i % 4,
        levels = [2, 2];
      for (let k = 0; k < 500; k++) {
        decks[k] ??= shuffledDeck(rng);
        const r = round(decks[k], dealer, team, levels, k + 1);
        if (r.matchWinner !== null) return Number(r.matchWinner === team);
        dealer = r.nextDealer;
        levels = r.teamLevels;
      }
      throw Error("Match unexpectedly exceeded 500 rounds");
    };
    samples.matchWinRate.push((playMatch(0) + playMatch(1)) / 2);
    continue;
  }
  const deck = shuffledDeck(rng);
  const a = round(deck, i % 4, 0),
    b = round(deck, i % 4, 1);
  changed += Number(a.contract !== b.contract);
  samples.winRate.push((a.win + b.win) / 2);
  samples.netLevels.push((a.levels + b.levels) / 2);
  samples.finalCallShare.push((a.call + b.call) / 2);
}
console.log(
  mode === "match"
    ? `Complete matches: ${n} paired deck sequences, both seat assignments; seed ${seed}; spread ${margin}.`
    : `Opening rounds: ${n} deals, both seat assignments; seed ${seed}; spread ${margin}. Contract differed on ${changed}/${n}.`,
);
for (const [key, x] of Object.entries(samples)) {
  const mean = x.reduce((s, v) => s + v, 0) / n;
  const se = Math.sqrt(
    x.reduce((s, v) => s + (v - mean) ** 2, 0) / (n * (n - 1)),
  );
  console.log(
    `${key}: ${mean.toFixed(4)} (approx. paired 95% interval ${(mean - 1.96 * se).toFixed(4)} to ${(mean + 1.96 * se).toFixed(4)})`,
  );
}
