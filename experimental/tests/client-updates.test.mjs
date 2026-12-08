import test from "node:test";
import assert from "node:assert/strict";
import {
  parseResume,
  resumeForView,
  canAutoUpdate,
} from "../lib/client-updates.ts";
const saved = {
  savedAt: 1000,
  code: "SHARED88",
  seat: 0,
  gameId: 500,
  phase: "bury",
  selected: [1, 2, 3],
  autoplay: true,
  name: "Joshua",
  showHistory: true,
};
const view = {
  code: "SHARED88",
  you: 0,
  game: { id: 500, phase: "bury", hand: [1, 3, 4] },
};
test("update restores own surviving selection and autoplay in the same game", () => {
  assert.deepEqual(parseResume(JSON.stringify(saved), 2000), saved);
  assert.deepEqual(resumeForView(saved, view), {
    selected: [1, 3],
    autoplay: true,
  });
});
test("update never restores another seat or previous game selection", () => {
  for (const changed of [
    { ...view, you: 1 },
    { ...view, game: { ...view.game, id: 501 } },
    { ...view, game: null },
  ])
    assert.deepEqual(resumeForView(saved, changed), {
      selected: [],
      autoplay: false,
    });
  assert.deepEqual(
    resumeForView(saved, { ...view, game: { ...view.game, phase: "play" } }),
    { selected: [], autoplay: true },
  );
});
test("switching tables restores staged cards only on the same play", () => {
  const staged = { ...saved, phase: "play", trickNumber: 1, trickSize: 0 };
  const game = { ...view.game, phase: "play", tricks: [{}], trick: [] };
  assert.deepEqual(resumeForView(staged, { ...view, game }).selected, [1, 3]);
  for (const changed of [{ ...game, trick: [{}] }, { ...game, tricks: [{}, {}] }]) {
    assert.deepEqual(resumeForView(staged, { ...view, game: changed }), {
      selected: [], autoplay: true,
    });
  }
  assert.equal(parseResume(JSON.stringify({ ...staged, trickSize: -1 }), 2000), null);
});
test("expired, corrupt, and malformed update state is ignored", () => {
  for (const raw of [
    "invalid",
    "null",
    JSON.stringify({ ...saved, selected: [999] }),
    JSON.stringify({ ...saved, seat: 10 }),
  ])
    assert.equal(parseResume(raw, 2000), null);
  assert.equal(parseResume(JSON.stringify(saved), 602000), null);
});
test("update waits for submitted moves and prevents rapid reload loops", () => {
  assert.equal(canAutoUpdate("new", "old", true, 0, 60000), false);
  assert.equal(canAutoUpdate("new", "old", false, 0, 60000), true);
  assert.equal(canAutoUpdate("new", "new", false, 0, 60000), false);
  assert.equal(canAutoUpdate("new", "old", false, 59000, 60000), false);
  assert.equal(canAutoUpdate("new", "old", false, 59000, 89000), true);
  assert.equal(canAutoUpdate("", "old", false, 0, 60000), false);
});
