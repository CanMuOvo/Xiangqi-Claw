import { useEffect, useState } from 'react';
import type { EngineInfo } from '../../hooks/useEngine';
import { uciToChineseNotation } from '../../lib/notation';
import { parseFen, applyMove, toFen, uciToSquare } from '../../lib/fen';
import { terminalRates, winRates } from '../../lib/winrate';
import { WinRateBar } from '../WinRateBar';
import './AnalysisPanel.css';

interface Props {
  info: EngineInfo | null;
  analysing: boolean;
  connected: boolean;
  fen: string;
  computerTurn: boolean;
  gameOver: string | null;
  enabled: boolean;
  onToggleEnabled: (v: boolean) => void;
  /** 实时胜率：浅层独立数据源 */
  shallow: import('../../hooks/useEngine').ShallowScore | null;
  /** Top N 候选线（0 = 最佳） */
  lines: import('../../hooks/useEngine').EngineInfo[];
  ratesEnabled: boolean;
  onToggleRates: (v: boolean) => void;
  onPreviewMove?: (move: string | null) => void;
  onDemoMoves?: (moves: string[]) => void;
  /** 引擎分析错误（WS error 消息），可见并支持重试 */
  error?: string | null;
  onRetry?: () => void;
  /** 目标搜索深度：进度指示用，与 analyse() 默认深度一致 */
  targetDepth?: number;
}

const RANK_BADGES = ['①', '②', '③'];

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function pvToChineseSequence(pv: string[], startFen: string): string[] {
  const moves: string[] = [];
  let currentFen = startFen;
  for (const uci of pv) {
    try {
      const pos = parseFen(currentFen);
      const from = uciToSquare(uci.substring(0, 2));
      const to = uciToSquare(uci.substring(2, 4));
      const newPos = applyMove(pos, from, to);
      moves.push(uciToChineseNotation(uci, currentFen));
      currentFen = toFen(newPos);
    } catch {
      moves.push(uci);
      break;
    }
  }
  return moves;
}

function getLinePv(line: EngineInfo, fen: string): string[] {
  if (line.pv_cn && line.pv_cn.length > 0) return line.pv_cn;
  return line.pv ? pvToChineseSequence(line.pv, line.fen || fen) : [];
}

function lineScore(line: import('../../hooks/useEngine').EngineInfo): string {
  if (line.score_mate !== null) {
    return line.score_mate > 0 ? `杀${line.score_mate}` : `被杀${Math.abs(line.score_mate)}`;
  }
  return `${line.score_cp >= 0 ? '+' : ''}${(line.score_cp / 100).toFixed(1)}`;
}

