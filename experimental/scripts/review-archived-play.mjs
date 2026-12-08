// node --experimental-strip-types scripts/review-archived-play.mjs DATASET.json OUTPUT.json [workers]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import {
  applyAction,
  cardName,
  effectiveSuit,
  face,
  points,
  RULES_VERSION,
  shape,
  winningPlay,
} from "../../lib/game/engine.ts";
import { tableBotAction } from "../lib/game/room.ts";
import { observeCardPlay } from "../../lib/inference/card-belief.ts";
import {
  cardPlayCandidates,
  searchCardPlay,
} from "../../lib/inference/card-search.ts";

const key = (cards) =>
  cards
    .map(face)
    .sort((a, b) => a - b)
    .join(",");
const names = (cards) => cards.map(cardName);
function summarizeScore(row) {
  return row
    ? {
        levels: row.expectedNetLevels,
        win: row.roundWinProbability,
        failedThrow: row.failedThrowRate,
      }
    : null;
}
function review(round, number) {
  // Version 2 predates the turn clock. Replay each trick and verify each outcome below.
  assert([RULES_VERSION, "shengji-table-2"].includes(round.rulesVersion));
  const { dealer, initialHands, originalBottom, trump } = round;
  const bury = round.events.findIndex((e) => e.type === "bury");
  assert(bury >= 0);
  assert.equal(new Set([...initialHands.flat(), ...originalBottom]).size, 108);
  const g = {
    phase: "bury",
    rulesVersion: round.rulesVersion,
    dealer,
    turn: dealer,
    round: round.round,
    levels: [...round.levelsAtStart],
    hands: structuredClone(initialHands),
    points: [0, 0],
    result: null,
    exposedKitty: round.exposedBottom ?? [],
    trump,
    kitty: [...originalBottom],
    trick: [],
    tricks: [],
    events: structuredClone(round.events.slice(0, bury)),
  };
  g.hands[dealer].push(...originalBottom);
  applyAction(
    g,
    dealer,
    { type: "bury", cards: round.buried },
    round.events[bury].at,
  );
  const changedSeats = new Set(
    round.events.filter((e) => e.type === "seat-change").map((e) => e.seat),
  );
  // Without historical lineup records, use the recorded style only for seats that stayed put.
  let lineup = round.finalSeats.map((p) =>
    changedSeats.has(p.seat) ? null : p,
  );
  const disconnected = new Set();
  let expiredSeat, attempt;
  const rows = [];
  for (const e of round.events) {
    if (e.lineup) lineup = e.lineup;
    if (e.type === "disconnected") disconnected.add(e.seat);
    if (e.type === "reconnected" || e.type === "seat-change")
      disconnected.delete(e.seat);
    if (e.type === "timeout") expiredSeat = e.seat;
    if (e.type === "bury") {
      expiredSeat = undefined;
      continue;
    }
    if (e.type === "failed-throw") {
      attempt = e.cards;
      continue;
    }
    if (e.type !== "play") continue;
    const recorded = attempt ?? e.cards;
    attempt = undefined;
    assert.equal(g.turn, e.seat);
    const o = observeCardPlay(g);
    const { moves } = cardPlayCandidates(o, 32, true);
    const knownHeuristics = lineup.reduce(
      (mask, p, s) => (p?.kind === "heuristic" ? mask | (1 << s) : mask),
      0,
    );
    const seed = 9871 + rows.length;
    let result, chosen;
    if (moves.length === 1) chosen = moves[0];
    else {
      try {
        result = searchCardPlay(o, {
          policy: "partnership",
          samples: 64,
          seed,
          knownHeuristics,
        });
        chosen = result.choice;
      } catch (error) {
        if (!error.message.startsWith("Accepted ")) throw error;
        chosen = tableBotAction(g, "v2", knownHeuristics).cards;
      }
    }
    const kind = lineup[e.seat]?.kind ?? "unknown";
    const source =
      e.source && e.source !== "unknown"
        ? e.source
        : expiredSeat === e.seat
          ? "timeout"
          : disconnected.has(e.seat)
            ? "cover"
            : kind === "human"
              ? "human-seat-unverified"
              : kind;
    expiredSeat = undefined;
    const incumbent = o.trick.length ? winningPlay(o.trick, trump) : null;
    const checked = key(recorded),
      pick = key(chosen);
    const included = moves.some((c) => key(c) === checked);
    const ours = incumbent?.seat % 2 === g.turn % 2;
    const splits = (cards) =>
      cards.some((c) => o.hand.includes(c ^ 1) && !cards.includes(c ^ 1));
    const info = {
      round: number,
      trick: g.tricks.length + 1,
      position: o.trick.length + 1,
      ply: rows.length,
      seat: g.turn,
      kind,
      source,
      knownHeuristics,
      dealer,
      trump,
      attacking: g.turn % 2 !== dealer % 2,
      attackingPoints: o.points[1 - (dealer % 2)],
      size: o.hand.length,
      pot: points(o.trick.flatMap((p) => p.cards)),
      partnerWinning: incumbent ? ours : null,
      leadSize: o.trick[0]?.cards.length ?? null,
      choiceCount: moves.length,
      includesRecorded: included,
      agrees: pick === checked,
      forced: moves.length === 1 && included,
      recorded: names(recorded),
      chosen: names(chosen),
      resolved: names(e.cards),
      scoreRecorded: summarizeScore(
        result?.scores.find((r) => key(r.cards) === checked),
      ),
      scoreV2: summarizeScore(
        result?.scores.find((r) => key(r.cards) === pick),
      ),
      fallback: moves.length > 1 && !result,
      recordedShape: shape(recorded, trump),
      v2Shape: shape(chosen, trump),
      recordedPoints: points(recorded),
      v2Points: points(chosen),
      recordedSplit: splits(recorded),
      v2Split: splits(chosen),
      recordedTrump: recorded.some((c) => effectiveSuit(c, trump) === "T"),
      v2Trump: chosen.some((c) => effectiveSuit(c, trump) === "T"),
      // This is the information shown to the acting player when choosing. No future plays.
      observation: o,
    };
    rows.push(info);
    applyAction(g, e.seat, { type: "play", cards: recorded }, e.at);
    assert.deepEqual(
      g.events.findLast((v) => v.type === "play").cards,
      e.cards,
    );
    if (!g.trick.length)
      assert.deepEqual(g.tricks.at(-1), round.tricks[g.tricks.length - 1]);
  }
  assert.equal(g.phase, "complete");
  assert.deepEqual(g.points, round.points);
  for (const k of ["points", "winner", "kittyBonus"])
    assert.equal(g.result[k], round.result[k], k);
  return {
    number,
    id: round.id,
    version: round.rulesVersion,
    levelRuleMatches: g.result.advance === round.result.advance,
    rows,
  };
}
if (!isMainThread) {
  parentPort.on("message", ({ round, number }) =>
    parentPort.postMessage(review(round, number)),
  );
} else {
  const [source, output, count = "6"] = process.argv.slice(2);
  if (!source || !output)
    throw Error("Expected dataset and output file paths.");
  const archive = JSON.parse(readFileSync(source, "utf8"));
  assert.equal(archive.format, "shengji-human-games");
  const rounds = archive.rounds
    .filter((r) => r.status === "completed")
    .sort((a, b) => a.startedAt - b.startedAt);
  const results = [];
  let index = 0;
  const workers = Number(count);
  assert(Number.isSafeInteger(workers) && workers > 0);
  await Promise.all(
    Array.from(
      { length: Math.min(workers, rounds.length) },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url));
          worker.on("error", reject);
          function next() {
            if (index === rounds.length) {
              worker.terminate().then(resolve, reject);
              return;
            }
            const i = index++;
            worker.postMessage({ round: rounds[i], number: i + 1 });
          }
          worker.on("message", (r) => {
            results.push(r);
            console.error(
              "Reviewed round",
              r.number,
              "(" + results.length + "/" + rounds.length + ")",
            );
            next();
          });
          next();
        }),
    ),
  );
  results.sort((a, b) => a.number - b.number);
  writeFileSync(output, JSON.stringify(results));
}
