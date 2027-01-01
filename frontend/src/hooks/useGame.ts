import { useCallback, useMemo, useState } from 'react';
import {
  type Position,
  type Side,
  type Square,
  STARTING_FEN,
  applyMove,
  parseFen,
  toFen,
  uciMove,
  parseUciMove,
} from '../lib/fen';
import { isLegalMove, getLegalTargets, isCheckmate, isStalemate, isInCheck, getLegalMovesUci } from '../lib/xiangqi';

export interface MoveRecord {
  uci: string;
  fen: string; // FEN after the move
}

export interface GameResult {
  type: 'checkmate' | 'stalemate' | 'repetition' | 'external';
  winner: Side | null;
  gameOver: string;
}

/** 统一计算当前活动分支的终局；history 只能包含当前局面及之前的走法。 */
export function getGameResult(
  baseFen: string,
  history: MoveRecord[],
  position: Position,
): GameResult | null {
  const winner: Side = position.turn === 'w' ? 'b' : 'w';
  if (isCheckmate(position)) {
    return { type: 'checkmate', winner, gameOver: winner === 'w' ? '红方胜' : '黑方胜' };
  }
  if (isStalemate(position)) {
    return { type: 'stalemate', winner, gameOver: winner === 'w' ? '红方胜' : '黑方胜' };
  }

  const target = toFen(position);
  let occurrences = toFen(parseFen(baseFen)) === target ? 1 : 0;
  for (const record of history) {
    if (toFen(parseFen(record.fen)) === target) occurrences++;
  }
  if (occurrences >= 3) {
    return { type: 'repetition', winner: null, gameOver: '和棋' };
  }
  return null;
}

/** 同一将军方只在自己的连续回合累计；对手的穿插回合不打断也不计数。 */
export function wouldBeFifthLongCheck(
  position: Position,
  history: MoveRecord[],
  from: Square,
  to: Square,
): boolean {
  const next = applyMove(position, from, to);
  if (!isInCheck(next)) return false;

  const checkingSide = position.turn;
  let consecutive = 1;
  for (let i = history.length - 1; i >= 0; i--) {
    const historicPos = parseFen(history[i].fen);
    const historicMover: Side = historicPos.turn === 'w' ? 'b' : 'w';
    if (historicMover !== checkingSide) continue;
    if (!isInCheck(historicPos)) break;
    consecutive++;
  }
  return consecutive >= 5;
}

/** 在临时变量中完整校验并重放，调用方可在成功前不提交任何状态。 */
export function replayMoves(baseFen: string, moves: string[]): {
  position: Position;
  history: MoveRecord[];
} {
  let position = parseFen(baseFen);
  const history: MoveRecord[] = [];

  for (let i = 0; i < moves.length; i++) {
    const { from, to } = parseUciMove(moves[i]);
    if (!isLegalMove(position, from, to)) {
      throw new Error(`棋谱第 ${i + 1} 手不是合法走法: ${moves[i]}`);
    }
    position = applyMove(position, from, to);
    history.push({ uci: moves[i], fen: toFen(position) });
  }

  return { position, history };
}

