"""Parse Chinese xiangqi notation into validated UCI moves.

Supports:
  - Standard notation: "炮二平五", "马八进七", "车一进一"
  - Same-file disambiguation: "前车进一", "后马退三", "中兵平五"
  - Casual / ambiguous input falls back to OpenAI
"""

from __future__ import annotations

import re
from typing import Optional, TYPE_CHECKING

from backend.services.rules import (
    apply_uci,
    get_legal_moves_uci,
    is_in_check,
    is_square_attacked,
    move_to_uci,
    parse_fen,
    uci_to_move,
)

if TYPE_CHECKING:
    from openai import AsyncOpenAI

PIECE_MAP = {
    "车": "r", "車": "r",
    "马": "n", "馬": "n",
    "象": "b", "相": "b",
    "士": "a", "仕": "a",
    "将": "k", "帅": "k", "帥": "k",
    "炮": "c", "砲": "c",
    "兵": "p", "卒": "p",
}

CN_DIGITS = {
    "一": 1, "二": 2, "三": 3, "四": 4, "五": 5,
    "六": 6, "七": 7, "八": 8, "九": 9,
    "１": 1, "２": 2, "３": 3, "４": 4, "５": 5,
    "６": 6, "７": 7, "８": 8, "９": 9,
    "1": 1, "2": 2, "3": 3, "4": 4, "5": 5,
    "6": 6, "7": 7, "8": 8, "9": 9,
}

ACTIONS = {"进": "forward", "退": "backward", "平": "horizontal"}
PIECE_CHARS = "".join(PIECE_MAP.keys())
DIGIT_CHARS = "".join(CN_DIGITS.keys())
ACTION_CHARS = "".join(ACTIONS.keys())
STANDARD_RE = re.compile(
    rf"(?<![前后中])([前后中]?)([{PIECE_CHARS}])([{DIGIT_CHARS}]?)"
    rf"([{ACTION_CHARS}])([{DIGIT_CHARS}])"
)

FEN_PIECE_ORDER = {
    "r": "车", "n": "马", "b": "象", "a": "士", "k": "将", "c": "炮", "p": "卒",
    "R": "车", "N": "马", "B": "相", "A": "仕", "K": "帅", "C": "炮", "P": "兵",
}


def _is_red_turn(fen: str) -> bool:
    return parse_fen(fen).turn == "w"


def _parse_board(fen: str):
    return parse_fen(fen).board


def _candidate_move(
    from_row: int, from_col: int, piece_type: str, is_red: bool,
    action: str, target_num: int,
) -> Optional[str]:
    if action == "horizontal":
        to_row = from_row
        to_col = 9 - target_num if is_red else target_num - 1
    elif action in ("forward", "backward"):
        direction = -1 if (action == "forward") == is_red else 1
        if piece_type in ("r", "c", "p", "k"):
            to_row = from_row + direction * target_num
            to_col = from_col
        else:
            to_col = 9 - target_num if is_red else target_num - 1
            col_diff = abs(to_col - from_col)
            if piece_type == "n":
                if col_diff not in (1, 2):
                    return None
                row_diff = 3 - col_diff
            elif piece_type == "b":
                row_diff = 2
            elif piece_type == "a":
                row_diff = 1
            else:
                return None
            to_row = from_row + direction * row_diff
    else:
        return None

    if not (0 <= to_row < 10 and 0 <= to_col < 9):
        return None
    return move_to_uci((from_row, from_col, to_row, to_col))


