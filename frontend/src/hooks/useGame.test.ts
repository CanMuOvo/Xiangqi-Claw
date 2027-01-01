import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { STARTING_FEN, parseFen, parseUciMove, toFen } from '../lib/fen';
import {
  getGameResult,
  replayMoves,
  wouldBeFifthLongCheck,
} from './useGame';

const REPETITION_FEN = '4k4/9/9/9/9/9/9/9/9/R2K5 w - - 0 1';
const REPETITION_MOVES = [
  'a0b0', 'e9f9', 'b0a0', 'f9e9',
  'a0b0', 'e9f9', 'b0a0', 'f9e9',
];
const CHECK_FEN = '4k4/9/9/9/R8/9/9/9/9/3K5 w - - 0 1';
const FOUR_CHECKS = [
  'a5e5', 'e9f9',
  'e5f5', 'f9e9',
  'f5e5', 'e9f9',
  'e5f5', 'f9e9',
];

describe('replayMoves', () => {
  it('完整重放合法棋谱', () => {
    const { position, history } = replayMoves(STARTING_FEN, ['h2e2', 'b9c7']);
    assert.equal(history.length, 2);
    assert.equal(history[0].uci, 'h2e2');
    assert.equal(position.turn, 'w');
    assert.equal(parseFen(history[1].fen).board[2][2], 'n');
  });

  it('后续非法或畸形走法使整份重放失败', () => {
    assert.throws(() => replayMoves(STARTING_FEN, ['h2e2', 'h2e2']), /第 2 手/);
    assert.throws(() => replayMoves(STARTING_FEN, ['h2e2', 'bad']), /UCI/);
  });
});

describe('game results', () => {
  it('将死和困毙返回结构化胜方并保留 gameOver 字符串', () => {
    const mate = parseFen('4k4/4R4/9/9/9/9/9/9/9/3RKR3 b - - 0 1');
    assert.deepEqual(getGameResult(toFen(mate), [], mate), {
      type: 'checkmate', winner: 'w', gameOver: '红方胜',
    });

    const stalemate = parseFen('4k4/4B4/9/9/9/9/9/9/9/3RKR3 b - - 0 1');
    assert.deepEqual(getGameResult(toFen(stalemate), [], stalemate), {
      type: 'stalemate', winner: 'w', gameOver: '红方胜',
    });
  });

  it('三次重复包含 baseFen，且只统计当前活动分支', () => {
    const { history } = replayMoves(REPETITION_FEN, REPETITION_MOVES);
    const second = parseFen(history[3].fen);
    assert.equal(getGameResult(REPETITION_FEN, history.slice(0, 4), second), null);

    const third = parseFen(history[7].fen);
    assert.deepEqual(getGameResult(REPETITION_FEN, history, third), {
      type: 'repetition', winner: null, gameOver: '和棋',
    });

    // 回到第二次后另起分支时，废弃的未来不计入新分支。
    const branch = replayMoves(REPETITION_FEN, [...REPETITION_MOVES.slice(0, 4), 'a0a1']);
    assert.equal(getGameResult(REPETITION_FEN, branch.history, branch.position), null);
  });
});

describe('consecutive checks', () => {
  it('同一将军方跨自己的回合累计，第 5 次禁走', () => {
    const afterThree = replayMoves(CHECK_FEN, FOUR_CHECKS.slice(0, 6));
    const fourth = parseUciMove('e5f5');
    assert.equal(
      wouldBeFifthLongCheck(afterThree.position, afterThree.history, fourth.from, fourth.to),
      false,
    );

    const afterFour = replayMoves(CHECK_FEN, FOUR_CHECKS);
    const fifth = parseUciMove('f5e5');
    assert.equal(
      wouldBeFifthLongCheck(afterFour.position, afterFour.history, fifth.from, fifth.to),
      true,
    );
  });

  it('既成连将棋谱仍可完整重放', () => {
    const replayedFifth = replayMoves(CHECK_FEN, [...FOUR_CHECKS, 'f5e5']);
    assert.equal(replayedFifth.history.length, 9);
  });
});
