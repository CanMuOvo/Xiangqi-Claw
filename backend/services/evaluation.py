"""Unified, comparable engine evaluation helpers.

The public API keeps ``score_cp`` and ``score_mate``. For comparisons, mate
scores are projected beyond the ordinary centipawn range, with shorter mates
preferred. Missing engine lines are never silently interpreted as 0 cp.
"""

from __future__ import annotations

from typing import Optional

from backend.services.rules import get_legal_moves_uci

MATE_SCORE = 100_000
MAX_MATE_DISTANCE = 10_000


class EvaluationUnavailableError(RuntimeError):
    """The engine supplied no usable score for a non-terminal position."""


def comparable_score(score_cp: Optional[int], score_mate: Optional[int]) -> Optional[int]:
    if score_mate is not None:
        distance = min(abs(score_mate), MAX_MATE_DISTANCE)
        if score_mate >= 0:
            return MATE_SCORE - distance
        return -MATE_SCORE + distance
    return score_cp


def line_score_cp(line) -> Optional[int]:
    return comparable_score(line.score_cp, line.score_mate)


def result_score_cp(result, fen: Optional[str] = None) -> Optional[int]:
    """Return a side-to-move score, including terminal results with no PV lines."""
    if result.lines:
        return line_score_cp(result.lines[0])
    if fen is not None and not get_legal_moves_uci(fen):
        # In Xiangqi, both checkmate and stalemate lose for the side to move.
        return -MATE_SCORE
    return None


def require_result_score(result, fen: str) -> int:
    score = result_score_cp(result, fen)
    if score is None:
        raise EvaluationUnavailableError("引擎未返回非终局局面的有效评分")
    return score


def is_mate_score(score: int) -> bool:
    return abs(score) >= MATE_SCORE - MAX_MATE_DISTANCE


def format_score(score: int) -> str:
    """Readable score for deterministic coach replies."""
    if score >= MATE_SCORE - MAX_MATE_DISTANCE:
        return f"有强制杀棋（mate {max(1, MATE_SCORE - score)}）"
    if score <= -MATE_SCORE + MAX_MATE_DISTANCE:
        return f"面临强制杀棋（mate {max(1, MATE_SCORE + score)}）"
    return f"{score:+d} 分"
