import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './components/Board';
import { AnalysisPanel } from './components/AnalysisPanel';
import { CoachPanel } from './components/CoachPanel';
import type { CoachMessage } from './components/CoachPanel/CoachPanel';
import { MoveHistory } from './components/MoveHistory';
import { BoardEditor } from './components/BoardEditor';
import { VsComputerDialog } from './components/VsComputerDialog';
import type { VsSide } from './components/VsComputerDialog';
import { BoardEffect } from './components/BoardEffect';
import { BoardThemeDialog } from './components/BoardThemeDialog';
import { XqpView, type ExportBook } from './components/XqpView';
import { ReviewView } from './components/ReviewView';
import { BOARD_THEMES } from './lib/boardThemes';
import { useGame } from './hooks/useGame';
import { useEngine, type ShallowScore } from './hooks/useEngine';
import { applyMove, parseUciMove, toFen, uciMove } from './lib/fen';
import type { Position, Square } from './lib/fen';
import { uciToChineseNotation } from './lib/notation';
import { isCheckmate, isInCheck, isStalemate } from './lib/xiangqi';
import { evaluateMoveQuality, type MoveCheckKind } from './lib/moveCheck';
import { terminalRates, winRates } from './lib/winrate';
import { WinRateBar } from './components/WinRateBar';
import './App.css';

type Difficulty = 'easy' | 'normal' | 'hard' | 'master';

const DIFFICULTY_CONFIG: Record<Difficulty, { depth: number; multipv: number }> = {
  easy: { depth: 4, multipv: 3 },
  normal: { depth: 6, multipv: 3 },
  hard: { depth: 8, multipv: 3 },
  master: { depth: 14, multipv: 1 },
};

const DIFF_LABELS: Record<Difficulty, string> = {
  easy: '入门',
  normal: '普通',
  hard: '困难',
  master: '大师',
};

// 按难度从引擎返回的多个候选走法里挑一步：
// 入门：浅思考（depth 4）+ 60/30/10 概率选招
// 普通/困难/大师：50/30/20 概率在可行候选里选（差异只在搜索深度）
// 候选与最佳差距超过阈值（≈1.5 兵）视为夸张失误，不作为备选；
// 若连次佳都差距过大，则只走最优解
const MAX_VIABLE_GAP = 150;

function pickMove(
  data: { best_move?: string; lines?: { pv?: string[]; score_cp?: number }[] },
  level: Difficulty,
  avoid?: (move: string) => boolean,
): string | undefined {
  const candidates = (data.lines ?? [])
    .map((l) => ({ move: l.pv?.[0], score: l.score_cp ?? 0 }))
    .filter((c): c is { move: string; score: number } =>
      typeof c.move === 'string' && /^[a-i][0-9][a-i][0-9]$/.test(c.move),
    );
  if (candidates.length === 0) return data.best_move;

  // 剔除与最佳差距过大的候选（>1.5 兵）；最优解始终保留（差距 0），
  // 若次佳也差距过大（viable 只剩最优）则概率选招自然只走最优
  const bestScore = candidates[0].score;
  const viable = candidates.filter((c) => bestScore - c.score <= MAX_VIABLE_GAP);
  const moves = (viable.length > 0 ? viable : [candidates[0]]).map((c) => c.move);
  // 电脑策略：avoid 指定时排除该走法（如"导致重复局面判和的循环连将"），
  // 从其余候选里选；全部被排除则回退原候选（无法避免时只能如此）
  const pool = avoid ? moves.filter((m) => !avoid(m)) : moves;
  const use = pool.length > 0 ? pool : moves;

  if (level === 'easy') {
    // 入门：浅思考（depth 4）+ 60/30/10
    const r = Math.random();
    return r < 0.6 ? use[0] : r < 0.9 ? (use[1] ?? use[0]) : (use[2] ?? use[0]);
  }

  const r = Math.random();
  return r < 0.5 ? use[0] : r < 0.8 ? (use[1] ?? use[0]) : (use[2] ?? use[0]);
}

const SAVE_KEY = 'xiangqi-claw-save';
// 棋谱库「导出到对局」的棋谱（与 public/data/xqp.json 的 Book 同构），只存浏览器本地
const XQP_EXPORT_KEY = 'xiangqi-claw-xqp-export';

interface SavedGameState {
  moves: string[];
  startFen: string;
  computerSide: 'w' | 'b' | null;
  difficulty: Difficulty;
  flipped: boolean;
}