def parse_standard_notation(text: str, fen: str) -> Optional[str]:
    """Parse one Chinese notation move and return it only if actually legal."""
    match = STANDARD_RE.search(text) if isinstance(text, str) else None
    if not match:
        return None
    prefix, piece_cn, col_cn, action_cn, target_cn = match.groups()
    if (prefix and col_cn) or (not prefix and not col_cn):
        return None

    try:
        position = parse_fen(fen)
        legal_moves = set(get_legal_moves_uci(fen))
    except (ValueError, IndexError):
        return None

    is_red = position.turn == "w"
    piece_type = PIECE_MAP[piece_cn]
    piece_fen = piece_type.upper() if is_red else piece_type
    board = position.board

    if prefix:
        groups: dict[int, list[int]] = {}
        for row in range(10):
            for col in range(9):
                if board[row][col] == piece_fen:
                    groups.setdefault(col, []).append(row)
        candidates: list[tuple[int, int]] = []
        for col, rows in groups.items():
            if len(rows) < 2:
                continue
            rows.sort(reverse=not is_red)  # foremost first for the moving side
            index = 0 if prefix == "前" else len(rows) - 1 if prefix == "后" else -1
            if prefix == "中":
                if len(rows) != 3:
                    continue
                index = 1
            candidates.append((rows[index], col))
    else:
        col_num = CN_DIGITS[col_cn]
        from_col = 9 - col_num if is_red else col_num - 1
        candidates = [
            (row, from_col) for row in range(10)
            if board[row][from_col] == piece_fen
        ]

    action = ACTIONS[action_cn]
    target_num = CN_DIGITS[target_cn]
    moves = {
        uci
        for row, col in candidates
        for uci in [_candidate_move(row, col, piece_type, is_red, action, target_num)]
        if uci is not None and uci in legal_moves
    }
    return moves.pop() if len(moves) == 1 else None


async def parse_with_llm(
    text: str, fen: str, legal_moves: list[str], client: "AsyncOpenAI"
) -> Optional[str]:
    """Use OpenAI to interpret casual Chinese text into a legal UCI move."""
    if not legal_moves:
        legal_moves = get_legal_moves_uci(fen)
    moves_str = ", ".join(legal_moves) if legal_moves else "(none)"
    prompt = f"""You are a Chinese chess (Xiangqi) move interpreter.
Given the current board position (FEN) and the user's description of a move in Chinese,
return EXACTLY one UCI-format move (e.g. "b0c2") from the legal moves list.

FEN: {fen}
User input: {text}
Legal moves: {moves_str}

IMPORTANT: respond with ONLY the UCI move string, nothing else. If you cannot determine the move, respond with "none"."""

    from backend.services.openai_client import LLM_MODEL
    resp = await client.chat.completions.create(
        model=LLM_MODEL,
        messages=[{"role": "user", "content": prompt}],
        max_tokens=10,
        temperature=0,
    )
    result = resp.choices[0].message.content.strip().lower()
    return result if result in legal_moves else None


def uci_captures(fen: str, uci: str) -> Optional[str]:
    """返回该走法吃掉的棋子中文名（未吃子或走法格式错误返回 None）。"""
    try:
        board = parse_fen(fen).board
        _, _, to_row, to_col = uci_to_move(uci)
        piece = board[to_row][to_col]
    except (ValueError, IndexError):
        return None
    return FEN_PIECE_ORDER.get(piece, piece) if piece else None


def _is_king_in_check(board, king_r: int, king_c: int, king_is_red: bool) -> bool:
    """Compatibility wrapper around the shared attack rules."""
    return is_square_attacked(board, king_r, king_c, "b" if king_is_red else "w")


def is_check_after_move(fen: str, uci: str) -> bool:
    """走完合法着法后，对方将/帅是否被将军。"""
    new_fen = apply_uci_to_fen(fen, uci)
    return is_in_check(new_fen) if new_fen else False


def apply_uci_to_fen(fen: str, uci: str) -> Optional[str]:
    """把合法 UCI 走法应用到 FEN；格式错误或不合法时返回 None。"""
    return apply_uci(fen, uci)


def extract_move_sequence(text: str, fen: str, max_moves: int = 8) -> list[str]:
    """提取连续标准记谱，逐步验证实际合法性并推进局面。"""
    moves: list[str] = []
    current_fen = fen
    for match in STANDARD_RE.finditer(text):
        uci = parse_standard_notation(match.group(0), current_fen)
        if not uci:
            break
        moves.append(uci)
        new_fen = apply_uci_to_fen(current_fen, uci)
        if not new_fen:
            break
        current_fen = new_fen
        if len(moves) >= max_moves:
            break
    return moves
