import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Magnet,
  Maximize2,
  MousePointer2,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CloudAsset, TimelineClip, ToolMode, TrackConfig, TrackId } from '../types/editor';
import { formatShortDuration } from '../utils/format';

interface TimelineProps {
  clips: TimelineClip[];
  tracks: TrackConfig[];
  assetsMap: Map<string, CloudAsset>;
  selectedClipId: string | null;
  currentTime: number;
  totalDuration: number;
  toolMode: ToolMode;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSelectClip: (clipId: string | null) => void;
  onSeek: (time: number) => void;
  onSetToolMode: (mode: ToolMode) => void;
  onToggleSnap: () => void;
  onSplitAtTime: (clipId: string, time: number) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onMoveOrTrimClip: (clipId: string, next: Partial<TimelineClip>, commitHistory: boolean) => void;
  onToggleTrackMute: (trackId: TrackId) => void;
  onToggleTrackHide: (trackId: TrackId) => void;
  onDropAssetOnTrack: (assetId: string, trackId: TrackId, time: number) => void;
  onDropLocalFilesOnTrack: (files: FileList, trackId: TrackId, time: number) => void;
}

interface DragState {
  mode: 'move' | 'trim-left' | 'trim-right';
  clipId: string;
  originClientX: number;
  originStart: number;
  originDuration: number;
  originSourceStart: number;
  originTrackId: TrackId;
  sourceDuration: number;
  kind: TimelineClip['kind'];
}

const TRACK_HEIGHT = 56;
const HEADER_COL_WIDTH = 132;

