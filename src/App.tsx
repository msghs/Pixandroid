import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimPanel } from './components/AnimPanel';
import { ColorPickerPopup } from './components/ColorPickerPopup';
import { FilterDialog } from './components/FilterDialog';
import { LayerPanel } from './components/LayerPanel';
import { PixelCanvasView } from './components/PixelCanvasView';
import { SettingsPopup } from './components/SettingsPopup';
import {
  cropOrExpandBuffer,
  fillPolygonScanline,
  flipBufferH,
  flipBufferV,
  hexToRgba,
  invertBufferColors,
  invertSelection,
  mergeSelection,
  resizeBufferNearest,
  sampleBezier,
  selectionFromAlpha,
} from './engine/algorithms';
import { cloneLayer, compositeLayers, createEmptyLayer, createFolderLayer } from './engine/blend';
import {
  bufferToDataUrl,
  dataUrlToRgba,
  exportPng,
  exportSpriteSheet,
  exportSvg,
  loadImageFileToRgba,
} from './engine/export';
import {
  applyFilter,
  DEFAULT_FILTER_PARAMS,
  type FilterId,
  type FilterParams,
} from './engine/filters';
import { tr } from './engine/i18n';
import {
  CANVAS_PRESETS,
  DEFAULT_PALETTE,
  type AppSettings,
  type BgMode,
  type CanvasTab,
  type HistorySnapshot,
  type Layer,
  type Point,
  type RecentItem,
  type SelMode,
  type ShapeKind,
  type ToolId,
} from './engine/types';

const LS_SETTINGS = 'pixelpaint_x_settings_v1';
const LS_PALETTE = 'pixelpaint_x_palette_v1';
const LS_RECENT = 'pixelpaint_x_recent_v1';
const MAX_HISTORY = 30;

let globalNextLayerId = 10;
let globalNextFrameId = 100;
let globalTabCounter = 1;

