from __future__ import annotations

import asyncio
import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from openai import APIStatusError

from backend.models.schemas import (
    AnalysisResult, GameRecord, PVLine, ReviewMoveStat,
    ReviewSummaryRequest, STARTING_FEN,
)
from backend.routers.review import (
    MAX_REVIEW_MOVES, prepare_review_fens, review_game, review_summary,
)


class FakeEngine:
    def __init__(self, scores, best_moves=None):
        self.scores = scores
        self.best_moves = best_moves or {}
        self.calls = []
        self.depths = []

    async def analyse(self, fen, depth=16, multipv=1, moves=None):
        self.calls.append(fen)
        self.depths.append(depth)
        return AnalysisResult(
            fen=fen,
            best_move=self.best_moves.get(fen, ""),
            lines=[PVLine(depth=depth, score_cp=self.scores.get(fen, 0), pv=[])],
        )


def _engine_patch(engine):
    async def fake_get_engine():
        return engine
    return patch("backend.routers.review.get_engine", fake_get_engine)


def _status_error(body):
    request = httpx.Request("POST", "https://api.deepseek.com/chat/completions")
    response = httpx.Response(402, request=request)
    return APIStatusError("Error code: 402", response=response, body=body)


class ReviewTest(unittest.TestCase):
    def test_malformed_and_illegal_moves_have_stable_400_before_engine_start(self):
        async def forbidden_engine():
            raise AssertionError("engine must not start for malformed input")

        for move in ("bad", "h2g3", "a0a0"):
            with self.subTest(move=move), patch("backend.routers.review.get_engine", forbidden_engine):
                with self.assertRaises(HTTPException) as caught:
                    asyncio.run(review_game(GameRecord(fen=STARTING_FEN, moves=[move])))
                self.assertEqual(400, caught.exception.status_code)

    def test_malformed_starting_fen_is_rejected_even_without_moves(self):
        with self.assertRaisesRegex(ValueError, "FEN"):
            prepare_review_fens("bad", [])

    def test_record_has_a_reasonable_ply_limit(self):
        with self.assertRaisesRegex(ValueError, str(MAX_REVIEW_MOVES)):
            prepare_review_fens(STARTING_FEN, ["bad"] * (MAX_REVIEW_MOVES + 1))

    def test_black_first_ownership_and_reused_analysis_results(self):
        black_start = STARTING_FEN.replace(" w ", " b ", 1)
        moves = ["h9g7", "h2e2"]
        fens = prepare_review_fens(black_start, moves)
        engine = FakeEngine({fens[0]: 100, fens[1]: 0, fens[2]: 0})

        with _engine_patch(engine), patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            result = asyncio.run(review_game(GameRecord(fen=black_start, moves=moves)))

        self.assertEqual(fens, engine.calls)  # 2 手只分析 3 个局面，而非 4 次
        self.assertEqual(100.0, result.red_accuracy)
        self.assertEqual(66.7, result.black_accuracy)
        self.assertEqual("b", result.moves[0].side.value)
        self.assertEqual(100, result.moves[0].score_loss)
        self.assertEqual("w", result.moves[1].side.value)
        self.assertEqual(0, result.moves[1].score_loss)

    def test_move_matching_engine_best_has_zero_loss_and_best_quality(self):
        moves = ["h2e2", "h9g7"]
        fens = prepare_review_fens(STARTING_FEN, moves)
        # 走前最佳 30 分，走后引擎评估略有噪声（对方视角 -25 → 走棋方 25），
        # 但走法与引擎首选完全一致，应直接判 best 且分差为 0。
        engine = FakeEngine(
            {fens[0]: 30, fens[1]: -25, fens[2]: 20},
            best_moves={fens[0]: "h2e2"},
        )

        with _engine_patch(engine), patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            result = asyncio.run(review_game(GameRecord(fen=STARTING_FEN, moves=moves)))

        self.assertEqual("best", result.moves[0].quality)
        self.assertEqual(0, result.moves[0].score_loss)
        self.assertEqual(100.0, result.red_accuracy)

    def test_move_within_search_noise_is_good_without_score_gap(self):
        moves = ["h2e2", "h9g7"]
        fens = prepare_review_fens(STARTING_FEN, moves)
        # 走法与引擎首选不同（b2e2 vs h2e2），但分差仅 10 分（搜索噪声内）
        engine = FakeEngine(
            {fens[0]: 30, fens[1]: -20, fens[2]: 20},
            best_moves={fens[0]: "b2e2"},
        )

        with _engine_patch(engine), patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            result = asyncio.run(review_game(GameRecord(fen=STARTING_FEN, moves=moves)))

        self.assertEqual("good", result.moves[0].quality)
        self.assertEqual(0, result.moves[0].score_loss)

    def test_depth_parameter_is_forwarded_to_every_analysis(self):
        moves = ["h2e2", "h9g7"]
        fens = prepare_review_fens(STARTING_FEN, moves)
        engine = FakeEngine({fen: 0 for fen in fens})

        with _engine_patch(engine), patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            result = asyncio.run(review_game(GameRecord(moves=moves, depth=10)))

        self.assertEqual([10, 10, 10], engine.depths)
        self.assertEqual(10, result.depth)

    def test_max_moves_truncates_review_and_reports_total(self):
        moves = ["h2e2", "h9g7", "b0c2"]
        fens = prepare_review_fens(STARTING_FEN, moves)
        engine = FakeEngine({fen: 0 for fen in fens})

        with _engine_patch(engine), patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            result = asyncio.run(review_game(GameRecord(moves=moves, max_moves=2)))

        self.assertEqual(fens[:3], engine.calls)
        self.assertEqual(2, len(result.moves))
        self.assertEqual(3, result.total_moves)

    def test_summary_is_not_generated_by_default_even_with_key(self):
        moves = ["h2e2", "h9g7"]
        fens = prepare_review_fens(STARTING_FEN, moves)
        engine = FakeEngine({fen: 0 for fen in fens})
        summary_mock = AsyncMock(side_effect=AssertionError("summary must be manual"))

        with _engine_patch(engine), patch.dict(
            os.environ, {"OPENAI_API_KEY": "test-key"}
        ), patch("backend.routers.review.generate_game_summary", summary_mock):
            result = asyncio.run(review_game(GameRecord(moves=moves)))

        self.assertEqual("", result.summary)
        summary_mock.assert_not_awaited()

    def test_include_summary_generates_inline_when_requested(self):
        moves = ["h2e2", "h9g7"]
        fens = prepare_review_fens(STARTING_FEN, moves)
        engine = FakeEngine({fen: 0 for fen in fens})
        summary_mock = AsyncMock(return_value="整局总结")

        with _engine_patch(engine), patch.dict(
            os.environ, {"OPENAI_API_KEY": "test-key"}
        ), patch("backend.routers.review.generate_game_summary", summary_mock):
            result = asyncio.run(review_game(GameRecord(moves=moves, include_summary=True)))

        self.assertEqual("整局总结", result.summary)
        summary_mock.assert_awaited_once()


