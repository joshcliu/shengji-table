import { face } from "../game/engine.ts";
import type { Trump } from "../game/engine.ts";
import type { ObservedPlay } from "./exact.ts";
import { card, referenceScenarios } from "./scenarios.ts";
import type { SmallScenario } from "./scenarios.ts";

export type FocusQuery = {
  label: string;
  seat: number;
  face: number;
  event: "present" | "pair";
};
export type PairScenario = SmallScenario & {
  id: string;
  group: "pair-evidence" | "control";
  explanation: string;
  focus: FocusQuery[];
};
const t: Trump = { suit: "C", rank: 2 };
const S = (rank: number, copy = 0) => card("S", rank, copy);
const H = (rank: number, copy = 0) => card("H", rank, copy);
const D = (rank: number, copy = 0) => card("D", rank, copy);
const C = (rank: number, copy = 0) => card("C", rank, copy);
const play = (seat: number, ...cards: number[]): ObservedPlay => ({
  seat,
  cards,
});
const query = (
  label: string,
  seat: number,
  cardId: number,
  event: "present" | "pair" = "present",
): FocusQuery => ({ label, seat, face: face(cardId), event });

/** Hand-designed cases chosen by rule mechanism, never by a score search.
 * Truth is a legal witness used to validate each fixture, not to choose its score.
 * The comparison averages over ALL full-rule-consistent deals instead.
 */
