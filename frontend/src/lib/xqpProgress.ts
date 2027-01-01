/**
 * 棋谱库「按书连续学习」的本地进度。
 * 每局记录学到第几步 / 是否学完 / 时间，并记住最近学习的一局，
 * 使学习沿书的顺序连续推进，而不是孤立的单局浏览。
 * 仅存浏览器本地（localStorage），与主对局存档互不影响。
 */

export interface GameProgress {
  /** 最近学到的步数（-1 = 起始局面） */
  index: number;
  /** 是否已学到最后一手 */
  done: boolean;
  /** 最近学习时间戳 */
  at: number;
}

export interface XqpProgress {
  games: Record<string, GameProgress>;
  /** 最近学习的一局（book.id） */
  lastId?: string;
  /** 最近学习的"书"的分类路径（用于按整本书顺序恢复学习） */
  lastPath?: string[];
}

export const XQP_PROGRESS_KEY = 'xiangqi-claw-xqp-progress';

export function emptyProgress(): XqpProgress {
  return { games: {} };
}

export function loadProgress(): XqpProgress {
  try {
    const raw = localStorage.getItem(XQP_PROGRESS_KEY);
    if (!raw) return emptyProgress();
    const p = JSON.parse(raw) as Partial<XqpProgress>;
    if (p && typeof p.games === 'object' && p.games !== null) {
      return {
        games: p.games,
        lastId: typeof p.lastId === 'string' ? p.lastId : undefined,
        lastPath: Array.isArray(p.lastPath) ? p.lastPath.filter((x) => typeof x === 'string') : undefined,
      };
    }
    return emptyProgress();
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: XqpProgress): void {
  try {
    localStorage.setItem(XQP_PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // 存储不可用时仅保持本次会话
  }
}

/** 记录某局学到 index 步；走到最后一手即标记学完（学完状态只增不减）。 */
export function recordMove(
  p: XqpProgress,
  id: string,
  index: number,
  moveCount: number,
  at: number = Date.now(),
): XqpProgress {
  const prev = p.games[id];
  const done = (prev?.done ?? false) || (moveCount > 0 && index >= moveCount - 1);
  return {
    ...p,
    lastId: id,
    games: { ...p.games, [id]: { index, done, at } },
  };
}

/** 重开某局时恢复到的步数（夹取到合法范围；无记录回到起始）。 */
export function resumeIndex(p: XqpProgress, id: string, moveCount: number): number {
  const g = p.games[id];
  if (!g || !Number.isInteger(g.index)) return -1;
  return Math.max(-1, Math.min(moveCount - 1, g.index));
}

export function isDone(p: XqpProgress, id?: string): boolean {
  return !!id && !!p.games[id]?.done;
}

export function doneCount(books: { id?: string }[], p: XqpProgress): number {
  return books.reduce((n, b) => n + (isDone(p, b.id) ? 1 : 0), 0);
}

/** 进入一本书时选哪局开始：优先最近学的那局（若在本本书内），否则第一局未学完的，否则首局。 */
export function pickResumeBook<T extends { id?: string }>(books: T[], p: XqpProgress): T | null {
  if (books.length === 0) return null;
  if (p.lastId) {
    const last = books.find((b) => b.id === p.lastId);
    if (last) return last;
  }
  return books.find((b) => !isDone(p, b.id)) ?? books[0];
}

/** 从标题提取真实书序编号（「第N局」或末尾编号）；无编号返回 null。 */
export function bookSeq(title: string): number | null {
  const m = title.match(/第(\d+)局/) || title.match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

/**
 * 按真实书序（书里的局号/编号）稳定排序，而非子力分类的数组顺序。
 * 无编号的棋谱保持原有相对顺序、排在有编号者之后。
 */
export function orderByBookSeq<T extends { title: string }>(books: T[]): T[] {
  return books
    .map((b, i) => ({ b, i, seq: bookSeq(b.title) }))
    .sort((a, z) => {
      if (a.seq == null && z.seq == null) return a.i - z.i;
      if (a.seq == null) return 1;
      if (z.seq == null) return -1;
      return a.seq - z.seq || a.i - z.i;
    })
    .map((x) => x.b);
}
