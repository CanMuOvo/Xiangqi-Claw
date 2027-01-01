from __future__ import annotations

import asyncio
import os
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from backend.models.schemas import CoachRequest, STARTING_FEN
from backend.routers.analysis import coach
from backend.services.evaluation import MATE_SCORE


class CoachTest(unittest.TestCase):
    def test_quick_answer_uses_engine_without_api_key_and_preserves_mate(self):
        async def fake_analysis(fen):
            return "车一进一", MATE_SCORE - 2, "", "a0a1", []

        with patch("backend.routers.analysis._analyse_best", fake_analysis), patch.dict(
            os.environ, {"OPENAI_API_KEY": ""}
        ):
            response = asyncio.run(coach(CoachRequest(fen=STARTING_FEN, question="现在谁优势？")))
        self.assertIn("强制杀棋", response.reply)
        self.assertNotIn("均势", response.reply)

    def test_single_move_verification_does_not_require_api_key(self):
        verify = AsyncMock(return_value=("【走法评估】好棋", ["h2e2"]))
        with patch("backend.routers.analysis.verify_move_with_engine", verify), patch.dict(
            os.environ, {"OPENAI_API_KEY": ""}
        ):
            response = asyncio.run(
                coach(CoachRequest(fen=STARTING_FEN, question="我炮二平五，这步怎么样"))
            )
        self.assertEqual("【走法评估】好棋", response.reply)
        self.assertEqual(["h2e2"], response.sandbox_moves)

    def test_mate_answer_does_not_require_api_key(self):
        check_mate = AsyncMock(return_value=(2, "车一进一", "车一进一", True))
        with patch("backend.routers.analysis._check_mate", check_mate), patch.dict(
            os.environ, {"OPENAI_API_KEY": ""}
        ):
            response = asyncio.run(coach(CoachRequest(fen=STARTING_FEN, question="现在有杀吗")))
        self.assertIn("有杀", response.reply)
        self.assertIn("mate 2", response.reply)

    def test_engine_failure_is_logged_and_does_not_silently_call_llm(self):
        failure = AsyncMock(side_effect=RuntimeError("synthetic engine failure"))
        llm = AsyncMock()
        with patch("backend.routers.analysis._analyse_best", failure), patch(
            "backend.routers.analysis.generate_coach_reply", llm
        ), patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with self.assertLogs("backend.routers.analysis", level="ERROR"):
                with self.assertRaises(HTTPException) as caught:
                    asyncio.run(coach(CoachRequest(fen=STARTING_FEN, question="局面如何")))
        self.assertEqual(502, caught.exception.status_code)
        llm.assert_not_called()

    def test_general_llm_question_still_reports_missing_key(self):
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(coach(CoachRequest(fen=STARTING_FEN, question="讲讲象棋历史")))
        self.assertEqual(400, caught.exception.status_code)


if __name__ == "__main__":
    unittest.main()