export function pairEvidenceScenarios(): PairScenario[] {
  const scenarios: PairScenario[] = [];
  const add = (
    id: string,
    name: string,
    explanation: string,
    truth: number[][],
    history: ObservedPlay[][],
    focus: FocusQuery[],
    fixedTrump = t,
    group: PairScenario["group"] = "pair-evidence",
  ) => {
    scenarios.push({
      id,
      name,
      group,
      explanation,
      focus,
      truth,
      observation: {
        deck: [
          ...truth.flat(),
          ...history.flatMap((trick) => trick.flatMap((p) => [...p.cards])),
        ],
        observer: 0,
        hand: [...truth[0]],
        handSizes: truth.map((h) => h.length),
        trump: { ...fixedTrump },
        history,
      },
    });
  };

  scenarios.push({
    ...referenceScenarios()[2],
    id: "matching-copies",
    group: "pair-evidence",
    explanation:
      "Seat 1 follows 3♠3♠ with 4♠5♠, so it cannot still hold the other 4♠ or 5♠.",
    focus: [query("Seat 1 holds the remaining 4♠", 1, S(4))],
  });

  add(
    "unplayed-pairs",
    "Unplayed pairs must be split",
    "After 4♠5♠ follows a pair, seat 1 may hold one 6♠ or one 7♠, but not both copies of either face. Suit following alone cannot exclude those pairs.",
    [
      [C(3), C(4)],
      [H(3), D(3)],
      [S(6), S(6, 1), H(4), D(4)],
      [S(7), S(7, 1), H(5), D(5)],
    ],
    [[play(0, S(3), S(3, 1)), play(1, S(4), S(5))]],
    [
      query("Seat 1 has a pair of 6♠", 1, S(6), "pair"),
      query("Seat 1 has at least one 6♠", 1, S(6)),
    ],
  );

  add(
    "two-followers",
    "Pair evidence from two followers",
    "Seats 1 and 2 both break the led pair. Seat 1 cannot hold the remaining 4♠; seat 2 cannot hold the remaining 6♠. Their exclusions interact through hand capacities.",
    [[C(3)], [H(3)], [H(4)], [S(4, 1), S(6, 1), D(3)]],
    [[play(0, S(3), S(3, 1)), play(1, S(4), S(5)), play(2, S(6), S(7))]],
    [
      query("Seat 1 holds the remaining 4♠", 1, S(4)),
      query("Seat 2 holds the remaining 6♠", 2, S(6)),
    ],
  );

  add(
    "void-and-pair",
    "A suit void plus a broken pair",
    "Seat 2's off-suit response rules out spades. Separately, seat 1's broken pair rules out the matching 4♠. All three models differ.",
    [[C(3)], [H(3)], [H(5)], [S(4, 1), S(6), D(4)]],
    [[play(0, S(3), S(3, 1)), play(1, S(4), S(5)), play(2, H(4), D(3))]],
    [
      query("Seat 1 holds the remaining 4♠", 1, S(4)),
      query("Seat 2 holds the remaining 4♠", 2, S(4)),
    ],
  );

  add(
    "mixed-trump",
    "Different level suits are not a pair",
    "2♠ and 2♥ both follow the trump suit, but are different faces. After following 3♣3♣ with them, seat 1 cannot hold either matching level copy.",
    [[D(3)], [D(4)], [S(2, 1), C(4), 104], [H(2, 1), C(5), 106]],
    [[play(0, C(3), C(3, 1)), play(1, S(2), H(2))]],
    [query("Seat 1 holds the remaining 2♠", 1, S(2))],
  );

  add(
    "no-trump-jokers",
    "Joker pair with no declared trump suit",
    "With no declared trump suit, level cards and jokers still share the effective trump suit. Two different level faces do not satisfy an available pair obligation.",
    [[C(3)], [H(3)], [S(2, 1), D(3), D(4)], [H(2, 1), C(4), H(4)]],
    [[play(0, 104, 105), play(1, S(2), H(2))]],
    [query("Seat 1 holds the remaining 2♥", 1, H(2))],
    { suit: null, rank: 2 },
  );

  add(
    "spent-copy",
    "A spent copy and a still-hidden copy",
    "Seat 1 played one 4♠ in the preceding trick, so its later 4♠5♠ response is legal. The still-hidden matching 5♠ is excluded; the already-spent 4♠ creates no obligation.",
    [[C(3)], [D(3)], [S(5, 1), D(4), D(5)], [S(6), C(4), C(5)]],
    [
      [play(0, H(8)), play(1, S(4, 1)), play(2, H(3)), play(3, H(4))],
      [play(0, S(3), S(3, 1)), play(1, S(4), S(5))],
    ],
    [query("Seat 1 holds the remaining 5♠", 1, S(5))],
  );

  add(
    "cross-trick-deduction",
    "Combined history forces a card's owner",
    "In the first trick, seat 1 breaks a spade pair and seat 3 reveals a spade void. After three plays of the next trick, the remaining 4♠ must be at seat 2.",
    [[C(3)], [C(4), D(6)], [S(4, 1)], [H(5)]],
    [
      [
        play(0, S(3), S(3, 1)),
        play(1, S(4), S(5)),
        play(2, S(6), S(6, 1)),
        play(3, H(3), H(4)),
      ],
      [play(2, D(3)), play(3, D(4)), play(0, D(5))],
    ],
    [query("Seat 2 holds the remaining 4♠", 2, S(4))],
  );

  add(
    "control-pair-followed",
    "Control: a pair was followed",
    "Following with 4♠4♠ satisfies the pair obligation. It does not imply that seat 1 lacks another spade pair; the models do not infer strategic preferences.",
    [
      [C(3), C(4)],
      [H(3), D(3)],
      [S(5), S(5, 1), H(4), D(4)],
      [S(6), S(6, 1), H(5), D(5)],
    ],
    [[play(0, S(3), S(3, 1)), play(1, S(4), S(4, 1))]],
    [query("Seat 1 has a pair of 5♠", 1, S(5), "pair")],
    t,
    "control",
  );

  add(
    "control-single",
    "Control: singles impose no pair obligation",
    "A single spade response can be played while holding another spade pair. Pair constraints should add nothing.",
    [
      [C(3), C(4)],
      [S(5), S(5, 1)],
      [H(3), D(3), D(4)],
      [H(4), D(5), D(6)],
    ],
    [[play(0, S(3)), play(1, S(4))]],
    [query("Seat 1 has a pair of 5♠", 1, S(5), "pair")],
    t,
    "control",
  );

  add(
    "control-partial-suit",
    "Control: suit evidence already rules out pairs",
    "Seat 1 contributes only one spade to a two-card lead. Suit following already proves it has no remaining spades, so the pair constraint is redundant.",
    [
      [C(3), C(4)],
      [D(3), D(4)],
      [S(5), S(5, 1), H(4), H(5)],
      [H(6), D(5), D(6), C(5)],
    ],
    [[play(0, S(3), S(3, 1)), play(1, S(4), H(3))]],
    [query("Seat 1 has a pair of 5♠", 1, S(5), "pair")],
    t,
    "control",
  );
  return scenarios;
}
