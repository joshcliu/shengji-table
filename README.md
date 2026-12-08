# Hidden Hand Inference in ShengJi (Tractor)

Joshua Liu and Jiarui Peng · MIT 9.66 Computational Cognitive Science

Does knowing which hidden hands are possible help predict the card a person will play? We compare three models. **Frequency** uses the visible cards and hand sizes. **Suit** also accounts for what a player could have played when following suit. **Suit + pair** adds the obligation to follow a pair when possible. Each model evaluates the legal moves with the same rollout policy.

## Find a result from the paper

| Analysis | Data | Results |
| --- | --- | --- |
| Hidden-card prediction | [96 exact and 24 sampled histories](research/results/heldout-inference.json) | [Brier scores for all three models](research/results/final/heldout-model-summary.csv) |
| Move selection in simulation | [24 short deals and per-move predictions](research/results/move-comparison.json) | [Frequency of model disagreements](research/results/final/move-batch-summary.tex) |
| Human move-choice pilot | [Seven pilot positions](research/results/move-pilot-positions.json) and [six participants’ responses](research/data/participants-2026-12-05.json) | [Agreement on 42 choices](research/results/final/human-model-summary.csv) and [choices by position](research/results/final/human-item-contrasts.csv) |
| Archived play | [685 anonymized decisions from 35 rounds](research/data/archived-decisions.json) | [Model agreement and sampling-budget comparison](research/ARCHIVED_MOVE_MODELS.md) |
| Language-model play | [Qwen and exact rollout on 12 matched deals](research/results/llm-paired-rounds.json) | [Wins and partnership points](research/results/final/llm-model-summary.csv) |

The [results guide](research/FINAL_RESULTS.md) explains scoring, uncertainty, and study limitations. The [three figures as printed](research/figures/paper) and the [model implementation](lib/inference) are also available.

## Reproduce the results

Run these commands from the repository root with Node.js 22.16+ and Python 3. The analyses below use the standard libraries bundled with those runtimes.

```sh
npm test                    # Model and game regression tests
npm run test:paper          # Python tests for scoring and aggregation
npm run research:paper      # Score the pilot and build tables from saved runs
npm run research:archive    # Score the 685 archived decisions from saved rollouts
npm run research:reproduce  # Rerun the deterministic reduced-hand experiments
```

The [archive instructions](research/ARCHIVED_MOVE_MODELS.md#reproduce-the-comparison) also cover rerunning the sampled rollouts from the original card observations. The [experimental directory](experimental) contains the multiplayer website, alternative bots, benchmarks, and earlier pilot designs.
