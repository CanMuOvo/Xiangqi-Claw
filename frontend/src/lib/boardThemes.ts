// 棋盘主题：拟真棋盘配色方案（经典木纹 / 红木 / 墨绿绒布 / 玉石米白 / 古风深色，
// 以及酷炫扩展：霓虹赛博 / 极光紫 / 蓝冰水晶 / 青瓷 / 樱粉 / 鎏金黑曜）
// 每套主题是完整视觉方案：棋盘底纹 + 棋子釉色/字色 + 局面标记色，
// 红黑识别规则全站统一（红方=朱砂系字色，黑方=深墨蓝系字色），仅深浅随主题微调
import type { CSSProperties } from 'react';

export interface PieceStyle {
  face: string;     // 棋子底色
  redInk: string;   // 红方字色兼描边
  blackInk: string; // 黑方字色兼描边
  shadow: string;   // 棋子投影色
  /** 棋子外形：round 圆（默认）/ hex 六边（赛博）/ oct 八边（水晶） */
  shape?: 'round' | 'hex' | 'oct';
  /** 边框装饰：ring 单内环（默认）/ double 双内环（玉石/鎏金）/ glow 霓虹光晕 */
  rim?: 'ring' | 'double' | 'glow';
  /** 棋面径向渐变 [高光, 底色]，营造立体釉面/玉石/金属光泽 */
  faceGrad?: [string, string];
}

export interface MarkerStyle {
  lastMove: string; // 最后走法起点/落点标记
  select: string;   // 选中棋子光环
  target: string;   // 合法落点
  capture: string;  // 吃子目标圈
}

