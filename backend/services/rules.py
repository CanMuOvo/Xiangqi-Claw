"""Xiangqi board rules and legal move generation.

Board coordinates match the frontend: row 0 is rank 9 (black's back rank),
column 0 is file a. Red pieces are uppercase and move towards smaller rows.
"""

from __future__ import annotations

import re
from typing import NamedTuple, Optional

FILES = "abcdefghi"
PIECES = set("rnbakcpRNBAKCP")
UCI_RE = re.compile(r"^[a-i][0-9][a-i][0-9]$")

Board = list
Square = tuple
Move = tuple


class Position(NamedTuple):
    board: Board
    turn: str


def parse_fen(fen: str) -> Position:
    """Parse and validate the board and side-to-move fields of a FEN."""
    if not isinstance(fen, str):
        raise ValueError("FEN must be a string")
    parts = fen.split()
    if len(parts) < 2 or parts[1] not in ("w", "b"):
        raise ValueError("FEN must contain a valid side to move")
    ranks = parts[0].split("/")
    if len(ranks) != 10:
        raise ValueError("FEN must contain 10 ranks")

    board: Board = []
    for rank in ranks:
        row: list[Optional[str]] = []
        for char in rank:
            if char in "123456789":
                row.extend([None] * int(char))
            elif char in PIECES:
                row.append(char)
            else:
                raise ValueError("Invalid piece or digit in FEN")
        if len(row) != 9:
            raise ValueError("Each FEN rank must contain 9 files")
        board.append(row)
    return Position(board, parts[1])


def board_to_fen(board: Board, turn: str, rest: Optional[list[str]] = None) -> str:
    ranks: list[str] = []
    for row in board:
        rank = ""
        empty = 0
        for piece in row:
            if not piece:
                empty += 1
                continue
            if empty:
                rank += str(empty)
                empty = 0
            rank += piece
        if empty:
            rank += str(empty)
        ranks.append(rank)
    suffix = rest if rest is not None else ["-", "-", "0", "1"]
    return " ".join(["/".join(ranks), turn] + suffix)


def uci_to_move(uci: str) -> Move:
    if not isinstance(uci, str) or not UCI_RE.fullmatch(uci):
        raise ValueError("Invalid UCI move")
    from_col = FILES.index(uci[0])
    from_row = 9 - int(uci[1])
    to_col = FILES.index(uci[2])
    to_row = 9 - int(uci[3])
    return from_row, from_col, to_row, to_col


def move_to_uci(move: Move) -> str:
    from_row, from_col, to_row, to_col = move
    return f"{FILES[from_col]}{9 - from_row}{FILES[to_col]}{9 - to_row}"


def opposite(side: str) -> str:
    return "b" if side == "w" else "w"


def piece_side(piece: str) -> str:
    return "w" if piece.isupper() else "b"


def in_bounds(row: int, col: int) -> bool:
    return 0 <= row < 10 and 0 <= col < 9


def in_palace(row: int, col: int, side: str) -> bool:
    if not 3 <= col <= 5:
        return False
    return 7 <= row <= 9 if side == "w" else 0 <= row <= 2


def own_half(row: int, side: str) -> bool:
    return row >= 5 if side == "w" else row <= 4


