# Results ready for final paper writing

The final pilot contains **six independent experienced outside Shengji players
and 42 move choices**. All seven items are complete for every person. The
researcher confirmed participant provenance on December 5, 2026. No additional
human collection is required for the agreed exploratory move-choice scope.

## Files to use

- The [archived-game analysis](ARCHIVED_MOVE_MODELS.md) includes the input observations, per-move estimates at three sampling budgets, and instructions for the 685-decision analysis.
- Figures as printed in the paper: [1. Pilot interface](figures/paper/figure-1.png), [2. Human choices and model fit](figures/paper/figure-2.png), [3. Ace ownership and the recommended move on P07](figures/paper/figure-3.png).
- Canonical responses and provenance correction: [data/participants-2026-12-05.json](data/participants-2026-12-05.json).
- Complete human analysis: [human-move-analysis.json](results/final/human-move-analysis.json).
- Paper tables: [human model summary](results/final/human-model-summary.tex), [held-out prediction](results/final/heldout-model-summary.tex), [LLM comparison](results/final/llm-model-summary.tex), and [move-batch counts](results/final/move-batch-summary.tex). These are plain LaTeX tabular environments, with matching CSV files.
- Figures: [human fit](results/final/figure-human-model-fit.png), [all participant choices](results/final/figure-human-choices.png), [held-out Brier scores](results/final/figure-heldout-brier.png), [matched LLM play](results/final/figure-llm-play.png). Each also has an editable SVG version.
- Item diagnostics: [choices by item and model](results/final/human-item-contrasts.csv), [all model move values](results/final/item-model-values.csv), [condition summaries](results/final/human-condition-summary.csv).
- Robustness: [paired model comparisons](results/final/human-paired-comparisons.csv), [softmax sensitivity](results/final/human-softmax-sensitivity.csv), and participant scores/leave-one-person-out summaries in the complete JSON. The two original retake choices are identical to their reconfirmed choices, so first-response and confirmed-response results coincide.
- Algorithm references: [human agreement with horizon policies](results/final/human-horizon-reference-scores.csv), separate from the primary belief-model analysis.
- Saved simulated model sessions on the same seven items: [Sol session scores](results/final/saved-Sol-session-scores.csv) and [aggregate scores](results/final/saved-Sol-model-summary.csv). These three sessions remain explicitly simulated, separate from the six human participants.
- Supporting checks: [hand-checkable fixtures](results/final/hand-checkable-fixtures.csv), [designed pair cases](results/final/designed-pair-scenario-summary.csv), [sampler validation](results/final/sampler-validation.csv), [full-table policy summaries](results/final/full-table-policy-summary.csv).
- Simulation detail and paired intervals: [simulation-summary.json](results/final/simulation-summary.json).
- Verification: [reproduction checks](results/final/reproduced/verification.json), [test results](results/final/test-results.txt), [input/output checksums](results/final/manifest.json).

## Human results

Frequency agrees with 18/42 moves (42.9%), suit with 22/42 (52.4%), and
suit-plus-pair with 23/42 (54.8%). Uniform selection among distinct legal moves
would yield 14.5 expected agreements (34.5%) for each model on these items.
This is a descriptive reference, not a claim that participants choose randomly.

The corresponding mean model-relative regrets are 0.972, 0.935, and 0.907
partnership points. Regret compares the chosen move with the optimum under
that model's belief and the common heuristic continuation. It is not the
participant's actual realized score or objective loss from imperfect play.

Whole-participant bootstrap 95% intervals for agreement are 35.7-50.0%,
45.2-61.9%, and 40.5-71.4%. The suit-plus-pair minus frequency difference is
11.9 percentage points, with an exploratory paired interval of -7.1 to 33.3
points. The pair addition improves agreement over suit alone by only 2.4
points, with an interval of -9.5 to 14.3. This sample does not establish an
overall model winner. All paired sign-flip reference p-values are at least
0.5; these rely on sign symmetry, are not randomized-experiment tests, and
are unadjusted for multiple comparisons.

