# From a short suit to a search decision

The live bot counts printed suits in the cards dealt to it so far. A legal longest suit opens if it leads the runner-up by at least three, or the shortest suit by at least five. A tied longest suit can qualify via the spread. The bot prefers a legal level pair; it never calls the short suit merely because its hand is unbalanced. The spread alone can reinforce its own single, but cannot overcall another player. A stronger legal call can still overtake it. Holding few cards in a suit is a warning if that suit becomes trump, but can be an asset when it stays an ordinary suit: you may run out early and trump it.

## Does the rule help?

Run `npm run research:flips -- 2000 5 966 opening`. For each shuffled 108-card opening deal, rotate the initial dealer across deals, play it twice with the policies swapped between partnerships, and hold the burying and trick-play policies fixed. Only the cards dealt to each bot at that tick inform its call. A no-call credits half to each side for the final-call statistic. Intervals use the deal as the independent unit, not the two seat assignments.

| Short-suit policy vs. old policy | Result (approximate paired 95% interval) |
| --- | --- |
| Final-call share | 57.89% (57.17–58.60%) |
| Round wins | 48.73% (48.05–49.40%) |
| Levels gained minus opponent levels, per round | +0.050 (+0.039 to +0.061) |

The final dealer or trump suit differed on 482 of 2,000 opening deals. Taking the deal, winning the round, and winning levels are different objectives: attackers can take over at 80–115 points without gaining a level. Five is a starting threshold, not a fitted optimum. These results concern the existing heuristic partners and opponents, not humans.

A separate full-match check (`npm run research:flips -- 600 5 49217 match`) started both teams on level 2 and played through the engine’s match-ending rule. Each of 600 fresh deck sequences was played twice with the policies swapped. The new policy won 679 of 1,200 matches (56.58%; approximate paired 95% interval 53.83–59.34%). This is a result against the old bot with matched bury and play policies, not a comparison with other thresholds or search policies.

## Search we can validate

The runner now has a sampled version of the exact rollout. Shuffle unseen physical card copies into the three hidden hands at their known sizes. Reject deals incompatible with public suit and pair obligations **at the time of each observed play**. This gives uniform samples from the existing legality-only posterior: every unordered allocation has the same number of shuffles, and legal deals have equal acceptance weight. Evaluate every legal candidate on the same accepted deals; subsequent players see only their own hand and the played trick. Rank moves by mean final partnership points. An exhausted attempt budget throws an error, not a false claim of an impossible hand.

Reproduce with `npm run research:search`. This compares draws with replacement against exhaustive expected scores under the **same continuation policy**. There are three hand-checkable fixtures and 24 generated decisions with at least two distinct exact move values; each is run with eight seeds. Agreement allows tied best moves. Regret is the exact expected team points sacrificed by the sampled choice. This is a budget check on selected positions, not an estimate of strength in ordinary games.

| Sampled deals per decision, shared by moves | Exact-best choices | Mean regret (team points) | Mean absolute move-value error |
| ---: | ---: | ---: | ---: |
| 16 | 175/216 | 0.072 | 0.686 |
| 64 | 196/216 | 0.019 | 0.340 |
| 256 | 208/216 | 0.004 | 0.165 |

## What to build next for the full table

1. **Search the flip first.** At a decision, compare “flip now” with “wait this tick” (the player may flip later). Sample the other hands, the undealt order, and the bottom given the player's draw prefix and public declarations. Run each option against the same future deal and timing schedule, letting all four seats bid, bury and play using their own information. Estimate paired differences in net levels and takeover probability; use full match wins to evaluate whether the policy actually helps. This is the most direct way to test whether a 6–5–3–1 hand should flip. Stratify by seat/dealer, deal progress and both suit gaps; hold out the final deck seeds and vary the opposing/partner policies.
2. **Add a full-game observation adapter before trick search.** Model the eight buried cards separately; the dealer knows its own bury, other seats only get public evidence. Track exposed cards at the time they were shown (a dealer can later bury a called card). Reuse the engine's follow, tractor, throw and bottom-scoring rules. Add a seat-view/no-hidden-truth test. Start with flat rollouts: budget 64 shared deals as a pilot, then spend more when the leading moves are close. Compare candidate coverage with exhaustive late-hand positions; the live bot's move generator currently omits some legal actions. Use paired score differences, seed-blocked uncertainty, acceptance rate and decision latency to choose a full-hand budget.
3. **Improve sampling or search according to the bottleneck.** Exact rejection is useful as a reference; many constrained full hands may be too rare to accept often. In that case generate legal allocations by construction, using completion counts or importance weights to avoid bias. Once that works, compare a legality-only posterior against one softly weighted by how likely each observed bid or strategic play was under the actor's policy. A skipped opportunity isn't proof that a player lacks a level card. Policy-based inference has precedent in [Skat](https://arxiv.org/abs/1905.10911). If rollouts still miss multi-trick plans, benchmark [information-set MCTS](https://eprints.whiterose.ac.uk/id/eprint/75048/1/CowlingPowleyWhitehouse2012.pdf) at equal wall time. Keep decisions pooled across indistinguishable deals; choosing a different perfect-information plan in each world would give the player information it doesn't have.

The sampled search is offline and uses the reduced singles/pairs rule profile. The full live bot still plays tricks heuristically. Full-rule self-play learning is a separate comparison (see [ShengJi+](https://www2.eecs.berkeley.edu/Pubs/TechRpts/2023/EECS-2023-127.html)); an LLM can later rank the same legal actions from the same public belief summary, so its added value can be measured separately.
