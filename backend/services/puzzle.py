"""Puzzle management backed by SQLite."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

import aiosqlite

from backend.models.schemas import PuzzleOut
from backend.services.rules import apply_uci, is_checkmate, is_in_check, parse_fen

DB_PATH = os.environ.get(
    "PUZZLE_DB",
    str(Path(__file__).resolve().parent.parent / "data" / "puzzles.db"),
)

SEED_PUZZLES = [
    {
        "fen": "4k4/3Rn4/9/9/3R5/9/9/9/9/4K4 w - - 0 1",
        "solution": "d8d9",
        "difficulty": "easy",
        "theme": "checkmate",
        "description": "双车配合，车杀底线",
    },
    {
        "fen": "4k4/4r4/C8/9/9/4P4/9/9/9/4K4 w - - 0 1",
        "solution": "a7e7",
        "difficulty": "easy",
        "theme": "attack",
        "description": "炮沉二线，借架将军",
    },
    {
        "fen": "3ckc3/9/3R5/9/4P4/9/9/9/9/4K4 w - - 0 1",
        "solution": "d7e7",
        "difficulty": "easy",
        "theme": "checkmate",
        "description": "车进花心，一步绝杀",
    },
    {
        "fen": "3nkn3/1N7/9/5N3/4P4/9/9/9/9/4K4 w - - 0 1",
        "solution": "b8d7",
        "difficulty": "medium",
        "theme": "checkmate",
        "description": "双马饮泉",
    },
    {
        "fen": "3ak4/4nR3/9/9/5R3/9/9/9/9/4K4 w - - 0 1",
        "solution": "f8f9",
        "difficulty": "medium",
        "theme": "checkmate",
        "description": "双车配合，底线绝杀",
    },
    {
        "fen": "3ckc3/9/3R5/9/4P4/9/9/9/9/4K4 w - - 0 1",
        "solution": "d7e7",
        "difficulty": "easy",
        "theme": "checkmate",
        "description": "车进花心，一步将死",
    },
    {
        "fen": "2baka3/2P6/4b4/p1C5p/6p2/9/P3P3P/4B4/4A4/2BAK4 w - - 0 1",
        "solution": "c6c9",
        "difficulty": "medium",
        "theme": "attack",
        "description": "炮轰底象，入局绝杀",
    },
    {
        "fen": "2bakab2/9/4c4/p3p1p1p/9/9/P3P1P1P/3CB4/4A4/2BAK4 w - - 0 1",
        "solution": "d2d4",
        "difficulty": "medium",
        "theme": "positional",
        "description": "出炮巡河，抢占要道",
    },
    {
        "fen": "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
        "solution": "h2e2",
        "difficulty": "hard",
        "theme": "opening",
        "description": "中炮开局，炮八平五",
    },
    {
        "fen": "4k4/3Rn4/2N6/9/9/9/9/9/9/4K4 w - - 0 1",
        "solution": "d8d9",
        "difficulty": "hard",
        "theme": "checkmate",
        "description": "马保车，底线绝杀",
    },
]

# Fingerprints of the original built-in puzzles let startup migrate the existing
# database in place, even when it is non-empty. Unknown invalid rows are replaced
# by a validated built-in of the closest category; valid custom rows are kept.
LEGACY_SEED_KEYS = [
    ("3aka3/9/4b4/9/9/3R5/9/4B4/4A4/2BAK4 w - - 0 1", "d4d9"),
    ("2baka3/9/4b4/2p1C1p1p/9/2P6/4P1P1P/4C4/4A4/2BAK2R1 w - - 0 1", "e6e9"),
    ("4ka3/4a4/4b4/9/9/9/4n4/2n1B4/4A4/3AK3R w - - 0 1", "i0i9"),
    ("3k1a3/9/4ba3/9/4N4/3N5/9/4B4/4A4/2BAK4 w - - 0 1", "d4e6"),
    ("2b1ka3/4a4/4b4/4C4/9/9/9/4B4/4A4/2BAK3R w - - 0 1", "e6e9"),
    ("4ka3/4a4/4b4/9/2b6/6R2/9/4B4/4A4/3AK4 w - - 0 1", "g4g9"),
    ("2baka3/9/4b4/p1C5p/6p2/9/P3P3P/4B4/4A4/2BAK4 w - - 0 1", "c6c9"),
    ("2bakab2/9/4c4/p3p1p1p/9/9/P3P1P1P/3CB4/4A4/2BAK4 w - - 0 1", "d2e4"),
    ("1rbakab1r/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/1RBAKAB1R w - - 0 1", "b0b4"),
    ("3aka3/9/9/9/2b1R4/9/4r4/4B4/4A4/2BAK4 w - - 0 1", "e5e9"),
    ("4kb3/3Rn4/9/9/3R5/9/9/9/9/4K4 w - - 0 1", "d8d9"),
    ("3bkb3/9/3R5/9/4P4/9/9/9/9/4K4 w - - 0 1", "d7e7"),
    ("3bk4/4nR3/9/9/5R3/9/9/9/9/4K4 w - - 0 1", "f8f9"),
    ("2baka3/2P1b4/9/p1C5p/6p2/9/P3P3P/4B4/4A4/2BAK4 w - - 0 1", "c6c9"),
    ("4kb3/3Rn4/2N6/9/9/9/9/9/9/4K4 w - - 0 1", "d8d9"),
]
LEGACY_SEED_TARGETS = [*range(len(SEED_PUZZLES)), 0, 2, 4, 6, 9]


ELEPHANT_POINTS = {
    "B": {(9, 2), (9, 6), (7, 0), (7, 4), (7, 8), (5, 2), (5, 6)},
    "b": {(0, 2), (0, 6), (2, 0), (2, 4), (2, 8), (4, 2), (4, 6)},
}
ADVISOR_POINTS = {
    "A": {(9, 3), (9, 5), (8, 4), (7, 3), (7, 5)},
    "a": {(0, 3), (0, 5), (1, 4), (2, 3), (2, 5)},
}


def _solution_moves(solution) -> list[str]:
    if isinstance(solution, str):
        return [move.strip() for move in solution.split(",") if move.strip()]
    return list(solution)


def validate_puzzle(fen: str, solution, theme: str = "", description: str = "") -> bool:
    """Check every move, both kings, and the promised mate/check outcome."""
    try:
        position = parse_fen(fen)
        flattened = [piece for row in position.board for piece in row]
        if flattened.count("K") != 1 or flattened.count("k") != 1:
            return False
        for row_index, row in enumerate(position.board):
            for col_index, piece in enumerate(row):
                if piece in ELEPHANT_POINTS and (row_index, col_index) not in ELEPHANT_POINTS[piece]:
                    return False
                if piece in ADVISOR_POINTS and (row_index, col_index) not in ADVISOR_POINTS[piece]:
                    return False
        moves = _solution_moves(solution)
        if not moves:
            return False
        current = fen
        for move in moves:
            new_fen = apply_uci(current, move)
            if not new_fen:
                return False
            current = new_fen
        if theme == "checkmate" and not is_checkmate(current):
            return False
        if "将军" in description and not is_in_check(current):
            return False
        return True
    except (TypeError, ValueError, IndexError):
        return False


def _validate_seeds() -> None:
    for puzzle in SEED_PUZZLES:
        if not validate_puzzle(
            puzzle["fen"], puzzle["solution"], puzzle["theme"], puzzle["description"]
        ):
            raise RuntimeError(f"内置题库答案校验失败：{puzzle['description']}")


def _replacement_for(row, legacy_index: dict) -> dict:
    key = (row[1], row[2])
    if key in legacy_index:
        return SEED_PUZZLES[legacy_index[key]]
    candidates = [
        puzzle for puzzle in SEED_PUZZLES
        if puzzle["difficulty"] == row[3] and puzzle["theme"] == row[4]
    ]
    if not candidates:
        candidates = [puzzle for puzzle in SEED_PUZZLES if puzzle["difficulty"] == row[3]]
    return candidates[0] if candidates else SEED_PUZZLES[0]


async def init_db() -> None:
    """Create/seed the table and migrate invalid answers on every startup."""
    _validate_seeds()
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("""
            CREATE TABLE IF NOT EXISTS puzzles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                fen TEXT NOT NULL,
                solution TEXT NOT NULL,
                difficulty TEXT NOT NULL DEFAULT 'medium',
                theme TEXT NOT NULL DEFAULT 'checkmate',
                description TEXT NOT NULL DEFAULT ''
            )
        """)
        cursor = await db.execute("SELECT COUNT(*) FROM puzzles")
        row = await cursor.fetchone()
        if row[0] == 0:
            for puzzle in SEED_PUZZLES:
                await db.execute(
                    "INSERT INTO puzzles (fen, solution, difficulty, theme, description) VALUES (?, ?, ?, ?, ?)",
                    (puzzle["fen"], puzzle["solution"], puzzle["difficulty"], puzzle["theme"], puzzle["description"]),
                )

        legacy_index = {key: target for key, target in zip(LEGACY_SEED_KEYS, LEGACY_SEED_TARGETS)}
        cursor = await db.execute(
            "SELECT id, fen, solution, difficulty, theme, description FROM puzzles ORDER BY id"
        )
        rows = await cursor.fetchall()
        for row in rows:
            if validate_puzzle(row[1], row[2], row[4], row[5]):
                continue
            replacement = _replacement_for(row, legacy_index)
            await db.execute(
                "UPDATE puzzles SET fen = ?, solution = ?, difficulty = ?, theme = ?, description = ? WHERE id = ?",
                (
                    replacement["fen"], replacement["solution"], replacement["difficulty"],
                    replacement["theme"], replacement["description"], row[0],
                ),
            )
        await db.commit()


def _row_to_puzzle(row) -> PuzzleOut:
    return PuzzleOut(
        id=row[0], fen=row[1], solution=_solution_moves(row[2]),
        difficulty=row[3], theme=row[4], description=row[5],
    )


async def get_random_puzzle(difficulty: Optional[str] = None) -> Optional[PuzzleOut]:
    async with aiosqlite.connect(DB_PATH) as db:
        if difficulty:
            cursor = await db.execute(
                "SELECT id, fen, solution, difficulty, theme, description FROM puzzles WHERE difficulty = ? ORDER BY RANDOM() LIMIT 1",
                (difficulty,),
            )
        else:
            cursor = await db.execute(
                "SELECT id, fen, solution, difficulty, theme, description FROM puzzles ORDER BY RANDOM() LIMIT 1"
            )
        row = await cursor.fetchone()
        return _row_to_puzzle(row) if row else None


async def get_puzzle_by_id(puzzle_id: int) -> Optional[PuzzleOut]:
    async with aiosqlite.connect(DB_PATH) as db:
        cursor = await db.execute(
            "SELECT id, fen, solution, difficulty, theme, description FROM puzzles WHERE id = ?",
            (puzzle_id,),
        )
        row = await cursor.fetchone()
        return _row_to_puzzle(row) if row else None
