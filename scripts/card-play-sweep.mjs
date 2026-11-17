// Run with node --experimental-strip-types scripts/card-play-sweep.mjs 128 590000 1,4,12,32,64 8
// stdout is per-deal CSV. Progress and errors go to stderr.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { pairedCardRounds } from "./card-play-matchup.mjs";

// Permute sequential experiment IDs to spread them over the 32-bit deck seeds.
function deckSeed(id) {
  let x = Math.imul(id ^ (id >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}

if (!isMainThread) {
  parentPort.on("message", ([id, budget]) => {
    const seed = deckSeed(id);
    const rounds = pairedCardRounds(
      seed,
      budget,
      Math.max(100000, budget * 100),
      workerData.matchup,
    );
    parentPort.postMessage([
      id,
      seed,
      budget,
      ...rounds.flatMap((r) => [Number(r.won), r.netLevels, r.decisions]),
    ]);
  });
} else {
  const [deals, firstId, budgetList, workers, matchup = "v1-vs-heuristic"] =
    process.argv.slice(2);
  const budgets = (budgetList ?? "").split(",").map(Number);
  const positive = (n) => Number.isSafeInteger(n) && n > 0;
  if (
    ![Number(deals), Number(workers), ...budgets].every(positive) ||
    new Set(budgets).size !== budgets.length ||
    !Number.isSafeInteger(Number(firstId)) ||
    Number(firstId) < 0 ||
    Number(firstId) + Number(deals) > 2 ** 32 ||
    !["v1-vs-heuristic", "win-first-vs-v1"].includes(matchup)
  )
    throw Error(
      "Usage: card-play-sweep.mjs DEALS FIRST_ID SAMPLE_BUDGETS WORKERS [v1-vs-heuristic|win-first-vs-v1]",
    );
  const jobs = Array.from({ length: Number(deals) }, (_, i) =>
    budgets.map((b) => [Number(firstId) + i, b]),
  ).flat();
  let next = 0,
    done = 0;
  console.log(
    "deal_id,deck_seed,samples,team0_win,team0_net_levels,team0_decisions,team1_win,team1_net_levels,team1_decisions",
  );
  function dispatch(worker) {
    if (next < jobs.length) worker.postMessage(jobs[next++]);
    else worker.terminate();
  }
  for (let i = 0; i < Math.min(Number(workers), jobs.length); i++) {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { matchup },
    });
    worker.on("message", (row) => {
      console.log(row.join(","));
      done++;
      if (done % 50 === 0 || done === jobs.length)
        console.error(`Completed ${done}/${jobs.length} deal/budget pairs`);
      dispatch(worker);
    });
    dispatch(worker);
  }
}
