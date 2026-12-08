import packet from "../../research/results/move-pilot-positions.json";
import { face, type Trump, type Play } from "../../lib/game/engine";

export const studyVersion = "short-moves-v1";
type PilotPosition = {
  id: string;
  observation: { trump: Trump; observer: number; deck: number[]; hand: number[]; handSizes: number[]; history: Play[][] };
  legalMoves: number[][];
};

// This packet contains only the acting player's observation and legal actions.
export const pilotPositions = packet.positions as PilotPosition[];

export function includesSelection(move: readonly number[], selected: readonly number[]) {
  const faces = move.map(face);
  for (const card of selected) {
    const index = faces.indexOf(face(card));
    if (index < 0) return false;
    faces.splice(index, 1);
  }
  return true;
}

export function optionFor(position: PilotPosition, cards: unknown): number {
  if (!Array.isArray(cards) || !cards.length || cards.length > 2 ||
      new Set(cards).size !== cards.length || !cards.every(c => position.observation.hand.includes(c))) return -1;
  return position.legalMoves.findIndex(move => move.length === cards.length && includesSelection(move, cards));
}
