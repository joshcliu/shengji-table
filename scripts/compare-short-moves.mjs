// npm run research:moves -- [--out DIRECTORY]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cardName, chooseHeuristicPlay, effectiveSuit, face, points, rank, SUITS, winner } from "../lib/game/engine.ts";
import { enumerateConsistentDeals, MODELS } from "../lib/inference/exact.ts";
import { compareMoveModels, legalMoves } from "../lib/inference/rollout.ts";
import { generateSmallScenario, seededRandom, shortPointDeck as deck } from "../lib/inference/scenarios.ts";

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--out" || !args[1]))
  throw Error("Usage: npm run research:moves -- [--out DIRECTORY]");

const batchSeed = 9661129;
const random = seededRandom(batchSeed);
const label = cards => cards.map(cardName).join(" ");
const disjoint = (a, b) => a.every(i => !b.includes(i));

function simulate(seed, trump) {
  const initial = generateSmallScenario(seed, 0, 0, "uniform", undefined, deck).truth;
  const hands = initial.map(hand => [...hand]);
  const turns = [], tricks = [], teamPoints = [0, 0];
  let seat = 0, trick = [];
  while (hands[seat].length) {
    const observation = { deck, trump, observer: seat, hand: [...hands[seat]],
      handSizes: hands.map(h => h.length), history: trick.length ? [...tricks, [...trick]] : [...tricks] };
    const cards = chooseHeuristicPlay(legalMoves(hands[seat], trick, trump), trick, trump, seat);
    turns.push({ observation, cards });
    trick.push({seat, cards});
    hands[seat] = hands[seat].filter(c => !cards.includes(c));
    if (trick.length === 4) {
      seat = winner(trick, trump);
      teamPoints[seat % 2] += points(trick.flatMap(p => p.cards));
      tricks.push(trick);
      trick = [];
    } else seat = (seat + 1) % 4;
  }
  if (trick.length || hands.some(h => h.length) || teamPoints[0] + teamPoints[1] !== points(deck))
    throw Error("Incomplete short deal");
  return { initial, turns, tricks, teamPoints };
}

function showsBrokenPair(trick, trump) {
  const led = trick[0].cards;
  return led.length === 2 && trick.slice(1).some(({cards}) =>
    cards.every(c => effectiveSuit(c, trump) === effectiveSuit(led[0], trump)) && face(cards[0]) !== face(cards[1]));
}

function singletonHighCards(observation) {
  const known = new Set([...observation.hand, ...observation.history.flatMap(t => t.flatMap(p => p.cards))]);
  const unseen = observation.deck.filter(c => !known.has(c));
  return unseen.filter(c => rank(c) >= 13 && unseen.filter(other => face(other) === face(c)).length === 1);
}

const deals = [], positions = [];
const contrastNames = ["frequency/suit", "suit/suit-pair", "frequency/suit-pair", "equal-owner/suit-pair"];
const summary = { turns: 0, choices: 0, distinctPositions: 0, contrasts: Object.fromEntries(contrastNames.map(name => [name, { turns: new Set(), deals: new Set() }])) };
function contrast(name, id, left, right, card) {
  if (!disjoint(left.best, right.best)) return null;
  const stats = summary.contrasts[name];
  stats.turns.add(id); stats.deals.add(id.split("-")[0]);
  return card === undefined ? { name } : { name, card };
}
for (let i = 0; i < 24; i++) {
  const id = "D" + String(i + 1).padStart(2, "0");
  const trump = { suit: SUITS[i % 4], rank: 2 };
  // Three unrestricted and three pair-evidence deals per trump suit. Selection
  // only inspects the first public trick, before computing any model rankings.
  const enriched = Math.floor(i / 4) % 2 === 1;
  let round, seed, attempts = 0;
  do {
    if (++attempts > 10000) throw Error("No qualifying deal within shuffle budget");
    seed = Math.floor(random() * 2 ** 32);
    round = simulate(seed, trump);
  } while (enriched && !showsBrokenPair(round.tricks[0], trump));
  const decisions = [];
  for (const [t, { observation, cards }] of round.turns.entries()) {
    const turnId = id + "-T" + String(t + 1).padStart(2, "0");
    const { moves, models, equalOwners } = compareMoveModels(observation, singletonHighCards(observation));
    const contrasts = [
      contrast("frequency/suit", turnId, models.frequency, models.suit),
      contrast("suit/suit-pair", turnId, models.suit, models["suit-pair"]),
      contrast("frequency/suit-pair", turnId, models.frequency, models["suit-pair"]),
      ...equalOwners.map(owners => contrast("equal-owner/suit-pair", turnId, owners, models["suit-pair"], owners.card)),
    ].filter(Boolean);
    decisions.push({ id: turnId, seat: observation.observer, played: cards, moves, models, equalOwners, contrasts });
    summary.turns++;
    if (moves.length > 1) summary.choices++;
    if (contrasts.length) {
      summary.distinctPositions++;
      positions.push({id: turnId, observation, legalMoves: moves});
    }
  }
  deals.push({id, seed, trump, stratum: enriched ? "broken-pair opening" : "unrestricted",
    shufflesTried: attempts, initialHands: round.initial, tricks: round.tricks, teamPoints: round.teamPoints, decisions});
  console.error(id, trump.suit, decisions.length, "turns;", positions.length, "candidate positions so far");
}
for (const [name, sets] of Object.entries(summary.contrasts))
  summary.contrasts[name] = { turns: sets.turns.size, deals: sets.deals.size };
