import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMoveQuality } from './moveCheck';

describe('evaluateMoveQuality', () => {
  it('走出引擎首选直接判「最佳」，不显示分差', () => {
    const res = evaluateMoveQuality({
      playedUci: 'b2e2',
      bestMove: 'b2e2',
      bestScore: 33,
    });
    assert.equal(res?.kind, 'best');
    assert.equal(res?.tier, 'best');
    assert.equal(res?.loss, 0);
    assert.match(res!.text, /最佳/);
    assert.doesNotMatch(res!.text, /差/);
  });

  it('一步成终局（绝杀/困毙）判制胜手，无需走后评分', () => {
    const res = evaluateMoveQuality({
      playedUci: 'c6c9',
      bestScore: 99999,
      afterTerminal: '绝杀',
    });
    assert.equal(res?.kind, 'best');
    assert.equal(res?.tier, 'best');
    assert.match(res!.text, /绝杀/);
  });

  it('走后对方已被强制杀棋，判「走出强制杀棋」', () => {
    const res = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'h2e2',
      bestScore: 20,
      afterScore: -99990,
    });
    assert.equal(res?.kind, 'best');
    assert.equal(res?.tier, 'best');
    assert.match(res!.text, /绝杀/);
  });

  it('自身已被强制杀棋时不显示几万分差，最佳应对单独提示', () => {
    const best = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'a1a2',
      bestScore: -99990,
      afterScore: 99990,
    });
    assert.equal(best?.kind, 'best');
    assert.match(best!.text, /最佳应对/);

    const other = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'a1a3',
      bestScore: -99990,
      afterScore: 99990,
    });
    assert.equal(other?.kind, 'mistake');
    assert.doesNotMatch(other!.text, /\d{4,}/);
    assert.match(other!.text, /杀棋/);
  });

  it('错失强制杀棋单独提示，不显示巨大数字', () => {
    const res = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 99997,
      afterScore: -400,
      bestMoveCn: '炮二平五',
    });
    assert.equal(res?.kind, 'mistake');
    assert.match(res!.text, /错失绝杀/);
    assert.match(res!.text, /炮二平五/);
    assert.doesNotMatch(res!.text, /\d{3,}/);
  });

  it('走后被对方强制杀棋判漏招', () => {
    const res = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 10,
      afterScore: 99980,
    });
    assert.equal(res?.kind, 'blunder');
    assert.match(res!.text, /对方有强制杀棋/);
  });

  it('两次搜索噪声产生的负差/小微差按最佳处理，不出现分差数字', () => {
    const neg = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 20,
      afterScore: -35,
    });
    assert.equal(neg?.kind, 'best');
    assert.equal(neg?.loss, 0);
    assert.doesNotMatch(neg!.text, /-|\d/);

    const noise = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 30,
      afterScore: -20, // 噪声内 10 分差
    });
    assert.equal(noise?.kind, 'best');
    assert.equal(noise?.loss, 0);
    assert.equal(noise!.text, '最佳着法');
    assert.doesNotMatch(noise!.text, /\d/);
  });

  it('分档阈值与复盘一致：15/60/150/300', () => {
    const at = (loss: number) => evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 0,
      afterScore: loss,
    });
    assert.equal(at(0)?.kind, 'best');
    assert.equal(at(15)?.kind, 'best');
    assert.equal(at(16)?.kind, 'good');
    assert.equal(at(60)?.kind, 'good');
    assert.equal(at(61)?.kind, 'inaccuracy');
    assert.equal(at(150)?.kind, 'inaccuracy');
    assert.equal(at(151)?.kind, 'mistake');
    assert.equal(at(300)?.kind, 'mistake');
    assert.equal(at(301)?.kind, 'blunder');
    assert.equal(at(15)?.tier, 'best');
    assert.equal(at(16)?.tier, 'good');
    assert.equal(at(61)?.tier, null);
    assert.equal(at(301)?.tier, null);
    assert.equal(at(15)?.loss, 0);
  });

  it('失误/漏招附带最佳着法中文建议', () => {
    const res = evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 30,
      afterScore: 340,
      bestMoveCn: '炮二平五',
    });
    assert.equal(res?.kind, 'blunder');
    assert.match(res!.text, /差 370 分/);
    assert.match(res!.text, /最佳：炮二平五/);
  });

  it('缺少走后评分且非终局/最佳时不出结论', () => {
    assert.equal(evaluateMoveQuality({
      playedUci: 'a1a2',
      bestMove: 'b2e2',
      bestScore: 30,
    }), null);
    assert.equal(evaluateMoveQuality({
      playedUci: 'bad',
      bestMove: 'b2e2',
      bestScore: 30,
      afterScore: 0,
    }), null);
  });
});
