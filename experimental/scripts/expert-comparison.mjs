import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { applyAction, face, RULES_VERSION } from "../../lib/game/engine.ts";
import { tableBotAction } from "../lib/game/room.ts";
import { seededRandom } from "../../lib/inference/scenarios.ts";
import { replayPosition } from "./card-play-demo.mjs";

const cardKey = (cards) =>
  cards
    .map(face)
    .sort((a, b) => a - b)
    .join(",");
const styles = new Set(["heuristic", "v1", "v2"]);

// The caller designates a consenting expert. A nickname alone says nothing
// about skill. Only score complete solo rounds played manually at a fixed table.
export function eligibility(replay, nickname) {
  if (
    replay.format !== "shengji-table-replay" ||
    replay.game?.rulesVersion !== RULES_VERSION ||
    !replay.game.result
  )
    return "incompatible or unfinished round";
  if (
    replay.players?.length !== 4 ||
    replay.players.some((p, i) => p.seat !== i)
  )
    return "invalid lineup";
  const human = replay.players.filter((p) => p.kind === "human");
  if (human.length !== 1 || human[0].name !== nickname)
    return "different lineup";
  if (replay.players.some((p) => p.kind !== "human" && !styles.has(p.kind)))
    return "unsupported bot";
  if (
    replay.game.events.some((e) =>
      ["seat-change", "disconnected", "timeout"].includes(e.type),
    )
  )
    return "seat change, disconnection, or timeout";
  const plays = replay.game.events.filter(
    (e) => e.type === "play" && e.seat === human[0].seat,
  );
  if (
    !plays.length ||
    plays.some((e) => e.source !== "manual" || e.hintConsulted !== false)
  )
    return "assisted, automatic, or unverified manual play";
  return null;
}

export function compareExpertRound(replay, nickname) {
  const reason = eligibility(replay, nickname);
  if (reason) return { skipped: reason };
  const knownHeuristics = replay.players.reduce(
    (m, p) => (p.kind === "heuristic" ? m | (1 << p.seat) : m),
    0,
  );
  const expert = replay.players.find((p) => p.kind === "human").seat;
  const actual = replayPosition(replay, 0),
    alternate = structuredClone(actual);
  let attempted;
  for (const e of replay.game.events) {
    if (e.type === "failed-throw") attempted = e.cards;
    if (e.type !== "play") continue;
    const cards = attempted ?? e.cards;
    attempted = undefined;
    if (e.seat !== actual.turn) return { skipped: "turn mismatch" };
    if (e.seat !== expert) {
      const expected = tableBotAction(
        actual,
        replay.players[e.seat].kind,
        knownHeuristics,
      );
      if (cardKey(expected.cards) !== cardKey(cards))
        return { skipped: "archived bot differs from frozen policy" };
    }
    applyAction(actual, e.seat, { type: "play", cards }, e.at);
  }
  const result = actual.result;
  if (
    !result ||
    ["winner", "advance", "points", "kittyBonus"].some(
      (k) => result[k] !== replay.game.result[k],
    )
  )
    return { skipped: "result did not replay" };
  while (alternate.phase === "play") {
    const seat = alternate.turn;
    const action = tableBotAction(
      alternate,
      seat === expert ? "v2" : replay.players[seat].kind,
      knownHeuristics,
    );
    applyAction(alternate, seat, action, 0);
  }
  const team = expert % 2;
  const outcome = (r) => ({
    win: Number(r.winner === team),
    levels: (r.winner === team ? 1 : -1) * r.advance,
    attackingPoints: r.points,
  });
  return {
    attacking: expert % 2 !== actual.dealer % 2,
    human: outcome(result),
    v2: outcome(alternate.result),
  };
}

// Reuse the same replay and verification path for the pseudonymous dataset.
export function datasetReplay(r) {
  return {
    format: "shengji-table-replay",
    players: r.finalSeats.map((p) => ({ ...p, name: p.participant })),
    game: {
      rulesVersion: r.rulesVersion,
      initialHands: r.initialHands,
      originalKitty: r.originalBottom,
      exposedKitty: r.exposedBottom,
      result: r.result,
      dealer: r.dealer,
      levels: r.levelsAtEnd,
      round: r.round,
      events: r.events,
      trump: r.trump,
      bid: r.bid,
    },
  };
}

function report(rows, skipped) {
  if (!rows.length) return { completed: 0, skipped };
  const humanOnly = rows.filter((r) => r.human.win > r.v2.win).length;
  const botOnly = rows.filter((r) => r.v2.win > r.human.win).length;
  const deltas = rows.map((r) => r.v2.win - r.human.win);
  const rng = seededRandom(966);
  const interval = Array.from({ length: 4000 }, () => {
    let sum = 0;
    for (let i = 0; i < rows.length; i++)
      sum += deltas[Math.floor(rng() * rows.length)];
    return sum / rows.length;
  }).sort((a, b) => a - b);
  return {
    completed: rows.length,
    attackingRounds: rows.filter((r) => r.attacking).length,
    skipped,
    humanWins: rows.filter((r) => r.human.win).length,
    v2Wins: rows.filter((r) => r.v2.win).length,
    humanOnly,
    botOnly,
    pairedWinRateDifference: (botOnly - humanOnly) / rows.length,
    pairedDealBootstrap95:
      rows.length > 1 && new Set(deltas).size > 1
        ? [interval[99], interval[3899]]
        : null,
    meanNetLevelDifference:
      rows.reduce((n, r) => n + r.v2.levels - r.human.levels, 0) / rows.length,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [nickname, ...files] = process.argv.slice(2);
  if (!nickname || !files.length)
    throw Error(
      "Usage: npm run research:expert -- 'expert nickname' archive.json [more archives]",
    );
  const rows = [],
    skipped = {},
    seen = new Set();
  for (const path of files) {
    const input = JSON.parse(readFileSync(path, "utf8"));
    const rounds =
      input.format === "shengji-human-games"
        ? input.rounds.map(datasetReplay)
        : input.format === "shengji-table-archive"
          ? input.rounds
          : [input];
    for (const round of rounds) {
      const id = JSON.stringify([
        round.game?.initialHands,
        round.game?.originalKitty,
      ]);
      const reason = eligibility(round, nickname);
      if (reason || seen.has(id)) {
        const k = reason ?? "duplicate deal";
        skipped[k] = (skipped[k] ?? 0) + 1;
        continue;
      }
      const row = compareExpertRound(round, nickname);
      if (row.skipped) {
        skipped[row.skipped] = (skipped[row.skipped] ?? 0) + 1;
        continue;
      }
      seen.add(id);
      rows.push(row);
    }
  }
  console.log(JSON.stringify(report(rows, skipped), null, 2));
  if (!rows.length) process.exitCode = 2;
}
