import {
  applyAction,
  botAction,
  candidatePlays,
  canCompletePlay,
  chooseHeuristicPlay,
  face,
  effectiveSuit,
  points,
  RULES_VERSION,
  resolveThrow,
  shape,
  strength,
} from "../game/engine.ts";
import type { Game } from "../game/engine.ts";
import {
  preparePartnershipPolicy,
  publicCounts,
  topThrows,
} from "./partnership-play.ts";
import { prepareCardSampler } from "./card-belief.ts";
import type { PlayObservation } from "./card-belief.ts";
import { seededRandom } from "./scenarios.ts";

const moveKey = (cards: number[]) =>
  cards
    .map(face)
    .sort((a, b) => a - b)
    .join(",");
export function cardPlayCandidates(
  o: PlayObservation,
  limit: number,
  partnership = false,
) {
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
    if (partnership)
      for (const cards of topThrows(
        hand,
        publicCounts(o.tricks, o.trick),
        o.knownBottom ?? [],
        o.trump,
      ))
        offer(cards);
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
  choose: ReturnType<typeof preparePartnershipPolicy> | null,
  publicRemaining: Uint8Array | null,
  tacticalSeats: number,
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
  const remaining = publicRemaining?.slice();
  const play = (move: number[]) => {
    applyAction(g, g.turn, { type: "play", cards: move }, 0);
    // Only the root can attempt a throw; the caller already resolved it.
    if (remaining) for (const c of move) remaining[face(c)]--;
  };
  play(cards);
  while (g.phase === "play") {
    const move =
      choose && remaining && tacticalSeats & (1 << g.turn)
        ? choose(
            g.hands[g.turn],
            g.trick,
            g.turn,
            remaining,
            g.turn === g.dealer ? g.kitty : [],
          )
        : botAction(g, g.hands[g.turn], g.turn).cards!;
    play(move);
  }
  return g.result!;
}

/** Full-round heuristic values on one hypothetical deal, in attacking points.
 * If several attempted throws resolve to the same lead, reuse the continuation. */
export function prepareHeuristicRollouts(o: PlayObservation, moves: number[][]) {
  const throws = moves.map(cards => !o.trick.length && shape(cards, o.trump) === "throw");
  return (hands: number[][], bottom: number[]) => {
    for (const hand of hands) hand.sort((a, b) => a - b);
    const scores = new Map<string, number>();
    return moves.map((cards, i) => {
      const actual = throws[i] ? resolveThrow(cards, hands, o.turn, o.trump) : cards;
      const key = actual.join(",");
      let score = scores.get(key);
      if (score === undefined) {
        score = playOut(o, hands, bottom, actual, null, null, 0).points;
        scores.set(key, score);
      }
      return score;
    });
  };
}

