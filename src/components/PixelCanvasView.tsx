import React, { useEffect, useRef, useState } from 'react';
import {
  BAYER_4X4,
  applyFxBrushAt,
  bresenhamLine,
  fillPolygonScanline,
  filterPixelPerfect,
  floodFill,
  getBrushOffsets,
  getDitherGradientColor,
  getEllipsePoints,
  getMirrorPoints,
  getPolygonShapePoints,
  getRectPoints,
  hexToRgba,
  magicWandSelect,
  mergeSelection,
  rgbaToHex,
  sampleBezier,
  shiftBuffer,
  snapLineAngle,
  type RGBA,
} from '../engine/algorithms';
import { compositeLayers } from '../engine/blend';
import type { BgMode, Layer, Point, SelMode, ShapeKind, ToolId } from '../engine/types';

interface PixelCanvasViewProps {
  width: number;
  height: number;
  layers: Layer[];
  activeLayerId: number;
  bgMode: BgMode;
  activeTool: ToolId;
  activeColor: string;
  secondaryColor: string;
  brushSize: number;
  brushOpacity: number;
  brushCircle: boolean;
  pixelPerfect: boolean;
  lineSnap: boolean;
  twoToneLine: boolean;
  ditherDensity: number;
  sprayChance: number;
  shapeKind: ShapeKind;
  shapeFilled: boolean;
  shapeSides: number;
  wandTolerance: number;
  wandContiguous: boolean;
  selMode: SelMode;
  spongeSaturate: boolean;
  showGrid: boolean;
  gridStepX: number;
  gridStepY: number;
  mirrorCount: number;
  mirrorAxisY: boolean;
  showBrushCursor: boolean;
  selection: Uint8Array | null;
  zoom: number;
  panX: number;
  panY: number;
  pointList: Point[];
  onionFrameData: Uint8ClampedArray | null;
  overrideFrameData: Uint8ClampedArray | null;
  compositePreviewData: Uint8ClampedArray | null; // for filter preview
  onZoomPanChange: (zoom: number, panX: number, panY: number) => void;
  onPointListChange: (pts: Point[]) => void;
  onColorPicked: (hex: string) => void;
  onSelectionChange: (mask: Uint8Array | null) => void;
  onCommitBeforeEdit: () => void;
  onLayerDataChange: (layerId: number, data: Uint8ClampedArray) => void;
  onStatus: (msg: string) => void;
  onCancelLastStroke?: () => void;
}

