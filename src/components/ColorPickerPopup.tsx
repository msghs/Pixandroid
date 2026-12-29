import React, { useEffect, useRef, useState } from 'react';
import { hexToRgba, hsvToRgb, rgbToHsv, rgbaToHex } from '../engine/algorithms';
import { tr } from '../engine/i18n';
import type { Lang } from '../engine/types';

interface ColorPickerPopupProps {
  lang: Lang;
  color1: string;
  color2: string;
  palette: string[];
  onChangeColor1: (hex: string) => void;
  onChangeColor2: (hex: string) => void;
  onSwap: () => void;
  onAddToPalette: (hex: string) => void;
  onRemoveFromPalette: (hex: string) => void;
  onClose: () => void;
}

export const ColorPickerPopup: React.FC<ColorPickerPopupProps> = ({
  lang,
  color1,
  color2,
  palette,
  onChangeColor1,
  onChangeColor2,
  onSwap,
  onAddToPalette,
  onRemoveFromPalette,
  onClose,
}) => {
  const [target, setTarget] = useState<1 | 2>(1);
  const currentHex = target === 1 ? color1 : color2;
  const setCurrentHex = target === 1 ? onChangeColor1 : onChangeColor2;

  const [hsv, setHsv] = useState<[number, number, number]>(() => {
    const [r, g, b] = hexToRgba(currentHex);
    return rgbToHsv(r, g, b);
  });
  const [hexInput, setHexInput] = useState(currentHex);

  const svRef = useRef<HTMLDivElement>(null);
  const draggingSvRef = useRef(false);

  useEffect(() => {
    const [r, g, b] = hexToRgba(currentHex);
    setHsv(rgbToHsv(r, g, b));
    setHexInput(currentHex);
  }, [currentHex]);

  const updateFromHsv = (h: number, s: number, v: number) => {
    setHsv([h, s, v]);
    const [r, g, b] = hsvToRgb(h, s, v);
    const hex = rgbaToHex(r, g, b);
    setHexInput(hex);
    setCurrentHex(hex);
  };

  const handleSvPointer = (clientX: number, clientY: number) => {
    const el = svRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    updateFromHsv(hsv[0], s, v);
  };

  const [hr, hg, hb] = hsvToRgb(hsv[0], 1, 1);
  const hueCss = `rgb(${hr}, ${hg}, ${hb})`;

  return (
    <div
      className="fixed bottom-13 left-1/2 -translate-x-1/2 z-40 w-[264px] rounded-[12px] p-3 shadow-2xl border border-[#4a5266]"
      style={{ backgroundColor: 'var(--px-bg)' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setTarget(1)}
            className={`px-2 py-0.5 rounded text-[10px] border flex items-center gap-1 ${
              target === 1 ? 'border-[#4a8cf2] bg-[#2f5aa0]' : 'border-[#4a5266] bg-[#303642]'
            }`}
          >
            <span className="w-3 h-3 rounded-sm border border-white/40" style={{ backgroundColor: color1 }} />
            {tr(lang, 'Color 1')}
          </button>
          <button
            onClick={() => setTarget(2)}
            className={`px-2 py-0.5 rounded text-[10px] border flex items-center gap-1 ${
              target === 2 ? 'border-[#4a8cf2] bg-[#2f5aa0]' : 'border-[#4a5266] bg-[#303642]'
            }`}
          >
            <span className="w-3 h-3 rounded-sm border border-white/40" style={{ backgroundColor: color2 }} />
            {tr(lang, 'Color 2')}
          </button>
          <button onClick={onSwap} className="px-btn px-1.5 py-0.5 text-[10px]" title={tr(lang, 'Swap')}>
            ⇄
          </button>
        </div>
        <button onClick={onClose} className="text-white/70 hover:text-white text-[11px]">✕</button>
      </div>

      {/* Saturation / Value square */}
      <div
        ref={svRef}
        className="relative w-full h-[140px] rounded-md overflow-hidden cursor-crosshair border border-[#4a5266]"
        style={{ backgroundColor: hueCss }}
        onPointerDown={(e) => {
          draggingSvRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          handleSvPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingSvRef.current) handleSvPointer(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingSvRef.current = false;
        }}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-white to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-black to-transparent" />
        <div
          className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow"
          style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, backgroundColor: currentHex }}
        />
      </div>

      {/* Hue bar */}
      <div className="mt-2.5 flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={360}
          value={Math.round(hsv[0])}
          onChange={(e) => updateFromHsv(Number(e.target.value), hsv[1], hsv[2])}
          className="flex-1 h-3 rounded-full appearance-none cursor-pointer border border-[#4a5266]"
          style={{
            background:
              'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)',
          }}
        />
      </div>

      {/* Hex input */}
      <div className="mt-2 flex items-center gap-1.5">
        <div className="w-6 h-6 rounded border border-white/40 shrink-0" style={{ backgroundColor: currentHex }} />
        <input
          value={hexInput}
          onChange={(e) => {
            const val = e.target.value;
            setHexInput(val);
            if (/^#?[0-9a-fA-F]{6}$/.test(val.trim())) {
              const norm = val.startsWith('#') ? val : `#${val}`;
              setCurrentHex(norm.toLowerCase());
            }
          }}
          className="flex-1 bg-[#111318] border border-[#4a5266] rounded px-2 py-1 text-[10px] outline-none uppercase"
        />
        <button
          onClick={() => onAddToPalette(currentHex)}
          className="px-btn px-2 py-1 text-[10px]"
          title={tr(lang, 'Add')}
        >
          +
        </button>
      </div>

      {/* Palette grid */}
      <div className="mt-2.5 grid grid-cols-7 gap-1">
        {palette.map((c, idx) => (
          <button
            key={`${c}-${idx}`}
            onClick={() => setCurrentHex(c)}
            onContextMenu={(e) => {
              e.preventDefault();
              onRemoveFromPalette(c);
            }}
            className={`w-7 h-7 rounded border transition-transform hover:scale-105 ${
              currentHex.toLowerCase() === c.toLowerCase() ? 'border-white ring-1 ring-[#4a8cf2]' : 'border-black/50'
            }`}
            style={{ backgroundColor: c }}
            title={`${c} (right-click to remove)`}
          />
        ))}
      </div>
    </div>
  );
};
