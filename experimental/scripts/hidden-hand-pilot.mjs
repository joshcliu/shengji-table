import { readFileSync, writeFileSync } from "node:fs";
import { cardName, face } from "../../lib/game/engine.ts";
import { compareModelsExact, MODELS } from "../../lib/inference/exact.ts";
import { generateSmallScenario } from "../../lib/inference/scenarios.ts";

// A single remaining physical copy makes the equal-possible-seats rule unambiguous.
// Select on public predictions only. The generator's witness never enters selection.
function itemsFor(i) {
  const seed = Math.imul(310000 + i, 2654435761) >>> 0;
  const { observation: o } = generateSmallScenario(
    seed,
    2 + (Math.floor(i / 4) % 7),
    (i >>> 1) % 4,
    i % 2 ? "pairs-first" : "uniform",
  );
  if (o.handSizes.some((size) => !size)) return [];
  const seen = new Set([
    ...o.hand,
    ...o.history.flatMap((t) => t.flatMap((p) => p.cards)),
  ]);
  const remaining = o.deck.filter((c) => !seen.has(c));
  const single = remaining.filter((c) => !remaining.includes(c ^ 1));
  if (!single.length) return [];
  const post = compareModelsExact(o),
    items = [];
  for (const c of single) {
    const full = post["suit-pair"].cardOwnership[c];
    const support = [1, 2, 3].filter(
      (offset) => full[(o.observer + offset) % 4] > 0,
    );
    for (const offset of [1, 2, 3]) {
      const seat = (o.observer + offset) % 4;
      const [frequency, suit, pair] = MODELS.map(
        (m) => post[m].cardOwnership[c][seat],
      );
      items.push({
        seed,
        o,
        card: c,
        seat,
        support: support.join("") + "/" + offset,
        capacity: [0, 1, 2, 3]
          .map((d) => o.handSizes[(o.observer + d) % 4])
          .join("/"),
        predictions: {
          frequency,
          suit,
          "suit-pair": pair,
          possible: support.includes(offset) ? 1 / support.length : 0,
        },
      });
    }
  }
  return items;
}
const same = (a, b) => Math.abs(a - b) < 1e-9;
function select() {
  const pool = [];
  for (let i = 0; i < 3200; i++) pool.push(...itemsFor(i));
  const used = new Set(),
    selected = [];
  function add(item, condition, match = null) {
    if (!item) throw Error("Diagnostic design could not be filled.");
    used.add(item.seed);
    selected.push({ ...item, condition, match });
  }
  for (const condition of ["suit", "pair"]) {
    for (const sign of [-1, 1, -1, 1]) {
      add(
        pool.find(
          ({ seed, predictions: p }) =>
            !used.has(seed) &&
            (condition === "suit"
              ? same(p.suit, p["suit-pair"]) &&
                sign * (p.suit - p.frequency) >= 0.15
              : same(p.frequency, p.suit) &&
                sign * (p["suit-pair"] - p.suit) >= 0.12),
        ),
        condition,
      );
    }
  }
  for (let n = 1; n <= 3; n++) {
    let match;
    for (const low of pool) {
      if (
        used.has(low.seed) ||
        low.predictions["suit-pair"] <= 0 ||
        low.predictions.possible - low.predictions["suit-pair"] < 0.08
      )
        continue;
      const high = pool.find(
        (h) =>
          !used.has(h.seed) &&
          h.seed !== low.seed &&
          h.support === low.support &&
          h.capacity === low.capacity &&
          h.predictions["suit-pair"] - h.predictions.possible >= 0.08 &&
          h.predictions["suit-pair"] < 1 &&
          h.predictions["suit-pair"] - low.predictions["suit-pair"] >= 0.22,
      );
      if (high) {
        match = [low, high];
        break;
      }
    }
    if (!match) throw Error("No distinct graded pair.");
    for (const item of match) add(item, "graded", n);
  }
  for (let i = 0; i < 4; i++)
    add(
      pool.find(
        ({ seed, predictions: p }) =>
          !used.has(seed) &&
          p.frequency > 0.1 &&
          p.frequency < 0.8 &&
          same(p.frequency, p.suit) &&
          same(p.suit, p["suit-pair"]) &&
          same(p.possible, p.frequency),
      ),
      "control",
    );
  // Stable opaque IDs; participants see the items in a fresh random order.
  return selected
    .sort((a, b) => a.seed - b.seed)
    .map((item, i) => ({ ...item, id: "H" + String(i + 1).padStart(2, "0") }));
}
const version = "shengji-beliefs-1";
const root = new URL("../", import.meta.url);
const artifact = (name) => new URL(name, root);
const keyPath = artifact("research/results/hidden-hand-pilot-key.json");
function generate() {
  const items = select();
  const questions = items.map(({ id, o, card, seat }) => ({
    id,
    deck: o.deck.map(cardName),
    observer: o.observer,
    hand: o.hand.map(cardName),
    sizes: o.handSizes,
    trump: o.trump,
    history: o.history.map((t) =>
      t.map((p) => ({ seat: p.seat, cards: p.cards.map(cardName) })),
    ),
    target: seat,
    card: cardName(card),
  }));
  const key = items.map(
    ({
      id,
      seed,
      seat,
      card,
      condition,
      match,
      support,
      capacity,
      predictions,
    }) => ({
      id,
      seed,
      seat,
      face: face(card),
      condition,
      match,
      support,
      capacity,
      predictions,
    }),
  );
  const template = readFileSync(
    artifact("research/pilot-form.template.html"),
    "utf8",
  );
  writeFileSync(
    artifact("public/hidden-hand-pilot.html"),
    template.replace("PILOT_QUESTIONS_JSON", JSON.stringify(questions)),
  );
  writeFileSync(
    keyPath,
    JSON.stringify({ version, items: key }, null, 2) + "\n",
  );
  console.log(
    "Generated " +
      questions.length +
      " questions and a separate researcher key.",
  );
}