export const PixelCanvasView: React.FC<PixelCanvasViewProps> = ({
  width,
  height,
  layers,
  activeLayerId,
  bgMode,
  activeTool,
  activeColor,
  secondaryColor,
  brushSize,
  brushOpacity,
  brushCircle,
  pixelPerfect,
  lineSnap,
  twoToneLine,
  ditherDensity,
  sprayChance,
  shapeKind,
  shapeFilled,
  shapeSides,
  wandTolerance,
  wandContiguous,
  selMode,
  spongeSaturate,
  showGrid,
  gridStepX,
  gridStepY,
  mirrorCount,
  mirrorAxisY,
  showBrushCursor,
  selection,
  zoom,
  panX,
  panY,
  pointList,
  onionFrameData,
  overrideFrameData,
  compositePreviewData,
  onZoomPanChange,
  onPointListChange,
  onColorPicked,
  onSelectionChange,
  onCommitBeforeEdit,
  onLayerDataChange,
  onStatus,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [hoverCell, setHoverCell] = useState<Point | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    start: Point;
    curr: Point;
    lasso?: Point[];
    moveDx?: number;
    moveDy?: number;
  } | null>(null);
  const [marchOffset, setMarchOffset] = useState(0);

  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const spaceDownRef = useRef(false);

  const isDrawingRef = useRef(false);
  const workDataRef = useRef<Uint8ClampedArray | null>(null);
  const backupDataRef = useRef<Uint8ClampedArray | null>(null);
  const strokePtsRef = useRef<Point[]>([]);
  const lastCellRef = useRef<Point | null>(null);
  const smudgeColorRef = useRef<RGBA | null>(null);

  // Marching ants animation only when selection exists
  useEffect(() => {
    if (!selection) return;
    const id = window.setInterval(() => {
      setMarchOffset((prev) => (prev + 1) % 8);
    }, 120);
    return () => window.clearInterval(id);
  }, [selection]);

  // Spacebar panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        spaceDownRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDownRef.current = false;
        isPanningRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Keep offscreen canvas sized to pixel dimensions
  const getOffscreen = (w: number, h: number): HTMLCanvasElement => {
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }
    const c = offscreenRef.current;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  };

  // Screen -> Pixel coordinate conversion
  const clientToCell = (clientX: number, clientY: number): Point | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2 + panX;
    const cy = rect.height / 2 + panY;
    const drawW = width * zoom;
    const drawH = height * zoom;
    const left = cx - drawW / 2;
    const top = cy - drawH / 2;
    const x = Math.floor((clientX - rect.left - left) / zoom);
    const y = Math.floor((clientY - rect.top - top) / zoom);
    return { x, y };
  };

  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;

  const paintPixel = (
    buf: Uint8ClampedArray,
    x: number,
    y: number,
    col: RGBA,
    erase: boolean,
    respectSel = true
  ) => {
    if (!inBounds(x, y)) return;
    const p = y * width + x;
    if (respectSel && selection && !selection[p]) return;
    const i = p * 4;
    if (erase) {
      if (col[3] >= 255) {
        buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 0;
      } else {
        buf[i + 3] = Math.max(0, Math.round(buf[i + 3] * (1 - col[3] / 255)));
      }
      return;
    }
    const sa = (col[3] / 255);
    if (sa >= 0.999) {
      buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
      return;
    }
    if (sa <= 0) return;
    const da = buf[i + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    buf[i] = Math.round((col[0] * sa + buf[i] * da * (1 - sa)) / outA);
    buf[i + 1] = Math.round((col[1] * sa + buf[i + 1] * da * (1 - sa)) / outA);
    buf[i + 2] = Math.round((col[2] * sa + buf[i + 2] * da * (1 - sa)) / outA);
    buf[i + 3] = Math.round(outA * 255);
  };

  const paintBrushAt = (
    buf: Uint8ClampedArray,
    cx: number,
    cy: number,
    col: RGBA,
    tool: ToolId
  ) => {
    const offsets = getBrushOffsets(brushSize, brushCircle);
    const erase = tool === 'eraser' || tool === 'spray_eraser';
    const isSpray = tool === 'random_spray' || tool === 'spray_eraser';
    const isDither = tool === 'dither';

    const mirrorPts = getMirrorPoints(cx, cy, width, height, mirrorCount, mirrorAxisY);
    for (const mp of mirrorPts) {
      for (const off of offsets) {
        const px = mp.x + off.x;
        const py = mp.y + off.y;
        if (!inBounds(px, py)) continue;

        if (isSpray && Math.random() > sprayChance) continue;
        if (isDither) {
          const thr = BAYER_4X4[((py % 4) + 4) % 4][((px % 4) + 4) % 4];
          if (thr >= ditherDensity) continue;
        }
        paintPixel(buf, px, py, col, erase);
      }
    }
  };

  const getActiveLayer = (): Layer | undefined => layers.find((l) => l.id === activeLayerId);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);

    // Middle click or Space+Left click -> Pan
    if (e.button === 1 || spaceDownRef.current) {
      isPanningRef.current = true;
      panStartRef.current = { x: e.clientX, y: e.clientY, panX, panY };
      return;
    }

    const cell = clientToCell(e.clientX, e.clientY);
    if (!cell) return;
    setHoverCell(cell);

    // Right click or Alt+click -> quick eyedropper
    if (e.button === 2 || e.altKey || activeTool === 'eyedropper') {
      if (inBounds(cell.x, cell.y)) {
        const comp = compositeLayers(layers, width, height, bgMode);
        const i = (cell.y * width + cell.x) * 4;
        if (comp[i + 3] > 0) {
          onColorPicked(rgbaToHex(comp[i], comp[i + 1], comp[i + 2]));
        }
      }
      return;
    }

    // Point tools (curve / polygon selection)
    if (activeTool === 'curve' || activeTool === 'select_line') {
      if (inBounds(cell.x, cell.y)) {
        onPointListChange([...pointList, cell]);
      }
      return;
    }

    // Selection tools (work even if layer is locked)
    if (activeTool === 'magic_wand') {
      if (!inBounds(cell.x, cell.y)) return;
      const active = getActiveLayer();
      const source = active && !active.isFolder ? active.data : compositeLayers(layers, width, height, bgMode);
      const wandMask = magicWandSelect(source, width, height, cell.x, cell.y, wandTolerance, wandContiguous);
      onSelectionChange(mergeSelection(selection, wandMask, selMode));
      return;
    }

    if (activeTool === 'select_rect') {
      isDrawingRef.current = true;
      setDragPreview({ start: cell, curr: cell });
      return;
    }

    if (activeTool === 'lasso') {
      isDrawingRef.current = true;
      setDragPreview({ start: cell, curr: cell, lasso: [cell] });
      return;
    }

    // Editing tools require unlocked raster layer
    const active = getActiveLayer();
    if (!active || active.isFolder) {
      onStatus('Layer is empty!');
      return;
    }
    if (active.locked) {
      onStatus('Layer is locked!');
      return;
    }

    const alpha = Math.round(Math.max(0, Math.min(1, brushOpacity)) * 255);
    const primaryCol = hexToRgba(activeColor, alpha);

    if (activeTool === 'fill') {
      if (!inBounds(cell.x, cell.y)) return;
      const next = new Uint8ClampedArray(active.data);
      const changed = floodFill(next, width, height, cell.x, cell.y, primaryCol, wandTolerance, wandContiguous, selection);
      if (changed > 0) {
        onCommitBeforeEdit();
        onLayerDataChange(active.id, next);
      }
      return;
    }

    if (activeTool === 'move') {
      isDrawingRef.current = true;
      onCommitBeforeEdit();
      backupDataRef.current = new Uint8ClampedArray(active.data);
      setDragPreview({ start: cell, curr: cell, moveDx: 0, moveDy: 0 });
      return;
    }

    if (activeTool === 'line' || activeTool === 'gradient_dither') {
      isDrawingRef.current = true;
      setDragPreview({ start: cell, curr: cell });
      return;
    }

    // Freehand brush / eraser / FX tools
    isDrawingRef.current = true;
    onCommitBeforeEdit();
    const copy = new Uint8ClampedArray(active.data);
    workDataRef.current = copy;
    backupDataRef.current = new Uint8ClampedArray(active.data);
    strokePtsRef.current = [cell];
    lastCellRef.current = cell;

    if (activeTool === 'smudge' && inBounds(cell.x, cell.y)) {
      const i = (cell.y * width + cell.x) * 4;
      smudgeColorRef.current = [copy[i], copy[i + 1], copy[i + 2], copy[i + 3]];
    }

    if (activeTool === 'blur' || activeTool === 'sharpen' || activeTool === 'dodge' || activeTool === 'burn' || activeTool === 'sponge') {
      applyFxBrushAt(copy, width, height, cell.x, cell.y, Math.max(0, (brushSize - 1) / 2), activeTool, spongeSaturate);
    } else if (activeTool !== 'smudge') {
      paintBrushAt(copy, cell.x, cell.y, primaryCol, activeTool);
    }
    onLayerDataChange(active.id, new Uint8ClampedArray(copy));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      onZoomPanChange(zoom, panStartRef.current.panX + dx, panStartRef.current.panY + dy);
      return;
    }

    const cell = clientToCell(e.clientX, e.clientY);
    if (cell) setHoverCell(cell);
    if (!isDrawingRef.current || !cell) return;

    if (activeTool === 'select_rect' || activeTool === 'gradient_dither') {
      setDragPreview((prev) => (prev ? { ...prev, curr: cell } : null));
      return;
    }

    if (activeTool === 'line') {
      setDragPreview((prev) => {
        if (!prev) return null;
        const target = lineSnap && shapeKind === 0
          ? snapLineAngle(prev.start.x, prev.start.y, cell.x, cell.y)
          : cell;
        return { ...prev, curr: target };
      });
      return;
    }

    if (activeTool === 'lasso') {
      setDragPreview((prev) => {
        if (!prev || !prev.lasso) return null;
        const last = prev.lasso[prev.lasso.length - 1];
        if (last.x === cell.x && last.y === cell.y) return prev;
        return { ...prev, curr: cell, lasso: [...prev.lasso, cell] };
      });
      return;
    }

    const active = getActiveLayer();
    if (!active || active.isFolder) return;

    if (activeTool === 'move' && backupDataRef.current && dragPreview) {
      const dx = cell.x - dragPreview.start.x;
      const dy = cell.y - dragPreview.start.y;
      if (dx === dragPreview.moveDx && dy === dragPreview.moveDy) return;
      setDragPreview({ ...dragPreview, curr: cell, moveDx: dx, moveDy: dy });
      const shifted = shiftBuffer(backupDataRef.current, width, height, dx, dy);
      onLayerDataChange(active.id, shifted);
      return;
    }

    const work = workDataRef.current;
    const prev = lastCellRef.current;
    if (!work || !prev) return;
    if (prev.x === cell.x && prev.y === cell.y) return;

    const alpha = Math.round(Math.max(0, Math.min(1, brushOpacity)) * 255);
    const primaryCol = hexToRgba(activeColor, alpha);
    const seg = bresenhamLine(prev.x, prev.y, cell.x, cell.y);
    lastCellRef.current = cell;

    if (
      activeTool === 'pencil' &&
      pixelPerfect &&
      brushSize === 1 &&
      backupDataRef.current
    ) {
      for (let k = 1; k < seg.length; k++) {
        strokePtsRef.current.push(seg[k]);
      }
      const clean = filterPixelPerfect(strokePtsRef.current);
      const next = new Uint8ClampedArray(backupDataRef.current);
      for (const pt of clean) {
        const mpts = getMirrorPoints(pt.x, pt.y, width, height, mirrorCount, mirrorAxisY);
        for (const mp of mpts) {
          paintPixel(next, mp.x, mp.y, primaryCol, false);
        }
      }
      workDataRef.current = next;
      onLayerDataChange(active.id, new Uint8ClampedArray(next));
      return;
    }

    if (activeTool === 'blur' || activeTool === 'sharpen' || activeTool === 'dodge' || activeTool === 'burn' || activeTool === 'sponge') {
      for (let k = 1; k < seg.length; k++) {
        applyFxBrushAt(work, width, height, seg[k].x, seg[k].y, Math.max(0, (brushSize - 1) / 2), activeTool, spongeSaturate);
      }
    } else if (activeTool === 'smudge') {
      for (let k = 1; k < seg.length; k++) {
        const pt = seg[k];
        if (!inBounds(pt.x, pt.y)) continue;
        const sc = smudgeColorRef.current;
        if (sc && sc[3] > 0) {
          paintPixel(work, pt.x, pt.y, [sc[0], sc[1], sc[2], Math.round(sc[3] * 0.55)], false);
        }
        const i = (pt.y * width + pt.x) * 4;
        if (sc) {
          smudgeColorRef.current = [
            Math.round(sc[0] * 0.5 + work[i] * 0.5),
            Math.round(sc[1] * 0.5 + work[i + 1] * 0.5),
            Math.round(sc[2] * 0.5 + work[i + 2] * 0.5),
            Math.round(sc[3] * 0.5 + work[i + 3] * 0.5),
          ];
        }
      }
    } else {
      for (let k = 1; k < seg.length; k++) {
        paintBrushAt(work, seg[k].x, seg[k].y, primaryCol, activeTool);
      }
    }
    onLayerDataChange(active.id, new Uint8ClampedArray(work));
  };

  const handlePointerUp = () => {
    if (isPanningRef.current) {
      isPanningRef.current = false;
      return;
    }
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    const preview = dragPreview;
    setDragPreview(null);

    if (activeTool === 'select_rect' && preview) {
      const minX = Math.max(0, Math.min(preview.start.x, preview.curr.x));
      const maxX = Math.min(width - 1, Math.max(preview.start.x, preview.curr.x));
      const minY = Math.max(0, Math.min(preview.start.y, preview.curr.y));
      const maxY = Math.min(height - 1, Math.max(preview.start.y, preview.curr.y));
      if (minX <= maxX && minY <= maxY) {
        const mask = new Uint8Array(width * height);
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            mask[y * width + x] = 1;
          }
        }
        onSelectionChange(mergeSelection(selection, mask, selMode));
      }
    } else if (activeTool === 'lasso' && preview && preview.lasso && preview.lasso.length >= 3) {
      const pts = fillPolygonScanline(preview.lasso, 0, 0, width - 1, height - 1);
      const mask = new Uint8Array(width * height);
      for (const p of pts) {
        if (inBounds(p.x, p.y)) mask[p.y * width + p.x] = 1;
      }
      onSelectionChange(mergeSelection(selection, mask, selMode));
    } else if (activeTool === 'line' && preview) {
      const active = getActiveLayer();
      if (active && !active.isFolder && !active.locked) {
        onCommitBeforeEdit();
        const next = new Uint8ClampedArray(active.data);
        const alpha = Math.round(Math.max(0, Math.min(1, brushOpacity)) * 255);
        const c1 = hexToRgba(activeColor, alpha);
        const c2 = hexToRgba(secondaryColor, alpha);
        let pts: Point[] = [];
        if (shapeKind === 0) pts = bresenhamLine(preview.start.x, preview.start.y, preview.curr.x, preview.curr.y);
        else if (shapeKind === 1) pts = getRectPoints(preview.start.x, preview.start.y, preview.curr.x, preview.curr.y, shapeFilled);
        else if (shapeKind === 2) pts = getEllipsePoints(preview.start.x, preview.start.y, preview.curr.x, preview.curr.y, shapeFilled);
        else pts = getPolygonShapePoints(preview.start.x, preview.start.y, preview.curr.x, preview.curr.y, shapeSides, shapeFilled);

        pts.forEach((pt, idx) => {
          const useCol = twoToneLine && idx % 2 === 1 ? c2 : c1;
          paintBrushAt(next, pt.x, pt.y, useCol, 'pencil');
        });
        onLayerDataChange(active.id, next);
      }
    } else if (activeTool === 'gradient_dither' && preview) {
      const active = getActiveLayer();
      if (active && !active.isFolder && !active.locked) {
        onCommitBeforeEdit();
        const next = new Uint8ClampedArray(active.data);
        const alpha = Math.round(Math.max(0, Math.min(1, brushOpacity)) * 255);
        const c1 = hexToRgba(activeColor, alpha);
        const c2 = hexToRgba(secondaryColor, alpha);
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const col = getDitherGradientColor(x, y, preview.start.x, preview.start.y, preview.curr.x, preview.curr.y, c1, c2);
            paintPixel(next, x, y, col, false);
          }
        }
        onLayerDataChange(active.id, next);
      }
    }

    workDataRef.current = null;
    backupDataRef.current = null;
    strokePtsRef.current = [];
    lastCellRef.current = null;
    smudgeColorRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZoom = Math.max(0.5, Math.min(64, zoom * factor));
    onZoomPanChange(nextZoom, panX, panY);
  };

  // Main render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    // Workspace backdrop
    ctx.fillStyle = '#b5b5b5';
    ctx.fillRect(0, 0, cw, ch);

    const drawW = width * zoom;
    const drawH = height * zoom;
    const left = Math.round(cw / 2 + panX - drawW / 2);
    const top = Math.round(ch / 2 + panY - drawH / 2);

    // Subtle drop shadow around canvas
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(left + 4, top + 4, drawW, drawH);

    // Background mode pattern inside canvas
    if (bgMode === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(left, top, drawW, drawH);
    } else if (bgMode === 'light_check' || bgMode === 'dark_check') {
      const cA = bgMode === 'light_check' ? '#f3f4f6' : '#374151';
      const cB = bgMode === 'light_check' ? '#cbd5e1' : '#1f2937';
      const sq = Math.max(4, Math.min(16, zoom));
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, drawW, drawH);
      ctx.clip();
      for (let y = top; y < top + drawH; y += sq) {
        for (let x = left; x < left + drawW; x += sq) {
          const odd = (Math.floor((x - left) / sq) + Math.floor((y - top) / sq)) % 2 === 1;
          ctx.fillStyle = odd ? cB : cA;
          ctx.fillRect(x, y, sq, sq);
        }
      }
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.strokeRect(left - 0.5, top - 0.5, drawW + 1, drawH + 1);
    }

    // Onion skinning (previous frame)
    if (onionFrameData && !overrideFrameData) {
      const off = getOffscreen(width, height);
      const octx = off.getContext('2d')!;
      octx.putImageData(new ImageData(new Uint8ClampedArray(onionFrameData), width, height), 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, left, top, drawW, drawH);
      ctx.restore();
    }

    // Composite pixels (override for playback or filter preview)
    const finalRgba =
      overrideFrameData ??
      compositePreviewData ??
      compositeLayers(layers, width, height, bgMode);

    const off = getOffscreen(width, height);
    const octx = off.getContext('2d')!;
    octx.putImageData(new ImageData(new Uint8ClampedArray(finalRgba), width, height), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, left, top, drawW, drawH);

    // Canvas border
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(left - 0.5, top - 0.5, drawW + 1, drawH + 1);

    // Grid overlay
    if (showGrid && zoom >= 4) {
      const stepX = Math.max(1, gridStepX);
      const stepY = Math.max(1, gridStepY);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = stepX; x < width; x += stepX) {
        const sx = Math.round(left + x * zoom) + 0.5;
        ctx.moveTo(sx, top);
        ctx.lineTo(sx, top + drawH);
      }
      for (let y = stepY; y < height; y += stepY) {
        const sy = Math.round(top + y * zoom) + 0.5;
        ctx.moveTo(left, sy);
        ctx.lineTo(left + drawW, sy);
      }
      ctx.stroke();
    }

    // Mirror guides
    if (mirrorCount > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(74, 140, 242, 0.85)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      if (mirrorCount === 2) {
        ctx.beginPath();
        if (mirrorAxisY) {
          const my = top + drawH / 2;
          ctx.moveTo(left, my);
          ctx.lineTo(left + drawW, my);
        } else {
          const mx = left + drawW / 2;
          ctx.moveTo(mx, top);
          ctx.lineTo(mx, top + drawH);
        }
        ctx.stroke();
      } else {
        const cx = left + drawW / 2;
        const cy = top + drawH / 2;
        const rad = Math.max(drawW, drawH) * 0.6;
        for (let i = 0; i < mirrorCount; i++) {
          const a = (i / mirrorCount) * Math.PI;
          ctx.beginPath();
          ctx.moveTo(cx - Math.cos(a) * rad, cy - Math.sin(a) * rad);
          ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Live drag preview for line / shapes / gradient dither / selection rect / lasso
    if (dragPreview) {
      if (activeTool === 'line') {
        let pts: Point[] = [];
        if (shapeKind === 0) pts = bresenhamLine(dragPreview.start.x, dragPreview.start.y, dragPreview.curr.x, dragPreview.curr.y);
        else if (shapeKind === 1) pts = getRectPoints(dragPreview.start.x, dragPreview.start.y, dragPreview.curr.x, dragPreview.curr.y, shapeFilled);
        else if (shapeKind === 2) pts = getEllipsePoints(dragPreview.start.x, dragPreview.start.y, dragPreview.curr.x, dragPreview.curr.y, shapeFilled);
        else pts = getPolygonShapePoints(dragPreview.start.x, dragPreview.start.y, dragPreview.curr.x, dragPreview.curr.y, shapeSides, shapeFilled);

        pts.forEach((pt, idx) => {
          const c = twoToneLine && idx % 2 === 1 ? secondaryColor : activeColor;
          ctx.fillStyle = c;
          ctx.globalAlpha = 0.78;
          ctx.fillRect(left + pt.x * zoom, top + pt.y * zoom, zoom, zoom);
        });
        ctx.globalAlpha = 1;
      } else if (activeTool === 'gradient_dither') {
        ctx.save();
        ctx.strokeStyle = '#4a8cf2';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(left + (dragPreview.start.x + 0.5) * zoom, top + (dragPreview.start.y + 0.5) * zoom);
        ctx.lineTo(left + (dragPreview.curr.x + 0.5) * zoom, top + (dragPreview.curr.y + 0.5) * zoom);
        ctx.stroke();
        ctx.restore();
      } else if (activeTool === 'select_rect') {
        const minX = Math.min(dragPreview.start.x, dragPreview.curr.x);
        const maxX = Math.max(dragPreview.start.x, dragPreview.curr.x);
        const minY = Math.min(dragPreview.start.y, dragPreview.curr.y);
        const maxY = Math.max(dragPreview.start.y, dragPreview.curr.y);
        ctx.save();
        ctx.fillStyle = 'rgba(74, 140, 242, 0.18)';
        ctx.fillRect(left + minX * zoom, top + minY * zoom, (maxX - minX + 1) * zoom, (maxY - minY + 1) * zoom);
        ctx.strokeStyle = '#4a8cf2';
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(left + minX * zoom, top + minY * zoom, (maxX - minX + 1) * zoom, (maxY - minY + 1) * zoom);
        ctx.restore();
      } else if (activeTool === 'lasso' && dragPreview.lasso && dragPreview.lasso.length > 1) {
        ctx.save();
        ctx.strokeStyle = '#4a8cf2';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        dragPreview.lasso.forEach((p, idx) => {
          const sx = left + (p.x + 0.5) * zoom;
          const sy = top + (p.y + 0.5) * zoom;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Curve / Select polygon point preview
    if (pointList.length > 0 && (activeTool === 'curve' || activeTool === 'select_line')) {
      if (activeTool === 'curve' && pointList.length >= 2) {
        const curvePts = sampleBezier(pointList);
        ctx.fillStyle = activeColor;
        ctx.globalAlpha = 0.8;
        for (const p of curvePts) {
          ctx.fillRect(left + p.x * zoom, top + p.y * zoom, zoom, zoom);
        }
        ctx.globalAlpha = 1;
      } else if (activeTool === 'select_line' && pointList.length >= 2) {
        ctx.save();
        ctx.strokeStyle = '#4a8cf2';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        pointList.forEach((p, idx) => {
          const sx = left + (p.x + 0.5) * zoom;
          const sy = top + (p.y + 0.5) * zoom;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        if (pointList.length >= 3) ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }

      // Draw control handles
      pointList.forEach((p, idx) => {
        const sx = left + (p.x + 0.5) * zoom;
        const sy = top + (p.y + 0.5) * zoom;
        ctx.fillStyle = idx === 0 ? '#22c55e' : '#facc15';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // Selection marching ants edges
    if (selection) {
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -marchOffset;
      ctx.strokeStyle = '#000000';
      ctx.beginPath();
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = y * width + x;
          if (!selection[p]) continue;
          const sx = left + x * zoom;
          const sy = top + y * zoom;
          if (y === 0 || !selection[p - width]) { ctx.moveTo(sx, sy); ctx.lineTo(sx + zoom, sy); }
          if (y === height - 1 || !selection[p + width]) { ctx.moveTo(sx, sy + zoom); ctx.lineTo(sx + zoom, sy + zoom); }
          if (x === 0 || !selection[p - 1]) { ctx.moveTo(sx, sy); ctx.lineTo(sx, sy + zoom); }
          if (x === width - 1 || !selection[p + 1]) { ctx.moveTo(sx + zoom, sy); ctx.lineTo(sx + zoom, sy + zoom); }
        }
      }
      ctx.stroke();
      ctx.lineDashOffset = -marchOffset + 4;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();
    }

    // Brush cursor footprint & color dot
    if (showBrushCursor && hoverCell && inBounds(hoverCell.x, hoverCell.y) && !overrideFrameData) {
      const start = -Math.floor((brushSize - 1) / 2);
      const sx = left + (hoverCell.x + start) * zoom;
      const sy = top + (hoverCell.y + start) * zoom;
      const box = brushSize * zoom;
      const isBrush =
        activeTool === 'pencil' ||
        activeTool === 'dither' ||
        activeTool === 'random_spray' ||
        activeTool === 'eraser' ||
        activeTool === 'spray_eraser' ||
        activeTool === 'blur' ||
        activeTool === 'sharpen' ||
        activeTool === 'dodge' ||
        activeTool === 'burn' ||
        activeTool === 'sponge' ||
        activeTool === 'smudge';

      if (isBrush) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx - 0.5, sy - 0.5, box + 1, box + 1);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, box - 1), Math.max(1, box - 1));
        if (activeTool !== 'eraser' && activeTool !== 'spray_eraser') {
          ctx.fillStyle = activeColor;
          ctx.fillRect(
            left + hoverCell.x * zoom + zoom * 0.3,
            top + hoverCell.y * zoom + zoom * 0.3,
            Math.max(2, zoom * 0.4),
            Math.max(2, zoom * 0.4)
          );
        }
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect(left + hoverCell.x * zoom, top + hoverCell.y * zoom, zoom, zoom);
      }
    }
  }, [
    width,
    height,
    layers,
    bgMode,
    zoom,
    panX,
    panY,
    showGrid,
    gridStepX,
    gridStepY,
    mirrorCount,
    mirrorAxisY,
    hoverCell,
    dragPreview,
    pointList,
    selection,
    marchOffset,
    showBrushCursor,
    activeTool,
    activeColor,
    secondaryColor,
    brushSize,
    shapeKind,
    shapeFilled,
    shapeSides,
    twoToneLine,
    onionFrameData,
    overrideFrameData,
    compositePreviewData,
  ]);

  // Trigger resize redraw
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setHoverCell((c) => (c ? { ...c } : null));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden touch-none">
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-crosshair"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setHoverCell(null)}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />
      {hoverCell && inBounds(hoverCell.x, hoverCell.y) && (
        <div className="pointer-events-none fixed bottom-14 left-1/2 -translate-x-1/2 bg-black/55 px-2 py-0.5 rounded text-[9px] text-white/90">
          {hoverCell.x}, {hoverCell.y} · {Math.round(zoom * 100)}%
        </div>
      )}
    </div>
  );
};
