import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTING_FEN,
  applyMove,
  parseFen,
  parseUciMove,
  toFen,
  uciToSquare,
} from './fen';

describe('parseFen', () => {
  it('解析标准开局并规范序列化', () => {
    const pos = parseFen(STARTING_FEN);
    assert.equal(pos.turn, 'w');
    assert.equal(pos.board.length, 10);
    assert.ok(pos.board.every(row => row.length === 9));
    assert.equal(toFen(pos), STARTING_FEN);
  });

  it('处理包围/重复空白及两字段局面简写', () => {
    const spacious = ` \t${STARTING_FEN.replaceAll(' ', '  ')}\n`;
    assert.equal(toFen(parseFen(spacious)), STARTING_FEN);
    assert.equal(parseFen(`${STARTING_FEN.split(' ')[0]} b`).turn, 'b');
  });

  it('拒绝空白、错误维度、非法字符和非法行棋方', () => {
    const board = STARTING_FEN.split(' ')[0];
    const invalid = [
      '',
      '   ',
      '9/9/9/9/9/9/9/9/9 w - - 0 1',
      '9/9/9/9/9/9/9/9/9/9/9 w - - 0 1',
      `8/${board.split('/').slice(1).join('/')} w - - 0 1`,
      `rnbakabnx/${board.split('/').slice(1).join('/')} w - - 0 1`,
      `${board} x - - 0 1`,
      board,
      `${board} w - - 0`,
      `${board} w x - 0 1`,
      `${board} w - - x 1`,
      `${board} w - - 0 1 extra`,
    ];
    for (const fen of invalid) {
      assert.throws(() => parseFen(fen), Error, fen);
    }
  });
});

describe('UCI and applyMove', () => {
  it('严格解析四角坐标', () => {
    assert.deepEqual(parseUciMove('a0i9'), {
      from: { row: 9, col: 0 },
      to: { row: 0, col: 8 },
    });
    for (const move of ['', 'a0', 'a0a', 'A0a1', 'j0a0', 'a0a10', 'a0a1 ', 'a0a1\n']) {
      assert.throws(() => parseUciMove(move), Error, move);
    }
  });

  it('正常走子不修改原局面', () => {
    const pos = parseFen(STARTING_FEN);
    const next = applyMove(pos, uciToSquare('h2'), uciToSquare('e2'));
    assert.equal(pos.board[7][7], 'C');
    assert.equal(next.board[7][7], null);
    assert.equal(next.board[7][4], 'C');
    assert.equal(next.turn, 'b');
  });

  it('原地、空源格和越界走子抛错且原棋盘不变', () => {
    const pos = parseFen(STARTING_FEN);
    const before = toFen(pos);
    assert.throws(() => applyMove(pos, uciToSquare('h2'), uciToSquare('h2')), /起点与终点/);
    assert.throws(() => applyMove(pos, uciToSquare('a1'), uciToSquare('a2')), /没有棋子/);
    assert.throws(() => applyMove(pos, { row: 9, col: 0 }, { row: 10, col: 0 }), /边界/);
    assert.equal(toFen(pos), before);
  });
});