class ReviewSummaryTest(unittest.TestCase):
    def test_missing_key_is_rejected_before_llm_call(self):
        llm_mock = AsyncMock(side_effect=AssertionError("LLM must not be called"))
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}), patch(
            "backend.routers.review.generate_game_summary", llm_mock
        ):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(review_summary(ReviewSummaryRequest(moves=[])))
        self.assertEqual(400, caught.exception.status_code)

    def test_ply_limit_applies_to_summary_request(self):
        stats = [ReviewMoveStat(move="h2e2", quality="good")] * (MAX_REVIEW_MOVES + 1)
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(review_summary(ReviewSummaryRequest(moves=stats)))
        self.assertEqual(400, caught.exception.status_code)

    def test_summary_consumes_move_stats_without_engine(self):
        llm_mock = AsyncMock(return_value="双方表现平稳")
        stats = [ReviewMoveStat(move="h2e2", quality="blunder", score_loss=400, side="w")]
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}), patch(
            "backend.routers.review.generate_game_summary", llm_mock
        ):
            result = asyncio.run(review_summary(ReviewSummaryRequest(moves=stats)))

        self.assertEqual("双方表现平稳", result.summary)
        llm_mock.assert_awaited_once()
        moves_data = llm_mock.await_args.args[0]
        self.assertEqual(
            [{"move": "h2e2", "quality": "blunder", "score_loss": 400, "side": "w"}],
            moves_data,
        )

    def test_insufficient_balance_maps_to_recharge_hint(self):
        llm_mock = AsyncMock(side_effect=_status_error(
            {"error": {"message": "Insufficient Balance"}}
        ))
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}), patch(
            "backend.routers.review.generate_game_summary", llm_mock
        ):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(review_summary(ReviewSummaryRequest(moves=[])))
        self.assertEqual(502, caught.exception.status_code)
        self.assertIn("余额不足", caught.exception.detail)

    def test_other_llm_failures_map_to_502(self):
        llm_mock = AsyncMock(side_effect=RuntimeError("synthetic failure"))
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}), patch(
            "backend.routers.review.generate_game_summary", llm_mock
        ):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(review_summary(ReviewSummaryRequest(moves=[])))
        self.assertEqual(502, caught.exception.status_code)


if __name__ == "__main__":
    unittest.main()