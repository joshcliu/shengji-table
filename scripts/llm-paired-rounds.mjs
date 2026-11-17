// node --experimental-strip-types scripts/llm-paired-rounds.mjs PYTHON LOCAL_MODEL [DEALS]
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { basename, dirname } from "node:path";
import {
  cardName,
  chooseHeuristicPlay,
  face,
  points,
  winner,
} from "../lib/game/engine.ts";
import { inferExact } from "../lib/inference/exact.ts";
import { evaluateRollout } from "../lib/inference/rollout.ts";
import {
  card,
  seededRandom,
  smallLegalPlays,
} from "../lib/inference/scenarios.ts";

const [python, modelPath, count = "12"] = process.argv.slice(2);
if (!python || !modelPath || !Number.isSafeInteger(+count) || +count < 1)
  throw Error(
    "Supply a Python with mlx-lm, a local model snapshot, and a positive deal count.",
  );
const deck = [
  card("S", 3),
  card("S", 3, 1),
  card("S", 5),
  card("S", 10),
  card("S", 10, 1),
  card("H", 13),
  card("H", 5),
  card("H", 5, 1),
  card("H", 14),
  card("H", 14, 1),
  card("D", 4),
  card("D", 4, 1),
  card("D", 14),
  card("D", 14, 1),
  card("C", 3),
  card("C", 3, 1),
];
const trump = { suit: "C", rank: 2 },
  labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const names = (cs) => cs.map(cardName).join(" ");
const worker = spawn(
  python,
  [fileURLToPath(new URL("./pilot-llm-worker.py", import.meta.url)), modelPath],
  {
    stdio: ["pipe", "pipe", "inherit"],
    env: {
      ...process.env,
      HF_HUB_OFFLINE: "1",
      TOKENIZERS_PARALLELISM: "false",
    },
  },
);
const lines = createInterface({ input: worker.stdout })[Symbol.asyncIterator]();
async function read() {
  const { done, value } = await lines.next();
  if (done) throw Error("Local language model stopped before answering.");
  return JSON.parse(value);
}
function promptFor(o, moves, score, assisted) {
  const history = o.history
    .map(
      (trick, i) =>
        `Trick ${i + 1}: ${trick.map((p) => p.seat + "=" + names(p.cards)).join("; ")}`,
    )
    .join("\n");
  const prompt = [
    `Play reduced Shengji. You are seat ${o.observer}, partnered with ${(o.observer + 2) % 4}. Seats act clockwise. Win by capturing over half of 45 points. Fives score 5, tens and kings 10. Clubs are trump. Follow suit, follow pairs if possible. Strongest qualifying play wins and leads next. No bottom.`,
    "Deck: " + names(deck),
    "Your hand: " + names(o.hand),
    "Cards left by seat 0–3: " + o.handSizes.join(", "),
    "Team points (0+2, 1+3): " + score.join(", "),
    history || "No cards played.",
  ];
  if (assisted) {
    const posterior = inferExact(o, "suit-pair");
    const exposed = new Set([
      ...o.hand,
      ...o.history.flatMap((t) => t.flatMap((p) => p.cards)),
    ]);
    const faces = [...new Set(deck.filter((c) => !exposed.has(c)).map(face))];
    prompt.push(
      "Chance each other player holds at least one copy (uniform legal deals):",
    );
    for (const s of [0, 1, 2, 3].filter((s) => s !== o.observer))
      prompt.push(
        "Seat " +
          s +
          ": " +
          faces
            .map(
              (f) =>
                cardName(f * 2) +
                " " +
                Math.round(100 * (1 - posterior.faceCounts[f][s][0])) +
                "%",
            )
            .join(", "),
      );
  }
  prompt.push(
    "Legal choices: " +
      moves.map((m, i) => labels[i] + "=" + names(m)).join("; "),
    "Answer with the single letter of your move.",
  );
  return prompt.join("\n");
}
function deal(seed) {
  const cards = [...deck],
    random = seededRandom(seed);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return [0, 1, 2, 3].map((i) =>
    cards.slice(i * 4, i * 4 + 4).sort((a, b) => a - b),
  );
}
async function play(initial, team, condition) {
  const hands = structuredClone(initial),
    history = [],
    score = [0, 0];
  let seat = 0,
    trick = [],
    decisions = 0,
    inputTokens = 0,
    decisionMs = 0;
  while (hands.some((h) => h.length)) {
    const hand = hands[seat],
      moves = [],
      seen = new Set();
    for (const move of smallLegalPlays(hand, trick, trump)) {
      const key = move.map(face).join(",");
      if (!seen.has(key)) {
        moves.push(move);
        seen.add(key);
      }
    }
    let cards = moves[0];
    if (moves.length > 1 && seat % 2 !== team)
      cards = chooseHeuristicPlay(moves, trick, trump, seat);
    if (moves.length > 1 && seat % 2 === team) {
      const start = performance.now();
      const o = {
        deck,
        observer: seat,
        hand,
        handSizes: hands.map((h) => h.length),
        trump,
        history: trick.length ? [...history, trick] : history,
      };
      if (condition === "rollout") cards = evaluateRollout(o).choice;
      else {
        worker.stdin.write(
          JSON.stringify({
            prompt: promptFor(o, moves, score, condition === "assisted"),
            count: moves.length,
          }) + "\n",
        );
        const reply = await read();
        if (!Number.isInteger(reply.index) || !moves[reply.index])
          throw Error("Invalid move label.");
        cards = moves[reply.index];
        inputTokens += reply.inputTokens;
      }
      if (
        !moves.some(
          (m) => m.length === cards.length && m.every((c) => cards.includes(c)),
        )
      )
        throw Error("Policy returned illegal cards.");
      decisions++;
      decisionMs += performance.now() - start;
    }
    hands[seat] = hand.filter((c) => !cards.includes(c));
    trick.push({ seat, cards });
    if (trick.length === 4) {
      seat = winner(trick, trump);
      score[seat % 2] += points(trick.flatMap((p) => p.cards));
      history.push(trick);
      trick = [];
    } else seat = (seat + 1) % 4;
  }
  if (score[0] + score[1] !== 45) throw Error("Round lost points.");
  return {
    team,
    condition,
    score: score[team],
    won: score[team] > score[1 - team],
    decisions,
    inputTokens,
    decisionMs: Math.round(decisionMs),
  };
}
try {
  const backend = await read(),
    rounds = [];
  for (let i = 0; i < +count; i++) {
    const seed = Math.imul(73001 + i, 2654435761) >>> 0,
      initial = deal(seed);
    for (const team of [0, 1])
      for (const condition of ["unassisted", "assisted", "rollout"])
        rounds.push({ seed, ...(await play(initial, team, condition)) });
    console.error(`Completed ${i + 1}/${count} matched LLM deals`);
  }
  const modelId =
    basename(dirname(modelPath)) === "snapshots"
      ? basename(dirname(dirname(modelPath)))
          .split("--")
          .at(-1)
      : basename(modelPath);
  console.log(
    JSON.stringify(
      {
        backend,
        model: modelId,
        deck: deck.map(cardName),
        pointsPerRound: 45,
        rounds,
      },
      null,
      2,
    ),
  );
} finally {
  worker.stdin.end();
  worker.kill();
}
