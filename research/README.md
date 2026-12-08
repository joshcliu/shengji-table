# Exact hidden-hand inference

The completed six-person move-choice pilot and paper-ready tables/figures are
documented in [FINAL_RESULTS.md](FINAL_RESULTS.md). Its corrected participant
dataset is [data/participants-2026-12-05.json](data/participants-2026-12-05.json).
This is the final human task; the separate 18-item probability form below was
not administered.

This library compares the three hidden-hand models on reduced Shengji hands. The full table uses levels-first V1 by default. See the [pilot and experiment instructions](PILOT.md) for the participant form, response scoring, held-out evaluations, and local LLM comparison.

## Run

From the repository root, with Node 22.16+:

```sh
npm run test:inference
npm run research:inference
npm run research:pairs
npm run research:rollout
# Machine-readable results (use --silent to omit npm's banner):
npm run --silent research:inference -- --json
```

`npm test` also includes the inference tests. A checked-in run is in [results/exact-smoke.json](results/exact-smoke.json). Regenerate it with:

```sh
npm run --silent research:inference -- --json > research/results/exact-smoke.json
```

For cases where pair evidence changes the prediction, see [PAIR_COMPARISON.md](PAIR_COMPARISON.md): eight informative scenarios, three negative controls, exact deal counts, selected probability queries, and Brier scores averaged over every legal hidden deal. Complete observations and results are in [results/pair-evidence.json](results/pair-evidence.json).

## Move comparison and pilot positions

The [historical move comparison](ARCHIVED_MOVE_MODELS.md) scores the same three models against 685 recorded decisions from 35 full-table rounds.

Run `npm run research:moves -- --out research/results` to regenerate the [player packet](results/move-pilot.md), [public observations and legal moves](results/move-pilot-positions.json), and [researcher key](results/move-comparison.json). Give players the packet. The key includes the full deals, actual continuations, scores for **every** legal move, and the mapping from packet IDs to deals and turns.

The main batch uses 24 complete deals of four cards per seat, six deals per trump suit, level 2 and a public 45-point deck. For each suit, three deals are unrestricted and three are sampled until the opening pair is followed by a split in the led suit. This selection happens before scoring. The same heuristic generates the actual trajectory and plays out every candidate move using only each acting seat's information. Each root model sees the same hand and public history. It averages final partnership points over its own exact distribution on the remaining physical deals. Interchangeable copies count separately as deals and once as a move. All ties are retained.

The owner comparison changes only the weighting of deals for **one** unseen king or ace with a single copy remaining. The full model weights legal deals equally. The alternative gives each possible owner equal probability and divides that owner's mass evenly among the corresponding legal deals.

Of 296 turns, 154 had multiple legal plays. P01 was the only position where any of the three inference models had disjoint best moves. P02 was a second position where changing the ace-owner weights changed the best move. Pair constraints narrowed the deal set on 12 turns and changed at least one expected score on nine turns with a choice. They never changed the best move to a disjoint choice in the main batch.

The runner separately screens additional seeded deals for pilot examples. P03–P06 are the first pair reversals in each suit with unique best moves and at least 0.25 points of preference in both directions. P07 is the first qualifying owner reversal after a completed trick with precisely two eligible seats of equal hand size. The pair search tried 1,423 shuffles across the four suits. The owner search tried 1,922. These five selected cases are excluded from the 24-deal totals.

| Packet item | Comparison | First model's play | Second model's play |
| --- | --- | --- | --- |
| P01 | Frequency / suit | 5♥ 4♦ | 5♥ A♥ |
| P02 | Equal A♥ owner / full deal weighting | 3♠ 3♣ | 3♠ A♦ |
| P03 | Suit / suit + pair | 5♥ | K♥ |
| P04 | Suit / suit + pair | A♦ 3♣ | A♥ A♦ |
| P05 | Suit / suit + pair | 10♠ | 3♣ |
| P06 | Suit / suit + pair | 5♥ 5♥ | 5♥ A♦ |
| P07 | Equal A♦ owner / full deal weighting | 5♥ | A♥ |

