"""后端权威的中文记谱与 FEN 走法转换。"""

from __future__ import annotations

from typing import Optional

from backend.services.rules import UCI_RE as _UCI_RE
from backend.services.rules import apply_uci as _apply_legal_uci
from backend.services.rules import parse_fen

RED_DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"]
BLACK_DIGITS = ["", "1", "2", "3", "4", "5", "6", "7", "8", "9"]
PIECE_NAMES = {
    "R": "车", "N": "马", "B": "相", "A": "仕", "K": "帅", "C": "炮", "P": "兵",
    "r": "车", "n": "马", "b": "象", "a": "士", "k": "将", "c": "炮", "p": "卒",
}


def _parse_board(fen: str) -> list[list[Optional[str]]]:
    return parse_fen(fen).board


def fen_to_description(fen: str) -> str:
    """把 FEN 转成 LLM 能理解的棋子位置文本（AI 教练用它"看懂"棋盘）。"""
    board = _parse_board(fen)
    red: list[str] = []
    black: list[str] = []
    red_count: dict[str, int] = {}
    black_count: dict[str, int] = {}
    for row in range(10):
        for col in range(9):
            piece = board[row][col]
            if not piece:
                continue
            square = f"{chr(97 + col)}{9 - row}"
            name = PIECE_NAMES.get(piece, "?")
            if piece.isupper():
                red.append(f"{name}{square}")
                red_count[name] = red_count.get(name, 0) + 1
            else:
                black.append(f"{name}{square}")
                black_count[name] = black_count.get(name, 0) + 1
    turn = "红" if fen.split()[1] == "w" else "黑"
    red_summary = "、".join(
        f"{name}{count}"
        for name, count in [
            ("车", red_count.get("车", 0)), ("马", red_count.get("马", 0)),
            ("炮", red_count.get("炮", 0)), ("兵", red_count.get("兵", 0)),
            ("相", red_count.get("相", 0)), ("仕", red_count.get("仕", 0)),
        ]
        if count > 0
    )
    black_summary = "、".join(
        f"{name}{count}"
        for name, count in [
            ("车", black_count.get("车", 0)), ("马", black_count.get("马", 0)),
            ("炮", black_count.get("炮", 0)), ("卒", black_count.get("卒", 0)),
            ("象", black_count.get("象", 0)), ("士", black_count.get("士", 0)),
        ]
        if count > 0
    )
    return (
        f"红方棋子位置：{'、'.join(red) or '无'}。红方子力：{red_summary or '无'}。"
        f"黑方棋子位置：{'、'.join(black) or '无'}。黑方子力：{black_summary or '无'}。"
        f"当前轮到{turn}方走。"
    )


def apply_uci(fen: str, uci: str) -> Optional[str]:
    """应用一步实际合法的 UCI 走法；格式错误、几何非法或自暴露将帅返回 None。"""
    return _apply_legal_uci(fen, uci)


def _piece_prefix(board, piece: str, from_row: int, from_col: int, is_red: bool) -> str:
    same_file = [row for row in range(10) if board[row][from_col] == piece]
    if len(same_file) < 2:
        return ""
    same_file.sort(reverse=not is_red)  # foremost first
    if len(same_file) == 2:
        return "前" if from_row == same_file[0] else "后"
    if len(same_file) == 3:
        return ("前", "中", "后")[same_file.index(from_row)]
    return ""


def uci_to_chinese(uci: str, fen: str) -> str:
    """单步 UCI → 中文记谱，包含同列同名棋子的前/中/后消歧。"""
    if not isinstance(uci, str) or not _UCI_RE.fullmatch(uci):
        return uci
    try:
        board = _parse_board(fen)
        from_col = ord(uci[0]) - 97
        from_row = 9 - int(uci[1])
        to_col = ord(uci[2]) - 97
        to_row = 9 - int(uci[3])
        piece = board[from_row][from_col]
    except (ValueError, IndexError):
        return uci
    if not piece:
        return uci

    is_red = piece.isupper()
    digits = RED_DIGITS if is_red else BLACK_DIGITS
    piece_name = PIECE_NAMES.get(piece, "?")
    piece_type = piece.lower()
    prefix = _piece_prefix(board, piece, from_row, from_col, is_red)
    origin = "" if prefix else digits[9 - from_col if is_red else from_col + 1]

    if from_row == to_row:
        action = "平"
        destination = 9 - to_col if is_red else to_col + 1
        target = digits[destination]
    else:
        forward = (to_row < from_row) if is_red else (to_row > from_row)
        action = "进" if forward else "退"
        if piece_type in ("r", "c", "p", "k"):
            target = digits[abs(to_row - from_row)]
        else:
            destination = 9 - to_col if is_red else to_col + 1
            target = digits[destination]
    return f"{prefix}{piece_name}{origin}{action}{target}"


def pv_to_chinese(pv: list[str], fen: str, max_moves: int = 6) -> list[str]:
    """把一条变化线逐手转中文；遇到非法变化即停止，避免错位记谱。"""
    result: list[str] = []
    current = fen
    for uci in pv[:max_moves]:
        result.append(uci_to_chinese(uci, current))
        new_fen = apply_uci(current, uci)
        if not new_fen:
            break
        current = new_fen
    return result