The condition and item breakdown is more informative than an overall ranking:

- **Suit item P01:** three participants choose each model's preferred move.
- **Pair items P03-P06:** suit agrees with 10/24 moves and suit-plus-pair with
  11/24. P03 favors suit 4:2; P04 favors suit 5:1; P05 favors pair 5:1; P06
  favors pair 3:0, while three choices agree with neither model's optimum.
- **Owner-weighting items P02/P07:** full compatible-deal weighting agrees
  with 9/12 moves, equal-possible-owner weighting with 2/12, and one move
  agrees with neither. All six choose the deal-weighted optimum on P07.
  P02 has a very small equal-owner preference margin (0.0635 points), so
  emphasize P07's transparent 1-versus-3 allocation counts when explaining it.

At fixed softmax beta=1, summed log likelihoods are -54.714, -56.476, and
-53.907. At beta=0 all three equal the uniform-choice reference (-48.887).
Frequency has the largest likelihood at beta=0.25 and 0.5, while suit-plus-pair
has the largest at beta=1, 2, and 4. Beta was not fitted. Neither a fixed-beta
ranking nor the best grid point is a validated cognitive model selection.
Leave-one-participant-out agreement also changes the ordering of suit and
suit-plus-pair when S04 is removed; the complete results preserve every such
exclusion without selecting a favorable subset.

## Simulated inference and move comparison

The four-card held-out batch has 96 histories and 1,452 hidden seat/face
queries. Presence Brier scores are 0.22342, 0.20775, and 0.20679 for frequency,
suit, and suit-plus-pair. The paired suit-minus-frequency difference is
-0.01568, with a whole-history bootstrap interval of -0.02156 to -0.01034.
Pair evidence changes a presence prediction in only one of the 96 histories;
its small additional aggregate gain should be interpreted in that context.

The separate six-card batch has 24 histories, 711 queries, and 1,024 accepted
sampled deals per model per history. Presence Brier scores are 0.23275,
0.22789, and 0.22846. Pair conditioning does not improve this batch's realized
score. Bootstrap intervals resample histories and condition on the saved
sampler outputs; they do not separately quantify Monte Carlo integration error.

Eight designed pair-informative cases demonstrate the rule mechanism; their
expected presence Brier scores are 0.20296, 0.20127, and 0.18944 when the
suit-plus-pair distribution supplies reference outcomes. The three controls
give identical suit and suit-plus-pair predictions. This is a designed,
model-consistent check, not independent evidence that the full model best
explains human cognition. Hand-checkable legal-deal counts are 6/6/6,
30/24/24, and 140/140/100; the saved sampler's largest fixture probability
error is about 0.0453.

The 24-deal move batch contains 296 turns and 154 turns with a choice. Pair
constraints reduce the legal-deal support on 12 turns and change move values
on nine choice turns, but never produce disjoint optimal move sets relative
to suit alone. Frequency and suit have disjoint optima on one turn. Half the
deals were selected for broken-pair openings. P03-P07 were then separately
screened for model disagreements and are outside these denominators. None
of these counts estimates prevalence in ordinary Shengji play.

## LLM extension and optional full-table results

The saved frozen Qwen3-4B-Instruct-2507 run contains 12 independent deals,
two seat assignments per deal, and 24 rounds per policy. Public-information
Qwen wins 3/24, assisted Qwen 4/24, and exact rollout 16/24. Mean partnership
points out of 45 are 11.04, 11.25, and 27.08. Mean milliseconds per nonforced
choice are 475, 621, and 1,211; mean LLM input tokens are 242 and 382.

Assistance changes mean points by +0.208, with a paired-deal bootstrap interval
of -1.042 to +1.458, and win rate by +4.17 percentage points, with an interval
of 0 to 12.5. Only one paired outcome changes from loss to win. This small
extension gives little evidence of a benefit from belief assistance. The
LLM itself was not rerun; these are summaries of the saved frozen-model run,
including its recorded backend revision and measured local runtime.

