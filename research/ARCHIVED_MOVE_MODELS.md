# Historical move-model comparison

The [anonymized observations](data/archived-decisions.json) contain 685 decisions from 35 shared-table rounds. Each row records the acting seat’s view, its chosen cards, and the number of candidate moves. Each decision is identified by its round and play number. The original games predate per-move attribution. We included decisions with multiple options from seats recorded as human and excluded known timeouts, bot coverage, and ambiguous seats. Individual autoplay, hint use, and player experience remain unverified.

The original game export had SHA-256 `53e42d743f1616b3d3a4c060f50f7ee80e1621a2b0acbcd95a175290f397407f`. The published observations retain the card history needed for the analysis and omit player names and session identifiers.

## Results

At 2,048 sampled deals per model per decision, the frequency model matched 335 of the 685 recorded plays, the suit model matched 328, and the suit-plus-pair model matched 316. At least two models had disjoint sets of best moves on 188 decisions across 33 rounds.

| Inference model | Matches on disagreements | Match rate |
| --- | ---: | ---: |
| Unseen-card frequency | 59 / 188 | 31.4% |
| Suit-following constraints | 49 / 188 | 26.1% |
| Suit- and pair-following constraints | 35 / 188 | 18.6% |

On 92 of the 188 disagreements, all three missed. In 70, at least one model tied multiple moves for best. Restricting to the 118 cases with a unique best move for each model preserved the order, with 44, 37 and 23 matches. Comparing just the two models that differ on pair evidence gives 102 direct disagreements. Suit-only matched 30 recorded plays, and suit-plus-pair matched 14.

The frequency baseline led suit-only by 5.3 percentage points (round-bootstrap 95% interval −7.6 to +17.3) and suit-plus-pair by 12.8 points (+2.8 to +23.1). The estimates also depend on how many deals are sampled. At lower budgets, more positions counted as disagreements and the leading model changed.

| Sampled deals per model per decision | Disagreements | Frequency matches | Suit matches | Suit + pair matches |
| ---: | ---: | ---: | ---: | ---: |
| 128 | 258 | 69 | 62 | 70 |
| 512 | 211 | 56 | 61 | 56 |
| 2,048 | 188 | 59 | 49 | 35 |

On the 60 disagreements where each model independently reproduced its pooled top choices in both 1,024-sample batches, the match counts were 30, 20 and 14. The archive measures agreement with recorded choices under a shared rollout policy. It cannot establish which model wins more games or which evidence a player consciously used. Additional counts and intervals are in the [aggregate results](results/archived-move-model-summary.json).

## Reproduce the comparison

To check the paper’s counts from the saved rollout estimates, run this command from the repository root with Python 3. It prints the model matches and bootstrap intervals and writes a CSV with one row per decision.

```sh
mkdir -p outputs/archive-review
python3 scripts/summarize-archived-models.py research/results/archive/estimates-2048.json --csv outputs/archive-review/decisions.csv
```

The same command accepts the [128-sample](results/archive/estimates-128.json) and [512-sample](results/archive/estimates-512.json) runs. The [2,048-sample estimates](results/archive/estimates-2048.json) include each candidate move and both batches of score sums. Compare the output with the [published summary](results/archived-move-model-summary.json).

To regenerate the rollout estimates from the card histories, run the following with Node.js 22.16 or later and Python 3. The two numeric arguments specify samples **per batch** and worker count. Two batches of 1,024 produce the paper’s 2,048 samples per model. The smaller runs use 64 or 256 samples per batch.

```sh
mkdir -p outputs/archive-review
node --experimental-strip-types scripts/compare-archived-models.mjs research/data/archived-decisions.json outputs/archive-review/estimates-2048.json 1024 8
python3 scripts/summarize-archived-models.py outputs/archive-review/estimates-2048.json --csv outputs/archive-review/decisions.csv
```

The CSV gives the recorded move, every tied best move for each model, and whether the model matched. For a failed throw, the recorded move is the attempted lead. Moves with different card order or interchangeable physical copies count as equivalent.

## Scoring

All three models see public plays, exposed cards, fixed hand and bottom sizes, the acting player's hand, and the buried cards when that player is the dealer. The frequency baseline distributes all remaining physical cards uniformly subject to that ownership information. Suit-only also conditions on failing to follow a suit fully. Suit-plus-pair also enforces evidence from failing to supply the required pairs. All three retain exposed cards from attempted throws. Historical throw outcomes are not used to infer anything further about hidden cards.

Every model evaluates the same public candidate list with the same deterministic heuristic for the rest of the round. The attacking team maximizes final attacking points including the bottom bonus, and the defending team minimizes them. The candidate list covers every legal face combination in 493 positions. Other positions use the table's bounded candidate generator, including public throw candidates. Two recorded plays fell outside the list and count as misses for every model. The recorded play never enters candidate generation.

Two independently seeded batches contribute 1,024 hidden deals per model per decision. Within each batch, candidate moves share all worlds. Nested models reuse a world if it satisfies the additional evidence. Otherwise the more constrained model draws from its own conditional distribution. Equivalent constraints thus receive identical predictions, and each model retains its intended marginal distribution.

A disagreement requires at least one pair of models with disjoint sets of top-scoring plays. Each model gets a match when the recorded play is among its top plays. Counts for different models can overlap, or all three can miss. The unique-top subset requires one best move for each model. The repeated-top subset requires every model to reproduce its entire pooled top set in both independent batches. For each of 10,000 bootstrap replicates, we resample 35 rounds with replacement and keep all decisions from each sampled round. The resulting intervals treat the estimated predictions as fixed. Repeated players may span rounds.
