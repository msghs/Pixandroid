import { hexToRgba, hsvToRgb, rgbToHsv } from './algorithms';

export type FilterId =
  | 'blur'
  | 'gauss'
  | 'motion'
  | 'contrast'
  | 'hue'
  | 'grey'
  | 'noise'
  | 'replace';

export interface FilterParams {
  radius: number;
  distance: number;
  angle: number;
  bright: number;
  contrast: number;
  hue: number;
  sat: number;
  light: number;
  amount: number;
  mono: boolean;
  from: string;
  to: string;
  tol: number;
}

export const DEFAULT_FILTER_PARAMS: FilterParams = {
  radius: 1,
  distance: 3,
  angle: 0,
  bright: 0,
  contrast: 0,
  hue: 0,
  sat: 0,
  light: 0,
  amount: 100,
  mono: true,
  from: '#eb2929',
  to: '#3b82f6',
  tol: 15,
};

function premul(src: Uint8ClampedArray): Float32Array {
  const f = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] / 255;
    f[i] = src[i] * a;
    f[i + 1] = src[i + 1] * a;
    f[i + 2] = src[i + 2] * a;
    f[i + 3] = src[i + 3];
  }
  return f;
}

function unpremul(f: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(f.length);
  for (let i = 0; i < f.length; i += 4) {
    const a = f[i + 3];
    if (a >= 0.5) {
      const k = 255 / a;
      out[i] = Math.max(0, Math.min(255, Math.round(f[i] * k)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round(f[i + 1] * k)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round(f[i + 2] * k)));
      out[i + 3] = Math.max(0, Math.min(255, Math.round(a)));
    }
  }
  return out;
}

function boxPass(f: Float32Array, lines: number, length: number, lineStep: number, step: number, r: number): Float32Array {
  const out = new Float32Array(f);
  const norm = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) {
        const idx = Math.max(0, Math.min(length - 1, k));
        sum += f[base + idx * step + c];
      }
      for (let x = 0; x < length; x++) {
        out[base + x * step + c] = sum * norm;
        const addI = Math.min(x + r + 1, length - 1);
        const subI = Math.max(x - r, 0);
        sum += f[base + addI * step + c] - f[base + subI * step + c];
      }
    }
  }
  return out;
}

function applyBoxBlur(src: Uint8ClampedArray, w: number, h: number, r: number, passes: number): Uint8ClampedArray {
  if (r <= 0) return new Uint8ClampedArray(src);
  let f = premul(src);
  const rr = passes === 1 ? r : Math.max(1, Math.round(r * 0.6));
  for (let p = 0; p < passes; p++) {
    f = boxPass(f, h, w, w * 4, 4, rr);
    f = boxPass(f, w, h, 4, w * 4, rr);
  }
  return unpremul(f);
}

export function applyFilter(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  id: FilterId,
  p: FilterParams
): Uint8ClampedArray {
  if (id === 'blur') return applyBoxBlur(src, w, h, Math.max(1, Math.round(p.radius)), 1);
  if (id === 'gauss') return applyBoxBlur(src, w, h, Math.max(1, Math.round(p.radius)), 3);

  if (id === 'motion') {
    const d = Math.max(1, Math.round(p.distance));
    const rad = (p.angle * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const f = premul(src);
    const out = new Float32Array(f.length);
    const samples = d * 2 + 1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
        for (let k = -d; k <= d; k++) {
          const nx = Math.max(0, Math.min(w - 1, Math.round(x + dx * k)));
          const ny = Math.max(0, Math.min(h - 1, Math.round(y + dy * k)));
          const ni = (ny * w + nx) * 4;
          s0 += f[ni]; s1 += f[ni + 1]; s2 += f[ni + 2]; s3 += f[ni + 3];
        }
        const oi = (y * w + x) * 4;
        out[oi] = s0 / samples;
        out[oi + 1] = s1 / samples;
        out[oi + 2] = s2 / samples;
        out[oi + 3] = s3 / samples;
      }
    }
    return unpremul(out);
  }

  const out = new Uint8ClampedArray(src);

  if (id === 'contrast') {
    const br = (p.bright / 100) * 255;
    const cf = Math.pow(1 + p.contrast / 100, 2);
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const v = ((out[i + c] + br - 128) * cf) + 128;
        out[i + c] = Math.max(0, Math.min(255, Math.round(v)));
      }
    }
    return out;
  }

  if (id === 'hue') {
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const [hh, ss, vv] = rgbToHsv(out[i], out[i + 1], out[i + 2]);
      const nh = (hh + p.hue + 360) % 360;
      const ns = Math.max(0, Math.min(1, ss + p.sat / 100));
      const nv = Math.max(0, Math.min(1, vv + p.light / 100));
      const [nr, ng, nb] = hsvToRgb(nh, ns, nv);
      out[i] = nr; out[i + 1] = ng; out[i + 2] = nb;
    }
    return out;
  }

  if (id === 'grey') {
    const amt = p.amount / 100;
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const l = 0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2];
      out[i] = Math.round(out[i] * (1 - amt) + l * amt);
      out[i + 1] = Math.round(out[i + 1] * (1 - amt) + l * amt);
      out[i + 2] = Math.round(out[i + 2] * (1 - amt) + l * amt);
    }
    return out;
  }

  if (id === 'noise') {
    const amt = (p.amount / 100) * 120;
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      if (p.mono) {
        const d = (Math.random() - 0.5) * 2 * amt;
        out[i] = Math.max(0, Math.min(255, Math.round(out[i] + d)));
        out[i + 1] = Math.max(0, Math.min(255, Math.round(out[i + 1] + d)));
        out[i + 2] = Math.max(0, Math.min(255, Math.round(out[i + 2] + d)));
      } else {
        out[i] = Math.max(0, Math.min(255, Math.round(out[i] + (Math.random() - 0.5) * 2 * amt)));
        out[i + 1] = Math.max(0, Math.min(255, Math.round(out[i + 1] + (Math.random() - 0.5) * 2 * amt)));
        out[i + 2] = Math.max(0, Math.min(255, Math.round(out[i + 2] + (Math.random() - 0.5) * 2 * amt)));
      }
    }
    return out;
  }

  if (id === 'replace') {
    const fromC = hexToRgba(p.from);
    const toC = hexToRgba(p.to);
    const maxDist = (p.tol / 100) * 442;
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const dist = Math.hypot(out[i] - fromC[0], out[i + 1] - fromC[1], out[i + 2] - fromC[2]);
      if (dist <= maxDist) {
        out[i] = toC[0]; out[i + 1] = toC[1]; out[i + 2] = toC[2];
      }
    }
    return out;
  }

  return out;
}