const key = { batchSeed, deck, openingSeat: 0, continuation: "chooseHeuristicPlay", objective: "expected final partnership points",
  models: MODELS, summary, deals };
// Separate, outcome-screened examples for the pilot. Keep the original 24-deal
// denominator intact. Take the first strong, unique pair reversal per trump.
function crossPreference(left, right) {
  if (left.best.length !== 1 || right.best.length !== 1) return 0;
  const [i] = left.best, [j] = right.best;
  return Math.min(left.expectedTeamPoints[i] - left.expectedTeamPoints[j],
    right.expectedTeamPoints[j] - right.expectedTeamPoints[i]);
}

const reserveSeed = 9661130;
const reserveRandom = seededRandom(reserveSeed);
const reserve = [], reservePositions = [];
for (const suit of SUITS) {
  const trump = {suit, rank: 2};
  let shuffles = 0, checked = 0, found = null;
  while (!found && shuffles < 2000) {
    const seed = Math.floor(reserveRandom() * 2 ** 32);
    shuffles++;
    const round = simulate(seed, trump);
    for (const [t, {observation}] of round.turns.entries()) {
      if (!observation.history.some(trick => showsBrokenPair(trick, trump))) continue;
      const last = observation.history.at(-1);
      if (legalMoves(observation.hand, last.length === 4 ? [] : last, trump).length < 2) continue;
      checked++;
      const result = compareMoveModels(observation);
      const a = result.models.suit, b = result.models["suit-pair"];
      if (crossPreference(a, b) < 0.25) continue;
      const id = "R-" + suit + "-T" + String(t + 1).padStart(2, "0");
      found = {id, seed, trump, initialHands: round.initial, tricks: round.tricks, teamPoints: round.teamPoints,
        seat: observation.observer, ...result};
      reservePositions.push({id, observation, legalMoves: result.moves});
      break;
    }
  }
  reserve.push({suit, shuffles, checked, found});
  console.error("Pair reserve", suit, "shuffles", shuffles, "eligible turns", checked, found?.id ?? "none");
}
key.pairReserve = {seed: reserveSeed, maxShufflesPerSuit: 2000, minCrossPreferencePoints: 0.25, searches: reserve};
// Look for a second owner example where public evidence excludes a seat,
// the two eligible owners have equal hand sizes, and each preference is material.
const ownerSeed = 9661131, ownerRandom = seededRandom(ownerSeed);
let ownerShuffles = 0, ownerTurns = 0, ownerFound = null;
while (!ownerFound && ownerShuffles < 2000) {
  const trump = {suit: SUITS[ownerShuffles % 4], rank: 2};
  const seed = Math.floor(ownerRandom() * 2 ** 32);
  ownerShuffles++;
  const round = simulate(seed, trump);
  for (const [t, {observation}] of round.turns.entries()) {
    // At least one whole trick makes this a history-dependent decision.
    if (t < 4) continue;
    const last = observation.history.at(-1);
    if (legalMoves(observation.hand, last.length === 4 ? [] : last, trump).length < 2) continue;
    const high = singletonHighCards(observation);
    if (!high.length) continue;
    ownerTurns++;
    const counts = high.map(() => [0, 0, 0, 0]);
    for (const hands of enumerateConsistentDeals(observation, "suit-pair")) {
      high.forEach((card, i) => counts[i][hands.findIndex(hand => hand.includes(card))]++);
    }
    const eligible = high.filter((_, i) => {
      const seats = [0, 1, 2, 3].filter(s => counts[i][s] > 0);
      return seats.length === 2 && counts[i][seats[0]] !== counts[i][seats[1]] &&
        observation.handSizes[seats[0]] === observation.handSizes[seats[1]];
    });
    if (!eligible.length) continue;
    const result = compareMoveModels(observation, eligible);
    const candidate = result.equalOwners.find(owner => crossPreference(owner, result.models["suit-pair"]) >= 0.25);
    if (!candidate) continue;
    const id = "R-owner-T" + String(t + 1).padStart(2, "0");
    ownerFound = {id, seed, trump, initialHands: round.initial, tricks: round.tricks, teamPoints: round.teamPoints,
      seat: observation.observer, focalCard: candidate.card, ...result};
    reservePositions.push({id, observation, legalMoves: result.moves});
    break;
  }
}
key.ownerReserve = {seed: ownerSeed, maxShuffles: 2000, minCrossPreferencePoints: 0.25,
  shuffles: ownerShuffles, checked: ownerTurns, found: ownerFound};
