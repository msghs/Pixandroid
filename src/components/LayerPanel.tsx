import React, { useEffect, useRef, useState } from 'react';
import { bufferToDataUrl } from '../engine/export';
import { tr } from '../engine/i18n';
import { BLEND_MODE_NAMES, type BgMode, type Lang, type Layer } from '../engine/types';

interface LayerPanelProps {
  lang: Lang;
  width: number;
  height: number;
  layers: Layer[];
  activeLayerId: number;
  bgMode: BgMode;
  onSelectLayer: (id: number) => void;
  onAddLayer: () => void;
  onAddFolder: () => void;
  onToggleVisible: (id: number) => void;
  onToggleExpanded: (id: number) => void;
  onToggleClip: () => void;
  onToggleLock: () => void;
  onOpacityChange: (val: number) => void;
  onBlendChange: (mode: number) => void;
  onMoveLayerOrder: (id: number, dir: 'up' | 'down') => void;
  onToggleParentFolder: (id: number) => void;
  onMergeDown: () => void;
  onStampVisible: () => void;
  onMergeAllClone: () => void;
  onImportImage: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onInvertColor: () => void;
  onInvertSel: () => void;
  onSelectFromImage: () => void;
  onClearLayer: () => void;
  onRenameLayer: (id: number, name: string) => void;
  onDeleteLayer: (id: number) => void;
  onBgModeChange: (mode: BgMode) => void;
  onClose: () => void;
}

const LayerThumb: React.FC<{ layer: Layer; width: number; height: number; size?: number }> = ({
  layer,
  width,
  height,
  size = 30,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || layer.isFolder) return;
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(layer.data), width, height), 0, 0);
  }, [layer, width, height]);

  if (layer.isFolder) {
    return (
      <div
        className="flex items-center justify-center rounded bg-black/30 shrink-0"
        style={{ width: size, height: size }}
      >
        <img
          src={layer.expanded ? '/assets/icons/folder_open.png' : '/assets/icons/folder.png'}
          alt=""
          className="w-5 h-5 pixelated"
        />
      </div>
    );
  }
  return (
    <canvas
      ref={ref}
      className="pixelated checker-light rounded border border-white/25 shrink-0"
      style={{ width: size, height: size, objectFit: 'contain' }}
    />
  );
};