export default function App() {
  const game = useGame();
  const currentFen = game.currentFen();
  const engine = useEngine(currentFen);
  const currentTurn = game.position.turn;
  const currentGameOver = game.gameOver;
  const engineConnected = engine.connected;
  const analysePosition = engine.analyse;
  const analyseShallow = engine.analyseShallow;

  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const [bestMoveArrow, setBestMoveArrow] = useState<{ from: Square; to: Square } | null>(null);
  const [previewArrow, setPreviewArrow] = useState<{ fen: string; from: Square; to: Square } | null>(null);
  const [showAnalysis, setShowAnalysis] = useState(true);
  // 实时胜率栏的独立开关
  const [showRates, setShowRates] = useState(true);
  // 棋盘样式
  const [boardThemeId, setBoardThemeId] = useState(() => {
    try {
      return localStorage.getItem('boardTheme') || 'classic';
    } catch {
      return 'classic';
    }
  });
  const [styleOpen, setStyleOpen] = useState(false);
  // 低频设置（编辑局面/棋盘样式/翻转棋盘）默认折叠，展开状态本地记忆
  const [moreOpen, setMoreOpen] = useState(() => {
    try {
      return localStorage.getItem('xiangqi-claw-more-open') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('xiangqi-claw-more-open', moreOpen ? '1' : '0');
    } catch {
      // 存储不可用时仅保持本次会话
    }
  }, [moreOpen]);
  const boardTheme = BOARD_THEMES.find((t) => t.id === boardThemeId) ?? BOARD_THEMES[0];
  useEffect(() => {
    try {
      localStorage.setItem('boardTheme', boardThemeId);
    } catch {
      // 存储不可用时保留当前会话主题
    }
  }, [boardThemeId]);
  const [flipped, setFlipped] = useState(false);
  const [editing, setEditing] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const prevFenRef = useRef<string>('');

  const [computerSide, setComputerSide] = useState<'w' | 'b' | null>('b');
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [computerThinking, setComputerThinking] = useState(false);
  const [computerRetry, setComputerRetry] = useState(0);
  const [computerError, setComputerError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  // 移动端：窄屏 + 触摸设备（hover:none）双条件——PC 浏览器缩小窗口保持桌面布局
  const MOBILE_QUERY = '(max-width: 960px) and (hover: none)';
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  // 走棋提醒：每步与最优解差距超阈值时提示（学习辅助）
  const [moveCheck, setMoveCheck] = useState(false);
  // 走棋质量提示（最佳/好棋/欠妥/失误/漏招）：与走棋记录徽章同源，共用一套卡片样式
  const [moveCheckMsg, setMoveCheckMsg] = useState<{
    kind: MoveCheckKind;
    text: string;
  } | null>(null);
  const bestRef = useRef<{
    fen: string;
    turn: 'w' | 'b';
    score: number;
    bestMove: string | null;
  } | null>(null);
  const moveCheckTimerRef = useRef<number | null>(null);
  const [mobileTab, setMobileTab] = useState<'menu' | 'coach' | 'analysis' | 'history'>('menu');
  // 桌面端强制单栏布局（所有功能栏纵向堆叠，相当于窗口 <700px 的布局）
  const [stackView, setStackView] = useState(false);
  // 棋谱库全屏界面（参考编辑局面的独立页面）
  const [xqpOpen, setXqpOpen] = useState(false);
  // 智能复盘全屏界面：逐手评分当前对局，复盘期间暂停一切引擎分析
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewMoves = useMemo(() => game.moveHistory.map((m) => m.uci), [game.moveHistory]);
  // 终局卡：落子动画 + 绝杀/困毙特效（约 1200ms）全部结束后再弹出
  const [showGameOver, setShowGameOver] = useState(false);
  useEffect(() => {
    if (!game.gameOver) {
      setShowGameOver(false);
      return;
    }
    const t = window.setTimeout(() => setShowGameOver(true), 1300);
    return () => window.clearTimeout(t);
  }, [game.gameOver]);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const handler = () => setIsMobile(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  // 沙盘推演：自由控制双方模拟走棋，退出时恢复原对局
  const [sandbox, setSandbox] = useState(false);
  const sandboxSnapshotRef = useRef<{ moves: string[]; startFen: string; index: number } | null>(null);
  // 棋谱复盘：载入棋谱逐步播放，退出时恢复原对局
  // 沙盘自动演示：教练推演的走法序列，进入沙盘后定时逐步走出
  const [demoMoves, setDemoMoves] = useState<string[] | null>(null);
  // 演示开始时的局面：演示期间固定传给教练，避免触发"局面已变化"分隔提示
  const demoFenRef = useRef('');
  // 沙盘自动推演：引擎替双方走棋直到终局
  const [autoPlay, setAutoPlay] = useState(false);
  const autoPlayStopRef = useRef(false);
  const autoPlayStepsRef = useRef(0);
  const gameRef = useRef(game);
  gameRef.current = game;
  const autoPlayStepRef = useRef<() => void>(() => {});
  const autoPlayTimerRef = useRef<number | null>(null);
  const autoPlayTaskRef = useRef(0);
  const autoPlayControllerRef = useRef<AbortController | null>(null);
  const positionEpochRef = useRef(0);
  const computerTaskRef = useRef(0);
  const moveCheckRequestRef = useRef(0);
  const moveCheckToastTimerRef = useRef<number | null>(null);
  const historyTimerRef = useRef<number | null>(null);
  const replayActiveRef = useRef(false);

  const autoPlayStep = () => {
    const task = autoPlayTaskRef.current;
    if (autoPlayStopRef.current) return;
    const g = gameRef.current;
    if (g.gameOver || autoPlayStepsRef.current >= 60) {
      setAutoPlay(false);
      return;
    }
    autoPlayStepsRef.current += 1;
    const fen = g.currentFen();
    const controller = new AbortController();
    autoPlayControllerRef.current = controller;
    fetch('/api/analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen, depth: 14, multipv: 1 }),
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error('analysis failed');
        return r.json();
      })
      .then((data: { best_move?: string }) => {
        if (autoPlayStopRef.current || task !== autoPlayTaskRef.current) return;
        if (gameRef.current.currentFen() !== fen) return;
        const best = data.best_move;
        if (!best || !/^[a-i][0-9][a-i][0-9]$/.test(best)) {
          setAutoPlay(false);
          return;
        }
        const mv = parseUciMove(best);
        if (!handleBoardMoveRef.current?.(mv.from, mv.to)) {
          setAutoPlay(false);
          return;
        }
        autoPlayTimerRef.current = window.setTimeout(() => {
          if (task === autoPlayTaskRef.current) autoPlayStepRef.current();
        }, 1400);
      })
      .catch(() => {
        if (task === autoPlayTaskRef.current) setAutoPlay(false);
      });
  };
  autoPlayStepRef.current = autoPlayStep;

  const startAutoPlay = () => {
    if (!sandbox) return;
    stopDemo();
    stopAutoPlay();
    autoPlayTaskRef.current += 1;
    autoPlayStopRef.current = false;
    autoPlayStepsRef.current = 0;
    setAutoPlay(true);
    autoPlayStep();
  };

  const stopAutoPlay = () => {
    autoPlayTaskRef.current += 1;
    autoPlayStopRef.current = true;
    autoPlayControllerRef.current?.abort();
    autoPlayControllerRef.current = null;
    if (autoPlayTimerRef.current !== null) {
      window.clearTimeout(autoPlayTimerRef.current);
      autoPlayTimerRef.current = null;
    }
    setAutoPlay(false);
  };
  // 棋盘走子动画是否仍在播放（播放期间电脑不走棋，保证"一方下完另一方再走"）
  const [animBusy, setAnimBusy] = useState(false);
  // ref 是点击拦截的权威（同步更新）：state 经 useEffect 同步有滞后，
  // 同一事件循环内的连点会漏拦导致动画错乱瞬移
  const animBusyRef = useRef(false);
  const setAnimBusyNow = useCallback((v: boolean) => {
    animBusyRef.current = v;
    setAnimBusy(v);
  }, []);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);
  const [coachInput, setCoachInput] = useState('');
  const [coachNonce, setCoachNonce] = useState(0);
  const handleAnimDone = useCallback(() => {
    if (!replayActiveRef.current) setAnimBusyNow(false);
  }, [setAnimBusyNow]);
  const handlePreviewMove = useCallback((move: string | null) => {
    if (!move || !/^[a-i][0-9][a-i][0-9]$/.test(move)) {
      setPreviewArrow(null);
      return;
    }
    setPreviewArrow({ ...parseUciMove(move), fen: currentFen });
  }, [currentFen]);
  // 分析失败重试：清防抖缓存后重新分析当前局面（不依赖局面变化触发）
  const handleAnalysisRetry = useCallback(() => {
    prevFenRef.current = currentFen;
    analysePosition(currentFen);
  }, [currentFen, analysePosition]);
  // 棋盘中央特效（战术事件：吃子/将军/绝杀；走棋质量提示走 .move-check-toast 卡片）
  const [boardEffect, setBoardEffect] = useState<{
    text: string;
    kind: 'check' | 'capture' | 'mate';
    key: number;
  } | null>(null);
  const effectKeyRef = useRef(0);
  const effectTimerRef = useRef<number | null>(null);
  // 走棋质量徽章：按走棋记录的下标记「最佳/好棋」（走棋提醒开启时记录）
  const [goodMoves, setGoodMoves] = useState<Record<number, 'best' | 'good'>>({});
  const computerBusy = useRef(false);
  const computerSideRef = useRef(computerSide);
  const positionRef = useRef(game.position);

  const showBoardEffect = useCallback((kind: 'check' | 'capture' | 'mate') => {
    effectKeyRef.current += 1;
    const map = {
      check: { text: '将军！', kind: 'check' },
      capture: { text: '吃！', kind: 'capture' },
      mate: { text: '绝杀！', kind: 'mate' },
    } as const;
    const e = map[kind];
    setBoardEffect({ text: e.text, kind: e.kind, key: effectKeyRef.current });
    if (effectTimerRef.current !== null) window.clearTimeout(effectTimerRef.current);
    effectTimerRef.current = window.setTimeout(() => setBoardEffect(null), 1200);
  }, []);

  // 实时胜率的独立数据源：引擎分析关闭时，仅当胜率栏开启才发浅层分析（depth 6）
  const shallowFenRef = useRef('');
  useEffect(() => {
    if (editing || xqpOpen || reviewOpen || currentGameOver) return;
    if (demoMoves) return; // 沙盘自动演示中暂停浅层分析
    if (showAnalysis) {
      shallowFenRef.current = '';
      return;
    }
    if (!showRates) return;
    const side = computerSideRef.current;
    if (side && currentTurn === side) return; // 电脑回合不做
    if (!engineConnected) return;
    const fen = currentFen;
    // 防抖 400ms：快速回退时只分析最新局面
    const timer = window.setTimeout(() => {
      if (fen !== shallowFenRef.current) {
        analyseShallow(fen);
        shallowFenRef.current = fen;
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [editing, xqpOpen, reviewOpen, currentGameOver, currentTurn, showAnalysis, showRates, currentFen, engineConnected, analyseShallow, demoMoves]);

  // 走棋提醒：玩家回合开始时缓存最优解（供走棋后对比；500ms 防抖避免频繁触发）
  useEffect(() => {
    if (!moveCheck || editing || reviewOpen || currentGameOver || sandbox) return;
    const side = computerSideRef.current;
    if (side && currentTurn === side) return; // 电脑回合不缓存
    const fen = currentFen;
    const turn = currentTurn;
    const timer = window.setTimeout(() => {
      fetch('/api/analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen, depth: 10, multipv: 1 }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (!d?.lines?.[0]) return;
          bestRef.current = {
            fen,
            turn,
            score: d.lines[0].score_cp ?? 0,
            bestMove: typeof d.best_move === 'string' ? d.best_move : null,
          };
        })
        .catch(() => {});
    }, 500);
    return () => window.clearTimeout(timer);
  }, [moveCheck, editing, reviewOpen, currentGameOver, sandbox, currentTurn, currentFen, engineConnected]);

  // 走棋后检测吃子/将军/绝杀，触发棋盘特效（绝杀 > 将军 > 吃子）
  const triggerMoveEffects = useCallback(
    (before: Position, from: Square, to: Square) => {
      const captured = before.board[to.row][to.col] !== null;
      const newPos = applyMove(before, from, to);
      // 将死或困毙（无合法走法）均判负 → 触发"绝杀"特效
      if (isCheckmate(newPos) || isStalemate(newPos)) {
        showBoardEffect('mate');
      } else if (isInCheck(newPos)) {
        showBoardEffect('check');
      } else if (captured) {
        showBoardEffect('capture');
      }
    },
    [showBoardEffect],
  );

  useEffect(() => {
    computerSideRef.current = computerSide;
  }, [computerSide]);

  useEffect(() => {
    positionRef.current = game.position;
  });

  // 页面加载时恢复上次棋局
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as SavedGameState;
        if (Array.isArray(s.moves) && typeof s.startFen === 'string') {
          game.loadMoves(s.moves, s.startFen);
        }
        setComputerSide(s.computerSide === 'w' || s.computerSide === 'b' ? s.computerSide : null);
        setDifficulty(s.difficulty && Object.prototype.hasOwnProperty.call(DIFFICULTY_CONFIG, s.difficulty) ? s.difficulty : 'master');
        setFlipped(s.flipped === true);
      }
    } catch {
      // 存档损坏则忽略
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 每走一步自动存档（恢复完成前不写，避免覆盖存档）
  useEffect(() => {
    if (!restored || sandbox || demoMoves) return;
    try {
      const s: SavedGameState = {
        moves: game.moveHistory.map((m) => m.uci),
        startFen: game.baseFen,
        computerSide,
        difficulty,
        flipped,
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(s));
    } catch {
      // localStorage 不可用时忽略
    }
  }, [restored, game.moveHistory, game.baseFen, computerSide, difficulty, flipped, sandbox, demoMoves]);

  const playerAtBottom: 'w' | 'b' = flipped ? 'b' : 'w';
  // 沙盘起点索引：上一步最多回退到沙盘开始，不能退回实际对局历史
  const sandboxMinIndex = sandboxSnapshotRef.current?.index ?? -1;

  useEffect(() => {
    if (engine.connected) {
      prevFenRef.current = '';
      shallowFenRef.current = '';
    }
  }, [engine.connected]);

  useEffect(() => {
    if (editing || xqpOpen || reviewOpen || currentGameOver) return;
    if (demoMoves) return; // 沙盘自动演示中暂停引擎分析
    if (!showAnalysis) {
      prevFenRef.current = '';
      return;
    }
    if (!engineConnected) return;
    // 电脑回合不做分析；沙盘模式下双方都由玩家控制，红黑都分析
    if (!sandbox && computerSide && currentTurn === computerSide) return;
    const fen = currentFen;
    // 防抖 400ms：快速回退/走棋时只分析停稳后的最新局面，避免引擎排队卡死
    const timer = window.setTimeout(() => {
      if (fen !== prevFenRef.current) {
        analysePosition(fen);
        prevFenRef.current = fen;
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [currentFen, currentTurn, currentGameOver, showAnalysis, engineConnected, analysePosition, editing, xqpOpen, reviewOpen, computerSide, sandbox, demoMoves]);

  useEffect(() => {
    const res = engine.result;
    if (res?.best_move && res.fen === toFen(game.position) && !demoMoves) {
      setBestMoveArrow(parseUciMove(res.best_move));
    } else {
      setBestMoveArrow(null);
    }
  }, [engine.result, game.position, demoMoves]);

  useEffect(() => {
    if (editing || sandbox || xqpOpen || reviewOpen) return;
    const side = computerSideRef.current;
    if (!side || game.gameOver) return;
    if (game.currentIndex !== game.moveHistory.length - 1) return;
    if (game.position.turn !== side || animBusyRef.current || computerBusy.current) return;
    if (computerRetry >= 3) {
      setComputerError('电脑走棋失败，请手动走一步或点「新局」重试');
      return;
    }

    const task = ++computerTaskRef.current;
    const epoch = positionEpochRef.current;
    const fen = toFen(positionRef.current);
    const conf = DIFFICULTY_CONFIG[difficulty];
    const controller = new AbortController();
    let delay: number | null = null;
    const valid = () => task === computerTaskRef.current
      && epoch === positionEpochRef.current
      && fen === toFen(positionRef.current);
    computerBusy.current = true;
    setComputerThinking(true);
    const timer = window.setTimeout(() => controller.abort(), 15000);

    fetch('/api/analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen, depth: conf.depth, multipv: conf.multipv }),
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error('analysis failed');
        return r.json();
      })
      .then((data) => {
        if (!valid()) return;
        let best = pickMove(data, difficulty);
        if (best && !/^[a-i][0-9][a-i][0-9]$/.test(best)) best = undefined;
        delay = window.setTimeout(() => {
          if (!valid()) return;
          setComputerThinking(false);
          const current = gameRef.current;
          const before = positionRef.current;
          if (best && !current.tryMoveUci(best)) {
            const fallback = current.legalMoves();
            best = fallback.length > 0 ? fallback[Math.floor(Math.random() * fallback.length)] : undefined;
            if (best) current.tryMoveUci(best);
          }
          if (best) {
            const mv = parseUciMove(best);
            triggerMoveEffects(before, mv.from, mv.to);
            setComputerRetry(0);
            setComputerError(null);
            setLastMove(mv);
            return;
          }
          if (current.legalMoves().length === 0) {
            current.endGame(current.position.turn === 'w' ? '黑方胜' : '红方胜');
            setComputerRetry(0);
            setComputerError(null);
          } else {
            setComputerRetry((n) => Math.min(3, n + 1));
          }
        }, 600);
      })
      .catch(() => {
        if (!valid()) return;
        setComputerThinking(false);
        const current = gameRef.current;
        if (current.legalMoves().length === 0) {
          current.endGame(current.position.turn === 'w' ? '黑方胜' : '红方胜');
          setComputerRetry(0);
          setComputerError(null);
        } else {
          setComputerRetry((n) => Math.min(3, n + 1));
        }
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (task === computerTaskRef.current) computerBusy.current = false;
      });

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (delay !== null) window.clearTimeout(delay);
      if (task === computerTaskRef.current) {
        computerTaskRef.current += 1;
        computerBusy.current = false;
        setComputerThinking(false);
      }
    };
  }, [editing, sandbox, xqpOpen, reviewOpen, computerSide, difficulty, computerRetry, game.position, game.currentIndex, game.moveHistory.length, game.gameOver, animBusy, triggerMoveEffects]);

  const handleBoardMove = useCallback(
    (from: Square, to: Square): boolean => {
      const before = game.position;
      // 这一手在走棋记录里的下标：回退后再走棋会截断后续手，所以是 currentIndex + 1
      const moveIndex = game.currentIndex + 1;
      const ok = game.tryMove(from, to);
      if (ok) {
        positionEpochRef.current += 1;
        setComputerRetry(0);
        setComputerError(null);
        // 新走棋截断了该下标之后的历史：清掉那些手的质量徽章
        setGoodMoves((prev) => {
          const keys = Object.keys(prev);
          if (keys.length === 0) return prev;
          const next: Record<number, 'best' | 'good'> = {};
          let changed = false;
          for (const k of keys) {
            const idx = Number(k);
            if (idx < moveIndex) next[idx] = prev[idx];
            else changed = true;
          }
          return changed ? next : prev;
        });
        setAnimBusyNow(true);
        triggerMoveEffects(before, from, to);
        setLastMove({ from, to });
        setBestMoveArrow(null);
        setPreviewArrow(null);
        // 新走棋立即收起上一手的质量提示并作废仍在途的检查
        setMoveCheckMsg(null);
        moveCheckRequestRef.current += 1;
        // 走棋提醒：走棋后延迟分析该步质量（沙盘推演不检测）
        // 判定口径与智能复盘一致（与首选一致或 ≤15 分噪声=最佳 / ≤60 好棋 / ≤150 欠妥 / ≤300 失误 / >300 漏招），
        // 走出引擎首选直接判「最佳着法」（不再比较两次搜索的噪声分差），
        // 绝杀/困毙/强制杀棋单独识别，避免显示几万分的“分差”。
        if (moveCheck && !sandbox) {
          const fenBefore = toFen(before);
          const afterPos = applyMove(before, from, to);
          const fenAfter = toFen(afterPos);
          const playedUci = uciMove(from, to);
          const moverSide = before.turn;
          const terminal = isCheckmate(afterPos) ? '绝杀' : isStalemate(afterPos) ? '困毙' : null;
          const cached = bestRef.current;
          const request = ++moveCheckRequestRef.current;
          const epoch = positionEpochRef.current;
          // 新的走棋/回退/重开都会作废旧结果：request 随每次检查递增，epoch 随局面跳转递增
          const currentRequest = () => request === moveCheckRequestRef.current
            && epoch === positionEpochRef.current;
          if (moveCheckTimerRef.current !== null) window.clearTimeout(moveCheckTimerRef.current);
          moveCheckTimerRef.current = window.setTimeout(() => {
            void (async () => {
              try {
                let bestScore: number | null = null;
                let bestMove: string | null = null;
                if (!terminal && cached && cached.fen === fenBefore && cached.turn === moverSide) {
                  bestScore = cached.score;
                  bestMove = cached.bestMove;
                }
                if (!terminal && bestScore === null) {
                  const bRes = await fetch('/api/analysis', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fen: fenBefore, depth: 10, multipv: 1 }),
                  }).then((r) => r.json());
                  if (!currentRequest() || bRes?.lines?.[0]?.score_cp === undefined) return;
                  bestScore = bRes.lines[0].score_cp;
                  bestMove = typeof bRes.best_move === 'string' ? bRes.best_move : null;
                }
                const uciOk = (m: string | null): m is string => Boolean(m && /^[a-i][0-9][a-i][0-9]$/.test(m));
                const isBestMove = !terminal && uciOk(bestMove) && bestMove === playedUci;
                let afterCp: number | null = null;
                // 已是引擎首选：直接判最佳，不再做走后分析（省一次引擎搜索）
                if (!terminal && !isBestMove) {
                  const aRes = await fetch('/api/analysis', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fen: fenAfter, depth: 10, multipv: 1 }),
                  }).then((r) => r.json());
                  if (!currentRequest()) return;
                  const cp = aRes?.lines?.[0]?.score_cp;
                  if (cp === undefined) return; // 走后无有效评分：宁可不提示，也不误判
                  afterCp = cp;
                }
                if (!currentRequest()) return;
                const bestMoveCn = uciOk(bestMove) && bestMove !== playedUci
                  ? uciToChineseNotation(bestMove, fenBefore)
                  : undefined;
                const result = evaluateMoveQuality({
                  playedUci,
                  bestMove,
                  bestScore: bestScore ?? 0,
                  afterScore: afterCp,
                  afterTerminal: terminal,
                  bestMoveCn,
                });
                if (!result) return;
                if (result.tier) {
                  setGoodMoves((prev) => ({ ...prev, [moveIndex]: result.tier! }));
                }
                // 只有需要提醒的走法（欠妥/失误/漏招）才弹提示；
                // 最佳/好棋只在走棋记录里记徽章，不在开局等正常着法上反复弹窗打扰
                if (result.kind === 'inaccuracy' || result.kind === 'mistake' || result.kind === 'blunder') {
                  setMoveCheckMsg({ kind: result.kind, text: result.text });
                  if (moveCheckToastTimerRef.current !== null) window.clearTimeout(moveCheckToastTimerRef.current);
                  moveCheckToastTimerRef.current = window.setTimeout(() => {
                    if (request === moveCheckRequestRef.current) setMoveCheckMsg(null);
                  }, 2600);
                }
              } catch {
                // 分析失败不打断对局
              }
            })();
          }, 600);
        }
      }
      return ok;
    },
    [game, triggerMoveEffects, moveCheck, sandbox, setAnimBusyNow],
  );

  const clearState = () => {
    positionEpochRef.current += 1;
    computerTaskRef.current += 1;
    moveCheckRequestRef.current += 1;
    computerBusy.current = false;
    setComputerThinking(false);
    setLastMove(null);
    setBestMoveArrow(null);
    setPreviewArrow(null);
    setGoodMoves({});
    setMoveCheckMsg(null);
    prevFenRef.current = '';
    shallowFenRef.current = '';
    if (effectTimerRef.current !== null) window.clearTimeout(effectTimerRef.current);
    if (moveCheckTimerRef.current !== null) window.clearTimeout(moveCheckTimerRef.current);
    if (moveCheckToastTimerRef.current !== null) window.clearTimeout(moveCheckToastTimerRef.current);
    if (historyTimerRef.current !== null) window.clearTimeout(historyTimerRef.current);
    replayActiveRef.current = false;
    animBusyRef.current = false;
    setAnimBusy(false);
    setBoardEffect(null);
  };

  const handleNewGame = () => {
    game.reset();
    clearState();
    setComputerRetry(0);
    setComputerError(null);
    bestRef.current = null;
    setMoveCheckMsg(null);
    setCoachMessages([]);
    setCoachInput('');
    setCoachNonce((n) => n + 1);
  };

  // 弹窗确认：执方未变（仅调难度）不重开；变化则应用并重新开局
  const handleVsConfirm = (side: VsSide, newDifficulty: Difficulty) => {
    setSetupOpen(false);
    setDifficulty(newDifficulty);
    if (side === computerSide) return;
    setComputerSide(side);
    handleNewGame();
    setFlipped(side === 'w');
  };

  const handleXqpOpen = () => {
    stopAutoPlay();
    stopDemo();
    positionEpochRef.current += 1;
    setXqpOpen(true);
  };

  const handleReviewOpen = () => {
    stopAutoPlay();
    stopDemo();
    positionEpochRef.current += 1;
    setShowGameOver(false);
    setReviewOpen(true);
  };

  // 关闭复盘：清空分析缓存，返回对局后重新分析当前局面
  const handleReviewClose = () => {
    setReviewOpen(false);
    prevFenRef.current = '';
    shallowFenRef.current = '';
  };

  // 沙盘推演：进入时保存局面快照，退出时恢复原对局
  const enterSandbox = () => {
    positionEpochRef.current += 1;
    computerTaskRef.current += 1;
    computerBusy.current = false;
    setComputerThinking(false);
    sandboxSnapshotRef.current = {
      moves: game.moveHistory.map((m) => m.uci),
      startFen: game.baseFen,
      index: game.currentIndex,
    };
    setLastMove(null);
    setSandbox(true);
  };

  const exitSandbox = () => {
    const snap = sandboxSnapshotRef.current;
    stopAutoPlay();
    stopDemo();
    if (snap) {
      // 精确恢复到进入沙盘时的局面与回看位置（loadMoves 支持 targetIndex，无异步竞态）
      game.loadMoves(snap.moves, snap.startFen, snap.index);
    }
    sandboxSnapshotRef.current = null;
    positionEpochRef.current += 1;
    setLastMove(null);
    setSandbox(false);
  };

  const demoStepTimerRef = useRef<number | null>(null);
  const demoTaskRef = useRef(0);
  const demoMovesRef = useRef<string[]>([]);
  const demoStepRef = useRef(0);
  // 始终持有最新 handleBoardMove（带滑动动画；useCallback 随局面更新，渲染期同步到 ref）
  const handleBoardMoveRef = useRef<((from: Square, to: Square) => boolean) | null>(null);
  handleBoardMoveRef.current = handleBoardMove;

  const stopDemo = () => {
    demoTaskRef.current += 1;
    if (demoStepTimerRef.current !== null) {
      window.clearTimeout(demoStepTimerRef.current);
      demoStepTimerRef.current = null;
    }
    demoMovesRef.current = [];
    demoStepRef.current = 0;
    setDemoMoves(null);
  };

  const stepDemo = (i: number, task: number) => {
    if (task !== demoTaskRef.current) return;
    const moves = demoMovesRef.current;
    if (i >= moves.length) {
      stopDemo();
      return;
    }
    const mv = parseUciMove(moves[i]);
    if (!handleBoardMoveRef.current?.(mv.from, mv.to)) {
      stopDemo();
      return;
    }
    demoStepRef.current = i + 1;
    demoStepTimerRef.current = window.setTimeout(() => stepDemo(i + 1, task), 1500);
  };

  // 教练推演 → 一键进入沙盘并定时逐步演示；演示中再次点击则清除之前模拟重新开始
  const handleDemoMoves = (moves: string[], fromCurrentPosition = false) => {
    if (moves.length === 0) return;
    stopAutoPlay();
    stopDemo();
    positionEpochRef.current += 1;
    if (sandboxSnapshotRef.current) {
      if (!fromCurrentPosition) {
        // 教练演示从沙盘起点重播；候选线试演则从当前分析局面开始
        const snap = sandboxSnapshotRef.current;
        game.loadMoves(snap.moves, snap.startFen, snap.index);
      }
    } else {
      sandboxSnapshotRef.current = {
        moves: game.moveHistory.map((m) => m.uci),
        startFen: game.baseFen,
        index: game.currentIndex,
      };
    }
    demoMovesRef.current = moves;
    demoStepRef.current = 0;
    demoFenRef.current = game.currentFen();
    setLastMove(null);
    setPreviewArrow(null);
    setSandbox(true);
    setDemoMoves(moves);
    // 首次进入 300ms 后走第一步，之后每 1.5s 一步
    const task = demoTaskRef.current;
    demoStepTimerRef.current = window.setTimeout(() => stepDemo(0, task), 300);
  };

  const handleAnalysisDemoMoves = (moves: string[]) => handleDemoMoves(moves, true);

  // 棋谱库「导出到对局」：把当前局面与整份棋谱走法交回主对局——走棋记录保留整个棋谱
  // （可回看、可用 ▶ 一步步走完后续手），棋盘停在被复盘的那一步；
  // 同时关闭人机对战，否则电脑会在导出后立刻接手，没法先编辑局面或自己走后续手。
  const handleXqpExport = (b: ExportBook) => {
    // 存浏览器本地（与 xqp.json 同构，最新一份），不写回仓库文件
    try {
      localStorage.setItem(XQP_EXPORT_KEY, JSON.stringify({ ...b, savedAt: Date.now() }));
    } catch {
      // localStorage 不可用时忽略
    }
    stopAutoPlay();
    stopDemo();
    sandboxSnapshotRef.current = null;
    setSandbox(false);
    clearState();
    game.loadMoves(b.moves, b.fen, b.index);
    setComputerSide(null);
    setFlipped(false);
    setComputerRetry(0);
    setComputerError(null);
    setXqpOpen(false);
  };

  // 沙盘上一步/下一步：带滑动动画（按被回退/前进的走法触发反向/正向动画）；
  // 动画进行中忽略新的点击，等位移结束再响应
  const stepSandbox = (dir: 1 | -1) => {
    if (animBusyRef.current) return; // 上一步动画未结束，忽略本次点击
    stopAutoPlay();
    stopDemo();
    if (dir < 0) {
      if (game.currentIndex <= sandboxMinIndex) return;
      const move = game.moveHistory[game.currentIndex];
      if (!move) return;
      setAnimBusyNow(true);
      positionEpochRef.current += 1;
      game.goToMove(game.currentIndex - 1);
      const mv = parseUciMove(move.uci);
      setLastMove({ from: mv.to, to: mv.from }); // 棋子从落点滑回起点
    } else {
      const target = game.currentIndex + 1;
      const move = game.moveHistory[target];
      if (!move) return;
      setAnimBusyNow(true);
      positionEpochRef.current += 1;
      game.goToMove(target);
      const mv = parseUciMove(move.uci);
      setLastMove({ from: mv.from, to: mv.to }); // 棋子从起点滑向落点
    }
  };

  const handleEditorConfirm = (fen: string) => {
    game.reset(fen);
    clearState();
    setEditing(false);
    setCoachMessages([]);
    setCoachInput('');
    setCoachNonce((n) => n + 1);
  };

  // ---- 可复用面板（桌面双栏 / 移动端 Tab 共用） ----
  const boardArea = (
    <>
      {sandbox && (
        <div className="sandbox-bar">
          <span className="sandbox-title">🏖 沙盘<span className="sandbox-title-sub">推演</span></span>
          {demoMoves ? (
            <span className="sandbox-hint demoing">
              ▶ 自动演示中…（{demoStepRef.current}/{demoMoves.length}）
            </span>
          ) : (
            <span className="sandbox-hint">可自由控制红黑双方走棋</span>
          )}
          <div className="sandbox-actions">
            <button className="sandbox-btn exit" onClick={exitSandbox}>退出</button>
            <button
              className={`sandbox-btn autoplay${autoPlay ? ' on' : ''}`}
              onClick={autoPlay ? stopAutoPlay : startAutoPlay}
              title="引擎替双方自动推演到终局"
            >
              {autoPlay ? '停止' : '自动推演'}
            </button>
            <button
              className="sandbox-btn"
              onClick={() => stepSandbox(-1)}
              disabled={game.currentIndex <= sandboxMinIndex}
              title="上一步"
            >
              ◀ <span className="sb-step-label">上一步</span>
            </button>
            <button
              className="sandbox-btn"
              onClick={() => stepSandbox(1)}
              disabled={game.currentIndex >= game.moveHistory.length - 1}
              title="下一步"
            >
              <span className="sb-step-label">下一步</span> ▶
            </button>
          </div>
        </div>
      )}
      <div className={`board-wrap${sandbox ? ' sandbox-on' : ''}`}>
        <Board
          board={game.position.board}
          onMove={handleBoardMove}
          legalTargets={game.legalTargets}
          bestMoveArrow={showAnalysis
            ? (previewArrow?.fen === currentFen ? previewArrow : bestMoveArrow)
            : null}
          lastMove={lastMove}
          flipped={flipped}
          onAnimDone={handleAnimDone}
          theme={boardTheme}
          turn={sandbox ? undefined : game.position.turn}
        />
        {boardEffect && (
          <BoardEffect key={boardEffect.key} kind={boardEffect.kind} />
        )}
        {moveCheckMsg && (
          <div className={`move-check-toast ${moveCheckMsg.kind}`}>{moveCheckMsg.text}</div>
        )}
        {showGameOver && game.gameOver && !sandbox && (
          <div
            className={`game-over-banner ${
              game.gameOver.includes('红方胜')
                ? 'red-win'
                : game.gameOver.includes('黑方胜')
                  ? 'black-win'
                  : 'draw'
            }`}
            role="dialog"
            aria-modal="true"
          >
            <div className="game-over-particles" aria-hidden>
              {Array.from({ length: 14 }).map((_, i) => {
                const angle = (i / 14) * Math.PI * 2;
                return (
                  <span
                    key={i}
                    style={
                      {
                        '--dx': `${Math.cos(angle) * 66}px`,
                        '--dy': `${Math.sin(angle) * 66}px`,
                        '--delay': `${0.28 + i * 0.025}s`,
                      } as React.CSSProperties
                    }
                  />
                );
              })}
            </div>
            <span className="game-over-piece">
              {game.gameOver.includes('红方胜')
                ? '帅'
                : game.gameOver.includes('黑方胜')
                  ? '将'
                  : '和'}
            </span>
            <div className="game-over-title">{game.gameOver}</div>
            <div className="game-over-sub">
              {isCheckmate(game.position)
                ? '绝杀'
                : isStalemate(game.position)
                  ? '困毙'
                  : '和棋'} · 第 {Math.floor((game.currentIndex + 1) / 2) + 1} 回合
            </div>
            <div className="game-over-actions">
              <button className="cancel" onClick={() => setShowGameOver(false)}>
                取消
              </button>
              <button className="cancel" onClick={handleReviewOpen}>
                📊 复盘本局
              </button>
              <button className="rematch" onClick={handleNewGame}>
                再开一局
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );

  const infoPanel = (
    <div className="vs-card">
      <div className="vs-status">
        <span className="turn-indicator">
          <span className={`turn-dot ${game.position.turn === 'w' ? 'red' : 'black'}`} />
          <span className={`turn-text ${game.position.turn === 'w' ? 'red' : 'black'}`}>
            {game.position.turn === 'w' ? '红方' : '黑方'}轮走
          </span>
          {(isCheckmate(game.position) || isStalemate(game.position)) && (
            <span className="status-badge mate">绝杀</span>
          )}
        </span>
        <span className="round-badge">
          第 {Math.floor((game.currentIndex + 1) / 2) + 1} 回合
        </span>
      </div>
      <button
        className="toolbar-btn vs-row"
        onClick={() => setSetupOpen(true)}
        title="设置人机对战"
        disabled={sandbox}
      >
        <span className="vs-title">下棋模式</span>
        {computerSide && (
          <span className="vs-sub">
            电脑{computerSide === 'w' ? '执红' : '执黑'} · {DIFF_LABELS[difficulty]}
          </span>
        )}
      </button>
      <div className="vs-actions">
        <button
          className="toolbar-btn primary"
          onClick={handleNewGame}
          title="开始新对局"
          disabled={sandbox}
        >
          新局
        </button>
        <button
          className="toolbar-btn"
          onClick={handleXqpOpen}
          title="棋谱库：杀法与布局经典棋谱复盘"
        >
          📖 棋谱库
        </button>
        <button
          className="toolbar-btn"
          onClick={handleReviewOpen}
          title="智能复盘：引擎逐手评分本局，定位关键漏招与最佳替代着法"
          disabled={sandbox || game.moveHistory.length === 0}
        >
          📊 复盘
        </button>
        <button
          className={`toolbar-btn sandbox${sandbox ? ' active' : ''}`}
          onClick={sandbox ? exitSandbox : enterSandbox}
          title="沙盘推演"
        >
          🏖 沙盘
        </button>
        <button
          className={`toolbar-btn move-check${moveCheck ? ' active' : ''}`}
          onClick={() => setMoveCheck((v) => !v)}
          title="走棋提醒：每步与最优解差距超过 150 分时给出提示"
        >
          💡 走棋提醒
        </button>
        <button
          className={`toolbar-btn more-toggle${moreOpen ? ' active' : ''}`}
          onClick={() => setMoreOpen((v) => !v)}
          title="编辑局面、棋盘样式、翻转棋盘"
          aria-expanded={moreOpen}
        >
          ⚙️ 更多 {moreOpen ? '▴' : '▾'}
        </button>
      </div>
      {moreOpen && (
        <div className="vs-actions vs-actions-more">
          <button
            className="toolbar-btn"
            onClick={() => setEditing(true)}
            title="编辑局面"
            disabled={sandbox}
          >
            编辑局面
          </button>
          <button
            className="toolbar-btn"
            onClick={() => setStyleOpen(true)}
            title="棋盘样式"
          >
            🎨 棋盘样式
          </button>
          <button
            className="toolbar-btn"
            onClick={() => setFlipped(f => !f)}
            title="翻转棋盘"
          >
            ↻ 翻转棋盘
          </button>
        </div>
      )}
      {computerError && (
        <div className="computer-error">{computerError}</div>
      )}
    </div>
  );

  const coachPanel = (
    <CoachPanel
      key={coachNonce}
      fen={demoMoves ? demoFenRef.current : game.currentFen()}
      messages={coachMessages}
      setMessages={setCoachMessages}
      input={coachInput}
      setInput={setCoachInput}
      historyCn={game.moveHistory
        .map((m, i) => {
          const before = i === 0 ? game.baseFen : game.moveHistory[i - 1].fen;
          return uciToChineseNotation(m.uci, before);
        })
        .join(' ')}
      playerAtBottom={playerAtBottom}
      onDemoMoves={handleDemoMoves}
    />
  );

  const analysisPanel = (
    <AnalysisPanel
      info={engine.info}
      lines={engine.lines}
      analysing={engine.analysing}
      connected={engine.connected}
      fen={game.currentFen()}
      computerTurn={computerThinking && !computerError}
      gameOver={game.gameOver}
      enabled={showAnalysis}
      onToggleEnabled={setShowAnalysis}
      shallow={engine.shallow}
      ratesEnabled={showRates}
      onToggleRates={setShowRates}
      onPreviewMove={handlePreviewMove}
      onDemoMoves={handleAnalysisDemoMoves}
      error={engine.error}
      onRetry={handleAnalysisRetry}
    />
  );

  // 走棋记录回退/前进：导航步进（◀▶，animate=true）强制滑动动画并锁定（等位移结束才能再点）；
  // 步进跨步（人机吸附）逐手回放，每一手都动画；列表点击非相邻跳转直接瞬移
  const historyGoTo = (index: number, animate = false) => {
    const cur = game.currentIndex;
    if (index === cur) return;
    if (animBusyRef.current) return; // 单步动画/回放链未结束，忽略本次点击
    positionEpochRef.current += 1;
    const adjacent = Math.abs(index - cur) === 1;
    if (!animate && !adjacent) {
      // 列表点击非相邻跳转：直接切到目标局面，不带动画
      game.goToMove(index);
      setLastMove(null);
      setAnimBusyNow(false);
      return;
    }
    if (animate && !adjacent) {
      // 步进跨步（人机吸附）：逐手回放，每手带滑动动画，链期间锁定
      setAnimBusyNow(true);
      replayActiveRef.current = true;
      const step = (i: number) => {
        const done = index < cur ? i <= index : i > index;
        if (done) {
          replayActiveRef.current = false;
          setAnimBusyNow(false);
          return;
        }
        const move = game.moveHistory[i];
        if (!move) {
          replayActiveRef.current = false;
          setAnimBusyNow(false);
          return;
        }
        if (index < cur) {
          game.goToMove(i - 1);
          const mv = parseUciMove(move.uci);
          setLastMove({ from: mv.to, to: mv.from });
        } else {
          game.goToMove(i);
          const mv = parseUciMove(move.uci);
          setLastMove({ from: mv.from, to: mv.to });
        }
        historyTimerRef.current = window.setTimeout(
          () => step(index < cur ? i - 1 : i + 1),
          500,
        );
      };
      step(index < cur ? cur : cur + 1);
      return;
    }
    // 相邻一步：带滑动动画（动画完成后 onAnimDone 解锁）
    const animIdx = index < cur ? index + 1 : index;
    const move = game.moveHistory[animIdx];
    if (!move) return;
    setAnimBusyNow(true);
    game.goToMove(index);
    const mv = parseUciMove(move.uci);
    setLastMove(index < cur ? { from: mv.to, to: mv.from } : { from: mv.from, to: mv.to });
  };

  const historyPanel = (
    <MoveHistory
      moves={game.moveHistory}
      currentIndex={game.currentIndex}
      startFen={game.baseFen}
      onGoTo={historyGoTo}
      stepByTurn={!!computerSide}
      humanIsRed={computerSide !== 'w'}
      disabled={!!demoMoves || sandbox}
      goodMoves={goodMoves}
    />
  );

  const dialogs = (
    <>
      {setupOpen && (
        <VsComputerDialog
          currentSide={computerSide}
          currentDifficulty={difficulty}
          onConfirm={handleVsConfirm}
          onClose={() => setSetupOpen(false)}
        />
      )}
      {styleOpen && (
        <BoardThemeDialog
          currentId={boardThemeId}
          onSelect={(id) => { setBoardThemeId(id); setStyleOpen(false); }}
          onClose={() => setStyleOpen(false)}
        />
      )}
    </>
  );

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-seal">弈</span>
          <div className="brand-text">
            <h1 className="app-title">象棋智教</h1>
            <span className="brand-sub">Xiangqi Academy</span>
          </div>
        </div>
        <div className="header-status">
          {!isMobile && (
            <button
              className={`stack-view-btn${stackView ? ' active' : ''}`}
              onClick={() => setStackView((v) => !v)}
              title="棋盘大屏：功能栏纵向排列，棋盘最大化展示"
            >
              🖥 棋盘大屏
            </button>
          )}
          <span className={`engine-pill${engine.connected ? ' on' : ''}`} title="棋力引擎">
            <i className="engine-dot" />
            {engine.connected
              ? `${engine.engineName ?? '引擎'} 在线`
              : '引擎连接中'}
          </span>
        </div>
      </header>

      <main className={`app-main${isMobile ? ' mobile' : ''}`}>
        {reviewOpen ? (
          <ReviewView
            baseFen={game.baseFen}
            moves={reviewMoves}
            result={game.gameOver}
            theme={boardTheme}
            onClose={handleReviewClose}
          />
        ) : xqpOpen ? (
          <XqpView
            onClose={() => setXqpOpen(false)}
            theme={boardTheme}
            onExportToGame={handleXqpExport}
          />
        ) : editing ? (
          <BoardEditor
            onConfirm={handleEditorConfirm}
            onCancel={() => setEditing(false)}
            theme={boardTheme}
          />
        ) : isMobile ? (
          <>
            <div className="board-column">
              <div className="mobile-topbar">
                <span className="turn-indicator">
                  <span className={`turn-dot ${game.position.turn === 'w' ? 'red' : 'black'}`} />
                  <span className={`turn-text ${game.position.turn === 'w' ? 'red' : 'black'}`}>
                    {game.position.turn === 'w' ? '红方' : '黑方'}轮走
                  </span>
                </span>
                <span className="round-badge">
                  第 {Math.floor((game.currentIndex + 1) / 2) + 1} 回合
                </span>
                {showRates && (
                  <MobileWinRate
                    fen={game.currentFen()}
                    gameOver={game.gameOver}
                    shallow={engine.shallow}
                    computerTurn={computerThinking && !computerError}
                  />
                )}
              </div>
              {boardArea}
            </div>
            <div className="mobile-panel">
              {mobileTab === 'menu' && infoPanel}
              <div hidden={mobileTab !== 'coach'}>{coachPanel}</div>
              {mobileTab === 'analysis' && analysisPanel}
              {mobileTab === 'history' && historyPanel}
            </div>
            <div className="mobile-tabs">
              <button
                className={`mobile-tab${mobileTab === 'menu' ? ' active' : ''}`}
                onClick={() => setMobileTab('menu')}
              >
                <span className="mobile-tab-icon">📋</span>菜单
              </button>
              <button
                className={`mobile-tab${mobileTab === 'coach' ? ' active' : ''}`}
                onClick={() => setMobileTab('coach')}
              >
                <span className="mobile-tab-icon">🤖</span>教练
              </button>
              <button
                className={`mobile-tab${mobileTab === 'analysis' ? ' active' : ''}`}
                onClick={() => setMobileTab('analysis')}
              >
                <span className="mobile-tab-icon">⚡</span>分析
              </button>
              <button
                className={`mobile-tab${mobileTab === 'history' ? ' active' : ''}`}
                onClick={() => setMobileTab('history')}
              >
                <span className="mobile-tab-icon">📜</span>棋谱
              </button>
            </div>
            {dialogs}
          </>
        ) : (
          <div className={`play-layout${stackView ? ' stack' : ''}`}>
            <div className="board-column">
              {boardArea}
              {coachPanel}
            </div>
            <div className="side-column">
              {infoPanel}
              {analysisPanel}
              {historyPanel}
            </div>
            {dialogs}
          </div>
        )}
      </main>
    </div>
  );
}

/** 移动端棋盘上方的实时胜率（紧凑条） */
function MobileWinRate({ fen, gameOver, shallow, computerTurn }: {
  fen: string;
  gameOver: string | null;
  shallow: ShallowScore | null;
  computerTurn: boolean;
}) {
  const rates = gameOver
    ? terminalRates(gameOver)
    : shallow && shallow.fen === fen
      ? winRates(shallow)
      : null;
  return (
    <div className="mobile-winrate">
      {rates ? (
        <WinRateBar red={rates.red} draw={rates.draw} black={rates.black} compact />
      ) : (
        <span className="mobile-winrate-empty">{computerTurn ? '电脑走棋中…' : '胜率分析中…'}</span>
      )}
    </div>
  );
}