console.error("Owner reserve", "shuffles", ownerShuffles, "eligible turns", ownerTurns, ownerFound?.id ?? "none");

function formatPilot(items) {
  const suits = {S: "spades ♠", H: "hearts ♥", D: "diamonds ♦", C: "clubs ♣"};
  const deckFaces = [...deck].sort((a, b) => a - b).map(cardName);
  const lines = [
    "# Play the next move",
    "",
    "Play each position as a fresh four-player decision. Seats 0 and 2 are partners, as are 1 and 3. Play clockwise by seat number. Choose a legal move from your hand to maximize the points your partnership takes by the end of this deal.",
    "",
    "Everyone starts with four cards. The level is 2, and each position names the trump suit. You can lead a single or an identical pair. Follow as many cards of the led suit as you can. When following a pair, play a pair of that suit if you have one. There is no bottom. Each 5 is worth five points, and each 10 or K is worth ten.",
    "",
    "The full deck for each deal is " + deckFaces.join(" ") + ".",
  ];
  for (const {pilotId, observation: o, legalMoves: moves} of items) {
    lines.push("", "## " + pilotId, "",
      "Trump is " + suits[o.trump.suit] + ". You are seat " + o.observer + ", partnered with seat " + (o.observer + 2) % 4 + ".",
      "", "Your hand is **" + label([...o.hand].sort((a, b) => a - b)) + "**.",
      "", "Cards remaining at seats 0 through 3 are " + o.handSizes.join(", ") + ".", "");
    for (const [i, trick] of o.history.entries()) {
      const plays = trick.map(p => "seat " + p.seat + " plays " + label(p.cards)).join(" → ");
      const result = trick.length === 4 ? ". Seat " + winner(trick, o.trump) + " wins." : ". Your turn.";
      lines.push("- Trick " + (i + 1) + " — " + plays + result);
    }
    if (!o.history.length || o.history.at(-1).length === 4) lines.push("", "You lead the next trick.");
    lines.push("", "**Which cards do you play?**", "", ...moves.map(m => "- " + label(m)));
  }
  return lines.join("\n") + "\n";
}

const pilot = [...positions, ...reservePositions].map((item, i) => ({
  ...item, pilotId: "P" + String(i + 1).padStart(2, "0"),
}));
key.pilotIndex = Object.fromEntries(pilot.map(p => [p.pilotId, p.id]));
if (args.length) {
  mkdirSync(args[1], {recursive:true});
  writeFileSync(join(args[1], "move-comparison.json"), JSON.stringify(key, null, 1) + "\n");
  writeFileSync(join(args[1], "move-pilot-positions.json"), JSON.stringify({positions: pilot.map(({pilotId, observation, legalMoves}) => ({id: pilotId, observation, legalMoves}))}, null, 1) + "\n");
  writeFileSync(join(args[1], "move-pilot.md"), formatPilot(pilot));
}
console.log(JSON.stringify(summary, null, 2));
const savedDecisions = new Map([
  ...deals.flatMap(deal => deal.decisions),
  ...reserve.map(search => search.found),
  ownerFound,
].filter(Boolean).map(entry => [entry.id, entry]));
for (const item of pilot) {
  const entry = savedDecisions.get(item.id);
  const describe = model => model.best.map(i => label(entry.moves[i])).join(" or ") +
    " (" + model.expectedTeamPoints[model.best[0]].toFixed(2) + ")";
  const predictions = MODELS.map(model => model + " = " + describe(entry.models[model]));
  for (const owners of entry.equalOwners) {
    if (disjoint(owners.best, entry.models["suit-pair"].best))
      predictions.push("equal owner of " + cardName(owners.card) + " = " + describe(owners));
  }
  console.log(item.pilotId, item.id, predictions.join(" | "));
}
