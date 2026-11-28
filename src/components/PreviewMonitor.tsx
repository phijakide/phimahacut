import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  EyeOff,
  Grid,
  Pause,
  Play,
  Repeat,
  Save,
  SkipBack,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AspectRatio } from '../types/editor';
import { formatTimecode } from '../utils/format';

interface PreviewMonitorProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onQuickSaveProject: () => void;
  isSavingProject: boolean;
  currentTime: number;
  totalDuration: number;
  fps: number;
  isPlaying: boolean;
  isLooping: boolean;
  aspectRatio: AspectRatio;
  bypassEffects: boolean;
  splitCompare: boolean;
  splitPosition: number;
  showSafeGuides: boolean;
  masterMuted: boolean;
  masterVolume: number;
  onTogglePlay: () => void;
  onJumpStart: () => void;
  onStepFrame: (delta: number) => void;
  onToggleLoop: () => void;
  onChangeAspectRatio: (ratio: AspectRatio) => void;
  onToggleBypassEffects: () => void;
  onToggleSplitCompare: () => void;
  onChangeSplitPosition: (pos: number) => void;
  onToggleSafeGuides: () => void;
  onToggleMute: () => void;
  onChangeMasterVolume: (vol: number) => void;
}

export function PreviewMonitor({
  canvasRef,
  projectName,
  onProjectNameChange,
  onQuickSaveProject,
  isSavingProject,
  currentTime,
  totalDuration,
  fps,
  isPlaying,
  isLooping,
  aspectRatio,
  bypassEffects,
  splitCompare,
  splitPosition,
  showSafeGuides,
  masterMuted,
  masterVolume,
  onTogglePlay,
  onJumpStart,
  onStepFrame,
  onToggleLoop,
  onChangeAspectRatio,
  onToggleBypassEffects,
  onToggleSplitCompare,
  onChangeSplitPosition,
  onToggleSafeGuides,
  onToggleMute,
  onChangeMasterVolume,
}: PreviewMonitorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);

  useEffect(() => {
    if (!draggingSplit) return;
    const handleMove = (e: PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (e.clientX - rect.left) / rect.width;
      onChangeSplitPosition(Math.max(0.05, Math.min(0.95, ratio)));
    };
    const handleUp = () => setDraggingSplit(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingSplit, canvasRef, onChangeSplitPosition]);

  const aspectClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16] h-full max-w-full'
      : aspectRatio === '1:1'
        ? 'aspect-square h-full max-w-full'
        : 'aspect-video w-full max-h-full';

  return (
    <section className="flex-1 min-w-0 bg-[#0B0D11] flex flex-col min-h-0 select-none">
      {/* Monitor Toolbar */}
      <div className="h-10 shrink-0 px-4 border-b border-white/8 bg-[#10131A] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <input
            type="text"
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            aria-label="Project title"
            className="bg-transparent text-[13px] font-medium text-slate-100 hover:bg-white/5 focus:bg-[#0B0D11] px-2 py-1 rounded border border-transparent focus:border-amber-500/50 truncate max-w-[200px]"
          />
          <button
            type="button"
            onClick={onQuickSaveProject}
            disabled={isSavingProject}
            title="Save sequence to Cloud Vault"
            className="px-2 py-1 text-[11px] font-medium text-slate-400 hover:text-slate-100 hover:bg-white/6 rounded flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3 h-3" />
            <span>{isSavingProject ? 'Saving...' : 'Save Cloud'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Aspect Ratio Segmented Control */}
          <div
            role="group"
            aria-label="Canvas aspect ratio"
            className="flex items-center p-0.5 rounded bg-[#0A0C10] border border-white/8"
          >
            {(['16:9', '9:16', '1:1'] as AspectRatio[]).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => onChangeAspectRatio(ratio)}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded-sm transition-colors whitespace-nowrap ${
                  aspectRatio === ratio
                    ? 'bg-[#212736] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ratio}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleSplitCompare}
            title="Compare Original vs Live FX"
            className={`px-2 py-1 text-[11px] font-medium rounded flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              splitCompare
                ? 'bg-amber-500/18 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/6 border border-transparent'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Compare FX</span>
          </button>

          <button
            type="button"
            onClick={onToggleBypassEffects}
            title="Bypass all real-time effects"
            className={`px-2 py-1 text-[11px] font-medium rounded flex items-center gap-1 transition-colors whitespace-nowrap ${
              bypassEffects
                ? 'bg-rose-500/18 text-rose-300 border border-rose-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/6 border border-transparent'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Bypass</span>
          </button>

          <button
            type="button"
            onClick={onToggleSafeGuides}
            title="Toggle broadcast safe area guides"
            aria-label="Toggle broadcast safe area guides"
            className={`p-1.5 rounded transition-colors ${
              showSafeGuides
                ? 'bg-[#222836] text-amber-400'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/6'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Compositor Stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden bg-[#080A0D]"
      >
        <div className={`relative flex items-center justify-center ${aspectClass}`}>
          <canvas
            ref={canvasRef}
            onClick={splitCompare ? undefined : onTogglePlay}
            className="w-full h-full object-contain bg-black rounded-sm shadow-[0_18px_48px_rgba(0,0,0,0.65)] ring-1 ring-white/10 cursor-pointer"
          />

          {/* Interactive Split-Compare Handle */}
          {splitCompare && !bypassEffects && (
            <div
              role="slider"
              tabIndex={0}
              aria-label="Effect comparison divider"
              aria-valuemin={5}
              aria-valuemax={95}
              aria-valuenow={Math.round(splitPosition * 100)}
              onPointerDown={(e) => {
                e.stopPropagation();
                setDraggingSplit(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') onChangeSplitPosition(Math.max(0.05, splitPosition - 0.05));
                if (e.key === 'ArrowRight') onChangeSplitPosition(Math.min(0.95, splitPosition + 0.05));
              }}
              style={{ left: `${splitPosition * 100}%` }}
              className="absolute inset-y-0 -translate-x-1/2 w-5 cursor-ew-resize flex items-center justify-center z-10"
            >
              <div className="w-6 h-6 rounded-full bg-amber-500 text-[#0B0D11] shadow-md flex items-center justify-center">
                <Columns2 className="w-3.5 h-3.5" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Precision Transport Bar */}
      <div className="h-12 shrink-0 px-5 border-t border-white/8 bg-[#10131A] flex items-center justify-between gap-4">
        {/* Monospace Timecode Readout */}
        <div className="flex items-center gap-2 font-mono tabular-nums text-[12px] min-w-[165px]">
          <span className="text-amber-400 font-medium">{formatTimecode(currentTime, fps)}</span>
          <span className="text-slate-600">/</span>
          <span className="text-slate-400">{formatTimecode(totalDuration, fps)}</span>
        </div>

        {/* Center Transport Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onJumpStart}
            title="Jump to start (Home)"
            aria-label="Jump to start"
            className="p-2 rounded text-slate-400 hover:text-slate-100 hover:bg-white/6 transition-colors"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            title="Previous frame (Left Arrow)"
            aria-label="Previous frame"
            className="p-2 rounded text-slate-400 hover:text-slate-100 hover:bg-white/6 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-white text-[#0B0D11] flex items-center justify-center transition-transform active:scale-95 mx-1"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            title="Next frame (Right Arrow)"
            aria-label="Next frame"
            className="p-2 rounded text-slate-400 hover:text-slate-100 hover:bg-white/6 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleLoop}
            title="Toggle loop playback"
            aria-label="Toggle loop playback"
            className={`p-2 rounded transition-colors ${
              isLooping
                ? 'text-amber-400 bg-amber-500/12'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/6'
            }`}
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>

        {/* Audio Master Controls */}
        <div className="flex items-center gap-2.5 min-w-[140px] justify-end">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={masterMuted ? 'Unmute audio' : 'Mute audio'}
            className="p-1.5 rounded text-slate-400 hover:text-slate-100 transition-colors"
          >
            {masterMuted || masterVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={masterMuted ? 0 : Math.round(masterVolume * 100)}
            onChange={(e) => onChangeMasterVolume(Number(e.target.value) / 100)}
            aria-label="Master volume"
            className="studio-slider w-20"
          />
        </div>
      </div>
    </section>
  );
}