function analyze(files) {
  if (!files.length)
    throw Error("Pass one downloaded response JSON per participant.");
  const { items } = JSON.parse(readFileSync(keyPath));
  const ids = new Set(),
    groups = ["all", "suit", "pair", "graded", "control"],
    models = [...MODELS, "possible"];
  const people = files.map((path) => {
    const data = JSON.parse(readFileSync(path));
    if (
      data.version !== version ||
      !data.experienced ||
      !data.participant ||
      ids.has(data.participant) ||
      !Array.isArray(data.answers) ||
      data.answers.length !== items.length
    )
      throw Error(
        "Wrong version, duplicate participant, or incomplete response: " + path,
      );
    ids.add(data.participant);
    const answers = new Map(data.answers.map((a) => [a.id, a]));
    for (const { id } of items) {
      const n = answers.get(id)?.percent;
      if (!Number.isFinite(n) || n < 0 || n > 100)
        throw Error("Missing or invalid response: " + id);
    }
    const mae = {};
    for (const group of groups) {
      const subset = items.filter(
        (q) => group === "all" || q.condition === group,
      );
      mae[group] = Object.fromEntries(
        models.map((m) => [
          m,
          subset.reduce(
            (s, q) =>
              s + Math.abs(answers.get(q.id).percent - 100 * q.predictions[m]),
            0,
          ) / subset.length,
        ]),
      );
    }
    const matched = [1, 2, 3].map((n) => {
      const [lo, hi] = items
        .filter((q) => q.match === n)
        .sort(
          (a, b) => a.predictions["suit-pair"] - b.predictions["suit-pair"],
        );
      return {
        match: n,
        humanChange: answers.get(hi.id).percent - answers.get(lo.id).percent,
        exactChange:
          100 * (hi.predictions["suit-pair"] - lo.predictions["suit-pair"]),
        possibleChange: 0,
      };
    });
    return {
      participant: data.participant,
      mae,
      matched,
      strategies: data.answers
        .filter((a) => a.reason?.trim())
        .map((a) => ({ id: a.id, reason: a.reason })),
    };
  });
  const meanMAE = Object.fromEntries(
    groups.map((g) => [
      g,
      Object.fromEntries(
        models.map((m) => [
          m,
          people.reduce((s, p) => s + p.mae[g][m], 0) / people.length,
        ]),
      ),
    ]),
  );
  console.log(
    JSON.stringify(
      {
        version,
        participants: people.length,
        units: "percentage points",
        meanMAE,
        people,
      },
      null,
      2,
    ),
  );
}
const [command, ...files] = process.argv.slice(2);
if (command === "build") generate();
else if (command === "score") analyze(files);
else throw Error("Use build, or score followed by participant response files.");