def generate_piece_moves(board: Board, row: int, col: int) -> list[Square]:
    """Generate pseudo-legal targets for one piece, including blockers."""
    piece = board[row][col]
    if not piece:
        return []
    side = piece_side(piece)
    piece_type = piece.lower()
    targets: list[Square] = []

    def can_move_to(target_row: int, target_col: int) -> bool:
        if not in_bounds(target_row, target_col):
            return False
        target = board[target_row][target_col]
        return not target or piece_side(target) != side

    if piece_type in ("r", "c"):
        for dr, dc in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            jumped = False
            for distance in range(1, 10):
                target_row = row + dr * distance
                target_col = col + dc * distance
                if not in_bounds(target_row, target_col):
                    break
                target = board[target_row][target_col]
                if piece_type == "r":
                    if not target:
                        targets.append((target_row, target_col))
                    else:
                        if piece_side(target) != side:
                            targets.append((target_row, target_col))
                        break
                elif not jumped:
                    if not target:
                        targets.append((target_row, target_col))
                    else:
                        jumped = True
                elif target:
                    if piece_side(target) != side:
                        targets.append((target_row, target_col))
                    break
    elif piece_type == "n":
        moves = (
            (-2, -1, -1, 0), (-2, 1, -1, 0),
            (2, -1, 1, 0), (2, 1, 1, 0),
            (-1, -2, 0, -1), (-1, 2, 0, 1),
            (1, -2, 0, -1), (1, 2, 0, 1),
        )
        for dr, dc, leg_row, leg_col in moves:
            leg = (row + leg_row, col + leg_col)
            if not in_bounds(*leg) or board[leg[0]][leg[1]]:
                continue
            target_row, target_col = row + dr, col + dc
            if can_move_to(target_row, target_col):
                targets.append((target_row, target_col))
    elif piece_type == "b":
        for dr, dc in ((-2, -2), (-2, 2), (2, -2), (2, 2)):
            target_row, target_col = row + dr, col + dc
            if not in_bounds(target_row, target_col):
                continue
            if board[row + dr // 2][col + dc // 2]:
                continue
            if own_half(target_row, side) and can_move_to(target_row, target_col):
                targets.append((target_row, target_col))
    elif piece_type == "a":
        for dr, dc in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
            target_row, target_col = row + dr, col + dc
            if in_palace(target_row, target_col, side) and can_move_to(target_row, target_col):
                targets.append((target_row, target_col))
    elif piece_type == "k":
        for dr, dc in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            target_row, target_col = row + dr, col + dc
            if in_palace(target_row, target_col, side) and can_move_to(target_row, target_col):
                targets.append((target_row, target_col))
        opponent_king = "k" if side == "w" else "K"
        for direction in (-1, 1):
            target_row = row + direction
            while 0 <= target_row < 10:
                target = board[target_row][col]
                if target:
                    if target == opponent_king:
                        targets.append((target_row, col))
                    break
                target_row += direction
    elif piece_type == "p":
        forward = -1 if side == "w" else 1
        if can_move_to(row + forward, col):
            targets.append((row + forward, col))
        if not own_half(row, side):
            for dc in (-1, 1):
                if can_move_to(row, col + dc):
                    targets.append((row, col + dc))
    return targets


def find_king(board: Board, side: str) -> Optional[Square]:
    king = "K" if side == "w" else "k"
    for row in range(10):
        for col in range(9):
            if board[row][col] == king:
                return row, col
    return None


def is_square_attacked(board: Board, row: int, col: int, by_side: str) -> bool:
    for source_row in range(10):
        for source_col in range(9):
            piece = board[source_row][source_col]
            if not piece or piece_side(piece) != by_side:
                continue
            if (row, col) in generate_piece_moves(board, source_row, source_col):
                return True
    return False


def position_in_check(position: Position) -> bool:
    king = find_king(position.board, position.turn)
    if king is None:
        return False
    return is_square_attacked(position.board, king[0], king[1], opposite(position.turn))


def is_in_check(fen: str) -> bool:
    return position_in_check(parse_fen(fen))


def generate_legal_moves(position: Position) -> list[Move]:
    """Generate legal moves, excluding moves that leave one's king attacked."""
    moves: list[Move] = []
    board, turn = position.board, position.turn
    for from_row in range(10):
        for from_col in range(9):
            piece = board[from_row][from_col]
            if not piece or piece_side(piece) != turn:
                continue
            for to_row, to_col in generate_piece_moves(board, from_row, from_col):
                target = board[to_row][to_col]
                if target in ("K", "k") and piece not in ("K", "k"):
                    continue
                new_board = [row[:] for row in board]
                new_board[to_row][to_col] = piece
                new_board[from_row][from_col] = None
                king = find_king(new_board, turn)
                if king is None:
                    continue
                if not is_square_attacked(new_board, king[0], king[1], opposite(turn)):
                    moves.append((from_row, from_col, to_row, to_col))
    return moves


def get_legal_moves_uci(fen: str) -> list[str]:
    return [move_to_uci(move) for move in generate_legal_moves(parse_fen(fen))]


def is_legal_move(fen: str, uci: str) -> bool:
    try:
        move = uci_to_move(uci)
        return move in generate_legal_moves(parse_fen(fen))
    except (ValueError, IndexError):
        return False


def apply_uci(fen: str, uci: str) -> Optional[str]:
    """Apply one fully validated legal move, or return None."""
    try:
        parts = fen.split()
        position = parse_fen(fen)
        move = uci_to_move(uci)
        if move not in generate_legal_moves(position):
            return None
        from_row, from_col, to_row, to_col = move
        board = [row[:] for row in position.board]
        board[to_row][to_col] = board[from_row][from_col]
        board[from_row][from_col] = None
        return board_to_fen(board, opposite(position.turn), parts[2:])
    except (ValueError, IndexError, AttributeError):
        return None


def is_checkmate(fen: str) -> bool:
    position = parse_fen(fen)
    return position_in_check(position) and not generate_legal_moves(position)


def is_stalemate(fen: str) -> bool:
    position = parse_fen(fen)
    return not position_in_check(position) and not generate_legal_moves(position)