P02 has a narrow margin of 0.0635 points for the equal-owner model. P07 is easier to interpret. Seats 2 and 3 each have one card left, and the four legal allocations place A♦ with those seats once and three times respectively. Under equal owner weights, 5♥ earns 18.33 expected team points and A♥ earns 17.50. Under full deal weights those scores are 17.50 and 18.75.

## What each model knows

All three receive the observer's current hand, the reduced deck, every public play since the deal, current hand sizes, and fixed trump. None receives the other players' hands. Public plays identify cards that belonged to their player, but action selection is otherwise treated only as a constraint.

| Model key | Additional constraints on a candidate hidden deal |
| --- | --- |
| `frequency` | None beyond known cards and hand capacities. Ignores suit/pair evidence. |
| `suit` | Every follower played as many cards of the led **effective suit** as their hand allowed. |
| `suit-pair` | The suit constraints, plus following a pair with an identical pair when one was available in that suit. |

Let `D` be an allocation of the remaining unseen physical cards. The baseline is uniform over allocations satisfying known ownership and hand sizes. Each constrained model has probability proportional to that prior times an indicator that **all** its history constraints hold. Every accepted physical deal has equal weight; there is no learned policy, softmax rationality parameter, or action-choice likelihood.

The baseline's individual-card marginal is simply `player's remaining hand size / number of unseen cards`. Enumeration also preserves correlations, so pair probabilities are not products of individual-card probabilities. Two copies of a face are physically distinct during enumeration: count patterns with more realizations receive more mass. For example, taking two cards from six unseen cards containing a particular pair gives probabilities `[6/15, 8/15, 1/15]` of holding 0, 1, or 2 copies.

## Scope and input contract

The research profile is `fixed-trump-singles-pairs-no-bottom-v1`:

- Four seats, initially equal reduced hands, fixed trump; the deck is an explicitly supplied subset of the engine's physical IDs `0..107`.
- Single and identical-pair leads. Followers obey the existing engine's effective-suit and pair-priority rules. Jokers, level cards of every suit, and the declared trump suit all belong to the same effective suit.
- No bidding, dealing-time inference, bottom, tractors, mixed throws, or hidden transfers. These need an explicit future observation adapter/profile; do not feed full website exports directly into this API.
- History starts with the first play after the deal, in chronological trick order. Only the final trick may be incomplete. Turn order, trick winners, unique cards, and hand accounting are checked.
- `hand` and `handSizes` describe **current**, unplayed cards. `history` contains all cards already played. The input does not include hidden ground truth.

For each candidate current deal, the implementation undoes the history, restoring cards to their owner before checking that decision. This matters when someone reveals a card later: they also held it at an earlier decision unless they had already played it then. A card played before a pair lead does not create a pair obligation afterwards.

```ts
import { compareModelsExact, scoreHiddenFaces } from "../lib/inference/exact.ts";
import { referenceScenarios } from "../lib/inference/scenarios.ts";

