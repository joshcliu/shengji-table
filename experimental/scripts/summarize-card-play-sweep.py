"""Summarize matched card-play rounds. Plotting additionally requires matplotlib."""

import argparse
import csv
from collections import defaultdict
from pathlib import Path
from random import Random
from statistics import mean


def read_results(path):
    deals = defaultdict(dict)
    seeds = {}
    with path.open() as stream:
        for row in csv.DictReader(stream):
            deal, seed, budget = (
                int(row[key]) for key in ("deal_id", "deck_seed", "samples")
            )
            if budget in deals[deal] or seeds.setdefault(deal, seed) != seed:
                raise ValueError(f"Repeated or mismatched rows for deal {deal}")
            wins = [int(row[f"team{s}_win"]) for s in (0, 1)]
            if any(w not in (0, 1) for w in wins):
                raise ValueError(f"Invalid round outcome for deal {deal}")
            levels = sum(int(row[f"team{s}_net_levels"]) for s in (0, 1))
            deals[deal][budget] = (sum(wins), levels)
    budgets = sorted({budget for rows in deals.values() for budget in rows})
    if (
        not deals
        or len(set(seeds.values())) != len(deals)
        or any(sorted(values) != budgets for values in deals.values())
    ):
        raise ValueError(
            "Expected each unique deck at every budget and both seat assignments."
        )
    return budgets, [deals[key] for key in sorted(deals)]


def percentile_interval(draws):
    values = sorted(draws)
    return tuple(values[round((len(values) - 1) * q)] for q in (0.025, 0.975))


def summarize(budgets, deals):
    n = len(deals)
    # The entire vector of results travels with each resampled original deal.
    rng = Random(966)
    rates = [[50 * d[b][0] for d in deals] for b in budgets]
    resampled = [[] for _ in budgets]
    for _ in range(10000):
        indices = rng.choices(range(n), k=n)
        for target, series in zip(resampled, rates):
            target.append(sum(series[i] for i in indices) / n)
    means = [mean(s) for s in rates]
    intervals = [percentile_interval(s) for s in resampled]
    print("Samples | Wins / rounds | Win rate [95% interval] | Net levels/round")
    for b, rate, (lo, hi) in zip(budgets, means, intervals):
        wins = sum(d[b][0] for d in deals)
        levels = sum(d[b][1] for d in deals) / (2 * n)
        print(
            f"{b:>7} | {wins:>3} / {2 * n:<5} | {rate:5.1f}% [{lo:.1f}, {hi:.1f}] | {levels:+.3f}"
        )
    comparisons = [(i - 1, i) for i in range(1, len(budgets))]
    if len(budgets) > 2:
        comparisons.append((0, len(budgets) - 1))
    for reference in (12, 64):
        if reference in budgets and reference < budgets[-1]:
            comparisons.append((budgets.index(reference), len(budgets) - 1))
    for i, j in dict.fromkeys(comparisons):
        diff = means[j] - means[i]
        lo, hi = percentile_interval(b - a for a, b in zip(resampled[i], resampled[j]))
        print(
            f"{budgets[j]} vs {budgets[i]}: {diff:+.1f} percentage points [{lo:+.1f}, {hi:+.1f}]"
        )
    return means, intervals


def plot(path, budgets, means, intervals, n):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(7, 3.9), layout="constrained")
    fig.suptitle(
        "Card-play search against the heuristic",
        x=0.10,
        ha="left",
        fontsize=16,
        weight="bold",
    )
    ax.set_title(
        f"{n} paired deals · {2 * n} rounds per budget · 95% intervals by deal",
        loc="left",
        fontsize=10,
        color="#48555b",
        pad=12,
    )
    ax.set_xscale("log", base=2)
    ax.axhline(50, linestyle="--", linewidth=1, color="#767f82")
    ax.errorbar(
        budgets,
        means,
        yerr=[
            [r - lo for r, (lo, hi) in zip(means, intervals)],
            [hi - r for r, (lo, hi) in zip(means, intervals)],
        ],
        fmt="o-",
        capsize=5,
        color="#17695b",
        linewidth=2,
    )
    ax.set_xticks(budgets, labels=[str(b) for b in budgets])
    ax.set_xlabel("Hidden deals sampled per move")
    ax.set_ylabel("Rounds won by search (%)")
    ax.set_ylim(
        min(45, min(lo for lo, _ in intervals) - 5),
        max(55, max(hi for _, hi in intervals) + 5),
    )
    ax.grid(axis="y", alpha=0.18)
    ax.spines[["right", "top"]].set_visible(False)
    fig.savefig(path, dpi=175)
    plt.close(fig)


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("csv", type=Path)
    args.add_argument("--plot", type=Path)
    opts = args.parse_args()
    budgets, deals = read_results(opts.csv)
    means, intervals = summarize(budgets, deals)
    if opts.plot:
        plot(opts.plot, budgets, means, intervals, len(deals))
