import { chooseHeuristicPlay, face, points, winner } from "../game/engine.ts";
import type { Play, Trump } from "../game/engine.ts";
import {
  enumerateConsistentDeals,
  enumerateClassifiedDeals,
  MODELS,
  sampleConsistentDeals,
  InconsistentObservationError,
} from "./exact.ts";
import type { Deal, ExactOptions, InferenceModel, Observation } from "./exact.ts";
import { seededRandom, smallLegalPlays } from "./scenarios.ts";

/** One representative per playable set of faces. Physical copies still count
 * separately in the posterior. Canonical hand order also settles heuristic ties. */
export function legalMoves(hand: readonly number[], trick: Play[], trump: Trump) {
  const sorted = [...hand].sort((a, b) => a - b);
  const seen = new Set<string>();
  return smallLegalPlays(sorted, trick, trump).filter((cards) => {
    const key = cards.map(face).join(",");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function playToEnd(
  deal: Deal,
  startTrick: Play[],
  firstSeat: number,
  firstMove: number[],
  trump: Trump,
  policyCache?: Map<string, number[]>,
): number {
  const hands = deal.map((hand) => [...hand]);
  let trick = [...startTrick];
  let seat = firstSeat;
  let move = firstMove;
  let captured = 0;
  while (true) {
    hands[seat] = hands[seat].filter((card) => !move.includes(card));
    trick.push({ seat, cards: move });
    if (trick.length === 4) {
      seat = winner(trick, trump);
      if (seat % 2 === firstSeat % 2)
        captured += points(trick.flatMap((play) => play.cards));
      if (hands[seat].length === 0) return captured;
      trick = [];
    } else {
      seat = (seat + 1) % 4;
    }
    // Cache only the information the continuation policy sees. The physical
    // cards in its answer must still belong to this particular simulated hand.
    const key = policyCache && [seat, hands[seat].join(","), ...trick.map(p => p.seat + ":" + p.cards.join(","))].join("/");
    const cached = key === undefined ? undefined : policyCache?.get(key);
    if (cached) move = cached;
    else {
      move = chooseHeuristicPlay(legalMoves(hands[seat], trick, trump), trick, trump, seat);
      if (key !== undefined) policyCache?.set(key, move);
    }
  }
}

/** One-step Bayesian rollout. Every candidate gets the same uniform posterior
 * over physical deals and the same deterministic continuation policy. */
export function evaluateRollout(
  observation: Observation,
  { openingSeat = 0, model = "suit-pair", ...limits }: ExactOptions & { openingSeat?: number; model?: InferenceModel } = {},
) {
  const deals = enumerateConsistentDeals(observation, model, limits);
  const { evaluatedDeals: consistentDeals, ...result } = scoreDeals(
    observation,
    openingSeat,
    deals,
    model,
  );
  return { ...result, consistentDeals };
}

/** Fixed-budget Monte Carlo; all root moves share every draw. No enumeration. */
export function evaluateSampledRollout(
  observation: Observation,
  {
    samples = 128,
    maxAttempts = samples * 1000,
    seed = 966,
    openingSeat = 0,
  }: {
    samples?: number;
    maxAttempts?: number;
    seed?: number;
    openingSeat?: number;
  } = {},
) {
  const { deals, stats } = sampleConsistentDeals(
    observation,
    "suit-pair",
    samples,
    maxAttempts,
    seededRandom(seed),
  );
  const { evaluatedDeals: sampledDeals, ...result } = scoreDeals(
    observation,
    openingSeat,
    deals,
    "suit-pair",
  );
  return { ...result, sampledDeals, attempts: stats.attempts };
}

function decisionContext(observation: Observation, openingSeat: number) {
  const { observer, hand, trump, history } = observation;
  if (!Number.isInteger(openingSeat) || openingSeat < 0 || openingSeat > 3)
    throw new Error("Opening seat must be a seat from 0 to 3.");
  let alreadyCaptured = 0;
  let turn = openingSeat;
  let currentTrick: Play[] = [];
  for (const observed of history) {
    const trick = observed.map((p) => ({ seat: p.seat, cards: [...p.cards] }));
    if (trick.length === 4) {
      turn = winner(trick, trump);
      if (turn % 2 === observer % 2)
        alreadyCaptured += points(trick.flatMap((play) => play.cards));
    } else {
      currentTrick = trick;
      turn = (trick[trick.length - 1].seat + 1) % 4;
    }
  }
  if (observation.handSizes.every((size) => size === 0))
    throw new Error("The hand is complete.");
  if (observer !== turn)
    throw new Error(
      `Seat ${turn} acts next; the observation is for seat ${observer}.`,
    );

  const moves = legalMoves(hand, currentTrick, trump);
  return { moves, alreadyCaptured, currentTrick };
}

function scoreDeals(observation: Observation, openingSeat: number, deals: Generator<Deal>, model: InferenceModel) {
  let deal = deals.next();
  if (deal.done) throw new InconsistentObservationError(model);
  const { observer, trump } = observation;
  const { moves, alreadyCaptured, currentTrick } = decisionContext(observation, openingSeat);
  const totals = moves.map(() => 0);
  let evaluatedDeals = 0;
  while (!deal.done) {
    for (const [index, move] of moves.entries()) {
      totals[index] += playToEnd(
        deal.value,
        currentTrick,
        observer,
        move,
        trump,
      );
    }
    evaluatedDeals++;
    deal = deals.next();
  }
  const scores = moves.map((cards, index) => ({
    cards,
    expectedTeamScore: alreadyCaptured + totals[index] / evaluatedDeals,
  }));
  // Use exact integer totals for ties. Choose the first canonical legal move.
  const best = totals.indexOf(Math.max(...totals));
  return { choice: moves[best], scores, alreadyCaptured, evaluatedDeals };
}

type MoveTotals = { count: number; sums: number[] };

function accumulate(totals: MoveTotals, outcomes: number[]) {
  totals.count++;
  for (let i = 0; i < outcomes.length; i++) totals.sums[i] += outcomes[i];
}

function summarizeMoves(numerators: bigint[], denominator: bigint) {
  const highest = numerators.reduce((best, value) => value > best ? value : best);
  return {
    expectedTeamPoints: numerators.map(value => Number(value) / Number(denominator)),
    best: numerators.flatMap((value, i) => value === highest ? [i] : []),
  };
}

/** Exact expected final team points, including all tied best moves. Each focal
 * card is a separate equal-owner comparison on the full model's support. */
export function compareMoveModels(
  observation: Observation,
  focalCards: readonly number[] = [],
  { openingSeat = 0, ...limits }: ExactOptions & { openingSeat?: number } = {},
) {
  const allocations = enumerateClassifiedDeals(observation, limits);
  let next = allocations.next();
  if (next.done) throw new InconsistentObservationError("frequency");
  const { observer, trump } = observation;
  const { moves, currentTrick, alreadyCaptured } = decisionContext(observation, openingSeat);
  const known = new Set([...observation.hand, ...observation.history.flatMap(t => t.flatMap(p => p.cards))]);
  const unseen = observation.deck.filter(c => !known.has(c));
  if (new Set(focalCards).size !== focalCards.length || focalCards.some(c =>
    !unseen.includes(c) || unseen.filter(other => face(other) === face(c)).length !== 1))
    throw new Error("Each focal card must be the only unseen copy of its face.");

  const emptyTotals = (): MoveTotals => ({ count: 0, sums: moves.map(() => 0) });
  const totals = { frequency: emptyTotals(), suit: emptyTotals(), "suit-pair": emptyTotals() };
  const byOwner = focalCards.map(() => Array.from({ length: 4 }, emptyTotals));
  const policyCache = new Map<string, number[]>();
  // Exchanging identical copies between seats cannot change a face-based play
  // or score. Cache outcomes, but still count every physical allocation.
  const outcomesByFaces = new Map<string, number[]>();
  while (!next.done) {
    const { hands, suit, pair } = next.value;
    const key = hands.map(h => h.map(face).join(",")).join("/");
    let outcomes = outcomesByFaces.get(key);
    if (!outcomes) {
      outcomes = moves.map(move => alreadyCaptured +
        playToEnd(hands, currentTrick, observer, move, trump, policyCache));
      outcomesByFaces.set(key, outcomes);
    }
    accumulate(totals.frequency, outcomes);
    if (suit) accumulate(totals.suit, outcomes);
    if (pair) {
      accumulate(totals["suit-pair"], outcomes);
      focalCards.forEach((card, i) => {
        const owner = hands.findIndex(hand => hand.includes(card));
        accumulate(byOwner[i][owner], outcomes);
      });
    }
    next = allocations.next();
  }
  function scoreModel(model: InferenceModel) {
    const { count, sums } = totals[model];
    if (!count) throw new InconsistentObservationError(model);
    return { deals: count, ...summarizeMoves(sums.map(BigInt), BigInt(count)) };
  }
  const models = Object.fromEntries(MODELS.map(model => [model, scoreModel(model)])) as
    Record<InferenceModel, ReturnType<typeof scoreModel>>;
  const equalOwners = focalCards.map((card, i) => {
    const groups = byOwner[i].filter(g => g.count > 0);
    // Each possible owner gets 1/k; deals within each owner remain uniform.
    // A common integer denominator makes exact ties immune to floating-point noise.
    const common = groups.reduce((product, g) => product * BigInt(g.count), BigInt(1));
    const sums = moves.map((_, m) => groups.reduce(
      (sum, g) => sum + BigInt(g.sums[m]) * (common / BigInt(g.count)), BigInt(0)));
    return { card, dealsBySeat: byOwner[i].map(g => g.count),
      ...summarizeMoves(sums, common * BigInt(groups.length)) };
  });
  return { moves, models, equalOwners };
}
