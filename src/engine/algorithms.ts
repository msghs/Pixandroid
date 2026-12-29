import type { Point } from './types';

export const BAYER_4X4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

export type RGBA = [number, number, number, number];

export function hexToRgba(hex: string, alpha = 255): RGBA {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toH = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const mx = Math.max(rn, gn, bn);
  const mn = Math.min(rn, gn, bn);
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === rn) h = ((gn - bn) / d) % 6;
    else if (mx === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = mx === 0 ? 0 : d / mx;
  return [h, s, mx];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const hh = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hh < 1) { r = c; g = x; }
  else if (hh < 2) { r = x; g = c; }
  else if (hh < 3) { g = c; b = x; }
  else if (hh < 4) { g = x; b = c; }
  else if (hh < 5) { r = x; b = c; }
  else { r = c; b = x; }
  const m = v - c;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export function bresenhamLine(x0: number, y0: number, x1: number, y1: number): Point[] {
  const pts: Point[] = [];
  let cx = Math.floor(x0);
  let cy = Math.floor(y0);
  const tx = Math.floor(x1);
  const ty = Math.floor(y1);
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  while (true) {
    pts.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
  return pts;
}

/** Aseprite-style pixel-perfect filter removes redundant L-corners from 1px strokes */
export function filterPixelPerfect(pts: Point[]): Point[] {
  if (pts.length < 3) return pts;
  const out: Point[] = [pts[0]];
  let i = 1;
  while (i < pts.length - 1) {
    const prev = out[out.length - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const isLCorner =
      (prev.x === curr.x || prev.y === curr.y) &&
      (curr.x === next.x || curr.y === next.y) &&
      prev.x !== next.x &&
      prev.y !== next.y;
    if (isLCorner) {
      i++;
      continue;
    }
    out.push(curr);
    i++;
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function snapLineAngle(x0: number, y0: number, x1: number, y1: number): Point {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return { x: x1, y: y1 };
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 8; // 22.5° Aseprite-friendly steps (includes 2:1!)
  const snapped = Math.round(angle / step) * step;
  return {
    x: Math.round(x0 + Math.cos(snapped) * dist),
    y: Math.round(y0 + Math.sin(snapped) * dist),
  };
}

export function sampleBezier(points: Point[]): Point[] {
  if (points.length < 2) return points.slice();
  if (points.length === 2) {
    return bresenhamLine(points[0].x, points[0].y, points[1].x, points[1].y);
  }
  let approxLen = 0;
  for (let i = 1; i < points.length; i++) {
    approxLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  const steps = Math.max(12, Math.ceil(approxLen * 2));
  const sampled: Point[] = [];

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    let work = points.map((p) => ({ x: p.x, y: p.y }));
    while (work.length > 1) {
      const next: { x: number; y: number }[] = [];
      for (let i = 0; i < work.length - 1; i++) {
        next.push({
          x: work[i].x + (work[i + 1].x - work[i].x) * t,
          y: work[i].y + (work[i + 1].y - work[i].y) * t,
        });
      }
      work = next;
    }
    const px = Math.round(work[0].x);
    const py = Math.round(work[0].y);
    if (sampled.length === 0 || sampled[sampled.length - 1].x !== px || sampled[sampled.length - 1].y !== py) {
      sampled.push({ x: px, y: py });
    }
  }

  // Connect adjacent sampled points cleanly with Bresenham
  const out: Point[] = [];
  for (let i = 0; i < sampled.length; i++) {
    if (i === 0) out.push(sampled[0]);
    else {
      const seg = bresenhamLine(sampled[i - 1].x, sampled[i - 1].y, sampled[i].x, sampled[i].y);
      for (let k = 1; k < seg.length; k++) out.push(seg[k]);
    }
  }
  return out;
}

export function getRectPoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const pts: Point[] = [];
  if (filled) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) pts.push({ x, y });
    }
  } else {
    for (let x = minX; x <= maxX; x++) {
      pts.push({ x, y: minY });
      if (maxY !== minY) pts.push({ x, y: maxY });
    }
    for (let y = minY + 1; y < maxY; y++) {
      pts.push({ x: minX, y });
      if (maxX !== minX) pts.push({ x: maxX, y });
    }
  }
  return pts;
}

export function getEllipsePoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(0.5, (maxX - minX + 1) / 2);
  const ry = Math.max(0.5, (maxY - minY + 1) / 2);
  const pts: Point[] = [];

  if (filled) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) pts.push({ x, y });
      }
    }
  } else {
    const steps = Math.max(16, Math.ceil(Math.PI * (rx + ry) * 2));
    const seen = new Set<string>();
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(a) * (rx - 0.5));
      const y = Math.round(cy + Math.sin(a) * (ry - 0.5));
      const key = `${x},${y}`;
      if (!seen.has(key)) {
        seen.add(key);
        pts.push({ x, y });
      }
    }
  }
  return pts;
}