export function searchCardPlay(
  o: PlayObservation,
  {
    samples = 64,
    seed = 966,
    candidateLimit = 32,
    maxAttempts = samples * 100,
    objective = "levels",
    policy = "v1",
    knownHeuristics = 0,
  }: {
    samples?: number;
    seed?: number;
    candidateLimit?: number;
    maxAttempts?: number;
    objective?: "levels" | "wins";
    policy?: "v1" | "partnership";
    // Bitmask of public seats explicitly occupied by the legacy heuristic.
    knownHeuristics?: number;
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
  const { moves, exhaustive } = cardPlayCandidates(
    o,
    candidateLimit,
    policy === "partnership",
  );
  const rows = moves.map((cards) => ({
    cards,
    expectedAttackingPoints: 0,
    expectedNetLevels: 0,
    roundWinProbability: 0,
    failedThrowRate: 0,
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
  const partnership = policy === "partnership";
  const choose = partnership ? preparePartnershipPolicy(o.trump) : null;
  const remaining = partnership ? publicCounts(o.tricks, o.trick) : null;
  const tacticalRank = new Map<string, number>();
  if (choose && remaining)
    choose(
      o.hand,
      o.trick,
      o.turn,
      remaining,
      o.knownBottom ?? [],
      (cards, score) => tacticalRank.set(moveKey(cards), score),
    );
  const tacticalSamples: number[][] = rows.map(() => []);
  // A buried card is usually a low side card. Select among several complete,
  // legal worlds so every public constraint (including revealed calls) still holds.
  // The uniform component leaves room for a dealer burying points deliberately.
  const bottomWeight = (cards: number[]) => {
    let trumps = 0,
      power = 0;
    for (const c of cards) {
      trumps += Number(effectiveSuit(c, o.trump) === "T");
      power += strength(c, o.trump);
    }
    return (
      0.003 + Math.exp(-0.105 * points(cards) - 0.68 * trumps - 0.027 * power)
    );
  };
  let accepted = 0,
    attempts = 0;
  while (accepted < samples && attempts < maxAttempts) {
    attempts++;
    let world = draw(random);
    if (world && partnership && !o.knownBottom) {
      let weight = bottomWeight(world.bottom);
      for (
        let i = 1;
        i < 6 && attempts < maxAttempts - (samples - accepted - 1);
        i++
      ) {
        attempts++;
        const alternative = draw(random);
        if (!alternative) continue;
        const w = bottomWeight(alternative.bottom);
        weight += w;
        if (random() * weight < w) world = alternative;
      }
    }
    if (!world) continue;
    accepted++;
    for (const hand of world.hands) hand.sort((a, b) => a - b);
    // Several failed throws can reduce to the same lead in this deal. Their
    // continuation policies see the same hands and trick and score identically.
    const rolloutTeam = team === 0 ? 5 : 10;
    const styleMix =
      accepted % 3 === 0 ? 15 : accepted % 3 === 1 ? rolloutTeam : 0;
    const tacticalSeats = styleMix & ~knownHeuristics;
    const results = new Map<string, NonNullable<Game["result"]>>();
    for (const [i, row] of rows.entries()) {
      const cards = throws.has(row.cards)
        ? resolveThrow(row.cards, world.hands, o.turn, o.trump)
        : row.cards;
      if (cards.length < row.cards.length) row.failedThrowRate++;
      const key = cards.join(",");
      let r = results.get(key);
      if (!r) {
        r = playOut(
          o,
          world.hands,
          world.bottom,
          cards,
          choose,
          remaining,
          tacticalSeats,
        );
        results.set(key, r);
      }
      const won = r.winner === team;
      const levels = won ? r.advance : -r.advance;
      row.expectedNetLevels += levels;
      if (partnership) tacticalSamples[i].push(levels);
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
    row.failedThrowRate /= samples;
  }
  const sampleValues = new Map(rows.map((r, i) => [r, tacticalSamples[i]]));
  rows.sort((a, b) => {
    // A failed throw exposes cards to the table. Rollout seats do not model
    // this information exchange, so charge a small explicit risk premium.
    const risk = partnership
      ? 0.1 * (b.failedThrowRate - a.failedThrowRate)
      : 0;
    const levels = b.expectedNetLevels - a.expectedNetLevels - risk;
    const wins = b.roundWinProbability - a.roundWinProbability;
    return (
      (objective === "wins" ? wins || levels : levels || wins) ||
      (attacking ? 1 : -1) *
        (b.expectedAttackingPoints - a.expectedAttackingPoints)
    );
  });
  let choice = rows[0];
  if (partnership && samples > 1) {
    // Prefer the best conventional move among choices within one paired
    // simulation standard error of the search leader. Each comparison uses
    // outcomes on identical worlds, including the same continuation policies.
    const leader = choice,
      a = sampleValues.get(leader)!;
    let bestRank = tacticalRank.get(moveKey(leader.cards)) ?? -Infinity;
    for (const tactic of rows) {
      const rank = tacticalRank.get(moveKey(tactic.cards)) ?? -Infinity;
      if (rank <= bestRank) continue;
      const b = sampleValues.get(tactic)!;
      const gap = leader.expectedNetLevels - tactic.expectedNetLevels;
      const variance =
        a.reduce((sum, level, i) => sum + (level - b[i] - gap) ** 2, 0) /
        (samples - 1);
      if (gap - 0.1 * leader.failedThrowRate <= Math.sqrt(variance / samples)) {
        choice = tactic;
        bestRank = rank;
      }
    }
  }
  return {
    choice: choice.cards,
    scores: rows,
    samples: accepted,
    attempts,
    exhaustive,
  };
}