export default function AnalysisPanel({
  info,
  lines,
  analysing,
  connected,
  fen,
  computerTurn,
  gameOver,
  enabled,
  onToggleEnabled,
  shallow,
  ratesEnabled,
  onToggleRates,
  onPreviewMove,
  onDemoMoves,
  error,
  onRetry,
  targetDepth = 16,
}: Props) {
  const [expanded, setExpanded] = useState<{ fen: string; rank: number | null }>({ fen, rank: 0 });
  const expandedRank = expanded.fen === fen ? expanded.rank : 0;

  useEffect(() => () => {
    onPreviewMove?.(null);
  }, [fen, onPreviewMove]);

  // Top 候选线：优先当前局面的数据，无则用最近一次（stale 降透明度）
  const currentLines = lines.length > 0 ? lines.filter((l) => l.fen === fen) : [];
  const displayLines = (currentLines.length > 0 ? currentLines : lines)
    .filter((line): line is EngineInfo => Boolean(line));
  const stale = displayLines.length > 0 && currentLines.length === 0;

  const bestLine = displayLines[0] ?? info;
  const startTurn = bestLine?.fen ? bestLine.fen.split(' ')[1] : 'w';
  const perspective = startTurn === 'w' ? '红方' : '黑方';

  // 实时胜率：有浅层数据就持续展示（新数据到达后条宽平滑过渡），过期的降透明度
  const rates = gameOver
    ? terminalRates(gameOver)
    : winRates(shallow);
  const ratesStale = !gameOver && !!shallow && shallow.fen !== fen;

  const previewLine = (line: EngineInfo) => {
    if (stale) return;
    onPreviewMove?.(line.pv?.[0] ?? null);
  };

  const toggleLine = (index: number, line: EngineInfo) => {
    if (stale) return;
    const expand = expandedRank !== index;
    setExpanded({ fen, rank: expand ? index : null });
    onPreviewMove?.(expand ? line.pv?.[0] ?? null : null);
  };

  return (
    <div className={`analysis-panel${enabled ? '' : ' collapsed'}`}>
      <div className="analysis-header">
        <h3>引擎分析</h3>
        <label className="analysis-toggle" title="显示/隐藏引擎分析">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          分析
        </label>
        <label className="analysis-toggle" title="显示/隐藏实时胜率">
          <input
            type="checkbox"
            checked={ratesEnabled}
            onChange={(e) => onToggleRates(e.target.checked)}
          />
          胜率
        </label>
        <span className={`status-dot ${connected ? 'connected' : ''} ${analysing ? 'pulsing' : ''} ${!enabled ? 'disabled' : ''}`} />
      </div>

      {enabled && !connected && (
        <p className="analysis-status">引擎未连接</p>
      )}

      {enabled && connected && !gameOver && error && (
        <p className="analysis-status error" role="alert">
          {error}
          {onRetry && (
            <button type="button" className="analysis-retry" onClick={onRetry}>重试</button>
          )}
        </p>
      )}

      {enabled && gameOver && connected && (
        <p className="analysis-status">对局结束</p>
      )}

      {/* 真实搜索深度进度：只计当前局面的数据，stale 旧线不计入 */}
      {enabled && !gameOver && analysing && (
        <div className="analysis-progress" role="status">
          <span className="analysis-progress-label">搜索深度 {currentLines[0]?.depth ?? 0}/{targetDepth}</span>
          <span className="analysis-progress-track">
            <i style={{ width: `${Math.min(100, ((currentLines[0]?.depth ?? 0) / targetDepth) * 100)}%` }} />
          </span>
        </div>
      )}

      {enabled && !gameOver && !bestLine && (
        <p className="analysis-status">
          {computerTurn ? '电脑走棋中，暂不分析' : analysing ? (
            <>分析中<span className="thinking-dots"><span>.</span><span>.</span><span>.</span></span></>
          ) : '等待分析'}
        </p>
      )}

      {enabled && !gameOver && bestLine && (
        <div className={`analysis-info${stale ? ' stale' : ''}`}>
          <div className="top-lines">
            {displayLines.slice(0, 3).map((line, i) => {
              const pvList = getLinePv(line, fen);
              const lineStartTurn = line.fen?.split(' ')[1] ?? startTurn;
              const detailsId = `candidate-pv-${i}`;
              const expanded = expandedRank === i;
              return (
                <div
                  key={i}
                  className={`top-line${i === 0 ? ' best' : ''}${expanded ? ' expanded' : ''}`}
                >
                  <button
                    type="button"
                    className="top-line-summary"
                    onClick={() => toggleLine(i, line)}
                    onMouseEnter={() => previewLine(line)}
                    onMouseLeave={() => onPreviewMove?.(null)}
                    onFocus={() => previewLine(line)}
                    onBlur={() => onPreviewMove?.(null)}
                    aria-expanded={expanded}
                    aria-controls={detailsId}
                    disabled={stale}
                    title={stale
                      ? '等待当前局面分析完成'
                      : onPreviewMove ? '展开变化线，并在棋盘预览首步' : '展开或收起完整变化线'}
                  >
                    <span className="rank-badge">{RANK_BADGES[i]}</span>
                    <span className={`tl-move ${lineStartTurn === 'w' ? 'tl-red' : 'tl-black'}`}>
                      {line.pv_cn?.[0]
                        ?? (line.pv?.[0] ? uciToChineseNotation(line.pv[0], line.fen || fen) : '—')}
                    </span>
                    <span className="tl-score">{lineScore(line)}</span>
                    <span className="tl-depth">深度 {line.depth}</span>
                    <span className={`tl-chevron${expanded ? ' open' : ''}`} aria-hidden="true">▾</span>
                  </button>
                  {expanded && (
                    <div className="top-line-details" id={detailsId}>
                      <div className="pv-line expanded-pv">
                        <span className="pv-label">完整变化线{pvList.length > 0 ? ` · ${pvList.length} 手` : ''}</span>
                        <span className="pv-moves">
                          {pvList.length > 0
                            ? pvList.map((move, moveIndex) => {
                                const red = lineStartTurn === 'w' ? moveIndex % 2 === 0 : moveIndex % 2 === 1;
                                return (
                                  <span
                                    key={`${line.fen}-${moveIndex}`}
                                    className={red ? 'pv-red' : 'pv-black'}
                                  >
                                    {move}{' '}
                                  </span>
                                );
                              })
                            : '等待引擎提供变化线…'}
                        </span>
                      </div>
                      {onDemoMoves && (
                        <div className="candidate-actions">
                          <span>从当前局面自动演示，退出沙盘恢复原对局</span>
                          <button
                            type="button"
                            className="candidate-demo"
                            onClick={() => {
                              onPreviewMove?.(null);
                              onDemoMoves(line.pv);
                            }}
                            disabled={stale || !line.pv || line.pv.length === 0}
                          >
                            ▶ 沙盘试演
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="analysis-score-note">
            评分以当前{perspective}视角：正分表示行棋方占优，1.0 约相当于一个兵（仅作直观参考）；深度越大，结果通常越可靠。
          </p>

          <div className="engine-stats">
            <span>节点 <span key={bestLine.nodes} className="stat-num">{formatCount(bestLine.nodes)}</span></span>
            <span>速度 <span key={bestLine.nps} className="stat-num">{formatCount(bestLine.nps)}/s</span></span>
          </div>
        </div>
      )}

      {/* 实时胜率区：旧数据持续展示（电脑走棋期间也不清空，保持面板高度），新数据到达后平滑过渡 */}
      {ratesEnabled && (
        <div className={`rates-section${ratesStale ? ' stale' : ''}`}>
          {!rates && connected && (
            <p className="analysis-status">局势分析中…</p>
          )}
          {rates && (
            <WinRateBar red={rates.red} draw={rates.draw} black={rates.black} />
          )}
        </div>
      )}
    </div>
  );
}
