import React from 'react';
import { type FilterId, type FilterParams } from '../engine/filters';
import { tr } from '../engine/i18n';
import type { Lang } from '../engine/types';

interface FilterDialogProps {
  lang: Lang;
  filterId: FilterId;
  params: FilterParams;
  onChange: (next: FilterParams) => void;
  onApply: () => void;
  onCancel: () => void;
}

const FILTER_TITLES: Record<FilterId, string> = {
  blur: 'Blur',
  gauss: 'Gaussian Blur',
  motion: 'Motion Blur',
  contrast: 'Brightness / Contrast',
  hue: 'Hue / Saturation',
  grey: 'Grayscale',
  noise: 'Noise',
  replace: 'Replace Color',
};

export const FilterDialog: React.FC<FilterDialogProps> = ({
  lang,
  filterId,
  params,
  onChange,
  onApply,
  onCancel,
}) => {
  const SliderRow = (
    label: string,
    key: keyof FilterParams,
    min: number,
    max: number,
    suffix = ''
  ) => (
    <div className="flex items-center gap-2">
      <span className="w-24 text-[10px] shrink-0">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={params[key] as number}
        onChange={(e) => onChange({ ...params, [key]: Number(e.target.value) })}
        className="px-slider flex-1"
      />
      <span className="w-11 text-right text-[10px] shrink-0">
        {params[key]}
        {suffix}
      </span>
    </div>
  );

  return (
    <div
      className="fixed top-12 left-1/2 -translate-x-1/2 z-40 w-[300px] rounded-[12px] p-3 shadow-2xl border border-[#4a5266]"
      style={{ backgroundColor: 'var(--px-bg)' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[12px] font-bold">{tr(lang, FILTER_TITLES[filterId])}</span>
        <button onClick={onCancel} className="text-white/70 hover:text-white">✕</button>
      </div>

      <div className="flex flex-col gap-2.5">
        {(filterId === 'blur' || filterId === 'gauss') && SliderRow('Radius', 'radius', 1, 10, 'px')}
        {filterId === 'motion' && (
          <>
            {SliderRow('Distance', 'distance', 1, 16, 'px')}
            {SliderRow('Angle', 'angle', 0, 180, '°')}
          </>
        )}
        {filterId === 'contrast' && (
          <>
            {SliderRow('Brightness', 'bright', -100, 100, '%')}
            {SliderRow('Contrast', 'contrast', -100, 100, '%')}
          </>
        )}
        {filterId === 'hue' && (
          <>
            {SliderRow('Hue', 'hue', -180, 180, '°')}
            {SliderRow('Saturation', 'sat', -100, 100, '%')}
            {SliderRow('Lightness', 'light', -100, 100, '%')}
          </>
        )}
        {filterId === 'grey' && SliderRow('Amount', 'amount', 0, 100, '%')}
        {filterId === 'noise' && (
          <>
            {SliderRow('Amount', 'amount', 0, 100, '%')}
            <label className="flex items-center gap-2 text-[10px] cursor-pointer">
              <input
                type="checkbox"
                checked={params.mono}
                onChange={(e) => onChange({ ...params, mono: e.target.checked })}
              />
              Monochrome
            </label>
          </>
        )}
        {filterId === 'replace' && (
          <>
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label className="flex items-center gap-2">
                From
                <input
                  type="color"
                  value={params.from}
                  onChange={(e) => onChange({ ...params, from: e.target.value })}
                  className="w-8 h-6 rounded border border-[#4a5266] bg-transparent"
                />
              </label>
              <label className="flex items-center gap-2">
                To
                <input
                  type="color"
                  value={params.to}
                  onChange={(e) => onChange({ ...params, to: e.target.value })}
                  className="w-8 h-6 rounded border border-[#4a5266] bg-transparent"
                />
              </label>
            </div>
            {SliderRow('Tolerance', 'tol', 0, 100, '%')}
          </>
        )}
      </div>

      <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-white/10">
        <button onClick={onCancel} className="px-btn px-3 py-1 text-[10px]">
          {tr(lang, 'Cancel')}
        </button>
        <button onClick={onApply} className="px-btn px-btn-active px-3 py-1 text-[10px]">
          {tr(lang, 'Apply')}
        </button>
      </div>
    </div>
  );
};
