import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BoardTheme } from '../../lib/boardThemes';
import { useGame } from '../../hooks/useGame';
import { useEngine } from '../../hooks/useEngine';
import { useReplayBoard } from '../../hooks/useReplayBoard';
import { Board } from '../Board';
import { MoveHistory } from '../MoveHistory';
import { AnalysisPanel } from '../AnalysisPanel';
import {
  type XqpProgress,
  loadProgress,
  saveProgress,
  recordMove,
  resumeIndex,
  isDone,
  doneCount,
  pickResumeBook,
  orderByBookSeq,
} from '../../lib/xqpProgress';
import './XqpView.css';

export interface Book {
  /** 稳定内容指纹（fen+着法），用于关联本地讲解覆盖层 */
  id?: string;
  title: string;
  result: string;
  fen: string;
  moves: string[];
  /** 出处集名（如「适情雅趣·卷一」），仅可考时提供 */
  source?: string;
  /** 一句话提示（如「11步连将杀」），由着法推导 */
  note?: string;
  /** 难度（入门/进阶/挑战），启发式标注 */
  difficulty?: string;
}

/** 原书讲解覆盖层（xqp-annotations.json，本地生成、版权内容不进 git） */
export interface BookAnnotation {
  source?: string;
  /** 局级讲解/主题 */
  comment?: string;
  /** 逐手注解，按主变着法索引对齐 */
  comments?: string[];
  red?: string;
  black?: string;
  event?: string;
}

/** 导出到主对局的棋谱：Book 结构 + 当前复盘到的步数（棋盘停在这一步） */
export interface ExportBook extends Book {
  index: number;
}

export interface Category {
  name: string;
  subs?: Category[];
  books?: Book[];
}

/** 一次"按书学习"会话：把一本书（某分类节点下的全部内容）按内容顺序摊平成连续学习序列 */
interface BookSession {
  name: string;
  path: string[];
  books: Book[];
}

/** 书目入口：一本真实棋谱书（对应一个分类节点），棋局已按书序摊平 */
interface BookDef {
  name: string;
  path: string[];
  desc: string;
  books: Book[];
  /** book=真实棋书；collection=名局合集；topic=开局等专题（非单一书籍） */
  kind: 'book' | 'collection' | 'topic';
}

const KIND_LABEL: Record<BookDef['kind'], string> = {
  book: '棋书',
  collection: '合集',
  topic: '专题',
};

interface XqpData {
  version: number;
  categories: Category[];
}

const RESULT_CN: Record<string, string> = {
  '1-0': '红胜',
  '0-1': '黑胜',
  '1/2-1/2': '和棋',
  '*': '未完',
};

interface Props {
  onClose: () => void;
  theme: BoardTheme;
  /** 把当前局面与整份棋谱走法送到主对局继续下棋（会替换主对局） */
  onExportToGame?: (book: ExportBook) => void;
}

