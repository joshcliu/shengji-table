"""Checks for aggregation units and paired-record validation in paper exports."""
import copy
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("paper", Path(__file__).resolve().parents[1] / "scripts/prepare-paper-results.py")
paper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(paper)


class PaperResultsTest(unittest.TestCase):
    def llm_fixture(self):
        return {"model": "fixture", "backend": {}, "pointsPerRound": 45,
                "rounds": [{"seed": seed, "team": team, "condition": condition,
                            "score": score, "won": score > 22.5, "decisions": 1,
                            "decisionMs": 10, "inputTokens": 2}
                           for seed in (1, 2) for team in (0, 1)
                           for condition, score in (("unassisted", 10 + 10*team),
                                                    ("assisted", 15 + 10*team),
                                                    ("rollout", 30 + 5*team))]}

    def test_paired_deals_keep_both_seat_assignments_together(self):
        result = paper.llm_summary(self.llm_fixture())
        self.assertEqual(result["conditions"]["assisted"]["deals"], 2)
        self.assertEqual(result["conditions"]["assisted"]["rounds"], 4)
        self.assertEqual(result["assistedMinusUnassisted"]["pointsDifference"]["mean"], 5)
        self.assertEqual(result["assistedMinusUnassisted"]["pointsDifference"]["dealBootstrap95"], [5, 5])

    def test_missing_or_duplicate_paired_rounds_are_rejected(self):
        incomplete = self.llm_fixture()
        incomplete["rounds"].pop()
        with self.assertRaises(AssertionError):
            paper.llm_summary(incomplete)
        duplicate = self.llm_fixture()
        duplicate["rounds"].append(copy.deepcopy(duplicate["rounds"][0]))
        with self.assertRaisesRegex(AssertionError, "Duplicate"):
            paper.llm_summary(duplicate)

    def test_heldout_aggregation_weights_queries_and_resamples_histories(self):
        rows = [{"seed": seed, "scores": {m: {"queries": weight, "presenceBrier": loss if m == "frequency" else 0,
                                              "countBrier": loss if m == "frequency" else 0}
                                           for m in paper.MODELS}}
                for seed, weight, loss in ((1, 1, 1), (2, 3, 0))]
        summary = {m: {"presenceBrier": .25 if m == "frequency" else 0,
                       "countBrier": .25 if m == "frequency" else 0} for m in paper.MODELS}
        batch = {"rows": rows, "histories": 2, "queries": 4, "summary": summary}
        result = paper.heldout_summary({"exact": batch, "largerSampled": copy.deepcopy(batch)})
        self.assertEqual(result[0]["metrics"]["presenceBrier"]["models"]["frequency"]["mean"], .25)
        self.assertEqual(result[0]["metrics"]["presenceBrier"]["pairedDifferences"][0]["difference"], -.25)
        self.assertEqual(result[0]["histories"], 2)


if __name__ == "__main__":
    unittest.main()
