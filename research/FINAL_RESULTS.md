# Paper results and reproduction

*Hidden Hand Inference in ShengJi (Tractor)* compares three ways of assigning probabilities to hidden hands. All three models use the same continuation policy to translate beliefs into moves. The order used below is frequency, suit, and suit + pair. See the [model definitions](README.md#what-each-model-knows) and [card and play representation](README.md#scope-and-input-contract).

## Predicting hidden cards

On 96 four-card histories, mean card-presence Brier loss was **0.22342, 0.20775, and 0.20679**. Following suit supplied evidence on 39 histories, and following pairs added evidence on one. On the 24 sampled six-card histories, the corresponding losses were **0.23275, 0.22789, and 0.22846**. Lower scores indicate more accurate probabilities. Results are weighted by the number of queries per history. [Table 1 data](results/final/heldout-model-summary.csv) · [Held-out histories](results/heldout-inference.json) · [Pair-specific cases and controls](PAIR_COMPARISON.md)

## Model move selection

The 24 short deals contained 296 turns, including 154 with a choice. Suit and suit + pair shared at least one best move on every turn, even though pair evidence changed some move values. Additional screening supplied four positions where the two models preferred different moves. The seven pilot positions include those four, one frequency-versus-suit comparison, and two comparisons of equal-owner and equal-deal weighting. [Deal histories and predicted moves](results/move-comparison.json) · [Player-facing packet](results/move-pilot.md) · [Per-move values](results/final/item-model-values.csv)

## Human pilot

Six experienced players each chose a move on the same seven positions. The models matched **18, 22, and 23 of the 42 choices**. The pair model’s one extra match over the suit model corresponds to 2.4 percentage points, with a 95% participant-bootstrap interval of −9.5 to 14.3. Five of six participants followed suit’s prediction on P04, and five followed suit + pair on P05. The intervals resample whole players and condition on the seven selected hands. [Table 2 data](results/final/human-model-summary.csv) · [Choices by position](results/final/human-item-contrasts.csv) · [Paired comparisons](results/final/human-paired-comparisons.csv)

On P07, the partner held the unseen ace in one of four compatible deals. All six players chose A♥, the move favored by deal weighting. The experiment recorded move choices, so it cannot distinguish players who counted deals from players who reached the same move using another rule. [Figure 3](figures/paper/figure-3.png) · [Participant data and collection notes](data/README.md) · [Softmax sensitivity](results/final/human-softmax-sensitivity.csv)

## Archived games

Across 685 decisions from 35 full rounds, the models matched **335, 328, and 316** recorded plays. On the 188 decisions where their best-move sets disagreed, they matched **59, 49, and 35**. The model ordering varied with sampling budget. The logs identify seats recorded as human and predate per-move attribution. [Archive methods and reproduction commands](ARCHIVED_MOVE_MODELS.md) · [Anonymized observations](data/archived-decisions.json) · [Aggregate counts and intervals](results/archived-move-model-summary.json)

## Language-model play

Frozen Qwen played 12 deals from both partnerships against heuristic opponents. It won **3 of 24 rounds** with public information and **4 of 24** with hidden-card probabilities. Exact rollout won **16 of 24**. Average team scores were 11.04, 11.25, and 27.08 out of 45. The paired-deal interval for the effect of assistance on score was −1.04 to 1.46 points. [Table 3 data](results/final/llm-model-summary.csv) · [Round-level results and model revision](results/llm-paired-rounds.json)

The three simulated Sol sessions on the pilot packet are separate from both the human cohort and the Qwen experiment. [Saved session scores](results/final/saved-Sol-session-scores.csv)

## Reproduce an analysis

Run from the repository root with Node.js 22.16+ and Python 3.

| Command | What it does |
| --- | --- |
| `npm run test:models` and `npm run test:paper` | Test the models and the aggregation used in the paper. |
| `npm run research:paper` | Recompute the human analysis, CSV and LaTeX tables, and paired Qwen summaries from saved rounds. Writes tables under `research/results/final/` and checksums to `outputs/paper-manifest.json`. |
| `npm run research:reproduce` | Regenerate the exact fixtures, held-out histories, pair cases, 24-deal move batch, pilot positions, and fixed-horizon reference scores. Compare them with the saved results and write a report to `outputs/reproduced/verification.json`. |
| `npm run research:archive` | Recompute archive counts and intervals from the saved 2,048-sample estimates. The [archive guide](ARCHIVED_MOVE_MODELS.md#reproduce-the-comparison) also explains how to regenerate the estimates from card histories. |

[Figures 1–3 as printed](figures/paper) are available directly. For additional analysis plots, install [the plotting requirements](requirements-analysis.txt) and run `python3 scripts/prepare-paper-results.py --plots`. To repeat Qwen inference on Apple silicon with MLX and the model installed locally, run `npm run --silent research:llm -- /path/to/python /path/to/model/snapshot 12`. The [original verification records](../experimental/original-run) preserve the historical checksums and logs.
