import {
  beats,
  candidatePlays,
  effectiveSuit,
  face,
  points,
  strength,
  winningPlay,
  type Play,
  type Trick,
  type Trump,
} from "../game/engine.ts";

// One counter per face. A seat can remove its own hand and its known bottom
// from the outstanding cards. It cannot inspect a simulated opponent's hand.
export function publicCounts(tricks: Trick[], trick: Play[]) {
  const copies = new Uint8Array(54).fill(2);
  for (const t of tricks)
    for (const p of t.plays) for (const c of p.cards) copies[face(c)]--;
  for (const p of trick) for (const c of p.cards) copies[face(c)]--;
  return copies;
}

function powers(trump: Trump) {
  return Array.from({ length: 54 }, (_, f) => {
    const s = effectiveSuit(f * 2, trump);
    const group = ["S", "H", "D", "C", "T"].indexOf(s);
    return group * 16 + strength(f * 2, trump);
  });
}

export function preparePartnershipPolicy(trump: Trump) {
  const power = powers(trump);
  return function choose(
    hand: number[],
    trick: Play[],
    seat: number,
    outstanding: Uint8Array,
    knownBottom: number[],
    rate?: (cards: number[], score: number) => void,
  ) {
    const moves = candidatePlays(hand, trick, trump);
    if (moves.length === 1) {
      rate?.(moves[0], 0);
      return moves[0];
    }
    const others = outstanding.slice();
    const owned = new Uint8Array(54);
    for (const c of hand) {
      owned[face(c)]++;
      others[face(c)]--;
    }
    for (const c of knownBottom) others[face(c)]--;
    const singles = new Uint8Array(80),
      pairs = new Uint8Array(80);
    for (let f = 0; f < 54; f++) {
      singles[power[f]] += others[f];
      pairs[power[f]] += Number(others[f] === 2);
    }
    // Convert counts at each rank to numbers of strictly stronger units.
    for (let i = 0; i < 80; i += 16) {
      let s = 0,
        p = 0;
      for (let j = i + 15; j >= i; j--) {
        const ns = singles[j],
          np = pairs[j];
        singles[j] = s;
        pairs[j] = p;
        s += ns;
        p += np;
      }
    }
    const incumbent = trick.length ? winningPlay(trick, trump) : null;
    const pot = trick.reduce((sum, p) => sum + points(p.cards), 0);
    const last = trick.length === 3;
    let best = moves[0],
      bestValue = -Infinity;
    for (const cards of moves) {
      const size = cards.length,
        value = points(cards);
      const main = effectiveSuit(cards[0], trump) === "T";
      let split = 0,
        high = 0;
      for (const c of cards) {
        high = Math.max(high, power[face(c)] % 16);
        if (owned[face(c)] === 2 && !cards.includes(c ^ 1)) split++;
      }
      const index = power[face(cards[0])] - (power[face(cards[0])] % 16) + high;
      const higher = size === 1 ? singles : pairs;
      let score;
      if (!incumbent) {
        const safe = (size === 1 ? 0.72 : 0.82) ** higher[index];
        score =
          (safe - 0.45) * (14 + 4 * size + value) +
          2.4 * (size - 1) -
          2.7 * split -
          Number(main) * 1.7 -
          0.15 * high;
      } else {
        const takes = beats(cards, incumbent.cards, trick[0].cards, trump);
        const ours = takes || incumbent.seat % 2 === seat % 2;
        const winningPower = takes
          ? index
          : Math.max(...incumbent.cards.map((c) => power[face(c)]));
        const safe = last
          ? 1
          : (size === 1 ? 0.77 : 0.88) ** higher[winningPower] *
            (winningPower >= 64 ? 1 : 0.9);
        const chance = ours ? 0.18 + 0.82 * safe : last ? 0 : 0.12;
        score =
          (7 + pot + value + (hand.length === size ? 15 : 0)) * chance -
          0.5 * value -
          0.29 * high -
          2.3 * split -
          Number(main) * 4.1;
        if (takes && incumbent.seat % 2 === seat % 2) score -= 0.4;
      }
      rate?.(cards, score);
      if (score > bestValue) {
        best = cards;
        bestValue = score;
      }
    }
    return best;
  };
}

// Safe against the table's automatic throw challenge. A void opponent may
// still ruff a successful throw, which the sampled rollouts evaluate.
export function topThrows(
  hand: number[],
  played: Uint8Array,
  bottom: number[],
  trump: Trump,
) {
  const unseen = played.slice();
  for (const c of [...hand, ...bottom]) unseen[face(c)]--;
  const suits = new Map<string, number[]>();
  for (const c of hand) {
    const s = effectiveSuit(c, trump);
    if (!suits.has(s)) suits.set(s, []);
    suits.get(s)!.push(c);
  }
  const out: number[][] = [];
  for (const [s, group] of suits) {
    const held = new Set(group),
      masters: number[] = [];
    for (const c of group) {
      const need = held.has(c ^ 1) ? 2 : 1;
      let safe = true;
      for (let f = 0; f < 54 && safe; f++)
        if (
          unseen[f] >= need &&
          effectiveSuit(2 * f, trump) === s &&
          strength(2 * f, trump) > strength(c, trump)
        )
          safe = false;
      if (safe) masters.push(c);
    }
    if (masters.length > 1) out.push(masters);
  }
  return out;
}
