export type ToolId =
  | 'move'
  | 'pencil'
  | 'dither'
  | 'gradient_dither'
  | 'random_spray'
  | 'eraser'
  | 'fill'
  | 'magic_wand'
  | 'eyedropper'
  | 'line'
  | 'curve'
  | 'select_rect'
  | 'select_line'
  | 'spray_eraser'
  | 'lasso'
  | 'blur'
  | 'sharpen'
  | 'smudge'
  | 'dodge'
  | 'burn'
  | 'sponge';

export type BgMode = 'white' | 'light_check' | 'dark_check' | 'transparent';

export type Lang = 'en' | 'id';

export type ShapeKind = 0 | 1 | 2 | 3; // 0=line, 1=square, 2=round, 3=polygon
export type SelMode = 0 | 1 | 2; // 0=new, 1=add, 2=remove

export const BLEND_MODE_NAMES = [
  'Normal',
  'Darken',
  'Multiply',
  'Color Burn',
  'Linear Burn',
  'Darker Color',
  'Lighten',
  'Screen',
  'Color Dodge',
  'Linear Dodge',
  'Add',
  'Lighter Color',
  'Overlay',
  'Soft Light',
  'Hard Light',
  'Vivid Light',
  'Linear Light',
  'Pin Light',
  'Hard Mix',
  'Invert',
  'Difference',
  'Exclusion',
  'Subtract',
  'Divide',
  'Hue',
  'Saturation',
  'Color',
  'Luminosity',
] as const;

export const DEFAULT_PALETTE: string[] = [
  '#0d0f14',
  '#ffffff',
  '#9ea3ad',
  '#eb2929',
  '#fa7317',
  '#facc14',
  '#4ade80',
  '#22c55e',
  '#38bdf8',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
  '#92400e',
  '#fde0ab',
];

export const CANVAS_PRESETS = [
  { label: '16×16 (Icon)', w: 16, h: 16 },
  { label: '32×32 (Sprite)', w: 32, h: 32 },
  { label: '64×64 (Tile)', w: 64, h: 64 },
  { label: '128×128 (Avatar)', w: 128, h: 128 },
  { label: '256×256', w: 256, h: 256 },
  { label: '512×512', w: 512, h: 512 },
] as const;

export interface Layer {
  id: number;
  name: string;
  isFolder: boolean;
  parentId: number | null; // folder id or null
  expanded: boolean;
  visible: boolean;
  locked: boolean;
  clipped: boolean;
  opacity: number; // 0..1
  blend: number; // index into BLEND_MODE_NAMES
  data: Uint8ClampedArray; // length = width * height * 4 (empty if folder)
}

export interface AnimFrame {
  id: number;
  durationMs: number;
  data: Uint8ClampedArray; // flattened snapshot or synced with active canvas
}

export interface Point {
  x: number;
  y: number;
}

export interface SelectionMask {
  width: number;
  height: number;
  mask: Uint8Array; // 1 = selected, 0 = not selected
  count: number;
}

export interface HistorySnapshot {
  layers: Layer[];
  activeLayerId: number;
  width: number;
  height: number;
  selection: Uint8Array | null;
}

export interface AppSettings {
  lang: Lang;
  iconSize: number;
  textSize: number;
  toolSide: 'left' | 'right';
  showBrushCursor: boolean;
  showRefWindow: boolean;
  refLiveCanvas: boolean;
}

export interface RecentItem {
  id: string;
  name: string;
  width: number;
  height: number;
  thumb: string; // data URL
  savedAt: number;
  dataUrl: string; // flattened PNG for re-opening
}

export interface CanvasTab {
  id: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
  layers: Layer[];
  activeLayerId: number;
  bgMode: BgMode;
  selection: Uint8Array | null;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  frames: AnimFrame[];
  activeFrameIdx: number;
  dirty: boolean;
  zoom: number;
  panX: number;
  panY: number;
}
