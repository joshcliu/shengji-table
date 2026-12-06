// node --experimental-strip-types scripts/generate-synthetic-lookahead.mjs REPO OUTPUT_JSON
// Finite-horizon, information-constrained lookahead under legality-only beliefs.
// This is NOT an equilibrium solver: observed choices are not strategic likelihoods.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const [repoArg, outputArg] = process.argv.slice(2);
if (!repoArg || !outputArg) throw Error('Supply a Shengji repository and output JSON path.');
const repo = resolve(repoArg), output = resolve(outputArg);
const moduleAt = path => import(pathToFileURL(join(repo, path)).href);
const { face, points, winner, cardName } = await moduleAt('lib/game/engine.ts');
const { legalMoves } = await moduleAt('lib/inference/rollout.ts');
const { enumerateConsistentDeals } = await moduleAt('lib/inference/exact.ts');
const { rolloutPositions } = await moduleAt('lib/inference/rollout-positions.ts');
const faceKey = cards => cards.map(face).sort((a, b) => a - b).join(',');
const historyKey = history => history.map(t => t.map(p => p.seat + ':' + faceKey(p.cards)).join(';')).join('/');
const currentTrick = history => history.at(-1)?.length < 4 ? history.at(-1) : [];

function createSolver(deck, trump) {
  // Decision keys contain ONLY the acting seat's hand and public information.
  // Equivalent physical copies share policies, but still receive their exact
  // multiplicity when summing over enumerated physical deals.
  const policies = new Map(), outcomes = new Map();
  const stats = { informationSets: 0, physicalDeals: 0, simulatedStates: 0, forcedDecisions: 0 };
  function choose(o, horizon) {
    assert(horizon > 0 && Number.isInteger(horizon));
    const hkey = historyKey(o.history);
    const key = [horizon, o.observer, faceKey(o.hand), o.handSizes.join(','), hkey].join('|');
    if (policies.has(key)) return policies.get(key);
    const moves = legalMoves(o.hand, currentTrick(o.history), trump);
    assert(moves.length > 0);
    if (moves.length === 1) {
      stats.forcedDecisions++;
      const result = { choiceKey: faceKey(moves[0]), forced: true };
      policies.set(key, result);
      return result;
    }
    stats.informationSets++;
    const sums = moves.map(() => [0, 0]);
    let count = 0;
    for (const hands of enumerateConsistentDeals(o, 'suit-pair')) {
      count++; stats.physicalDeals++;
      moves.forEach((move, i) => {
        const value = play(hands, o.history, o.observer, horizon, move);
        sums[i][0] += value[0]; sums[i][1] += value[1];
      });
    }
    assert(count > 0, 'A reachable observation must have a compatible deal.');
    const team = o.observer % 2, other = 1 - team;
    let best = 0;
    for (let i = 1; i < moves.length; i++) {
      if (sums[i][team] > sums[best][team] ||
          (sums[i][team] === sums[best][team] && sums[i][other] < sums[best][other])) best = i;
    }
    const tied = moves.flatMap((m, i) =>
      sums[i][team] === sums[best][team] && sums[i][other] === sums[best][other] ? [faceKey(m)] : []);
    const result = {
      choiceKey: faceKey(moves[best]), tied, consistentPhysicalDeals: count,
      scores: moves.map((m, i) => ({ moveKey: faceKey(m),
        ownPointSum: sums[i][team], opponentPointSum: sums[i][other],
        expectedOwnPoints: sums[i][team] / count,
        expectedOpponentPoints: sums[i][other] / count })),
    };
    policies.set(key, result);
    return result;
  }
  function play(hands, history, seat, horizon, move) {
    // Actual hidden hands are used only to resolve a hypothetical world. They
    // are never passed to choose(): every continuation reconstructs its own view.
    const key = [horizon, seat, hands.map(faceKey).join('/'), historyKey(history), faceKey(move)].join('|');
    if (outcomes.has(key)) return outcomes.get(key);
    stats.simulatedStates++;
    assert(move.every(card => hands[seat].includes(card)));
    const nextHands = hands.map((h, s) => s === seat ? h.filter(c => !move.includes(c)) : h);
    const last = currentTrick(history);
    const trick = [...last, { seat, cards: move }];
    const nextHistory = last.length ? [...history.slice(0, -1), trick] : [...history, trick];
    const reward = [0, 0];
    let nextSeat = (seat + 1) % 4, remaining = horizon;
    if (trick.length === 4) {
      nextSeat = winner(trick, trump);
      reward[nextSeat % 2] = points(trick.flatMap(p => p.cards));
      remaining--;
    }
    if (remaining && nextHands.some(h => h.length)) {
      const nextObservation = { deck, trump, observer: nextSeat,
        hand: nextHands[nextSeat], handSizes: nextHands.map(h => h.length), history: nextHistory };
      const decision = choose(nextObservation, remaining);
      const nextMove = legalMoves(nextObservation.hand, currentTrick(nextHistory), trump)
        .find(m => faceKey(m) === decision.choiceKey);
      assert(nextMove, 'Policy must choose a move legal for this actor.');
      const future = play(nextHands, nextHistory, nextSeat, remaining, nextMove);
      reward[0] += future[0]; reward[1] += future[1];
    }
    outcomes.set(key, reward);
    return reward;
  }
  return { choose, stats };
}

