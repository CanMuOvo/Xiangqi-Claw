from __future__ import annotations

import asyncio
import unittest

from backend.engine.manager import EngineManager
from backend.models.schemas import STARTING_FEN


class FakeProcess:
    def __init__(self):
        self.returncode = None
        self.killed = False
        self.waited = False

    def kill(self):
        self.killed = True
        self.returncode = -9

    async def wait(self):
        self.waited = True
        return self.returncode


class ManagerTest(unittest.TestCase):
    def test_restart_kills_and_waits_before_starting_replacement(self):
        async def run():
            manager = EngineManager("unused")
            old = FakeProcess()
            replacement = FakeProcess()
            manager._proc = old

            async def fake_start():
                manager._proc = replacement

            manager.start = fake_start
            await manager._restart()
            return old, replacement, manager._proc

        old, replacement, current = asyncio.run(run())
        self.assertTrue(old.killed)
        self.assertTrue(old.waited)
        self.assertIs(replacement, current)

    def test_multipv_is_restored_when_analysis_raises(self):
        async def run():
            manager = EngineManager("unused")
            commands = []

            async def fake_send(command):
                commands.append(command)

            async def fake_flush():
                return None

            async def failed_search(depth):
                raise RuntimeError("synthetic search failure")

            manager._send = fake_send
            manager._flush_pending = fake_flush
            manager._run_search = failed_search
            with self.assertRaisesRegex(RuntimeError, "synthetic"):
                await manager._analyse_once(STARTING_FEN, 10, 3)
            return commands

        commands = asyncio.run(run())
        self.assertIn("setoption name MultiPV value 3", commands)
        self.assertEqual("setoption name MultiPV value 1", commands[-1])

    def test_multipv_is_restored_when_stream_is_closed_early(self):
        async def run():
            manager = EngineManager("unused")
            commands = []

            async def fake_send(command):
                commands.append(command)

            async def no_op():
                return None

            async def fake_lines():
                yield "info depth 3 score cp 20 multipv 2 pv h2e2"

            manager._send = fake_send
            manager._ensure_alive = no_op
            manager._flush_pending = no_op
            manager._read_lines = fake_lines
            stream = manager.analyse_stream(STARTING_FEN, depth=5, multipv=2)
            await stream.__anext__()
            await stream.aclose()
            return commands

        commands = asyncio.run(run())
        self.assertIn("setoption name MultiPV value 2", commands)
        self.assertEqual("setoption name MultiPV value 1", commands[-1])


if __name__ == "__main__":
    unittest.main()
