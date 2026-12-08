# Running the Shengji probability pilot

**Final study scope (December 5, 2026):** Six outside experienced players
completed the seven-item move-choice task. The researcher selected this as
the final pilot; no responses to the 18-item probability form described below
were collected. See [FINAL_RESULTS.md](../../research/FINAL_RESULTS.md) for the completed
analysis and the distinction from the separate probability-estimation form.

Give the [participant link](https://shengji-table-jl.joshcliu.chatgpt.site/hidden-hand-pilot.html) to 3–6 experienced Shengji players who have not seen the answer key. The same [self-contained HTML file](../public/hidden-hand-pilot.html) also works offline. Each person sees all 18 histories in a random order. They can pause and resume in the same browser. At the end, they download a file and give it privately to the researchers. The site does not collect responses. A local walkthrough or a model-generated answer is test data and must be excluded from the human analysis.

## Administration and analysis

1. Ask each person to work individually. Show the fixed rules, reduced deck, current hand, remaining hand sizes, and every public play. Provide no feedback about their answers. They give a 0–100% estimate for one named seat holding the remaining copy of a card. The written explanation is optional.
2. Keep the downloaded JSON files outside the repository. Score them together with `npm run --silent research:pilot -- score /path/to/participant-files/*.json`. The scorer rejects duplicate participant codes and incomplete forms. It reports individual results before averaging across people, with equal weight per person. Percentages and absolute errors are in percentage points.
3. On the four suit items compare the frequency and suit models. On the four pair items compare suit-only and suit-plus-pair predictions. The frequency and suit models agree on the pair items. Each contrast includes two upward and two downward changes. The four agreement controls check how people use the probability scale when the models predict the same number.
4. The remaining six items form three pairs. Within a pair, the observer-relative target seat, eligible owners, hand sizes, and number of unseen copies match. An equal-possible-seats rule gives each eligible seat the same chance. Uniform weighting over complete compatible deals gives different answers to the two questions. Inspect the sign and magnitude of each person's high-minus-low change, their absolute error, and any explanation they volunteered. Similarity to the exact predictions cannot uniquely identify a mental algorithm. Consider hand-size heuristics and misunderstandings when interpreting individual responses.

The [researcher key](results/hidden-hand-pilot-key.json) identifies conditions and predictions. Send participants only the form. Regenerate both with `npm run research:pilot -- build`. Questions were selected using public model disagreements before collecting responses. This is an intentionally diagnostic item set, so it cannot estimate how frequently a particular deduction arises in ordinary play.

## Independent simulations

`npm --prefix .. run --silent research:heldout` regenerates [the held-out results](../../research/results/heldout-inference.json). The 96 four-card histories use exact enumeration. A separate 24 six-card histories use 1,024 accepted hidden deals per model per history. Both batches alternate uniform-legal and pair-preferring lead policies. All model scores use the same actual hidden deal for a given case. The simulation's strategy for choosing moves is absent from the models' constraint likelihood.

| Method | Four-card presence Brier | Four-card count Brier | Six-card presence Brier | Six-card count Brier |
|---|---:|---:|---:|---:|
| Frequency | .22342 | .47428 | .23275 | .51092 |
| Suit | .20775 | .44360 | .22789 | .50111 |
| Suit + pair | .20679 | .44180 | .22846 | .50204 |

There were 1,452 and 711 hidden seat/face queries respectively. Each query contributes equally. Suit evidence shifted a presence probability in 39 of the 96 enumerated histories; pair evidence added a shift in one. On the three hand-checkable fixtures, the largest absolute difference between a sampled and an exact 0/1/2-copy probability was .0453 over the three models. These scores evaluate prediction of hidden cards, not fit to human judgments.

## Matched LLM card-play run

[Round-level output and model revision](../../research/results/llm-paired-rounds.json). Twelve independent deals used a public 16-card deck with 45 points, fixed club trump, and no bottom. On each deal each policy played both partnerships against the same heuristic opponents (24 rounds per policy). The team capturing more points wins. Only the acting seat's hand and public information enter each policy. The assisted prompt adds rounded probabilities of each opponent or partner holding at least one copy of each unseen face. Both LLM conditions use the same frozen model and the highest next-token logit among legal move letters. The exact Bayesian rollout uses the existing heuristic for continuations and ranks moves by expected final team points.

| Playing policy | Wins / 24 | Mean team points / 45 | Decisions with a choice | Mean ms per choice | Mean input tokens per choice |
|---|---:|---:|---:|---:|---:|
| Qwen, public information | 3 | 11.04 | 84 | 475 | 242 |
| Qwen, public information + inferred probabilities | 4 | 11.25 | 87 | 621 | 382 |
| Exact Bayesian rollout | 16 | 27.08 | 83 | 1,211 | — |

Only one paired LLM outcome changed from loss to win, and none changed from win to loss. This small run tests the interface and comparison; it offers little evidence about the effect of assistance. Times are local elapsed decision times, including construction of beliefs when used. They exclude model loading and forced moves. The experiment used cached Qwen3-4B-Instruct-2507 with MLX 0.28.0, mlx-lm 0.26.3 and Transformers 4.55.2. On an Apple GPU with the model downloaded:

```sh
npm --prefix .. run --silent research:llm -- /path/to/python /path/to/local/model/snapshot 12 > llm-rounds.json
```

The reduced-hand rollout and LLMs are experimental policies. Levels-first V1 at 64 samples remains the default on the full table.
