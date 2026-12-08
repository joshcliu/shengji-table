"""Summarize paired full-table bot matchups by sampling budget."""
import csv
from collections import defaultdict
from pathlib import Path
from random import Random
from statistics import mean


def bootstrap(values):
    rng = Random(9661205)
    means = sorted(mean(rng.choices(values, k=len(values))) for _ in range(10000))
    return means[249], means[9749]


def summarize(results_dir):
    results = []
    for path in sorted(results_dir.glob("*.csv")):
        by_budget = defaultdict(dict)
        for row in csv.DictReader(path.open()):
            budget, deal = int(row["samples"]), int(row["deal_id"])
            assert deal not in by_budget[budget]
            by_budget[budget][deal] = row
        for budget, deals in sorted(by_budget.items()):
            assert len({r["deck_seed"] for r in deals.values()}) == len(deals)
            wins = [mean(int(r[f"team{t}_win"]) for t in (0, 1)) for r in deals.values()]
            levels = [mean(int(r[f"team{t}_net_levels"]) for t in (0, 1)) for r in deals.values()]
            lo, hi = bootstrap(wins)
            results.append({"source": path.name, "samples": budget, "deals": len(deals), "rounds": 2 * len(deals),
                            "wins": round(2 * sum(wins)), "winRate": mean(wins), "ciLow": lo, "ciHigh": hi,
                            "meanNetLevels": mean(levels)})
    return results


if __name__ == "__main__":
    results_dir = Path(__file__).resolve().parents[1] / "research/results"
    rows = summarize(results_dir)
    target = results_dir / "final/full-table-policy-summary.csv"
    with target.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