// Independent, hand-computable checks. On a final follow, bank a ten under a
// partner's ace; under an opponent's ace, give up the zero-point seven instead.
// On the following forced trick, the saved ten goes to the partner in 1/3 of deals.
for (const [i, { observation: o }] of rolloutPositions.slice(0, 2).entries()) {
  const before = structuredClone(o), solver = createSolver(o.deck, o.trump);
  const one = solver.choose(o, 1), two = solver.choose(o, 2);
  const keys = legalMoves(o.hand, currentTrick(o.history), o.trump).map(faceKey);
  assert.equal(one.choiceKey, keys[i === 0 ? 1 : 0]);
  assert.equal(two.choiceKey, keys[i === 0 ? 1 : 0]);
  assert.deepEqual(one.scores.map(x => x.expectedOwnPoints), i === 0 ? [0, 10] : [0, 0]);
  assert.deepEqual(one.scores.map(x => x.expectedOpponentPoints), i === 0 ? [0, 0] : [0, 10]);
  assert.deepEqual(two.scores.map(x => x.expectedOwnPoints), i === 0 ? [10 / 3, 10] : [10 / 3, 0]);
  assert(two.scores.every(x => x.expectedOwnPoints + x.expectedOpponentPoints === 10));
  assert.deepEqual(o, before, 'Evaluation must not mutate the observation.');
}
console.error('Hand-computable one- and two-trick checks passed.');

const packet = JSON.parse(readFileSync(join(repo, 'research/results/move-pilot-positions.json')));
const report = {
  synthetic: true, sourceCommit: execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  method: 'Exhaustive finite-horizon recursive choice under uniform legality-only beliefs at every information set.',
  information: 'Each acting seat uses only its own hand, public history, capacities, trump, and the public deck.',
  objective: 'Maximize expected own partnership points; ties minimize expected opponent points, then canonical legal move order.',
  horizon: 'Count the current partial trick, if any. Stop after the requested number of trick completions or deal end.',
  limitations: 'No strategic action likelihoods or equilibrium guarantee. Synthetic algorithmic reference profiles, not human observations.',
  validation: 'Hand-computable partner/opponent ace fixtures, point conservation, observation immutability, legal action checks.',
  positions: [],
};
for (const position of packet.positions) {
  const o = position.observation, before = structuredClone(o), solver = createSolver(o.deck, o.trump);
  const row = { position: position.id, policies: [] };
  for (const horizon of [1, 2]) {
    const start = performance.now(), result = solver.choose(o, horizon);
    const option = position.legalMoves.findIndex(m => faceKey(m) === result.choiceKey);
    assert(option >= 0);
    row.policies.push({ horizonTricks: horizon, optionIndex: option,
      optionLabel: String.fromCharCode(65 + option), physicalCards: position.legalMoves[option],
      cards: position.legalMoves[option].map(cardName),
      tiedOptions: position.legalMoves.flatMap((m, i) => result.tied.includes(faceKey(m)) ? [i] : []),
      consistentPhysicalDeals: result.consistentPhysicalDeals,
      scores: position.legalMoves.map((m, i) => ({ optionIndex: i, cards: m.map(cardName),
        ...result.scores.find(s => s.moveKey === faceKey(m)) })),
      elapsedMs: performance.now() - start,
    });
    console.error(position.id, 'horizon', horizon, 'done;', solver.stats.informationSets, 'information sets');
  }
  assert.deepEqual(o, before);
  row.searchStats = { ...solver.stats };
  report.positions.push(row);
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
}
assert.equal(report.positions.length, 7);
// A one-trick decision in the last seat has no hidden continuation: score it
// directly from the four public plays, independently of the recursive search.
for (const id of ['P04', 'P06']) {
  const position = packet.positions.find(p => p.id === id), o = position.observation;
  const result = report.positions.find(p => p.position === id).policies.find(p => p.horizonTricks === 1);
  result.scores.forEach((score, i) => {
    const trick = [...currentTrick(o.history), { seat: o.observer, cards: position.legalMoves[i] }];
    const captured = points(trick.flatMap(p => p.cards));
    const ours = winner(trick, o.trump) % 2 === o.observer % 2;
    assert.equal(score.expectedOwnPoints, ours ? captured : 0);
    assert.equal(score.expectedOpponentPoints, ours ? 0 : captured);
  });
}
// In these three positions, two more tricks necessarily finish the deal.
// Every action must allocate exactly the remaining deck points to the two teams.
for (const id of ['P03', 'P05', 'P07']) {
  const o = packet.positions.find(p => p.id === id).observation;
  const banked = o.history.filter(t => t.length === 4).reduce((s, t) => s + points(t.flatMap(p => p.cards)), 0);
  const remaining = points(o.deck) - banked;
  const result = report.positions.find(p => p.position === id).policies.find(p => p.horizonTricks === 2);
  assert(result.scores.every(s => s.ownPointSum + s.opponentPointSum === remaining * result.consistentPhysicalDeals));
}
report.validation += ' Packet: direct terminal-trick oracle for P04/P06; exact remaining-point conservation for P03/P05/P07.';
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.error('All 14 requested policy choices evaluated.');
