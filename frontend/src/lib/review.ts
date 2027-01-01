/**
 * 智能复盘（N2）：后端 /api/review 响应类型与展示纯逻辑。
 */

export interface ReviewMove {
  move: string;
  fen_before: string;
  fen_after: string;
  /** 走棋方视角分数；mate 投影为 ±(100000 - 距离) */
  score_cp: number;
  best_move: string;
  best_score_cp: number;
  quality: string;
  explanation: string;
  score_loss: number;
  side: 'w' | 'b';
}

export interface GameReview {
  moves: ReviewMove[];
  summary: string;
  red_accuracy: number;
  black_accuracy: number;
  depth: number;
  total_moves: number;
}

export const QUALITY_LABELS: Record<string, string> = {
  best: '最佳',
  good: '好棋',
  inaccuracy: '欠妥',
  mistake: '失误',
  blunder: '漏招',
};

/** 关键手：失误/漏招（与后端 classify_quality_simple 的 >150 分档一致） */
export function isKeyMove(move: ReviewMove): boolean {
  return move.quality === 'mistake' || move.quality === 'blunder';
}

const UCI_RE = /^[a-i][0-9][a-i][0-9]$/;
/** 与后端 evaluation.MATE_SCORE - MAX_MATE_DISTANCE 一致 */
export const MATE_THRESHOLD = 90000;

export function isMateScore(cp: number): boolean {
  return Math.abs(cp) >= MATE_THRESHOLD;
}

/** 复盘分数展示：普通分按兵值折算，mate 投影分转成杀棋文案（走棋方视角） */
export function formatReviewScore(cp: number): string {
  if (cp >= MATE_THRESHOLD) return `有强制杀棋（${100000 - cp} 手内）`;
  if (cp <= -MATE_THRESHOLD) return `面临强制杀棋（${100000 + cp} 手内）`;
  return `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(1)}`;
}

/**
 * 棋盘最佳替代箭头：局面停在第 i 手之前时展示第 i 手的 best_move。
 * 仅当该手有明显改进空间（欠妥/失误/漏招）、best_move 合法且不同于实战着法。
 */
export function bestArrowUci(move: ReviewMove | null): string | null {
  if (!move) return null;
  if (move.quality !== 'inaccuracy' && !isKeyMove(move)) return null;
  if (!UCI_RE.test(move.best_move) || move.best_move === move.move) return null;
  return move.best_move;
}