import { face, validateFollow, winner } from "../game/engine.ts";
import type { Play, Suit, Trump } from "../game/engine.ts";
import type { Observation } from "./exact.ts";

export type SmallScenario = {
  name: string;
  observation: Observation;
  /** Kept outside Observation and used ONLY for offline scoring. */
  truth: number[][];
};

export function card(suit: Suit, rank: number, copy = 0): number {
  if (
    !["S", "H", "D", "C"].includes(suit) ||
    !Number.isInteger(rank) ||
    rank < 2 ||
    rank > 14 ||
    ![0, 1].includes(copy)
  )
    throw new Error("Invalid card face or copy.");
  return (["S", "H", "D", "C"].indexOf(suit) * 13 + rank - 2) * 2 + copy;
}

// Shared public 16-card, 45-point deck used in the reduced-hand experiments.
export const shortPointDeck = [
  card("S", 3),
  card("S", 3, 1),
  card("S", 5),
  card("S", 10),
  card("S", 10, 1),
  card("H", 13),
  card("H", 5),
  card("H", 5, 1),
  card("H", 14),
  card("H", 14, 1),
  card("D", 4),
  card("D", 4, 1),
  card("D", 14),
  card("D", 14, 1),
  card("C", 3),
  card("C", 3, 1),
];

const trump: Trump = { suit: "C", rank: 2 };
const s3 = card("S", 3),
  s4 = card("S", 4),
  s5 = card("S", 5);
const h3 = card("H", 3),
  h4 = card("H", 4);
const d3 = card("D", 3),
  d4 = card("D", 4);
const c3 = card("C", 3),
  c4 = card("C", 4);

/** Hand-checkable examples: expected surviving counts are 6/6/6, 30/24/24, 140/140/100. */
export function referenceScenarios(): SmallScenario[] {
  return [
    {
      name: "No history: symmetric prior",
      observation: {
        deck: [s3, h3, d3, c3],
        trump,
        observer: 0,
        hand: [s3],
        handSizes: [1, 1, 1, 1],
        history: [],
      },
      truth: [[s3], [h3], [d3], [c3]],
    },
    {
      name: "Off-suit follow reveals a void",
      observation: {
        deck: [s3, h4, h3, c3, s4, d3, c4, d4],
        trump,
        observer: 0,
        hand: [h4],
        handSizes: [1, 1, 2, 2],
        history: [
          [
            { seat: 0, cards: [s3] },
            { seat: 1, cards: [h3] },
          ],
        ],
      },
      truth: [[h4], [c3], [s4, d3], [c4, d4]],
    },
    {
      name: "Broken pair follow rules out matching copies",
      observation: {
        deck: [s3, s3 + 1, c3, s4, s5, h3, s4 + 1, d3, d4, s5 + 1, h4, c4],
        trump,
        observer: 0,
        hand: [c3],
        handSizes: [1, 1, 3, 3],
        history: [
          [
            { seat: 0, cards: [s3, s3 + 1] },
            { seat: 1, cards: [s4, s5] },
          ],
        ],
      },
      truth: [[c3], [h3], [s4 + 1, d3, d4], [s5 + 1, h4, c4]],
    },
  ];
}

export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

/** All legal singles/pairs for tiny hands, unlike the live bot's candidate approximation. */
export function smallLegalPlays(
  hand: readonly number[],
  trick: readonly Play[],
  fixedTrump: Trump,
): number[][] {
  const length = trick.length ? trick[0].cards.length : 0;
  if (length > 2)
    throw new Error("Small-hand scenarios only support singles and pairs.");
  const candidates: number[][] = [];
  if (!length || length === 1) for (const c of hand) candidates.push([c]);
  if (!length || length === 2)
    for (let i = 0; i < hand.length; i++)
      for (let j = i + 1; j < hand.length; j++) {
        if (length || face(hand[i]) === face(hand[j]))
          candidates.push([hand[i], hand[j]]);
      }
  return candidates.filter((cards) => {
    if (!trick.length) return true;
    try {
      validateFollow([...hand], cards, trick[0].cards, fixedTrump);
      return true;
    } catch {
      return false;
    }
  });
}

/** Uniform seeded deal (16 cards by default), fixed trump, singles/pairs, no bidding or kitty.
 * A supplied policy plays the observer's turns from that seat's public observation.
 */
export function generateSmallScenario(
  seed: number,
  observedPlays = 4,
  observer = 0,
  leadPolicy: "uniform" | "pairs-first" = "uniform",
  observerPolicy?: (observation: Observation) => readonly number[],
  deck: readonly number[] = [s3, s4, s5, h3, h4, d3, d4, c3].flatMap((c) => [
    c,
    c + 1,
  ]),
): SmallScenario {
  if (
    !Number.isInteger(seed) ||
    !Number.isInteger(observedPlays) ||
    observedPlays < 0 ||
    observedPlays > deck.length ||
    !deck.length ||
    deck.length % 4 !== 0 ||
    new Set(deck).size !== deck.length ||
    !deck.every((c) => Number.isInteger(c) && c >= 0 && c < 108) ||
    !Number.isInteger(observer) ||
    observer < 0 ||
    observer > 3
  )
    throw new Error("Invalid scenario seed, play count, or observer.");
  if (!["uniform", "pairs-first"].includes(leadPolicy))
    throw new Error("Invalid lead policy.");
  const random = seededRandom(seed);
  const size = deck.length / 4;
  const shuffled = [...deck];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const hands = [0, 1, 2, 3].map((seat) =>
    shuffled.slice(seat * size, (seat + 1) * size),
  );
  const history: Play[][] = [];
  const observe = (): Observation => ({
    deck: [...deck],
    trump: { ...trump },
    observer,
    hand: [...hands[observer]],
    handSizes: hands.map((h) => h.length),
    history: history.map((t) =>
      t.map((p) => ({ seat: p.seat, cards: [...p.cards] })),
    ),
  });
  let trick: Play[] = [],
    turn = 0;
  for (let i = 0; i < observedPlays; i++) {
    if (!hands[turn].length) break;
    let legal = smallLegalPlays(hands[turn], trick, trump);
    let cards: number[] | undefined;
    if (turn === observer && observerPolicy) {
      const choice = observerPolicy(observe());
      cards = legal.find(
        (move) =>
          move.length === choice.length &&
          move.every((c) => choice.includes(c)),
      );
      if (!cards) throw new Error("Observer policy selected an illegal play.");
    } else {
      if (
        !trick.length &&
        leadPolicy === "pairs-first" &&
        legal.some((p) => p.length === 2)
      )
        legal = legal.filter((p) => p.length === 2);
      cards = legal[Math.floor(random() * legal.length)];
    }
    if (!cards) throw new Error("No legal scenario action.");
    if (!trick.length) history.push(trick);
    hands[turn] = hands[turn].filter((c) => !cards.includes(c));
    trick.push({ seat: turn, cards });
    if (trick.length === 4) {
      turn = winner(trick, trump);
      trick = [];
    } else turn = (turn + 1) % 4;
  }
  return {
    name: `Seed ${seed}, ${history.flat().length} public plays, observer ${observer}, ${leadPolicy} leads${observerPolicy ? ", custom observer policy" : ""}`,
    observation: observe(),
    truth: hands.map((h) => [...h]),
  };
}
