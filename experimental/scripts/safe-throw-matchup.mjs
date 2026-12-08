// Give each policy both partnerships on an identical post-bury deal.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { applyAction, RULES_VERSION, shape } from "../../lib/game/engine.ts";
import { tableBotAction } from "../lib/game/room.ts";
import { observeCardPlay } from "../../lib/inference/card-belief.ts";
import { preferSafeThrow } from "../lib/inference/safe-throw.ts";
import { dealRound, replayPosition } from "./card-play-demo.mjs";
import { datasetReplay } from "./expert-comparison.mjs";

function startingPosition(job) {
  if (job.position) {
    return { ...job.position, hands: job.world.hands, kitty: job.world.bottom };
  }
  if (job.archive) {
    const replay = datasetReplay(job.archive);
    // Version 2 used the same post-bury rules. Version 3 added the turn clock.
    assert(
      [RULES_VERSION, "shengji-table-2"].includes(replay.game.rulesVersion),
    );
    replay.game.rulesVersion = RULES_VERSION;
    return replayPosition(replay, 0);
  }
  const seed = job.deckSeed;
  const game = dealRound(seed, seed % 4, 2 + (seed % 13));
  applyAction(game, game.turn, tableBotAction(game, "v2"), 0);
  return game;
}

let sharedOpening;
function compare(job) {
  const start = startingPosition(job);
  const firstPath = [];
  const results = [];
  for (const safeTeam of [0, 1]) {
    const game = structuredClone(start);
    let commonPrefix = safeTeam === 1;
    let ply = 0,
      trims = 0;
    const throws = [0, 0],
      cuts = [0, 0]; // [variant, current V2]
    while (game.phase === "play") {
      const variant = game.turn % 2 === safeTeam;
      const side = variant ? 0 : 1;
      // Both seatings call identical, deterministic V2 on identical histories.
      const previous = commonPrefix ? firstPath[ply] : undefined;
      let base = previous?.base;
      if (!base && job.position && ply === 0) {
        // All draws from this file share the same acting player's information.
        sharedOpening ??= tableBotAction(game, "v2").cards;
        base = sharedOpening;
      }
      base ??= tableBotAction(game, "v2").cards;
      let cards = base;
      if (!game.trick.length && shape(base, game.trump) === "throw") {
        if (variant) cards = preferSafeThrow(observeCardPlay(game), base);
        if (cards.length < base.length) trims++;
        if (shape(cards, game.trump) === "throw") throws[side]++;
      }
      if (safeTeam === 0) firstPath.push({ base, cards });
      if (previous && previous.cards.length !== cards.length)
        commonPrefix = false;
      const eventIndex = game.events.length;
      applyAction(game, game.turn, { type: "play", cards }, ++ply);
      if (game.events[eventIndex].type === "failed-throw") cuts[side]++;
    }
    const won = game.result.winner === safeTeam;
    results.push(
      Number(won),
      (won ? 1 : -1) * game.result.advance,
      trims,
      throws[0],
      cuts[0],
      throws[1],
      cuts[1],
    );
  }
  return [job.id, job.deckSeed ?? "", ...results];
}

function loadDeals(file) {
  const input = readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    const data = JSON.parse(input);
    if (data.format === "shengji-position-deals") {
      const { position, worlds } = data;
      const template = {
        ...position,
        hands: worlds[0].hands,
        kitty: worlds[0].bottom,
      };
      const observation = observeCardPlay(template);
      return worlds.map((world, i) => {
        const current = observeCardPlay({
          ...position,
          hands: world.hands,
          kitty: world.bottom,
        });
        assert.deepEqual(
          current,
          observation,
          "Opening information must match across draws",
        );
        return { id: i + 1, position, world };
      });
    }
    assert.equal(data.format, "shengji-human-games");
    return data.rounds
      .filter((r) => r.status === "completed")
      .sort((a, b) => a.startedAt - b.startedAt)
      .map((archive, i) => ({ id: i + 1, archive }));
  }
  const [header, ...rows] = input.trim().split(/\r?\n/);
  const columns = header.split(",");
  const idCol = columns.indexOf("deal_id"),
    seedCol = columns.indexOf("deck_seed");
  assert(idCol >= 0 && seedCol >= 0);
  return rows.map((row) => {
    const values = row.split(",");
    return { id: Number(values[idCol]), deckSeed: Number(values[seedCol]) };
  });
}

if (!isMainThread) {
  parentPort.on("message", (job) => parentPort.postMessage(compare(job)));
} else {
  const [file, count = "8"] = process.argv.slice(2);
  if (!file)
    throw Error(
      "Usage: safe-throw-matchup.mjs benchmark.csv|human-games.json|sampled-position.json [workers]",
    );
  const jobs = loadDeals(file),
    results = new Array(jobs.length),
    workers = Number(count);
  assert(jobs.length && Number.isSafeInteger(workers) && workers > 0);
  assert.equal(new Set(jobs.map((j) => j.id)).size, jobs.length);
  let next = 0,
    finished = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(workers, jobs.length) },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url));
          worker.once("error", reject);
          let current;
          function dispatch() {
            if (next >= jobs.length) {
              worker.terminate().then(resolve, reject);
              return;
            }
            current = next++;
            worker.postMessage(jobs[current]);
          }
          worker.on("message", (row) => {
            results[current] = row;
            finished++;
            if (
              finished % (jobs.length > 500 ? 250 : 10) === 0 ||
              finished === jobs.length
            )
              console.error(finished + "/" + jobs.length + " paired deals");
            dispatch();
          });
          dispatch();
        }),
    ),
  );
  const fields = [
    "win",
    "net_levels",
    "trims",
    "safe_throws",
    "safe_cuts",
    "v2_throws",
    "v2_cuts",
  ];
  console.log(
    [
      "deal_id",
      "deck_seed",
      ...[0, 1].flatMap((t) => fields.map((f) => "team" + t + "_" + f)),
    ].join(","),
  );
  for (const row of results) console.log(row.join(","));
}
