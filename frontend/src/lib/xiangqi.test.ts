import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { STARTING_FEN, applyMove, parseFen, parseUciMove } from './fen';
import {
  generateLegalMoves,
  getLegalMovesUci,
  isCheckmate,
  isInCheck,
  isLegalMove,
  isStalemate,
} from './xiangqi';

const CHECKMATE_FEN = '4k4/4R4/9/9/9/9/9/9/9/3RKR3 b - - 0 1';
const STALEMATE_FEN = '4k4/4B4/9/9/9/9/9/9/9/3RKR3 b - - 0 1';

describe('xiangqi legal moves', () => {
  it('保留标准开局的 44 个合法走法', () => {
    const moves = getLegalMovesUci(parseFen(STARTING_FEN));
    assert.equal(moves.length, 44);
    assert.ok(moves.includes('h2e2'));
    assert.ok(moves.includes('b0a2'));
  });

  it('将死与困毙互斥，且都是当前行棋方无路可走', () => {
    const mate = parseFen(CHECKMATE_FEN);
    assert.equal(isInCheck(mate), true);
    assert.equal(generateLegalMoves(mate).length, 0);
    assert.equal(isCheckmate(mate), true);
    assert.equal(isStalemate(mate), false);

    const stalemate = parseFen(STALEMATE_FEN);
    assert.equal(isInCheck(stalemate), false);
    assert.equal(generateLegalMoves(stalemate).length, 0);
    assert.equal(isCheckmate(stalemate), false);
    assert.equal(isStalemate(stalemate), true);
  });

  it('飞将吃将后判将死而非困毙', () => {
    const pos = parseFen('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
    const { from, to } = parseUciMove('e0e9');
    assert.equal(isLegalMove(pos, from, to), true);
    const next = applyMove(pos, from, to);
    assert.equal(next.turn, 'b');
    assert.equal(isCheckmate(next), true);
    assert.equal(isStalemate(next), false);
  });

  it('其他棋子吃将也使用相同终局语义', () => {
    const pos = parseFen('k8/9/9/9/9/9/9/9/R8/4K4 w - - 0 1');
    const { from, to } = parseUciMove('a1a9');
    assert.equal(isLegalMove(pos, from, to), true);
    const next = applyMove(pos, from, to);
    assert.equal(isCheckmate(next), true);
    assert.equal(isStalemate(next), false);
  });
});
