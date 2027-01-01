import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type Board,
  type PieceChar,
  type Side,
  STARTING_FEN,
  toFen,
  uciToSquare,
} from './fen';
import { uciToChineseNotation } from './notation';

function fenWith(pieces: Record<string, PieceChar>, turn: Side = 'w'): string {
  const board: Board = Array.from({ length: 10 }, () => Array(9).fill(null));
  for (const [square, piece] of Object.entries(pieces)) {
    const { row, col } = uciToSquare(square);
    board[row][col] = piece;
  }
  return toFen({ board, turn });
}

describe('Chinese notation', () => {
  it('保留普通棋子的红黑路数与动作', () => {
    assert.equal(uciToChineseNotation('h2e2', STARTING_FEN), '炮二平五');
    const black = fenWith({ h7: 'c' }, 'b');
    assert.equal(uciToChineseNotation('h7e7', black), '炮8平5');
  });

  it('同路两个同种棋子按各自行进方向分前后', () => {
    const redRooks = fenWith({ a0: 'R', a4: 'R' });
    assert.equal(uciToChineseNotation('a4b4', redRooks), '前车平八');
    assert.equal(uciToChineseNotation('a0b0', redRooks), '后车平八');

    const blackRooks = fenWith({ a5: 'r', a9: 'r' }, 'b');
    assert.equal(uciToChineseNotation('a5b5', blackRooks), '前车平2');
    assert.equal(uciToChineseNotation('a9b9', blackRooks), '后车平2');

    const redCannons = fenWith({ h2: 'C', h7: 'C' });
    assert.equal(uciToChineseNotation('h7e7', redCannons), '前炮平五');
    assert.equal(uciToChineseNotation('h2e2', redCannons), '后炮平五');
  });

  it('同路两兵用前后，三兵用前中后', () => {
    const two = fenWith({ e4: 'P', e3: 'P' });
    assert.equal(uciToChineseNotation('e4d4', two), '前兵平六');
    assert.equal(uciToChineseNotation('e3d3', two), '后兵平六');

    const three = fenWith({ e5: 'P', e4: 'P', e3: 'P' });
    assert.equal(uciToChineseNotation('e5d5', three), '前兵平六');
    assert.equal(uciToChineseNotation('e4d4', three), '中兵平六');
    assert.equal(uciToChineseNotation('e3d3', three), '后兵平六');
    assert.equal(uciToChineseNotation('e3e4', three), '后兵进一');
  });

  it('同路四五个兵卒从前到后用中文序号', () => {
    const four = fenWith({ e6: 'P', e5: 'P', e4: 'P', e3: 'P' });
    assert.equal(uciToChineseNotation('e6d6', four), '一兵平六');
    assert.equal(uciToChineseNotation('e5d5', four), '二兵平六');
    assert.equal(uciToChineseNotation('e4d4', four), '三兵平六');
    assert.equal(uciToChineseNotation('e3d3', four), '四兵平六');

    const fiveBlack = fenWith({ e8: 'p', e7: 'p', e6: 'p', e5: 'p', e4: 'p' }, 'b');
    assert.equal(uciToChineseNotation('e4d4', fiveBlack), '一卒平4');
    assert.equal(uciToChineseNotation('e6d6', fiveBlack), '三卒平4');
    assert.equal(uciToChineseNotation('e8d8', fiveBlack), '五卒平4');
  });

  it('两路均有多个兵时按己方右到左、再前到后编号', () => {
    const fen = fenWith({ e5: 'P', e4: 'P', c5: 'P', c4: 'P' });
    assert.equal(uciToChineseNotation('e5d5', fen), '一兵平六');
    assert.equal(uciToChineseNotation('e4d4', fen), '二兵平六');
    assert.equal(uciToChineseNotation('c5b5', fen), '三兵平八');
    assert.equal(uciToChineseNotation('c4b4', fen), '四兵平八');
  });

  it('非法 UCI 或 FEN 防御性返回原文', () => {
    assert.equal(uciToChineseNotation('(none)', STARTING_FEN), '(none)');
    assert.equal(uciToChineseNotation('a0j0', STARTING_FEN), 'a0j0');
    assert.equal(uciToChineseNotation('h2e2', '9 w'), 'h2e2');
  });
});
