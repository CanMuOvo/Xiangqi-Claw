"""Game review endpoint."""

from __future__ import annotations

import logging
import os

from fastapi import APIRouter, HTTPException
from openai import APIStatusError

from backend.engine.manager import get_engine
from backend.models.schemas import (
    MAX_REVIEW_MOVES,
    GameRecord,
    GameReview,
    ReviewMove,
    ReviewSummaryRequest,
    ReviewSummaryResponse,
    Side,
)
from backend.services.evaluation import EvaluationUnavailableError, require_result_score
from backend.services.llm import classify_quality_simple, generate_game_summary
from backend.services.notation import apply_uci
from backend.services.rules import parse_fen
from backend.services.openai_client import get_openai_client, llm_failure_detail

router = APIRouter(prefix="/api/review", tags=["review"])
logger = logging.getLogger(__name__)


def _apply_move_to_fen(fen: str, move: str):
    """Validate and apply one move; malformed or illegal moves return None."""
    return apply_uci(fen, move)


def prepare_review_fens(fen: str, moves: list[str]) -> list[str]:
    """Validate the complete record before starting any engine work."""
    if len(moves) > MAX_REVIEW_MOVES:
        raise ValueError(f"棋谱最多支持 {MAX_REVIEW_MOVES} 手")
    parse_fen(fen)
    fens = [fen]
    current_fen = fen
    for index, move in enumerate(moves, 1):
        new_fen = _apply_move_to_fen(current_fen, move)
        if not new_fen:
            raise ValueError(f"第 {index} 手走法格式错误或不符合象棋规则：{move}")
        fens.append(new_fen)
        current_fen = new_fen
    return fens


@router.post("/analyse", response_model=GameReview)
async def review_game(record: GameRecord):
    moves = record.moves[:record.max_moves] if record.max_moves > 0 else record.moves
    try:
        fens = prepare_review_fens(record.fen, moves)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    review_moves: list[ReviewMove] = []
    moves_data: list[dict] = []
    red_losses: list[int] = []
    black_losses: list[int] = []

    try:
        engine = await get_engine() if moves else None
        current_result = (
            await engine.analyse(record.fen, depth=record.depth, multipv=1)
            if engine else None
        )

        # Reuse each after-move result as the next position's before-move result:
        # N moves require N+1 analyses rather than 2N.
        for index, move in enumerate(moves):
            fen_before = fens[index]
            fen_after = fens[index + 1]
            best_move = current_result.best_move
            best_score = require_result_score(current_result, fen_before)

            user_result = await engine.analyse(fen_after, depth=record.depth, multipv=1)
            user_score = -require_result_score(user_result, fen_after)
            # 与引擎首选完全一致：直接判最佳且分差为 0，避免两次搜索的噪声造成“同一步还有差距”
            is_best = bool(best_move) and best_move != "(none)" and move == best_move
            raw_loss = max(0, best_score - user_score)
            if is_best:
                score_loss = 0
                quality = "best"
            elif raw_loss <= 15:
                # 与引擎首选在搜索噪声内等价：按好棋处理且不显示无意义的小分差
                score_loss = 0
                quality = "good"
            else:
                score_loss = raw_loss
                quality = classify_quality_simple(score_loss)
            side = fen_before.split()[1]

            review_moves.append(ReviewMove(
                move=move,
                fen_before=fen_before,
                fen_after=fen_after,
                score_cp=user_score,
                best_move=best_move,
                best_score_cp=best_score,
                quality=quality,
                explanation="",
                score_loss=score_loss,
                side=Side(side),
            ))
            moves_data.append({
                "move": move, "quality": quality, "score_loss": score_loss, "side": side,
            })
            if side == "w":
                red_losses.append(score_loss)
            else:
                black_losses.append(score_loss)
            current_result = user_result
    except EvaluationUnavailableError as exc:
        logger.warning("review received no usable engine evaluation: %s", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("review engine analysis failed")
        raise HTTPException(status_code=502, detail="复盘引擎分析失败") from exc

    def accuracy(losses: list[int]) -> float:
        if not losses:
            return 100.0
        average_loss = sum(losses) / len(losses)
        return max(0.0, min(100.0, 100.0 - average_loss / 3.0))

    summary = ""
    if record.include_summary and moves and os.environ.get("OPENAI_API_KEY"):
        try:
            summary = await generate_game_summary(moves_data, get_openai_client())
        except Exception:
            logger.exception("review summary generation failed")
            summary = "无法生成总结"

    return GameReview(
        moves=review_moves,
        summary=summary,
        red_accuracy=round(accuracy(red_losses), 1),
        black_accuracy=round(accuracy(black_losses), 1),
        depth=record.depth,
        total_moves=len(record.moves),
    )


@router.post("/summary", response_model=ReviewSummaryResponse)
async def review_summary(req: ReviewSummaryRequest):
    """复盘完成后手动触发 AI 总结：只消费逐手统计，不重跑引擎分析。"""
    if not os.environ.get("OPENAI_API_KEY"):
        raise HTTPException(status_code=400, detail="未配置 OpenAI API Key")
    if len(req.moves) > MAX_REVIEW_MOVES:
        raise HTTPException(status_code=400, detail=f"棋谱最多支持 {MAX_REVIEW_MOVES} 手")

    moves_data = [m.model_dump() for m in req.moves]
    try:
        summary = await generate_game_summary(moves_data, get_openai_client())
    except APIStatusError as exc:
        raise HTTPException(status_code=502, detail=llm_failure_detail(exc)) from exc
    except Exception as exc:
        logger.exception("review summary generation failed")
        raise HTTPException(status_code=502, detail="AI 总结生成失败，请稍后重试") from exc
    return ReviewSummaryResponse(summary=summary)