export default function XqpView({ onClose, theme, onExportToGame }: Props) {
  const [data, setData] = useState<XqpData | null>(null);
  const [fetchState, setFetchState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [catPath, setCatPath] = useState<Category[]>([]);
  const [book, setBook] = useState<Book | null>(null);
  const [auto, setAuto] = useState(false);
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<'browse' | 'review'>('browse');
  // 复盘模式：引擎分析开关（默认开启）
  const [analysisOn, setAnalysisOn] = useState(true);
  const [ratesOn, setRatesOn] = useState(true);
  // 原书讲解覆盖层：可选加载，缺失（未部署本地讲解）时静默降级
  const [annotations, setAnnotations] = useState<Record<string, BookAnnotation>>({});
  // 按书连续学习进度：每局学到哪步/是否学完 + 最近学习局（本地持久化）
  const [progress, setProgress] = useState<XqpProgress>(loadProgress);
  // 当前"按书学习"会话（整本书的有序序列）；上一局/下一局沿此书推进
  const [session, setSession] = useState<BookSession | null>(null);
  // 当前打开的书（书目→书内棋局列表）；null 表示在书目/分类层
  const [activeBook, setActiveBook] = useState<BookDef | null>(null);
  // 根层浏览方式：默认书目，可切换为分类浏览
  const [browseCats, setBrowseCats] = useState(false);
  // 复盘棋盘不可交互（点选/走棋返回 false）；稳定引用避免打破 Board 的 memo
  const noopMove = useCallback(() => false, []);
  const game = useGame();
  const engine = useEngine();
  // 步进/跳转导航（带滑动动画与连点拦截），与智能复盘共用
  const replay = useReplayBoard(game, book?.moves.length ?? 0);

  // 整库加载：骨架屏 → 列表；失败可见原因并可重试（不再静默吞错）
  const loadLibrary = useCallback(() => {
    setFetchState('loading');
    fetch('/data/xqp.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: XqpData) => {
        setData(d);
        setFetchState('ready');
      })
      .catch(() => setFetchState('error'));
  }, []);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  // 讲解覆盖层与主库解耦：404/失败不影响棋谱载入，只是不显示讲解
  useEffect(() => {
    fetch('/data/xqp-annotations.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.annotations) setAnnotations(d.annotations);
      })
      .catch(() => {});
  }, []);

  // 复盘分析：局面变化时延迟分析当前局面
  useEffect(() => {
    if (!book || !analysisOn) return;
    if (!engine.connected) return;
    const fen = game.currentFen();
    const t = window.setTimeout(() => {
      engine.analyse(fen);
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.currentIndex, book, analysisOn, engine.connected]);

  // 载入某局并置入一本书的学习会话：恢复到上次步数，记住所学的书与局
  const openBook = (b: Book, sess: BookSession) => {
    const target = b.id ? resumeIndex(progress, b.id, b.moves.length) : -1;
    try {
      game.loadMoves(b.moves, b.fen, target);
    } catch {
      setLoadError('棋谱包含非法局面或走法，无法载入');
      return;
    }
    setSession(sess);
    setBook(b);
    setAuto(false);
    replay.reset();
    setLoadError(null);
    setView('review');
    if (b.id) setProgress((p) => ({ ...p, lastId: b.id, lastPath: sess.path }));
  };

  // 普通点选：优先当前打开的书（整本书会话），其次已含该局的书会话，最后该局所在叶子分类
  const loadBook = (b: Book) => {
    if (!data) return;
    const sess =
      activeBook && activeBook.books.some((x) => x.id === b.id)
        ? { name: activeBook.name, path: activeBook.path, books: activeBook.books }
        : session && session.books.some((x) => x.id === b.id)
          ? session
          : sessionForBook(data.categories, b);
    if (sess) openBook(b, sess);
  };

  // 「按顺序学习本书」：把该节点下全部棋谱按内容顺序摊平，从上次/首局未学完处开始
  const startBook = (node: Category, path: string[]) => {
    const books = flattenBooks(node);
    if (books.length === 0) return;
    const b = pickResumeBook(books, progress);
    if (b) openBook(b, { name: node.name, path, books });
  };

  // 从书目入口开始学习一本书（棋局已按书序摊平）
  const startBookDef = (bd: BookDef) => {
    const b = pickResumeBook(bd.books, progress);
    if (b) openBook(b, { name: bd.name, path: bd.path, books: bd.books });
  };

  // 连续学习：复盘时随步进自动记录该局进度（学到哪步/学完），并记住最近学习局
  useEffect(() => {
    if (view !== 'review' || !book?.id) return;
    const id = book.id;
    const moveCount = book.moves.length;
    setProgress((p) => recordMove(p, id, game.currentIndex, moveCount));
  }, [view, book, game.currentIndex]);

  // 进度持久化（存储不可用时仅保持本次会话）
  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  // 自动播放
  useEffect(() => {
    if (!auto || !book) return;
    const t = window.setTimeout(() => {
      if (game.currentIndex >= book.moves.length - 1) {
        setAuto(false);
        return;
      }
      replay.step(1);
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, book, game.currentIndex]);

  // 当前节点与子层：支持任意层级（大类 → 书籍 → 子力类 → 棋谱）
  const currentNode = catPath.length > 0 ? catPath[catPath.length - 1] : null;
  const currentSubs = catPath.length === 0 ? (data?.categories ?? []) : (currentNode?.subs ?? []);
  const isLeaf =
    !!currentNode &&
    currentNode.books !== undefined &&
    (currentNode.subs?.length ?? 0) === 0;
  const currentBooks = useMemo(() => {
    if (!isLeaf || !currentNode?.books) return [];
    return currentNode.books;
  }, [isLeaf, currentNode]);

  // 全库递归索引：一次性摊平所有棋谱并带上分类路径，供全局搜索
  const allBooks = useMemo(() => {
    const out: { book: Book; path: string[] }[] = [];
    const walk = (c: Category, path: string[]) => {
      const p = [...path, c.name];
      for (const b of c.books ?? []) out.push({ book: b, path: p });
      for (const s of c.subs ?? []) walk(s, p);
    };
    for (const c of data?.categories ?? []) walk(c, []);
    return out;
  }, [data]);

  // 全局搜索：跨所有分类匹配标题/出处/提示/分类名，空查询时回退分类导航
  const query = search.trim();
  const searchResults = useMemo(() => {
    if (!query) return [];
    const q = query.toLowerCase();
    return allBooks.filter(({ book, path }) =>
      book.title.toLowerCase().includes(q) ||
      (book.source ?? '').toLowerCase().includes(q) ||
      (book.note ?? '').toLowerCase().includes(q) ||
      path.some((n) => n.toLowerCase().includes(q)),
    );
  }, [allBooks, query]);

  // 书目：真实棋谱书清单（棋局已按书序摊平），作为主入口
  const bookList = useMemo(() => (data ? getBooks(data) : []), [data]);

  // 书序上下文：当前"按书学习"会话（整本书的有序序列）与当前局位置，
  // 上一局/下一局沿整本书推进（跨越叶子小类边界），知识按书串起来。
  const bookContext = useMemo(() => {
    if (!session || !book?.id) return null;
    const index = session.books.findIndex((b) => b.id === book.id);
    if (index < 0) return null;
    return { books: session.books, index, name: session.name };
  }, [session, book]);

  // 「继续学习」入口对应的棋局（最近学习的一局）
  const lastBook = useMemo(() => {
    if (!progress.lastId) return null;
    return allBooks.find(({ book }) => book.id === progress.lastId)?.book ?? null;
  }, [progress.lastId, allBooks]);

  const gotoAdjacentBook = (dir: 1 | -1) => {
    if (!bookContext || !session) return;
    const next = bookContext.books[bookContext.index + dir];
    if (next) openBook(next, session);
  };

  // 继续学习：按最近学习的"书"恢复整本书会话，并回到上次那一局
  const continueLearning = () => {
    if (!data || !lastBook) return;
    const node = progress.lastPath ? findNodeByPath(data.categories, progress.lastPath) : null;
    const books = node ? flattenBooks(node) : null;
    const sess =
      books && node && books.some((x) => x.id === lastBook.id)
        ? { name: node.name, path: progress.lastPath!, books }
        : sessionForBook(data.categories, lastBook);
    if (!sess) return;
    const bd = bookList.find((x) => x.path.join('/') === sess.path.join('/'));
    if (bd) setActiveBook(bd);
    openBook(lastBook, sess);
  };

  const resultClass = (r: string) => (r === '1-0' ? 'red' : r === '0-1' ? 'black' : 'draw');
  // 当前棋谱的原书讲解：局级主题 + 当前手注解
  const ann = book?.id ? annotations[book.id] : undefined;
  const moveNote = ann && game.currentIndex >= 0 ? ann.comments?.[game.currentIndex] : undefined;
  const hasCommentary = !!ann && !!(ann.comment || ann.comments?.some(Boolean) || ann.red || ann.black);
  // 列表项第二行：杀法显示难度+提示，其余显示步数；搜索时附带分类面包屑
  const bookMeta = (b: Book) =>
    b.note ? `${b.difficulty ? `${b.difficulty} · ` : ''}${b.note}` : `${b.moves.length} 步`;
  const renderBookItem = (b: Book, key: string | number, path?: string[]) => {
    const crumb = path ? (path.length > 1 ? `${path[0]} · ${path[path.length - 1]}` : path[0]) : '';
    const done = isDone(progress, b.id);
    const isLast = !!b.id && b.id === progress.lastId;
    return (
      <button key={key} className={`xqp-book${isLast ? ' last' : ''}`} onClick={() => loadBook(b)}>
        <span className="xqp-book-main">
          <span className="xqp-book-title">
            {done && <span className="xqp-done-mark" title="已学完">✓</span>}
            {b.title}
          </span>
          <span className={`xqp-book-result r-${resultClass(b.result)}`}>{RESULT_CN[b.result] ?? ''}</span>
        </span>
        <span className="xqp-book-meta">
          {isLast && <span className="xqp-last-mark">上次学到</span>}
          {crumb && <span className="xqp-book-path">{crumb}</span>}
          {bookMeta(b)}
        </span>
      </button>
    );
  };

  // 书目卡片：选一本书，立刻看到它的全部棋局
  const renderBookCard = (bd: BookDef, key: number) => {
    const done = doneCount(bd.books, progress);
    const total = bd.books.length;
    return (
      <button key={key} className="xqp-bookcard" onClick={() => { setActiveBook(bd); setCatPath([]); }}>
        <span className="xqp-bookcard-top">
          <span className="xqp-bookcard-name">
            <span className={`xqp-kind-badge k-${bd.kind}`}>{KIND_LABEL[bd.kind]}</span>
            {bd.name}
          </span>
          <span className="xqp-bookcard-count">{total} 局</span>
        </span>
        <span className="xqp-bookcard-desc">{bd.desc}</span>
        <span className="xqp-bookcard-progress">
          {done > 0 ? `已学 ${done}/${total}` : '未开始'} · 点击查看棋局
        </span>
      </button>
    );
  };

  return (
    <div className="xqp-view">
      <header className="xqp-header">
        <button className="xqp-back" onClick={onClose}>← 返回对局</button>
        <h2 className="xqp-title">
          📖 棋谱库
          {book && <span className="xqp-current">{book.title}</span>}
        </h2>
        <span className="xqp-header-spacer" />
      </header>

      <div className="xqp-layout">
        {/* 左：棋盘 + 复盘控制 */}
        <div className="xqp-board-col">
          <div className="board-wrap">
            <Board
              board={game.position.board}
              onMove={noopMove}
              legalTargets={undefined}
              bestMoveArrow={null}
              lastMove={replay.lastMove}
              flipped={false}
              onAnimDone={replay.handleAnimDone}
              theme={theme}
              turn={undefined}
            />
          </div>
          {book && (
            <div className="xqp-controls">
              <button
                className="xqp-btn"
                onClick={() => replay.step(-1)}
                disabled={game.currentIndex <= -1}
                title="上一步"
              >
                ◀ 上一步
              </button>
              <button
                className={`xqp-btn auto${auto ? ' on' : ''}`}
                onClick={() => setAuto((v) => !v)}
                disabled={game.currentIndex >= book.moves.length - 1}
                title="自动播放"
              >
                {auto ? '⏸ 暂停' : '▶ 自动'}
              </button>
              <button
                className="xqp-btn"
                onClick={() => replay.step(1)}
                disabled={game.currentIndex >= book.moves.length - 1}
                title="下一步"
              >
                下一步 ▶
              </button>
              <div className="xqp-progress">
                <input
                  type="range"
                  min={-1}
                  max={Math.max(-1, book.moves.length - 1)}
                  value={game.currentIndex}
                  onChange={(e) => replay.jump(Number(e.target.value))}
                />
                <span className="xqp-progress-text">{game.currentIndex + 1} / {book.moves.length}</span>
              </div>
            </div>
          )}
          {book && bookContext && (
            <div className="xqp-booknav">
              <button
                className="xqp-btn"
                onClick={() => gotoAdjacentBook(-1)}
                disabled={bookContext.index <= 0}
                title="按书的顺序回到上一局"
              >
                ↖ 上一局
              </button>
              <span className="xqp-booknav-pos">
                第 {bookContext.index + 1}/{bookContext.books.length} 局 · {bookContext.name}
              </span>
              <button
                className="xqp-btn"
                onClick={() => gotoAdjacentBook(1)}
                disabled={bookContext.index >= bookContext.books.length - 1}
                title="按书的顺序进入下一局"
              >
                下一局 ↘
              </button>
            </div>
          )}
          {!book && (
            <p className="xqp-empty">从右侧选择一局棋谱开始复盘</p>
          )}
        </div>

        {/* 右：browse=分类导航+棋谱列表 / review=棋谱信息+走棋记录+引擎分析 */}
        <div className="xqp-side">
          {view === 'review' && book ? (
            <>
              <button className="xqp-crumb-up" onClick={() => setView('browse')}>
                ↖ 返回棋谱列表
              </button>
              <div className="xqp-book-head">
                <span className="xqp-book-title">{book.title}</span>
                <span className={`xqp-book-result r-${resultClass(book.result)}`}>
                  {RESULT_CN[book.result] ?? ''}
                </span>
                {onExportToGame && (
                  <button
                    className="xqp-export"
                    onClick={() => onExportToGame({ ...book, index: game.currentIndex })}
                    title="把当前局面和整份棋谱走法送到主对局，可继续下棋或编辑局面（会替换当前对局）"
                  >
                    📤 导出到对局
                  </button>
                )}
              </div>
              {(book.source || book.note || book.difficulty) && (
                <p className="xqp-book-sub">
                  {book.difficulty && <span className="xqp-diff">{book.difficulty}</span>}
                  {book.note && <span>{book.note}</span>}
                  {book.source && <span className="xqp-source">{book.source}</span>}
                </p>
              )}
              {hasCommentary && ann && (
                <div className="xqp-commentary">
                  <div className="xqp-commentary-head">
                    <span className="xqp-commentary-label">📜 原书讲解</span>
                    {ann.source && <span className="xqp-source">{ann.source}</span>}
                  </div>
                  {(ann.red || ann.black) && (
                    <p className="xqp-commentary-players">
                      {ann.red}{ann.black ? ` 对 ${ann.black}` : ''}
                      {ann.event ? ` · ${ann.event}` : ''}
                    </p>
                  )}
                  {ann.comment && <p className="xqp-commentary-text">{ann.comment}</p>}
                  {moveNote && (
                    <p className="xqp-commentary-move">
                      <span className="xqp-commentary-moveidx">第 {game.currentIndex + 1} 手</span>
                      {moveNote}
                    </p>
                  )}
                  {!moveNote && ann.comments?.some(Boolean) && (
                    <p className="xqp-commentary-hint">本局含逐手注解，步进到相应手即可查看。</p>
                  )}
                </div>
              )}
              <div className="xqp-records">
                <MoveHistory
                  moves={game.moveHistory}
                  currentIndex={game.currentIndex}
                  startFen={game.baseFen}
                  onGoTo={(i) => replay.jump(i)}
                  stepByTurn={false}
                  humanIsRed
                  disabled={false}
                />
              </div>
              <AnalysisPanel
                info={engine.info}
                lines={engine.lines}
                analysing={engine.analysing}
                connected={engine.connected}
                fen={game.currentFen()}
                computerTurn={false}
                gameOver={null}
                enabled={analysisOn}
                onToggleEnabled={setAnalysisOn}
                shallow={engine.shallow}
                ratesEnabled={ratesOn}
                onToggleRates={setRatesOn}
                error={engine.error}
                onRetry={() => engine.analyse(game.currentFen())}
              />
            </>
          ) : (
            <>
              {!query && activeBook && (
                <button className="xqp-crumb-up" onClick={() => setActiveBook(null)}>
                  ↖ 返回书目
                </button>
              )}
              {!query && !activeBook && catPath.length > 0 && (
                <button className="xqp-crumb-up" onClick={() => setCatPath(catPath.slice(0, -1))}>
                  ↖ 返回上一级
                </button>
              )}
              {lastBook && !query && !activeBook && catPath.length === 0 && (
                <button className="xqp-continue" onClick={continueLearning} title="按最近学习的书，回到上次那一局与步数">
                  ▶ 继续学习：{progress.lastPath?.[progress.lastPath.length - 1] ?? ''} · {lastBook.title}
                </button>
              )}
              {!query && !activeBook && currentNode && countCat(currentNode) > 0 && (
                <button
                  className="xqp-start-book"
                  onClick={() => startBook(currentNode, catPath.map((c) => c.name))}
                  title="把这本书的全部棋谱按内容顺序连续学习"
                >
                  📖 按顺序学习：{currentNode.name}（{countCat(currentNode)} 局）
                </button>
              )}
              <input
                className="xqp-search"
                placeholder="搜索全库：标题 / 出处 / 杀法 / 分类…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="xqp-list">
                {loadError && <p className="xqp-empty">{loadError}</p>}
                {fetchState === 'loading' && (
                  <div className="xqp-skeleton" aria-hidden="true">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <span key={i} className="xqp-skeleton-row" style={{ animationDelay: `${i * 0.08}s` }} />
                    ))}
                  </div>
                )}
                {fetchState === 'error' && (
                  <div className="xqp-load-error" role="alert">
                    <p>棋谱库加载失败，请检查网络后重试</p>
                    <button type="button" className="xqp-btn" onClick={loadLibrary}>重试</button>
                  </div>
                )}
                {fetchState === 'ready' && query && (
                  <>
                    <p className="xqp-search-count">全库匹配 {searchResults.length} 局</p>
                    {searchResults.map(({ book, path }, i) => renderBookItem(book, i, path))}
                    {searchResults.length === 0 && <p className="xqp-empty">没有匹配的棋谱</p>}
                  </>
                )}
                {fetchState === 'ready' && !query && activeBook && (
                  <>
                    <div className="xqp-bookview-head">
                      <span className="xqp-bookview-name">
                        <span className={`xqp-kind-badge k-${activeBook.kind}`}>{KIND_LABEL[activeBook.kind]}</span>
                        {activeBook.name}
                      </span>
                      <span className="xqp-bookview-desc">{activeBook.desc}</span>
                    </div>
                    <button className="xqp-start-book" onClick={() => startBookDef(activeBook)}>
                      📖 按顺序学习（{activeBook.books.length} 局）
                    </button>
                    <p className="xqp-search-count">已学 {doneCount(activeBook.books, progress)}/{activeBook.books.length} 局</p>
                    {activeBook.books.map((b, i) => renderBookItem(b, i))}
                  </>
                )}
                {fetchState === 'ready' && !query && !activeBook && catPath.length === 0 && !browseCats && (
                  <>
                    <p className="xqp-bookgroup-title">棋书</p>
                    {bookList.filter((bd) => bd.kind === 'book').map((bd, i) => renderBookCard(bd, i))}
                    <p className="xqp-bookgroup-title">专题 · 合集</p>
                    {bookList.filter((bd) => bd.kind !== 'book').map((bd, i) => renderBookCard(bd, i))}
                    <button className="xqp-mode-toggle" onClick={() => setBrowseCats(true)}>按分类浏览 ›</button>
                  </>
                )}
                {fetchState === 'ready' && !query && !activeBook && catPath.length === 0 && browseCats && (
                  <>
                    <button className="xqp-mode-toggle" onClick={() => setBrowseCats(false)}>‹ 返回书目</button>
                    {currentSubs.map((s, i) => (
                      <button key={i} className="xqp-cat" onClick={() => setCatPath([...catPath, s])}>
                        <span className="xqp-cat-name">{s.name}</span>
                        <span className="xqp-cat-count">{catCountLabel(s, progress)}</span>
                      </button>
                    ))}
                  </>
                )}
                {fetchState === 'ready' && !query && !activeBook && catPath.length > 0 && !isLeaf &&
                  currentSubs.map((s, i) => (
                    <button key={i} className="xqp-cat" onClick={() => setCatPath([...catPath, s])}>
                      <span className="xqp-cat-name">{s.name}</span>
                      <span className="xqp-cat-count">{catCountLabel(s, progress)}</span>
                    </button>
                  ))}
                {fetchState === 'ready' && !query && !activeBook && catPath.length > 0 && isLeaf && currentBooks.length > 0 && (
                  <p className="xqp-search-count">已学 {doneCount(currentBooks, progress)}/{currentBooks.length} 局</p>
                )}
                {fetchState === 'ready' && !query && !activeBook && catPath.length > 0 && isLeaf &&
                  currentBooks.map((b, i) => renderBookItem(b, i))}
                {fetchState === 'ready' && !query && !activeBook && catPath.length > 0 && isLeaf && currentBooks.length === 0 && (
                  <p className="xqp-empty">此分类暂无棋谱</p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function countCat(c: Category): number {
  let n = c.books?.length ?? 0;
  for (const s of c.subs ?? []) n += countCat(s);
  return n;
}

function doneInCat(c: Category, p: XqpProgress): number {
  let n = doneCount(c.books ?? [], p);
  for (const s of c.subs ?? []) n += doneInCat(s, p);
  return n;
}

// 分类计数：开始学习后显示「已学 X/N」，否则显示总局数
function catCountLabel(c: Category, p: XqpProgress): string {
  const total = countCat(c);
  const done = doneInCat(c, p);
  return done > 0 ? `已学 ${done}/${total}` : `${total} 局`;
}

// 把一本书（分类节点）下的全部棋谱摊平，并按真实书序（书里的局号/编号）排序，
// 而非子力小类的数组顺序——例如《象棋实用残局》须按第10→29→38→…局的教学顺序。
function flattenBooks(c: Category): Book[] {
  const out: Book[] = [...(c.books ?? [])];
  for (const s of c.subs ?? []) out.push(...flattenBooks(s));
  return orderByBookSeq(out);
}

// 按分类路径定位节点（用于恢复整本书的学习会话）
function findNodeByPath(categories: Category[], path: string[]): Category | null {
  let level = categories;
  let node: Category | null = null;
  for (const name of path) {
    node = level.find((c) => c.name === name) ?? null;
    if (!node) return null;
    level = node.subs ?? [];
  }
  return node;
}

// 某局所在叶子分类构成的书会话（普通点选时的默认书范围）
function sessionForBook(categories: Category[], b: Book): BookSession | null {
  const find = (c: Category, path: string[]): BookSession | null => {
    const p = [...path, c.name];
    const bs = c.books ?? [];
    if (bs.some((x) => x.id === b.id)) return { name: c.name, path: p, books: orderByBookSeq(bs) };
    for (const s of c.subs ?? []) {
      const r = find(s, p);
      if (r) return r;
    }
    return null;
  };
  for (const c of categories) {
    const r = find(c, []);
    if (r) return r;
  }
  return null;
}

// 书目：区分真实棋书与专题/合集，棋局按书序摊平，选书即见棋局。
// 棋书＝有书名、成体系的著作；合集＝名局汇编；专题＝按开局等归类（非单一书籍）。
function getBooks(data: XqpData): BookDef[] {
  const out: BookDef[] = [];
  const add = (name: string, path: string[], desc: string, kind: BookDef['kind']) => {
    const node = findNodeByPath(data.categories, path);
    if (!node) return;
    const books = flattenBooks(node);
    if (books.length > 0) out.push({ name, path, desc, books, kind });
  };
  // 真实棋书
  add('适情雅趣·卷一', ['杀法', '适情雅趣·卷一'], '经典杀法 · 徐家亮诠注本', 'book');
  add('中局妙手300', ['中局'], '运子 · 兑换 · 谋子 · 弃子等战术', 'book');
  add('象棋实用残局·第一集', ['残局', '《象棋实用残局》第一集'], '例胜例和定式 · 由简到繁', 'book');
  // 现代精华棋书（简明浓缩、逐手讲解）
  const modernBooks: [string, string][] = [
    ['现代布局精要', '现代布局精华 · 逐手讲解'],
    ['特级大师布局精华', '特级大师布局精华 · 逐手讲解'],
    ['象棋布局基本战术', '布局基本战术 · 每局含小结'],
    ['象棋布局陷阱100局', '100 个布局陷阱 · 逐手讲解'],
  ];
  for (const [name, desc] of modernBooks) add(name, ['布局', name], desc, 'book');
  // 名局合集（非单一书籍）
  add('四大名局', ['杀法', '四大名局'], '七星聚会 · 野马操田等江湖排局', 'collection');
  // 开局专题（按开局体系归类，非单一书籍）
  const bj = findNodeByPath(data.categories, ['布局']);
  const bookNames = new Set(modernBooks.map(([n]) => n));
  for (const s of bj?.subs ?? []) {
    if (bookNames.has(s.name)) continue;
    const books = flattenBooks(s);
    if (books.length === 0) continue;
    out.push({
      name: s.name.replace(/[【】]/g, ''),
      path: ['布局', s.name],
      desc: s.name === '布局陷阱' ? '开局陷阱与骗着' : '开局定式',
      books,
      kind: 'topic',
    });
  }
  return out;
}
