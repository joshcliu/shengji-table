// Reproduce the existing deterministic experiments without collecting responses or calling an LLM.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(repo, 'outputs/reproduced');
mkdirSync(output, { recursive: true });
const checks = [];
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

function run(script, args = [], log) {
  const result = execFileSync(process.execPath, ['--experimental-strip-types', join(repo, 'scripts', script), ...args],
    { cwd: repo, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (log) writeFileSync(join(output, log), result);
  return result;
}

for (const [script, saved] of [
  ['inference-demo.mjs', 'exact-smoke.json'],
  ['pair-inference-demo.mjs', 'pair-evidence.json'],
  ['heldout-inference.mjs', 'heldout-inference.json'],
]) {
  const result = run(script, ['--json']);
  assert.deepEqual(JSON.parse(result), json(join(repo, 'research/results', saved)));
  writeFileSync(join(output, saved), result);
  checks.push({ experiment: saved, status: 'exact JSON reproduction', sha256: hash(join(output, saved)) });
}

run('compare-short-moves.mjs', ['--out', output], 'move-comparison-run.txt');
for (const name of ['move-comparison.json', 'move-pilot-positions.json', 'move-pilot.md']) {
  assert.equal(readFileSync(join(output, name), 'utf8'), readFileSync(join(repo, 'research/results', name), 'utf8'));
  checks.push({ experiment: name, status: 'byte-identical reproduction', sha256: hash(join(output, name)) });
}

run('generate-synthetic-lookahead.mjs', [repo, join(output, 'lookahead-evaluation.json')], 'lookahead-run.txt');
const reproduced = json(join(output, 'lookahead-evaluation.json'));
const saved = json(join(repo, 'research/data/synthetic-lookahead-evaluation-2026-12-05.json'));
for (const data of [reproduced, saved]) {
  // Runtime measurements and current source commit are provenance, not deterministic policy outputs.
  delete data.sourceCommit;
  for (const p of data.positions) for (const policy of p.policies) delete policy.elapsedMs;
}
assert.deepEqual(reproduced, saved);
checks.push({ experiment: 'lookahead-evaluation.json', status: 'all 14 policies/scores reproduced; timings and source revision excluded',
  sha256: hash(join(output, 'lookahead-evaluation.json')) });

run('analyze-final-results.mjs', [], 'human-analysis-run.txt');
checks.push({ experiment: 'human-move-analysis.json', status: 'six human participants, 42 legal choices scored against recomputed utilities',
  sha256: hash(join(repo, 'research/results/final/human-move-analysis.json')) });
writeFileSync(join(output, 'verification.json'), JSON.stringify({ date: new Date().toISOString().slice(0, 10),
  command: 'npm run research:reproduce', checks,
  llm: 'Saved frozen-model run summarized separately. No new LLM inference or human responses generated.' }, null, 2) + '\n');
console.log(JSON.stringify(checks, null, 2));
