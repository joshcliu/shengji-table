"""Build paper tables and figures from the scored pilot and saved simulation runs.

Run research:final first. Python's standard library builds all tables/JSON;
--plots additionally needs matplotlib. No LLM calls or human data are generated.
"""

import argparse
import csv
import hashlib
import json
import math
import subprocess
from collections import defaultdict
from pathlib import Path
from random import Random
from statistics import mean

REPO = Path(__file__).resolve().parents[1]
RESULTS = REPO / "research/results"
OUT = RESULTS / "final"
MODELS = ["frequency", "suit", "suit-pair"]
LABELS = ["Frequency", "Suit", "Suit + pair"]
SEED = 9661205
REPLICATES = 10000


def read(path):
    return json.loads(path.read_text())


def interval(values):
    values = sorted(values)
    return [values[249], values[9749]]


def bootstrap(values):
    rng = Random(SEED)
    return interval([mean(rng.choices(values, k=len(values))) for _ in range(REPLICATES)])


def csv_table(name, rows):
    assert rows
    with (OUT / (name + ".csv")).open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def tex_table(name, columns, rows):
    def escape(value):
        return str(value).replace("_", r"\_").replace("%", r"\%")
    lines = [r"\begin{tabular}{" + "l" * len(columns) + "}", r"\hline",
             " & ".join(map(escape, columns)) + r" \\", r"\hline"]
    lines += [" & ".join(map(escape, row)) + r" \\" for row in rows]
    lines += [r"\hline", r"\end{tabular}"]
    (OUT / (name + ".tex")).write_text("\n".join(lines) + "\n")


def heldout_summary(data):
    output = []
    for batch_name in ("exact", "largerSampled"):
        batch = data[batch_name]
        rows = batch["rows"]
        assert len({r["seed"] for r in rows}) == len(rows) == batch["histories"]
        weights = [r["scores"]["frequency"]["queries"] for r in rows]
        assert sum(weights) == batch["queries"]
        assert all(len({r["scores"][m]["queries"] for m in MODELS}) == 1 for r in rows)
        # Keep query weighting while resampling whole independent histories.
        rng = Random(SEED)
        samples = [rng.choices(range(len(rows)), k=len(rows)) for _ in range(REPLICATES)]
        summaries = {}
        for metric in ("presenceBrier", "countBrier"):
            losses = {m: [(r["scores"][m][metric] or 0) * w for r, w in zip(rows, weights)] for m in MODELS}
            metric_rows = {}
            for model in MODELS:
                value = sum(losses[model]) / sum(weights)
                assert math.isclose(value, batch["summary"][model][metric], abs_tol=1e-12)
                draws = [sum(losses[model][i] for i in sample) / sum(weights[i] for i in sample) for sample in samples]
                metric_rows[model] = {"mean": value, "historyBootstrap95": interval(draws)}
            differences = []
            for left, right in zip(MODELS, MODELS[1:]):
                delta = [b - a for a, b in zip(losses[left], losses[right])]
                draws = [sum(delta[i] for i in sample) / sum(weights[i] for i in sample) for sample in samples]
                differences.append({"left": left, "right": right, "difference": sum(delta) / sum(weights),
                                    "historyBootstrap95": interval(draws)})
            summaries[metric] = {"models": metric_rows, "pairedDifferences": differences}
        output.append({"batch": batch_name, "histories": len(rows), "queries": sum(weights),
                       "suitShiftHistories": sum(r.get("suitShift", 0) > 0 for r in rows) if batch_name == "exact" else None,
                       "pairShiftHistories": sum(r.get("pairShift", 0) > 0 for r in rows) if batch_name == "exact" else None,
                       "metrics": summaries})
    return output