export function getPolygonShapePoints(x0: number, y0: number, x1: number, y1: number, sides: number, filled: boolean): Point[] {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = Math.max(1, Math.abs(x1 - x0) / 2);
  const ry = Math.max(1, Math.abs(y1 - y0) / 2);
  const verts: Point[] = [];
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i / sides) * Math.PI * 2;
    verts.push({ x: Math.round(cx + Math.cos(a) * rx), y: Math.round(cy + Math.sin(a) * ry) });
  }
  if (filled) {
    return fillPolygonScanline(verts, Math.min(x0, x1) - 1, Math.min(y0, y1) - 1, Math.max(x0, x1) + 1, Math.max(y0, y1) + 1);
  }
  const pts: Point[] = [];
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    pts.push(...bresenhamLine(a.x, a.y, b.x, b.y));
  }
  return pts;
}

export function fillPolygonScanline(verts: Point[], minX: number, minY: number, maxX: number, maxY: number): Point[] {
  const pts: Point[] = [];
  if (verts.length < 3) return pts;
  for (let y = minY; y <= maxY; y++) {
    const nodes: number[] = [];
    let j = verts.length - 1;
    for (let i = 0; i < verts.length; i++) {
      const vi = verts[i];
      const vj = verts[j];
      if ((vi.y < y && vj.y >= y) || (vj.y < y && vi.y >= y)) {
        nodes.push(vi.x + ((y - vi.y) / (vj.y - vi.y)) * (vj.x - vi.x));
      }
      j = i;
    }
    nodes.sort((a, b) => a - b);
    for (let i = 0; i < nodes.length - 1; i += 2) {
      const start = Math.max(minX, Math.ceil(nodes[i]));
      const end = Math.min(maxX, Math.floor(nodes[i + 1]));
      for (let x = start; x <= end; x++) pts.push({ x, y });
    }
  }
  return pts;
}

export function getBrushOffsets(size: number, circle: boolean): Point[] {
  const pts: Point[] = [];
  if (size <= 1) return [{ x: 0, y: 0 }];
  const r = (size - 1) / 2;
  const start = -Math.floor((size - 1) / 2);
  const end = start + size - 1;
  for (let dy = start; dy <= end; dy++) {
    for (let dx = start; dx <= end; dx++) {
      if (circle) {
        const cx = (start + end) / 2;
        const dist = Math.hypot(dx - cx, dy - cx);
        if (dist <= r + 0.35) pts.push({ x: dx, y: dy });
      } else {
        pts.push({ x: dx, y: dy });
      }
    }
  }
  return pts;
}

export function getMirrorPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  mirrorCount: number,
  mirrorAxisY: boolean
): Point[] {
  if (mirrorCount <= 1) return [{ x, y }];
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const out: Point[] = [{ x, y }];
  if (mirrorCount === 2) {
    if (mirrorAxisY) {
      out.push({ x, y: Math.round(cy * 2 - y) });
    } else {
      out.push({ x: Math.round(cx * 2 - x), y });
    }
    return out;
  }
  if (mirrorCount === 4) {
    const mx = Math.round(cx * 2 - x);
    const my = Math.round(cy * 2 - y);
    out.push({ x: mx, y }, { x, y: my }, { x: mx, y: my });
    return out;
  }
  const dx = x - cx;
  const dy = y - cy;
  for (let i = 1; i < mirrorCount; i++) {
    const a = (i / mirrorCount) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    out.push({
      x: Math.round(cx + dx * cos - dy * sin),
      y: Math.round(cy + dx * sin + dy * cos),
    });
  }
  return out;
}

