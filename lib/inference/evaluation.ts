import { face } from "../game/engine.ts";
import type { Observation, Posterior } from "./exact.ts";

/** Exact expected Brier error under a specified reference distribution over deals.
 * All posteriors must come from this observation. Averaging the marginal formulas
 * equals scoring every reference deal, without repeatedly traversing those deals.
 * The full-rule model is a reference assumption, not empirical ground truth.
 */
export function expectedHiddenFaceScores(
  observation: Observation,
  prediction: Posterior,
  reference: Posterior,
) {
  const known = new Set([
    ...observation.hand,
    ...observation.history.flatMap((trick) =>
      trick.flatMap((p) => [...p.cards]),
    ),
  ]);
  const unseenFaces = new Set(
    observation.deck.filter((c) => !known.has(c)).map(face),
  );
  let queries = 0,
    presence = 0,
    count = 0;
  for (const f of unseenFaces)
    for (let seat = 0; seat < 4; seat++) {
      if (seat === observation.observer) continue;
      const p = prediction.faceCounts[f]?.[seat],
        q = reference.faceCounts[f]?.[seat];
      if (p?.length !== 3 || q?.length !== 3)
        throw new Error("A scored face is missing from the posterior.");
      const pPresent = p[1] + p[2],
        qPresent = q[1] + q[2];
      presence += (pPresent - qPresent) ** 2 + qPresent * (1 - qPresent);
      count += p.reduce(
        (sum, probability, k) =>
          sum + (probability - q[k]) ** 2 + q[k] * (1 - q[k]),
        0,
      );
      queries++;
    }
  return {
    queries,
    presenceBrier: queries ? presence / queries : null,
    countBrier: queries ? count / queries : null,
  };
}
