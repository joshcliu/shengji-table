// node --experimental-strip-types scripts/compare-archived-models.mjs archive.json out.json [samples-per-batch] [workers]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { cardName } from "../lib/game/engine.ts";
import { preparePlayDistribution } from "../lib/inference/card-belief.ts";
import { cardPlayCandidates, prepareHeuristicRollouts } from "../lib/inference/card-search.ts";
import { archivedHumanChoices } from "./archived-human-decisions.mjs";
import { MODELS } from "../lib/inference/exact.ts";
import { seededRandom } from "../lib/inference/scenarios.ts";

const seeds = [4166987, 93113261];
const label = cards => [...cards].sort().join(" ");
function compare(row, samples) {
  const o = row.observation;
  const {moves, exhaustive} = cardPlayCandidates(o, 32, true);
  const labels = moves.map(cards => label(cards.map(cardName)));
  assert.equal(moves.length, row.choiceCount);
  assert.equal(new Set(labels).size, moves.length);
  const recorded = labels.indexOf(label(row.recorded));
  assert.equal(recorded >= 0, row.includesRecorded);
  const distributions = MODELS.map(m => preparePlayDistribution(o, m));
  const simulate = prepareHeuristicRollouts(o, moves);
  const cache = new Map();
  function values(world) {
    // Within a position the bottom is the complement of the four hands.
    const key = world.hands.map(h => h.join(",")).join("/");
    let v = cache.get(key);
    if (!v) {
      v = simulate(world.hands, world.bottom);
      cache.set(key, v);
    }
    return v;
  }
  const batches = seeds.map(seed => {
    const rngs = MODELS.map((_, m) => seededRandom((seed + (row.round * 128 + row.ply) * 7919 + m * 1428571) >>> 0));
    const sums = MODELS.map(() => moves.map(() => 0));
    const reused = [0, 0, 0];
    for (let n = 0; n < samples; n++) {
      let world, outcomes;
      for (const [m, model] of distributions.entries()) {
        // Conditional resampling: keep a parent world exactly when it satisfies
        // the additional constraints, otherwise draw afresh from the child.
        if (m === 0 || !model.acceptsFollowing(world.hands)) {
          world = model.draw(rngs[m]);
          assert.ok(world);
          outcomes = values(world);
        } else reused[m]++;
        for (const [i, value] of outcomes.entries()) sums[m][i] += value;
      }
    }
    return {sums, reused};
  });
  return {round: row.round, ply: row.ply, trick: row.trick, position: row.position,
    actingTeamAttacks: row.attacking, exhaustive, moves: labels, recorded,
    recordedPlay: label(row.recorded), batches};
}

if (!isMainThread) {
  parentPort.on("message", row => parentPort.postMessage(compare(row, workerData.samples)));
} else {
  const [input, output, n = "1024", jobs = String(Math.min(8, availableParallelism()))] = process.argv.slice(2);
  const samples = Number(n), workers = Number(jobs);
  assert(input && output && [samples, workers].every(x => Number.isSafeInteger(x) && x > 0));
  const archive = JSON.parse(readFileSync(input, "utf8"));
  const positions = Array.isArray(archive)
    ? archive.flatMap(r => r.rows.filter(p => p.source === "human-seat-unverified" && !p.forced))
    : archivedHumanChoices(archive);
  if (!positions.length) throw Error("No eligible historical human-seat decisions.");
  const results = [];
  let index = 0;
  await Promise.all(Array.from({length: Math.min(workers, positions.length)}, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {workerData: {samples}});
    worker.on("error", reject);
    const next = () => {
      if (index === positions.length) { worker.terminate().then(resolve, reject); return; }
      worker.postMessage(positions[index++]);
    };
    worker.on("message", result => {
      results.push(result);
      if (results.length % 25 === 0) console.error(results.length, "/", positions.length);
      next();
    });
    next();
  })));
  results.sort((a,b) => a.round - b.round || a.ply - b.ply);
  writeFileSync(output, JSON.stringify({models: MODELS, seeds, samplesPerBatch: samples, positions: results}) + "\n");
  console.log(results.length, "decisions written to", output);
}