def llm_summary(data):
    conditions = ["unassisted", "assisted", "rollout"]
    by_deal = defaultdict(dict)
    for row in data["rounds"]:
        key = row["team"], row["condition"]
        assert key not in by_deal[row["seed"]], "Duplicate LLM matched-round record"
        assert row["condition"] in conditions and row["team"] in (0, 1)
        assert row["won"] == (row["score"] > data["pointsPerRound"] / 2)
        by_deal[row["seed"]][key] = row
    assert all(set(rows) == {(t, c) for t in (0, 1) for c in conditions} for rows in by_deal.values())
    summaries = {}
    for condition in conditions:
        rows = [r[t, condition] for r in by_deal.values() for t in (0, 1)]
        decisions = sum(r["decisions"] for r in rows)
        deal_rates = [mean(r[t, condition]["won"] for t in (0, 1)) for r in by_deal.values()]
        deal_scores = [mean(r[t, condition]["score"] for t in (0, 1)) for r in by_deal.values()]
        summaries[condition] = {"deals": len(by_deal), "rounds": len(rows), "wins": sum(r["won"] for r in rows),
                               "winRate": mean(deal_rates), "winRateDealBootstrap95": bootstrap(deal_rates),
                               "meanPoints": mean(deal_scores), "pointsDealBootstrap95": bootstrap(deal_scores),
                               "decisions": decisions, "meanMsPerChoice": sum(r["decisionMs"] for r in rows) / decisions,
                               "meanInputTokensPerChoice": sum(r["inputTokens"] for r in rows) / decisions}
    differences = [{"seed": seed,
                    "winRateDifference": mean(r[t, "assisted"]["won"] - r[t, "unassisted"]["won"] for t in (0, 1)),
                    "pointsDifference": mean(r[t, "assisted"]["score"] - r[t, "unassisted"]["score"] for t in (0, 1))}
                   for seed, r in by_deal.items()]
    paired = {key: {"mean": mean(d[key] for d in differences), "dealBootstrap95": bootstrap([d[key] for d in differences])}
              for key in ("winRateDifference", "pointsDifference")}
    return {"model": data["model"], "backend": data["backend"], "conditions": summaries,
            "assistedMinusUnassisted": paired, "dealDifferences": differences,
            "limitation": "12 paired deals; intervals use deals, not 24 independent rounds. Timing is from the saved local run, not rerun now."}


def full_table_summary():
    results = []
    for path in sorted(RESULTS.glob("*.csv")):
        if path.name.startswith("pilot-"):
            continue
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


def saved_sol_summary(human):
    # These three saved model sessions answer the same packet, but are not humans.
    packet = {p["position"]: p for p in human["items"]}
    sessions = defaultdict(dict)
    for row in csv.DictReader((RESULTS / "pilot-sol-2026-11-29.csv").open()):
        assert row["study"] == "short-moves-v1-sol"
        position, choice = row["position"], int(row["option_index"])
        assert position in packet and position not in sessions[row["participant"]]
        assert 0 <= choice < len(packet[position]["options"])
        assert row["cards"] == " ".join(packet[position]["options"][choice]["cards"])
        sessions[row["participant"]][position] = row
    scores = []
    for participant, responses in sessions.items():
        assert set(responses) == set(packet), "Incomplete saved Sol session"
        assert len({r["model"] for r in responses.values()}) == 1
        agent = next(iter(responses.values()))
        vector = "".join(chr(65 + int(responses[p]["option_index"])) for p in packet)
        for model in MODELS:
            matches, regret, ll = 0, 0, 0
            for position, response in responses.items():
                choice = int(response["option_index"])
                values = packet[position]["models"][model]["values"]
                top = max(values)
                matches += choice in packet[position]["models"][model]["best"]
                regret += top - values[choice]
                ll += values[choice] - top - math.log(sum(math.exp(v-top) for v in values))
            scores.append({"session": participant, "agent": agent["agent"], "llm": agent["model"], "model": model,
                           "vector": vector, "decisions": len(packet), "matches": matches,
                           "matchRate": matches/len(packet), "meanRegretPoints": regret/len(packet), "logLikelihoodBeta1": ll})
    csv_table("saved-Sol-session-scores", scores)
    summary = []
    for model in MODELS:
        rows = [r for r in scores if r["model"] == model]
        decisions = sum(r["decisions"] for r in rows)
        summary.append({"model": model, "simulatedSessions": len(rows), "humanParticipants": 0, "decisions": decisions,
                        "matches": sum(r["matches"] for r in rows), "matchRate": sum(r["matches"] for r in rows)/decisions,
                        "meanRegretPoints": mean(r["meanRegretPoints"] for r in rows),
                        "logLikelihoodBeta1": sum(r["logLikelihoodBeta1"] for r in rows)})
    csv_table("saved-Sol-model-summary", summary)
    return {"models": summary, "source": "pilot-sol-2026-11-29.csv",
            "interpretation": "Three simulated sessions of one named model on the human packet; not humans or three independently trained models. Descriptive only, with no human sampling intervals."}


