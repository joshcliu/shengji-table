import { card } from "./scenarios.ts";
import type { Observation } from "./exact.ts";

const spade = (rank: number, copy = 0) => card("S", rank, copy);
const heart = (rank: number) => card("H", rank);
const trump = { suit: "C", rank: 2 } as const;

function lastToFollow(partnerWinning: boolean): Observation {
  const hand = [spade(7), spade(10)];
  const led = partnerWinning ? [spade(3), spade(14)] : [spade(14), spade(3)];
  const table = [...led, spade(4)];
  return {
    deck: [...table, ...hand, heart(3), heart(4), heart(14)],
    observer: 3,
    hand,
    handSizes: [1, 1, 1, 2],
    trump,
    history: [table.map((c, seat) => ({ seat, cards: [c] }))],
  };
}

const firstTrick = [
  [spade(3), spade(3, 1)],
  [spade(4), spade(5)],
  [spade(6), spade(6, 1)],
  [spade(7), spade(8)],
];
const kings = [spade(13), spade(13, 1)];
const unseen = [
  spade(4, 1),
  spade(5, 1),
  spade(7, 1),
  spade(8, 1),
  card("C", 9),
  card("C", 9, 1),
];

export const rolloutPositions: { name: string; observation: Observation }[] = [
  {
    name: "Partner holds the ace; you play last",
    observation: lastToFollow(true),
  },
  {
    name: "Opponent holds the ace; you play last",
    observation: lastToFollow(false),
  },
  {
    name: "Lead after winning a spade-pair trick",
    observation: {
      deck: [...firstTrick.flat(), ...kings, ...unseen],
      trump,
      observer: 2,
      hand: kings,
      handSizes: [2, 2, 2, 2],
      history: [firstTrick.map((cards, seat) => ({ seat, cards }))],
    },
  },
];
