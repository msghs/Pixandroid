import React from 'react';
import { tr } from '../engine/i18n';
import type { AppSettings } from '../engine/types';

interface SettingsPopupProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onClose: () => void;
}

export const SettingsPopup: React.FC<SettingsPopupProps> = ({ settings, onChange, onClose }) => {
  const { lang } = settings;

  return (
    <div
      className="fixed top-12 right-2 z-40 w-[280px] rounded-[12px] p-3 shadow-2xl border border-[#4a5266]"
      style={{ backgroundColor: 'var(--px-bg)' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[12px] font-bold flex items-center gap-1.5">
          <img src="/assets/icons/settings.png" alt="" className="w-4 h-4 pixelated" />
          {tr(lang, 'Settings')}
        </span>
        <button onClick={onClose} className="text-white/70 hover:text-white">✕</button>
      </div>

      <div className="flex flex-col gap-2.5 text-[10px]">
        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0">{tr(lang, 'Language')}</span>
          <select
            value={settings.lang}
            onChange={(e) => onChange({ ...settings, lang: e.target.value as 'en' | 'id' })}
            className="flex-1 bg-[#14161c] border border-[#4a5266] rounded px-2 py-1"
          >
            <option value="en">English</option>
            <option value="id">Bahasa Indonesia</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0">{tr(lang, 'Toolbar Side')}</span>
          <div className="flex gap-1 flex-1">
            <button
              onClick={() => onChange({ ...settings, toolSide: 'left' })}
              className={`px-btn flex-1 py-1 ${settings.toolSide === 'left' ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'Left')}
            </button>
            <button
              onClick={() => onChange({ ...settings, toolSide: 'right' })}
              className={`px-btn flex-1 py-1 ${settings.toolSide === 'right' ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'Right')}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-24 shrink-0">{tr(lang, 'Icon Size')}</span>
          <input
            type="range"
            min={18}
            max={32}
            value={settings.iconSize}
            onChange={(e) => onChange({ ...settings, iconSize: Number(e.target.value) })}
            className="px-slider flex-1"
          />
          <span className="w-8 text-right">{settings.iconSize}</span>
        </div>

        <label className="flex items-center justify-between cursor-pointer pt-1">
          <span>{tr(lang, 'Show Brush Cursor')}</span>
          <input
            type="checkbox"
            checked={settings.showBrushCursor}
            onChange={(e) => onChange({ ...settings, showBrushCursor: e.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span>{tr(lang, 'Reference Window')}</span>
          <input
            type="checkbox"
            checked={settings.showRefWindow}
            onChange={(e) => onChange({ ...settings, showRefWindow: e.target.checked })}
          />
        </label>
      </div>
    </div>
  );
};