def tables(human, heldout, llm, full):
    group = human["groups"]["independentHumanReviewers"]
    rows = []
    for model, label in zip(MODELS, LABELS):
        row = group[model]
        lo, hi = human["participantUncertainty"][model]["matchRate"]["bootstrap95"]
        rows.append({"model": model, "participants": row["profiles"], "choices": row["decisions"],
                     "matches": row["matches"], "matchRate": row["matchRate"], "ciLow": lo, "ciHigh": hi,
                     "meanRegretPoints": row["meanRegretPoints"], "logLikelihoodBeta1": row["logLikelihoodBeta1"],
                     "uniformLegalChoiceAgreement": row["randomChoiceExpectedMatches"] / row["decisions"]})
    csv_table("human-model-summary", rows)
    tex_table("human-model-summary", ["Model", "Matches / 42", "Agreement (95% CI)", "Regret (points)", "Log likelihood"],
              [[label, f"{r['matches']} / {r['choices']}", f"{100*r['matchRate']:.1f}% [{100*r['ciLow']:.1f}, {100*r['ciHigh']:.1f}]",
                f"{r['meanRegretPoints']:.3f}", f"{r['logLikelihoodBeta1']:.3f}"] for label, r in zip(LABELS, rows)])
    csv_table("human-participant-model-scores", [dict(participant=p["profile"], vector=p["vector"], model=m, **p["models"][m])
                                                for p in human["profiles"] for m in MODELS])
    csv_table("human-choices", [dict(participant=p["profile"], position=c["position"], optionIndex=c["index"], option=c["letter"])
                              for p in human["profiles"] for c in p["choices"]])
    csv_table("human-condition-summary", [dict(condition=c["condition"], items=";".join(c["items"]), model=m, **scores)
                                          for c in human["conditionSummaries"] for m, scores in c["models"].items()])
    csv_table("human-paired-comparisons", [dict(left=c["left"], right=c["right"], metric=c["metric"], units=c["units"],
                                              difference=c["mean"], ciLow=c["bootstrap95"][0], ciHigh=c["bootstrap95"][1],
                                              exploratoryUnadjustedSignFlipP=c["twoSidedP"])
                                          for c in human["pairedComparisons"]])
    csv_table("human-softmax-sensitivity", [dict(beta=r["beta"], **r["logLikelihood"]) for r in human["likelihoodSensitivity"]])
    csv_table("human-horizon-reference-scores", [dict(participant=p["profile"], **scores)
                                               for p in human["profiles"] for scores in p["horizons"]])
    csv_table("item-model-values", [dict(position=p["position"], condition=p["condition"], model=m, option=i,
                                         letter=p["options"][i]["letter"], cards=" ".join(p["options"][i]["cards"]),
                                         expectedTeamPoints=value, best=int(i in scores["best"]),
                                         legalDeals=scores.get("deals", sum(scores.get("dealsBySeat", []))))
                                    for p in human["items"]
                                    for m, scores in list(p["models"].items()) + ([("equal-owner", p["equalOwner"])] if "equalOwner" in p else [])
                                    for i, value in enumerate(scores["values"])])
    item_rows = []
    for p, contrast in zip(human["items"], human["contrasts"]):
        counts = {o["letter"]: sum(person["choices"][j]["letter"] == o["letter"] for person in human["profiles"])
                  for j, item in enumerate(human["items"]) if item["position"] == p["position"] for o in p["options"]}
        item_rows.append({"item": p["position"], "condition": p["condition"], "choiceCounts": json.dumps(counts),
                          "left": contrast["left"], "leftBest": ";".join(chr(65+i) for i in contrast["leftBest"]),
                          "rightBest": ";".join(chr(65+i) for i in contrast["rightBest"]),
                          "supportsLeft": sum(r["supportsLeft"] for r in contrast["participants"]),
                          "supportsRight": sum(r["supportsRight"] for r in contrast["participants"])})
    csv_table("human-item-contrasts", item_rows)
    heldout_rows = [dict(batch=b["batch"], histories=b["histories"], queries=b["queries"], metric=metric, model=m,
                        score=s["mean"], ciLow=s["historyBootstrap95"][0], ciHigh=s["historyBootstrap95"][1])
                    for b in heldout for metric, data in b["metrics"].items() for m, s in data["models"].items()]
    csv_table("heldout-model-summary", heldout_rows)
    tex_table("heldout-model-summary", ["Model", "4-card presence", "4-card count", "6-card presence", "6-card count"],
              [[label] + [f"{b['metrics'][metric]['models'][m]['mean']:.5f}" for b in heldout for metric in ("presenceBrier", "countBrier")]
               for m, label in zip(MODELS, LABELS)])
    csv_table("llm-model-summary", [dict(policy=c, **s) for c, s in llm["conditions"].items()])
    tex_table("llm-model-summary", ["Policy", "Wins / 24", "Points / 45", "ms / choice", "Tokens / choice"],
              [[c, f"{s['wins']} / {s['rounds']}", f"{s['meanPoints']:.2f}", f"{s['meanMsPerChoice']:.0f}",
                f"{s['meanInputTokensPerChoice']:.0f}" if c != "rollout" else "--"] for c, s in llm["conditions"].items()])
    csv_table("full-table-policy-summary", full)
    tex_table("move-batch-summary", ["Quantity", "Count"], [[key, value] for key, value in human["mainBatch"].items() if isinstance(value, int)])
    pairs = read(RESULTS / "pair-evidence.json")
    csv_table("designed-pair-scenario-summary", [dict(group=group, model=m, **scores)
                                               for group, models in pairs["summary"].items() for m, scores in models.items()])
    csv_table("designed-pair-scenario-details", [dict(scenario=p["id"], group=p["group"], model=m,
                                                    pairDealsRemoved=p["pairDealsRemoved"], **scores)
                                                for p in pairs["results"] for m, scores in p["models"].items()])
    fixtures = read(RESULTS / "exact-smoke.json")["results"][:3]
    csv_table("hand-checkable-fixtures", [dict(fixture=p["name"], **{m: p["models"][m]["consistentDeals"] for m in MODELS}) for p in fixtures])
    validation = read(RESULTS / "heldout-inference.json")["sampleValidation"]
    csv_table("sampler-validation", [dict(fixture=p["name"], model=m, **scores) for p in validation for m, scores in p["models"].items()])
    return rows, item_rows


