"""Summarize full-round inference-model predictions on the archived human-seat subset."""
import argparse
import csv
import json
import random
from collections import defaultdict
from itertools import combinations
from pathlib import Path


def best(rows, maximize):
    top = (max if maximize else min)(rows)
    return frozenset(i for i, value in enumerate(rows) if value == top)


def summarize(data, csv_path=None):
    models = data["models"]
    pairs = list(combinations(range(len(models)), 2))
    counts = defaultdict(list)
    output = []
    split_tie_matches = [0.] * len(models)
    for entry in data["positions"]:
        batches = entry["batches"]
        score = [[sum(v) for v in zip(*(b["sums"][m] for b in batches))]
                 for m in range(len(models))]
        predict = lambda scores: [best(row, entry["actingTeamAttacks"]) for row in scores]
        tops = predict(score)
        by_batch = [predict(b["sums"]) for b in batches]
        recorded = entry["recorded"]
        hits = [int(recorded in top) for top in tops]
        separated = [(a, b) for a, b in pairs if tops[a].isdisjoint(tops[b])]
        stable = [all(half[m] == top for half in by_batch) for m, top in enumerate(tops)]
        row = (entry["round"], hits)
        counts["all"].append(row)
        if separated:
            counts["disagree"].append(row)
            for m, top in enumerate(tops):
                split_tie_matches[m] += hits[m] / len(top)
            if len(separated) == len(pairs):
                counts["all_three_different"].append(row)
            if entry["exhaustive"]:
                counts["exhaustive_disagree"].append(row)
            if all(len(top) == 1 for top in tops):
                counts["unique_disagree"].append(row)
            if all(stable):
                counts["stable_disagree"].append(row)
        for a, b in separated:
            name = f"{models[a]} vs {models[b]}"
            counts[name].append(row)
            if stable[a] and stable[b]:
                counts[name + " (stable)"].append(row)
        output.append({
            "round": entry["round"], "trick": entry["trick"], "seat_order_in_trick": entry["position"],
            "recorded": entry["recordedPlay"], "candidate_count": len(entry["moves"]),
            "exhaustive": entry["exhaustive"], "recorded_in_candidates": recorded >= 0,
            "disagreement": bool(separated), "tops_repeated_in_both_halves": all(stable),
            **{model: " | ".join(entry["moves"][i] for i in sorted(top)) for model, top in zip(models, tops)},
            **{f"{m}_hit": hit for m, hit in zip(models, hits)},
        })

    if csv_path:
        with csv_path.open("w", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(output[0]))
            writer.writeheader()
            writer.writerows(output)
    result = {}
    rounds = sorted(set(r for r, _ in counts["all"]))
    for name, group in counts.items():
        result[name] = {"decisions": len(group), "rounds": len(set(r for r, _ in group)),
                        "matches": dict(zip(models, map(sum, zip(*(hits for _, hits in group)))))}
    # Resample whole rounds so multiple plays from one deal stay together.
    # These intervals describe the archive, conditional on the pooled predictions.
    intervals = {}
    for a, b in pairs:
        by_round = {r: [0, 0] for r in rounds}
        for r, hits in counts["disagree"]:
            by_round[r][0] += hits[b] - hits[a]
            by_round[r][1] += 1
        rng, ratios = random.Random(9661201), []
        for _ in range(10000):
            draw = rng.choices(list(by_round.values()), k=len(rounds))
            n = sum(row[1] for row in draw)
            if n:
                ratios.append(100 * sum(row[0] for row in draw) / n)
        ratios.sort()
        if ratios:
            intervals[f"{models[b]} minus {models[a]}"] = [
                round(ratios[int(q * (len(ratios)-1))], 2) for q in (0.025, 0.975)]
    return {"samples_per_model": len(data["seeds"]) * data["samplesPerBatch"], "counts": result,
            "paired_round_bootstrap_difference_pp_on_disagreements": intervals,
            "matches_with_uniform_tiebreak_on_disagreements": {m: round(v, 3) for m, v in zip(models, split_tie_matches)},
            "exhaustive_candidate_lists": sum(e["exhaustive"] for e in output),
            "missing_recorded_moves": sum(not e["recorded_in_candidates"] for e in output),
            "no_model_matches_among_disagreements": sum(not any(hits) for _, hits in counts["disagree"]),
            "ties_among_disagreements": sum(e["disagreement"] and any(" | " in e[m] for m in models) for e in output)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--csv", type=Path)
    args = parser.parse_args()
    print(json.dumps(summarize(json.loads(args.run.read_text()), args.csv), indent=2))