export interface BoardTheme {
  id: string;
  name: string;
  desc: string;
  bg: string;        // 外框底色
  bgStroke: string;  // 外框描边
  surface: [string, string, string]; // 木面渐变（左→中→右）
  line: string;      // 网格线 / 河界 / 年轮
  noiseRgb: [number, number, number]; // 木纹噪声 RGB（0-1）
  stripeFreq: [number, number]; // 纤维条纹噪声频率（x 低频、y 高频 → 横向拉丝木纹）
  stripeAlpha: number; // 纤维条纹透明度
  grainFreq: [number, number]; // 细颗粒噪声频率（木质毛孔细节）
  grainAlpha: number; // 细颗粒透明度
  ringOpacity: number; // 年轮线透明度
  /** 霓虹光晕强度（feGaussianBlur stdDeviation）；>0 时网格/河界发光，用于赛博/极光等酷炫主题 */
  glow?: number;
  piece: PieceStyle;
  marker: MarkerStyle;
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'classic',
    name: '经典木纹',
    desc: '暖木色 · 天天象棋风',
    bg: '#2f2417',
    bgStroke: '#57442c',
    surface: ['#f7e3bd', '#eecf9c', '#dfb47e'],
    line: '#8b5a2b',
    noiseRgb: [0.42, 0.26, 0.11],
    stripeFreq: [0.003, 0.12],
    stripeAlpha: 0.5,
    grainFreq: [0.06, 0.06],
    grainAlpha: 0.18,
    ringOpacity: 0.1,
    piece: { face: '#fef3c7', redInk: '#991b1b', blackInk: '#1e3a5f', shadow: 'rgba(0, 0, 0, 0.3)', shape: 'round', rim: 'ring', faceGrad: ['#fffbe8', '#fef3c7'] },
    marker: {
      lastMove: '#ffffff',
      select: 'rgba(232, 202, 130, 0.9)',
      target: 'rgba(21, 128, 61, 0.65)',
      capture: 'rgba(185, 28, 28, 0.6)',
    },
  },
  {
    id: 'rosewood',
    name: '红木',
    desc: '深红棕 · 红木家具质感',
    bg: '#1f1210',
    bgStroke: '#4a2a18',
    surface: ['#e8c9a0', '#d9a873', '#c68a4e'],
    line: '#6b3418',
    noiseRgb: [0.45, 0.22, 0.08],
    stripeFreq: [0.003, 0.12],
    stripeAlpha: 0.55,
    grainFreq: [0.06, 0.06],
    grainAlpha: 0.2,
    ringOpacity: 0.12,
    piece: { face: '#fbeed3', redInk: '#9d2a20', blackInk: '#243a5e', shadow: 'rgba(30, 10, 5, 0.35)', shape: 'round', rim: 'ring', faceGrad: ['#fdf3dc', '#fbeed3'] },
    marker: {
      lastMove: '#fff7e8',
      select: 'rgba(232, 202, 130, 0.9)',
      target: 'rgba(22, 101, 52, 0.7)',
      capture: 'rgba(153, 27, 27, 0.7)',
    },
  },
  {
    id: 'green',
    name: '墨绿绒布',
    desc: '翡翠丝绒 · 绒面织理',
    bg: '#131f17',
    bgStroke: '#33503c',
    surface: ['#8fa88c', '#68876e', '#47614e'],
    line: '#dcc893',
    noiseRgb: [0.06, 0.14, 0.07],
    stripeFreq: [0.02, 0.06],
    stripeAlpha: 0.05,
    grainFreq: [0.09, 0.09],
    grainAlpha: 0.18,
    ringOpacity: 0,
    piece: { face: '#f3ecd8', redInk: '#b03a30', blackInk: '#22384f', shadow: 'rgba(0, 0, 0, 0.4)', shape: 'round', rim: 'ring', faceGrad: ['#faf5e6', '#f3ecd8'] },
    marker: {
      lastMove: '#efe0b0',
      select: 'rgba(232, 202, 130, 0.9)',
      target: 'rgba(134, 239, 172, 0.75)',
      capture: 'rgba(248, 113, 113, 0.75)',
    },
  },
  {
    id: 'jade',
    name: '玉石米白',
    desc: '米白 · 汉白玉质感',
    bg: '#2b2620',
    bgStroke: '#5a4f3a',
    surface: ['#faf5e8', '#f1ead6', '#e3d8bd'],
    line: '#8a7a58',
    noiseRgb: [0.5, 0.45, 0.32],
    stripeFreq: [0.01, 0.06],
    stripeAlpha: 0.16,
    grainFreq: [0.07, 0.07],
    grainAlpha: 0.12,
    ringOpacity: 0.05,
    // 浅色棋盘上白色标记不可见：标记改古铜金，棋子底色加深与米白棋面拉开层次
    piece: { face: '#f0ddb2', redInk: '#8f2318', blackInk: '#1c3557', shadow: 'rgba(80, 60, 25, 0.38)', shape: 'round', rim: 'double', faceGrad: ['#f8eccf', '#f0ddb2'] },
    marker: {
      lastMove: '#9c7c3c',
      select: 'rgba(160, 120, 40, 0.85)',
      target: 'rgba(21, 128, 61, 0.65)',
      capture: 'rgba(185, 28, 28, 0.6)',
    },
  },
  {
    id: 'dark',
    name: '古风深色',
    desc: '玄墨鎏金 · 砚台墨色映金',
    bg: '#0b0908',
    bgStroke: '#463722',
    surface: ['#49413b', '#352e2a', '#231f1c'],
    line: '#dcc084',
    noiseRgb: [0.4, 0.34, 0.28],
    stripeFreq: [0.004, 0.09],
    stripeAlpha: 0.1,
    grainFreq: [0.08, 0.08],
    grainAlpha: 0.09,
    ringOpacity: 0.04,
    piece: { face: '#f5e7c2', redInk: '#ad3227', blackInk: '#253a5c', shadow: 'rgba(0, 0, 0, 0.5)', shape: 'round', rim: 'ring', faceGrad: ['#fbf0d4', '#f5e7c2'] },
    marker: {
      lastMove: '#e8ca82',
      select: 'rgba(232, 202, 130, 0.9)',
      target: 'rgba(134, 239, 172, 0.75)',
      capture: 'rgba(248, 113, 113, 0.75)',
    },
  },
  {
    id: 'neon',
    name: '霓虹赛博',
    desc: '暗夜青霓 · 赛博朋克光晕',
    bg: '#05070f',
    bgStroke: '#1c2c4e',
    surface: ['#0a1020', '#0d1628', '#0a0f1e'],
    line: '#22d3ee',
    noiseRgb: [0.1, 0.3, 0.5],
    stripeFreq: [0.004, 0.1],
    stripeAlpha: 0.06,
    grainFreq: [0.08, 0.08],
    grainAlpha: 0.05,
    ringOpacity: 0,
    glow: 2.6,
    piece: { face: '#101a2c', redInk: '#ff4d6d', blackInk: '#38bdf8', shadow: 'rgba(0, 0, 0, 0.6)', shape: 'hex', rim: 'glow', faceGrad: ['#1c2a40', '#101a2c'] },
    marker: {
      lastMove: '#22d3ee',
      select: 'rgba(34, 211, 238, 0.9)',
      target: 'rgba(74, 222, 128, 0.8)',
      capture: 'rgba(251, 113, 133, 0.85)',
    },
  },
  {
    id: 'aurora',
    name: '极光紫',
    desc: '深空紫霞 · 极光流转',
    bg: '#0a0612',
    bgStroke: '#3a2a5e',
    surface: ['#1a1030', '#241640', '#150d28'],
    line: '#e879f9',
    noiseRgb: [0.4, 0.2, 0.6],
    stripeFreq: [0.004, 0.09],
    stripeAlpha: 0.06,
    grainFreq: [0.08, 0.08],
    grainAlpha: 0.06,
    ringOpacity: 0,
    glow: 2.6,
    piece: { face: '#1e1430', redInk: '#fb7185', blackInk: '#a5b4fc', shadow: 'rgba(0, 0, 0, 0.6)', shape: 'hex', rim: 'glow', faceGrad: ['#2c2044', '#1e1430'] },
    marker: {
      lastMove: '#e879f9',
      select: 'rgba(232, 121, 249, 0.9)',
      target: 'rgba(134, 239, 172, 0.8)',
      capture: 'rgba(251, 113, 133, 0.85)',
    },
  },
  {
    id: 'ice',
    name: '蓝冰水晶',
    desc: '寒冰澄澈 · 水晶通透',
    bg: '#1a2430',
    bgStroke: '#3a5a7e',
    surface: ['#e8f4fc', '#d4e8f5', '#bcd8ec'],
    line: '#3b6ea5',
    noiseRgb: [0.4, 0.5, 0.62],
    stripeFreq: [0.01, 0.05],
    stripeAlpha: 0.1,
    grainFreq: [0.07, 0.07],
    grainAlpha: 0.1,
    ringOpacity: 0.03,
    piece: { face: '#f0f6fb', redInk: '#b03a30', blackInk: '#1c3557', shadow: 'rgba(40, 70, 100, 0.35)', shape: 'oct', rim: 'ring', faceGrad: ['#ffffff', '#f0f6fb'] },
    marker: {
      lastMove: '#2c5f8a',
      select: 'rgba(60, 120, 180, 0.85)',
      target: 'rgba(21, 128, 61, 0.65)',
      capture: 'rgba(185, 28, 28, 0.6)',
    },
  },
  {
    id: 'celadon',
    name: '青瓷',
    desc: '雨过天青 · 宋瓷温润',
    bg: '#1c2420',
    bgStroke: '#3a5a4a',
    surface: ['#dcefe6', '#c8e2d4', '#b0d2c0'],
    line: '#4a7a68',
    noiseRgb: [0.3, 0.45, 0.4],
    stripeFreq: [0.01, 0.06],
    stripeAlpha: 0.12,
    grainFreq: [0.07, 0.07],
    grainAlpha: 0.1,
    ringOpacity: 0.04,
    piece: { face: '#f2f7f0', redInk: '#a83228', blackInk: '#233a4f', shadow: 'rgba(50, 80, 60, 0.35)', shape: 'round', rim: 'double', faceGrad: ['#fbfdf9', '#f2f7f0'] },
    marker: {
      lastMove: '#3a6a58',
      select: 'rgba(80, 140, 110, 0.85)',
      target: 'rgba(21, 128, 61, 0.65)',
      capture: 'rgba(185, 28, 28, 0.6)',
    },
  },
  {
    id: 'sakura',
    name: '樱粉',
    desc: '落樱缤纷 · 柔美雅致',
    bg: '#2a1a20',
    bgStroke: '#5a3a4a',
    surface: ['#fce8ee', '#f8d8e2', '#f0c4d2'],
    line: '#a85a72',
    noiseRgb: [0.55, 0.35, 0.42],
    stripeFreq: [0.01, 0.06],
    stripeAlpha: 0.12,
    grainFreq: [0.07, 0.07],
    grainAlpha: 0.1,
    ringOpacity: 0.04,
    piece: { face: '#fdf2f5', redInk: '#a82838', blackInk: '#2a3a55', shadow: 'rgba(100, 50, 70, 0.35)', shape: 'round', rim: 'ring', faceGrad: ['#fff8fa', '#fdf2f5'] },
    marker: {
      lastMove: '#9a4a62',
      select: 'rgba(180, 90, 120, 0.85)',
      target: 'rgba(21, 128, 61, 0.65)',
      capture: 'rgba(185, 28, 28, 0.6)',
    },
  },
  {
    id: 'obsidian',
    name: '鎏金黑曜',
    desc: '黑曜鎏金 · 奢华暗夜',
    bg: '#08070a',
    bgStroke: '#5a4a22',
    surface: ['#1a1814', '#141210', '#0e0c0a'],
    line: '#e8c46a',
    noiseRgb: [0.5, 0.42, 0.25],
    stripeFreq: [0.004, 0.09],
    stripeAlpha: 0.06,
    grainFreq: [0.08, 0.08],
    grainAlpha: 0.06,
    ringOpacity: 0.03,
    glow: 1.6,
    piece: { face: '#f5e7c2', redInk: '#c0392b', blackInk: '#2c3e5c', shadow: 'rgba(0, 0, 0, 0.6)', shape: 'round', rim: 'double', faceGrad: ['#fbf0d4', '#f5e7c2'] },
    marker: {
      lastMove: '#e8c46a',
      select: 'rgba(232, 196, 106, 0.9)',
      target: 'rgba(134, 239, 172, 0.8)',
      capture: 'rgba(248, 113, 113, 0.85)',
    },
  },
];

/** 主题 → 棋盘 CSS 变量：棋子/标记颜色随主题联动（主棋盘与局面编辑器共用） */
export function themeVars(theme: BoardTheme): CSSProperties {
  return {
    '--piece-face': theme.piece.face,
    '--piece-red': theme.piece.redInk,
    '--piece-black': theme.piece.blackInk,
    '--piece-shadow': theme.piece.shadow,
    '--lm-color': theme.marker.lastMove,
    '--select-color': theme.marker.select,
    '--target-color': theme.marker.target,
    '--capture-color': theme.marker.capture,
  } as CSSProperties;
}
