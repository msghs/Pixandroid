import type { BgMode, Layer } from './types';

function lum(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clipColor(r: number, g: number, b: number): [number, number, number] {
  const l = lum(r, g, b);
  const n = Math.min(r, g, b);
  const x = Math.max(r, g, b);
  let rr = r;
  let gg = g;
  let bb = b;
  if (n < 0 && l !== n) {
    rr = l + ((rr - l) * l) / (l - n);
    gg = l + ((gg - l) * l) / (l - n);
    bb = l + ((bb - l) * l) / (l - n);
  }
  if (x > 1 && x !== l) {
    rr = l + ((rr - l) * (1 - l)) / (x - l);
    gg = l + ((gg - l) * (1 - l)) / (x - l);
    bb = l + ((bb - l) * (1 - l)) / (x - l);
  }
  return [clamp01(rr), clamp01(gg), clamp01(bb)];
}

function setLum(r: number, g: number, b: number, l: number): [number, number, number] {
  const d = l - lum(r, g, b);
  return clipColor(r + d, g + d, b + d);
}

function sat(r: number, g: number, b: number): number {
  return Math.max(r, g, b) - Math.min(r, g, b);
}

function setSat(r: number, g: number, b: number, s: number): [number, number, number] {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx === mn) return [0, 0, 0];
  const inv = s / (mx - mn);
  return [(r - mn) * inv, (g - mn) * inv, (b - mn) * inv];
}

function blendChannel(d: number, s: number, mode: number): number {
  switch (mode) {
    case 1: return Math.min(d, s); // Darken
    case 2: return d * s; // Multiply
    case 3: return s <= 0.001 ? 0 : clamp01(1 - (1 - d) / s); // Color Burn
    case 4: return clamp01(d + s - 1); // Linear Burn
    case 6: return Math.max(d, s); // Lighten
    case 7: return 1 - (1 - d) * (1 - s); // Screen
    case 8: return s >= 0.999 ? 1 : clamp01(d / (1 - s)); // Color Dodge
    case 9: return clamp01(d + s); // Linear Dodge
    case 10: return clamp01(d + s); // Add
    case 12: return d < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s); // Overlay
    case 13:
      return s < 0.5
        ? 2 * d * s + d * d * (1 - 2 * s)
        : Math.sqrt(Math.max(0, d)) * (2 * s - 1) + 2 * d * (1 - s); // Soft Light
    case 14: return s < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s); // Hard Light
    case 15:
      if (s < 0.5) return s <= 0.001 ? 0 : clamp01(1 - (1 - d) / (2 * s));
      return s >= 0.999 ? 1 : clamp01(d / (2 * (1 - s))); // Vivid Light
    case 16: return clamp01(d + 2 * s - 1); // Linear Light
    case 17: return s < 0.5 ? Math.min(d, 2 * s) : Math.max(d, 2 * (s - 0.5)); // Pin Light
    case 18: return d + s < 1 ? 0 : 1; // Hard Mix
    case 19: return 1 - d; // Invert
    case 20: return Math.abs(d - s); // Difference
    case 21: return d + s - 2 * d * s; // Exclusion
    case 22: return clamp01(d - s); // Subtract
    case 23: return s <= 0.001 ? 1 : clamp01(d / s); // Divide
    default: return s;
  }
}

function getEffectiveVisible(layer: Layer, layerMap: Map<number, Layer>): boolean {
  if (!layer.visible) return false;
  let parentId = layer.parentId;
  let guard = 0;
  while (parentId !== null && guard < 16) {
    const parent = layerMap.get(parentId);
    if (!parent) break;
    if (!parent.visible) return false;
    parentId = parent.parentId;
    guard++;
  }
  return true;
}

/**
 * Returns raster layers in bottom-to-top render order (folders excluded).
 * In our UI list, index 0 is top, so we reverse when compositing or keep layers stored bottom-to-top.
 * Storage convention: `layers[0]` is bottom-most layer, `layers[layers.length - 1]` is top-most.
 */
