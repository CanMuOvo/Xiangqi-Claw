import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Board as BoardType, PieceChar, Square } from '../../lib/fen';
import { isRedPiece } from '../../lib/fen';
import { BOARD_THEMES, themeVars, type BoardTheme } from '../../lib/boardThemes';
import './Board.css';

const CELL = 64;
const PAD = 40;
const BOARD_W = CELL * 8;
const BOARD_H = CELL * 9;
const SVG_W = BOARD_W + PAD * 2;
const SVG_H = BOARD_H + PAD * 2;

const PIECE_NAMES: Record<string, string> = {
  R: '車', N: '馬', B: '相', A: '仕', K: '帥', C: '炮', P: '兵',
  r: '車', n: '馬', b: '象', a: '士', k: '將', c: '砲', p: '卒',
};

interface Props {
  board: BoardType;
  onMove?: (from: Square, to: Square) => void;
  legalTargets?: (sq: Square) => Square[];
  bestMoveArrow?: { from: Square; to: Square } | null;
  lastMove?: { from: Square; to: Square } | null;
  flipped?: boolean;
  /** 全部走子动画播放完毕时回调（用于外部等待动画结束） */
  onAnimDone?: () => void;
  /** 推演画线（拖动）与正常走棋（单击）共存，无需模式开关 */
  theme?: BoardTheme;
  /** 当前轮走方：下子的一方只能抬起自己的棋子 */
  turn?: 'w' | 'b';
}

function toX(col: number) { return PAD + col * CELL; }
function toY(row: number) { return PAD + row * CELL; }

