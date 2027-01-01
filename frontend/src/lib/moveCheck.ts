/**
 * 走棋提醒：根据引擎评分判定一手棋的质量。
 * 只做纯计算，便于单测；阈值与智能复盘保持一致：
 * 最佳（与引擎首选一致，或分差在搜索噪声 ≤15 分内）/ 好棋（≤60）/ 欠妥（≤150）/ 失误（≤300）/ 漏招（>300）。
 * 不设「妙手」：普通对局中的优质着法不应被夸成妙手，最佳着法也不展示无意义的分差。
 */

import { MATE_THRESHOLD } from './review';

export type MoveCheckKind = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export type MoveCheckTier = 'best' | 'good';

export interface MoveCheckInput {
  /** 实际走出的着法（UCI） */
  playedUci: string;
  /** 走前局面的引擎最佳着法（UCI），可能为空或 "(none)" */
  bestMove?: string | null;
  /** 走前局面走棋方视角分数（mate 已投影为 ±(MATE_SCORE-距离)） */
  bestScore: number;
  /** 走后局面对方（新走棋方）视角分数；终局/一步制胜时可省略 */
  afterScore?: number | null;
  /** 走后局面已终局（绝杀/困毙），直接按制胜手处理 */
  afterTerminal?: string | null;
  /** 最佳着法的中文记谱，用于失误类提示 */
  bestMoveCn?: string;
}

export interface MoveCheckResult {
  kind: MoveCheckKind;
  tier: MoveCheckTier | null;
  /** 与最佳着法的分差（已抹平负差，≤15 分噪声按 0 处理）；杀棋/终局场景为 0 */
  loss: number;
  text: string;
}

const UCI_RE = /^[a-i][0-9][a-i][0-9]$/;
/** 两次独立搜索的噪声容忍：该范围内的分差等于最佳，不展示数字 */
const BEST_TOLERANCE = 15;

export function isMateCp(score: number): boolean {
  return Math.abs(score) >= MATE_THRESHOLD;
}

function kindFromLoss(loss: number): MoveCheckKind {
  if (loss <= 60) return 'good';
  if (loss <= 150) return 'inaccuracy';
  if (loss <= 300) return 'mistake';
  return 'blunder';
}

const TIER: Record<MoveCheckKind, MoveCheckTier | null> = {
  best: 'best',
  good: 'good',
  inaccuracy: null,
  mistake: null,
  blunder: null,
};

function bestSuffix(bestMoveCn?: string): string {
  return bestMoveCn ? `（最佳：${bestMoveCn}）` : '';
}

export function evaluateMoveQuality(input: MoveCheckInput): MoveCheckResult | null {
  const { playedUci, bestMove, bestScore, afterScore, afterTerminal, bestMoveCn } = input;
  if (!UCI_RE.test(playedUci)) return null;

  const best = (text: string): MoveCheckResult => ({ kind: 'best', tier: 'best', loss: 0, text });

  // 走完直接成终局（将死/困毙）：无论引擎如何评价都是制胜手
  if (afterTerminal) {
    return best(`🏆 ${afterTerminal}`);
  }

  const isExactBest = Boolean(bestMove && UCI_RE.test(bestMove) && playedUci === bestMove);

  // 走后对方已无解（引擎给出对方被杀棋）→ 走出强制杀棋
  if (afterScore !== undefined && afterScore !== null && afterScore <= -MATE_THRESHOLD) {
    return best('🏆 绝杀');
  }

  // 对局本身已被对方强制杀棋：最佳应对也不该被夸成妙手，也不该显示几万分的“分差”
  if (bestScore <= -MATE_THRESHOLD) {
    if (isExactBest) {
      return { kind: 'best', tier: 'best', loss: 0, text: '🛡 最佳应对' };
    }
    return {
      kind: 'mistake',
      tier: null,
      loss: 0,
      text: `⚠️ 仍面临强制杀棋${bestSuffix(bestMoveCn)}`,
    };
  }

  // 与引擎首选一致：不存在“分差”，直接判最佳（也跳过后手分析，减少引擎占用）
  if (isExactBest) {
    return best('最佳着法');
  }

  if (afterScore === undefined || afterScore === null || !Number.isFinite(afterScore)) return null;

  // 走前有强制杀棋但没走：单独提示，避免显示几万分差
  if (bestScore >= MATE_THRESHOLD) {
    const moverAfter = -afterScore;
    if (moverAfter >= 200) {
      return {
        kind: 'mistake',
        tier: null,
        loss: 0,
        text: `⚠️ 错失绝杀，仍占优势${bestSuffix(bestMoveCn)}`,
      };
    }
    return {
      kind: 'blunder',
      tier: null,
      loss: 0,
      text: `⚠️ 错失绝杀，局势已不占优${bestSuffix(bestMoveCn)}`,
    };
  }

  // 走后对方获得强制杀棋
  if (afterScore >= MATE_THRESHOLD) {
    return {
      kind: 'blunder',
      tier: null,
      loss: 0,
      text: `⚠️ 漏招：对方有强制杀棋${bestSuffix(bestMoveCn)}`,
    };
  }

  // 普通分数：引擎两次搜索有噪音，负差抹平
  const rawLoss = Math.max(0, Math.round(bestScore + afterScore));
  // 与最佳等价的着法（不同着法但差距在噪声内）：直接判最佳，不展示无意义的分差
  if (rawLoss <= BEST_TOLERANCE) {
    return best('最佳着法');
  }
  const loss = rawLoss;
  const kind = kindFromLoss(loss);
  const tier = TIER[kind];
  let text: string;
  if (kind === 'good') {
    text = `好棋，差 ${loss} 分`;
  } else if (kind === 'inaccuracy') {
    text = `🤔 欠妥，差 ${loss} 分${bestSuffix(bestMoveCn)}`;
  } else if (kind === 'mistake') {
    text = `⚠️ 失误，差 ${loss} 分${bestSuffix(bestMoveCn)}`;
  } else {
    text = `⚠️ 漏招，差 ${loss} 分${bestSuffix(bestMoveCn)}`;
  }
  return { kind, tier, loss, text };
}
