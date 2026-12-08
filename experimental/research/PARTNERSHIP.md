# V2 partnership play and the human-game dataset

V2 won 156 of 256 held-out rounds against V1 when each bot played both partnership seats. The mixed-partner result was closer. Human playing strength remains an open question.

## What V2 changes

V2 compares legal moves on the same 64 sampled deals per decision. The sampler conditions on public plays, declarations, hand sizes and evidence from suit and pair following. A player knows its own hand and the dealer knows its own bottom. For a nondealer, V2 gives more weight to possible bottoms with low side cards and fewer points or trumps. Search candidates include throws assembled from publicly outstanding faces.

Rollouts count outstanding high cards, consider who still has to play before feeding points to a partner, and weigh the cost of breaking a pair. The same sampled deal can support several possible styles of partner and opponent play. Across samples, V2 varies which seats use the tactical continuation. It uses the original heuristic for any seat publicly labeled Heuristic. Root actions are ranked by expected signed team level advancement with a small cost for a challenged throw. Among statistically close moves, V2 prefers the more plausible tactical play. The dealer also chooses its eight buries jointly, considering points, pairs, trump and the value of creating a void. Calling still uses the table's suit-count heuristic.

## Held-out matches

Each shuffled deal was played twice, with the partnerships swapped, at a level from 2 through Ace. The interval is a 95% percentile bootstrap over deals, resampling both seatings together. Net levels are positive when V2's team advances and negative when the other side advances. Results are for individual rounds under this table's rules.

| Conditions | V2 wins | Win rate (95% interval) | Net levels per round |
|---|---:|---:|---:|
| Full V2 partnership against V1 | 156/256 | 60.9% (55.9–66.0%) | +0.219 |
| Full V2 partnership against Heuristic | 104/128 | 81.2% (75.0–86.7%) | +0.609 |
| V2 card play against V1, identical bury | 118/192 | 61.5% (55.2–67.7%) | +0.219 |
| One V2 against one V1, each with a known Heuristic partner, identical bury | 140/256 | 54.7% (50.4–59.4%) | +0.055 |

In a separate exploratory test with the heuristic partners' style hidden from V2, its side won 63/128 rounds (49.2%, 95% interval 42.2–56.2%). This is a reason to test with actual human partners. Those partner experiments used different deals, so the difference between their rates cannot be attributed solely to knowing the partner's style.

The full matches used the live table policy for both burying and playing cards. The fixed-bury experiments isolate card play, share the move-sampling seed across comparisons, and use the offline search runner. In a separate 4,096-deal bury-only test, with the original Heuristic playing every card on both sides, the dealer's team won 41.5% of rounds with V2's bury and 38.0% with the original bury. The paired gain was 3.5 percentage points.

For a tactical check, we reconstructed three public positions under our table's rules. In example 5.1, V2 led the highest outstanding diamond, K♦. In 5.3, both bots fed 10♦ to their partner's winning K♦. In 7.2, V2 used the small joker to take control. These were development examples. [ShengJi+ technical report, Appendix 7.1](https://www2.eecs.berkeley.edu/Pubs/TechRpts/2023/EECS-2023-127.pdf)

### Reproduce a match

The arguments below are deal count, starting deal ID, samples per move, worker count and matchup. Use fewer workers on a smaller machine. Rows can arrive in any order. The checked-in CSVs are sorted by deal ID.

```sh
node --experimental-strip-types scripts/card-play-sweep.mjs 128 954000 64 8 v2-vs-v1 > v2.csv
python3 scripts/summarize-card-play-sweep.py v2.csv
node --experimental-strip-types scripts/bury-matchup.mjs 4096 738481 > bury.csv
```

| Matchup argument | First ID | Paired deals | Per-deal results |
|---|---:|---:|---|
| `v2-vs-v1` | 954000 | 128 | [Full V2 vs V1](results/v2-full-vs-v1.csv) |
| `v2-vs-heuristic` | 970300 | 64 | [Full V2 vs Heuristic](results/v2-full-vs-heuristic.csv) |
| `partner-vs-v1` | 901400 | 96 | [Fixed bury](results/v2-card-play-vs-v1.csv) |
| `mixed-informed-partner-vs-v1` | 932600 | 128 | [Known heuristic partner](results/v2-mixed-vs-v1.csv) |
| `mixed-partner-vs-v1` | 920100 | 64 | [Unknown partner style](results/v2-unknown-partner-vs-v1.csv) |

## Human rounds

Once seated, open **Table controls → Export human games**. The JSON download includes archived rounds involving at least one human. Each record has a stable round ID, status (`completed` or `reset`), hands and bottom, public history, seat lineup, card decisions, and the outcome when a round finished. A reset saves whatever happened up to that point. Active play stays private until the round ends. Use the round ID to deduplicate successive downloads. Database persistence is automatic and the export can be repeated from any seated browser.

New records distinguish `manual`, `autoplay`, `timeout`, `cover` (a bot temporarily controlling a disconnected seat), and `bot`. Lineup changes, release IDs, bot policies, attempted throws and hint use on manual plays are retained. Hint use means the player opened the built-in suggestion for that turn. Players receive a table-specific ID derived from their browser seat identity. The dataset omits display names and seat keys. An ID can change if someone switches browsers or clears browser storage. Participants who know when a round was played may still recognize it.

Older completed rounds can be exported from the existing archive. Missing decision provenance is `unknown` and absent hint flags mean unknown. Historical interrupted rounds that were never archived cannot be reconstructed. The export includes casual play with multiple humans and late joins. Use those games for studying observed play, and apply explicit eligibility criteria before using them as an expert benchmark.

### Compare V2 with an experienced player

1. Agree with the player on participation and record their Shengji experience independently. They can find **My research ID** under **Table controls**.
2. Seat that player with three bots of a fixed style. Play full rounds manually, without the built-in suggestion or autoplay. Collect both dealer-side and attacking rounds and record the intended number of deals before analyzing the results.
3. Download the human games and run the comparison for the participating player's research ID.

```sh
npm run research:expert -- PLAYER_RESEARCH_ID shengji-human-games.json
```

The scorer reconstructs the recorded post-bury position and checks that the other three seats' archived moves and the final result replay exactly. It then gives V2 the expert's seat on the identical deal, leaving the other seats' policies fixed. It reports paired round wins, net-level differences, deal-level uncertainty where estimable, and exclusion counts. Run it separately for each player. This measures the contribution from card play with a fixed bury. Studying how V2 partners with expert humans also requires games with an actual human partner.