function Board({
  board,
  onMove,
  legalTargets,
  bestMoveArrow,
  lastMove,
  flipped = false,
  onAnimDone,
  theme = BOARD_THEMES[0],
  turn,
}: Props) {
  const [selected, setSelected] = useState<Square | null>(null);
  const [targets, setTargets] = useState<Square[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  // 走子滑动动画：rAF 逐帧插值
  const [anim, setAnim] = useState<{
    piece: PieceChar;
    from: Square;
    to: Square;
    t: number;
  } | null>(null);
  const boardRef = useRef(board);
  boardRef.current = board;
  // 上一帧局面：用于在 lastMove 变化时识别落点原本是否有对方棋子（吃子）
  const prevBoardRef = useRef(board);
  // 当前走棋的被吃子（供"飞离"动画渲染）；非吃子/新局为 null
  const captureRef = useRef<{ piece: PieceChar; at: Square; from: Square } | null>(null);
  const animQueueRef = useRef<{ piece: PieceChar; from: Square; to: Square }[]>([]);
  const playingRef = useRef(false);
  const rafRef = useRef(0);
  // 走子动画脱离 React 渲染：rAF 直接更新动画棋子的 DOM transform，避免每帧重渲染整棵 SVG
  const animTRef = useRef(0);
  const animPieceRef = useRef<SVGGElement | null>(null);
  const ghostRef = useRef<SVGGElement | null>(null);
  const impactRingRef = useRef<SVGCircleElement | null>(null);
  const flippedRef = useRef(flipped);
  flippedRef.current = flipped;
  // 最近一次动画是否已完成：完成后停止"渲染期派生初始动画"（lastMove 保留给上一步标记）
  const animFinishedRef = useRef(true);
  // 渲染期同步：识别"新的动画请求"（lastMove 变化）并立即置 animFinished=false，
  // 避免首帧（useLayoutEffect 运行前）派生动画不生效导致棋子瞬移
  const lastMoveRef = useRef(lastMove);
  if (lastMove !== lastMoveRef.current) {
    // 新走棋才需要交棒给动画（隐藏落点子棋）；lastMove 变 null（新局/清局）
    // 直接置「已完成」，队列清空由下方 layout effect 负责
    animFinishedRef.current = lastMove === null;
    // 吃子检测：上一帧局面在落点有棋子且与落子不同 → 记录被吃子。
    // 合法走法的落点要么为空要么为对方棋子，故 prevPiece 存在即吃子；
    // 退回/瞬移（lastMove 为 null 或落点原为空）不会误判
    if (lastMove) {
      const prevPiece = prevBoardRef.current[lastMove.to.row][lastMove.to.col];
      const mover = board[lastMove.to.row][lastMove.to.col];
      captureRef.current = prevPiece && prevPiece !== mover
        ? { piece: prevPiece, at: lastMove.to, from: lastMove.from }
        : null;
    } else {
      captureRef.current = null;
    }
    lastMoveRef.current = lastMove;
  }
  prevBoardRef.current = board;
  const onAnimDoneRef = useRef(onAnimDone);
  onAnimDoneRef.current = onAnimDone;
  // 动画看门狗定时器（rAF 中断时强制完成动画，防 playingRef 卡死）
  const watchdogRef = useRef<number | null>(null);

  const playNext = useCallback(() => {
    if (playingRef.current) return;
    const next = animQueueRef.current.shift();
    if (!next) return;
    playingRef.current = true;
    // 新动画开始：重置"动画完成"标志。上一个动画完成时会置 true，
    // 若不重置，排队中的新动画播放期间落点不会隐藏 → 落点棋子闪现后插值再滑来
    animFinishedRef.current = false;
    const { piece, from, to } = next;
    // 动画时钟以首个 rAF 时间戳为起点：rAF 时间戳是帧开始时间，可能早于提交时的
    // performance.now()，直接相减会得到负进度，首帧把棋子甩到起点反方向再弹回
    let start: number | null = null;
    // 按走子距离定速（每格约 140ms，视觉速度恒定，避免长短距离看起来快慢不一）
    const dist = Math.hypot(to.row - from.row, to.col - from.col);
    const dur = Math.min(600, Math.max(200, dist * 140));
    const dispRow = (r: number) => (flippedRef.current ? 9 - r : r);
    const dispCol = (c: number) => (flippedRef.current ? 8 - c : c);
    // 逐帧只改动画棋子的 transform，不触发 React 渲染
    const updateDom = (t: number) => {
      const ease = 1 - Math.pow(1 - t, 3);
      const x0 = toX(dispCol(from.col));
      const y0 = toY(dispRow(from.row));
      const dx = (toX(dispCol(to.col)) - x0) * ease;
      const dy = (toY(dispRow(to.row)) - y0) * ease;
      // CSS transform 由合成线程处理（配合 will-change），滤镜只需栅格化一次
      animPieceRef.current?.style.setProperty('transform', `translate(${dx}px, ${dy}px)`);

      const cap = captureRef.current;
      const ghost = ghostRef.current;
      if (ghost && cap && cap.at.row === to.row && cap.at.col === to.col) {
        const gx = toX(dispCol(cap.at.col));
        const gy = toY(dispRow(cap.at.row));
        const fx = toX(dispCol(cap.from.col));
        const fy = toY(dispRow(cap.from.row));
        let dx = gx - fx;
        let dy = gy - fy;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const k = Math.max(0, (t - 0.5) / 0.5);
        const e = k * k;
        const knock = CELL * 1.1 * e;
        const scale = 1 - 0.55 * e;
        const rot = 24 * e * (dx >= 0 ? 1 : -1);
        ghost.setAttribute(
          'transform',
          `translate(${gx + dx * knock} ${gy + dy * knock}) rotate(${rot}) scale(${scale})`,
        );
        ghost.setAttribute('opacity', String(1 - e));
        const ring = impactRingRef.current;
        if (ring) {
          const rk = Math.max(0, (t - 0.6) / 0.4);
          if (rk > 0 && rk < 1) {
            ring.setAttribute('r', String(CELL * (0.42 + 0.55 * rk)));
            ring.setAttribute('opacity', String((1 - rk) * 0.7));
          } else {
            ring.setAttribute('opacity', '0');
          }
        }
      }
    };
    // 动画看门狗：rAF 被系统节流/中断（手机切后台、低功耗模式）时，
    // playingRef 会一直卡 true，导致后续动画永远无法启动（表现为棋子瞬移）。
    // 每帧续命，rAF 停止后超时强制完成并复位。
    const armWatchdog = () => {
      if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current);
      watchdogRef.current = window.setTimeout(() => {
        if (playingRef.current) {
          cancelAnimationFrame(rafRef.current);
          playingRef.current = false;
          animFinishedRef.current = true;
          setAnim(null);
          animQueueRef.current = [];
          onAnimDoneRef.current?.();
        }
      }, 500);
    };
    const tick = (now: number) => {
      // 看门狗已强制定格（rAF 长时间未回调）：丢弃残留帧，避免静止落点子与动画子叠显
      if (!playingRef.current) return;
      if (start === null) start = now;
      const t = Math.max(0, Math.min(1, (now - start) / dur));
      animTRef.current = t;
      updateDom(t);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
        armWatchdog();
      } else {
        if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
        setAnim(null);
        animFinishedRef.current = true; // 动画完成
        playingRef.current = false;
        playNext();
        // 必须「队列已空 且 没有动画在播」才算全部播完：playNext 刚启动下一手时
        // 队列已空但动画仍在播，此时回调会让上层提前解锁（误以为位移结束 → 落点错位）
        if (!playingRef.current && animQueueRef.current.length === 0) {
          onAnimDoneRef.current?.();
        }
      }
    };
    // 同步设置初始帧（t=0）：局面已更新（目标格有子），若等 rAF 下一帧
    // 会有一整帧渲染 anim 为空 → 目标格棋子闪现一帧
    armWatchdog();
    animTRef.current = 0;
    setAnim({ piece, from, to, t: 0 });
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  // 动画在绘制前同步启动（useLayoutEffect）：避免"局面已更新但 anim 未设置"的闪现帧
  useLayoutEffect(() => {
    // 新局/清局：丢弃排队中的旧走子动画，避免旧队列在新局面下回放（棋子乱飞）
    if (!lastMove) {
      cancelAnimationFrame(rafRef.current);
      if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
      animQueueRef.current = [];
      playingRef.current = false;
      animFinishedRef.current = true;
      setAnim(null);
      return;
    }
    if (animFinishedRef.current) return;
    const { from, to } = lastMove;
    const piece = boardRef.current[to.row][to.col];
    if (!piece) {
      // 没有棋子可动（如跨多手跳转/非法动画目标）：解锁等待方，避免动画锁永久挂起
      animFinishedRef.current = true;
      onAnimDoneRef.current?.();
      return;
    }
    animFinishedRef.current = false; // 新走棋：动画未完成
    animQueueRef.current.push({ piece, from, to });
    playNext();
  }, [lastMove, playNext]);

  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current);
    if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current);
    animQueueRef.current = [];
    playingRef.current = false;
  }, []);

  useEffect(() => {
    setSelected(null);
    setTargets((prev) => (prev.length === 0 ? prev : []));
  }, [board]);

  const displayRow = (r: number) => flipped ? 9 - r : r;
  const displayCol = (c: number) => flipped ? 8 - c : c;

  const handleClick = useCallback(
    (row: number, col: number) => {
      const piece = board[row][col];
      if (selected) {
        if (row === selected.row && col === selected.col) {
          setSelected(null);
          setTargets([]);
          return;
        }
        // 点另一个我方棋子：切换选中（原棋子落下、新棋子抬起，同时动画）
        const selectedPiece = board[selected.row][selected.col];
        if (piece && selectedPiece && isRedPiece(piece) === isRedPiece(selectedPiece)) {
          setSelected({ row, col });
          if (legalTargets) setTargets(legalTargets({ row, col }));
          return;
        }
        if (onMove) onMove(selected, { row, col });
        setSelected(null);
        setTargets([]);
      } else if (piece && (!turn || isRedPiece(piece) === (turn === 'w'))) {
        // 只能抬起当前轮走方自己的棋子
        setSelected({ row, col });
        if (legalTargets) setTargets(legalTargets({ row, col }));
      }
    },
    [board, selected, onMove, legalTargets, turn],
  );

  const renderGrid = () => {
    const lines: React.JSX.Element[] = [];
    const stroke = { stroke: theme.line };
    for (let r = 0; r < 10; r++) {
      lines.push(
        <line key={`h${r}`}
          x1={toX(0)} y1={toY(r)} x2={toX(8)} y2={toY(r)}
          className="board-line" style={stroke}
        />,
      );
    }
    for (let c = 0; c < 9; c++) {
      if (c === 0 || c === 8) {
        lines.push(
          <line key={`v${c}`}
            x1={toX(c)} y1={toY(0)} x2={toX(c)} y2={toY(9)}
            className="board-line" style={stroke}
          />,
        );
      } else {
        lines.push(
          <line key={`vt${c}`}
            x1={toX(c)} y1={toY(0)} x2={toX(c)} y2={toY(4)}
            className="board-line" style={stroke}
          />,
        );
        lines.push(
          <line key={`vb${c}`}
            x1={toX(c)} y1={toY(5)} x2={toX(c)} y2={toY(9)}
            className="board-line" style={stroke}
          />,
        );
      }
    }
    // Palace diagonals
    lines.push(
      <line key="pd1" x1={toX(3)} y1={toY(0)} x2={toX(5)} y2={toY(2)} className="board-line" style={stroke} />,
      <line key="pd2" x1={toX(5)} y1={toY(0)} x2={toX(3)} y2={toY(2)} className="board-line" style={stroke} />,
      <line key="pd3" x1={toX(3)} y1={toY(7)} x2={toX(5)} y2={toY(9)} className="board-line" style={stroke} />,
      <line key="pd4" x1={toX(5)} y1={toY(7)} x2={toX(3)} y2={toY(9)} className="board-line" style={stroke} />,
    );
    return lines;
  };

  // 拟真木纹：木色渐变 + 纤维条纹/细颗粒 feTurbulence + 疏密不一的年轮弧线
  const renderWoodRings = () => {
    // 年轮位置系数 + 起伏幅度：手工排布出疏密不均、深浅交替的整板年轮
    const specs: Array<[number, number]> = [
      [0.10, 5], [0.34, 9], [0.44, 6], [0.72, 12], [0.83, 7], [1.06, 10],
    ];
    const top = PAD - CELL / 2;
    const h = BOARD_H + CELL;
    return (
      <g>
        {specs.map(([k, amp], i) => {
          const y = top + k * h;
          return (
            <path key={`ring${i}`}
              d={`M ${toX(0)} ${y} C ${toX(2)} ${y - amp} ${toX(6)} ${y + amp} ${toX(8)} ${y}`}
              className="wood-ring"
              style={{ stroke: theme.line, opacity: theme.ringOpacity * (1 - (i % 2) * 0.5) }}
            />
          );
        })}
      </g>
    );
  };

  const renderRiver = () => (
    <text
      x={SVG_W / 2}
      y={toY(4.5)}
      className="river-text"
      textAnchor="middle"
      dominantBaseline="middle"
      style={{ fill: theme.line }}
    >
      <tspan>楚 河</tspan>
      <tspan dx={CELL * 2.75}>漢 界</tspan>
    </text>
  );

  const renderHighlights = () => {
    const elems: React.JSX.Element[] = [];
    if (lastMove) {
      // 起子格：小实心白点 + 外层细圆环
      const fx = toX(displayCol(lastMove.from.col));
      const fy = toY(displayRow(lastMove.from.row));
      elems.push(
        <circle key="lm-from-dot" cx={fx} cy={fy} r={CELL * 0.12} className="lm-from-dot" />,
        <circle key="lm-from-ring" cx={fx} cy={fy} r={CELL * 0.24} className="lm-from-ring" />,
      );
      // 落子格白环：仅在走子动画播放完毕后显示，与落子瞬间同步亮起
      if (!anim) {
        const tx = toX(displayCol(lastMove.to.col));
        const ty = toY(displayRow(lastMove.to.row));
        elems.push(
          <circle key="lm-to-ring" cx={tx} cy={ty} r={CELL * 0.46} className="lm-to-ring" />,
        );
      }
    }
    // 推荐箭头的起点棋子：绿色细环（与落子白环同款，画在棋子下层紧贴棋子）
    if (bestMoveArrow) {
      const fx = toX(displayCol(bestMoveArrow.from.col));
      const fy = toY(displayRow(bestMoveArrow.from.row));
      elems.push(
        <circle key="arrow-from-ring" cx={fx} cy={fy} r={CELL * 0.46} className="arrow-from-ring" />,
      );
    }
    for (const t of targets) {
      const occupied = board[t.row][t.col] !== null;
      elems.push(
        <circle key={`t${t.row}${t.col}`}
          cx={toX(displayCol(t.col))}
          cy={toY(displayRow(t.row))}
          r={occupied ? CELL * 0.4 : 8}
          className={occupied ? 'target-capture' : 'target-dot'}
        />,
      );
    }
    return elems;
  };

  const renderArrow = () => {
    if (!bestMoveArrow) return null;
    const { from, to } = bestMoveArrow;
    const x1 = toX(displayCol(from.col));
    const y1 = toY(displayRow(from.row));
    const x2 = toX(displayCol(to.col));
    const y2 = toY(displayRow(to.row));
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len === 0) return null;
    const ux = dx / len;
    const uy = dy / len;
    // 线从起点棋子边缘外出发，终点前收住给箭头头留空间
    const startOff = CELL * 0.52;
    const endOff = CELL * 0.36;
    const sx = x1 + ux * startOff;
    const sy = y1 + uy * startOff;
    const ex = x2 - ux * endOff;
    const ey = y2 - uy * endOff;
    // 箭头头：尖端落在终点中心，底边略缩回
    const headLen = CELL * 0.38;
    const headHalf = CELL * 0.18;
    const px = -uy;
    const py = ux;
    const tip = `${x2},${y2}`;
    const bx = x2 - ux * headLen;
    const by = y2 - uy * headLen;
    const b1 = `${bx + px * headHalf},${by + py * headHalf}`;
    const b2 = `${bx - px * headHalf},${by - py * headHalf}`;
    return (
      <g className="best-move-arrow" key={`${from.col}${from.row}-${to.col}${to.row}`}>
        <defs>
          <linearGradient id="bm-arrow-grad" gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
            <stop offset="0%" stopColor="#86efac" />
            <stop offset="100%" stopColor="#16a34a" />
          </linearGradient>
        </defs>
        {/* 柔光层：粗半透明，营造光晕 */}
        <line
          x1={sx} y1={sy} x2={ex} y2={ey}
          stroke="url(#bm-arrow-grad)" strokeWidth="9" opacity="0.16"
          strokeLinecap="round"
        />
        {/* 主线：起点淡绿 → 终点亮绿 */}
        <line
          x1={sx} y1={sy} x2={ex} y2={ey}
          stroke="url(#bm-arrow-grad)" strokeWidth="4"
          strokeLinecap="round"
        />
        <polygon points={`${tip} ${b1} ${b2}`} fill="url(#bm-arrow-grad)" />
      </g>
    );
  };

  // 动画棋子（含"渲染期派生"的初始帧）：
  // anim 未设置但刚走棋（lastMove 存在、动画未完成）时，从 lastMove 派生 t=0 的动画，
  // 保证落点棋子从不闪现（不依赖 useEffect/useLayoutEffect 的时序）
  let effectiveAnim: { piece: PieceChar; from: Square; to: Square; t: number } | null = anim;
  if (!effectiveAnim && lastMove && !animFinishedRef.current) {
    const p = board[lastMove.to.row]?.[lastMove.to.col];
    if (p) {
      effectiveAnim = { piece: p, from: lastMove.from, to: lastMove.to, t: 0 };
    }
  }

  // 棋子外形：圆 / 六边 / 八边（随主题），统一生成圆或多边形
  const shapeEl = (
    x: number, y: number, r: number, shape: string,
    className: string, style?: React.CSSProperties, key?: string,
  ) => {
    if (shape === 'hex' || shape === 'oct') {
      const n = shape === 'hex' ? 6 : 8;
      const pts = Array.from({ length: n }, (_, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
        return `${(x + r * Math.cos(a)).toFixed(2)},${(y + r * Math.sin(a)).toFixed(2)}`;
      }).join(' ');
      return <polygon key={key} points={pts} className={className} style={style} />;
    }
    return <circle key={key} cx={x} cy={y} r={r} className={className} style={style} />;
  };

  // 棋子主体（釉面 + 边框装饰）：静态/动画/被吃子共用，保证造型一致
  const renderPieceBody = (x: number, y: number, isRed: boolean) => {
    const ps = theme.piece;
    const shape = ps.shape ?? 'round';
    const r = CELL * 0.42;
    const bgClass = isRed ? 'piece-bg-red' : 'piece-bg-black';
    const faceStyle = ps.faceGrad ? { fill: 'url(#piece-face-grad)' } : undefined;
    const elems: React.JSX.Element[] = [];
    if (ps.rim === 'glow') {
      elems.push(shapeEl(x, y, r * 1.13, shape, 'piece-glow-halo', undefined, 'halo'));
    }
    elems.push(shapeEl(x, y, r, shape, bgClass, faceStyle, 'face'));
    elems.push(shapeEl(x, y, r * 0.9, shape, 'piece-inner-ring', undefined, 'ring1'));
    if (ps.rim === 'double') {
      elems.push(shapeEl(x, y, r * 0.78, shape, 'piece-inner-ring', undefined, 'ring2'));
    }
    return elems;
  };

  const renderPieces = () => {
    const pieces: React.JSX.Element[] = [];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        // 走棋动画期间隐藏静态棋子，避免与插值棋子重叠：
        // 1) 排队中新走法的落点（lastMove.to）——逐手回放时 board 已切到新局面，
        //    新落点棋子若不藏会在旧动画播放期间提前显形
        // 2) 当前动画的终点（effectiveAnim.to）——防"静态+插值"重叠
        if (!animFinishedRef.current) {
          if (lastMove && lastMove.to.row === r && lastMove.to.col === c) continue;
          if (effectiveAnim && effectiveAnim.to.row === r && effectiveAnim.to.col === c) continue;
        }

        const x = toX(displayCol(c));
        const y = toY(displayRow(r));
        const isRed = isRedPiece(piece);
        const lifted = selected && selected.row === r && selected.col === c;

        pieces.push(
          <g key={`p${r}${c}`}
            className={`piece-group${lifted ? ' lifted' : ''}`}
            onClick={() => handleClick(r, c)}
            style={{ cursor: 'pointer', color: isRed ? theme.piece.redInk : theme.piece.blackInk }}
          >
            {lifted && (
              <ellipse
                cx={x} cy={y + CELL * 0.5}
                rx={CELL * 0.34} ry={CELL * 0.09}
                className="piece-shadow"
              />
            )}
            {renderPieceBody(x, y, isRed)}
            <text x={x} y={y}
              className={isRed ? 'piece-text-red' : 'piece-text-black'}
              textAnchor="middle" dominantBaseline="central"
              fontSize={CELL * 0.44} fontWeight="bold"
            >
              {PIECE_NAMES[piece]}
            </text>
            {lifted && (
              <circle
                cx={x} cy={y} r={CELL * 0.52}
                className="piece-glow-ring"
              />
            )}
          </g>,
        );
      }
    }
    return pieces;
  };

  // 滑动动画中的棋子：DOM 逐帧更新 CSS transform，组件仅在动画开始/结束时渲染
  const renderAnimPiece = () => {
    if (!effectiveAnim) return null;
    const { piece, from, to } = effectiveAnim;
    const t = anim ? animTRef.current : effectiveAnim.t;
    // easeOutCubic：加速启动、平稳落地
    const e = 1 - Math.pow(1 - t, 3);
    const x0 = toX(displayCol(from.col));
    const y0 = toY(displayRow(from.row));
    const dx = (toX(displayCol(to.col)) - x0) * e;
    const dy = (toY(displayRow(to.row)) - y0) * e;
    const isRed = isRedPiece(piece);
    return (
      <g
        ref={animPieceRef}
        className="piece-group anim-piece"
        style={{
          pointerEvents: 'none',
          color: isRed ? theme.piece.redInk : theme.piece.blackInk,
          transform: `translate(${dx}px, ${dy}px)`,
        }}
      >
        {renderPieceBody(x0, y0, isRed)}
        <text x={x0} y={y0}
          className={isRed ? 'piece-text-red' : 'piece-text-black'}
          textAnchor="middle" dominantBaseline="central"
          fontSize={CELL * 0.44} fontWeight="bold"
        >
          {PIECE_NAMES[piece]}
        </text>
      </g>
    );
  };

  // 被吃子"飞离"动画：吃子时落点原本有对方棋子，局面更新后它已从 board 移除。
  // 这里用上一帧记录的被吃子在落点补一个"幽灵"，随滑行进度 t 渲染——
  // 走子逼近落点末段，被吃子沿冲击方向飞出、缩小、淡出、旋转，落点同时扩散一圈冲击波。
  // 完全由现有滑行进度驱动（无额外定时器/状态机），动画结束即随 effectiveAnim 一起消失，
  // 与"静态棋子接管落点"的既有交棒无缝衔接；回看/复盘的吃子同样生效。
  const renderCapturedPiece = () => {
    const cap = captureRef.current;
    if (!cap || !effectiveAnim || animFinishedRef.current) return null;
    if (effectiveAnim.to.row !== cap.at.row || effectiveAnim.to.col !== cap.at.col) return null;
    const t = anim ? animTRef.current : effectiveAnim.t;
    const x = toX(displayCol(cap.at.col));
    const y = toY(displayRow(cap.at.row));
    const fx = toX(displayCol(cap.from.col));
    const fy = toY(displayRow(cap.from.row));
    let dx = x - fx;
    let dy = y - fy;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    // 滑行末段（easeOutCubic 下 t≈0.5 已逼近落点）开始飞离，二次缓入加速甩出
    const k = Math.max(0, (t - 0.5) / 0.5);
    const e = k * k;
    const knock = CELL * 1.1 * e;
    const scale = 1 - 0.55 * e;
    const rot = 24 * e * (dx >= 0 ? 1 : -1);
    const isRed = isRedPiece(cap.piece);
    // 冲击波：落点处短暂扩散的光环（颜色随主题吃子色）
    const rk = Math.max(0, (t - 0.6) / 0.4);
    const ringVisible = rk > 0 && rk < 1;
    return (
      <g style={{ pointerEvents: 'none' }}>
        <circle
          ref={impactRingRef}
          cx={x} cy={y}
          r={CELL * (0.42 + 0.55 * Math.min(1, rk))}
          className="capture-impact-ring"
          opacity={ringVisible ? (1 - rk) * 0.7 : 0}
        />
        <g
          ref={ghostRef}
          className="captured-piece"
          style={{ color: isRed ? theme.piece.redInk : theme.piece.blackInk }}
          transform={`translate(${x + dx * knock} ${y + dy * knock}) rotate(${rot}) scale(${scale})`}
          opacity={1 - e}
        >
          {renderPieceBody(0, 0, isRed)}
          <text x={0} y={0}
            className={isRed ? 'piece-text-red' : 'piece-text-black'}
            textAnchor="middle" dominantBaseline="central"
            fontSize={CELL * 0.44} fontWeight="bold"
          >
            {PIECE_NAMES[cap.piece]}
          </text>
        </g>
      </g>
    );
  };

  const renderClickTargets = () => {
    const rects: React.JSX.Element[] = [];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 9; c++) {
        if (board[r][c]) continue;
        rects.push(
          <rect key={`ct${r}${c}`}
            x={toX(displayCol(c)) - CELL / 2}
            y={toY(displayRow(r)) - CELL / 2}
            width={CELL} height={CELL}
            fill="transparent"
            onClick={() => handleClick(r, c)}
          />,
        );
      }
    }
    return rects;
  };

  // 静态背景（defs/木纹/网格/河界/光晕）只随主题变化：memo 后交互时不再重建这部分 React 元素，
  // 浏览器得以缓存滤镜栅格化结果，走子/点选只重绘棋子层
  const background = useMemo(() => (
    <>
      <defs>
        <linearGradient id="wood-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={theme.surface[0]} />
          <stop offset="50%" stopColor={theme.surface[1]} />
          <stop offset="100%" stopColor={theme.surface[2]} />
        </linearGradient>
        {/* 纤维条纹层：各向异性噪声（x 低频 y 高频）→ 横向拉丝木纹 */}
        <filter id="wood-stripe" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency={theme.stripeFreq.join(' ')} numOctaves="4" seed="5" />
          <feColorMatrix
            type="matrix"
            values={`0 0 0 0 ${theme.noiseRgb[0]}  0 0 0 0 ${theme.noiseRgb[1]}  0 0 0 0 ${theme.noiseRgb[2]}  0 0 0 ${theme.stripeAlpha} 0`}
          />
        </filter>
        {/* 细颗粒层：均匀细噪声 → 木质毛孔细节 */}
        <filter id="wood-grain" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency={theme.grainFreq.join(' ')} numOctaves="3" seed="9" />
          <feColorMatrix
            type="matrix"
            values={`0 0 0 0 ${theme.noiseRgb[0]}  0 0 0 0 ${theme.noiseRgb[1]}  0 0 0 0 ${theme.noiseRgb[2]}  0 0 0 ${theme.grainAlpha} 0`}
          />
        </filter>
        {/* 霓虹光晕：模糊源图叠加原图 → 网格/河界发光（仅酷炫主题启用） */}
        {theme.glow ? (
          <filter id="board-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur in="SourceGraphic" stdDeviation={theme.glow} result="glowBlur" />
            <feMerge>
              <feMergeNode in="glowBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        ) : null}
        {/* 棋面釉面高光：径向渐变（左上高光→底色），立体陶瓷/玉石/金属感 */}
        {theme.piece.faceGrad ? (
          <radialGradient id="piece-face-grad" cx="35%" cy="30%" r="78%">
            <stop offset="0%" stopColor={theme.piece.faceGrad[0]} />
            <stop offset="100%" stopColor={theme.piece.faceGrad[1]} />
          </radialGradient>
        ) : null}
      </defs>
      <rect
        x="0" y="0" width={SVG_W} height={SVG_H}
        className="board-bg" rx="10"
        fill={theme.bg} stroke={theme.bgStroke}
      />
      <rect
        x={PAD - CELL / 2} y={PAD - CELL / 2}
        width={BOARD_W + CELL} height={BOARD_H + CELL}
        className="board-surface" rx="6"
        fill="url(#wood-grad)" stroke={theme.line}
      />
      {/* 纤维条纹木纹层 */}
      <rect
        x={PAD - CELL / 2} y={PAD - CELL / 2}
        width={BOARD_W + CELL} height={BOARD_H + CELL}
        rx="6"
        filter="url(#wood-stripe)"
      />
      {/* 细颗粒层 */}
      <rect
        x={PAD - CELL / 2} y={PAD - CELL / 2}
        width={BOARD_W + CELL} height={BOARD_H + CELL}
        rx="6"
        filter="url(#wood-grain)"
      />
      {renderWoodRings()}
      <g filter={theme.glow ? 'url(#board-glow)' : undefined}>
        {renderGrid()}
        {renderRiver()}
      </g>
    </>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [theme]);

  // 推演编号箭头：已移除（沙盘推演替代）
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${SVG_W} ${SVG_H}`}
      className="xiangqi-board"
      style={themeVars(theme)}
    >
      {background}
      {renderHighlights()}
      {renderClickTargets()}
      {renderPieces()}
      {renderArrow()}
      {renderCapturedPiece()}
      {renderAnimPiece()}
    </svg>
  );
}

// memo：动画播放期间父组件重渲染（如 WS 分析消息）时，棋盘 props 未变则跳过重渲染，
// 保住动画帧率（手机端尤其关键——XqpView 与走棋记录/分析面板同屏）
export default memo(Board);
