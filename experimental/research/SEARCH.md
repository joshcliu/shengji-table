# Choosing cards during trick play

V1, the default table bot, uses 64 sampled deals on card-play decisions with multiple candidates. The room leader can switch the table to Heuristic before the next round. The research bot acts after the dealer buries the bottom. It chooses which cards to lead or follow on each turn of a full 108-card Shengji round. Calling and burying use the existing table policies in the experiments below.

## Run a decision or play a round

```sh
# Seed 966, after 46 individual plays, 256 sampled deals
npm run research:play -- 966 46 256

# Analyze a position in round zero of a downloaded table archive
npm run research:play -- ./shengji-games.json 46 256 0

# Play complete rounds, swapping the search partnership on each post-bury deal
npm run research:play-rounds -- 12 12 30000
```

The decision runner prints the hand, current trick, heuristic choice, and a value for every candidate. Its output indicates whether it covered every distinct card set. On large hands it retains the heuristic candidates, considers top-card throws, then fills a budget of 32 candidates with additional legal plays. Complete rounds use search for both seats of one partnership and the table heuristic for the other two.

## What the bot can see

`observeCardPlay` projects the game to the acting seat. Its inputs include that player's cards, public calls, hand sizes, trump, completed tricks, the current trick, scores and exposed cards. The dealer knows its eight buried cards. Other seats infer the bottom jointly with the three hidden hands. A card shown by the dealer during calling can end up in either the dealer's hand or the bottom.

`prepareCardSampler` uses a uniform prior over remaining physical-card allocations at the known capacities. It works backwards through the trick history to find void suits, broken-pair evidence and exposed throw components. For example, a player who followed a pair with two different cards of the led suit could have held neither an unplayed pair of that suit nor the matching copy of a card they showed in that follow. The sampler weights assignments by the number of feasible ways to place the remaining cards, then checks public throw outcomes with the game's adjudicator. This model uses the legality of past plays. Strategic choices among legal plays and the dealer's bury preferences are potential sources of additional evidence.

## How moves are scored

`searchCardPlay` evaluates each candidate on the same sampled worlds. The engine resolves the actual lead if a throw fails. From the next play onward, each simulated seat follows the heuristic using its own hand and the public trick. The engine awards trick points, applies the last-trick bottom multiplier and computes level advancement. Search maximizes the acting partnership's mean net levels for this round. Ties go to higher round-win probability, then more attacking points for attackers or fewer for defenders. The decision table reports all three estimates.

On seed 966 after 46 individual plays, clubs are trump at level 2. A defender sitting third sees 5♣ and 10♣ on the table. All four cards in its hand are legal. These are estimates over 256 deals with the same continuation policy.

| Play | Expected attacking points | Defenders win the round | Net levels for defenders |
| --- | ---: | ---: | ---: |
| Big joker | 67.5 | 87.9% | +0.828 |
| 2♠ | 70.1 | 82.4% | +0.777 |
| Q♣ (heuristic choice) | 79.4 | 60.9% | +0.555 |
| 9♣ | 87.2 | 21.1% | +0.168 |

In the complete-round run above, search made 712 decisions with a choice of plays. With 12 samples per decision its partnership won 16 of 24 rounds on 12 paired deals, averaging +0.417 net levels per round. This pilot exercises a whole round of card choices. A strength estimate needs a larger set of held-out deals.

Regression checks compare sampled deals and move values against exhaustive enumeration in a two-card full-rule endgame. Separate cases replay public pair and throw obligations and verify that changing concealed server cards leaves the acting seat's input and decision unchanged.

## Win rate by samples per move

The card-play search partnership played the heuristic on 128 fresh level-2 opening deals. Each deal was played twice per budget, with the partnerships swapped, for 1,792 full rounds. Across all seven budgets the bots started with the same hands, trump and buried bottom for each deal. Only the number of sampled hidden deals per card-play decision varied.

