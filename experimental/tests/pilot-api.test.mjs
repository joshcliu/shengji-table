// Run against a local preview with its migrations applied.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {positions} = JSON.parse(readFileSync(new URL("../../research/results/move-pilot-positions.json", import.meta.url)));
const endpoint = new URL("/api/pilot", process.env.PILOT_TEST_URL || "http://127.0.0.1:5187");
assert.ok(["127.0.0.1", "localhost"].includes(endpoint.hostname), "Use a local preview for test submissions");
const study = "short-moves-v1";

test("seven independent plays persist, with ordered, idempotent submissions and private progress", async () => {
  const token = crypto.randomUUID();
  async function request(body, key = token) {
    const response = await fetch(endpoint, {
      method: body ? "POST" : "GET",
      headers: {Authorization: "Bearer " + key, "Content-Type": "application/json"},
      body: body ? JSON.stringify(body) : undefined,
    });
    return {status: response.status, json: await response.json()};
  }
  const play = (p, cards) => request({study, position: p.id, cards});
  assert.deepEqual(await request(), {status: 200, json: {next: 0}});
  assert.equal((await request(null, "invalid")).status, 401);
  assert.equal((await play(positions[1], positions[1].legalMoves[0])).status, 409);
  for (const [i, p] of positions.entries()) {
    let cards = [...p.legalMoves[0]];
    if (p.id === "P06") {
      // Use the other physical five in a mixed play. Only the face choice matters.
      cards = [...p.legalMoves[1]];
      const copy = p.observation.hand.find(c => c !== cards[0] && (c >> 1) === (cards[0] >> 1));
      assert.ok(copy !== undefined);
      cards[0] = copy;
      assert.equal((await play(p, [copy, copy])).status, 400);
    }
    assert.equal((await play(p, [107])).status, 400);
    const expected = {status: 200, json: {next: i+1}};
    const attempts = await Promise.all([play(p, cards), play(p, [...cards].reverse())]);
    assert.deepEqual(attempts, [expected, expected]);
    const other = p.legalMoves.at(-1);
    assert.equal((await play(p, other)).status, 409);
    assert.deepEqual(await request(), expected);
  }
  assert.deepEqual(await request(null, crypto.randomUUID()), {status: 200, json: {next: 0}});
});

test("simulated moves use their own cohort and do not advance the participant session", async () => {
  const token = crypto.randomUUID();
  const simulated = new URL(endpoint);
  simulated.searchParams.set("study", study + "-sol");
  const pick = {position: positions[0].id, cards: positions[0].legalMoves[0]};
  async function request(url, body) {
    return fetch(url, {
      method: body ? "POST" : "GET",
      headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
      body: body && JSON.stringify(body),
    });
  }
  assert.equal((await request(endpoint, {...pick, study: study + "-sol"})).status, 400);
  assert.equal((await request(simulated, {...pick, study})).status, 400);
  assert.deepEqual(await (await request(simulated, {...pick, study: study + "-sol"})).json(), {next: 1});
  assert.deepEqual(await (await request(endpoint)).json(), {next: 0});
  assert.deepEqual(await (await request(simulated)).json(), {next: 1});
});
