import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type ReviewMove,
  bestArrowUci,
  formatReviewScore,
  isKeyMove,
  isMateScore,
} from './review';

function makeMove(overrides: Partial<ReviewMove> = {}): ReviewMove {
  return {
    move: 'h2e2',
    fen_before: '',
    fen_after: '',
    score_cp: 0,
    best_move: 'b0c2',
    best_score_cp: 30,
    quality: 'good',
    explanation: '',
    score_loss: 30,
    side: 'w',
    ...overrides,
  };
}

describe('isKeyMove', () => {
  it('失误与漏招是关键手，其余不是', () => {
    assert.equal(isKeyMove(makeMove({ quality: 'mistake' })), true);
    assert.equal(isKeyMove(makeMove({ quality: 'blunder' })), true);
    for (const quality of ['brilliant', 'good', 'inaccuracy']) {
      assert.equal(isKeyMove(makeMove({ quality })), false);
    }
  });
});

describe('formatReviewScore', () => {
  it('普通分按兵值折算并带符号', () => {
    assert.equal(formatReviewScore(120), '+1.2');
    assert.equal(formatReviewScore(-80), '-0.8');
    assert.equal(formatReviewScore(0), '+0.0');
  });

  it('mate 投影分转成杀棋文案而非原始数字', () => {
    assert.equal(isMateScore(99990), true);
    assert.equal(isMateScore(-99990), true);
    assert.equal(isMateScore(89999), false);
    assert.equal(formatReviewScore(99997), '有强制杀棋（3 手内）');
    assert.equal(formatReviewScore(-99995), '面临强制杀棋（5 手内）');
  });
});

describe('bestArrowUci', () => {
  it('欠妥/失误/漏招且 best_move 合法时给出箭头', () => {
    for (const quality of ['inaccuracy', 'mistake', 'blunder']) {
      assert.equal(bestArrowUci(makeMove({ quality })), 'b0c2');
    }
  });

  it('好棋/妙手不画箭头', () => {
    assert.equal(bestArrowUci(makeMove({ quality: 'good' })), null);
    assert.equal(bestArrowUci(makeMove({ quality: 'brilliant' })), null);
  });

  it('终局空着法、畸形着法与实战相同的最佳着法不画箭头', () => {
    assert.equal(bestArrowUci(makeMove({ quality: 'blunder', best_move: '' })), null);
    assert.equal(bestArrowUci(makeMove({ quality: 'blunder', best_move: '(none)' })), null);
    assert.equal(bestArrowUci(makeMove({ quality: 'blunder', best_move: 'h2e2' })), null);
    assert.equal(bestArrowUci(null), null);
  });
});