| Samples per move | Search round wins | Win rate | 95% interval | Mean net levels per round |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 119/256 | 46.5% | 40.6–52.3% | −0.082 |
| 4 | 129/256 | 50.4% | 44.5–55.9% | +0.023 |
| 12 | 169/256 | 66.0% | 61.7–70.7% | +0.297 |
| 32 | 175/256 | 68.4% | 63.3–73.4% | +0.371 |
| 64 | 191/256 | 74.6% | 69.5–79.3% | +0.477 |
| 128 | 195/256 | 76.2% | 71.1–81.2% | +0.496 |
| 256 | 203/256 | 79.3% | 74.6–83.6% | +0.578 |

![Search win rates by sampling budget, with 95% intervals](results/card-play-sample-sweep.png)

Going from 4 to 12 samples produced the largest observed step, +15.6 percentage points (paired 95% interval +9.8 to +21.5). The step from 12 to 32 was +2.3 points (−3.1 to +7.8). Using 64 instead of 32 produced 16 additional wins, +6.25 points (+0.4 to +11.7). Across 12 to 64 the gain was +8.6 points (+2.7 to +14.1). Above 64 samples, 128 added four wins (+1.6 percentage points, paired 95% interval −4.3 to +7.0). Doubling from 128 to 256 turned 24 losses into wins and 16 wins into losses, for eight net wins (+3.1 points, −2.0 to +8.2). The gain from 64 to 256 was +4.7 points (−0.8 to +9.8). The observed win rate continued upward, with considerable uncertainty about the size of the gain at these budgets.

Intervals use 10,000 paired bootstrap replicates of whole deals, keeping both seat assignments and all budgets together. Each interval covers its individual comparison.

The runner used experiment IDs 590000–590127, deterministically mapped to distinct deck seeds, and the existing per-turn search seed and move generator. Candidates share sampled deals within a decision. The candidate budget, heuristic continuation, and objective of expected net levels were fixed. All decisions completed their requested samples. This experiment measures opening-round wins against the current heuristic.

[Per-deal results and deck seeds](results/card-play-sample-sweep.csv). To reproduce the sweep and summarize its CSV, run the following from the `experimental/` directory. Plotting also accepts `--plot path.png` with Matplotlib installed.

```sh
node --experimental-strip-types scripts/card-play-sweep.mjs 128 590000 1,4,12,32,64,128,256 8 > sweep.csv
python3 scripts/summarize-card-play-sweep.py sweep.csv
```

## Win-first V1 against current V1

We changed the move ranking to maximize estimated round-win probability, breaking ties by expected net levels. Current V1 uses those criteria in the opposite order. Both use the same attacking-points tiebreaker, candidate generator, 64 sampled deals per decision, and heuristic policy for simulating the rest of each round.

The two versions played each other on all 128 level-2 opening deals from the sample sweep (IDs 590000–590127). They swapped partnerships on the same post-bury position, so each version attacked once and defended once on every deal.

| Bot | Rounds won | Win rate | Mean net levels per round |
| --- | ---: | ---: | ---: |
| Win-first V1 | 119/256 | 46.5% | −0.105 |
| Current V1 (levels first) | 137/256 | 53.5% | +0.105 |

Win-first swept both rounds on 16 deals, current V1 swept 25, and they split 87. Win-first won 56 of 128 rounds attacking and 63 of 128 defending. Resampling entire deals 10,000 times gives a 95% interval of 41.8–51.2% for its round-win rate and −0.180 to −0.031 for its mean net levels per round. Current V1 won more rounds on these deals, though the win-rate interval includes 50%.

[Per-deal results](results/card-play-win-first-vs-v1.csv). Each `team0` or `team1` group records the outcome for win-first V1 when it occupied that partnership. To repeat the comparison:

```sh
node --experimental-strip-types scripts/card-play-sweep.mjs 128 590000 64 8 win-first-vs-v1 > win-first.csv
python3 scripts/summarize-card-play-sweep.py win-first.csv
```

