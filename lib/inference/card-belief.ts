import {
  effectiveSuit,
  face,
  pairs,
  resolveThrow,
  shape,
  strength,
  throwComponents,
} from "../game/engine.ts";
import type { Game, Play } from "../game/engine.ts";
import type { InferenceModel } from "./exact.ts";

export type PlayObservation = Pick<
  Game,
  | "trump"
  | "round"
  | "dealer"
  | "turn"
  | "levels"
  | "points"
  | "trick"
  | "tricks"
  | "exposedKitty"
> & {
  hand: number[];
  sizes: number[];
  knownBottom: number[] | null;
  calls: Play[];
  // Keyed by the first card that actually left the hand on the reduced lead.
  failedThrows: Record<number, number[]>;
};

/** The search entry point receives only the seat whose turn it is. */
export function observeCardPlay(game: Game): PlayObservation {
  if (game.phase !== "play")
    throw Error("Card play begins after the dealer buries.");
  const calls: Play[] = [];
  const failedThrows: Record<number, number[]> = {};
  let attempt: number[] | undefined;
  for (const event of game.events) {
    if (event.type === "bid")
      calls.push({ seat: event.seat!, cards: event.cards! });
    if (event.type === "failed-throw") attempt = event.cards;
    if (attempt && event.type === "play") {
      failedThrows[event.cards![0]] = attempt;
      attempt = undefined;
    }
  }
  const {
    trump,
    round,
    dealer,
    turn,
    levels,
    points,
    trick,
    tricks,
    exposedKitty,
  } = game;
  return structuredClone({
    trump,
    round,
    dealer,
    turn,
    levels,
    points,
    trick,
    tricks,
    exposedKitty,
    hand: game.hands[turn],
    sizes: game.hands.map((h) => h.length),
    knownBottom: dealer === turn ? game.kitty : null,
    calls,
    failedThrows,
  });
}

const BOTTOM = 4;
const deck = Array.from({ length: 108 }, (_, i) => i);
const factorial = [1];
for (let i = 1; i <= 108; i++) factorial.push(factorial[i - 1] * i);
const bit = (zone: number) => 1 << zone;

/** Draw joint current hands and bottom uniformly conditional on hard public evidence.
 * Count feasible completions (up to floating-point precision) before assigning each copy. */
export function prepareCardSampler(o: PlayObservation) {
  return preparePlayDistribution(o, "table").draw;
}

/** The research models share exposed ownership (including cards shown in a
 * reduced throw). Only the live table model also infers from throw outcomes. */
