import assert from "node:assert/strict";
import { applyAction, cardName } from "../lib/game/engine.ts";
import { observeCardPlay } from "../lib/inference/card-belief.ts";
import { cardPlayCandidates } from "../lib/inference/card-search.ts";

const faceSet = cards => cards.map(cardName).sort().join(" ");

/** Reconstruct the earlier human-seat (unverified), non-forced archive cohort.
 * Final seat types are used only for retrospective eligibility. The returned
 * observation and candidate generator use the public prefix at that decision. */
export function archivedHumanChoices(archive) {
  assert.equal(archive.format, "shengji-human-games");
  const rounds = archive.rounds.filter(r => r.status === "completed").sort((a,b) => a.startedAt - b.startedAt);
  const rows = [];
  for (const [i, round] of rounds.entries()) {
    assert(!round.mode || round.mode === "classic", "Requires four fixed-partnership seats");
    const bury = round.events.findIndex(e => e.type === "bury");
    assert(bury >= 0 && round.initialHands.length === 4 && round.originalBottom.length === 8);
    const g = {
      phase: "bury", rulesVersion: round.rulesVersion, dealer: round.dealer, turn: round.dealer,
      round: round.round, levels: [...round.levelsAtStart], hands: structuredClone(round.initialHands),
      points: [0, 0], result: null, exposedKitty: round.exposedBottom ?? [], trump: round.trump,
      originalKitty: [...round.originalBottom], kitty: [...round.originalBottom],
      trick: [], tricks: [], events: structuredClone(round.events.slice(0, bury)),
    };
    g.hands[g.dealer].push(...g.kitty);
    applyAction(g, g.dealer, {type: "bury", cards: round.buried}, round.events[bury].at);
    const changed = new Set(round.events.filter(e => e.type === "seat-change").map(e => e.seat));
    let lineup = round.finalSeats.map(p => changed.has(p.seat) ? null : p);
    const disconnected = new Set();
    let timeoutSeat, attempt, ply = 0;
    for (const e of round.events) {
      if (e.lineup) lineup = e.lineup;
      if (e.type === "disconnected") disconnected.add(e.seat);
      if (e.type === "reconnected" || e.type === "seat-change") disconnected.delete(e.seat);
      if (e.type === "timeout") timeoutSeat = e.seat;
      if (e.type === "bury") timeoutSeat = undefined;
      if (e.type === "failed-throw") attempt = e.cards;
      if (e.type !== "play") continue;
      assert.equal(g.turn, e.seat);
      const cards = attempt ?? e.cards;
      if ((!e.source || e.source === "unknown") && lineup[e.seat]?.kind === "human" &&
          timeoutSeat !== e.seat && !disconnected.has(e.seat)) {
        const observation = observeCardPlay(g);
        const {moves} = cardPlayCandidates(observation, 32, true);
        const includesRecorded = moves.some(move => faceSet(move) === faceSet(cards));
        if (moves.length !== 1 || !includesRecorded) {
          rows.push({round: i + 1, ply, trick: g.tricks.length + 1, position: g.trick.length + 1,
            attacking: g.turn % 2 !== g.dealer % 2, recorded: cards.map(cardName),
            observation, choiceCount: moves.length, includesRecorded});
        }
      }
      timeoutSeat = undefined;
      attempt = undefined;
      ply++;
      applyAction(g, e.seat, {type: "play", cards}, e.at);
      assert.deepEqual(g.events.findLast(v => v.type === "play").cards, e.cards);
      if (!g.trick.length) assert.deepEqual(g.tricks.at(-1), round.tricks[g.tricks.length - 1]);
    }
    assert.equal(g.phase, "complete");
    assert.deepEqual(g.points, round.points);
    assert.equal(g.result.points, round.result.points);
  }
  return rows;
}
