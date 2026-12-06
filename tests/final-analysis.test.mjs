import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { scoreChoices, logChoiceProbability, validateResponses, validateHumanProvenance,
  clusterSummary, exactSignFlip } from '../scripts/analyze-final-results.mjs';

test('human analysis validates the human cohort and rejects generated response sources', () => {
  const humans = JSON.parse(readFileSync(new URL('../research/data/participants-2026-12-05.json', import.meta.url)));
  validateHumanProvenance(humans);
  assert.equal(humans.profiles.length, 6);
  assert.equal(Object.hasOwn(humans.provenance_correction, 'prior_labels'), false);
  assert.equal(Object.hasOwn(humans.validation, 'prior_validation'), false);
  const generated = structuredClone(humans);
  generated.synthetic = true;
  assert.throws(() => validateHumanProvenance(generated), /nonsynthetic/);
  humans.profiles[3].responses[0].source = 'algorithm_generated';
  assert.throws(() => validateHumanProvenance(humans), /Generated choices/);
});

test('provenance correction preserves every active and superseded observed choice', () => {
  const humans = JSON.parse(readFileSync(new URL('../research/data/participants-2026-12-05.json', import.meta.url)));
  // Fixed digest of the observations before removing obsolete classification metadata.
  const observations = humans.profiles.map(p => ({ profile: p.profile_id,
    responses: p.responses.map(r => [r.position, r.option_index, r.physical_cards, r.cards, r.recorded_at]),
    response_history: p.response_history ?? null }));
  assert.equal(createHash('sha256').update(JSON.stringify(observations)).digest('hex'),
    'ae8b7441a4807d278a1ea26e06742da94c4175f939ce3fa51a09072382f24932');
});

test('cluster intervals preserve constant participant scores, and paired sign flips enumerate all assignments', () => {
  assert.deepEqual(clusterSummary([0.5, 0.5, 0.5]).bootstrap95, [0.5, 0.5]);
  assert.equal(exactSignFlip([1, 1, 1, 1, 1, 1]).twoSidedP, 2 / 64);
  assert.equal(exactSignFlip([0, 0, 0, 0, 0, 0]).twoSidedP, 1);
  assert.deepEqual(clusterSummary([0, 1, 2]), clusterSummary([0, 1, 2]));
});

test('ties count as agreement without inventing regret, and random agreement respects legal choice counts', () => {
  const result = scoreChoices([1, 0], [
    { values: [2, 2, 0], best: [0, 1] }, { values: [0, 3], best: [1] },
  ]);
  assert.equal(result.matches, 1);
  assert.equal(result.meanRegretPoints, 1.5);
  assert.equal(result.randomChoiceExpectedMatches, 2 / 3 + 1 / 2);
});

test('choice likelihood is uniform at beta zero, stable for large utilities, and insensitive to a score offset', () => {
  assert.equal(logChoiceProbability([10000, -10000], 1, 0), -Math.log(2));
  assert(Number.isFinite(logChoiceProbability([10000, -10000], 1, 4)));
  assert.equal(logChoiceProbability([3, 5], 0, 1), logChoiceProbability([103, 105], 0, 1));
});

test('complete-looking response sets with duplicate positions are rejected', () => {
  const move = { position: 'P01', option_index: 0, option_label: 'A', physical_cards: [2], cards: ['3♠'] };
  assert.throws(() => validateResponses([{ profile_id: 'S01', responses: [move, move] }],
    [{ id: 'P01', legalMoves: [[2]] }, { id: 'P02', legalMoves: [[3]] }]), /Duplicate position/);
});

test('illegal card sets and a mismatch between the selected option and cards are rejected', () => {
  assert.throws(() => validateResponses([{ profile_id: 'S01', responses: [
    { position: 'P01', option_index: 0, option_label: 'A', physical_cards: [3], cards: ['3♠'] },
  ] }], [{ id: 'P01', legalMoves: [[2]] }]), /mismatched move/);
});