export function preparePlayDistribution(o: PlayObservation, model: InferenceModel | "table") {
  const history = [
    ...o.tricks.map((t) => t.plays),
    ...(o.trick.length ? [o.trick] : []),
  ];
  const played = new Set(history.flat().flatMap((p) => p.cards));
  const known = new Set([...played, ...o.hand, ...(o.knownBottom ?? [])]);
  const unknown = deck.filter((c) => !known.has(c));
  const capacities = [...o.sizes, o.knownBottom ? 0 : 8];
  capacities[o.turn] = 0;
  if (
    o.hand.length !== o.sizes[o.turn] ||
    capacities.reduce((a, b) => a + b, 0) !== unknown.length
  )
    throw Error(
      "Play history, hand and bottom must account for all 108 cards.",
    );
  const active = capacities.reduce(
    (mask, n, z) => (n ? mask | bit(z) : mask),
    0,
  );
  const allowed = deck.map(() => active);
  const noPair = Array<number>(54).fill(0);
  for (const call of o.calls)
    for (const c of call.cards)
      allowed[c] &= bit(call.seat) | (call.seat === o.dealer ? bit(BOTTOM) : 0);
  for (const c of o.exposedKitty) allowed[c] &= bit(o.dealer) | bit(BOTTOM);
  const later: number[][] = [[], [], [], []];
  const throws: { attempt: number[]; lead: Play; later: number[][] }[] = [];
  const suits = deck.map((c) => effectiveSuit(c, o.trump));
  for (const trick of [...history].reverse()) {
    const lead = trick[0],
      led = suits[lead.cards[0]],
      requiredPairs = pairs(lead.cards).length;
    for (const play of [...trick].reverse()) {
      const { seat, cards } = play;
      later[seat].push(...cards);
      if (play === lead) continue;
      const follow = cards.filter((c) => suits[c] === led);
      if (model !== "frequency" && follow.length < lead.cards.length)
        for (const c of unknown) if (suits[c] === led) allowed[c] &= ~bit(seat);
      if ((model === "suit-pair" || model === "table") && pairs(follow).length < requiredPairs) {
        // All pairs in this suit then held were used. A remaining copy therefore
        // cannot be paired with another remaining copy or a subsequently shown one.
        for (const c of unknown)
          if (suits[c] === led) noPair[face(c)] |= bit(seat);
        for (const c of later[seat])
          if (suits[c] === led) allowed[c ^ 1] &= ~bit(seat);
      }
    }
    const attempt = o.failedThrows[lead.cards[0]] ?? lead.cards;
    if (shape(attempt, o.trump) === "throw") {
      for (const card of attempt) allowed[card] &= bit(lead.seat);
      if (model !== "table") continue;
      // Every component before the one forced out was unbeatable. On a
      // successful throw the same is true of every component.
      const failed = attempt.length !== lead.cards.length;
      for (const unit of throwComponents(attempt, o.trump)) {
        if (
          failed &&
          unit.length === lead.cards.length &&
          unit.every((c) => lead.cards.includes(c))
        )
          break;
        for (const c of unknown) {
          if (
            suits[c] !== led ||
            strength(c, o.trump) <= strength(unit[0], o.trump)
          )
            continue;
          if (unit.length === 1) allowed[c] &= bit(lead.seat) | bit(BOTTOM);
          else
            for (let seat = 0; seat < 4; seat++)
              if (seat !== lead.seat) {
                noPair[face(c)] |= bit(seat);
                if (later[seat].includes(c ^ 1)) allowed[c] &= ~bit(seat);
              }
        }
      }
      throws.push({ attempt, lead, later: later.map((h) => [...h]) });
    }
  }

  // Keep copies of each face adjacent. Process constrained faces first so a
  // completely free suffix can use its multinomial count directly.
  const constrained = new Set(
    unknown
      .filter((c) => allowed[c] !== active || (noPair[face(c)] & active) !== 0)
      .map(face),
  );
  unknown.sort(
    (a, b) =>
      Number(constrained.has(face(b))) - Number(constrained.has(face(a))) ||
      a - b,
  );
  const freeFrom = unknown.findIndex((c) => !constrained.has(face(c)));
  const weights = capacities.map((_, z) =>
    capacities.slice(0, z).reduce((w, n) => w * (n + 1), 1),
  );
  const memo = new Map<number, number>();
  function forbiddenNext(i: number, z: number) {
    return i + 1 < unknown.length &&
      face(unknown[i]) === face(unknown[i + 1]) &&
      noPair[face(unknown[i])] & bit(z)
      ? z
      : -1;
  }
  function count(i: number, left: number[], forbidden: number): number {
    if (i === unknown.length) return 1;
    if (freeFrom !== -1 && i >= freeFrom)
      return left.reduce(
        (w, n) => w / factorial[n],
        factorial[unknown.length - i],
      );
    const key =
      6 * left.reduce((sum, n, z) => sum + n * weights[z], 0) + forbidden + 1;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let total = 0;
    for (let z = 0; z < 5; z++)
      if (left[z] && z !== forbidden && allowed[unknown[i]] & bit(z)) {
        left[z]--;
        total += count(i + 1, left, forbiddenNext(i, z));
        left[z]++;
      }
    memo.set(key, total);
    return total;
  }
  if (!count(0, [...capacities], -1))
    throw Error(
      "No allocation satisfies the known cards and following obligations.",
    );
  // For coupling the nested research distributions: ownership, hand sizes and
  // exposed cards already hold in draws from the preceding model.
  function acceptsFollowing(hands: number[][]) {
    for (const seat of [0, 1, 2, 3]) {
      if (seat === o.turn) continue;
      const seen = new Set<number>();
      for (const c of hands[seat]) {
        if (!(allowed[c] & bit(seat))) return false;
        const f = face(c);
        if ((noPair[f] & bit(seat)) && seen.has(f)) return false;
        seen.add(f);
      }
    }
    return true;
  }
  function draw(random: () => number) {
    const zones = [[], [], [], [], []] as number[][];
    zones[o.turn] = [...o.hand];
    if (o.knownBottom) zones[BOTTOM] = [...o.knownBottom];
    const left = [...capacities];
    let forbidden = -1;
    for (const [i, card] of unknown.entries()) {
      let ticket = random() * count(i, left, forbidden);
      let picked = -1;
      for (let z = 0; z < 5; z++)
        if (left[z] && z !== forbidden && allowed[card] & bit(z)) {
          left[z]--;
          const weight = count(i + 1, left, forbiddenNext(i, z));
          left[z]++;
          if (weight > 0) picked = z;
          ticket -= weight;
          if (ticket < 0) break;
        }
      if (picked < 0) throw Error("No feasible continuation in deal sampler.");
      zones[picked].push(card);
      left[picked]--;
      forbidden = forbiddenNext(i, picked);
    }
    const hands = zones.slice(0, 4);
    for (const { attempt, lead, later } of throws) {
      const atLead = hands.map((h, z) => [...h, ...later[z]]);
      const actual = resolveThrow(attempt, atLead, lead.seat, o.trump);
      if (
        actual.length !== lead.cards.length ||
        !actual.every((c) => lead.cards.includes(c))
      )
        return null;
    }
    return { hands, bottom: zones[BOTTOM] };
  }
  return {draw, acceptsFollowing};
}
