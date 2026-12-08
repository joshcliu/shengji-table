import {
  effectiveSuit,
  face,
  points,
  strength,
  type Trump,
} from "../../../lib/game/engine.ts";

type Discard = { cost: number; cards: number[] };

// Try every discard count for each face, then each suit. Whole-suit bonuses
// apply only when the last card of that suit is buried.
export function partnershipBury(hand: number[], trump: Trump) {
  const groups = new Map<string, Map<number, number[]>>();
  for (const card of hand) {
    const s = effectiveSuit(card, trump);
    if (!groups.has(s)) groups.set(s, new Map());
    const faces = groups.get(s)!;
    if (!faces.has(face(card))) faces.set(face(card), []);
    faces.get(face(card))!.push(card);
  }
  const trumps = [...(groups.get("T")?.values() ?? [])].flat().length;
  let table: Discard[] = [{ cost: 0, cards: [] }];
  for (const [s, faces] of groups) {
    let suitChoices: Discard[] = [{ cost: 0, cards: [] }];
    let size = 0;
    for (const cards of faces.values()) {
      const next = [...suitChoices];
      size += cards.length;
      const power = strength(cards[0], trump);
      const cost =
        (s === "T" ? 15 : 0) +
        1.5 * points([cards[0]]) +
        0.22 * power +
        (power >= 10 ? (power - 9) * 3 : 0);
      for (let n = 0; n < suitChoices.length; n++) {
        for (let k = 1; k <= cards.length && n + k <= 8; k++) {
          const pairLoss = cards.length === 2 ? (k === 1 ? 7 : 4) : 0;
          const total = suitChoices[n].cost + k * cost + pairLoss;
          if (!next[n + k] || total < next[n + k].cost)
            next[n + k] = {
              cost: total,
              cards: [...suitChoices[n].cards, ...cards.slice(0, k)],
            };
        }
      }
      suitChoices = next;
    }
    if (s !== "T" && size <= 8)
      suitChoices[size].cost -= Math.min(14, 1.8 * trumps);
    const next: Discard[] = [];
    for (let n = 0; n < table.length; n++) {
      for (let k = 0; k < suitChoices.length && n + k <= 8; k++) {
        const cost = table[n].cost + suitChoices[k].cost;
        if (!next[n + k] || cost < next[n + k].cost)
          next[n + k] = {
            cost,
            cards: [...table[n].cards, ...suitChoices[k].cards],
          };
      }
    }
    table = next;
  }
  return table[8].cards;
}
