import type { MoveRecord } from '../../hooks/useGame';
import { uciToChineseNotation } from '../../lib/notation';
import { type Side, parseFen, applyMove, parseUciMove } from '../../lib/fen';
import { isInCheck, isCheckmate } from '../../lib/xiangqi';
import './MoveHistory.css';

/** 单步战术标记：吃子（具体子名）/ 将军 / 绝杀 */
interface MoveFlags {
  captured: string | null;
  check: boolean;
  mate: boolean;
}

const PIECE_CN: Record<string, string> = {
  r: '车', n: '马', b: '象', a: '士', k: '将', c: '炮', p: '卒',
  R: '车', N: '马', B: '相', A: '仕', K: '帅', C: '炮', P: '兵',
};

function analyzeMove(prevFen: string, uci: string): MoveFlags {
  try {
    const pos = parseFen(prevFen);
    const { from, to } = parseUciMove(uci);
    const target = pos.board[to.row][to.col];
    const next = applyMove(pos, from, to);
    return {
      captured: target ? PIECE_CN[target] ?? target : null,
      check: next ? isInCheck(next) : false,
      mate: next ? isCheckmate(next) : false,
    };
  } catch {
    return { captured: null, check: false, mate: false };
  }
}

interface Props {
  moves: MoveRecord[];
  currentIndex: number;
  startFen: string;
  /** animate=true：强制滑动动画（导航步进按钮，即使吸附跨步也动画）；默认 false 按相邻规则 */
  onGoTo: (index: number, animate?: boolean) => void;
  /** 人机对战：上一步/下一步按整回合步进（撤掉我的棋 + 电脑应手） */
  stepByTurn?: boolean;
  humanIsRed?: boolean;
  /** 禁用交互（如沙盘演示中，避免点击干扰自动推演） */
  disabled?: boolean;
  /** 走棋质量徽章：键为走棋记录下标，最佳 / 好棋（走棋提醒开启时才有） */
  goodMoves?: Record<number, 'best' | 'good'>;
}

/** 第 index 手之后轮到哪一方（index=-1 为 baseFen 局面）。 */
function turnAfterMove(index: number, startSide: Side): Side {
  const plies = index + 1;
  if (plies % 2 === 0) return startSide;
  return startSide === 'w' ? 'b' : 'w';
}

function isHumanTurn(index: number, humanIsRed: boolean, startSide: Side): boolean {
  return (turnAfterMove(index, startSide) === 'w') === humanIsRed;
}

/** 按导航方向找上一个/下一个完整的人类回合边界，不用固定红先奇偶。 */
function findHumanTurn(
  currentIndex: number,
  direction: -1 | 1,
  humanIsRed: boolean,
  startSide: Side,
  maxIndex: number,
): number {
  for (
    let i = currentIndex + direction;
    i >= -1 && i <= maxIndex;
    i += direction
  ) {
    if (isHumanTurn(i, humanIsRed, startSide)) return i;
  }
  return currentIndex;
}

export default function MoveHistory({ moves, currentIndex, startFen, onGoTo, stepByTurn = false, humanIsRed = true, disabled = false, goodMoves }: Props) {
  let startSide: Side = 'w';
  try {
    startSide = parseFen(startFen).turn;
  } catch {
    // 单条坏棋谱不阻断整个面板；走法分析本身也有独立兜底。
  }

  type PairEntry = { record: MoveRecord; index: number };
  const pairs: { key: number; number: number; red?: PairEntry; black?: PairEntry }[] = [];
  let first = 0;
  if (startSide === 'b' && moves.length > 0) {
    pairs.push({ key: 0, number: 1, black: { record: moves[0], index: 0 } });
    first = 1;
  }
  for (let i = first; i < moves.length; i += 2) {
    pairs.push({
      key: i,
      number: pairs.length + 1,
      red: { record: moves[i], index: i },
      black: moves[i + 1] ? { record: moves[i + 1], index: i + 1 } : undefined,
    });
  }

  const previousIndex = stepByTurn
    ? findHumanTurn(currentIndex, -1, humanIsRed, startSide, moves.length - 1)
    : Math.max(-1, currentIndex - 1);
  const nextIndex = stepByTurn
    ? findHumanTurn(currentIndex, 1, humanIsRed, startSide, moves.length - 1)
    : Math.min(moves.length - 1, currentIndex + 1);

  const getFenBefore = (i: number) => {
    return i === 0 ? startFen : moves[i - 1].fen;
  };

  const renderEntry = (entry: PairEntry | undefined, color: 'red' | 'black') => {
    if (!entry) {
      return <span className={`move-item ${color}-move`} style={{ visibility: 'hidden' }} aria-hidden="true" />;
    }
    const { record, index } = entry;
    return (
      <span
        className={`move-item ${color}-move ${currentIndex === index ? 'active' : ''}${disabled ? ' off' : ''}`}
        onClick={() => !disabled && onGoTo(index)}
      >
        {uciToChineseNotation(record.uci, getFenBefore(index))}
        <MoveFlags marks={analyzeMove(getFenBefore(index), record.uci)} />
        <QualityFlag tier={goodMoves?.[index]} />
      </span>
    );
  };

  return (
    <div className="move-history">
      <div className="move-history-header">
        <h3>走棋记录</h3>
        <button
          className="nav-btn"
          onClick={() => onGoTo(-1)}
          title="回到开局"
          disabled={disabled}
        >
          ⏮
        </button>
        <button
          className="nav-btn"
          onClick={() => onGoTo(previousIndex, true)}
          disabled={disabled || previousIndex === currentIndex}
          title="上一步"
        >
          ◀
        </button>
        <button
          className="nav-btn"
          onClick={() => onGoTo(nextIndex, true)}
          disabled={disabled || nextIndex === currentIndex}
          title="下一步"
        >
          ▶
        </button>
        <button
          className="nav-btn"
          onClick={() => onGoTo(moves.length - 1)}
          title="最新"
          disabled={disabled}
        >
          ⏭
        </button>
      </div>

      <div className={`move-list${disabled ? ' disabled' : ''}`}>
        {pairs.length === 0 && (
          <p className="no-moves">尚未走棋</p>
        )}
        {[...pairs].reverse().map(({ key, number, red, black }) => (
          <div key={key} className="move-pair">
            <span className="move-number">{number}.</span>
            {renderEntry(red, 'red')}
            {renderEntry(black, 'black')}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 走棋质量徽章：最佳 / 好棋（由走棋提醒的引擎比对得出） */
function QualityFlag({ tier }: { tier?: 'best' | 'good' }) {
  if (!tier) return null;
  const label = tier === 'best' ? '最佳' : '好棋';
  const tip = tier === 'best' ? '与引擎首选一致或旗鼓相当' : '好棋';
  return (
    <span className={`mv-flag ${tier}`} title={tip}>
      {label}
    </span>
  );
}

/** 战术标记渲染：绝杀 / 将军 / 吃子（显示子名） */
function MoveFlags({ marks }: { marks: MoveFlags }) {
  if (marks.mate) return <span className="mv-flag mate">绝杀</span>;
  if (marks.check) return <span className="mv-flag check">将军</span>;
  if (marks.captured) return <span className="mv-flag cap">吃{marks.captured}</span>;
  return null;
}