export const LayerPanel: React.FC<LayerPanelProps> = ({
  lang,
  width,
  height,
  layers,
  activeLayerId,
  bgMode,
  onSelectLayer,
  onAddLayer,
  onAddFolder,
  onToggleVisible,
  onToggleExpanded,
  onToggleClip,
  onToggleLock,
  onOpacityChange,
  onBlendChange,
  onMoveLayerOrder,
  onToggleParentFolder,
  onMergeDown,
  onStampVisible,
  onMergeAllClone,
  onImportImage,
  onFlipH,
  onFlipV,
  onInvertColor,
  onInvertSel,
  onSelectFromImage,
  onClearLayer,
  onRenameLayer,
  onDeleteLayer,
  onBgModeChange,
  onClose,
}) => {
  const active = layers.find((l) => l.id === activeLayerId);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');

  // Display top-to-bottom
  const layerMap = new Map<number, Layer>();
  layers.forEach((l) => layerMap.set(l.id, l));
  const reversed = [...layers].reverse();

  const isHiddenByCollapsedFolder = (l: Layer): boolean => {
    let pid = l.parentId;
    let guard = 0;
    while (pid !== null && guard < 16) {
      const parent = layerMap.get(pid);
      if (!parent) break;
      if (!parent.expanded) return true;
      pid = parent.parentId;
      guard++;
    }
    return false;
  };

  const activePreviewUrl =
    active && !active.isFolder ? bufferToDataUrl(active.data, width, height, 1) : '';

  const startRename = (l: Layer) => {
    setRenamingId(l.id);
    setRenameText(l.name);
  };

  const commitRename = () => {
    if (renamingId !== null && renameText.trim()) {
      onRenameLayer(renamingId, renameText.trim());
    }
    setRenamingId(null);
  };

  const bgItems: { mode: BgMode; icon: string; label: string }[] = [
    { mode: 'white', icon: '/assets/icons/bg_white.png', label: 'White' },
    { mode: 'light_check', icon: '/assets/icons/bg_light.png', label: 'Light Check' },
    { mode: 'dark_check', icon: '/assets/icons/bg_dark.png', label: 'Dark Check' },
    { mode: 'transparent', icon: '/assets/icons/bg_trans.png', label: 'Transparent' },
  ];

  return (
    <div
      className="fixed bottom-13 right-2 z-30 w-[340px] max-w-[calc(100vw-16px)] rounded-[14px] p-2.5 shadow-2xl border border-white/15"
      style={{ backgroundColor: 'var(--px-layer-card)' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12px] font-bold tracking-wide flex items-center gap-1.5">
          <img src="/assets/icons/layer.png" alt="" className="w-4 h-4 pixelated" />
          {tr(lang, 'Layers')}
        </span>
        <button
          onClick={onClose}
          className="px-1.5 py-0.5 rounded bg-black/30 hover:bg-black/50 text-[10px]"
          title={tr(lang, 'Close')}
        >
          ✕
        </button>
      </div>

      {/* Main 3-column ibisPaint X style row */}
      <div className="flex gap-1.5 h-[185px]">
        {/* Left column: active preview + 2x3 action buttons */}
        <div className="w-[62px] shrink-0 flex flex-col gap-1">
          <div className="w-[60px] h-[52px] rounded border border-white/25 checker-light flex items-center justify-center overflow-hidden">
            {activePreviewUrl ? (
              <img src={activePreviewUrl} alt="" className="max-w-full max-h-full pixelated" />
            ) : (
              <img src="/assets/icons/folder.png" alt="" className="w-6 h-6 pixelated opacity-70" />
            )}
          </div>
          <div className="grid grid-cols-2 gap-1">
            <button onClick={onAddLayer} className="px-btn h-7 flex items-center justify-center" title={tr(lang, 'Add Layer')}>
              <img src="/assets/icons/add.png" alt="" className="w-4 h-4 pixelated" />
            </button>
            <button onClick={onAddFolder} className="px-btn h-7 flex items-center justify-center" title={tr(lang, 'Add Folder')}>
              <img src="/assets/icons/folder.png" alt="" className="w-4 h-4 pixelated" />
            </button>
            <button
              onClick={onToggleClip}
              className={`px-btn h-7 flex items-center justify-center ${active?.clipped ? 'px-btn-active' : ''}`}
              title={tr(lang, 'Clipping Mask')}
            >
              <img src="/assets/icons/clip.png" alt="" className="w-4 h-4 pixelated" />
            </button>
            <button onClick={onStampVisible} className="px-btn h-7 flex items-center justify-center" title={tr(lang, 'Stamp Visible')}>
              <img src="/assets/icons/stamp_visible.png" alt="" className="w-4 h-4 pixelated" />
            </button>
            <button onClick={onMergeAllClone} className="px-btn h-7 flex items-center justify-center" title={tr(lang, 'Merge All Clone')}>
              <img src="/assets/icons/merge_all_clone.png" alt="" className="w-4 h-4 pixelated" />
            </button>
            <button onClick={onImportImage} className="px-btn h-7 flex items-center justify-center" title={tr(lang, 'Import Image')}>
              <img src="/assets/icons/import_img.png" alt="" className="w-4 h-4 pixelated" />
            </button>
          </div>
        </div>

        {/* Center column: scrollable layer list */}
        <div className="flex-1 min-w-0 bg-black/25 rounded-lg p-1 overflow-y-auto px-scroll flex flex-col gap-1">
          {reversed.map((layer) => {
            if (isHiddenByCollapsedFolder(layer)) return null;
            const isSelected = layer.id === activeLayerId;
            const isChild = layer.parentId !== null;
            return (
              <div
                key={layer.id}
                onClick={() => onSelectLayer(layer.id)}
                className={`flex items-center gap-1 p-1 rounded-md cursor-pointer border transition-colors ${
                  isSelected
                    ? 'bg-[#2f5aa0]/85 border-[#4a8cf2]'
                    : 'bg-[#2a2d36]/80 border-transparent hover:bg-[#383d4a]/90'
                } ${isChild ? 'ml-3' : ''}`}
              >
                {layer.clipped && (
                  <span className="text-[10px] text-sky-300 font-bold" title={tr(lang, 'Clipping Mask')}>
                    ↳
                  </span>
                )}
                {layer.isFolder && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleExpanded(layer.id);
                    }}
                    className="w-4 h-4 flex items-center justify-center shrink-0"
                  >
                    <img
                      src="/assets/icons/folder_toggle.png"
                      alt=""
                      className={`w-3 h-3 pixelated transition-transform ${layer.expanded ? 'rotate-90' : ''}`}
                    />
                  </button>
                )}
                <LayerThumb layer={layer} width={width} height={height} size={28} />
                <div className="flex-1 min-w-0">
                  {renamingId === layer.id ? (
                    <input
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full bg-black/60 border border-[#4a8cf2] rounded px-1 text-[10px] outline-none"
                    />
                  ) : (
                    <div
                      className="truncate text-[10px] leading-tight"
                      onDoubleClick={() => startRename(layer)}
                    >
                      {layer.name}
                    </div>
                  )}
                  <div className="text-[8px] text-white/60 leading-tight">
                    {layer.isFolder
                      ? 'Group'
                      : `${BLEND_MODE_NAMES[layer.blend]} · ${Math.round(layer.opacity * 100)}%`}
                  </div>
                </div>
                {layer.locked && (
                  <img src="/assets/icons/lock.png" alt="" className="w-3 h-3 pixelated opacity-80 shrink-0" />
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleVisible(layer.id);
                  }}
                  className="p-0.5 rounded hover:bg-white/15 shrink-0"
                  title="Visibility"
                >
                  <img
                    src={layer.visible ? '/assets/icons/eye_on.png' : '/assets/icons/eye_off.png'}
                    alt=""
                    className="w-4 h-4 pixelated"
                  />
                </button>
              </div>
            );
          })}
        </div>

        {/* Right dark action strip */}
        <div
          className="w-[34px] shrink-0 rounded-md py-1 px-0.5 overflow-y-auto px-scroll flex flex-col items-center gap-1"
          style={{ backgroundColor: 'var(--px-right-strip)' }}
        >
          <button
            onClick={() => active && onMoveLayerOrder(active.id, 'up')}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title="Move Up"
          >
            <img src="/assets/icons/arrow_up.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={() => active && onMoveLayerOrder(active.id, 'down')}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title="Move Down"
          >
            <img src="/assets/icons/arrow_down.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={() => active && onToggleParentFolder(active.id)}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title="Move In/Out Folder"
          >
            <img src="/assets/icons/folder_toggle.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onMergeDown}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Merge Down')}
          >
            <img src="/assets/icons/merge_down.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onFlipH}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Flip H')}
          >
            <img src="/assets/icons/flip_h.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onFlipV}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Flip V')}
          >
            <img src="/assets/icons/flip_v.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onInvertColor}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Invert Color')}
          >
            <img src="/assets/icons/invert_color.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onInvertSel}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Invert Sel')}
          >
            <img src="/assets/icons/invert_sel.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onSelectFromImage}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Select From Image')}
          >
            <img src="/assets/icons/sel_from_img.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onClearLayer}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Clear Layer')}
          >
            <img src="/assets/icons/clear.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={onToggleLock}
            className={`w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0 ${active?.locked ? 'bg-amber-500/35' : ''}`}
            title={active?.locked ? tr(lang, 'Unlock Layer') : tr(lang, 'Lock Layer')}
          >
            <img
              src={active?.locked ? '/assets/icons/lock.png' : '/assets/icons/unlock.png'}
              alt=""
              className="w-4 h-4 pixelated"
            />
          </button>
          <button
            onClick={() => active && startRename(active)}
            className="w-7 h-6 rounded hover:bg-white/15 flex items-center justify-center shrink-0"
            title={tr(lang, 'Rename Layer')}
          >
            <img src="/assets/icons/rename.png" alt="" className="w-4 h-4 pixelated" />
          </button>
          <button
            onClick={() => active && onDeleteLayer(active.id)}
            className="w-7 h-6 rounded hover:bg-red-500/40 flex items-center justify-center shrink-0"
            title={tr(lang, 'Delete Layer')}
          >
            <img src="/assets/icons/delete.png" alt="" className="w-4 h-4 pixelated" />
          </button>
        </div>
      </div>

      {/* Opacity slider */}
      <div className="flex items-center gap-2 mt-2">
        <span className="text-[10px] w-16 shrink-0">{tr(lang, 'Opacity')}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round((active?.opacity ?? 1) * 100)}
          disabled={!active || active.isFolder}
          onChange={(e) => onOpacityChange(Number(e.target.value) / 100)}
          className="px-slider flex-1"
        />
        <span className="text-[10px] w-9 text-right shrink-0">
          {Math.round((active?.opacity ?? 1) * 100)}%
        </span>
      </div>

      {/* Blend mode + Background toggles */}
      <div className="flex items-center gap-1.5 mt-2">
        <select
          value={active?.blend ?? 0}
          disabled={!active || active.isFolder}
          onChange={(e) => onBlendChange(Number(e.target.value))}
          className="flex-1 bg-[#1f2129] border border-[#4a5266] rounded-md px-2 py-1 text-[10px] outline-none"
        >
          {BLEND_MODE_NAMES.map((name, idx) => (
            <option key={name} value={idx}>
              {name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 shrink-0">
          {bgItems.map((b) => (
            <button
              key={b.mode}
              onClick={() => onBgModeChange(b.mode)}
              className={`w-6 h-6 rounded border flex items-center justify-center ${
                bgMode === b.mode ? 'border-[#4a8cf2] ring-1 ring-[#4a8cf2]' : 'border-white/25'
              }`}
              title={`${tr(lang, 'Background')}: ${b.label}`}
            >
              <img src={b.icon} alt="" className="w-4 h-4 pixelated" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
