import { face, shape, type Trump } from "../../../lib/game/engine.ts";
import type { PlayObservation } from "../../../lib/inference/card-belief.ts";
import { publicCounts, topThrows as fullHandTopThrows } from "../../../lib/inference/partnership-play.ts";

/** Evaluate only the proposed cards while accounting for the rest of the hand. */
export function topThrows(
  hand: number[],
  played: Uint8Array,
  bottom: number[],
  trump: Trump,
  proposed: number[] = hand,
) {
  const available = played.slice();
  for (const card of hand) {
    if (!proposed.includes(card)) available[face(card)]--;
  }
  return fullHandTopThrows(proposed, available, bottom, trump);
}

/** Research variant of V2. Keep publicly unbeatable components of the chosen
 * mixed lead when at least two cards can stand together. */
export function preferSafeThrow(o: PlayObservation, chosen: number[]) {
  if (o.trick.length || shape(chosen, o.trump) !== "throw") return chosen;
  const [safe] = topThrows(
    o.hand,
    publicCounts(o.tricks, o.trick),
    o.knownBottom ?? [],
    o.trump,
    chosen,
  );
  return safe && safe.length < chosen.length ? safe : chosen;
}
