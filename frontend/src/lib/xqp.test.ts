import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { replayMoves } from '../hooks/useGame';
import { isCheckmate, isStalemate } from './xiangqi';

interface Book {
  title: string;
  result: string;
  fen: string;
  moves: string[];
  source?: string;
  note?: string;
  difficulty?: string;
}
interface Category {
  name: string;
  subs?: Category[];
  books?: Book[];
}
interface XqpData {
  version: number;
  categories: Category[];
}

const data: XqpData = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../public/data/xqp.json', import.meta.url)), 'utf8'),
);

const books: { path: string[]; book: Book }[] = [];
function walk(c: Category, path: string[]) {
  const p = [...path, c.name];
  for (const b of c.books ?? []) books.push({ path: p, book: b });
  for (const s of c.subs ?? []) walk(s, p);
}
for (const c of data.categories) walk(c, []);

describe('棋谱库数据闸门', () => {
  it('库非空', () => {
    assert.ok(books.length > 0, '棋谱库为空');
  });

  it('每一局都能被前端完整重放（无非法着法/局面）', () => {
    const failures: string[] = [];
    for (const { path, book } of books) {
      try {
        replayMoves(book.fen, book.moves);
      } catch (e) {
        failures.push(`${path.join('/')} :: ${book.title} :: ${(e as Error).message}`);
      }
    }
    assert.deepEqual(failures, [], `${failures.length} 局无法载入`);
  });

  it('杀法中判定胜负的棋谱必须以将死或困毙结束', () => {
    const failures: string[] = [];
    for (const { path, book } of books) {
      if (path[0] !== '杀法') continue;
      if (book.result !== '1-0' && book.result !== '0-1') continue;
      const { position } = replayMoves(book.fen, book.moves);
      if (!isCheckmate(position) && !isStalemate(position)) {
        failures.push(`${book.title} (${book.result}) 未到达终局`);
      }
    }
    assert.deepEqual(failures, []);
  });

  it('同一叶子分类内标题不重复（可区分）', () => {
    const dups: string[] = [];
    const checkLeaf = (c: Category, path: string[]) => {
      const p = [...path, c.name];
      const bs = c.books ?? [];
      if (bs.length) {
        const seen = new Set<string>();
        for (const b of bs) {
          if (seen.has(b.title)) dups.push(`${p.join('/')} :: ${b.title}`);
          seen.add(b.title);
        }
      }
      for (const s of c.subs ?? []) checkLeaf(s, p);
    };
    for (const c of data.categories) checkLeaf(c, []);
    assert.deepEqual(dups, []);
  });

  it('分类名不再携带与实际不符的「共N局」虚标', () => {
    const bad: string[] = [];
    const check = (c: Category) => {
      if (/（共\d+局）/.test(c.name)) bad.push(c.name);
      for (const s of c.subs ?? []) check(s);
    };
    for (const c of data.categories) check(c);
    assert.deepEqual(bad, []);
  });
});