def figures(human, heldout, llm):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import ListedColormap
    plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False,
                         "svg.fonttype": "none", "savefig.dpi": 220})
    colors = ["#7b8794", "#528c9a", "#244c66"]

    def save(fig, name):
        for suffix in ("png", "svg"):
            fig.savefig(OUT / (name + "." + suffix), bbox_inches="tight")
        plt.close(fig)

    fig, axes = plt.subplots(1, 2, figsize=(9, 4.4))
    for ax, metric, scale, ylabel in zip(axes, ("matchRate", "meanRegretPoints"), (100, 1),
                                         ("Model-best agreement (%)", "Mean model-relative regret (points)")):
        for i, (m, color) in enumerate(zip(MODELS, colors)):
            row = human["participantUncertainty"][m][metric]
            value, (lo, hi) = row["mean"] * scale, [x * scale for x in row["bootstrap95"]]
            ax.errorbar(i, value, yerr=[[value-lo], [hi-value]], fmt="s", color=color, capsize=5, markersize=7)
            ax.scatter([i + (j-2.5)*.025 for j in range(6)], [p["models"][m][metric]*scale for p in human["profiles"]],
                       color=color, s=20, alpha=.7)
        ax.set_xticks(range(3), LABELS)
        ax.set_xlabel("Belief model")
        ax.set_ylabel(ylabel)
        ax.grid(axis="y", alpha=.15)
    axes[0].axhline(100*14.5/42, color="#666666", linestyle="--", linewidth=1, label="Uniform legal choice")
    axes[0].set_ylim(0, 100)
    axes[0].legend(frameon=False, fontsize=8)
    fig.suptitle("Human move choices: six experienced outside players", fontsize=13)
    fig.text(.5, .015, "7 fixed diagnostic items each; squares = means; dots = participants; bars = participant bootstrap 95% intervals.", ha="center", fontsize=8)
    fig.tight_layout(rect=(0, .07, 1, .95))
    save(fig, "figure-human-model-fit")

    fig, ax = plt.subplots(figsize=(8.8, 4.3))
    choices = [[c["index"] for c in p["choices"]] for p in human["profiles"]]
    ax.imshow(choices, cmap=ListedColormap(["#eef1f4"]), aspect="auto")
    for i, person in enumerate(human["profiles"]):
        for j, choice in enumerate(person["choices"]):
            ax.text(j, i, choice["letter"], ha="center", va="center", fontsize=12)
    ax.set_yticks(range(6), [p["profile"] for p in human["profiles"]])
    ax.set_xticks(range(7), [p["position"] + "\n" + p["condition"].replace(" weighting", "") for p in human["items"]])
    ax.set_xlabel("Diagnostic move item (letters are local to each item)")
    ax.set_ylabel("Human participant")
    ax.set_title("Observed choices by participant and item", loc="left")
    fig.text(.5, .01, "Source: corrected participant records, Dec 5, 2026. Full option cards and predictions: item-model-values.csv.", ha="center", fontsize=8)
    fig.tight_layout(rect=(0, .05, 1, 1))
    save(fig, "figure-human-choices")

    fig, axes = plt.subplots(1, 2, figsize=(9, 4.3), sharey=True)
    for ax, batch, title in zip(axes, heldout, ("4 cards / seat: exact", "6 cards / seat: sampled")):
        for i, (m, color) in enumerate(zip(MODELS, colors)):
            r = batch["metrics"]["presenceBrier"]["models"][m]
            v, (lo, hi) = r["mean"], r["historyBootstrap95"]
            ax.errorbar(i, v, yerr=[[v-lo], [hi-v]], fmt="s", capsize=5, color=color)
        ax.set_xticks(range(3), LABELS)
        ax.set_xlabel("Belief model")
        ax.set_title(f"{title}\n{batch['histories']} histories; {batch['queries']} queries", fontsize=11)
        ax.grid(axis="y", alpha=.15)
    axes[0].set_ylabel("Query-weighted presence Brier score (lower is better)")
    fig.suptitle("Held-out hidden-card prediction", fontsize=13)
    fig.text(.5, .01, "Source: reproduced heldout-inference.json. Bars: 10,000 whole-history bootstrap replicates; fixed generation policies.", ha="center", fontsize=8)
    fig.tight_layout(rect=(0, .06, 1, .95))
    save(fig, "figure-heldout-brier")

    fig, axes = plt.subplots(1, 2, figsize=(9, 4.3))
    policy_labels = ["Qwen\npublic info", "Qwen\n+ beliefs", "Exact\nrollout"]
    for ax, metric, ci, factor, ylabel in zip(axes, ("winRate", "meanPoints"), ("winRateDealBootstrap95", "pointsDealBootstrap95"),
                                             (100, 1), ("Rounds won (%)", "Mean partnership points / 45")):
        for i, (s, color) in enumerate(zip(llm["conditions"].values(), colors)):
            value, (lo, hi) = s[metric]*factor, [x*factor for x in s[ci]]
            ax.bar(i, value, color=color, width=.55)
            ax.errorbar(i, value, yerr=[[value-lo], [hi-value]], fmt="none", color="#333333", capsize=5)
        ax.set_xticks(range(3), policy_labels)
        ax.set_xlabel("Playing policy")
        ax.set_ylabel(ylabel)
        ax.grid(axis="y", alpha=.15)
    fig.suptitle("Matched reduced-hand play: saved Qwen3-4B run", fontsize=13)
    fig.text(.5, .01, "12 independent deals; each policy plays both partnerships (24 rounds). Bars: whole-deal bootstrap 95% intervals.", ha="center", fontsize=8)
    fig.tight_layout(rect=(0, .07, 1, .95))
    save(fig, "figure-llm-play")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--plots", action="store_true")
    opts = args.parse_args()
    human = read(OUT / "human-move-analysis.json")
    assert human["provenance"]["independentHumanParticipants"] == 6
    assert human["provenance"]["humanChoices"] == 42
    heldout = heldout_summary(read(RESULTS / "heldout-inference.json"))
    llm = llm_summary(read(RESULTS / "llm-paired-rounds.json"))
    full = full_table_summary()
    sol = saved_sol_summary(human)
    tables(human, heldout, llm, full)
    summary = {"heldout": heldout, "llm": llm, "savedSolSessions": sol, "fullTable": full,
               "uncertainty": {"replicates": REPLICATES, "seed": SEED,
                               "units": "Participants for humans, histories for hidden-card prediction, deals for paired playing policies.",
                               "scope": "Exploratory percentile intervals, conditional on fixed items/generation policies. No claim of population representativeness."}}
    (OUT / "simulation-summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    if opts.plots:
        figures(human, heldout, llm)
    inputs = [REPO / human["provenance"]["participantFile"], *RESULTS.glob("*.json"), *RESULTS.glob("*.csv"),
              *(REPO / "lib/inference").glob("*.ts"), REPO / "lib/game/engine.ts", REPO / "lib/game/room.ts",
              REPO / "research/data/synthetic-lookahead-evaluation-2026-12-05.json",
              REPO / "scripts/analyze-final-results.mjs", REPO / "scripts/reproduce-final-results.mjs", Path(__file__),
              REPO / "research/requirements-analysis.txt"]
    outputs = [p for p in OUT.iterdir() if p.suffix in (".json", ".csv", ".tex", ".png", ".svg")
               and p.name != "manifest.json" and not p.name.startswith("synthetic-")]
    hashes = lambda paths: {str(p.relative_to(REPO)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(paths)}
    manifest = {"date": "2026-12-05", "sourceCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPO, text=True).strip(),
                "workingTreeContainsUncommittedAnalysis": True, "inputs": hashes(inputs), "outputs": hashes(outputs),
                "commands": ["npm run research:final", "python3 scripts/prepare-paper-results.py --plots"],
                "llmStatus": "Saved matched-deal run summarized; model inference was not rerun.",
                "figureStatus": "regenerated" if opts.plots else "not regenerated by this invocation; use --plots after changing data",
                "reproductionVerification": "research/results/final/reproduced/verification.json"}
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Wrote {len(outputs)} result artifacts to {OUT}")
    print(json.dumps({"humanParticipants": 6, "humanChoices": 42, "llm": llm["conditions"],
                      "assistanceEffect": llm["assistedMinusUnassisted"]}, indent=2))


if __name__ == "__main__":
    main()
