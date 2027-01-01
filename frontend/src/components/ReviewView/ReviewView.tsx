import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardTheme } from '../../lib/boardThemes';
import { parseUciMove } from '../../lib/fen';
import { uciToChineseNotation } from '../../lib/notation';
import { useGame } from '../../hooks/useGame';
import { useReplayBoard } from '../../hooks/useReplayBoard';
import { Board } from '../Board';
import {
  type GameReview,
  QUALITY_LABELS,
  bestArrowUci,
  formatReviewScore,
  isKeyMove,
} from '../../lib/review';
import './ReviewView.css';

interface Props {
  baseFen: string;
  moves: string[];
  /** 主对局终局文案（红方胜/黑方胜/和棋），未结束为 null */
  result: string | null;
  theme: BoardTheme;
  onClose: () => void;
}

/** 同步 MVP 的局长上限：超过只复盘前 N 手（长局任务化后续支持） */
const MAX_REVIEW_PLIES = 120;

const DEPTH_OPTIONS = [
  { value: 8, label: '快速 · 深度 8' },
  { value: 12, label: '标准 · 深度 12' },
  { value: 16, label: '精细 · 深度 16' },
];

const UCI_RE = /^[a-i][0-9][a-i][0-9]$/;

async function postJson<T>(url: string, body: unknown, signal: AbortSignal): Promise<T> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!r.ok) {
    const data = await r.json().catch(() => null);
    const detail = data && typeof data.detail === 'string' ? data.detail : `请求失败（${r.status}）`;
    throw new Error(detail);
  }
  return r.json() as Promise<T>;
}

