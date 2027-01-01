import type { CSSProperties } from 'react';
import { BOARD_THEMES, type PieceStyle } from '../../lib/boardThemes';
import '../dialog.css';
import './BoardThemeDialog.css';

interface Props {
  currentId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

// 预览棋子外形（与棋盘一致）：六边/八边用 clip-path，圆形保持默认
function shapeClip(shape?: PieceStyle['shape']): string | undefined {
  if (shape === 'hex') return 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)';
  if (shape === 'oct') return 'polygon(30% 0%, 70% 0%, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0% 70%, 0% 30%)';
  return undefined;
}

function swatchStyle(piece: PieceStyle, ink: string): CSSProperties {
  const clip = shapeClip(piece.shape);
  return {
    background: piece.faceGrad
      ? `radial-gradient(circle at 35% 30%, ${piece.faceGrad[0]}, ${piece.faceGrad[1]})`
      : piece.face,
    color: ink,
    borderColor: ink,
    clipPath: clip,
    border: clip ? 'none' : undefined,
  };
}

export default function BoardThemeDialog({ currentId, onSelect, onClose }: Props) {
  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="dialog-card theme-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3 className="dialog-title">棋盘样式</h3>

        <div className="theme-list">
          {BOARD_THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-option ${currentId === t.id ? 'active' : ''}`}
              onClick={() => onSelect(t.id)}
            >
              <span
                className="theme-swatch"
                style={{ background: `linear-gradient(135deg, ${t.surface[0]}, ${t.surface[2]})` }}
              >
                <span className="swatch-piece" style={swatchStyle(t.piece, t.piece.redInk)}>
                  帥
                </span>
                <span className="swatch-piece" style={swatchStyle(t.piece, t.piece.blackInk)}>
                  將
                </span>
              </span>
              <span className="theme-info">
                <span className="theme-name">{t.name}</span>
                <span className="theme-desc">{t.desc}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="dialog-actions">
          <button className="dialog-btn cancel" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}
