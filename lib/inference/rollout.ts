import { chooseHeuristicPlay, face, points, winner } from "../game/engine.ts";
import type { Play, Trump } from "../game/engine.ts";
import {
  enumerateConsistentDeals,
  sampleConsistentDeals,
  InconsistentObservationError,
} from "./exact.ts";
import type { Deal, ExactOptions, Observation } from "./exact.ts";
import { seededRandom, smallLegalPlays } from "./scenarios.ts";

/** One representative per playable set of faces. Physical copies still count
 * separately in the posterior. Canonical hand order also settles heuristic ties. */
function legalMoves(hand: number[], trick: Play[], trump: Trump) {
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
    const legal = legalMoves(hands[seat], trick, trump);
    move = chooseHeuristicPlay(legal, trick, trump, seat);
  }
}

/** One-step Bayesian rollout. Every candidate gets the same uniform posterior
 * over physical deals and the same deterministic continuation policy. */
export function evaluateRollout(
  observation: Observation,
  { openingSeat = 0, ...limits }: ExactOptions & { openingSeat?: number } = {},
) {
  const deals = enumerateConsistentDeals(observation, "suit-pair", limits);
  const { evaluatedDeals: consistentDeals, ...result } = scoreDeals(
    observation,
    openingSeat,
    deals,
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
  );
  return { ...result, sampledDeals, attempts: stats.attempts };
}

function scoreDeals(
  observation: Observation,
  openingSeat: number,
  deals: Generator<Deal>,
) {
  const { observer, hand, trump, history } = observation;
  if (!Number.isInteger(openingSeat) || openingSeat < 0 || openingSeat > 3)
    throw new Error("Opening seat must be a seat from 0 to 3.");
  let deal = deals.next();
  if (deal.done) throw new InconsistentObservationError("suit-pair");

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

  const moves = legalMoves([...hand], currentTrick, trump);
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