export function floodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sx: number,
  sy: number,
  newColor: RGBA,
  tolerance: number,
  contiguous: boolean,
  selection: Uint8Array | null
): number {
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return 0;
  const sIdx = (sy * width + sx) * 4;
  const tr = data[sIdx], tg = data[sIdx + 1], tb = data[sIdx + 2], ta = data[sIdx + 3];
  const maxDist = tolerance * 442; // sqrt(255^2 * 3) ~= 441.67

  const match = (idx: number) => {
    const a = data[idx + 3];
    if (ta === 0 && a === 0) return true;
    if (Math.abs(a - ta) > Math.max(4, tolerance * 255)) return false;
    const dr = data[idx] - tr;
    const dg = data[idx + 1] - tg;
    const db = data[idx + 2] - tb;
    return Math.hypot(dr, dg, db) <= maxDist;
  };

  if (
    tr === newColor[0] &&
    tg === newColor[1] &&
    tb === newColor[2] &&
    ta === newColor[3]
  ) {
    return 0;
  }

  let changed = 0;
  if (!contiguous) {
    for (let p = 0; p < width * height; p++) {
      if (selection && !selection[p]) continue;
      const i = p * 4;
      if (match(i)) {
        data[i] = newColor[0];
        data[i + 1] = newColor[1];
        data[i + 2] = newColor[2];
        data[i + 3] = newColor[3];
        changed++;
      }
    }
    return changed;
  }

  const visited = new Uint8Array(width * height);
  const stack: number[] = [sy * width + sx];
  visited[sy * width + sx] = 1;

  while (stack.length > 0) {
    const p = stack.pop()!;
    if (selection && !selection[p]) continue;
    const i = p * 4;
    if (!match(i)) continue;
    data[i] = newColor[0];
    data[i + 1] = newColor[1];
    data[i + 2] = newColor[2];
    data[i + 3] = newColor[3];
    changed++;

    const x = p % width;
    const y = (p - x) / width;
    if (x > 0 && !visited[p - 1]) { visited[p - 1] = 1; stack.push(p - 1); }
    if (x < width - 1 && !visited[p + 1]) { visited[p + 1] = 1; stack.push(p + 1); }
    if (y > 0 && !visited[p - width]) { visited[p - width] = 1; stack.push(p - width); }
    if (y < height - 1 && !visited[p + width]) { visited[p + width] = 1; stack.push(p + width); }
  }
  return changed;
}

export function magicWandSelect(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sx: number,
  sy: number,
  tolerance: number,
  contiguous: boolean
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return mask;
  const sIdx = (sy * width + sx) * 4;
  const tr = data[sIdx], tg = data[sIdx + 1], tb = data[sIdx + 2], ta = data[sIdx + 3];
  const maxDist = tolerance * 442;

  const match = (idx: number) => {
    const a = data[idx + 3];
    if (ta === 0 && a === 0) return true;
    if (Math.abs(a - ta) > Math.max(4, tolerance * 255)) return false;
    return Math.hypot(data[idx] - tr, data[idx + 1] - tg, data[idx + 2] - tb) <= maxDist;
  };

  if (!contiguous) {
    for (let p = 0; p < width * height; p++) {
      if (match(p * 4)) mask[p] = 1;
    }
    return mask;
  }

  const visited = new Uint8Array(width * height);
  const stack = [sy * width + sx];
  visited[sy * width + sx] = 1;

  while (stack.length > 0) {
    const p = stack.pop()!;
    if (!match(p * 4)) continue;
    mask[p] = 1;
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0 && !visited[p - 1]) { visited[p - 1] = 1; stack.push(p - 1); }
    if (x < width - 1 && !visited[p + 1]) { visited[p + 1] = 1; stack.push(p + 1); }
    if (y > 0 && !visited[p - width]) { visited[p - width] = 1; stack.push(p - width); }
    if (y < height - 1 && !visited[p + width]) { visited[p + width] = 1; stack.push(p + width); }
  }
  return mask;
}

export function mergeSelection(
  existing: Uint8Array | null,
  incoming: Uint8Array,
  mode: 0 | 1 | 2
): Uint8Array | null {
  const len = incoming.length;
  const out = new Uint8Array(len);
  let count = 0;
  for (let i = 0; i < len; i++) {
    let val = 0;
    if (mode === 0) val = incoming[i];
    else if (mode === 1) val = (existing?.[i] || incoming[i]) ? 1 : 0;
    else val = existing?.[i] && !incoming[i] ? 1 : 0;
    out[i] = val;
    count += val;
  }
  return count > 0 ? out : null;
}

export function invertSelection(existing: Uint8Array | null, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  if (!existing) {
    out.fill(1);
    return out;
  }
  for (let i = 0; i < out.length; i++) out[i] = existing[i] ? 0 : 1;
  return out;
}

export function selectionFromAlpha(data: Uint8ClampedArray, width: number, height: number): Uint8Array | null {
  const out = new Uint8Array(width * height);
  let count = 0;
  for (let p = 0; p < width * height; p++) {
    if (data[p * 4 + 3] > 0) {
      out[p] = 1;
      count++;
    }
  }
  return count > 0 ? out : null;
}

export function flipBufferH(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const di = (y * w + (w - 1 - x)) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = data[si + 3];
    }
  }
  return out;
}

export function flipBufferV(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const di = ((h - 1 - y) * w + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = data[si + 3];
    }
  }
  return out;
}

export function invertBufferColors(data: Uint8ClampedArray, selection: Uint8Array | null): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const count = data.length / 4;
  for (let p = 0; p < count; p++) {
    if (selection && !selection[p]) continue;
    const i = p * 4;
    if (out[i + 3] === 0) continue;
    out[i] = 255 - out[i];
    out[i + 1] = 255 - out[i + 1];
    out[i + 2] = 255 - out[i + 2];
  }
  return out;
}