export function Timeline({
  clips,
  tracks,
  assetsMap,
  selectedClipId,
  currentTime,
  totalDuration,
  toolMode,
  snapEnabled,
  canUndo,
  canRedo,
  onSelectClip,
  onSeek,
  onSetToolMode,
  onToggleSnap,
  onSplitAtTime,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onUndo,
  onRedo,
  onMoveOrTrimClip,
  onToggleTrackMute,
  onToggleTrackHide,
  onDropAssetOnTrack,
  onDropLocalFilesOnTrack,
}: TimelineProps) {
  const [pixelsPerSecond, setPixelsPerSecond] = useState(56);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [razorHover, setRazorHover] = useState<{ clipId: string; time: number } | null>(null);
  const [dropGhost, setDropGhost] = useState<{ trackId: TrackId; time: number } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const timelineSpan = Math.max(24, Math.ceil(totalDuration + 8));
  const timelineWidthPx = timelineSpan * pixelsPerSecond;

  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, currentTime]);
    for (const c of clips) {
      if (dragState && c.id === dragState.clipId) continue;
      pts.add(c.start);
      pts.add(c.start + c.duration);
    }
    return Array.from(pts);
  }, [clips, currentTime, dragState]);

  const applySnap = (rawTime: number): { time: number; snappedTo: number | null } => {
    if (!snapEnabled) return { time: Math.max(0, rawTime), snappedTo: null };
    const thresholdSec = 10 / pixelsPerSecond;
    let closest: number | null = null;
    let minDiff = thresholdSec;
    for (const pt of snapPoints) {
      const diff = Math.abs(rawTime - pt);
      if (diff <= minDiff) {
        minDiff = diff;
        closest = pt;
      }
    }
    if (closest !== null) {
      return { time: Math.max(0, closest), snappedTo: closest };
    }
    return { time: Math.max(0, rawTime), snappedTo: null };
  };

  const clientXToTime = (clientX: number): number => {
    const el = scrollContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const xInTracks = clientX - rect.left + el.scrollLeft - HEADER_COL_WIDTH;
    return Math.max(0, xInTracks / pixelsPerSecond);
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const updateTime = (clientX: number) => {
      const t = clientXToTime(clientX);
      onSeek(t);
    };
    updateTime(e.clientX);

    const onMove = (ev: PointerEvent) => updateTime(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const beginClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: 'move' | 'trim-left' | 'trim-right',
  ) => {
    e.stopPropagation();

    if (toolMode === 'razor' && mode === 'move') {
      const cutTime = clientXToTime(e.clientX);
      if (cutTime > clip.start + 0.12 && cutTime < clip.start + clip.duration - 0.12) {
        onSplitAtTime(clip.id, cutTime);
      }
      return;
    }

    onSelectClip(clip.id);

    const initial: DragState = {
      mode,
      clipId: clip.id,
      originClientX: e.clientX,
      originStart: clip.start,
      originDuration: clip.duration,
      originSourceStart: clip.sourceStart,
      originTrackId: clip.trackId,
      sourceDuration: clip.sourceDuration,
      kind: clip.kind,
    };
    setDragState(initial);

    let lastPatch: Partial<TimelineClip> | null = null;

    const handleMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - initial.originClientX) / pixelsPerSecond;

      if (initial.mode === 'move') {
        const rawStart = Math.max(0, initial.originStart + deltaSec);
        const startSnap = applySnap(rawStart);
        const endSnap = applySnap(rawStart + initial.originDuration);
        let finalStart = rawStart;
        let guide: number | null = null;

        if (startSnap.snappedTo !== null) {
          finalStart = startSnap.time;
          guide = startSnap.snappedTo;
        } else if (endSnap.snappedTo !== null) {
          finalStart = Math.max(0, endSnap.time - initial.originDuration);
          guide = endSnap.snappedTo;
        }
        setSnapGuideTime(guide);

        // Allow moving video/motion/image clips between V1 and V2
        let nextTrack = initial.originTrackId;
        if (initial.kind !== 'audio' && initial.kind !== 'text') {
          const elUnder = document.elementFromPoint(ev.clientX, ev.clientY);
          const laneEl = elUnder?.closest('[data-track-lane]') as HTMLElement | null;
          const hoveredTrack = laneEl?.dataset.trackLane as TrackId | undefined;
          if (hoveredTrack === 'V1' || hoveredTrack === 'V2') {
            nextTrack = hoveredTrack;
          }
        }

        lastPatch = {
          start: Number(finalStart.toFixed(3)),
          trackId: nextTrack,
        };
        onMoveOrTrimClip(initial.clipId, lastPatch, false);
      } else if (initial.mode === 'trim-left') {
        const maxDelta = initial.originDuration - 0.25;
        const minDelta = initial.kind === 'video' || initial.kind === 'audio' ? -initial.originSourceStart : -initial.originStart;
        const clampedDelta = Math.max(minDelta, Math.min(maxDelta, deltaSec));
        const rawStart = Math.max(0, initial.originStart + clampedDelta);
        const snapped = applySnap(rawStart);
        const appliedDelta = snapped.time - initial.originStart;

        if (initial.originDuration - appliedDelta >= 0.25) {
          setSnapGuideTime(snapped.snappedTo);
          lastPatch = {
            start: Number(snapped.time.toFixed(3)),
            duration: Number((initial.originDuration - appliedDelta).toFixed(3)),
            sourceStart: Number(Math.max(0, initial.originSourceStart + appliedDelta).toFixed(3)),
          };
          onMoveOrTrimClip(initial.clipId, lastPatch, false);
        }
      } else if (initial.mode === 'trim-right') {
        const rawEnd = Math.max(initial.originStart + 0.25, initial.originStart + initial.originDuration + deltaSec);
        const snapped = applySnap(rawEnd);
        let nextDur = Math.max(0.25, snapped.time - initial.originStart);
        if (initial.kind === 'video' || initial.kind === 'audio') {
          const maxDur = Math.max(0.3, initial.sourceDuration - initial.originSourceStart);
          nextDur = Math.min(nextDur, maxDur);
        }
        setSnapGuideTime(snapped.snappedTo);
        lastPatch = {
          duration: Number(nextDur.toFixed(3)),
        };
        onMoveOrTrimClip(initial.clipId, lastPatch, false);
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      setDragState(null);
      setSnapGuideTime(null);
      if (lastPatch) {
        onMoveOrTrimClip(initial.clipId, lastPatch, true);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const handleTrackDragOver = (e: React.DragEvent, trackId: TrackId) => {
    const isAsset = e.dataTransfer.types.includes('application/x-slatecut-asset');
    const isFiles = e.dataTransfer.types.includes('Files');
    if (!isAsset && !isFiles) return;

    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const rawTime = clientXToTime(e.clientX);
    const snapped = applySnap(rawTime);
    setDropGhost({ trackId, time: snapped.time });
  };

  const handleTrackDrop = (e: React.DragEvent, trackId: TrackId) => {
    e.preventDefault();
    const rawTime = clientXToTime(e.clientX);
    const snapped = applySnap(rawTime);
    setDropGhost(null);

    const payload = e.dataTransfer.getData('application/x-slatecut-asset');
    if (payload) {
      try {
        const parsed = JSON.parse(payload) as { assetId?: string };
        if (parsed.assetId) {
          onDropAssetOnTrack(parsed.assetId, trackId, Number(snapped.time.toFixed(2)));
          return;
        }
      } catch {
        // ignore invalid payload
      }
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropLocalFilesOnTrack(e.dataTransfer.files, trackId, Number(snapped.time.toFixed(2)));
    }
  };

  const rulerStep = pixelsPerSecond >= 90 ? 1 : pixelsPerSecond >= 42 ? 2 : 5;
  const rulerTicks: number[] = [];
  for (let t = 0; t <= timelineSpan; t += rulerStep) {
    rulerTicks.push(t);
  }

  const fitTimelineToView = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const availW = Math.max(300, el.clientWidth - HEADER_COL_WIDTH - 40);
    const target = Math.max(24, Math.min(140, Math.floor(availW / Math.max(8, totalDuration + 2))));
    setPixelsPerSecond(target);
  };

  const hasEffectApplied = (clip: TimelineClip) => {
    const fx = clip.effects;
    return (
      fx.lookPreset !== 'none' ||
      fx.exposure !== 0 ||
      fx.contrast !== 0 ||
      fx.saturation !== 0 ||
      fx.temperature !== 0 ||
      fx.vignette > 0 ||
      fx.grain > 0 ||
      fx.chromatic > 0 ||
      fx.glitch > 0 ||
      fx.vhs > 0 ||
      fx.blur > 0 ||
      fx.pixelate > 0 ||
      fx.halation > 0
    );
  };

  return (
    <section
      aria-label="Multi-track video cut timeline"
      className="h-[285px] shrink-0 bg-[#10131A] border-t border-white/10 flex flex-col select-none"
    >
      {/* Timeline Edit Toolbar */}
      <div className="h-10 shrink-0 px-4 border-b border-white/8 bg-[#131720] flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5">
          {/* Select vs Razor Mode */}
          <div className="flex items-center p-0.5 rounded bg-[#0A0C10] border border-white/8 mr-1">
            <button
              type="button"
              onClick={() => onSetToolMode('select')}
              title="Select & Move tool (V)"
              className={`px-2.5 py-1 text-[11px] font-medium rounded-sm flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                toolMode === 'select'
                  ? 'bg-[#222836] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>Select</span>
            </button>
            <button
              type="button"
              onClick={() => onSetToolMode('razor')}
              title="Razor Blade Cut tool (C) — click anywhere on a clip to slice"
              className={`px-2.5 py-1 text-[11px] font-medium rounded-sm flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                toolMode === 'razor'
                  ? 'bg-amber-500 text-[#0B0D11] font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Razor Cut</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onSplitAtPlayhead}
            title="Split clip at playhead (S)"
            className="px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/8 rounded flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            <span>Split at Playhead</span>
          </button>

          <button
            type="button"
            onClick={onDuplicateSelected}
            disabled={!selectedClipId}
            title="Duplicate selected clip (D)"
            aria-label="Duplicate selected clip"
            className="p-1.5 rounded text-slate-300 hover:text-slate-100 hover:bg-white/6 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onDeleteSelected}
            disabled={!selectedClipId}
            title="Delete selected clip (Delete)"
            aria-label="Delete selected clip"
            className="p-1.5 rounded text-slate-300 hover:text-rose-400 hover:bg-white/6 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-white/10 mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl/Cmd+Z)"
            aria-label="Undo"
            className="p-1.5 rounded text-slate-300 hover:text-slate-100 hover:bg-white/6 disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            aria-label="Redo"
            className="p-1.5 rounded text-slate-300 hover:text-slate-100 hover:bg-white/6 disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleSnap}
            title="Toggle magnetic clip snapping (N)"
            className={`px-2 py-1 text-[11px] font-medium rounded flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              snapEnabled
                ? 'bg-[#212736] text-amber-400 border border-amber-500/35'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPixelsPerSecond((p) => Math.max(20, p - 14))}
              aria-label="Zoom out timeline"
              className="p-1 text-slate-400 hover:text-slate-100 rounded"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={20}
              max={160}
              value={pixelsPerSecond}
              onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
              aria-label="Timeline zoom scale"
              className="studio-slider w-24"
            />
            <button
              type="button"
              onClick={() => setPixelsPerSecond((p) => Math.min(160, p + 14))}
              aria-label="Zoom in timeline"
              className="p-1 text-slate-400 hover:text-slate-100 rounded"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitTimelineToView}
              title="Fit sequence to view"
              aria-label="Fit sequence to view"
              className="p-1 text-slate-400 hover:text-slate-100 rounded ml-0.5"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div
        ref={scrollContainerRef}
        onClick={() => onSelectClip(null)}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropGhost(null);
          }
        }}
        className="flex-1 overflow-auto relative bg-[#0C0F14]"
      >
        <div
          className="relative min-h-full"
          style={{ width: `${HEADER_COL_WIDTH + timelineWidthPx}px` }}
        >
          {/* Sticky Top Time Ruler */}
          <div className="sticky top-0 z-20 flex h-7 bg-[#121620] border-b border-white/10">
            <div
              style={{ width: `${HEADER_COL_WIDTH}px` }}
              className="sticky left-0 z-30 shrink-0 bg-[#121620] border-r border-white/10 px-3 flex items-center text-[11px] font-mono tabular-nums text-slate-500"
            >
              Tracks
            </div>
            <div
              onPointerDown={handleRulerPointerDown}
              className="relative flex-1 cursor-ew-resize"
            >
              {rulerTicks.map((sec) => {
                const left = sec * pixelsPerSecond;
                return (
                  <div
                    key={sec}
                    style={{ left: `${left}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/12 pl-1.5 flex items-center pointer-events-none"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-slate-500">
                      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Track Lanes */}
          <div className="relative">
            {tracks.map((track) => {
              const trackClips = clips.filter((c) => c.trackId === track.id);
              const isDropTarget = dropGhost?.trackId === track.id;

              return (
                <div
                  key={track.id}
                  style={{ height: `${TRACK_HEIGHT}px` }}
                  className="flex border-b border-white/6"
                >
                  {/* Sticky Left Track Controls */}
                  <div
                    style={{ width: `${HEADER_COL_WIDTH}px` }}
                    className="sticky left-0 z-10 shrink-0 bg-[#12151D] border-r border-white/10 px-3 flex items-center justify-between gap-1"
                  >
                    <span className="text-[11px] font-medium text-slate-300 truncate">
                      {track.label}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {track.category !== 'audio' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleTrackHide(track.id);
                          }}
                          title={track.hidden ? 'Show track' : 'Hide track'}
                          aria-label={track.hidden ? `Show ${track.label}` : `Hide ${track.label}`}
                          className={`p-1 rounded transition-colors ${
                            track.hidden ? 'text-rose-400 bg-rose-500/10' : 'text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          {track.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {track.category !== 'text' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleTrackMute(track.id);
                          }}
                          title={track.muted ? 'Unmute track' : 'Mute track'}
                          aria-label={track.muted ? `Unmute ${track.label}` : `Mute ${track.label}`}
                          className={`p-1 rounded transition-colors ${
                            track.muted ? 'text-rose-400 bg-rose-500/10' : 'text-slate-500 hover:text-slate-200'
                          }`}
                        >
                          {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Clip Lane */}
                  <div
                    data-track-lane={track.id}
                    onDragOver={(e) => handleTrackDragOver(e, track.id)}
                    onDrop={(e) => handleTrackDrop(e, track.id)}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) {
                        onSelectClip(null);
                      }
                    }}
                    className={`relative flex-1 transition-colors ${
                      isDropTarget ? 'bg-amber-500/8' : 'bg-[#0C0F14]'
                    }`}
                  >
                    {/* Subtle vertical beat grid lines */}
                    {rulerTicks.map((sec) => (
                      <div
                        key={sec}
                        style={{ left: `${sec * pixelsPerSecond}px` }}
                        className="absolute top-0 bottom-0 border-l border-white/[0.03] pointer-events-none"
                      />
                    ))}

                    {/* Drop Ghost Preview */}
                    {isDropTarget && dropGhost && (
                      <div
                        style={{
                          left: `${dropGhost.time * pixelsPerSecond}px`,
                          width: `${Math.max(48, 4 * pixelsPerSecond)}px`,
                        }}
                        className="absolute top-1.5 bottom-1.5 rounded border border-dashed border-amber-400 bg-amber-500/18 pointer-events-none z-10 flex items-center px-2"
                      >
                        <span className="text-[10px] font-mono text-amber-200">
                          Drop at {dropGhost.time.toFixed(1)}s
                        </span>
                      </div>
                    )}

                    {/* Rendered Clips */}
                    {trackClips.map((clip) => {
                      const leftPx = clip.start * pixelsPerSecond;
                      const widthPx = Math.max(22, clip.duration * pixelsPerSecond);
                      const isSelected = clip.id === selectedClipId;
                      const asset = clip.assetId ? assetsMap.get(clip.assetId) : undefined;
                      const fxActive = hasEffectApplied(clip);

                      const clipSurface =
                        clip.kind === 'audio'
                          ? 'bg-[#122629] border-teal-500/35'
                          : clip.kind === 'text'
                            ? 'bg-[#221E33] border-violet-400/35'
                            : clip.trackId === 'V2'
                              ? 'bg-[#1B2638] border-sky-400/40'
                              : 'bg-[#182334] border-sky-500/35';

                      return (
                        <div
                          key={clip.id}
                          style={{
                            left: `${leftPx}px`,
                            width: `${widthPx}px`,
                          }}
                          onPointerDown={(e) => beginClipDrag(e, clip, 'move')}
                          onPointerMove={(e) => {
                            if (toolMode === 'razor') {
                              setRazorHover({ clipId: clip.id, time: clientXToTime(e.clientX) });
                            }
                          }}
                          onPointerLeave={() => {
                            if (razorHover?.clipId === clip.id) setRazorHover(null);
                          }}
                          className={`group absolute top-1.5 bottom-1.5 rounded-[5px] border overflow-hidden transition-shadow ${clipSurface} ${
                            isSelected ? 'ring-2 ring-amber-400 border-amber-400 z-10' : 'hover:border-white/30'
                          } ${toolMode === 'razor' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'} ${
                            track.hidden || track.muted ? 'opacity-45' : ''
                          }`}
                        >
                          {/* Filmstrip background preview for visual clips */}
                          {asset?.thumbnailUrl && (
                            <div
                              className="absolute inset-0 opacity-30 bg-repeat-x bg-center pointer-events-none"
                              style={{
                                backgroundImage: `url(${asset.thumbnailUrl})`,
                                backgroundSize: 'auto 100%',
                              }}
                            />
                          )}

                          {/* Audio Waveform Visualization */}
                          {clip.kind === 'audio' && asset?.waveform && (
                            <div className="absolute inset-x-1 bottom-1 top-5 flex items-end gap-[2px] opacity-65 pointer-events-none">
                              {asset.waveform.slice(0, Math.max(12, Math.floor(widthPx / 4))).map((amp, idx) => (
                                <div
                                  key={idx}
                                  className="flex-1 bg-teal-300/80 rounded-t-[1px]"
                                  style={{ height: `${Math.round(amp * 100)}%` }}
                                />
                              ))}
                            </div>
                          )}

                          {/* Clip label & unboxed duration/FX metadata */}
                          <div className="relative z-10 h-full px-2 py-1 flex flex-col justify-between pointer-events-none">
                            <div className="flex items-center justify-between gap-1.5 min-w-0">
                              <span className="text-[11px] font-medium text-slate-100 truncate drop-shadow-sm">
                                {clip.kind === 'text' && clip.textStyle?.content
                                  ? clip.textStyle.content
                                  : clip.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-slate-300/85 truncate">
                              <span>{formatShortDuration(clip.duration)}</span>
                              {fxActive && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-300">FX</span>
                                </>
                              )}
                              {clip.speed !== 1 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{clip.speed.toFixed(1)}x</span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Razor Cut Live Guide Line */}
                          {toolMode === 'razor' && razorHover?.clipId === clip.id && (
                            <div
                              style={{ left: `${(razorHover.time - clip.start) * pixelsPerSecond}px` }}
                              className="absolute top-0 bottom-0 w-[2px] bg-amber-400 pointer-events-none z-20"
                            />
                          )}

                          {/* Left & Right Non-Destructive Trim Handles */}
                          {toolMode === 'select' && (
                            <>
                              <div
                                onPointerDown={(e) => beginClipDrag(e, clip, 'trim-left')}
                                title="Drag to trim start"
                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/50 z-20 transition-colors"
                              />
                              <div
                                onPointerDown={(e) => beginClipDrag(e, clip, 'trim-right')}
                                title="Drag to trim end"
                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/50 z-20 transition-colors"
                              />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Magnetic Snap Guide Line */}
            {snapGuideTime !== null && (
              <div
                style={{ left: `${HEADER_COL_WIDTH + snapGuideTime * pixelsPerSecond}px` }}
                className="absolute top-0 bottom-0 w-px bg-sky-400/90 pointer-events-none z-30"
              />
            )}
          </div>

          {/* Global Amber Playhead Needle */}
          <div
            style={{ left: `${HEADER_COL_WIDTH + currentTime * pixelsPerSecond}px` }}
            className="absolute top-0 bottom-0 z-30 pointer-events-none"
          >
            <div className="w-3 h-3 -ml-[6px] bg-amber-500 rotate-45 -mt-1.5 rounded-[1px]" />
            <div className="w-[1.5px] h-full bg-amber-500 -ml-[0.75px]" />
          </div>
        </div>
      </div>
    </section>
  );
}
