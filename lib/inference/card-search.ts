import {
  applyAction,
  botAction,
  candidatePlays,
  canCompletePlay,
  chooseHeuristicPlay,
  face,
  effectiveSuit,
  RULES_VERSION,
  resolveThrow,
  shape,
  strength,
} from "../game/engine.ts";
import type { Game } from "../game/engine.ts";
import { prepareCardSampler } from "./card-belief.ts";
import type { PlayObservation } from "./card-belief.ts";
import { seededRandom } from "./scenarios.ts";

const moveKey = (cards: number[]) =>
  cards
    .map(face)
    .sort((a, b) => a - b)
    .join(",");
export function cardPlayCandidates(o: PlayObservation, limit: number) {
  const hand = [...o.hand].sort((a, b) => a - b);
  const lead = o.trick[0]?.cards ?? [];
  const base = candidatePlays(hand, o.trick, o.trump);
  const preferred = chooseHeuristicPlay(base, o.trick, o.trump, o.turn);
  const moves = new Map<string, number[]>();
  const add = (cards: number[]) => moves.set(moveKey(cards), cards);
  add(preferred);
  for (const cards of base) if (!moves.has(moveKey(cards))) add(cards);
  const cap = Math.max(limit, moves.size);
  let exhaustive = true;
  function offer(cards: number[]) {
    if (moves.has(moveKey(cards))) return true;
    if (moves.size === cap) {
      exhaustive = false;
      return false;
    }
    add([...cards]);
    return true;
  }
  // Give promising top-card throws a slot before filling the remaining budget.
  if (!lead.length) {
    for (const suit of new Set(hand.map((c) => effectiveSuit(c, o.trump)))) {
      const same = hand
        .filter((c) => effectiveSuit(c, o.trump) === suit)
        .sort((a, b) => strength(b, o.trump) - strength(a, o.trump) || a - b);
      for (const size of [2, 3, same.length])
        if (size <= same.length && size >= 2) offer(same.slice(0, size));
    }
  }
  function visit(start: number, staged: number[]): boolean {
    if (
      staged.length &&
      (!lead.length || staged.length === lead.length) &&
      !offer(staged)
    )
      return false;
    if (lead.length && staged.length === lead.length) return true;
    for (let i = start; i < hand.length; i++) {
      if (lead.length && hand.length - i < lead.length - staged.length) break;
      if (i > start && face(hand[i]) === face(hand[i - 1])) continue;
      const next = [...staged, hand[i]];
      if (canCompletePlay(hand, next, lead, o.trump) && !visit(i + 1, next))
        return false;
    }
    return true;
  }
  visit(0, []);
  return { moves: [...moves.values()], exhaustive };
}

function playOut(
  o: PlayObservation,
  hands: number[][],
  bottom: number[],
  cards: number[],
) {
  // Only simulated hidden hands are installed here. The engine can adjudicate
  // a throw; the seat policy sees only its own hand and the public trick.
  const g: Game = {
    phase: "play",
    rulesVersion: RULES_VERSION,
    round: o.round,
    dealer: o.dealer,
    turn: o.turn,
    levels: [...o.levels],
    trump: o.trump,
    // The engine replaces a played hand with its remaining cards.
    hands: [...hands],
    initialHands: [],
    kitty: bottom,
    originalKitty: [],
    exposedKitty: [],
    bid: null,
    passes: 0,
    trick: [...o.trick],
    tricks: [],
    points: [...o.points],
    events: [],
    nextAt: 0,
    result: null,
  };
  applyAction(g, g.turn, { type: "play", cards }, 0);
  while (g.phase === "play")
    applyAction(g, g.turn, botAction(g, g.hands[g.turn], g.turn), 0);
  return g.result!;
}

export function searchCardPlay(
  o: PlayObservation,
  {
    samples = 64,
    seed = 966,
    candidateLimit = 32,
    maxAttempts = samples * 100,
    objective = "levels",
  }: {
    samples?: number;
    seed?: number;
    candidateLimit?: number;
    maxAttempts?: number;
    objective?: "levels" | "wins";
  } = {},
) {
  if (
    ![samples, candidateLimit, maxAttempts].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    maxAttempts < samples ||
    !Number.isSafeInteger(seed)
  )
    throw Error(
      "Specify positive sample and candidate budgets and enough attempts.",
    );
  const { moves, exhaustive } = cardPlayCandidates(o, candidateLimit);
  const rows = moves.map((cards) => ({
    cards,
    expectedAttackingPoints: 0,
    expectedNetLevels: 0,
    roundWinProbability: 0,
  }));
  const draw = prepareCardSampler(o),
    random = seededRandom(seed);
  const team = o.turn % 2,
    attacking = team !== o.dealer % 2;
  const throws = new Set(
    moves.filter(
      (cards) => !o.trick.length && shape(cards, o.trump) === "throw",
    ),
  );
  let accepted = 0,
    attempts = 0;
  while (accepted < samples && attempts < maxAttempts) {
    attempts++;
    const world = draw(random);
    if (!world) continue;
    accepted++;
    for (const hand of world.hands) hand.sort((a, b) => a - b);
    // Several failed throws can reduce to the same lead in this deal. Their
    // continuation policies see the same hands and trick and score identically.
    const results = new Map<string, NonNullable<Game["result"]>>();
    for (const row of rows) {
      const cards = throws.has(row.cards)
        ? resolveThrow(row.cards, world.hands, o.turn, o.trump)
        : row.cards;
      const key = cards.join(",");
      let r = results.get(key);
      if (!r) {
        r = playOut(o, world.hands, world.bottom, cards);
        results.set(key, r);
      }
      const won = r.winner === team;
      row.expectedNetLevels += won ? r.advance : -r.advance;
      row.roundWinProbability += Number(won);
      row.expectedAttackingPoints += r.points;
    }
  }
  if (accepted < samples)
    throw Error(
      `Accepted ${accepted}/${samples} sampled deals in ${attempts} attempts after checking public throws.`,
    );
  for (const row of rows) {
    row.expectedNetLevels /= samples;
    row.roundWinProbability /= samples;
    row.expectedAttackingPoints /= samples;
  }
  rows.sort((a, b) => {
    const levels = b.expectedNetLevels - a.expectedNetLevels;
    const wins = b.roundWinProbability - a.roundWinProbability;
    return (
      (objective === "wins" ? wins || levels : levels || wins) ||
      (attacking ? 1 : -1) *
        (b.expectedAttackingPoints - a.expectedAttackingPoints)
    );
  });
  return {
    choice: rows[0].cards,
    scores: rows,
    samples: accepted,
    attempts,
    exhaustive,
  };
}
