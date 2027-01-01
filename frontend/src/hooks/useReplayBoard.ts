import { useCallback, useRef, useState } from 'react';
import { type Square, parseUciMove } from '../lib/fen';
import type { useGame } from './useGame';

type GameApi = ReturnType<typeof useGame>;

/**
 * 只读棋盘的逐手回放导航（棋谱库复盘 / 智能复盘共用）：
 * 相邻步进带滑动动画，非相邻跳转瞬移；动画期间用 ref 同步拦截连点，
 * 避免 useState 异步滞后导致动画错乱瞬移。
 */
export function useReplayBoard(game: GameApi, moveCount: number) {
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const animBusyRef = useRef(false);
  const setAnimBusyNow = useCallback((v: boolean) => {
    animBusyRef.current = v;
  }, []);
  // 动画完成解锁：稳定引用（内联箭头会打破 Board memo，手机端动画期间掉帧）
  const handleAnimDone = useCallback(() => setAnimBusyNow(false), [setAnimBusyNow]);

  const step = (dir: 1 | -1) => {
    if (animBusyRef.current) return;
    const cur = game.currentIndex;
    const target = cur + dir;
    if (target < -1 || target >= moveCount) return;
    if (dir < 0) {
      // 后退：动画「被撤的一手」(cur) to→from
      const move = game.moveHistory[cur];
      if (!move) return;
      setAnimBusyNow(true);
      game.goToMove(target);
      const mv = parseUciMove(move.uci);
      setLastMove({ from: mv.to, to: mv.from });
    } else {
      // 前进：动画「目标手」from→to
      const move = game.moveHistory[target];
      if (!move) return;
      setAnimBusyNow(true);
      game.goToMove(target);
      const mv = parseUciMove(move.uci);
      setLastMove({ from: mv.from, to: mv.to });
    }
  };

  // 跳转到指定步：前进动画目标手、后退动画被撤手（从 moveHistory 取，与局面严格一致）
  const jump = (target: number) => {
    if (animBusyRef.current) return;
    const cur = game.currentIndex;
    const t = Math.max(-1, Math.min(moveCount - 1, target));
    if (t === -1) {
      setAnimBusyNow(false);
      game.goToMove(-1);
      setLastMove(null);
      return;
    }
    if (t === cur) return;
    // 非相邻跳转不做动画直接瞬移：跨多手时动画引用的那一手与目标局面无关，
    // 落点可能没有棋子可动，动画不会启动 → animBusy 永久锁死（按钮全部失效）。
    if (Math.abs(t - cur) !== 1) {
      game.goToMove(t);
      setLastMove(null);
      setAnimBusyNow(false);
      return;
    }
    const move = game.moveHistory[t > cur ? t : cur];
    if (!move) return;
    setAnimBusyNow(true);
    game.goToMove(t);
    const mv = parseUciMove(move.uci);
    setLastMove(t > cur ? { from: mv.from, to: mv.to } : { from: mv.to, to: mv.from });
  };

  // 载入新棋谱时清空动画状态
  const reset = useCallback(() => {
    setAnimBusyNow(false);
    setLastMove(null);
  }, [setAnimBusyNow]);

  return { lastMove, step, jump, reset, handleAnimDone, animBusyRef, setAnimBusyNow };
}