export function useGame(defaultFen: string = STARTING_FEN) {
  const [baseFen, setBaseFen] = useState(defaultFen);
  const [position, setPosition] = useState<Position>(() => parseFen(defaultFen));
  const [moveHistory, setMoveHistory] = useState<MoveRecord[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [gameResult, setGameResult] = useState<GameResult | null>(() =>
    getGameResult(defaultFen, [], parseFen(defaultFen)),
  );
  const gameOver = gameResult?.gameOver ?? null;

  const currentFen = useCallback(() => toFen(position), [position]);

  // 第 5 次连续将军禁走；回看历史时只统计当前活动分支。
  const isFifthLongCheck = useCallback(
    (from: Square, to: Square): boolean => {
      if (gameOver) return false;
      return wouldBeFifthLongCheck(
        position,
        moveHistory.slice(0, currentIndex + 1),
        from,
        to,
      );
    },
    [position, moveHistory, currentIndex, gameOver],
  );

  const legalMoves = useCallback(() => {
    if (gameOver) return [];
    return getLegalMovesUci(position).filter((uci) => {
      const { from, to } = parseUciMove(uci);
      return !isFifthLongCheck(from, to);
    });
  }, [position, gameOver, isFifthLongCheck]);

  const legalTargets = useCallback(
    (sq: Square) => {
      if (gameOver) return [];
      return getLegalTargets(position, sq).filter((to) => !isFifthLongCheck(sq, to));
    },
    [position, gameOver, isFifthLongCheck],
  );

  const tryMove = useCallback(
    (from: Square, to: Square): boolean => {
      if (gameOver) return false;
      if (!isLegalMove(position, from, to)) return false;
      if (isFifthLongCheck(from, to)) return false;

      const newPos = applyMove(position, from, to);
      const move = uciMove(from, to);
      const fen = toFen(newPos);
      const newHistory = [...moveHistory.slice(0, currentIndex + 1), { uci: move, fen }];
      const result = getGameResult(baseFen, newHistory, newPos);

      setPosition(newPos);
      setMoveHistory(newHistory);
      setCurrentIndex(newHistory.length - 1);
      setGameResult(result);
      return true;
    },
    [position, moveHistory, currentIndex, baseFen, gameOver, isFifthLongCheck],
  );

  const tryMoveUci = useCallback(
    (uci: string): boolean => {
      try {
        const { from, to } = parseUciMove(uci);
        return tryMove(from, to);
      } catch {
        return false;
      }
    },
    [tryMove],
  );

  const goToMove = useCallback(
    (index: number) => {
      if (!Number.isInteger(index) || index < -1 || index >= moveHistory.length) return;
      const newPos = index === -1 ? parseFen(baseFen) : parseFen(moveHistory[index].fen);
      const activeHistory = moveHistory.slice(0, index + 1);
      const result = getGameResult(baseFen, activeHistory, newPos);
      setPosition(newPos);
      setCurrentIndex(index);
      setGameResult(result);
    },
    [moveHistory, baseFen],
  );

  const reset = useCallback(
    (fen?: string) => {
      const f = fen === undefined ? defaultFen : fen;
      const newPos = parseFen(f);
      const result = getGameResult(f, [], newPos);
      setBaseFen(f);
      setPosition(newPos);
      setMoveHistory([]);
      setCurrentIndex(-1);
      setGameResult(result);
    },
    [defaultFen],
  );

  const endGame = useCallback((reason: string) => {
    const winner: Side | null = reason.includes('红方胜')
      ? 'w'
      : reason.includes('黑方胜')
        ? 'b'
        : null;
    setGameResult({ type: 'external', winner, gameOver: reason });
  }, []);

  const loadMoves = useCallback(
    (moves: string[], startFen?: string, targetIndex?: number) => {
      const fen = startFen === undefined ? baseFen : startFen;
      const startPos = parseFen(fen);
      // 全部走法先重放成功，以下状态提交才会执行；失败不会留下半份棋谱。
      const { history } = replayMoves(fen, moves);
      const requestedIndex = targetIndex === undefined ? history.length - 1 : targetIndex;
      if (!Number.isInteger(requestedIndex)) throw new Error('棋谱目标索引必须为整数');
      const idx = Math.max(-1, Math.min(requestedIndex, history.length - 1));
      const targetPos = idx === -1 ? startPos : parseFen(history[idx].fen);
      const result = getGameResult(fen, history.slice(0, idx + 1), targetPos);

      setBaseFen(fen);
      setPosition(targetPos);
      setMoveHistory(history);
      setCurrentIndex(idx);
      setGameResult(result);
    },
    [baseFen],
  );

  // 返回值保持稳定引用：父组件因引擎分析等无关状态重渲染时，
  // 依赖整个 game 对象的回调（如 handleBoardMove）不会失效，棋盘 memo 才能真正跳过重渲染
  return useMemo(
    () => ({
      position,
      currentFen,
      moveHistory,
      currentIndex,
      gameOver,
      gameResult,
      legalMoves,
      legalTargets,
      tryMove,
      tryMoveUci,
      goToMove,
      reset,
      loadMoves,
      endGame,
      baseFen,
    }),
    [
      position,
      currentFen,
      moveHistory,
      currentIndex,
      gameOver,
      gameResult,
      legalMoves,
      legalTargets,
      tryMove,
      tryMoveUci,
      goToMove,
      reset,
      loadMoves,
      endGame,
      baseFen,
    ],
  );
}