export default function ReviewView({ baseFen, moves, result, theme, onClose }: Props) {
  const game = useGame();
  const replay = useReplayBoard(game, moves.length);
  // 复盘棋盘不可交互；稳定引用避免打破 Board 的 memo
  const noopMove = useCallback(() => false, []);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [depth, setDepth] = useState(12);
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [review, setReview] = useState<GameReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [onlyKey, setOnlyKey] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      game.loadMoves(moves, baseFen, -1);
    } catch {
      setLoadError('棋谱包含非法局面或走法，无法载入');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  // 真实已用时（不做虚假进度条）
  useEffect(() => {
    if (status !== 'running') return;
    const t = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(t);
  }, [status]);

  const startReview = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('running');
    setError(null);
    setElapsed(0);
    postJson<GameReview>('/api/review/analyse', {
      fen: baseFen,
      moves,
      depth,
      max_moves: MAX_REVIEW_PLIES,
      include_summary: false,
    }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setReview(data);
        setStatus('done');
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : '复盘失败，请稍后重试');
        setStatus('error');
      });
  }, [baseFen, moves, depth]);

  const cancelReview = () => {
    abortRef.current?.abort();
    setStatus('idle');
  };

  // 详情与箭头始终描述当前局面的「下一手」：棋盘停在该手走之前，
  // best_move 箭头与 fen_before 严格同局面；点击关键手即跳到这一步
  const nextMove = review && game.currentIndex + 1 < review.moves.length
    ? review.moves[game.currentIndex + 1]
    : null;
  const arrowUci = bestArrowUci(nextMove);
  const bestMoveArrow = arrowUci ? parseUciMove(arrowUci) : null;
  const sameAsBest = Boolean(
    nextMove && UCI_RE.test(nextMove.best_move) && nextMove.move === nextMove.best_move,
  );
  const bestCn = nextMove && UCI_RE.test(nextMove.best_move)
    ? uciToChineseNotation(nextMove.best_move, nextMove.fen_before)
    : null;

  const listed = review
    ? review.moves
        .map((m, i) => ({ m, i }))
        .filter(({ m }) => !onlyKey || isKeyMove(m))
    : [];
  const redKeys = review ? review.moves.filter((m) => m.side === 'w' && isKeyMove(m)).length : 0;
  const blackKeys = review ? review.moves.filter((m) => m.side === 'b' && isKeyMove(m)).length : 0;
  const reviewedPlies = Math.min(moves.length, MAX_REVIEW_PLIES);

  return (
    <div className="review-view">
      <header className="review-header">
        <button className="review-back" onClick={onClose}>← 返回对局</button>
        <h2 className="review-title">
          📊 对局复盘
          {result && <span className="review-result">{result}</span>}
        </h2>
        <span className="review-header-spacer" />
      </header>

      {loadError ? (
        <p className="review-empty">{loadError}</p>
      ) : (
        <div className="review-layout">
          <div className="review-board-col">
            <div className="board-wrap">
              <Board
                board={game.position.board}
                onMove={noopMove}
                legalTargets={undefined}
                bestMoveArrow={bestMoveArrow}
                lastMove={replay.lastMove}
                flipped={false}
                onAnimDone={replay.handleAnimDone}
                theme={theme}
                turn={undefined}
              />
            </div>
            <div className="review-controls">
              <button
                className="review-nav-btn"
                onClick={() => replay.jump(-1)}
                disabled={game.currentIndex <= -1}
                title="回到开局"
              >
                ⏮
              </button>
              <button
                className="review-nav-btn"
                onClick={() => replay.step(-1)}
                disabled={game.currentIndex <= -1}
                title="上一步"
              >
                ◀
              </button>
              <button
                className="review-nav-btn"
                onClick={() => replay.step(1)}
                disabled={game.currentIndex >= moves.length - 1}
                title="下一步"
              >
                ▶
              </button>
              <button
                className="review-nav-btn"
                onClick={() => replay.jump(moves.length - 1)}
                disabled={game.currentIndex >= moves.length - 1}
                title="跳到终局"
              >
                ⏭
              </button>
              <div className="review-progress">
                <input
                  type="range"
                  min={-1}
                  max={Math.max(-1, moves.length - 1)}
                  value={game.currentIndex}
                  onChange={(e) => replay.jump(Number(e.target.value))}
                />
                <span className="review-progress-text">
                  {game.currentIndex + 1} / {moves.length}
                </span>
              </div>
            </div>
          </div>

          <div className="review-side">
            <div className="review-input-section">
              <h3>智能复盘</h3>
              <p className="review-hint">
                共 {moves.length} 手{result ? ` · ${result}` : ''} ·
                引擎逐手评分，定位关键漏招与最佳替代着法
              </p>
              {moves.length > MAX_REVIEW_PLIES && (
                <p className="review-hint">
                  局长超过 {MAX_REVIEW_PLIES} 手，本次只复盘前 {MAX_REVIEW_PLIES} 手
                </p>
              )}
              <div className="review-start-row">
                <select
                  className="pvp-select"
                  value={depth}
                  onChange={(e) => setDepth(Number(e.target.value))}
                  disabled={status === 'running'}
                  title="搜索深度：越深越准也越慢"
                >
                  {DEPTH_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                <button
                  className="review-btn"
                  onClick={startReview}
                  disabled={status === 'running' || moves.length === 0}
                >
                  {status === 'running' ? '分析中…' : review ? '重新复盘' : '开始复盘'}
                </button>
              </div>
              {status === 'running' && (
                <div className="review-progress-row">
                  <span>
                    正在逐手分析（{reviewedPlies} 手 · 深度 {depth}），已用时 {elapsed}s
                  </span>
                  <button className="review-cancel" onClick={cancelReview}>取消</button>
                </div>
              )}
              {status === 'error' && error && (
                <div className="review-error">
                  <span>{error}</span>
                  <button className="review-cancel" onClick={startReview}>重试</button>
                </div>
              )}
            </div>

            {review && (
              <div className="review-results">
                <div className="review-accuracy">
                  <div>
                    <div className="accuracy-label">红方准确率</div>
                    <div className="accuracy-value">{review.red_accuracy.toFixed(1)}%</div>
                    <div className="accuracy-sub">关键手 {redKeys}</div>
                  </div>
                  <div>
                    <div className="accuracy-label">黑方准确率</div>
                    <div className="accuracy-value">{review.black_accuracy.toFixed(1)}%</div>
                    <div className="accuracy-sub">关键手 {blackKeys}</div>
                  </div>
                </div>
                <p className="review-hint">
                  引擎深度 {review.depth} · 已复盘 {review.moves.length} 手
                  {review.total_moves > review.moves.length
                    ? `（本局共 ${review.total_moves} 手，准确率按已复盘部分计算）`
                    : ''}
                </p>

                {nextMove ? (
                  <div className="review-current">
                    <h4>
                      本手点评 · 第 {game.currentIndex + 2} 手
                      （{nextMove.side === 'w' ? '红方' : '黑方'}）
                    </h4>
                    <p>
                      实战：{uciToChineseNotation(nextMove.move, nextMove.fen_before)}
                      <span className={`review-quality ${nextMove.quality}`}>
                        {QUALITY_LABELS[nextMove.quality] ?? nextMove.quality}
                      </span>
                    </p>
                    {!sameAsBest && (
                      <p>
                        最佳：{bestCn ?? '无（终局）'}
                        {bestCn && ` · ${formatReviewScore(nextMove.best_score_cp)}`}
                      </p>
                    )}
                    <p>
                      走后：{formatReviewScore(nextMove.score_cp)}
                      {!sameAsBest && (nextMove.score_loss > 0
                        ? ` · 差距 ${nextMove.score_loss} 分`
                        : ' · 与最佳相当')}
                      {arrowUci && ' · 棋盘箭头为最佳替代着法'}
                    </p>
                  </div>
                ) : (
                  <p className="review-hint">已复盘到最后一手，可用 ◀ 回看任意局面。</p>
                )}

                <div className="review-moves-quality">
                  <div className="review-list-head">
                    <h4>逐手质量</h4>
                    <div className="review-filter">
                      <button
                        className={`review-filter-btn${onlyKey ? ' active' : ''}`}
                        onClick={() => setOnlyKey(true)}
                      >
                        关键手
                      </button>
                      <button
                        className={`review-filter-btn${onlyKey ? '' : ' active'}`}
                        onClick={() => setOnlyKey(false)}
                      >
                        全部
                      </button>
                    </div>
                  </div>
                  <div className="review-move-list">
                    {listed.length === 0 && (
                      <p className="review-hint">
                        {onlyKey ? '整局没有明显漏招，表现出色！' : '暂无走棋记录'}
                      </p>
                    )}
                    {listed.map(({ m, i }) => (
                      <button
                        type="button"
                        key={i}
                        className={`review-move-item${game.currentIndex === i - 1 ? ' active' : ''}`}
                        onClick={() => replay.jump(i - 1)}
                        title="跳到这手棋之前的局面，棋盘箭头为最佳替代着法"
                      >
                        <span className="review-move-num">{i + 1}</span>
                        <span className={`review-move-cn ${m.side === 'w' ? 'red' : 'black'}`}>
                          {uciToChineseNotation(m.move, m.fen_before)}
                        </span>
                        <span className={`review-move-quality ${m.quality}`}>
                          {QUALITY_LABELS[m.quality] ?? m.quality}
                        </span>
                        <span className="review-move-loss">{m.score_loss > 0 ? `-${m.score_loss}` : '—'}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}