Three additional saved gpt-6.2-sol sessions answered the same seven diagnostic
items as the human cohort. Their agreement counts are 7/21, 7/21, and 9/21
for frequency, suit, and suit-plus-pair. These are repeated simulated sessions
of one named model, not additional people or independent trained models. They
remain a separate descriptive supplement; no human confidence intervals are
assigned to them.

Full-table policy CSVs were validated and summarized as supplementary
engineering experiments. Keep them distinct from the reduced-deck human task
and from the Qwen comparison. For example, the search-budget sweep uses 128
paired deals (256 rounds per budget), and the 64-sample policy wins 191/256
(74.6%) against its specified heuristic. These are saved simulations, not
additional human observations, and were summarized without rerunning full games.

## Methods and limitations to preserve in the paper

The final human task collects **seven diagnostic move choices**. The live Google
proposal (updated November 18) already planned move-choice prediction; the final
pilot uses selected decision snapshots rather than participant-played short
rounds. An earlier local PDF proposed 15-20 direct probability judgments, which
were not collected. The researcher selected the seven-choice task as the final scope. Frame the human study as an exploratory move-choice
pilot. Do not report human Brier scores, probability calibration, 18 completed
probability items, or direct recovery of internal beliefs.

Participants saw the reduced deck, their own hand, all public plays, remaining
hand sizes, fixed trump, and legal moves. S01 had the trump highlighting and
played-card presentation improved during administration; P02/P03 were
re-administered after a reported trump misunderstanding. Both original choices
were reconfirmed unchanged. Preserve this presentation difference in Methods.
No feedback/model recommendations were provided before responses, according
to the researcher and recorded administration policy. Seven fixed diagnostic
items are repeated within each of six participants; 42 decisions are not 42
independent people. Bootstrap intervals hold the item set fixed and provide
no uncertainty over a representative population of game situations.

Experience is researcher-reported as "experienced outside Shengji player";
years of play and demographic details are not recorded in the supplied data. S04/S05 reportedly
use one-/two-trick styles of heuristic in usual play, but these descriptions
were not experimentally enforced or independently measured. Do not describe
their human responses as algorithmically optimal, or infer their planning
depth from an exact match with a computed reference.

The belief models condition on legality constraints only. They do not model
strategic action likelihoods, inverse planning, learning, or equilibrium play.
The three primary move predictions use the same deterministic continuation,
so they isolate belief assumptions conditional on that continuation, not all
possible human planning strategies. The horizon references use different
continuations/objectives and remain supplementary comparisons.

The provenance correction is an administrative correction based on the
researcher's explicit clarification. Original choices, administration records, and prior computed
annotations remain available and are not additional data. Obsolete duplicate participant classifications are excluded. Response
recording timestamps cannot support a reaction-time analysis.

## Reproduction

From the repository root, with Node 22.16+ and Python 3:

```sh
npm test
npm run test:analysis
npm run test:paper
npm run research:reproduce
npm run research:paper
```

The test commands validate core logic, analysis invariants, and paired aggregation. Reproduction
reruns exact inference, designed cases, held-out inference, the entire seeded
move batch, all 14 horizon reference policies, and the human analysis. It
checks the regenerated outputs against their saved originals. It makes no
LLM calls and does not alter human choices.

The paper command builds all machine-readable summaries, CSV tables, and
LaTeX tables using the Python standard library. To regenerate figures too:

```sh
python3 -m pip install -r research/requirements-analysis.txt
python3 scripts/prepare-paper-results.py --plots
```

If Python packages are managed externally, use a project virtual environment.
The current figures were generated with the bundled Python 3.12 runtime and
Matplotlib 3.11.2, installed in a temporary directory. Numerical statistics do
not depend on Matplotlib. The manifest records source and output hashes and
notes that the analysis changes are local and uncommitted.