function makeNewTab(w: number, h: number, name?: string, initialData?: Uint8ClampedArray): CanvasTab {
  const idx = globalTabCounter++;
  const baseLayer = createEmptyLayer(globalNextLayerId++, 'Layer 1', w, h);
  if (initialData && initialData.length === w * h * 4) {
    baseLayer.data.set(initialData);
  }
  const comp = compositeLayers([baseLayer], w, h, 'white');
  const fitZoom = Math.max(2, Math.min(20, Math.floor(Math.min(window.innerWidth * 0.55, window.innerHeight * 0.6) / Math.max(w, h))));
  return {
    id: `tab-${Date.now()}-${idx}`,
    name: name ?? `Canvas ${idx}`,
    width: w,
    height: h,
    dpi: 72,
    layers: [baseLayer],
    activeLayerId: baseLayer.id,
    bgMode: 'white',
    selection: null,
    undoStack: [],
    redoStack: [],
    frames: [{ id: globalNextFrameId++, durationMs: 150, data: comp }],
    activeFrameIdx: 0,
    dirty: false,
    zoom: fitZoom,
    panX: 0,
    panY: 0,
  };
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadJson<AppSettings>(LS_SETTINGS, {
      lang: 'en',
      iconSize: 22,
      textSize: 8,
      toolSide: 'left',
      showBrushCursor: true,
      showRefWindow: false,
      refLiveCanvas: true,
    })
  );
  const [palette, setPalette] = useState<string[]>(() =>
    loadJson<string[]>(LS_PALETTE, DEFAULT_PALETTE)
  );
  const [recentItems, setRecentItems] = useState<RecentItem[]>(() =>
    loadJson<RecentItem[]>(LS_RECENT, [])
  );

  const [tabs, setTabs] = useState<CanvasTab[]>(() => [makeNewTab(32, 32, 'Canvas 1')]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0]?.id ?? '');
  const [showWorkspace, setShowWorkspace] = useState(false);

  // Tool & brush state
  const [activeTool, setActiveTool] = useState<ToolId>('pencil');
  const [activeColor, setActiveColor] = useState('#eb2929');
  const [secondaryColor, setSecondaryColor] = useState('#1f408c');
  const [brushSize, setBrushSize] = useState(1);
  const [brushOpacity, setBrushOpacity] = useState(1);
  const [brushCircle, setBrushCircle] = useState(true);
  const [pixelPerfect, setPixelPerfect] = useState(true);
  const [lineSnap, setLineSnap] = useState(false);
  const [twoToneLine, setTwoToneLine] = useState(false);
  const [ditherDensity, setDitherDensity] = useState(0.5);
  const [sprayChance, setSprayChance] = useState(0.35);
  const [shapeKind, setShapeKind] = useState<ShapeKind>(0);
  const [shapeFilled, setShapeFilled] = useState(false);
  const [shapeSides, setShapeSides] = useState(6);
  const [wandTolerance, setWandTolerance] = useState(0.08);
  const [wandContiguous, setWandContiguous] = useState(true);
  const [selMode, setSelMode] = useState<SelMode>(0);
  const [spongeSaturate, setSpongeSaturate] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [gridStepX, setGridStepX] = useState(1);
  const [gridStepY, setGridStepY] = useState(1);
  const [mirrorCount, setMirrorCount] = useState(1);
  const [mirrorAxisY, setMirrorAxisY] = useState(false);
  const [pointList, setPointList] = useState<Point[]>([]);

  // Popups & menus
  const [openMenu, setOpenMenu] = useState<'file' | 'edit' | 'filter' | 'canvas' | 'fx' | null>(null);
  const [showLayerPanel, setShowLayerPanel] = useState(false);
  const [showColorPopup, setShowColorPopup] = useState(false);
  const [showBrushPopup, setShowBrushPopup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAnimPanel, setShowAnimPanel] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportScale, setExportScale] = useState(4);
  const [showResizeModal, setShowResizeModal] = useState<'new' | 'canvas' | 'image' | null>(null);
  const [modalW, setModalW] = useState(32);
  const [modalH, setModalH] = useState(32);
  const [showGridModal, setShowGridModal] = useState(false);
  const [refCustomUrl, setRefCustomUrl] = useState<string | null>(null);

  // Animation playback
  const [playing, setPlaying] = useState(false);
  const [onionSkin, setOnionSkin] = useState(false);
  const [pingPong, setPingPong] = useState(false);
  const [playIdx, setPlayIdx] = useState(0);
  const playDirRef = useRef<1 | -1>(1);

  // Filter live preview
  const [activeFilter, setActiveFilter] = useState<FilterId | null>(null);
  const [filterParams, setFilterParams] = useState<FilterParams>(DEFAULT_FILTER_PARAMS);

  // Clipboard buffer (canvas internal)
  const clipboardRef = useRef<{ w: number; h: number; data: Uint8ClampedArray } | null>(null);

  // Toast status
  const [statusMsg, setStatusMsg] = useState('');
  const statusTimerRef = useRef<number | null>(null);

  // Hidden file inputs
  const openFileRef = useRef<HTMLInputElement>(null);
  const importLayerFileRef = useRef<HTMLInputElement>(null);
  const refFileRef = useRef<HTMLInputElement>(null);

  const { lang } = settings;

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null,
    [tabs, activeTabId]
  );

  // Sync settings/palette/recent to localStorage
  useEffect(() => {
    try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);
  useEffect(() => {
    try { localStorage.setItem(LS_PALETTE, JSON.stringify(palette)); } catch { /* ignore */ }
  }, [palette]);
  useEffect(() => {
    try { localStorage.setItem(LS_RECENT, JSON.stringify(recentItems.slice(0, 12))); } catch { /* ignore */ }
  }, [recentItems]);

  const showStatus = useCallback((msg: string) => {
    setStatusMsg(tr(lang, msg));
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusMsg(''), 2200);
  }, [lang]);

  const updateActiveTab = useCallback(
    (updater: (tab: CanvasTab) => CanvasTab) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === (activeTab?.id ?? '') ? updater(t) : t))
      );
    },
    [activeTab?.id]
  );

  const snapshotOf = (tab: CanvasTab): HistorySnapshot => ({
    layers: tab.layers.map(cloneLayer),
    activeLayerId: tab.activeLayerId,
    width: tab.width,
    height: tab.height,
    selection: tab.selection ? new Uint8Array(tab.selection) : null,
  });

  const pushUndo = useCallback(() => {
    updateActiveTab((tab) => ({
      ...tab,
      dirty: true,
      undoStack: [...tab.undoStack.slice(-(MAX_HISTORY - 1)), snapshotOf(tab)],
      redoStack: [],
    }));
  }, [updateActiveTab]);

  const handleUndo = useCallback(() => {
    if (!activeTab || activeTab.undoStack.length === 0) {
      showStatus('Nothing to undo');
      return;
    }
    updateActiveTab((tab) => {
      const prev = tab.undoStack[tab.undoStack.length - 1];
      return {
        ...tab,
        width: prev.width,
        height: prev.height,
        layers: prev.layers.map(cloneLayer),
        activeLayerId: prev.activeLayerId,
        selection: prev.selection ? new Uint8Array(prev.selection) : null,
        undoStack: tab.undoStack.slice(0, -1),
        redoStack: [...tab.redoStack.slice(-(MAX_HISTORY - 1)), snapshotOf(tab)],
      };
    });
  }, [activeTab, showStatus, updateActiveTab]);

  const handleRedo = useCallback(() => {
    if (!activeTab || activeTab.redoStack.length === 0) {
      showStatus('Nothing to redo');
      return;
    }
    updateActiveTab((tab) => {
      const next = tab.redoStack[tab.redoStack.length - 1];
      return {
        ...tab,
        width: next.width,
        height: next.height,
        layers: next.layers.map(cloneLayer),
        activeLayerId: next.activeLayerId,
        selection: next.selection ? new Uint8Array(next.selection) : null,
        redoStack: tab.redoStack.slice(0, -1),
        undoStack: [...tab.undoStack.slice(-(MAX_HISTORY - 1)), snapshotOf(tab)],
      };
    });
  }, [activeTab, showStatus, updateActiveTab]);

  // Animation playback timer
  useEffect(() => {
    if (!playing || !activeTab || activeTab.frames.length < 2) return;
    const curr = activeTab.frames[playIdx] ?? activeTab.frames[0];
    const id = window.setTimeout(() => {
      setPlayIdx((idx) => {
        const len = activeTab.frames.length;
        if (!pingPong) return (idx + 1) % len;
        let next = idx + playDirRef.current;
        if (next >= len) { playDirRef.current = -1; next = len - 2; }
        else if (next < 0) { playDirRef.current = 1; next = 1; }
        return Math.max(0, Math.min(len - 1, next));
      });
    }, curr.durationMs || 150);
    return () => window.clearTimeout(id);
  }, [playing, playIdx, activeTab, pingPong]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        updateActiveTab((t) => ({ ...t, selection: null }));
        showStatus('Selection cleared');
        return;
      }
      if (mod) return;
      switch (e.key.toLowerCase()) {
        case 'b': case 'p': setActiveTool('pencil'); break;
        case 'e': setActiveTool('eraser'); break;
        case 'g': setActiveTool('fill'); break;
        case 'i': setActiveTool('eyedropper'); break;
        case 'v': setActiveTool('move'); break;
        case 'l': setActiveTool('line'); break;
        case 'w': setActiveTool('magic_wand'); break;
        case 'm': setActiveTool('select_rect'); break;
        case '[': setBrushSize((s) => Math.max(1, s - 1)); break;
        case ']': setBrushSize((s) => Math.min(16, s + 1)); break;
        case 'escape':
          setOpenMenu(null);
          setPointList([]);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo, showStatus, updateActiveTab]);

  // Sync current tab composite to active animation frame when switching frame or exporting
  const syncActiveFrame = useCallback(
    (tab: CanvasTab): CanvasTab => {
      const comp = compositeLayers(tab.layers, tab.width, tab.height, tab.bgMode);
      const frames = tab.frames.map((f, idx) =>
        idx === tab.activeFrameIdx ? { ...f, data: comp } : f
      );
      return { ...tab, frames };
    },
    []
  );

  // Filter live preview composite
  const filterPreviewData = useMemo(() => {
    if (!activeFilter || !activeTab) return null;
    const active = activeTab.layers.find((l) => l.id === activeTab.activeLayerId);
    if (!active || active.isFolder) return null;
    const filtered = applyFilter(active.data, activeTab.width, activeTab.height, activeFilter, filterParams);
    const previewLayers = activeTab.layers.map((l) =>
      l.id === active.id ? { ...l, data: filtered } : l
    );
    return compositeLayers(previewLayers, activeTab.width, activeTab.height, activeTab.bgMode);
  }, [activeFilter, filterParams, activeTab]);

  const applyActiveFilter = () => {
    if (!activeFilter || !activeTab) return;
    const active = activeTab.layers.find((l) => l.id === activeTab.activeLayerId);
    if (!active || active.isFolder || active.locked) {
      showStatus(active?.locked ? 'Layer is locked!' : 'Layer is empty!');
      setActiveFilter(null);
      return;
    }
    pushUndo();
    const filtered = applyFilter(active.data, activeTab.width, activeTab.height, activeFilter, filterParams);
    updateActiveTab((tab) => ({
      ...tab,
      layers: tab.layers.map((l) => (l.id === active.id ? { ...l, data: filtered } : l)),
    }));
    setActiveFilter(null);
  };

  // Point tools apply/cancel
  const applyPointTool = () => {
    if (!activeTab || pointList.length < 2) return;
    if (activeTool === 'curve') {
      const active = activeTab.layers.find((l) => l.id === activeTab.activeLayerId);
      if (!active || active.isFolder || active.locked) {
        showStatus(active?.locked ? 'Layer is locked!' : 'Layer is empty!');
        return;
      }
      pushUndo();
      const next = new Uint8ClampedArray(active.data);
      const col = hexToRgba(activeColor, Math.round(brushOpacity * 255));
      const pts = sampleBezier(pointList);
      for (const p of pts) {
        if (p.x >= 0 && p.y >= 0 && p.x < activeTab.width && p.y < activeTab.height) {
          const i = (p.y * activeTab.width + p.x) * 4;
          next[i] = col[0]; next[i + 1] = col[1]; next[i + 2] = col[2]; next[i + 3] = col[3];
        }
      }
      updateActiveTab((t) => ({
        ...t,
        layers: t.layers.map((l) => (l.id === active.id ? { ...l, data: next } : l)),
      }));
      setPointList([]);
      showStatus('Points applied!');
    } else if (activeTool === 'select_line') {
      if (pointList.length < 3) return;
      const pts = fillPolygonScanline(pointList, 0, 0, activeTab.width - 1, activeTab.height - 1);
      const mask = new Uint8Array(activeTab.width * activeTab.height);
      for (const p of pts) mask[p.y * activeTab.width + p.x] = 1;
      updateActiveTab((t) => ({ ...t, selection: mergeSelection(t.selection, mask, selMode) }));
      setPointList([]);
      showStatus('Points applied!');
    }
  };

  // Save to Recent workspace
  const saveCurrentToRecent = () => {
    if (!activeTab) return;
    const comp = compositeLayers(activeTab.layers, activeTab.width, activeTab.height, activeTab.bgMode);
    const dataUrl = bufferToDataUrl(comp, activeTab.width, activeTab.height, 1);
    const item: RecentItem = {
      id: `rec-${Date.now()}`,
      name: activeTab.name,
      width: activeTab.width,
      height: activeTab.height,
      thumb: bufferToDataUrl(comp, activeTab.width, activeTab.height, Math.max(1, Math.min(4, Math.floor(96 / Math.max(activeTab.width, activeTab.height))))),
      savedAt: Date.now(),
      dataUrl,
    };
    setRecentItems((prev) => [item, ...prev.filter((r) => r.name !== item.name)].slice(0, 12));
    updateActiveTab((t) => ({ ...t, dirty: false }));
    showStatus(`Saved: ${activeTab.name}`);
  };

  // File handlers
  const handleOpenImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { width, height, data } = await loadImageFileToRgba(file);
      const tab = makeNewTab(width, height, file.name.replace(/\.[^.]+$/, ''), data);
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(tab.id);
      setShowWorkspace(false);
    } catch {
      showStatus('Could not load image');
    }
  };

  const handleImportToLayer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTab) return;
    try {
      const { data } = await loadImageFileToRgba(file, activeTab.width, activeTab.height);
      pushUndo();
      const layer = createEmptyLayer(globalNextLayerId++, file.name.slice(0, 16), activeTab.width, activeTab.height);
      layer.data = data;
      updateActiveTab((t) => ({
        ...t,
        layers: [...t.layers, layer],
        activeLayerId: layer.id,
      }));
    } catch {
      showStatus('Could not load image');
    }
  };

  const handleRefImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    setRefCustomUrl(url);
    setSettings((s) => ({ ...s, showRefWindow: true, refLiveCanvas: false }));
  };

  // Edit copy/cut/paste
  const handleCopy = (cut = false) => {
    if (!activeTab) return;
    const active = activeTab.layers.find((l) => l.id === activeTab.activeLayerId);
    if (!active || active.isFolder) return;
    const copy = new Uint8ClampedArray(active.data);
    if (activeTab.selection) {
      for (let p = 0; p < activeTab.width * activeTab.height; p++) {
        if (!activeTab.selection[p]) {
          const i = p * 4;
          copy[i] = 0; copy[i + 1] = 0; copy[i + 2] = 0; copy[i + 3] = 0;
        }
      }
    }
    clipboardRef.current = { w: activeTab.width, h: activeTab.height, data: copy };
    if (cut && !active.locked) {
      pushUndo();
      const cleared = new Uint8ClampedArray(active.data);
      for (let p = 0; p < activeTab.width * activeTab.height; p++) {
        if (!activeTab.selection || activeTab.selection[p]) {
          const i = p * 4;
          cleared[i] = 0; cleared[i + 1] = 0; cleared[i + 2] = 0; cleared[i + 3] = 0;
        }
      }
      updateActiveTab((t) => ({
        ...t,
        layers: t.layers.map((l) => (l.id === active.id ? { ...l, data: cleared } : l)),
      }));
    }
    showStatus('Image copied');
  };

  const handlePaste = () => {
    if (!activeTab || !clipboardRef.current) return;
    const clip = clipboardRef.current;
    const data = clip.w === activeTab.width && clip.h === activeTab.height
      ? new Uint8ClampedArray(clip.data)
      : cropOrExpandBuffer(clip.data, clip.w, clip.h, activeTab.width, activeTab.height);
    pushUndo();
    const layer = createEmptyLayer(globalNextLayerId++, `Pasted ${activeTab.layers.length + 1}`, activeTab.width, activeTab.height);
    layer.data = data;
    updateActiveTab((t) => ({ ...t, layers: [...t.layers, layer], activeLayerId: layer.id }));
    showStatus('Image pasted');
  };

  // Layer actions
  const activeLayer = activeTab?.layers.find((l) => l.id === activeTab.activeLayerId);

  const cycleMirror = () => {
    if (mirrorCount === 1) { setMirrorCount(2); setMirrorAxisY(false); showStatus('Mirror: 2X'); }
    else if (mirrorCount === 2 && !mirrorAxisY) { setMirrorAxisY(true); showStatus('Mirror: 2Y'); }
    else if (mirrorCount === 2 && mirrorAxisY) { setMirrorCount(4); showStatus('Mirror: 4-Way'); }
    else if (mirrorCount === 4) { setMirrorCount(6); showStatus('Mirror: 6-Way'); }
    else { setMirrorCount(1); showStatus('Mirror: Off'); }
  };

  const resetView = () => {
    if (!activeTab) return;
    const fitZoom = Math.max(2, Math.min(24, Math.floor(Math.min(window.innerWidth * 0.55, window.innerHeight * 0.6) / Math.max(activeTab.width, activeTab.height))));
    updateActiveTab((t) => ({ ...t, zoom: fitZoom, panX: 0, panY: 0 }));
    showStatus('Zoom & rotation reset');
  };

  const liveRefUrl = useMemo(() => {
    if (!settings.showRefWindow || !settings.refLiveCanvas || !activeTab) return '';
    const comp = compositeLayers(activeTab.layers, activeTab.width, activeTab.height, activeTab.bgMode);
    return bufferToDataUrl(comp, activeTab.width, activeTab.height, 1);
  }, [settings.showRefWindow, settings.refLiveCanvas, activeTab]);

  const tools: { id: ToolId | 'mirror' | 'grid' | 'canvas' | 'export' | 'fx'; label: string; icon: string }[] = [
    { id: 'move', label: tr(lang, 'Move'), icon: '/assets/icons/move.png' },
    { id: 'pencil', label: tr(lang, 'Brush'), icon: '/assets/icons/kuas.png' },
    { id: 'dither', label: tr(lang, 'Speckle'), icon: '/assets/icons/dither.png' },
    { id: 'gradient_dither', label: tr(lang, 'Gradient'), icon: '/assets/icons/grad_dither.png' },
    { id: 'random_spray', label: tr(lang, 'Spray'), icon: '/assets/icons/acak.png' },
    { id: 'eraser', label: tr(lang, 'Erase'), icon: '/assets/icons/hapus.png' },
    { id: 'fill', label: tr(lang, 'Fill'), icon: '/assets/icons/ember.png' },
    { id: 'magic_wand', label: tr(lang, 'Wand'), icon: '/assets/icons/wand.png' },
    { id: 'eyedropper', label: tr(lang, 'Picker'), icon: '/assets/icons/pipet.png' },
    { id: 'line', label: tr(lang, 'Line'), icon: '/assets/icons/garis.png' },
    { id: 'curve', label: tr(lang, 'Curve'), icon: '/assets/icons/kurva.png' },
    { id: 'select_rect', label: tr(lang, 'Sel'), icon: '/assets/icons/sel_rect.png' },
    { id: 'select_line', label: tr(lang, 'SelPt'), icon: '/assets/icons/sel_line.png' },
    { id: 'fx', label: 'FX', icon: '/assets/icons/zoom_loupe.png' },
    { id: 'mirror', label: tr(lang, 'Mir'), icon: '/assets/icons/mirror.png' },
    { id: 'grid', label: tr(lang, 'Grid'), icon: '/assets/icons/grid.png' },
    { id: 'canvas', label: tr(lang, 'Cnv'), icon: '/assets/icons/kanvas.png' },
    { id: 'export', label: tr(lang, 'Save'), icon: '/assets/icons/ekspor.png' },
  ];

  const fxTools: { id: ToolId; label: string }[] = [
    { id: 'lasso', label: 'Lasso Select' },
    { id: 'spray_eraser', label: 'Spray Eraser' },
    { id: 'blur', label: tr(lang, 'Blur') },
    { id: 'sharpen', label: tr(lang, 'Sharpen') },
    { id: 'smudge', label: tr(lang, 'Smudge') },
    { id: 'dodge', label: tr(lang, 'Dodge') },
    { id: 'burn', label: tr(lang, 'Burn') },
    { id: 'sponge', label: tr(lang, 'Sponge') },
  ];

  const closeAllFloating = () => {
    setOpenMenu(null);
  };

  return (
    <div
      className="relative w-screen h-screen overflow-hidden select-none bg-[#b5b5b5]"
      onPointerDown={closeAllFloating}
    >
      {/* Hidden file inputs */}
      <input ref={openFileRef} type="file" accept="image/*" className="hidden" onChange={handleOpenImage} />
      <input ref={importLayerFileRef} type="file" accept="image/*" className="hidden" onChange={handleImportToLayer} />
      <input ref={refFileRef} type="file" accept="image/*" className="hidden" onChange={handleRefImage} />

      {/* Main Canvas or Workspace Home */}
      {!showWorkspace && activeTab ? (
        <PixelCanvasView
          width={activeTab.width}
          height={activeTab.height}
          layers={activeTab.layers}
          activeLayerId={activeTab.activeLayerId}
          bgMode={activeTab.bgMode}
          activeTool={activeTool}
          activeColor={activeColor}
          secondaryColor={secondaryColor}
          brushSize={brushSize}
          brushOpacity={brushOpacity}
          brushCircle={brushCircle}
          pixelPerfect={pixelPerfect}
          lineSnap={lineSnap}
          twoToneLine={twoToneLine}
          ditherDensity={ditherDensity}
          sprayChance={sprayChance}
          shapeKind={shapeKind}
          shapeFilled={shapeFilled}
          shapeSides={shapeSides}
          wandTolerance={wandTolerance}
          wandContiguous={wandContiguous}
          selMode={selMode}
          spongeSaturate={spongeSaturate}
          showGrid={showGrid}
          gridStepX={gridStepX}
          gridStepY={gridStepY}
          mirrorCount={mirrorCount}
          mirrorAxisY={mirrorAxisY}
          showBrushCursor={settings.showBrushCursor}
          selection={activeTab.selection}
          zoom={activeTab.zoom}
          panX={activeTab.panX}
          panY={activeTab.panY}
          pointList={pointList}
          onionFrameData={
            onionSkin && activeTab.activeFrameIdx > 0
              ? activeTab.frames[activeTab.activeFrameIdx - 1]?.data ?? null
              : null
          }
          overrideFrameData={playing ? activeTab.frames[playIdx]?.data ?? null : null}
          compositePreviewData={filterPreviewData}
          onZoomPanChange={(z, px, py) =>
            updateActiveTab((t) => ({ ...t, zoom: z, panX: px, panY: py }))
          }
          onPointListChange={setPointList}
          onColorPicked={(hex) => {
            setActiveColor(hex);
            showStatus(`Picked ${hex.toUpperCase()}`);
          }}
          onSelectionChange={(mask) => updateActiveTab((t) => ({ ...t, selection: mask }))}
          onCommitBeforeEdit={pushUndo}
          onLayerDataChange={(layerId, data) => {
            updateActiveTab((t) => {
              const nextLayers = t.layers.map((l) => (l.id === layerId ? { ...l, data } : l));
              const comp = compositeLayers(nextLayers, t.width, t.height, t.bgMode);
              const nextFrames = t.frames.map((f, i) =>
                i === t.activeFrameIdx ? { ...f, data: comp } : f
              );
              return { ...t, layers: nextLayers, frames: nextFrames, dirty: true };
            });
          }}
          onStatus={showStatus}
        />
      ) : (
        /* Workspace Recent Gallery with original workspace_bg.jpeg */
        <div
          className="absolute inset-0 pt-14 pb-16 px-4 overflow-y-auto px-scroll"
          style={{
            backgroundImage: `linear-gradient(rgba(18,20,26,0.75), rgba(18,20,26,0.88)), url('/assets/workspace_bg.jpeg')`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          <div className="max-w-3xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <img src="/assets/icons/app_logo.png" alt="" className="w-9 h-9 pixelated" />
                <div>
                  <h1 className="text-[16px] font-bold">PixelPaint X</h1>
                  <p className="text-[10px] text-white/70">{tr(lang, 'Workspace — Recent Images')}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setModalW(32); setModalH(32); setShowResizeModal('new');
                  }}
                  className="px-btn px-btn-active px-3 py-1.5 text-[10px]"
                >
                  {tr(lang, '+ New Canvas')}
                </button>
                <button
                  onClick={() => openFileRef.current?.click()}
                  className="px-btn px-3 py-1.5 text-[10px]"
                >
                  {tr(lang, 'Open File')}
                </button>
                {recentItems.length > 0 && (
                  <button
                    onClick={() => setRecentItems([])}
                    className="px-btn px-3 py-1.5 text-[10px] hover:bg-red-500/40"
                  >
                    {tr(lang, 'Clear All')}
                  </button>
                )}
              </div>
            </div>

            {recentItems.length === 0 ? (
              <div className="rounded-xl border border-white/15 bg-black/40 p-10 text-center text-white/70 text-[11px]">
                {tr(lang, 'No recent images yet.')}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {recentItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-white/15 bg-[#1f2129]/90 p-2 hover:border-[#4a8cf2] transition-colors cursor-pointer group"
                    onClick={async () => {
                      const data = await dataUrlToRgba(item.dataUrl, item.width, item.height);
                      const tab = makeNewTab(item.width, item.height, item.name, data);
                      setTabs((prev) => [...prev, tab]);
                      setActiveTabId(tab.id);
                      setShowWorkspace(false);
                    }}
                  >
                    <div className="aspect-square rounded checker-light flex items-center justify-center overflow-hidden mb-1.5">
                      <img src={item.thumb} alt="" className="max-w-full max-h-full pixelated" />
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="min-w-0">
                        <div className="text-[10px] truncate">{item.name}</div>
                        <div className="text-[8px] text-white/60">{item.width}×{item.height}</div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setRecentItems((prev) => prev.filter((r) => r.id !== item.id));
                        }}
                        className="opacity-60 group-hover:opacity-100 hover:text-red-400 text-[11px] px-1"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top Menu Bar (ibisPaint X / PixelPaint X dark translucent bar) */}
      <header
        className="fixed top-0 left-0 right-0 h-10 z-30 flex items-center justify-between px-2 gap-2"
        style={{ backgroundColor: 'var(--px-menubar)' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1 min-w-0">
          <button
            onClick={() => setShowWorkspace((v) => !v)}
            className={`px-btn w-8 h-8 flex items-center justify-center shrink-0 ${showWorkspace ? 'px-btn-active' : ''}`}
            title="Workspace / Recent"
          >
            <img src="/assets/icons/logo.png" alt="PixelPaint X" className="w-6 h-6 pixelated" />
          </button>

          {/* File menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
              className={`px-btn px-2 h-8 text-[10px] ${openMenu === 'file' ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'File')}
            </button>
            {openMenu === 'file' && (
              <div className="absolute top-9 left-0 w-44 rounded-lg border border-[#4a5266] bg-[#1f2129] shadow-2xl p-1 flex flex-col gap-0.5 z-50 text-[10px]">
                <button
                  onClick={() => { setOpenMenu(null); setModalW(32); setModalH(32); setShowResizeModal('new'); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'New Canvas')}
                </button>
                <button
                  onClick={() => { setOpenMenu(null); openFileRef.current?.click(); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Open')}...
                </button>
                <button
                  onClick={() => { setOpenMenu(null); saveCurrentToRecent(); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Save')} (Recent)
                </button>
                <button
                  onClick={() => { setOpenMenu(null); setShowExportModal(true); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Export PNG')} / SVG...
                </button>
                <button
                  onClick={() => { setOpenMenu(null); importLayerFileRef.current?.click(); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Import Image')}
                </button>
              </div>
            )}
          </div>

          {/* Edit menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
              className={`px-btn px-2 h-8 text-[10px] ${openMenu === 'edit' ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'Edit')}
            </button>
            {openMenu === 'edit' && activeTab && (
              <div className="absolute top-9 left-0 w-44 rounded-lg border border-[#4a5266] bg-[#1f2129] shadow-2xl p-1 flex flex-col gap-0.5 z-50 text-[10px]">
                <button onClick={() => { setOpenMenu(null); handleCopy(false); }} className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]">
                  {tr(lang, 'Copy Image')}
                </button>
                <button onClick={() => { setOpenMenu(null); handleCopy(true); }} className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]">
                  {tr(lang, 'Cut Image')}
                </button>
                <button onClick={() => { setOpenMenu(null); handlePaste(); }} className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]">
                  {tr(lang, 'Paste Image')}
                </button>
                <div className="h-px bg-white/10 my-0.5" />
                <button
                  onClick={() => { setOpenMenu(null); setModalW(activeTab.width); setModalH(activeTab.height); setShowResizeModal('canvas'); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Resize Canvas...')}
                </button>
                <button
                  onClick={() => { setOpenMenu(null); setModalW(activeTab.width); setModalH(activeTab.height); setShowResizeModal('image'); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Resize Image...')}
                </button>
                <button
                  onClick={() => { setOpenMenu(null); setShowGridModal(true); }}
                  className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                >
                  {tr(lang, 'Grid Settings...')}
                </button>
              </div>
            )}
          </div>

          {/* Filter menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'filter' ? null : 'filter')}
              className={`px-btn px-2 h-8 text-[10px] ${openMenu === 'filter' ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'Filter')}
            </button>
            {openMenu === 'filter' && (
              <div className="absolute top-9 left-0 w-44 rounded-lg border border-[#4a5266] bg-[#1f2129] shadow-2xl p-1 flex flex-col gap-0.5 z-50 text-[10px]">
                {([
                  ['blur', 'Blur'],
                  ['gauss', 'Gaussian Blur'],
                  ['motion', 'Motion Blur'],
                  ['contrast', 'Brightness / Contrast'],
                  ['hue', 'Hue / Saturation'],
                  ['grey', 'Grayscale'],
                  ['noise', 'Noise'],
                  ['replace', 'Replace Color'],
                ] as [FilterId, string][]).map(([fid, label]) => (
                  <button
                    key={fid}
                    onClick={() => {
                      setOpenMenu(null);
                      setFilterParams({ ...DEFAULT_FILTER_PARAMS, from: activeColor, to: secondaryColor });
                      setActiveFilter(fid);
                    }}
                    className="text-left px-2 py-1.5 rounded hover:bg-[#3d4557]"
                  >
                    {tr(lang, label)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Canvas Tabs */}
          <div className="hidden md:flex items-center gap-1 ml-2 overflow-x-auto max-w-[320px]">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                onClick={() => { setActiveTabId(tab.id); setShowWorkspace(false); }}
                className={`flex items-center gap-1 px-2 h-7 rounded-md cursor-pointer text-[9px] border shrink-0 ${
                  tab.id === activeTab?.id && !showWorkspace
                    ? 'bg-[#2f5aa0] border-[#4a8cf2]'
                    : 'bg-[#262a34] border-white/10 hover:bg-[#333845]'
                }`}
              >
                <span className="truncate max-w-[80px]">{tab.name}{tab.dirty ? '*' : ''}</span>
                <span className="text-white/50">{tab.width}×{tab.height}</span>
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextTabs = tabs.filter((t) => t.id !== tab.id);
                      setTabs(nextTabs);
                      if (activeTabId === tab.id && nextTabs[0]) setActiveTabId(nextTabs[0].id);
                    }}
                    className="hover:text-red-300 ml-0.5"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={() => { setModalW(32); setModalH(32); setShowResizeModal('new'); }}
              className="px-btn w-7 h-7 text-[11px] flex items-center justify-center shrink-0"
              title="New Tab"
            >
              +
            </button>
          </div>
        </div>

        {/* Right top icons: Undo / Redo / Reset View / Settings */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={handleUndo}
            disabled={!activeTab || activeTab.undoStack.length === 0}
            className="px-btn w-8 h-8 flex items-center justify-center"
            title="Undo (Ctrl+Z)"
          >
            <img src="/assets/icons/undo.png" alt="Undo" className="w-5 h-5 pixelated" />
          </button>
          <button
            onClick={handleRedo}
            disabled={!activeTab || activeTab.redoStack.length === 0}
            className="px-btn w-8 h-8 flex items-center justify-center"
            title="Redo (Ctrl+Y)"
          >
            <img src="/assets/icons/redo.png" alt="Redo" className="w-5 h-5 pixelated" />
          </button>
          <button
            onClick={resetView}
            className="px-btn w-8 h-8 flex items-center justify-center"
            title={tr(lang, 'Reset View')}
          >
            <img src="/assets/icons/reset_view.png" alt="Reset View" className="w-5 h-5 pixelated" />
          </button>
          <button
            onClick={() => setShowSettings((v) => !v)}
            className={`px-btn w-8 h-8 flex items-center justify-center ${showSettings ? 'px-btn-active' : ''}`}
            title={tr(lang, 'Settings')}
          >
            <img src="/assets/icons/settings.png" alt="Settings" className="w-5 h-5 pixelated" />
          </button>
        </div>
      </header>

      {/* Contextual sub-bar (Selection Deselect, Point Apply/Cancel, Shape/Wand/Dither options) */}
      {!showWorkspace && activeTab && (
        <div
          className="fixed top-11 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 px-2 pointer-events-none"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {activeTab.selection && (
            <button
              onClick={() => {
                updateActiveTab((t) => ({ ...t, selection: null }));
                showStatus('Selection cleared');
              }}
              className="pointer-events-auto px-btn px-2.5 py-1 text-[9px] shadow"
            >
              {tr(lang, 'Deselect')}
            </button>
          )}

          {(activeTool === 'curve' || activeTool === 'select_line') && pointList.length > 0 && (
            <div className="pointer-events-auto flex items-center gap-1 bg-[#1f2129]/95 border border-[#4a5266] rounded-lg px-2 py-1 shadow">
              <span className="text-[9px] text-white/80">{pointList.length} pt</span>
              <button onClick={applyPointTool} className="px-btn px-btn-active px-2 py-0.5 text-[9px]">
                {tr(lang, 'Apply')}
              </button>
              <button
                onClick={() => { setPointList([]); showStatus('Points canceled'); }}
                className="px-btn px-2 py-0.5 text-[9px]"
              >
                {tr(lang, 'Cancel')}
              </button>
            </div>
          )}

          {activeTool === 'line' && (
            <div className="pointer-events-auto flex items-center gap-1 bg-[#1f2129]/92 border border-[#4a5266] rounded-lg px-2 py-1 shadow text-[9px]">
              {(['Line', 'Square', 'Round', 'Polygon'] as const).map((lbl, idx) => (
                <button
                  key={lbl}
                  onClick={() => setShapeKind(idx as ShapeKind)}
                  className={`px-1.5 py-0.5 rounded border ${shapeKind === idx ? 'bg-[#2f5aa0] border-[#4a8cf2]' : 'border-transparent hover:bg-white/10'}`}
                >
                  {tr(lang, lbl)}
                </button>
              ))}
              {shapeKind > 0 && (
                <button
                  onClick={() => setShapeFilled((v) => !v)}
                  className={`px-1.5 py-0.5 rounded border ${shapeFilled ? 'bg-[#2f5aa0] border-[#4a8cf2]' : 'border-white/20'}`}
                >
                  {tr(lang, 'Filled')}
                </button>
              )}
              {shapeKind === 3 && (
                <input
                  type="number"
                  min={3}
                  max={12}
                  value={shapeSides}
                  onChange={(e) => setShapeSides(Math.max(3, Math.min(12, Number(e.target.value) || 6)))}
                  className="w-10 bg-black/40 border border-white/20 rounded px-1"
                />
              )}
              {shapeKind === 0 && (
                <button
                  onClick={() => setLineSnap((v) => !v)}
                  className={`px-1.5 py-0.5 rounded border ${lineSnap ? 'bg-[#2f5aa0] border-[#4a8cf2]' : 'border-white/20'}`}
                >
                  Snap
                </button>
              )}
              <button
                onClick={() => setTwoToneLine((v) => !v)}
                className={`px-1.5 py-0.5 rounded border ${twoToneLine ? 'bg-[#2f5aa0] border-[#4a8cf2]' : 'border-white/20'}`}
              >
                2:1
              </button>
            </div>
          )}

          {(activeTool === 'magic_wand' || activeTool === 'fill') && (
            <div className="pointer-events-auto flex items-center gap-1.5 bg-[#1f2129]/92 border border-[#4a5266] rounded-lg px-2 py-1 shadow text-[9px]">
              <span>{tr(lang, 'Tolerance')} {Math.round(wandTolerance * 100)}%</span>
              <input
                type="range"
                min={0}
                max={60}
                value={Math.round(wandTolerance * 100)}
                onChange={(e) => setWandTolerance(Number(e.target.value) / 100)}
                className="px-slider w-16"
              />
              <button
                onClick={() => setWandContiguous((v) => !v)}
                className={`px-1.5 py-0.5 rounded border ${wandContiguous ? 'bg-[#2f5aa0] border-[#4a8cf2]' : 'border-white/20'}`}
              >
                {tr(lang, 'Contiguous')}
              </button>
            </div>
          )}

          {(activeTool === 'select_rect' || activeTool === 'select_line' || activeTool === 'magic_wand' || activeTool === 'lasso') && (
            <div className="pointer-events-auto flex items-center gap-1 bg-[#1f2129]/92 border border-[#4a5266] rounded-lg px-1.5 py-1 shadow text-[9px]">
              {(['New', 'Add', 'Remove'] as const).map((lbl, idx) => (
                <button
                  key={lbl}
                  onClick={() => setSelMode(idx as SelMode)}
                  className={`px-1.5 py-0.5 rounded border ${selMode === idx ? 'bg-[#2f5aa0] border-[#4a8cf2]' : 'border-transparent hover:bg-white/10'}`}
                >
                  {tr(lang, lbl)}
                </button>
              ))}
            </div>
          )}

          {activeTool === 'dither' && (
            <div className="pointer-events-auto flex items-center gap-1.5 bg-[#1f2129]/92 border border-[#4a5266] rounded-lg px-2 py-1 shadow text-[9px]">
              <span>{tr(lang, 'Density')} {Math.round(ditherDensity * 100)}%</span>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(ditherDensity * 100)}
                onChange={(e) => setDitherDensity(Number(e.target.value) / 100)}
                className="px-slider w-20"
              />
            </div>
          )}

          {(activeTool === 'random_spray' || activeTool === 'spray_eraser') && (
            <div className="pointer-events-auto flex items-center gap-1.5 bg-[#1f2129]/92 border border-[#4a5266] rounded-lg px-2 py-1 shadow text-[9px]">
              <span>Spray {Math.round(sprayChance * 100)}%</span>
              <input
                type="range"
                min={5}
                max={95}
                value={Math.round(sprayChance * 100)}
                onChange={(e) => setSprayChance(Number(e.target.value) / 100)}
                className="px-slider w-20"
              />
            </div>
          )}

          {activeTool === 'sponge' && (
            <button
              onClick={() => setSpongeSaturate((v) => !v)}
              className="pointer-events-auto px-btn px-2 py-1 text-[9px]"
            >
              Sponge: {spongeSaturate ? 'Saturate' : 'Desaturate'}
            </button>
          )}
        </div>
      )}

      {/* Toast Status */}
      {statusMsg && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-black/75 border border-white/15 px-3 py-1 rounded-full text-[10px] shadow-lg">
          {statusMsg}
        </div>
      )}

      {/* Floating Tool Pill (Left or Right configurable) */}
      {!showWorkspace && (
        <aside
          className={`fixed top-12 bottom-14 z-20 w-[58px] rounded-[12px] py-1.5 px-1 shadow-xl flex flex-col items-center overflow-y-auto px-scroll ${
            settings.toolSide === 'left' ? 'left-1.5' : 'right-1.5'
          }`}
          style={{ backgroundColor: 'var(--px-pill)' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="grid grid-cols-1 gap-0.5 w-full">
            {tools.map((t) => {
              const isActive =
                activeTool === t.id ||
                (t.id === 'mirror' && mirrorCount > 1) ||
                (t.id === 'grid' && showGrid) ||
                (t.id === 'fx' && ['blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge', 'lasso', 'spray_eraser'].includes(activeTool));
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    if (t.id === 'mirror') cycleMirror();
                    else if (t.id === 'grid') setShowGrid((v) => !v);
                    else if (t.id === 'canvas') {
                      if (activeTab) { setModalW(activeTab.width); setModalH(activeTab.height); }
                      setShowResizeModal('new');
                    } else if (t.id === 'export') setShowExportModal(true);
                    else if (t.id === 'fx') setOpenMenu(openMenu === 'fx' ? null : 'fx');
                    else {
                      setActiveTool(t.id);
                      setPointList([]);
                      setOpenMenu(null);
                    }
                  }}
                  className={`flex flex-col items-center justify-center rounded-lg py-1 transition-colors ${
                    isActive
                      ? 'bg-[#2f5aa0] border border-[#4a8cf2] shadow'
                      : 'hover:bg-white/15 border border-transparent'
                  }`}
                  title={t.label}
                >
                  <img
                    src={t.icon}
                    alt={t.label}
                    className="pixelated"
                    style={{ width: settings.iconSize, height: settings.iconSize }}
                  />
                  <span className="text-[7px] leading-none mt-0.5 text-white/95 truncate max-w-[46px]">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* FX & Extra Brush Submenu */}
      {openMenu === 'fx' && (
        <div
          className={`fixed top-1/2 -translate-y-1/2 z-40 w-36 rounded-xl border border-[#4a5266] bg-[#1f2129] shadow-2xl p-1.5 flex flex-col gap-1 text-[10px] ${
            settings.toolSide === 'left' ? 'left-16' : 'right-16'
          }`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-0.5 text-[9px] text-white/60 uppercase">{tr(lang, 'FX Brushes')}</div>
          {fxTools.map((fx) => (
            <button
              key={fx.id}
              onClick={() => {
                setActiveTool(fx.id);
                setOpenMenu(null);
              }}
              className={`text-left px-2 py-1 rounded ${
                activeTool === fx.id ? 'bg-[#2f5aa0]' : 'hover:bg-[#3d4557]'
              }`}
            >
              {fx.label}
            </button>
          ))}
        </div>
      )}

      {/* Floating Reference Window */}
      {settings.showRefWindow && !showWorkspace && (
        <div
          className="fixed top-14 right-2 z-20 w-[148px] rounded-[10px] border border-[#4a5266] bg-[#1f2129]/95 p-1.5 shadow-xl"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-1 text-[9px]">
            <span>{tr(lang, 'Reference')}</span>
            <div className="flex gap-1">
              <button
                onClick={() => refFileRef.current?.click()}
                className="px-1 rounded bg-white/10 hover:bg-white/20"
                title="Load Image"
              >
                +
              </button>
              <button
                onClick={() => setSettings((s) => ({ ...s, refLiveCanvas: !s.refLiveCanvas }))}
                className="px-1 rounded bg-white/10 hover:bg-white/20"
                title={tr(lang, 'Live Canvas Preview')}
              >
                L
              </button>
              <button
                onClick={() => setSettings((s) => ({ ...s, showRefWindow: false }))}
                className="px-1 rounded hover:bg-red-500/40"
              >
                ✕
              </button>
            </div>
          </div>
          <div className="w-full h-[120px] checker-light rounded overflow-hidden flex items-center justify-center">
            {(settings.refLiveCanvas ? liveRefUrl : refCustomUrl) ? (
              <img
                src={(settings.refLiveCanvas ? liveRefUrl : refCustomUrl) || ''}
                alt=""
                className="max-w-full max-h-full pixelated"
              />
            ) : (
              <span className="text-[8px] text-black/60 text-center px-1">Load image</span>
            )}
          </div>
        </div>
      )}

      {/* Bottom Bar (ibisPaint X grey bar with Brush Size, Color, PP, Snap, Anim, Layers) */}
      <footer
        className="fixed bottom-0 left-0 right-0 h-11 z-30 flex items-center justify-center gap-2 px-3 shadow-lg"
        style={{ backgroundColor: 'var(--px-bottom)' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Brush size / opacity trigger */}
        <button
          onClick={() => { setShowBrushPopup((v) => !v); setShowColorPopup(false); }}
          className={`px-btn h-8 px-2.5 flex items-center gap-1.5 text-[10px] ${showBrushPopup ? 'px-btn-active' : ''}`}
          title={tr(lang, 'Brush Size')}
        >
          <span
            className="inline-block bg-white"
            style={{
              width: Math.max(4, Math.min(14, brushSize)),
              height: Math.max(4, Math.min(14, brushSize)),
              borderRadius: brushCircle ? '999px' : '1px',
            }}
          />
          <span>{brushSize}px</span>
        </button>

        {/* Dual color swatch */}
        <button
          onClick={() => { setShowColorPopup((v) => !v); setShowBrushPopup(false); }}
          className={`px-btn h-8 px-2 flex items-center gap-1 ${showColorPopup ? 'px-btn-active' : ''}`}
          title="Color Picker"
        >
          <div className="relative w-7 h-5">
            <span
              className="absolute right-0 bottom-0 w-3.5 h-3.5 rounded-sm border border-white/70"
              style={{ backgroundColor: secondaryColor }}
            />
            <span
              className="absolute left-0 top-0 w-4 h-4 rounded-sm border border-white shadow"
              style={{ backgroundColor: activeColor }}
            />
          </div>
        </button>

        {/* Pixel Perfect toggle */}
        <button
          onClick={() => {
            setPixelPerfect((v) => !v);
            showStatus(`Pixel Perfect: ${!pixelPerfect ? 'ON' : 'OFF'}`);
          }}
          className={`px-btn h-8 px-2.5 text-[10px] font-bold ${pixelPerfect ? 'px-btn-active' : ''}`}
          title={tr(lang, 'Pixel Perfect')}
        >
          PP
        </button>

        {/* Snap toggle */}
        <button
          onClick={() => setLineSnap((v) => !v)}
          className={`px-btn h-8 w-8 flex items-center justify-center ${lineSnap ? 'px-btn-active' : ''}`}
          title={tr(lang, 'Line Snap')}
        >
          <img src="/assets/icons/snap.png" alt="Snap" className="w-5 h-5 pixelated" />
        </button>

        {/* Animation Timeline toggle */}
        <button
          onClick={() => { setShowAnimPanel((v) => !v); setShowLayerPanel(false); }}
          className={`px-btn h-8 px-2 text-[10px] ${showAnimPanel ? 'px-btn-active' : ''}`}
          title={tr(lang, 'Animation')}
        >
          Anim
        </button>

        {/* Layer Panel toggle */}
        <button
          onClick={() => { setShowLayerPanel((v) => !v); setShowAnimPanel(false); }}
          className={`px-btn h-8 px-2 flex items-center gap-1 text-[10px] ${showLayerPanel ? 'px-btn-active' : ''}`}
          title={tr(lang, 'Layers')}
        >
          <img src="/assets/icons/layer.png" alt="" className="w-5 h-5 pixelated" />
          <span className="hidden sm:inline">{activeTab?.layers.length ?? 0}</span>
        </button>
      </footer>

      {/* Brush Size & Opacity Popup */}
      {showBrushPopup && (
        <div
          className="fixed bottom-13 left-1/2 -translate-x-1/2 z-40 w-[260px] rounded-[12px] p-3 shadow-2xl border border-[#4a5266]"
          style={{ backgroundColor: 'var(--px-bg)' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold">{tr(lang, 'Brush Size')}: {brushSize} px</span>
            <button onClick={() => setShowBrushPopup(false)} className="text-white/70 hover:text-white">✕</button>
          </div>
          <div className="flex items-center gap-2 mb-2.5">
            <button onClick={() => setBrushSize((s) => Math.max(1, s - 1))} className="px-btn w-7 h-7">-</button>
            <input
              type="range"
              min={1}
              max={16}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="px-slider flex-1"
            />
            <button onClick={() => setBrushSize((s) => Math.min(16, s + 1))} className="px-btn w-7 h-7">+</button>
          </div>

          <div className="flex items-center gap-2 mb-2.5 text-[10px]">
            <span className="w-16">{tr(lang, 'Opacity')}</span>
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round(brushOpacity * 100)}
              onChange={(e) => setBrushOpacity(Number(e.target.value) / 100)}
              className="px-slider flex-1"
            />
            <span className="w-9 text-right">{Math.round(brushOpacity * 100)}%</span>
          </div>

          <div className="flex gap-1.5 text-[10px]">
            <button
              onClick={() => setBrushCircle(true)}
              className={`px-btn flex-1 py-1 ${brushCircle ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'Circle')}
            </button>
            <button
              onClick={() => setBrushCircle(false)}
              className={`px-btn flex-1 py-1 ${!brushCircle ? 'px-btn-active' : ''}`}
            >
              {tr(lang, 'Square')}
            </button>
          </div>
        </div>
      )}

      {/* Color Picker Popup */}
      {showColorPopup && (
        <ColorPickerPopup
          lang={lang}
          color1={activeColor}
          color2={secondaryColor}
          palette={palette}
          onChangeColor1={setActiveColor}
          onChangeColor2={setSecondaryColor}
          onSwap={() => {
            const tmp = activeColor;
            setActiveColor(secondaryColor);
            setSecondaryColor(tmp);
            showStatus('Color 1 and 2 swapped');
          }}
          onAddToPalette={(hex) => {
            if (!palette.includes(hex)) setPalette([...palette, hex]);
          }}
          onRemoveFromPalette={(hex) => {
            if (palette.length > 1) setPalette(palette.filter((c) => c !== hex));
          }}
          onClose={() => setShowColorPopup(false)}
        />
      )}

      {/* Layer Panel */}
      {showLayerPanel && activeTab && (
        <LayerPanel
          lang={lang}
          width={activeTab.width}
          height={activeTab.height}
          layers={activeTab.layers}
          activeLayerId={activeTab.activeLayerId}
          bgMode={activeTab.bgMode}
          onSelectLayer={(id) => updateActiveTab((t) => ({ ...t, activeLayerId: id }))}
          onAddLayer={() => {
            pushUndo();
            const l = createEmptyLayer(globalNextLayerId++, `Layer ${activeTab.layers.length + 1}`, activeTab.width, activeTab.height);
            updateActiveTab((t) => ({ ...t, layers: [...t.layers, l], activeLayerId: l.id }));
          }}
          onAddFolder={() => {
            pushUndo();
            const f = createFolderLayer(globalNextLayerId++, `Group ${activeTab.layers.filter((x) => x.isFolder).length + 1}`);
            updateActiveTab((t) => ({ ...t, layers: [...t.layers, f], activeLayerId: f.id }));
          }}
          onToggleVisible={(id) => {
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
            }));
          }}
          onToggleExpanded={(id) => {
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === id ? { ...l, expanded: !l.expanded } : l)),
            }));
          }}
          onToggleClip={() => {
            if (!activeLayer || activeLayer.isFolder) return;
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, clipped: !l.clipped } : l)),
            }));
          }}
          onToggleLock={() => {
            if (!activeLayer) return;
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, locked: !l.locked } : l)),
            }));
            showStatus(activeLayer.locked ? 'Layer unlocked' : 'Layer locked');
          }}
          onOpacityChange={(val) => {
            if (!activeLayer) return;
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, opacity: val } : l)),
            }));
          }}
          onBlendChange={(mode) => {
            if (!activeLayer) return;
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, blend: mode } : l)),
            }));
          }}
          onMoveLayerOrder={(id, dir) => {
            const idx = activeTab.layers.findIndex((l) => l.id === id);
            if (idx < 0) return;
            const target = dir === 'up' ? idx + 1 : idx - 1;
            if (target < 0 || target >= activeTab.layers.length) return;
            pushUndo();
            updateActiveTab((t) => {
              const arr = [...t.layers];
              const [moved] = arr.splice(idx, 1);
              arr.splice(target, 0, moved);
              return { ...t, layers: arr };
            });
          }}
          onToggleParentFolder={(id) => {
            const layer = activeTab.layers.find((l) => l.id === id);
            if (!layer || layer.isFolder) return;
            if (layer.parentId !== null) {
              updateActiveTab((t) => ({
                ...t,
                layers: t.layers.map((l) => (l.id === id ? { ...l, parentId: null } : l)),
              }));
            } else {
              const folder = [...activeTab.layers].reverse().find((l) => l.isFolder);
              if (!folder) return;
              updateActiveTab((t) => ({
                ...t,
                layers: t.layers.map((l) => (l.id === id ? { ...l, parentId: folder.id } : l)),
              }));
            }
          }}
          onMergeDown={() => {
            const idx = activeTab.layers.findIndex((l) => l.id === activeTab.activeLayerId);
            if (idx <= 0) { showStatus('No layer below'); return; }
            const top = activeTab.layers[idx];
            const bot = activeTab.layers[idx - 1];
            if (top.isFolder || bot.isFolder) return;
            pushUndo();
            const merged = compositeLayers([bot, top], activeTab.width, activeTab.height, 'transparent');
            updateActiveTab((t) => {
              const arr = t.layers.filter((l) => l.id !== top.id).map((l) =>
                l.id === bot.id ? { ...l, data: merged, opacity: 1, blend: 0 } : l
              );
              return { ...t, layers: arr, activeLayerId: bot.id };
            });
            showStatus('Layer merged down');
          }}
          onStampVisible={() => {
            pushUndo();
            const comp = compositeLayers(activeTab.layers, activeTab.width, activeTab.height, 'transparent');
            const stamp = createEmptyLayer(globalNextLayerId++, 'Stamped', activeTab.width, activeTab.height);
            stamp.data = comp;
            updateActiveTab((t) => ({ ...t, layers: [...t.layers, stamp], activeLayerId: stamp.id }));
          }}
          onMergeAllClone={() => {
            pushUndo();
            const comp = compositeLayers(activeTab.layers, activeTab.width, activeTab.height, 'transparent');
            const stamp = createEmptyLayer(globalNextLayerId++, 'Merged Clone', activeTab.width, activeTab.height);
            stamp.data = comp;
            updateActiveTab((t) => ({ ...t, layers: [...t.layers, stamp], activeLayerId: stamp.id }));
          }}
          onImportImage={() => importLayerFileRef.current?.click()}
          onFlipH={() => {
            if (!activeLayer || activeLayer.isFolder || activeLayer.locked) return;
            pushUndo();
            const data = flipBufferH(activeLayer.data, activeTab.width, activeTab.height);
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, data } : l)),
            }));
          }}
          onFlipV={() => {
            if (!activeLayer || activeLayer.isFolder || activeLayer.locked) return;
            pushUndo();
            const data = flipBufferV(activeLayer.data, activeTab.width, activeTab.height);
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, data } : l)),
            }));
          }}
          onInvertColor={() => {
            if (!activeLayer || activeLayer.isFolder || activeLayer.locked) return;
            pushUndo();
            const data = invertBufferColors(activeLayer.data, activeTab.selection);
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === activeLayer.id ? { ...l, data } : l)),
            }));
            showStatus('Layer colors inverted');
          }}
          onInvertSel={() => {
            if (!activeTab.selection) { showStatus('Make a selection first!'); return; }
            updateActiveTab((t) => ({
              ...t,
              selection: invertSelection(t.selection, t.width, t.height),
            }));
            showStatus('Selection inverted');
          }}
          onSelectFromImage={() => {
            if (!activeLayer || activeLayer.isFolder) return;
            const mask = selectionFromAlpha(activeLayer.data, activeTab.width, activeTab.height);
            if (!mask) { showStatus('Layer is empty!'); return; }
            updateActiveTab((t) => ({ ...t, selection: mask }));
          }}
          onClearLayer={() => {
            if (!activeLayer || activeLayer.isFolder || activeLayer.locked) return;
            pushUndo();
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) =>
                l.id === activeLayer.id ? { ...l, data: new Uint8ClampedArray(t.width * t.height * 4) } : l
              ),
            }));
          }}
          onRenameLayer={(id, name) => {
            updateActiveTab((t) => ({
              ...t,
              layers: t.layers.map((l) => (l.id === id ? { ...l, name } : l)),
            }));
          }}
          onDeleteLayer={(id) => {
            if (activeTab.layers.length <= 1) { showStatus('At least 1 layer required'); return; }
            pushUndo();
            updateActiveTab((t) => {
              const target = t.layers.find((l) => l.id === id);
              const next = t.layers
                .filter((l) => l.id !== id)
                .map((l) => (target?.isFolder && l.parentId === id ? { ...l, parentId: null } : l));
              const nextActive = next[next.length - 1]?.id ?? next[0].id;
              return { ...t, layers: next, activeLayerId: nextActive };
            });
          }}
          onBgModeChange={(mode: BgMode) => updateActiveTab((t) => ({ ...t, bgMode: mode }))}
          onClose={() => setShowLayerPanel(false)}
        />
      )}

      {/* Animation Timeline Panel */}
      {showAnimPanel && activeTab && (
        <AnimPanel
          lang={lang}
          width={activeTab.width}
          height={activeTab.height}
          frames={activeTab.frames}
          activeFrameIdx={activeTab.activeFrameIdx}
          playing={playing}
          onionSkin={onionSkin}
          pingPong={pingPong}
          onSelectFrame={(idx) => {
            setPlaying(false);
            updateActiveTab((rawTab) => {
              const synced = syncActiveFrame(rawTab);
              const target = synced.frames[idx];
              if (!target) return synced;
              const layer = createEmptyLayer(globalNextLayerId++, 'Frame ' + (idx + 1), synced.width, synced.height);
              layer.data = new Uint8ClampedArray(target.data);
              return {
                ...synced,
                activeFrameIdx: idx,
                layers: [layer],
                activeLayerId: layer.id,
              };
            });
          }}
          onAddFrame={() => {
            updateActiveTab((rawTab) => {
              const synced = syncActiveFrame(rawTab);
              const blank = new Uint8ClampedArray(synced.width * synced.height * 4);
              const nextFrames = [...synced.frames, { id: globalNextFrameId++, durationMs: 150, data: blank }];
              const layer = createEmptyLayer(globalNextLayerId++, 'Frame ' + nextFrames.length, synced.width, synced.height);
              return {
                ...synced,
                frames: nextFrames,
                activeFrameIdx: nextFrames.length - 1,
                layers: [layer],
                activeLayerId: layer.id,
              };
            });
          }}
          onDuplicateFrame={() => {
            updateActiveTab((rawTab) => {
              const synced = syncActiveFrame(rawTab);
              const src = synced.frames[synced.activeFrameIdx];
              const copy = new Uint8ClampedArray(src.data);
              const nextFrames = [...synced.frames];
              nextFrames.splice(synced.activeFrameIdx + 1, 0, {
                id: globalNextFrameId++,
                durationMs: src.durationMs,
                data: copy,
              });
              const layer = createEmptyLayer(globalNextLayerId++, 'Frame ' + (synced.activeFrameIdx + 2), synced.width, synced.height);
              layer.data = new Uint8ClampedArray(copy);
              return {
                ...synced,
                frames: nextFrames,
                activeFrameIdx: synced.activeFrameIdx + 1,
                layers: [layer],
                activeLayerId: layer.id,
              };
            });
          }}
          onDeleteFrame={() => {
            if (activeTab.frames.length <= 1) return;
            updateActiveTab((t) => {
              const next = t.frames.filter((_, i) => i !== t.activeFrameIdx);
              const nextIdx = Math.max(0, Math.min(next.length - 1, t.activeFrameIdx));
              const layer = createEmptyLayer(globalNextLayerId++, 'Frame ' + (nextIdx + 1), t.width, t.height);
              layer.data = new Uint8ClampedArray(next[nextIdx].data);
              return { ...t, frames: next, activeFrameIdx: nextIdx, layers: [layer], activeLayerId: layer.id };
            });
          }}
          onMoveFrame={(dir) => {
            const idx = activeTab.activeFrameIdx;
            const target = idx + dir;
            if (target < 0 || target >= activeTab.frames.length) return;
            updateActiveTab((rawTab) => {
              const synced = syncActiveFrame(rawTab);
              const arr = [...synced.frames];
              const [m] = arr.splice(idx, 1);
              arr.splice(target, 0, m);
              return { ...synced, frames: arr, activeFrameIdx: target };
            });
          }}
          onDurationChange={(ms) => {
            updateActiveTab((t) => ({
              ...t,
              frames: t.frames.map((f, i) => (i === t.activeFrameIdx ? { ...f, durationMs: ms } : f)),
            }));
          }}
          onTogglePlay={() => {
            if (!playing && activeTab.frames.length > 1) {
              updateActiveTab(syncActiveFrame);
              setPlayIdx(activeTab.activeFrameIdx);
              setPlaying(true);
            } else {
              setPlaying(false);
            }
          }}
          onToggleOnion={() => setOnionSkin((v) => !v)}
          onTogglePingPong={() => setPingPong((v) => !v)}
          onExportSpriteSheet={() => {
            const synced = syncActiveFrame(activeTab);
            exportSpriteSheet(
              synced.frames,
              synced.width,
              synced.height,
              Math.ceil(Math.sqrt(synced.frames.length)),
              synced.bgMode === 'white',
              `${synced.name}_spritesheet.png`
            );
          }}
          onClose={() => { setPlaying(false); setShowAnimPanel(false); }}
        />
      )}

      {/* Filter Dialog */}
      {activeFilter && (
        <FilterDialog
          lang={lang}
          filterId={activeFilter}
          params={filterParams}
          onChange={setFilterParams}
          onApply={applyActiveFilter}
          onCancel={() => setActiveFilter(null)}
        />
      )}

      {/* Settings Popup */}
      {showSettings && (
        <SettingsPopup
          settings={settings}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Export Modal */}
      {showExportModal && activeTab && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setShowExportModal(false)}
        >
          <div
            className="w-[300px] rounded-xl border border-[#4a5266] bg-[#1f2129] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[13px] font-bold mb-3">{tr(lang, 'Export PNG')} / SVG</h2>
            <div className="flex items-center gap-2 mb-3 text-[10px]">
              <span>Scale</span>
              <select
                value={exportScale}
                onChange={(e) => setExportScale(Number(e.target.value))}
                className="flex-1 bg-[#14161c] border border-[#4a5266] rounded px-2 py-1"
              >
                {[1, 2, 4, 8, 16].map((s) => (
                  <option key={s} value={s}>
                    {s}× ({activeTab.width * s}×{activeTab.height * s})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  const comp = compositeLayers(activeTab.layers, activeTab.width, activeTab.height, activeTab.bgMode);
                  exportPng(comp, activeTab.width, activeTab.height, activeTab.name, exportScale);
                  saveCurrentToRecent();
                  setShowExportModal(false);
                }}
                className="px-btn px-btn-active py-1.5 text-[10px]"
              >
                {tr(lang, 'Export PNG')}
              </button>
              <button
                onClick={() => {
                  const comp = compositeLayers(activeTab.layers, activeTab.width, activeTab.height, activeTab.bgMode);
                  exportSvg(comp, activeTab.width, activeTab.height, activeTab.name);
                  setShowExportModal(false);
                }}
                className="px-btn py-1.5 text-[10px]"
              >
                {tr(lang, 'Export SVG')}
              </button>
              <button
                onClick={() => setShowExportModal(false)}
                className="px-btn py-1.5 text-[10px]"
              >
                {tr(lang, 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New / Resize Canvas / Resize Image Modal */}
      {showResizeModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setShowResizeModal(null)}
        >
          <div
            className="w-[300px] rounded-xl border border-[#4a5266] bg-[#1f2129] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[13px] font-bold mb-3">
              {showResizeModal === 'new'
                ? tr(lang, 'New Canvas')
                : showResizeModal === 'canvas'
                ? tr(lang, 'Resize Canvas...')
                : tr(lang, 'Resize Image...')}
            </h2>

            {showResizeModal === 'new' && (
              <div className="grid grid-cols-2 gap-1 mb-3">
                {CANVAS_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    onClick={() => { setModalW(p.w); setModalH(p.h); }}
                    className={`px-btn py-1 text-[9px] ${modalW === p.w && modalH === p.h ? 'px-btn-active' : ''}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2 text-[10px] mb-3">
              <label className="flex items-center justify-between">
                <span>{tr(lang, 'Width (px)')}</span>
                <input
                  type="number"
                  min={4}
                  max={512}
                  value={modalW}
                  onChange={(e) => setModalW(Math.max(4, Math.min(512, Number(e.target.value) || 32)))}
                  className="w-20 bg-[#14161c] border border-[#4a5266] rounded px-2 py-1"
                />
              </label>
              <label className="flex items-center justify-between">
                <span>{tr(lang, 'Height (px)')}</span>
                <input
                  type="number"
                  min={4}
                  max={512}
                  value={modalH}
                  onChange={(e) => setModalH(Math.max(4, Math.min(512, Number(e.target.value) || 32)))}
                  className="w-20 bg-[#14161c] border border-[#4a5266] rounded px-2 py-1"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button onClick={() => setShowResizeModal(null)} className="px-btn px-3 py-1 text-[10px]">
                {tr(lang, 'Cancel')}
              </button>
              <button
                onClick={() => {
                  if (showResizeModal === 'new') {
                    const tab = makeNewTab(modalW, modalH);
                    setTabs((prev) => [...prev, tab]);
                    setActiveTabId(tab.id);
                    setShowWorkspace(false);
                  } else if (activeTab && showResizeModal === 'canvas') {
                    pushUndo();
                    updateActiveTab((t) => ({
                      ...t,
                      width: modalW,
                      height: modalH,
                      selection: null,
                      layers: t.layers.map((l) =>
                        l.isFolder ? l : { ...l, data: cropOrExpandBuffer(l.data, t.width, t.height, modalW, modalH) }
                      ),
                    }));
                  } else if (activeTab && showResizeModal === 'image') {
                    pushUndo();
                    updateActiveTab((t) => ({
                      ...t,
                      width: modalW,
                      height: modalH,
                      selection: null,
                      layers: t.layers.map((l) =>
                        l.isFolder ? l : { ...l, data: resizeBufferNearest(l.data, t.width, t.height, modalW, modalH) }
                      ),
                    }));
                  }
                  setShowResizeModal(null);
                }}
                className="px-btn px-btn-active px-3 py-1 text-[10px]"
              >
                {tr(lang, 'Apply')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Grid Settings Modal */}
      {showGridModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setShowGridModal(false)}
        >
          <div
            className="w-[260px] rounded-xl border border-[#4a5266] bg-[#1f2129] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[13px] font-bold mb-3">{tr(lang, 'Grid Settings...')}</h2>
            <div className="flex flex-col gap-2 text-[10px] mb-3">
              <label className="flex items-center justify-between">
                <span>{tr(lang, 'Spacing X (px)')}</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={gridStepX}
                  onChange={(e) => setGridStepX(Math.max(1, Math.min(64, Number(e.target.value) || 1)))}
                  className="w-16 bg-[#14161c] border border-[#4a5266] rounded px-2 py-1"
                />
              </label>
              <label className="flex items-center justify-between">
                <span>{tr(lang, 'Spacing Y (px)')}</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={gridStepY}
                  onChange={(e) => setGridStepY(Math.max(1, Math.min(64, Number(e.target.value) || 1)))}
                  className="w-16 bg-[#14161c] border border-[#4a5266] rounded px-2 py-1"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => { setShowGrid(true); setShowGridModal(false); }}
                className="px-btn px-btn-active px-3 py-1 text-[10px]"
              >
                {tr(lang, 'Apply')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
