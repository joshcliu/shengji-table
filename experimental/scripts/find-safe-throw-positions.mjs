// Find actual policy disagreements before looking at either policy's round result.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyAction, botAction, cardName, effectiveSuit, points, resolveThrow, RULES_VERSION, shape, strength } from "../../lib/game/engine.ts";
import { tableBotAction } from "../lib/game/room.ts";
import { observeCardPlay, prepareCardSampler } from "../../lib/inference/card-belief.ts";
import { cardPlayCandidates } from "../../lib/inference/card-search.ts";
import { publicCounts, topThrows } from "../../lib/inference/partnership-play.ts";
import { preferSafeThrow } from "../lib/inference/safe-throw.ts";
import { seededRandom } from "../../lib/inference/scenarios.ts";
import { dealRound, replayPosition } from "./card-play-demo.mjs";
import { datasetReplay } from "./expert-comparison.mjs";

const [mode, output, arg, end] = process.argv.slice(2);
if (!output) throw Error("Expected mode, output directory, and input.");
if (mode === "generated" || mode === "continuing") {
  assert([arg, end].every(s => s && Number.isSafeInteger(Number(s))));
  assert(Number(arg) >= 0 && Number(end) > Number(arg));
}
if (mode === "sample") assert(Number.isSafeInteger(Number(end)) && Number(end) > 0);
mkdirSync(output, { recursive: true });
const save = (name, data) => writeFileSync(join(output, name + ".json"), JSON.stringify(data));
const names = (cards) => cards.map(cardName).join(" ");
const stats = { deals: 0, leads: 0, searched: 0, trims: 0, witnessed: 0 };

function sampledDeals(o, count, seed) {
  const random = seededRandom(seed), draw = prepareCardSampler(o);
  // Match V2's six-proposal, bottom-weighted draw for a nondealer.
  function weight(bottom) {
    const trumps = bottom.filter(c => effectiveSuit(c, o.trump) === "T").length;
    const power = bottom.reduce((n, c) => n + strength(c, o.trump), 0);
    return 0.003 + Math.exp(-0.105 * points(bottom) - 0.68 * trumps - 0.027 * power);
  }
  const worlds = [];
  for (let attempt = 0; worlds.length < count && attempt < count * 1000; attempt++) {
    let world = draw(random);
    if (!world) continue;
    if (!o.knownBottom) {
      let total = weight(world.bottom);
      for (let i = 1; i < 6; i++) {
        const other = draw(random);
        if (!other) continue;
        const w = weight(other.bottom);
        total += w;
        if (random() * total < w) world = other;
      }
    }
    for (const hand of world.hands) hand.sort((a, b) => a - b);
    worlds.push(world);
  }
  assert.equal(worlds.length, count);
  return worlds;
}

