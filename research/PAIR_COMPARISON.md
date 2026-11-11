# Where pair constraints matter

The comparison now contains **eight informative scenarios** (the original matching-copy example plus seven new cases) and **three negative controls**. These are designed cases chosen by rule mechanism, not by searching for favorable scores. Seat rotations are tested for invariance but are not counted as additional independent scenarios.

Run from the repo root:

```sh
npm run research:pairs
npm run test:inference
# Regenerate the complete observations, predictions, and scores:
npm run --silent research:pairs -- --json > research/results/pair-evidence.json
```

Source: [pair-scenarios.ts](../lib/inference/pair-scenarios.ts). Complete machine-readable results: [pair-evidence.json](results/pair-evidence.json). The original 24 randomly generated smoke-test scenarios remain unchanged and are still run with `npm run research:inference`.

## Exact deal counts

Each number is the count of uniformly weighted physical deals consistent with that model's information. All scenarios use the reduced-hand, fixed-trump, singles/pairs profile, with no bottom. Every informative case has strictly fewer deals under the pair model than under suit-only inference.

| Scenario | Frequency | Suit only | Suit + pair | Additional deals removed by pairs |
| --- | ---: | ---: | ---: | ---: |
| Matching copies of played cards | 140 | 140 | 100 | 28.6% |
| Unplayed pairs must be split | 3,150 | 3,150 | 3,010 | 4.4% |
| Pair evidence from two followers | 20 | 20 | 13 | 35.0% |
| Suit void plus a broken pair | 20 | 12 | 9 | 25.0% |
| Different level suits in trump | 140 | 140 | 100 | 28.6% |
| Joker pair with no declared trump suit | 140 | 140 | 100 | 28.6% |
| Previously spent versus still-hidden copies | 140 | 140 | 120 | 14.3% |
| Combined evidence across two tricks | 12 | 9 | 3 | 66.7% |

Some counts can be checked directly. In the unplayed-pairs case, seat 1 has two remaining slots among ten unseen cards. There are `choose(10,2) * choose(8,4) = 3,150` deals. Two possible hands (both 6♠ or both 7♠) violate the earlier broken-pair response, removing `2 * choose(8,4) = 140` deals. In the two-followers case, two ownership exclusions each remove four deals with one overlap, leaving `20 - 4 - 4 + 1 = 13`.

## How the predictions change

Pair evidence is not always a claim that a player lacks an entire face. A player who follows a spade pair with two distinct spades cannot hold another **pair** in that suit, but can still hold one copy of an unplayed face. In the unplayed-pairs scenario:

| Query about seat 1 | Frequency | Suit only | Suit + pair |
| --- | ---: | ---: | ---: |
| Has both 6♠ copies | 2.22% | 2.22% | 0% |
| Has at least one 6♠ | 37.78% | 37.78% | 37.21% |

The strongest combined example follows this public history (clubs are trump; level 2):

| Trick | Seat 0 | Seat 1 | Seat 2 | Seat 3 |
| --- | --- | --- | --- | --- |
| First; seat 0 leads | 3♠ 3♠ | 4♠ 5♠ | 6♠ 6♠ — wins | 3♥ 4♥ |
| Second; seat 2 leads | 5♦, third play | Has not played yet | 3♦, first play | 4♦, second play |

Seat 0 is the observer, holding only 3♣. The four unseen cards are 4♠, 5♥, 4♣, and 6♦; seats 1, 2, and 3 have two, one, and one cards respectively.

- The baseline assigns 4♠ to seat 2 with probability **1/4**.
- Seat 3 previously failed to follow spades, so suit-only inference excludes seat 3 and gives seat 2 probability **1/3**.
- Seat 1 broke the spade pair with 4♠5♠. It could not also have held the other 4♠ then, and no cards have been drawn since. This excludes seat 1, forcing the remaining 4♠ to seat 2 with probability **1**.

The history cases also distinguish a matching copy already spent before a pair lead from one still in the hand. The trump cases check that different level suits share the effective suit but do not constitute an identical pair; this remains true with no declared trump suit and a joker-pair lead.

## Comparison of prediction error

To avoid selecting one favorable hidden hand, the scores below average over **every full-rule-consistent hidden deal** in each scenario, with uniform weight within a scenario. Across the eight scenarios, all models answer the same **150 seat/face queries**, weighted equally. Presence Brier scores the event that a player has at least one copy. Count Brier scores the three outcomes 0/1/2 copies, summing the three squared errors. Lower is better.

| Model | Expected presence Brier | Expected count Brier |
| --- | ---: | ---: |
| Frequency | 0.202963 | 0.409845 |
| Suit only | 0.201272 | 0.406462 |
| Suit + pair | 0.189443 | 0.382797 |

The full model reduces expected presence error by about **5.9% relative to suit-only** on this designed set. This advantage follows from the chosen reference distribution: the full model is the correct conditional distribution under the uniform-legal-deal assumption. The result checks the implementation and shows what information pair rules add. It does **not** establish human-model fit, calibration under a strategic action policy, or stronger gameplay.

The expectation is computed from the reference marginals: for a binary event with prediction `p` and reference probability `q`, expected Brier loss is `(p-q)^2 + q(1-q)`. The tests independently score every accepted deal and confirm that this formula gives the same mean; the legal fixture witness is never used to pick or weight evaluation outcomes.

## Negative controls

| Control | Frequency deals | Suit deals | Suit + pair deals | Why pairs add nothing |
| --- | ---: | ---: | ---: | --- |
| Follower supplies an identical pair | 3,150 | 3,150 | 3,150 | The obligation is met; the player may have another pair. |
| A single card is led | 560 | 560 | 560 | There is no pair obligation. |
| Only one led-suit card is supplied to a pair lead | 3,150 | 1,960 | 1,960 | Suit rules already prove there are no remaining cards in that suit. |

The suit-only and full models have identical entire marginal distributions and expected scores on all three controls. This prevents the implementation from treating any pair-related play as evidence of missing cards, or from introducing an unrequested strategic action model.

## Verification

Tests verify the listed counts, legal witness inclusion, and all predictions under seat rotation. Every candidate deal in every new scenario is replayed forward through the game engine and checked against the inference module's independently implemented reverse-history filter. The expected Brier computations are checked against explicit averaging over every accepted deal.

These observations are useful starting points for a human pilot, but should be reviewed for clarity and balanced with independently generated or held-out scenarios before using them for a scientific comparison.