export function compositeLayers(
  layers: Layer[],
  width: number,
  height: number,
  bgMode: BgMode,
  forceWhiteBg = false
): Uint8ClampedArray {
  const pixelCount = width * height;
  const out = new Uint8ClampedArray(pixelCount * 4);

  if (forceWhiteBg || bgMode === 'white') {
    out.fill(255);
  }

  const layerMap = new Map<number, Layer>();
  for (const l of layers) layerMap.set(l.id, l);

  const rasterLayers: Layer[] = [];
  for (const l of layers) {
    if (!l.isFolder && getEffectiveVisible(l, layerMap)) {
      rasterLayers.push(l);
    }
  }

  const inv255 = 1 / 255;
  let lastBaseData: Uint8ClampedArray | null = null;

  for (let li = 0; li < rasterLayers.length; li++) {
    const layer = rasterLayers[li];
    const src = layer.data;
    const mode = layer.blend;
    const op = layer.opacity;
    const clipped = layer.clipped;

    if (!clipped) {
      lastBaseData = src;
    }

    const maskData = clipped ? lastBaseData : null;
    if (clipped && !maskData) continue;
    if (op <= 0) continue;

    for (let i = 0; i < out.length; i += 4) {
      const saRaw = src[i + 3];
      if (saRaw === 0) continue;

      let sa = saRaw * inv255 * op;
      if (maskData) {
        const ba = maskData[i + 3];
        if (ba === 0) continue;
        sa *= ba * inv255;
      }
      if (sa <= 0) continue;

      const sr = src[i] * inv255;
      const sg = src[i + 1] * inv255;
      const sb = src[i + 2] * inv255;

      const da = out[i + 3] * inv255;
      if (da === 0) {
        out[i] = src[i];
        out[i + 1] = src[i + 1];
        out[i + 2] = src[i + 2];
        out[i + 3] = Math.round(clamp01(sa) * 255);
        continue;
      }

      const dr = out[i] * inv255;
      const dg = out[i + 1] * inv255;
      const db = out[i + 2] * inv255;

      let br = sr;
      let bg = sg;
      let bb = sb;

      if (mode === 5) {
        if (lum(dr, dg, db) <= lum(sr, sg, sb)) {
          br = dr; bg = dg; bb = db;
        }
      } else if (mode === 11) {
        if (lum(dr, dg, db) >= lum(sr, sg, sb)) {
          br = dr; bg = dg; bb = db;
        }
      } else if (mode === 24) {
        const [tr, tg, tb] = setSat(sr, sg, sb, sat(dr, dg, db));
        [br, bg, bb] = setLum(tr, tg, tb, lum(dr, dg, db));
      } else if (mode === 25) {
        const [tr, tg, tb] = setSat(dr, dg, db, sat(sr, sg, sb));
        [br, bg, bb] = setLum(tr, tg, tb, lum(dr, dg, db));
      } else if (mode === 26) {
        [br, bg, bb] = setLum(sr, sg, sb, lum(dr, dg, db));
      } else if (mode === 27) {
        [br, bg, bb] = setLum(dr, dg, db, lum(sr, sg, sb));
      } else if (mode !== 0) {
        br = blendChannel(dr, sr, mode);
        bg = blendChannel(dg, sg, mode);
        bb = blendChannel(db, sb, mode);
      }

      const invA = 1 - sa;
      const outA = sa + da * invA;
      if (outA <= 0) {
        out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0;
      } else {
        out[i] = Math.round(((br * sa + dr * da * invA) / outA) * 255);
        out[i + 1] = Math.round(((bg * sa + dg * da * invA) / outA) * 255);
        out[i + 2] = Math.round(((bb * sa + db * da * invA) / outA) * 255);
        out[i + 3] = Math.round(outA * 255);
      }
    }
  }

  return out;
}

export function cloneLayer(l: Layer): Layer {
  return {
    ...l,
    data: new Uint8ClampedArray(l.data),
  };
}

export function createEmptyLayer(id: number, name: string, width: number, height: number, parentId: number | null = null): Layer {
  return {
    id,
    name,
    isFolder: false,
    parentId,
    expanded: true,
    visible: true,
    locked: false,
    clipped: false,
    opacity: 1,
    blend: 0,
    data: new Uint8ClampedArray(width * height * 4),
  };
}

export function createFolderLayer(id: number, name: string, parentId: number | null = null): Layer {
  return {
    id,
    name,
    isFolder: true,
    parentId,
    expanded: true,
    visible: true,
    locked: false,
    clipped: false,
    opacity: 1,
    blend: 0,
    data: new Uint8ClampedArray(0),
  };
}
