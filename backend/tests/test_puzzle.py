from __future__ import annotations

import asyncio
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.models.schemas import STARTING_FEN
from backend.services import puzzle as puzzle_service


class PuzzleTest(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory(dir=str(Path(__file__).parent))
        self.db_path = str(Path(self.temp_dir.name) / "puzzles.db")
        self.path_patch = patch.object(puzzle_service, "DB_PATH", self.db_path)
        self.path_patch.start()

    def tearDown(self):
        self.path_patch.stop()
        self.temp_dir.cleanup()

    def rows(self):
        with sqlite3.connect(self.db_path) as db:
            return db.execute(
                "SELECT id, fen, solution, difficulty, theme, description FROM puzzles ORDER BY id"
            ).fetchall()

    def test_empty_database_seeds_only_validated_puzzles(self):
        asyncio.run(puzzle_service.init_db())
        rows = self.rows()
        self.assertEqual(len(puzzle_service.SEED_PUZZLES), len(rows))
        for row in rows:
            with self.subTest(puzzle_id=row[0]):
                self.assertTrue(puzzle_service.validate_puzzle(row[1], row[2], row[4], row[5]))

    def test_nonempty_legacy_database_is_migrated_and_valid_custom_row_kept(self):
        asyncio.run(puzzle_service.init_db())
        with sqlite3.connect(self.db_path) as db:
            for index, (fen, solution) in enumerate(puzzle_service.LEGACY_SEED_KEYS, 1):
                db.execute(
                    "UPDATE puzzles SET fen = ?, solution = ?, theme = 'checkmate', description = '旧题' WHERE id = ?",
                    (fen, solution, index),
                )
            db.execute(
                "INSERT INTO puzzles (fen, solution, difficulty, theme, description) VALUES (?, ?, ?, ?, ?)",
                (STARTING_FEN, "h2e2", "easy", "opening", "自定义有效题"),
            )
            db.execute(
                "INSERT INTO puzzles (fen, solution, difficulty, theme, description) VALUES (?, ?, ?, ?, ?)",
                (STARTING_FEN, "a0a9", "hard", "opening", "自定义无效题"),
            )
            db.commit()

        asyncio.run(puzzle_service.init_db())
        rows = self.rows()
        self.assertEqual(12, len(rows))
        for row in rows:
            with self.subTest(puzzle_id=row[0]):
                self.assertTrue(puzzle_service.validate_puzzle(row[1], row[2], row[4], row[5]))

        custom = next(row for row in rows if row[0] == 11)
        self.assertEqual("自定义有效题", custom[5])
        self.assertEqual("h2e2", custom[2])
        replaced_unknown = next(row for row in rows if row[0] == 12)
        self.assertNotEqual("a0a9", replaced_unknown[2])

        for index, expected in enumerate(puzzle_service.SEED_PUZZLES, 1):
            row = next(row for row in rows if row[0] == index)
            self.assertEqual(expected["solution"], row[2])
            self.assertEqual(expected["description"], row[5])

    def test_invalid_elephant_square_is_rejected(self):
        self.assertFalse(puzzle_service.validate_puzzle(
            "4kb3/3Rn4/9/9/3R5/9/9/9/9/4K4 w - - 0 1",
            "d8d9", "checkmate", "双车配合，车杀底线",
        ))


if __name__ == "__main__":
    unittest.main()
