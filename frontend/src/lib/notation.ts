/**
 * Convert UCI moves to human-readable Chinese notation for display.
 */

import {
  type Board,
  type PieceChar,
  type Square,
  isRedPiece,
  parseFen,
  parseUciMove,
} from './fen';

const PIECE_NAMES: Record<string, string> = {
  R: '车', N: '马', B: '相', A: '仕', K: '帅', C: '炮', P: '兵',
  r: '车', n: '马', b: '象', a: '士', k: '将', c: '炮', p: '卒',
};

const RED_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const BLACK_DIGITS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function colNumber(col: number, isRed: boolean): number {
  return isRed ? 9 - col : col + 1;
}

function frontFirst(squares: Square[], isRed: boolean): Square[] {
  return [...squares].sort((a, b) => isRed ? a.row - b.row : b.row - a.row);
}

/** 同路同子时，用前/后（及多兵卒序号）取代通常的路数。 */
function piecePrefix(board: Board, from: Square, piece: PieceChar): string {
  const isRed = isRedPiece(piece);
  const digits = isRed ? RED_DIGITS : BLACK_DIGITS;
  const pieceName = PIECE_NAMES[piece];
  const sameFile: Square[] = [];
  const allSamePawns: Square[] = [];

  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 9; col++) {
      if (board[row][col] !== piece) continue;
      if (col === from.col) sameFile.push({ row, col });
      if (piece === 'P' || piece === 'p') allSamePawns.push({ row, col });
    }
  }

  if (sameFile.length < 2) {
    return `${pieceName}${digits[colNumber(from.col, isRed)]}`;
  }

  if (piece === 'P' || piece === 'p') {
    // 两条纵线各有多个兵卒时，从己方右到左、每路由前到后统一编号。
    const files = new Map<number, Square[]>();
    for (const sq of allSamePawns) {
      const group = files.get(sq.col) ?? [];
      group.push(sq);
      files.set(sq.col, group);
    }
    const crowdedFiles = [...files.values()].filter(group => group.length > 1);
    if (crowdedFiles.length === 2) {
      const ordered = crowdedFiles
        .sort((a, b) => colNumber(a[0].col, isRed) - colNumber(b[0].col, isRed))
        .flatMap(group => frontFirst(group, isRed));
      const order = ordered.findIndex(sq => sq.row === from.row && sq.col === from.col);
      if (order >= 0 && order < RED_DIGITS.length - 1) {
        return `${RED_DIGITS[order + 1]}${pieceName}`;
      }
    }

    const ordered = frontFirst(sameFile, isRed);
    const index = ordered.findIndex(sq => sq.row === from.row && sq.col === from.col);
    if (ordered.length === 2) return `${index === 0 ? '前' : '后'}${pieceName}`;
    if (ordered.length === 3) return `${['前', '中', '后'][index]}${pieceName}`;
    if (index >= 0 && index < RED_DIGITS.length - 1) {
      return `${RED_DIGITS[index + 1]}${pieceName}`;
    }
  } else if (sameFile.length === 2) {
    const ordered = frontFirst(sameFile, isRed);
    const index = ordered.findIndex(sq => sq.row === from.row && sq.col === from.col);
    return `${index === 0 ? '前' : '后'}${pieceName}`;
  }

  return `${pieceName}${digits[colNumber(from.col, isRed)]}`;
}

export function uciToChineseNotation(uciMove: string, fen: string): string {
  try {
    const pos = parseFen(fen);
    const { from, to } = parseUciMove(uciMove);
    const { row: fromRow, col: fromCol } = from;
    const { row: toRow, col: toCol } = to;

    const piece = pos.board[fromRow][fromCol];
    if (!piece) return uciMove;

    const isRed = isRedPiece(piece);
    const digits = isRed ? RED_DIGITS : BLACK_DIGITS;
    const pType = piece.toLowerCase();

    let action: string;
    let target: string;

    if (fromRow === toRow) {
      action = '平';
      target = digits[colNumber(toCol, isRed)];
    } else {
      const forward = isRed ? toRow < fromRow : toRow > fromRow;
      action = forward ? '进' : '退';

      if (pType === 'r' || pType === 'c' || pType === 'p' || pType === 'k') {
        target = digits[Math.abs(toRow - fromRow)];
      } else {
        target = digits[colNumber(toCol, isRed)];
      }
    }

    return `${piecePrefix(pos.board, from, piece)}${action}${target}`;
  } catch {
    return uciMove;
  }
}
