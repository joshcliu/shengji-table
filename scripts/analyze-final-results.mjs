import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compareMoveModels } from '../lib/inference/rollout.ts';
import { cardName, face } from '../lib/game/engine.ts';
import { seededRandom } from '../lib/inference/scenarios.ts';

export function validateHumanProvenance(data) {
  assert.equal(data.synthetic, false, 'Human analysis requires nonsynthetic data');
  assert.equal(data.independent_participant, true);
  assert(data.provenance_correction?.basis, 'Document the provenance correction');
  assert(data.profiles.length > 1);
  for (const p of data.profiles) {
    assert.equal(p.source_type, 'independent_human_reviewer');
    assert.equal(p.independent_participant, true);
    assert.equal(p.project_author, false);
    assert(p.responses.every(r => r.source !== 'algorithm_generated'), 'Generated choices cannot enter human analysis');
  }
}

const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;

// Resample whole participants (or whole deals), retaining their repeated measures.
export function clusterSummary(values, seed = 9661205) {
  assert(values.length > 1 && values.every(Number.isFinite));
  const rng = seededRandom(seed), draws = [];
  for (let b = 0; b < 10000; b++) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[Math.floor(rng() * values.length)];
    draws.push(sum / values.length);
  }
  draws.sort((a, b) => a - b);
  return { units: values.length, mean: mean(values), bootstrap95: [draws[249], draws[9749]],
    unitValues: values, bootstrapReplicates: draws.length, seed };
}

export function exactSignFlip(differences) {
  assert(differences.length > 0 && differences.length <= 20 && differences.every(Number.isFinite));
  const observed = Math.abs(mean(differences));
  let extreme = 0;
  const permutations = 2 ** differences.length;
  for (let mask = 0; mask < permutations; mask++) {
    const value = Math.abs(mean(differences.map((d, i) => mask & (1 << i) ? d : -d)));
    extreme += Number(value >= observed - 1e-12);
  }
  return { twoSidedP: extreme / permutations, permutations,
    assumption: 'Exploratory paired sign-symmetry reference; model labels were not randomized. Unadjusted for multiple comparisons.' };
}

export function logChoiceProbability(values, choice, beta) {
  assert(beta >= 0 && Number.isFinite(beta));
  assert(Number.isInteger(choice) && choice >= 0 && choice < values.length);
  const top = Math.max(...values), shifted = values.map(v => beta * (v - top));
  return shifted[choice] - Math.log(shifted.reduce((s, x) => s + Math.exp(x), 0));
}

export function scoreChoices(choices, models, beta = 1) {
  assert(choices.length && choices.length === models.length);
  let matches = 0, regret = 0, logLikelihood = 0, chanceMatches = 0;
  choices.forEach((choice, i) => {
    const model = models[i];
    assert(model.values.every(Number.isFinite));
    assert(Number.isInteger(choice) && choice >= 0 && choice < model.values.length);
    const loss = Math.max(...model.values) - model.values[choice];
    assert(loss >= -1e-10);
    matches += Number(model.best.includes(choice));
    regret += Math.max(0, loss);
    chanceMatches += model.best.length / model.values.length;
    logLikelihood += logChoiceProbability(model.values, choice, beta);
  });
  return { decisions: choices.length, matches, matchRate: matches / choices.length,
    meanRegretPoints: regret / choices.length, logLikelihood, beta,
    randomChoiceExpectedMatches: chanceMatches };
}

export function validateResponses(profiles, positions) {
  const byId = new Map(positions.map(p => [p.id, p]));
  assert.equal(new Set(profiles.map(p => p.profile_id)).size, profiles.length, 'Duplicate profile ID');
  for (const profile of profiles) {
    assert.equal(profile.responses.length, positions.length, 'Incomplete profile');
    assert.equal(new Set(profile.responses.map(r => r.position)).size, positions.length, 'Duplicate position');
    for (const response of profile.responses) {
      const position = byId.get(response.position);
      assert(position, 'Unknown position');
      assert.deepEqual(response.physical_cards, position.legalMoves[response.option_index], 'Illegal or mismatched move');
      assert.equal(response.option_label, String.fromCharCode(65 + response.option_index));
      assert.deepEqual(response.cards, response.physical_cards.map(cardName));
    }
  }
}