export function shiftBuffer(data: Uint8ClampedArray, w: number, h: number, dx: number, dy: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= w) continue;
      const si = (sy * w + sx) * 4;
      const di = (y * w + x) * 4;
      out[di] = data[si];
      out[di + 1] = data[si + 1];
      out[di + 2] = data[si + 2];
      out[di + 3] = data[si + 3];
    }
  }
  return out;
}

export function resizeBufferNearest(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor((y * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor((x * sw) / dw));
      const si = (sy * sw + sx) * 4;
      const di = (y * dw + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = src[si + 3];
    }
  }
  return out;
}

export function cropOrExpandBuffer(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dw * dh * 4);
  const copyW = Math.min(sw, dw);
  const copyH = Math.min(sh, dh);
  for (let y = 0; y < copyH; y++) {
    for (let x = 0; x < copyW; x++) {
      const si = (y * sw + x) * 4;
      const di = (y * dw + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = src[si + 3];
    }
  }
  return out;
}

export function getDitherGradientColor(
  x: number,
  y: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c1: RGBA,
  c2: RGBA
): RGBA {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0.001) {
    t = ((x - x0) * dx + (y - y0) * dy) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const threshold = BAYER_4X4[((y % 4) + 4) % 4][((x % 4) + 4) % 4];
  return t > threshold ? c2 : c1;
}

export function applyFxBrushAt(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  fx: 'blur' | 'sharpen' | 'dodge' | 'burn' | 'sponge',
  spongeSaturate: boolean
): void {
  const r = Math.max(0, Math.floor(radius));
  const snap = fx === 'blur' || fx === 'sharpen' ? new Uint8ClampedArray(data) : null;

  for (let dy = -r; dy <= r; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= h) continue;
    for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx;
      if (x < 0 || x >= w) continue;
      if (dx * dx + dy * dy > (r + 0.4) * (r + 0.4)) continue;
      const i = (y * w + x) * 4;
      if (data[i + 3] === 0) continue;

      if (fx === 'dodge') {
        data[i] = Math.min(255, data[i] + 14);
        data[i + 1] = Math.min(255, data[i + 1] + 14);
        data[i + 2] = Math.min(255, data[i + 2] + 14);
      } else if (fx === 'burn') {
        data[i] = Math.max(0, data[i] - 14);
        data[i + 1] = Math.max(0, data[i + 1] - 14);
        data[i + 2] = Math.max(0, data[i + 2] - 14);
      } else if (fx === 'sponge') {
        const [hh, ss, vv] = rgbToHsv(data[i], data[i + 1], data[i + 2]);
        const ns = spongeSaturate ? Math.min(1, ss + 0.08) : Math.max(0, ss - 0.08);
        const [nr, ng, nb] = hsvToRgb(hh, ns, vv);
        data[i] = nr; data[i + 1] = ng; data[i + 2] = nb;
      } else if (fx === 'blur' && snap) {
        let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
        for (let ky = -1; ky <= 1; ky++) {
          const ny = Math.max(0, Math.min(h - 1, y + ky));
          for (let kx = -1; kx <= 1; kx++) {
            const nx = Math.max(0, Math.min(w - 1, x + kx));
            const ni = (ny * w + nx) * 4;
            const a = snap[ni + 3] / 255;
            sr += snap[ni] * a;
            sg += snap[ni + 1] * a;
            sb += snap[ni + 2] * a;
            sa += snap[ni + 3];
            cnt++;
          }
        }
        const avgA = sa / cnt;
        if (avgA > 1) {
          data[i] = Math.round((sr / cnt) * (255 / avgA));
          data[i + 1] = Math.round((sg / cnt) * (255 / avgA));
          data[i + 2] = Math.round((sb / cnt) * (255 / avgA));
        }
      } else if (fx === 'sharpen' && snap) {
        let sr = 0, sg = 0, sb = 0, cnt = 0;
        const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        for (const [kx, ky] of dirs) {
          const nx = Math.max(0, Math.min(w - 1, x + kx));
          const ny = Math.max(0, Math.min(h - 1, y + ky));
          const ni = (ny * w + nx) * 4;
          if (snap[ni + 3] === 0) continue;
          sr += snap[ni]; sg += snap[ni + 1]; sb += snap[ni + 2]; cnt++;
        }
        if (cnt > 0) {
          data[i] = Math.max(0, Math.min(255, Math.round(snap[i] + (snap[i] - sr / cnt) * 0.45)));
          data[i + 1] = Math.max(0, Math.min(255, Math.round(snap[i + 1] + (snap[i + 1] - sg / cnt) * 0.45)));
          data[i + 2] = Math.max(0, Math.min(255, Math.round(snap[i + 2] + (snap[i + 2] - sb / cnt) * 0.45)));
        }
      }
    }
  }
}
