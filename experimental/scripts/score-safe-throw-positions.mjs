// Read paired matchup CSVs next to their position and sampled-world JSON files.
// Per-position CSV goes to stdout; grouped results and intervals go to stderr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardName, face } from "../../lib/game/engine.ts";
import { cardPlayCandidates } from "../../lib/inference/card-search.ts";
import { seededRandom } from "../../lib/inference/scenarios.ts";

const read = (file) => readFileSync(file, "utf8");
const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
const names = (cards) => cards.map(cardName).join(" ");

function score(file) {
  const stem = file.slice(0, -4);
  const { id, source, observation: o, safe, risky } = JSON.parse(read(stem + ".json"));
  const { rootCuts, worlds } = JSON.parse(read(stem + "-worlds.json"));
  const [header, ...lines] = read(file).trim().split(/\r?\n/);
  const keys = header.split(",");
  const focal = o.turn % 2;
  const opposite = 1 - focal;
  const attackers = 1 - (o.dealer % 2);
  assert.equal(lines.length, worlds.length);
  assert.equal(lines.length, rootCuts.length);
  const outcomes = lines.map((line, i) => {
    const values = line.split(",").map(Number);
    const r = Object.fromEntries(keys.map((key, j) => [key, values[j]]));
    assert.equal(r.deal_id, i + 1);
    assert(r["team" + focal + "_trims"] >= 1);
    assert(r["team" + opposite + "_v2_cuts"] >= rootCuts[i]);
    const win = r["team" + focal + "_win"];
    const base = 1 - r["team" + opposite + "_win"];
    const levels = r["team" + focal + "_net_levels"] + r["team" + opposite + "_net_levels"];
    return { cut: rootCuts[i], win, base, levels };
  });
  const safeRate = mean(outcomes.map(v => v.win));
  const baseRate = mean(outcomes.map(v => v.base));
  const key = cards => cards.map(face).sort((a, b) => a - b).join(",");
  const shortlist = cardPlayCandidates(o, 32, true).moves.map(key);
  assert(shortlist.includes(key(risky)));
  const delta = (xs) => xs.length ? mean(xs.map(v => v.win - v.base)) : "";
  return {
    id, group: source === "archive" ? "archive_control" : source,
    team: focal === attackers ? "attack" : "defense", attacking_points: o.points[attackers],
    trump_suit: o.trump.suit ?? "no-trump", level: o.trump.rank, hand: names(o.hand),
    safe: names(safe), extra: names(risky.filter(c => !safe.includes(c))),
    safe_shortlisted: Number(shortlist.includes(key(safe))),
    risky_empties_hand: Number(risky.length === o.hand.length), deals: lines.length,
    challenged: rootCuts.reduce((s, x) => s + x, 0), safe_wins: safeRate * lines.length,
    v2_wins: baseRate * lines.length, win_delta: safeRate - baseRate,
    net_level_delta: mean(outcomes.map(v => v.levels)),
    win_delta_if_cut: delta(outcomes.filter(v => v.cut)),
    win_delta_if_stands: delta(outcomes.filter(v => !v.cut)),
  };
}

const rows = process.argv.slice(2).map(score);
assert(rows.length && new Set(rows.map(r => r.id)).size === rows.length);
console.log(Object.keys(rows[0]).join(","));
for (const row of rows) console.log(Object.values(row).join(","));

function summary(group) {
  const n = group.length;
  const wins = (key) => group.reduce((s, r) => s + r[key], 0);
  // Resample whole public positions, preserving the paired outcomes on every deal.
  const random = seededRandom(96627);
  function interval(key) {
    const bootstrap = Array.from({length: 20000}, () => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += group[Math.floor(random() * n)][key];
      return sum / n;
    }).sort((a, b) => a - b);
    return [bootstrap[500], bootstrap[19499]];
  }
  return {
    positions: n, deals: wins("deals"), challenged: wins("challenged"),
    safeWins: wins("safe_wins"), v2Wins: wins("v2_wins"), winDelta: mean(group.map(r => r.win_delta)),
    levels: mean(group.map(r => r.net_level_delta)), higherWins: group.filter(r => r.win_delta > 0).length,
    tiedWins: group.filter(r => !r.win_delta).length, higherLevels: group.filter(r => r.net_level_delta > 0).length,
    alreadyAt80: group.filter(r => r.attacking_points >= 80).length,
    ...(group[0].group === "archive_control" ? {} : {winInterval: interval("win_delta"), levelInterval: interval("net_level_delta")}),
  };
}
const groups = [...new Set(rows.map(r => r.group))];
const report = Object.fromEntries(groups.map(g => [g, summary(rows.filter(r => r.group === g))]));
console.error(JSON.stringify(report, null, 2));
