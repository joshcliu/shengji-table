import { effectiveSuit, face, pairs, winner } from "../game/engine.ts";
import type { Trump } from "../game/engine.ts";

export const MODELS = ["frequency", "suit", "suit-pair"] as const;
export type InferenceModel = (typeof MODELS)[number];
export type ObservedPlay = { seat: number; cards: readonly number[] };
export type Deal = number[][];

/** Complete public play history since the deal; only the final trick may be partial.
 * This first research profile has fixed trump, singles/pairs, and no bottom or bidding.
 * Card IDs use the engine's physical-copy encoding (0..107).
 */
export type Observation = {
  deck: readonly number[];
  trump: Trump;
  observer: number;
  hand: readonly number[];
  handSizes: readonly number[];
  history: readonly (readonly ObservedPlay[])[];
};
export type ExactOptions = { maxDeals?: number };
export type Posterior = {
  model: InferenceModel;
  candidateDeals: number;
  consistentDeals: number;
  /** Remaining physical card -> probability of ownership by seats 0..3. */
  cardOwnership: Record<number, number[]>;
  /** Remaining face -> seat -> probabilities of holding exactly 0, 1, 2 copies. */
  faceCounts: Record<number, number[][]>;
};
export class InconsistentObservationError extends Error {
  constructor(model: InferenceModel) {
    super(
      `No deals satisfy the ${model} model. Check the observation and rule profile.`,
    );
    this.name = "InconsistentObservationError";
  }
}
export class EnumerationLimitError extends Error {
  constructor(count: bigint, limit: number) {
    super(
      `Exact enumeration needs ${count} deals, exceeding maxDeals=${limit}. Use a smaller hand/history; no partial posterior was returned.`,
    );
    this.name = "EnumerationLimitError";
  }
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const isSeat = (n: number) => Number.isInteger(n) && n >= 0 && n < 4;
const isCard = (n: number) => Number.isInteger(n) && n >= 0 && n < 108;

type Prepared = {
  observation: Observation;
  remaining: number[];
  unknown: number[];
  faces: number[];
  hiddenSeats: number[];
};

function prepare(observation: Observation): Prepared {
  const { deck, trump, observer, hand, handSizes, history } = observation;
  check(isSeat(observer), "Observer must be a seat from 0 to 3.");
  check(
    Number.isInteger(trump.rank) &&
      trump.rank >= 2 &&
      trump.rank <= 14 &&
      [null, "S", "H", "D", "C"].includes(trump.suit),
    "Invalid fixed trump.",
  );
  check(
    deck.length > 0 && deck.every(isCard) && new Set(deck).size === deck.length,
    "Deck must contain unique physical card IDs from 0 to 107.",
  );
  check(
    handSizes.length === 4 &&
      handSizes.every((n) => Number.isInteger(n) && n >= 0),
    "Provide four nonnegative integer current hand sizes.",
  );
  check(
    hand.length === handSizes[observer],
    "Observer hand length must match its current hand size.",
  );
  const seen = new Set<number>();
  const take = (cards: readonly number[]) => {
    for (const card of cards) {
      check(
        deck.includes(card) && !seen.has(card),
        "Known cards must be in the deck and may appear only once across the hand and history.",
      );
      seen.add(card);
    }
  };
  take(hand);
  const playedCounts = [0, 0, 0, 0];
  let previousWinner: number | undefined;
  for (let i = 0; i < history.length; i++) {
    const trick = history[i];
    check(
      trick.length >= 1 &&
        trick.length <= 4 &&
        (i === history.length - 1 || trick.length === 4),
      "Only the final trick may be partial; tricks need one to four plays.",
    );
    const lead = trick[0];
    check(isSeat(lead.seat), "Invalid seat in history.");
    check(
      previousWinner === undefined || lead.seat === previousWinner,
      "The previous trick winner must lead the next trick.",
    );
    check(
      lead.cards.length === 1 ||
        (lead.cards.length === 2 &&
          face(lead.cards[0]) === face(lead.cards[1])),
      "The research profile only supports single or identical-pair leads.",
    );
    for (let j = 0; j < trick.length; j++) {
      const play = trick[j];
      check(
        play.seat === (lead.seat + j) % 4,
        "History seats must follow play order.",
      );
      check(
        play.cards.length === lead.cards.length,
        "All plays must match the lead's card count.",
      );
      take(play.cards);
      playedCounts[play.seat] += play.cards.length;
    }
    if (trick.length === 4)
      previousWinner = winner(
        trick.map((p) => ({ seat: p.seat, cards: [...p.cards] })),
        trump,
      );
  }
  const initialSizes = handSizes.map((n, seat) => n + playedCounts[seat]);
  check(
    initialSizes.every((n) => n === initialSizes[0]),
    "History must start at a balanced deal, with no omitted plays or bottom.",
  );
  check(
    handSizes.reduce((a, b) => a + b, 0) +
      playedCounts.reduce((a, b) => a + b, 0) ===
      deck.length,
    "Deck size must equal current hands plus all played cards; this profile has no bottom.",
  );
  const played = new Set(
    history.flatMap((t) => t.flatMap((p) => [...p.cards])),
  );
  const remaining = [...deck]
    .filter((c) => !played.has(c))
    .sort((a, b) => a - b);
  const unknown = remaining.filter((c) => !hand.includes(c));
  const hiddenSeats = [0, 1, 2, 3].filter((seat) => seat !== observer);
  return {
    observation,
    remaining,
    unknown,
    hiddenSeats,
    faces: [...new Set(remaining.map(face))],
  };
}

function exactSize(p: Prepared, options: ExactOptions): number {
  const maxDeals = options.maxDeals ?? 1_000_000;
  check(
    Number.isSafeInteger(maxDeals) && maxDeals > 0,
    "maxDeals must be a positive safe integer.",
  );
  // Multinomial count with integer arithmetic: hands are unordered, physical copies distinct.
  const factorial = (n: number) => {
    let f = BigInt(1);
    for (let i = 2; i <= n; i++) f *= BigInt(i);
    return f;
  };
  let count = factorial(p.unknown.length);
  for (const seat of p.hiddenSeats)
    count /= factorial(p.observation.handSizes[seat]);
  if (count > BigInt(maxDeals))
    throw new EnumerationLimitError(count, maxDeals);
  return Number(count);
}

/** Yields a mutable scratch deal; internal callers must consume it before advancing. */
function* allocations(p: Prepared): Generator<Deal> {
  const hands: Deal = Array.from({ length: 4 }, () => []);
  hands[p.observation.observer] = [...p.observation.hand];
  function* assign(i: number): Generator<Deal> {
    if (i === p.unknown.length) {
      yield hands;
      return;
    }
    for (const seat of p.hiddenSeats) {
      if (hands[seat].length >= p.observation.handSizes[seat]) continue;
      hands[seat].push(p.unknown[i]);
      yield* assign(i + 1);
      hands[seat].pop();
    }
  }
  yield* assign(0);
}

/** Undo public plays to test obligations against the hand at that exact decision. */
function constraints(
  observation: Observation,
  remainingHands: Deal,
): { suit: boolean; pair: boolean } {
  const hands = remainingHands.map((h) => [...h]);
  let pair = true;
  for (let i = observation.history.length - 1; i >= 0; i--) {
    const trick = observation.history[i];
    const lead = trick[0].cards;
    const led = effectiveSuit(lead[0], observation.trump);
    for (let j = trick.length - 1; j >= 0; j--) {
      const play = trick[j];
      hands[play.seat].push(...play.cards);
      if (j === 0) continue;
      const available = hands[play.seat].filter(
        (c) => effectiveSuit(c, observation.trump) === led,
      );
      const follow = play.cards.filter(
        (c) => effectiveSuit(c, observation.trump) === led,
      );
      if (follow.length !== Math.min(lead.length, available.length))
        return { suit: false, pair: false };
      const requiredPairs = Math.min(
        pairs([...lead]).length,
        pairs(available).length,
        Math.floor(lead.length / 2),
      );
      if (pairs(follow).length < requiredPairs) pair = false;
    }
  }
  return { suit: true, pair };
}

function accepts(model: InferenceModel, c: { suit: boolean; pair: boolean }) {
  return model === "frequency" || (c.suit && (model === "suit" || c.pair));
}

/** Debugging/exact-reference API. Each returned deal is independent and contains current hands. */
export function* enumerateConsistentDeals(
  observation: Observation,
  model: InferenceModel,
  options: ExactOptions = {},
): Generator<Deal> {
  check(MODELS.includes(model), "Unknown inference model.");
  const p = prepare(observation);
  exactSize(p, options);
  for (const hands of allocations(p)) {
    if (
      model === "frequency" ||
      accepts(model, constraints(observation, hands))
    )
      yield hands.map((h) => [...h]);
  }
}

/** Enumerate the common physical-deal prior once when comparing nested models. */
export function* enumerateClassifiedDeals(observation: Observation, options: ExactOptions = {}) {
  const prepared = prepare(observation);
  exactSize(prepared, options);
  for (const hands of allocations(prepared)) {
    const { suit, pair } = constraints(observation, hands);
    yield { hands: hands.map(hand => [...hand]), suit, pair };
  }
}

/** Uniform proposals over capacity-respecting physical deals, conditioned on public legality.
 * Failure to fill the budget does not prove that the observation is impossible. */
export function sampleConsistentDeals(
  observation: Observation,
  model: InferenceModel,
  samples: number,
  maxAttempts: number,
  random: () => number,
) {
  check(MODELS.includes(model), "Unknown inference model.");
  check(
    Number.isSafeInteger(samples) &&
      samples > 0 &&
      Number.isSafeInteger(maxAttempts) &&
      maxAttempts >= samples,
    "Supply a positive sample count and an attempt limit at least as large.",
  );
  const p = prepare(observation);
  const stats = { attempts: 0, accepted: 0 };
  function* draw(): Generator<Deal> {
    while (stats.accepted < samples && stats.attempts < maxAttempts) {
      stats.attempts++;
      const shuffled = [...p.unknown];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      const hands: Deal = [[], [], [], []];
      hands[observation.observer] = [...observation.hand];
      let offset = 0;
      for (const seat of p.hiddenSeats) {
        const size = observation.handSizes[seat];
        hands[seat] = shuffled.slice(offset, offset + size);
        offset += size;
      }
      if (
        model !== "frequency" &&
        !accepts(model, constraints(observation, hands))
      )
        continue;
      stats.accepted++;
      yield hands;
    }
    if (stats.accepted < samples)
      throw new Error(
        "Sampling budget exhausted: accepted " +
          stats.accepted +
          "/" +
          samples +
          " deals in " +
          stats.attempts +
          " attempts.",
      );
  }
  return { deals: draw(), stats };
}

function run(
  observation: Observation,
  models: readonly InferenceModel[],
  options: ExactOptions,
): Posterior[] {
  const p = prepare(observation);
  const candidateDeals = exactSize(p, options);
  const results = models.map(
    (model) =>
      ({
        model,
        candidateDeals,
        consistentDeals: 0,
        cardOwnership: Object.fromEntries(
          p.remaining.map((c) => [c, [0, 0, 0, 0]]),
        ),
        faceCounts: Object.fromEntries(
          p.faces.map((f) => [f, Array.from({ length: 4 }, () => [0, 0, 0])]),
        ),
      }) satisfies Posterior,
  );
  for (const hands of allocations(p)) {
    const c = models.every((m) => m === "frequency")
      ? { suit: true, pair: true }
      : constraints(observation, hands);
    for (const result of results) {
      if (!accepts(result.model, c)) continue;
      result.consistentDeals++;
      for (let seat = 0; seat < 4; seat++) {
        const counts = new Map<number, number>();
        for (const card of hands[seat]) {
          result.cardOwnership[card][seat]++;
          counts.set(face(card), (counts.get(face(card)) ?? 0) + 1);
        }
        for (const f of p.faces)
          result.faceCounts[f][seat][counts.get(f) ?? 0]++;
      }
    }
  }
  for (const result of results) {
    if (!result.consistentDeals)
      throw new InconsistentObservationError(result.model);
    for (const row of Object.values(result.cardOwnership))
      for (let i = 0; i < row.length; i++) row[i] /= result.consistentDeals;
    for (const seats of Object.values(result.faceCounts))
      for (const row of seats)
        for (let i = 0; i < row.length; i++) row[i] /= result.consistentDeals;
  }
  return results;
}

export function inferExact(
  observation: Observation,
  model: InferenceModel,
  options: ExactOptions = {},
): Posterior {
  check(MODELS.includes(model), "Unknown inference model.");
  return run(observation, [model], options)[0];
}

/** One enumeration, three nested constraint sets; no action-policy likelihoods. */
export function compareModelsExact(
  observation: Observation,
  options: ExactOptions = {},
): Record<InferenceModel, Posterior> {
  return Object.fromEntries(
    run(observation, MODELS, options).map((p) => [p.model, p]),
  ) as Record<InferenceModel, Posterior>;
}

/** Offline scoring only: never pass these ground-truth hands into inference.
 * Query set = all three hidden seats x faces with at least one unseen copy.
 * Presence Brier is binary. Count Brier sums errors over counts 0/1/2 (range 0..2).
 */
export function scoreHiddenFaces(
  observation: Observation,
  posterior: Pick<Posterior, "faceCounts">,
  truth: readonly (readonly number[])[],
) {
  const p = prepare(observation);
  check(
    truth.length === 4 &&
      truth.every((h, s) => h.length === observation.handSizes[s]),
    "Ground truth has incorrect hand sizes.",
  );
  const flattened = truth.flat();
  check(
    flattened.length === p.remaining.length &&
      new Set(flattened).size === flattened.length &&
      flattened.every((c) => p.remaining.includes(c)),
    "Ground truth must partition all remaining cards.",
  );
  check(
    observation.hand.every((c) => truth[observation.observer].includes(c)),
    "Ground truth disagrees with the observer hand.",
  );
  const legal = constraints(
    observation,
    truth.map((h) => [...h]),
  );
  check(
    legal.suit && legal.pair,
    "Ground truth contradicts observed play under the full research rules.",
  );
  let presence = 0,
    count = 0,
    queries = 0;
  for (const f of new Set(p.unknown.map(face)))
    for (const seat of p.hiddenSeats) {
      const probabilities = posterior.faceCounts[f]?.[seat];
      check(probabilities?.length === 3, "Posterior is missing a scored face.");
      const actual = truth[seat].filter((c) => face(c) === f).length;
      presence +=
        (probabilities[1] + probabilities[2] - Number(actual > 0)) ** 2;
      count += probabilities.reduce(
        (sum, probability, k) =>
          sum + (probability - Number(actual === k)) ** 2,
        0,
      );
      queries++;
    }
  return {
    queries,
    presenceBrier: queries ? presence / queries : null,
    countBrier: queries ? count / queries : null,
  };
}