const moveKey = cards => cards.map(face).sort((a, b) => a - b).join(',');
const disjoint = (a, b) => a.every(i => !b.includes(i));

export function analyze(repo) {
  const results = join(repo, 'research/results'), output = join(results, 'final');
  mkdirSync(output, { recursive: true });
  const read = path => JSON.parse(readFileSync(join(repo, path), 'utf8'));
  const dataPath = 'research/data/participants-2026-12-05.json';
  const data = read(dataPath);
  const packet = read('research/results/move-pilot-positions.json').positions;
  const key = read('research/results/move-comparison.json');
  const lookahead = read('research/data/synthetic-lookahead-evaluation-2026-12-05.json');
  validateResponses(data.profiles, packet);
  validateHumanProvenance(data);
  const packetHash = createHash('sha256').update(readFileSync(join(repo, 'research/results/move-pilot-positions.json'))).digest('hex');
  assert.equal(data.survey_packet_sha256, packetHash, 'Participant packet differs from the scored packet');
  const names = ['frequency', 'suit', 'suit-pair'];
  const decisions = new Map([
    ...key.deals.flatMap(d => d.decisions),
    ...key.pairReserve.searches.map(s => s.found), key.ownerReserve.found,
  ].map(d => [d.id, d]));
  const focal = { P02: 50, P07: 77 };
  const items = packet.map(position => {
    const recomputed = compareMoveModels(position.observation, focal[position.id] === undefined ? [] : [focal[position.id]]);
    assert.deepEqual(recomputed.moves.map(moveKey), position.legalMoves.map(moveKey));
    const saved = decisions.get(key.pilotIndex[position.id]);
    for (const name of names) assert.deepEqual(recomputed.models[name], saved.models[name]);
    const models = Object.fromEntries(names.map(name => [name, {
      deals: recomputed.models[name].deals,
      values: recomputed.models[name].expectedTeamPoints, best: recomputed.models[name].best,
    }]));
    const owner = recomputed.equalOwners[0];
    const condition = position.id === 'P01' ? 'suit' : focal[position.id] === undefined ? 'pair' : 'owner weighting';
    return { position: position.id, sourceId: key.pilotIndex[position.id], condition,
      selection: position.id === 'P01' || position.id === 'P02' ? '24-deal stratified batch' : 'separately screened diagnostic example',
      observer: position.observation.observer, trump: position.observation.trump,
      options: position.legalMoves.map((m, i) => ({ index: i, letter: String.fromCharCode(65 + i), cards: m.map(cardName) })),
      models, ...(owner ? { equalOwner: { card: cardName(owner.card), dealsBySeat: owner.dealsBySeat,
        values: owner.expectedTeamPoints, best: owner.best } } : {}) };
  });
  const betas = [0, 0.25, 0.5, 1, 2, 4];
  const profiles = data.profiles.map(profile => {
    const byPosition = new Map(profile.responses.map(r => [r.position, r]));
    const choices = items.map(p => byPosition.get(p.position).option_index);
    const scored = Object.fromEntries(names.map(name => [name, scoreChoices(choices, items.map(p => p.models[name]))]));
    const sensitivity = betas.map(beta => ({ beta, logLikelihood: Object.fromEntries(names.map(name =>
      [name, scoreChoices(choices, items.map(p => p.models[name]), beta).logLikelihood])) }));
    const horizons = [1, 2].map(horizon => {
      const models = items.map(item => {
        const p = lookahead.positions.find(p => p.position === item.position).policies.find(p => p.horizonTricks === horizon);
        const values = p.scores.map(s => s.expectedOwnPoints);
        const best = values.flatMap((v, i) => Math.abs(v - Math.max(...values)) < 1e-10 ? [i] : []);
        return { values, best };
      });
      return { horizonTricks: horizon, ...scoreChoices(choices, models),
        exactPolicyMatches: items.filter((item, i) => lookahead.positions.find(p => p.position === item.position)
          .policies.find(p => p.horizonTricks === horizon).optionIndex === choices[i]).length };
    });
    return { profile: profile.profile_id, source: profile.source_type,
      choices: choices.map((i, j) => ({ position: items[j].position, index: i, letter: String.fromCharCode(65 + i) })),
      vector: choices.map(i => String.fromCharCode(65 + i)).join(''), models: scored, sensitivity, horizons };
  });
  function summarizeGroup(group) {
    return Object.fromEntries(names.map(name => {
      const rows = group.map(p => p.models[name]), n = rows.reduce((s, r) => s + r.decisions, 0);
      const matches = rows.reduce((s, r) => s + r.matches, 0);
      return [name, { profiles: rows.length, decisions: n, matches, matchRate: matches / n,
        meanRegretPoints: rows.reduce((s, r) => s + r.meanRegretPoints * r.decisions, 0) / n,
        logLikelihoodBeta1: rows.reduce((s, r) => s + r.logLikelihood, 0),
        randomChoiceExpectedMatches: rows.reduce((s, r) => s + r.randomChoiceExpectedMatches, 0) }];
    }));
  }
  const contrasts = items.map(item => {
    const left = item.condition === 'suit' ? item.models.frequency : item.condition === 'pair' ? item.models.suit : item.equalOwner;
    const right = item.models['suit-pair'];
    return { position: item.position, condition: item.condition,
      left: item.condition === 'suit' ? 'frequency' : item.condition === 'pair' ? 'suit' : 'equal owner',
      right: 'suit-pair', leftBest: left.best, rightBest: right.best, disjointPredictions: disjoint(left.best, right.best),
      participants: profiles.map(p => {
        const choice = p.choices.find(c => c.position === item.position).index;
        return { profile: p.profile, choice, supportsLeft: left.best.includes(choice), supportsRight: right.best.includes(choice) };
      }) };
  });
  const allMain = key.deals.flatMap(d => d.decisions);
  const mainBatch = { deals: key.deals.length, turns: allMain.length,
    choices: allMain.filter(d => d.moves.length > 1).length,
    pairSupportReductions: allMain.filter(d => d.models['suit-pair'].deals < d.models.suit.deals).length,
    pairChangesMoveValues: allMain.filter(d => d.moves.length > 1 && d.models.suit.expectedTeamPoints.some((v, i) =>
      Math.abs(v - d.models['suit-pair'].expectedTeamPoints[i]) > 1e-10)).length,
    pairDisjointBestMoves: allMain.filter(d => disjoint(d.models.suit.best, d.models['suit-pair'].best)).length,
    frequencySuitDisjointBestMoves: allMain.filter(d => disjoint(d.models.frequency.best, d.models.suit.best)).length,
    selection: 'Half the deals were selected for a broken-pair opening; this is not a natural-play prevalence estimate.',
  };
  assert.equal(mainBatch.turns, 296); assert.equal(mainBatch.choices, 154);
  assert.equal(mainBatch.pairSupportReductions, 12); assert.equal(mainBatch.pairChangesMoveValues, 9);
  const history = data.profiles.flatMap(p => (p.response_history ?? []).map(old => ({ profile: p.profile_id, old,
    current: p.responses.find(r => r.position === old.position) })));
  const group = summarizeGroup(profiles);
  const contrastsToScore = [['frequency', 'suit'], ['suit', 'suit-pair'], ['frequency', 'suit-pair']];
  const pairedComparisons = contrastsToScore.flatMap(([left, right]) =>
    ['matchRate', 'meanRegretPoints', 'logLikelihood'].map(metric => {
      const differences = profiles.map(p => p.models[right][metric] - p.models[left][metric]);
      return { left, right, metric, direction: 'right minus left',
        ...clusterSummary(differences), ...exactSignFlip(differences) };
    }));
  const conditionSummaries = ['suit', 'pair', 'owner weighting'].map(condition => {
    const indices = items.flatMap((p, i) => p.condition === condition ? [i] : []);
    const labels = condition === 'owner weighting' ? ['equal-owner', 'suit-pair'] : names;
    return { condition, items: indices.map(i => items[i].position),
      models: Object.fromEntries(labels.map(name => {
        const rows = profiles.map(p => scoreChoices(indices.map(i => p.choices[i].index),
          indices.map(i => name === 'equal-owner' ? items[i].equalOwner : items[i].models[name])));
        return [name, { participants: rows.length, decisions: rows.length * indices.length,
          matches: rows.reduce((s, r) => s + r.matches, 0), matchRate: mean(rows.map(r => r.matchRate)),
          meanRegretPoints: mean(rows.map(r => r.meanRegretPoints)), logLikelihoodBeta1: rows.reduce((s, r) => s + r.logLikelihood, 0) }];
      })) };
  });
  const result = {
    provenance: { synthetic: false, independentHumanParticipants: profiles.length,
      humanChoices: profiles.reduce((s, p) => s + p.choices.length, 0), algorithmicParticipants: 0,
      sourceCommit: data.source_commit, surveyPacketSha256: packetHash,
      participantFile: dataPath, participantFileSha256: createHash('sha256').update(readFileSync(join(repo, dataPath))).digest('hex'),
      correction: data.provenance_correction,
      inference: 'Exploratory consistency of six participants on seven fixed diagnostic move items. Participant bootstrap intervals condition on this item set; 42 choices are not 42 independent participants.',
    },
    methods: { ties: 'Every tied best move counts as agreement; regret is the model-optimal expected final partnership points minus the chosen move value.',
      continuation: 'The three belief models use the same deterministic heuristic continuation to the deal end.',
      likelihood: 'Fixed softmax exp(beta * expected points); beta is not fitted. Sensitivity grid is descriptive.', betas,
      horizonReferences: 'Separate information-constrained recursive one-/two-trick algorithm references. Human S04/S05 reported similar usual heuristics; this does not establish that humans execute those algorithms.',
      uncertainty: '10,000 whole-participant percentile bootstrap replicates, seed 9661205, fixed seven items. Six participants give coarse uncertainty. Paired sign-flip p-values are exploratory and unadjusted.',
      cognitiveScope: 'Move choices conflate beliefs with planning and utility. No direct human probability estimates were collected. Agreement cannot identify a cognitive algorithm.',
      selection: 'P01/P02 are from a stratified 24-deal batch; P03-P07 were screened for model disagreement. All items are diagnostic, not a representative random sample.' },
    mainBatch, items, profiles, contrasts, conditionSummaries, pairedComparisons,
    groups: { independentHumanReviewers: group },
    participantUncertainty: Object.fromEntries(names.map(name => [name,
      Object.fromEntries(['matchRate', 'meanRegretPoints', 'logLikelihood'].map(metric =>
        [metric, clusterSummary(profiles.map(p => p.models[name][metric]))]))])),
    likelihoodSensitivity: betas.map(beta => ({ beta, logLikelihood: Object.fromEntries(names.map(name =>
      [name, profiles.reduce((s, p) => s + p.sensitivity.find(x => x.beta === beta).logLikelihood[name], 0)])) })),
    leaveOneParticipantOut: profiles.map(excluded => ({ excluded: excluded.profile,
      models: summarizeGroup(profiles.filter(p => p !== excluded)) })),
    retakes: { count: history.length, changedChoices: history.filter(h => h.old.option_index !== h.current.option_index).length,
      positions: history.map(h => ({ profile: h.profile, position: h.old.position, original: h.old.option_label, confirmed: h.current.option_label })),
      reason: 'S01 reported misunderstanding the changed trump; P02/P03 were re-administered with highlighted trump. Original records remain preserved.' },
  };
  writeFileSync(join(output, 'human-move-analysis.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = analyze(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
  console.log(JSON.stringify({ participants: result.profiles.length, decisions: result.provenance.humanChoices,
    human: result.groups.independentHumanReviewers, mainBatch: result.mainBatch }, null, 2));
}
