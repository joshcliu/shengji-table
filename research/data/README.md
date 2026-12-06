# Study data provenance

The canonical final human dataset is [participants-2026-12-05.json](participants-2026-12-05.json).
It contains six independent experienced outside Shengji players, S01-S06, each
with seven confirmed move choices (42 choices). The researcher clarified on
December 5, 2026 that none was a project author or had seen answer keys/model
recommendations, and that S04/S05 were actual human responses from people who
usually use the described types of planning heuristics.

Participant labels follow the researcher's explicit clarification. The correction changes
no selected move, card identity, recorded timestamp, superseded response, or
administration event. The canonical dataset retains the clarification and all
observations; obsolete duplicate participant classifications are excluded.

Prior calculated policy scores attached to S04/S05 are now explicitly archived
algorithm annotations. They are not measured human utilities, reaction times,
or evidence that a participant executes the recursive reference algorithm.
The shared timestamps for those entries describe recording/import, not seven
simultaneous human decisions. No reaction-time analysis is supported.

[synthetic-lookahead-evaluation-2026-12-05.json](synthetic-lookahead-evaluation-2026-12-05.json)
is correctly labeled synthetic: it contains computed algorithm references,
not participant responses. It remains separate from the six-person cohort.

Only seven move choices per person were collected. No responses to the
separate 18-question probability form were collected; the researcher selected
the seven-choice task as the final exploratory pilot. See
[FINAL_RESULTS.md](../FINAL_RESULTS.md) for the resulting limits on claims.