const scenario = referenceScenarios()[2];
const results = compareModelsExact(scenario.observation);
const posterior = results["suit-pair"];
// posterior.consistentDeals === 100 (baseline: 140)
// cardOwnership[physicalCard][seat] is an ownership marginal.
// faceCounts[face][seat] is [P(0 copies), P(1 copy), P(2 copies)].
const score = scoreHiddenFaces(scenario.observation, posterior, scenario.truth);
```

`inferExact(observation, model)` computes one model. `compareModelsExact` computes all three in one enumeration. `enumerateConsistentDeals` yields the accepted current deals individually.

### Playing a reduced hand

`evaluateRollout(observation)` in [rollout.ts](../lib/inference/rollout.ts) returns a legal `choice`, every distinct move's `expectedTeamScore`, and the number of consistent deals. The observer must be the seat to act. At an empty history, seat 0 leads by default. Use `{ openingSeat }` to specify another opening leader.

Every move is tried on every physical deal allowed by the suit and pair constraints. After the first move, all four simulated seats use the same deterministic heuristic, based on their own legal cards and the public trick. The score is final trick points for the observer and their opposite partner, including points won before this decision. Equivalent copies are displayed once. Tied moves use the first move in canonical card order.

Run `npm run research:rollout` to see the public plays, the choices, and their expected scores in three example positions. To have the bot play successive turns of a seeded hand:

```ts
generateSmallScenario(966, 16, 3, "pairs-first", (observation) =>
  evaluateRollout(observation).choice,
);
```

Before traversal, exact integer arithmetic computes the number of unconstrained allocations, `U! / product(handSize!)` over hidden seats. The default limit is one million candidates. Exceeding `maxDeals` raises `EnumerationLimitError` before traversing; no truncated distribution is labeled exact. A model with no surviving deals raises `InconsistentObservationError` rather than inventing probabilities (the raw enumeration generator simply yields no deals). Enumeration is a small-case reference, not a full-deck inference algorithm.

## Verification and evaluation

Three fixtures have hand-computable answers:

| Observation | Frequency deals | Suit deals | Suit + pair deals |
| --- | ---: | ---: | ---: |
| No history, one card per player | 6 | 6 | 6 |
| A player follows a spade with a heart | 30 | 24 | 24 |
| A player follows a spade pair with two different spades | 140 | 140 | 100 |

In the void fixture, the relevant spade's ownership probability at the follower falls from `1/5` to `0`. In the broken-pair fixture, each matching copy's ownership probability falls from `1/7` to `0` only in the pair model.

Tests compare the enumerator against an independent permutation-and-deduplication oracle. They also replay **every** candidate deal from 24 generated histories forward through the existing engine's follow validator, comparing the resulting legal-deal set with the inference module's reverse-history filter. Other checks cover physical-copy weights, trump grouping, past/future card evidence, true-deal inclusion, probability/hand-size conservation, malformed observations, and enumeration limits.

The demo uses seeds 966–989, four cards per seat, and 4–6 public plays, rotating the observer. Half use uniformly selected legal actions; half prefer pair leads when available to exercise more pair histories. Only the acting player's own hand is consulted by the action generator. Ground-truth remaining hands are stored separately from the observation and used only for scoring after inference.

We score every hidden seat × face with at least one unseen copy:

- **Presence Brier:** mean squared error of `P(at least one copy)` against the binary truth. Range 0–1.
- **Count Brier:** mean sum of squared errors across the categorical outcomes 0/1/2 copies. Range 0–2; it is not divided by three.

Aggregate scores are weighted by the number of queries. Completed games with no unknown cards return null scores, not a misleading zero-error evaluation. Fully observed faces are excluded. The demo prints the fixture counts and generated-scenario scores separately.

The current 24 generated cases contain five pair-lead histories, but the pair constraints do not further reduce their suit-consistent supports; the explicit broken-pair fixture does distinguish those models. These are correctness and smoke tests, not evidence about human cognition or comparative strength. Moreover, the scenario generator has an action policy while the inference models deliberately ignore action-choice likelihoods. Do not interpret this batch as a calibration guarantee or tune the model on these fixtures.

The deliberately designed [pair comparison](PAIR_COMPARISON.md) supplements this random batch. Independent evaluation and sampler checks are recorded in [the held-out results](results/heldout-inference.json).

For sampled deals, expected move values, and paired flipping experiments, see [Inference and search for the full table](SEARCH.md).

### Hosted play and response log

Share the site's `/pilot` route to play P01–P07. A participant selects cards and confirms one move per position. The pilot keeps progress in the database and uses a random browser-local token to resume it. Use separate browser profiles for different participants on a shared device.

The Sites database table `pilot_moves` contains one row for each confirmed move, including partial sessions. Use Site database access to read the rows. Filter `study = 'short-moves-v1'`, group by `participant`, and join `position` to the packet ID. The zero-based `option_index` indexes that position's canonical legal moves, `cards` gives the same choice by face, and `played_at` is Unix time in milliseconds. Seven distinct positions indicate a completed session. The participant route uses only the public packet.

Simulated Sol sessions opt in with `/api/pilot?study=short-moves-v1-sol` and the matching `study` in each submission. Filter `pilot_moves.study = 'short-moves-v1-sol'` for those responses. The regular participant link uses `short-moves-v1`.
