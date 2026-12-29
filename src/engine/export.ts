import { rgbaToHex } from './algorithms';
import type { AnimFrame } from './types';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function bufferToDataUrl(data: Uint8ClampedArray, width: number, height: number, scale = 1): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = new ImageData(new Uint8ClampedArray(data), width, height);
  ctx.putImageData(img, 0, 0);

  if (scale <= 1) return canvas.toDataURL('image/png');

  const out = document.createElement('canvas');
  out.width = width * scale;
  out.height = height * scale;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = false;
  octx.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export function exportPng(data: Uint8ClampedArray, width: number, height: number, filename: string, scale = 1) {
  const url = bufferToDataUrl(data, width, height, scale);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function exportSvg(data: Uint8ClampedArray, width: number, height: number, filename: string) {
  const rects: string[] = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a === 0) {
        x++;
        continue;
      }
      const r = data[i], g = data[i + 1], b = data[i + 2];
      let run = 1;
      while (x + run < width) {
        const ni = (y * width + x + run) * 4;
        if (data[ni] === r && data[ni + 1] === g && data[ni + 2] === b && data[ni + 3] === a) {
          run++;
        } else {
          break;
        }
      }
      const hex = rgbaToHex(r, g, b);
      const op = a < 255 ? ` fill-opacity="${(a / 255).toFixed(3)}"` : '';
      rects.push(`<rect x="${x}" y="${y}" width="${run}" height="1" fill="${hex}"${op}/>`);
      x += run;
    }
  }
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * 8}" height="${height * 8}" shape-rendering="crispEdges">\n${rects.join('\n')}\n</svg>\n`;
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), filename.endsWith('.svg') ? filename : `${filename}.svg`);
}

export function exportSpriteSheet(
  frames: AnimFrame[],
  width: number,
  height: number,
  cols: number,
  whiteBg: boolean,
  filename: string
) {
  const safeCols = Math.max(1, Math.min(frames.length, cols));
  const rows = Math.ceil(frames.length / safeCols);
  const sheet = document.createElement('canvas');
  sheet.width = width * safeCols;
  sheet.height = height * rows;
  const ctx = sheet.getContext('2d')!;
  if (whiteBg) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
  }
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = height;
  const tctx = tmp.getContext('2d')!;

  frames.forEach((frame, idx) => {
    const cx = idx % safeCols;
    const cy = Math.floor(idx / safeCols);
    tctx.clearRect(0, 0, width, height);
    tctx.putImageData(new ImageData(new Uint8ClampedArray(frame.data), width, height), 0, 0);
    ctx.drawImage(tmp, cx * width, cy * height);
  });

  sheet.toBlob((blob) => {
    if (blob) downloadBlob(blob, filename.endsWith('.png') ? filename : `${filename}.png`);
  }, 'image/png');
}

export async function loadImageFileToRgba(
  file: File,
  targetW?: number,
  targetH?: number
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = targetW ?? Math.min(512, img.naturalWidth);
      const h = targetH ?? Math.min(512, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, w, h);
      const id = ctx.getImageData(0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve({ width: w, height: h, data: new Uint8ClampedArray(id.data) });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not load image'));
    };
    img.src = url;
  });
}

export async function dataUrlToRgba(dataUrl: string, w: number, h: number): Promise<Uint8ClampedArray> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, w, h);
      resolve(new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data));
    };
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = dataUrl;
  });
}
