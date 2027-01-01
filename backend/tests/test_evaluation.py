from __future__ import annotations

import unittest

from backend.engine.analysis import parse_info_line
from backend.models.schemas import AnalysisResult, STARTING_FEN
from backend.services.evaluation import (
    MATE_SCORE,
    EvaluationUnavailableError,
    comparable_score,
    require_result_score,
    result_score_cp,
)
from backend.services.rules import apply_uci


class EvaluationTest(unittest.TestCase):
    def test_mate_is_projected_into_comparable_cp_and_kept_in_api_field(self):
        line = parse_info_line(
            "info depth 18 seldepth 25 multipv 1 score mate 3 "
            "nodes 100 nps 50 pv h2e2 h9g7 wdl 900 50 50"
        )
        self.assertIsNotNone(line)
        self.assertEqual(3, line.score_mate)
        self.assertEqual(MATE_SCORE - 3, line.score_cp)
        self.assertGreater(line.score_cp, 9999)

        negative = parse_info_line("info depth 18 score mate -2 pv h9g7")
        self.assertEqual(-MATE_SCORE + 2, negative.score_cp)
        self.assertLess(negative.score_cp, -9999)

    def test_shorter_mate_ranks_higher_and_longer_defence_ranks_better(self):
        self.assertGreater(comparable_score(0, 1), comparable_score(0, 4))
        self.assertGreater(comparable_score(0, -5), comparable_score(0, -2))
        self.assertGreater(comparable_score(0, 8), comparable_score(8000, None))

    def test_info_without_any_score_is_not_fabricated_as_zero(self):
        self.assertIsNone(parse_info_line("info depth 12 currmove h2e2 pv h2e2"))

    def test_no_lines_non_terminal_is_unavailable_not_draw(self):
        result = AnalysisResult(fen=STARTING_FEN, best_move="", lines=[])
        self.assertIsNone(result_score_cp(result, STARTING_FEN))
        with self.assertRaises(EvaluationUnavailableError):
            require_result_score(result, STARTING_FEN)

    def test_no_lines_terminal_position_has_terminal_score(self):
        mate_puzzle = "4kb3/3Rn4/9/9/3R5/9/9/9/9/4K4 w - - 0 1"
        terminal = apply_uci(mate_puzzle, "d8d9")
        result = AnalysisResult(fen=terminal, best_move="(none)", lines=[])
        self.assertEqual(-MATE_SCORE, result_score_cp(result, terminal))
        self.assertEqual(-MATE_SCORE, require_result_score(result, terminal))


if __name__ == "__main__":
    unittest.main()
