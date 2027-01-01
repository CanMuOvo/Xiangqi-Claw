export const STARTING_FEN =
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

export const FILES = 'abcdefghi';
export const RANKS = 10;
export const COLS = 9;

export type PieceChar =
  | 'r' | 'n' | 'b' | 'a' | 'k' | 'c' | 'p'
  | 'R' | 'N' | 'B' | 'A' | 'K' | 'C' | 'P';

export type Side = 'w' | 'b';

export interface Square {
  row: number; // 0 = top (rank 9, black back rank)
  col: number; // 0 = file a (left)
}

export type Board = (PieceChar | null)[][];

export interface Position {
  board: Board;
  turn: Side;
}

const PIECE_CHARS = new Set<PieceChar>([
  'r', 'n', 'b', 'a', 'k', 'c', 'p',
  'R', 'N', 'B', 'A', 'K', 'C', 'P',
]);

export function parseFen(fen: string): Position {
  if (typeof fen !== 'string' || fen.trim().length === 0) {
    throw new Error('FEN 不能为空');
  }

  const parts = fen.trim().split(/\s+/);
  // 同时支持局面简写（board turn）与项目使用的完整六字段 FEN。
  if (parts.length !== 2 && parts.length !== 6) {
    throw new Error('FEN 字段数量无效');
  }
  if (parts[1] !== 'w' && parts[1] !== 'b') {
    throw new Error('FEN 行棋方必须为 w 或 b');
  }
  if (parts.length === 6) {
    if (parts[2] !== '-' || parts[3] !== '-' || !/^\d+$/.test(parts[4]) || !/^\d+$/.test(parts[5])) {
      throw new Error('FEN 附加字段无效');
    }
  }

  const ranks = parts[0].split('/');
  if (ranks.length !== RANKS) {
    throw new Error(`FEN 必须有 ${RANKS} 行`);
  }

  const board: Board = [];
  for (const rank of ranks) {
    if (rank.length === 0) throw new Error('FEN 不能包含空行');
    const row: (PieceChar | null)[] = [];
    for (const ch of rank) {
      if (ch >= '1' && ch <= '9') {
        for (let i = 0; i < Number(ch); i++) row.push(null);
      } else {
        if (!PIECE_CHARS.has(ch as PieceChar)) {
          throw new Error(`FEN 含非法棋子字符: ${ch}`);
        }
        row.push(ch as PieceChar);
      }
    }
    if (row.length !== COLS) {
      throw new Error(`FEN 每行必须有 ${COLS} 格`);
    }
    board.push(row);
  }

  return { board, turn: parts[1] };
}

export function toFen(pos: Position): string {
  const ranks: string[] = [];
  for (const row of pos.board) {
    let rank = '';
    let empty = 0;
    for (const cell of row) {
      if (cell === null) {
        empty++;
      } else {
        if (empty > 0) { rank += empty; empty = 0; }
        rank += cell;
      }
    }
    if (empty > 0) rank += empty;
    ranks.push(rank);
  }
  return `${ranks.join('/')} ${pos.turn} - - 0 1`;
}

export function squareToUci(sq: Square): string {
  return FILES[sq.col] + (9 - sq.row);
}

export function uciToSquare(uci: string): Square {
  return {
    col: FILES.indexOf(uci[0]),
    row: 9 - parseInt(uci[1]),
  };
}

export function uciMove(from: Square, to: Square): string {
  return squareToUci(from) + squareToUci(to);
}

export function parseUciMove(move: string): { from: Square; to: Square } {
  if (typeof move !== 'string' || !/^[a-i][0-9][a-i][0-9]$/.test(move)) {
    throw new Error(`UCI 走法格式无效: ${move}`);
  }
  return {
    from: uciToSquare(move.substring(0, 2)),
    to: uciToSquare(move.substring(2, 4)),
  };
}

export function isRedPiece(piece: PieceChar): boolean {
  return piece === piece.toUpperCase();
}

export function applyMove(pos: Position, from: Square, to: Square): Position {
  const validSquare = (sq: Square) =>
    Number.isInteger(sq.row) && Number.isInteger(sq.col) &&
    sq.row >= 0 && sq.row < RANKS && sq.col >= 0 && sq.col < COLS;
  if (!validSquare(from) || !validSquare(to)) {
    throw new Error('走子坐标超出棋盘边界');
  }
  if (from.row === to.row && from.col === to.col) {
    throw new Error('走子起点与终点不能相同');
  }
  const piece = pos.board[from.row][from.col];
  if (piece === null) {
    throw new Error('走子起点没有棋子');
  }

  const newBoard = pos.board.map(row => [...row]);
  newBoard[to.row][to.col] = piece;
  newBoard[from.row][from.col] = null;
  return {
    board: newBoard,
    turn: pos.turn === 'w' ? 'b' : 'w',
  };
}