function check(game, source, number) {
  const hand = game.hands[game.turn];
  if (game.trick.length || hand.length < 3 || (source === "generated" && hand.length > 9)) return false;
  const continuing = source === "continuing";
  if (continuing && (hand.length < 5 || hand.length > 10 || game.points[1 - game.dealer % 2] >= 80)) return false;
  stats.leads++;
  const top = topThrows(
    hand, publicCounts(game.tricks, []), game.turn === game.dealer ? game.kitty : [], game.trump,
  );
  const hasThreeInSuit = group => {
    const suit = effectiveSuit(group[0], game.trump);
    return hand.filter(c => effectiveSuit(c, game.trump) === suit).length >= 3;
  };
  if (!top.some(hasThreeInSuit)) return false;
  const o = observeCardPlay(game);
  function mixedAlternative(cards) {
    if (continuing && cards.length === hand.length) return null;
    const safe = preferSafeThrow(o, cards);
    return safe.length < cards.length && shape(safe, o.trump) === "throw" ? safe : null;
  }
  if (!cardPlayCandidates(o, 32, true).moves.some(cards => mixedAlternative(cards))) return false;
  stats.searched++;
  const risky = tableBotAction(game, "v2").cards;
  const safe = mixedAlternative(risky);
  if (!safe) return false;
  stats.trims++;
  const trick = game.tricks.length + 1;
  const id = source + "-" + number + "-t" + trick;
  const seed = (Math.imul(number, 2654435761) + 4099 * trick) >>> 0;
  const pilot = sampledDeals(o, 64, seed);
  const cut = w => resolveThrow(risky, w.hands, o.turn, o.trump).length < risky.length;
  const witnessedCuts = pilot.filter(cut).length;
  if (!witnessedCuts && source !== "archive") return false;
  if (witnessedCuts) stats.witnessed++;
  const position = {
    phase: "play", rulesVersion: RULES_VERSION, round: o.round, dealer: o.dealer, turn: o.turn,
    levels: o.levels, trump: o.trump, exposedKitty: o.exposedKitty, trick: o.trick, tricks: o.tricks,
    points: o.points, initialHands: [], originalKitty: [], bid: null, passes: 0, nextAt: 0, result: null,
    // Discard private deal/bury events. Preserve all public calls and failed-throw revelations.
    events: game.events.filter(e => ["bid", "failed-throw", "play"].includes(e.type))
      .map(e => ({ type: e.type, seat: e.seat, cards: e.cards, at: 0 })),
  };
  const copy = observeCardPlay({ ...position, hands: game.hands, kitty: game.kitty });
  assert.deepEqual(copy, o);
  const label = witnessedCuts ? id : "control-" + id;
  save(label, {id: label, source, number, trick, seed, position, observation: o, risky, safe, witnessedCuts});
  console.log(id, names(safe), "+", names(risky.filter(c => !safe.includes(c))), "pilot challenged", witnessedCuts + "/64");
  return witnessedCuts > 0;
}

if (mode === "generated" || mode === "continuing") {
  for (let n = Number(arg); n < Number(end); n++) {
    stats.deals++;
    const deckSeed = (Math.imul(n, 2654435761) + 1234567) >>> 0;
    const g = dealRound(deckSeed, n % 4, 2 + n % 13);
    applyAction(g, g.turn, tableBotAction(g, "v2"), 0);
    const rng = seededRandom(deckSeed ^ 0x2308b02c);
    while (g.phase === "play") {
      if (check(g, mode, n)) break; // At most one public position per shuffled deck.
      const style = n % 3 === 0 || (n % 3 === 1 && g.turn % 2 === 0) ? "random" : "heuristic";
      applyAction(g, g.turn, botAction(g, g.hands[g.turn], g.turn, style, rng), 0);
    }
  }
} else if (mode === "archive") {
  const records = JSON.parse(readFileSync(arg, "utf8")).rounds
    .filter(r => r.status === "completed").sort((a, b) => a.startedAt - b.startedAt);
  for (const [i, r] of records.entries()) {
    stats.deals++;
    const replay = datasetReplay(r);
    assert([RULES_VERSION, "shengji-table-2"].includes(replay.game.rulesVersion));
    replay.game.rulesVersion = RULES_VERSION;
    const g = replayPosition(replay, 0);
    let attempt;
    for (const e of r.events.slice(r.events.findIndex(e => e.type === "bury") + 1)) {
      if (e.type === "failed-throw") attempt = e.cards;
      if (e.type !== "play") continue;
      check(g, "archive", i + 1);
      applyAction(g, e.seat, { type: "play", cards: attempt ?? e.cards }, 0);
      attempt = undefined;
    }
    assert.equal(g.result.points, r.result.points);
  }
} else if (mode === "sample") {
  const item = JSON.parse(readFileSync(arg, "utf8"));
  const {position, observation: o, risky, safe, id} = item;
  const worlds = sampledDeals(o, Number(end), item.seed ^ 0x5a6ba791);
  const rootCuts = worlds.map(w => {
    assert.equal(resolveThrow(safe, w.hands, o.turn, o.trump).length, safe.length);
    return Number(resolveThrow(risky, w.hands, o.turn, o.trump).length < risky.length);
  });
  const first = worlds[0];
  assert.deepEqual(tableBotAction({...position, hands: first.hands, kitty: first.bottom}, "v2").cards, risky);
  save(id + "-worlds", {format:"shengji-position-deals", position, worlds, rootCuts});
} else throw Error("Use generated|continuing OUT FIRST END, archive OUT EXPORT, or sample OUT POSITION N.");
if (mode !== "sample") console.log(JSON.stringify(stats));