## Next research comparison

Use matched post-bury deals, swap partnerships, and measure round wins, net levels and decision time as the sample budget increases. Draw the comparison deals separately from any cases used to choose parameters. Comparing the same move search under weaker and stronger beliefs isolates what suit and pair inference contribute. An LLM policy could receive the same legal candidates and public belief summary for a matched comparison. For deeper planning, information-set Monte Carlo tree search can build on the same observation and sampler. [Information Set Monte Carlo Tree Search](https://eprints.whiterose.ac.uk/id/eprint/75048/1/CowlingPowleyWhitehouse2012.pdf)

## Reduced-hand reference experiment

The runner now has a sampled version of the exact rollout. Shuffle unseen physical card copies into the three hidden hands at their known sizes. Reject deals incompatible with public suit and pair obligations **at the time of each observed play**. This gives uniform samples from the existing legality-only posterior: every unordered allocation has the same number of shuffles, and legal deals have equal acceptance weight. Evaluate every legal candidate on the same accepted deals; subsequent players see only their own hand and the played trick. Rank moves by mean final partnership points. An exhausted attempt budget throws an error, not a false claim of an impossible hand.

Reproduce with `npm run research:search`. This compares draws with replacement against exhaustive expected scores under the **same continuation policy**. There are three hand-checkable fixtures and 24 generated decisions with at least two distinct exact move values; each is run with eight seeds. Agreement allows tied best moves. Regret is the exact expected team points sacrificed by the sampled choice. This is a budget check on selected positions, not an estimate of strength in ordinary games.

| Sampled deals per decision, shared by moves | Exact-best choices | Mean regret (team points) | Mean absolute move-value error |
| ---: | ---: | ---: | ---: |
| 16 | 175/216 | 0.072 | 0.686 |
| 64 | 196/216 | 0.019 | 0.340 |
| 256 | 208/216 | 0.004 | 0.165 |

## Separate declaration experiment

The live bot counts printed suits in the cards dealt to it so far. A legal longest suit opens if it leads the runner-up by at least three, or the shortest suit by at least five. A tied longest suit can qualify via the spread. The bot prefers a legal level pair; it never calls the short suit merely because its hand is unbalanced. The spread alone can reinforce its own single, but cannot overcall another player. A stronger legal call can still overtake it. Holding few cards in a suit is a warning if that suit becomes trump, but can be an asset when it stays an ordinary suit: you may run out early and trump it.

### Opening-round and match results

Run `npm run research:flips -- 2000 5 966 opening`. For each shuffled 108-card opening deal, rotate the initial dealer across deals, play it twice with the policies swapped between partnerships, and hold the burying and trick-play policies fixed. Only the cards dealt to each bot at that tick inform its call. A no-call credits half to each side for the final-call statistic. Intervals use the deal as the independent unit, not the two seat assignments.

| Short-suit policy vs. old policy | Result (approximate paired 95% interval) |
| --- | --- |
| Final-call share | 57.89% (57.17–58.60%) |
| Round wins | 48.73% (48.05–49.40%) |
| Levels gained minus opponent levels, per round | +0.050 (+0.039 to +0.061) |

The final dealer or trump suit differed on 482 of 2,000 opening deals. Taking the deal, winning the round, and winning levels are different objectives: attackers can take over at 80–115 points without gaining a level. Five is a starting threshold, not a fitted optimum. These results concern the existing heuristic partners and opponents, not humans.

A separate full-match check (`npm run research:flips -- 600 5 49217 match`) started both teams on level 2 and played through the engine’s match-ending rule. Each of 600 fresh deck sequences was played twice with the policies swapped. The new policy won 679 of 1,200 matches (56.58%; approximate paired 95% interval 53.83–59.34%). This is a result against the old bot with matched bury and play policies, not a comparison with other thresholds or search policies.
