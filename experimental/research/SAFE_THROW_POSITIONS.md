# Should V2 always trim a risky throw?

Keep current V2 as the default. In 11 new endgames resembling the reviewed hand B, the acting team won 55.0% of rounds with the safe-throw variant and 61.5% with current V2. In a broader set of 23 endgames the win rates were nearly equal, but trimming cost the acting team 0.28 net levels per round. Hand B was excluded from both sets.

## Matched results

Each of the 34 public positions had both legal alternatives on V2's actual shortlist. At its usual 64-sample budget V2 chose the longer throw in every case. The safe variant removed the vulnerable cards and retained a mixed throw. Both versions played both partnerships to the end on 256 fresh hidden deals per position. Rates below are for the partnership holding the decision hand when the indicated policy played it.

| Position set | Paired deals | Safe variant wins | Current V2 wins | Difference in win rate (95% interval) | Difference in net levels (95% interval) |
|---|---:|---:|---:|---:|---:|
| 23 late-game positions | 5,888 | 4,878 (82.9%) | 4,868 (82.7%) | +0.2 pp (−4.0 to +4.1) | −0.28 (−0.38 to −0.18) |
| 11 positions below 80 attacking points with cards left after either lead | 2,816 | 1,549 (55.0%) | 1,731 (61.5%) | −6.5 pp (−10.6 to −3.6) | −0.10 (−0.18 to −0.05) |

In the broader set, the attackers had already reached 80 in 14 positions and the longer throw could empty the hand in 18. Trimming improved round win rate in five positions, tied in 14 and lowered it in four. Its average net levels were lower in 21 of the 23. In the second set, the observed round win rate was lower with trimming in all 11 positions.

### Three hands worth replaying

| Decision | Trump and score before play | Shorter throw vs. longer throw | Acting team win rate, shorter vs. longer |
|---|---|---|---:|
| Generated deal 121269, trick 21, attacking | Hearts, level 7, 60 attacking points | Q♠ Q♠ J♠, or add 10♠ 8♠ | **73.0% vs. 51.6%** |
| Generated deal 121321, trick 15, defending | Spades, level 7, 60 attacking points | A♥ Q♥ J♥, or add 6♥ | **61.3% vs. 55.5%** |
| Generated deal 140069, trick 17, defending | Spades, level 9, 75 attacking points | Q♣ J♣ 8♣, or add 7♣ | **6.6% vs. 31.6%** |

In 121269 the opponents or the partner could challenge the longer throw on 190 of 256 deals. Keeping the spade pair and jack together improved both round wins and expected levels. In 140069 the complete hand was Q♣ J♣ 8♣ 7♣ and the big joker. Getting all four clubs through leaves just the big joker. Across the 146 deals where the longer throw stood, it gained 47.3 percentage points in round wins. Across the other 110, trimming gained 4.5 points. A guaranteed legal throw can still lose the trick to trump.

### How the positions were selected

* **Archive.** Replayed all 35 completed human-game rounds through their recorded actions. For the policy comparison all four seats were modeled as V2-family bots. B was the only archived position where the strict mixed-throw screen found a challenge in its 64 pilot draws. Two other leads, both from round 17, illustrate a limitation of the variant. When J♥ J♥ was led on trick 5, one seat followed with its last heart and the other two had none. On tricks 6 and 9 the variant nevertheless removed 4♥ from A♥ 10♥ 8♥ 4♥. The public history proved that the 4♥ was safe. Replaying each position on 128 fresh hidden deals confirmed zero challenges. Trimming produced 69 vs. 62 wins on trick 6 and 89 vs. 95 on trick 9. These two observations come from the same round and are recorded as controls in the CSV.
* **Broader generated set.** Screened 1,600 seeded shuffled rounds (IDs 120000–121599) on leads with 3–9 cards in hand. Used V2's bury and a deterministic rotation of heuristic, random legal, and mixed play to reach a range of endgames. For each eligible lead, called actual V2 with all seats modeled as search bots. Kept the first qualifying position per deck.
* **Closer comparison.** The concentration of already-decided rounds motivated a second, disjoint screen of 6,000 new shuffles (IDs 140000–145999). Before evaluating those positions, restricted the acting hand to 5–10 cards, the attackers to fewer than 80 points, and the longer lead to fewer than all cards in hand. Both screens kept every qualifying position under their respective rules.
* **Evidence of risk.** Required a full V2 lead that the variant trimmed to another mixed throw, plus at least one challenge to that longer lead on 64 pilot draws. This can miss a very rare challenge. The evaluation used an independent seed and drew 256 new deals per position, conditional on the acting player's hand, public history, and dealer knowledge, with V2's usual bottom weighting. The shorter throw passed the challenge check in every evaluation deal. Four seats reran the normal table policy on their own information at each subsequent decision.
* **Uncertainty.** The 95% intervals resample whole public positions 20,000 times within each set, keeping both seatings and all paired deals together. These are deliberately selected decision points reached by simulated play. They estimate what the rule does when it triggers in these positions. Measuring its overall effect on a human table would require more naturally occurring examples.

The game engine validated the sampled deals against the observed follow obligations and the public throw outcomes. One draw from every new position was also replayed independently in both seatings and checked against the recorded outcome.

## Reproduction

The per-position results include the complete hand, trump, attacking points, both leads, number of challenges, round wins, level difference, and the win-rate difference split by whether the longer throw would be challenged. [Per-position CSV](results/v2-safe-throw-positions.csv)

Run from the `experimental/` directory. The first two commands regenerate the screens. The remaining commands reproduce the matchup for the five-card club hand. To run the archive screen, use `archive` with an output directory and the path to a table export.

```sh
node --experimental-strip-types scripts/find-safe-throw-positions.mjs generated outputs/throw-positions 120000 121600
node --experimental-strip-types scripts/find-safe-throw-positions.mjs continuing outputs/throw-positions/continuing 140000 146000
dir=outputs/throw-positions/continuing
hand=continuing-140069-t17
node --experimental-strip-types scripts/find-safe-throw-positions.mjs sample "$dir" "$dir/$hand.json" 256
node --experimental-strip-types scripts/safe-throw-matchup.mjs "$dir/$hand-worlds.json" 8 > "$dir/$hand.csv"
node --experimental-strip-types scripts/score-safe-throw-positions.mjs "$dir/$hand.csv"
```
