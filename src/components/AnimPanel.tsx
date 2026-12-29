import React, { useEffect, useRef } from 'react';
import { tr } from '../engine/i18n';
import type { AnimFrame, Lang } from '../engine/types';

interface AnimPanelProps {
  lang: Lang;
  width: number;
  height: number;
  frames: AnimFrame[];
  activeFrameIdx: number;
  playing: boolean;
  onionSkin: boolean;
  pingPong: boolean;
  onSelectFrame: (idx: number) => void;
  onAddFrame: () => void;
  onDuplicateFrame: () => void;
  onDeleteFrame: () => void;
  onMoveFrame: (dir: -1 | 1) => void;
  onDurationChange: (ms: number) => void;
  onTogglePlay: () => void;
  onToggleOnion: () => void;
  onTogglePingPong: () => void;
  onExportSpriteSheet: () => void;
  onClose: () => void;
}

const FrameThumb: React.FC<{ data: Uint8ClampedArray; width: number; height: number }> = ({
  data,
  width,
  height,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  }, [data, width, height]);

  return (
    <canvas
      ref={ref}
      className="pixelated checker-light w-10 h-10 rounded border border-white/20"
    />
  );
};

export const AnimPanel: React.FC<AnimPanelProps> = ({
  lang,
  width,
  height,
  frames,
  activeFrameIdx,
  playing,
  onionSkin,
  pingPong,
  onSelectFrame,
  onAddFrame,
  onDuplicateFrame,
  onDeleteFrame,
  onMoveFrame,
  onDurationChange,
  onTogglePlay,
  onToggleOnion,
  onTogglePingPong,
  onExportSpriteSheet,
  onClose,
}) => {
  const activeFrame = frames[activeFrameIdx];

  return (
    <div
      className="fixed bottom-13 left-1/2 -translate-x-1/2 z-30 w-[560px] max-w-[calc(100vw-24px)] rounded-[12px] p-2.5 shadow-2xl border border-[#4a5266]"
      style={{ backgroundColor: 'rgba(31, 33, 41, 0.96)' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold">{tr(lang, 'Animation')}</span>
          <button
            onClick={onTogglePlay}
            className={`px-btn px-2 py-0.5 text-[10px] ${playing ? 'px-btn-active' : ''}`}
          >
            {playing ? '⏸ ' + tr(lang, 'Pause') : '▶ ' + tr(lang, 'Play')}
          </button>
          <button
            onClick={onToggleOnion}
            className={`px-btn px-2 py-0.5 text-[10px] ${onionSkin ? 'px-btn-active' : ''}`}
          >
            {tr(lang, 'Onion')}
          </button>
          <button
            onClick={onTogglePingPong}
            className={`px-btn px-2 py-0.5 text-[10px] ${pingPong ? 'px-btn-active' : ''}`}
          >
            {tr(lang, 'Ping-pong')}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <span className="text-[9px] text-white/70">{tr(lang, 'Duration')}</span>
          <input
            type="number"
            min={30}
            max={2000}
            step={10}
            value={activeFrame?.durationMs ?? 150}
            onChange={(e) => onDurationChange(Math.max(30, Number(e.target.value) || 150))}
            className="w-14 bg-black/40 border border-[#4a5266] rounded px-1 py-0.5 text-[10px]"
          />
          <span className="text-[9px] text-white/60">ms</span>
          <button onClick={onExportSpriteSheet} className="px-btn px-2 py-0.5 text-[10px] ml-1">
            {tr(lang, 'Export Sprite Sheet')}
          </button>
          <button onClick={onClose} className="text-white/70 hover:text-white ml-1">✕</button>
        </div>
      </div>

      {/* Frames strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto px-scroll pb-1">
        {frames.map((frame, idx) => (
          <button
            key={frame.id}
            onClick={() => onSelectFrame(idx)}
            className={`shrink-0 flex flex-col items-center p-1 rounded border transition-colors ${
              idx === activeFrameIdx
                ? 'bg-[#2f5aa0]/85 border-[#4a8cf2]'
                : 'bg-[#2a2d36] border-transparent hover:border-white/25'
            }`}
          >
            <FrameThumb data={frame.data} width={width} height={height} />
            <span className="text-[8px] mt-0.5 text-white/80">#{idx + 1}</span>
          </button>
        ))}

        <div className="flex flex-col gap-1 shrink-0 ml-1">
          <div className="flex gap-1">
            <button onClick={onAddFrame} className="px-btn px-2 py-0.5 text-[9px]">+ {tr(lang, 'New')}</button>
            <button onClick={onDuplicateFrame} className="px-btn px-2 py-0.5 text-[9px]">{tr(lang, 'Duplicate')}</button>
            <button onClick={onDeleteFrame} className="px-btn px-2 py-0.5 text-[9px] hover:bg-red-500/40">
              {tr(lang, 'Delete')}
            </button>
          </div>
          <div className="flex gap-1">
            <button onClick={() => onMoveFrame(-1)} className="px-btn px-2 py-0.5 text-[9px] flex-1">◀</button>
            <button onClick={() => onMoveFrame(1)} className="px-btn px-2 py-0.5 text-[9px] flex-1">▶</button>
          </div>
        </div>
      </div>
    </div>
  );
};
