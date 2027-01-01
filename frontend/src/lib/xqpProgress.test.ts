import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  type XqpProgress,
  emptyProgress,
  recordMove,
  resumeIndex,
  isDone,
  doneCount,
  pickResumeBook,
  bookSeq,
  orderByBookSeq,
} from './xqpProgress';

describe('recordMove', () => {
  it('记录步数并设为最近学习局', () => {
    const p = recordMove(emptyProgress(), 'a', 3, 10, 100);
    assert.equal(p.games.a.index, 3);
    assert.equal(p.games.a.done, false);
    assert.equal(p.lastId, 'a');
  });

  it('走到最后一手标记学完', () => {
    const p = recordMove(emptyProgress(), 'a', 9, 10, 100);
    assert.equal(p.games.a.done, true);
  });

  it('学完状态只增不减（回看不会取消已学完）', () => {
    let p = recordMove(emptyProgress(), 'a', 9, 10, 100);
    p = recordMove(p, 'a', 2, 10, 200);
    assert.equal(p.games.a.done, true);
    assert.equal(p.games.a.index, 2);
  });

  it('空着法棋谱不会误判学完', () => {
    const p = recordMove(emptyProgress(), 'a', -1, 0, 100);
    assert.equal(p.games.a.done, false);
  });
});

describe('resumeIndex', () => {
  it('无记录回到起始', () => {
    assert.equal(resumeIndex(emptyProgress(), 'a', 10), -1);
  });

  it('恢复到记录的步数', () => {
    const p = recordMove(emptyProgress(), 'a', 4, 10, 100);
    assert.equal(resumeIndex(p, 'a', 10), 4);
  });

  it('夹取到合法范围', () => {
    const p: XqpProgress = { games: { a: { index: 99, done: true, at: 0 } } };
    assert.equal(resumeIndex(p, 'a', 10), 9);
    const neg: XqpProgress = { games: { a: { index: -5, done: false, at: 0 } } };
    assert.equal(resumeIndex(neg, 'a', 10), -1);
  });
});

describe('isDone / doneCount', () => {
  it('统计已学完局数', () => {
    let p = recordMove(emptyProgress(), 'a', 9, 10, 100);
    p = recordMove(p, 'b', 3, 10, 100);
    assert.equal(isDone(p, 'a'), true);
    assert.equal(isDone(p, 'b'), false);
    assert.equal(isDone(p, undefined), false);
    assert.equal(doneCount([{ id: 'a' }, { id: 'b' }, { id: 'c' }], p), 1);
  });
});

describe('pickResumeBook', () => {
  const books = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('空书返回 null', () => {
    assert.equal(pickResumeBook([], emptyProgress()), null);
  });

  it('无进度时从首局开始', () => {
    assert.equal(pickResumeBook(books, emptyProgress())?.id, 'a');
  });

  it('优先回到本书内最近学的那局', () => {
    const p = recordMove(emptyProgress(), 'b', 2, 10, 100);
    assert.equal(pickResumeBook(books, p)?.id, 'b');
  });

  it('最近局不在本书时，选第一局未学完的', () => {
    let p = recordMove(emptyProgress(), 'a', 9, 10, 100); // a 学完
    p = recordMove(p, 'z', 1, 10, 100); // 最近局 z 不在本书
    assert.equal(pickResumeBook(books, p)?.id, 'b');
  });

  it('全部学完且最近局在本书时，回到最近学的那局', () => {
    let p = emptyProgress();
    for (const id of ['a', 'b', 'c']) p = recordMove(p, id, 9, 10, 100);
    assert.equal(pickResumeBook(books, p)?.id, 'c');
  });

  it('全部学完且最近局不在本书时，回到首局', () => {
    let p = emptyProgress();
    for (const id of ['a', 'b', 'c']) p = recordMove(p, id, 9, 10, 100);
    p = recordMove(p, 'z', 9, 10, 100);
    assert.equal(pickResumeBook(books, p)?.id, 'a');
  });
});

describe('bookSeq / orderByBookSeq（真实书序）', () => {
  it('提取「第N局」与末尾编号', () => {
    assert.equal(bookSeq('第10局 双兵难胜单士象'), 10);
    assert.equal(bookSeq('第001局 气吞关右'), 1);
    assert.equal(bookSeq('运子战术·001'), 1);
    assert.equal(bookSeq('中炮对屏风马（一）'), null);
    assert.equal(bookSeq('七星聚会'), null);
  });

  it('按局号重排（残局由 topical 数组序还原为书序）', () => {
    const books = [{ title: '第120局 双炮难胜单炮' }, { title: '第10局 双兵难胜单士象' }, { title: '第29局 一马胜单士' }];
    assert.deepEqual(orderByBookSeq(books).map((b) => bookSeq(b.title)), [10, 29, 120]);
  });

  it('无编号者保持原相对顺序并排在有编号者之后', () => {
    const books = [{ title: '丙' }, { title: '第5局 x' }, { title: '甲' }, { title: '第2局 y' }, { title: '乙' }];
    assert.deepEqual(orderByBookSeq(books).map((b) => b.title), ['第2局 y', '第5局 x', '丙', '甲', '乙']);
  });
});
