from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace

from backend.models.schemas import STARTING_FEN
from backend.services.move_parser import (
    apply_uci_to_fen,
    extract_move_sequence,
    is_check_after_move,
    parse_standard_notation,
    parse_with_llm,
)
from backend.services.notation import apply_uci, pv_to_chinese, uci_to_chinese
from backend.services.rules import (
    get_legal_moves_uci,
    is_in_check,
    is_legal_move,
    is_square_attacked,
    parse_fen,
)


class RulesTest(unittest.TestCase):
    def test_initial_position_has_44_legal_moves(self):
        self.assertEqual(44, len(get_legal_moves_uci(STARTING_FEN)))

    def test_apply_uci_rejects_geometry_and_self_check(self):
        self.assertIsNone(apply_uci(STARTING_FEN, "h2g3"))  # 炮不能走斜线
        self.assertIsNone(apply_uci(STARTING_FEN, "a0a0"))
        self.assertIsNone(apply_uci(STARTING_FEN, "not-a-move"))
        self.assertIsNone(apply_uci(STARTING_FEN, "e0d0"))  # 将不能吃己方仕

        pinned_fen = "4k4/9/9/9/4R4/9/9/9/9/4K4 w - - 0 1"
        self.assertIsNone(apply_uci(pinned_fen, "e5d5"))
        self.assertIsNotNone(apply_uci(pinned_fen, "e5e6"))

    def test_cannon_capture_requires_exactly_one_screen(self):
        without_screen = "r3k4/9/9/C8/9/4P4/9/9/9/4K4 w - - 0 1"
        with_screen = "r3k4/9/P8/C8/9/4P4/9/9/9/4K4 w - - 0 1"
        self.assertIsNone(apply_uci(without_screen, "a6a9"))
        self.assertIsNotNone(apply_uci(with_screen, "a6a9"))

    def test_horse_leg_controls_check_annotation(self):
        attacking = "4k4/9/3N5/9/4P4/9/9/9/9/4K4 b - - 0 1"
        blocked = "4k4/3P5/3N5/9/4P4/9/9/9/9/4K4 b - - 0 1"
        self.assertTrue(is_in_check(attacking))
        self.assertFalse(is_in_check(blocked))

    def test_crossed_river_pawn_attacks_sideways(self):
        fen = "3Pk4/9/9/9/9/4P4/9/9/9/4K4 b - - 0 1"
        self.assertTrue(is_in_check(fen))

        board = parse_fen(
            "4k4/9/9/9/9/4P4/3P5/9/9/4K4 w - - 0 1"
        ).board
        self.assertFalse(is_square_attacked(board, 6, 4, "w"))  # 未过河兵不横吃

    def test_check_annotation_uses_horse_leg_and_crossed_pawn_rules(self):
        horse_fen = "3nkn3/1N7/9/5N3/4P4/9/9/9/9/4K4 w - - 0 1"
        blocked_horse_fen = "3nkn3/1N1P5/9/5N3/4P4/9/9/9/9/4K4 w - - 0 1"
        self.assertTrue(is_check_after_move(horse_fen, "b8d7"))
        self.assertFalse(is_check_after_move(blocked_horse_fen, "b8d7"))

        pawn_fen = "4k4/3P5/9/9/9/4P4/9/9/9/4K4 w - - 0 1"
        self.assertTrue(is_check_after_move(pawn_fen, "d8d9"))

    def test_illegal_move_is_not_marked_as_check(self):
        self.assertFalse(is_check_after_move(STARTING_FEN, "h2g3"))
        self.assertIsNone(apply_uci_to_fen(STARTING_FEN, "bad"))


class NotationTest(unittest.TestCase):
    def test_standard_notation_is_legal_and_round_trips(self):
        cases = {
            "炮二平五": "h2e2",
            "马八进七": "b0c2",
            "马二进三": "h0g2",
        }
        for text, uci in cases.items():
            with self.subTest(text=text):
                self.assertEqual(uci, parse_standard_notation(text, STARTING_FEN))
                self.assertEqual(text, uci_to_chinese(uci, STARTING_FEN))

    def test_front_back_disambiguation_both_directions(self):
        fen = "4k4/9/9/9/R3P4/9/9/9/9/R3K4 w - - 0 1"
        self.assertEqual("a5a6", parse_standard_notation("前车进一", fen))
        self.assertEqual("a0a1", parse_standard_notation("后车进一", fen))
        self.assertIsNone(parse_standard_notation("车九进一", fen))
        for uci, text in (("a5a6", "前车进一"), ("a0a1", "后车进一")):
            self.assertEqual(text, uci_to_chinese(uci, fen))
            self.assertEqual(uci, parse_standard_notation(uci_to_chinese(uci, fen), fen))

    def test_parser_rejects_move_that_only_looks_geometrically_valid(self):
        fen = "4k4/9/9/9/9/4R4/9/9/9/4K4 w - - 0 1"
        self.assertIsNone(parse_standard_notation("车五平四", fen))

    def test_extract_sequence_validates_each_successive_position(self):
        self.assertEqual(
            ["h2e2", "h9g7"],
            extract_move_sequence("我炮二平五，黑马8进7", STARTING_FEN),
        )
        self.assertEqual(["h2e2"], extract_move_sequence("炮二平五，马8进8", STARTING_FEN))

    def test_pv_stops_instead_of_using_invalid_coordinates(self):
        self.assertEqual(["炮二平五", "bad"], pv_to_chinese(["h2e2", "bad", "h9g7"], STARTING_FEN))

    def test_empty_legal_moves_are_generated_before_llm_call(self):
        completions = FakeCompletions("h2e2")
        client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
        result = asyncio.run(parse_with_llm("随便走一步", STARTING_FEN, [], client))
        self.assertEqual("h2e2", result)
        prompt = completions.kwargs["messages"][0]["content"]
        self.assertIn("h2e2", prompt)
        self.assertNotIn("(not provided)", prompt)


class FakeCompletions:
    def __init__(self, content: str):
        self.content = content
        self.kwargs = {}

    async def create(self, **kwargs):
        self.kwargs = kwargs
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=self.content))]
        )


if __name__ == "__main__":
    unittest.main()
