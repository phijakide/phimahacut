import { FlipHorizontal2, FlipVertical2, RotateCcw, Sliders } from 'lucide-react';
import type {
  BlendMode,
  ClipEffects,
  ClipTextStyle,
  ClipTransform,
  InspectorTab,
  TimelineClip,
  TransitionType,
} from '../types/editor';
import { DEFAULT_EFFECTS, DEFAULT_TRANSFORM, LOOK_PRESETS } from '../data/presets';

interface EffectsInspectorProps {
  selectedClip: TimelineClip | null;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onUpdateClip: (clipId: string, updater: (clip: TimelineClip) => TimelineClip) => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
  onReset: () => void;
}

function SliderRow({ label, value, min, max, step = 1, unit = '', onChange, onReset }: SliderRowProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-slate-300">{label}</span>
        <button
          type="button"
          onClick={onReset}
          title="Click to reset value"
          className="font-mono tabular-nums text-[11px] text-slate-400 hover:text-amber-400 transition-colors"
        >
          {step < 1 ? value.toFixed(2) : Math.round(value)}
          {unit}
        </button>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider"
      />
    </div>
  );
}

const TRANSITION_OPTIONS: { value: TransitionType; label: string }[] = [
  { value: 'cut', label: 'Hard Cut' },
  { value: 'dissolve', label: 'Cross Dissolve' },
  { value: 'dip-black', label: 'Dip to Black' },
  { value: 'slide-left', label: 'Slide Whip' },
  { value: 'zoom-punch', label: 'Zoom Punch' },
];

const BLEND_OPTIONS: { value: BlendMode; label: string }[] = [
  { value: 'source-over', label: 'Normal' },
  { value: 'screen', label: 'Screen' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'lighten', label: 'Lighten' },
];

export function EffectsInspector({
  selectedClip,
  activeTab,
  onChangeTab,
  onUpdateClip,
}: EffectsInspectorProps) {
  if (!selectedClip) {
    return (
      <aside className="w-[300px] shrink-0 bg-[#12151C] border-l border-white/8 flex flex-col items-center justify-center p-6 text-center select-none">
        <Sliders className="w-7 h-7 text-slate-600 mb-3" />
        <h3
          className="text-[13px] font-semibold text-slate-200"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Real-Time Effects Inspector
        </h3>
        <p className="text-[12px] text-slate-400 mt-1.5 leading-relaxed">
          Select any video, title, or audio clip on the timeline to adjust live effects, color grading,
          transforms, and transitions.
        </p>
      </aside>
    );
  }

  const updateEffects = (patch: Partial<ClipEffects>) => {
    onUpdateClip(selectedClip.id, (clip) => ({
      ...clip,
      effects: { ...clip.effects, ...patch },
    }));
  };

  const updateTransform = (patch: Partial<ClipTransform>) => {
    onUpdateClip(selectedClip.id, (clip) => ({
      ...clip,
      transform: { ...clip.transform, ...patch },
    }));
  };

  const updateTextStyle = (patch: Partial<ClipTextStyle>) => {
    onUpdateClip(selectedClip.id, (clip) => ({
      ...clip,
      textStyle: clip.textStyle ? { ...clip.textStyle, ...patch } : undefined,
    }));
  };

  const applyLookPreset = (presetId: string) => {
    const preset = LOOK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdateClip(selectedClip.id, (clip) => ({
      ...clip,
      effects: {
        ...DEFAULT_EFFECTS,
        ...preset.effects,
        lookPreset: preset.id,
      },
    }));
  };

  const isText = selectedClip.kind === 'text';
  const isAudio = selectedClip.kind === 'audio';

  const tabs: { id: InspectorTab; label: string }[] = isAudio
    ? [{ id: 'timing', label: 'Audio & Speed' }]
    : isText
      ? [
          { id: 'effects', label: 'Typography' },
          { id: 'transform', label: 'Position' },
          { id: 'timing', label: 'Transitions' },
        ]
      : [
          { id: 'effects', label: 'FX' },
          { id: 'color', label: 'Color' },
          { id: 'transform', label: 'Transform' },
          { id: 'timing', label: 'Cut & Mix' },
        ];

  const effectiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : tabs[0].id;

  return (
    <aside className="w-[300px] shrink-0 bg-[#12151C] border-l border-white/8 flex flex-col min-h-0 select-none">
      {/* Clip Header */}
      <div className="px-4 py-3 border-b border-white/8">
        <div className="flex items-center justify-between gap-2">
          <h2
            className="text-[13px] font-semibold text-slate-100 truncate"
            style={{ fontFamily: 'var(--font-display)' }}
            title={selectedClip.name}
          >
            {selectedClip.name}
          </h2>
          {!isAudio && !isText && (
            <button
              type="button"
              onClick={() =>
                onUpdateClip(selectedClip.id, (clip) => ({
                  ...clip,
                  effects: { ...DEFAULT_EFFECTS },
                  transform: { ...DEFAULT_TRANSFORM },
                }))
              }
              title="Reset all clip effects and transforms"
              className="p-1 text-slate-400 hover:text-amber-400 rounded transition-colors shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5">
          <span>Track {selectedClip.trackId}</span>
          <span aria-hidden="true">·</span>
          <span>{selectedClip.duration.toFixed(2)}s</span>
          <span aria-hidden="true">·</span>
          <span>{selectedClip.speed.toFixed(2)}x</span>
        </div>

        {/* Segmented Inspector Tabs */}
        <div className="mt-3 flex items-center gap-1 p-0.5 rounded-md bg-[#0B0D11] border border-white/8">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex-1 py-1.5 px-2 text-[11px] font-medium rounded-sm whitespace-nowrap transition-colors ${
                effectiveTab === tab.id
                  ? 'bg-[#202634] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inspector Controls Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* TEXT TYPOGRAPHY TAB */}
        {isText && effectiveTab === 'effects' && selectedClip.textStyle && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[12px] text-slate-300 block">Primary Headline</label>
              <input
                type="text"
                value={selectedClip.textStyle.content}
                onChange={(e) => updateTextStyle({ content: e.target.value })}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] text-slate-300 block">Subtitle</label>
              <input
                type="text"
                value={selectedClip.textStyle.subtitle ?? ''}
                onChange={(e) => updateTextStyle({ subtitle: e.target.value })}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <label className="text-[12px] text-slate-300 block">Typeface</label>
                <select
                  value={selectedClip.textStyle.fontFamily}
                  onChange={(e) =>
                    updateTextStyle({
                      fontFamily: e.target.value as ClipTextStyle['fontFamily'],
                    })
                  }
                  className="w-full px-2 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
                >
                  <option value="Plus Jakarta Sans">Jakarta Sans</option>
                  <option value="DM Sans">DM Sans</option>
                  <option value="JetBrains Mono">JetBrains Mono</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[12px] text-slate-300 block">Backdrop</label>
                <select
                  value={selectedClip.textStyle.backdrop}
                  onChange={(e) =>
                    updateTextStyle({
                      backdrop: e.target.value as ClipTextStyle['backdrop'],
                    })
                  }
                  className="w-full px-2 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
                >
                  <option value="lower-third">Lower Third</option>
                  <option value="minimal-bar">Minimal Bar</option>
                  <option value="cinematic-box">Cinema Box</option>
                  <option value="none">Clean Floating</option>
                </select>
              </div>
            </div>

            <SliderRow
              label="Font Size"
              value={selectedClip.textStyle.fontSize}
              min={20}
              max={84}
              unit="px"
              onChange={(v) => updateTextStyle({ fontSize: v })}
              onReset={() => updateTextStyle({ fontSize: 42 })}
            />

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-300">Alignment</span>
              <div className="flex items-center gap-1 p-0.5 bg-[#0B0D11] rounded border border-white/8">
                {(['left', 'center', 'right'] as const).map((align) => (
                  <button
                    key={align}
                    type="button"
                    onClick={() => updateTextStyle({ align })}
                    className={`px-2.5 py-1 text-[11px] capitalize rounded-sm ${
                      selectedClip.textStyle?.align === align
                        ? 'bg-[#222836] text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {align}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-300">Text Color</span>
              <div className="flex items-center gap-1.5">
                {['#F8FAFC', '#F59E0B', '#38BDF8', '#E2E8F0', '#FCA5A5'].map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Set text color ${swatch}`}
                    onClick={() => updateTextStyle({ color: swatch })}
                    style={{ backgroundColor: swatch }}
                    className={`w-5 h-5 rounded-full border ${
                      selectedClip.textStyle?.color === swatch
                        ? 'border-amber-400 scale-110'
                        : 'border-white/20'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* REAL-TIME CREATIVE EFFECTS TAB */}
        {!isText && !isAudio && effectiveTab === 'effects' && (
          <>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[12px] font-medium text-slate-200">Cinema Look Presets</h3>
                <button
                  type="button"
                  onClick={() => applyLookPreset('none')}
                  className="text-[11px] text-slate-400 hover:text-amber-400"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {LOOK_PRESETS.map((preset) => {
                  const active = selectedClip.effects.lookPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyLookPreset(preset.id)}
                      className={`flex items-center gap-2 p-2 rounded-md border text-left transition-colors ${
                        active
                          ? 'bg-[#1D2330] border-amber-500/60 text-slate-100'
                          : 'bg-[#161A23] border-white/6 hover:border-white/16 text-slate-300'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-sm shrink-0 ring-1 ring-white/15"
                        style={{ background: preset.swatch }}
                        aria-hidden="true"
                      />
                      <span className="text-[11px] font-medium truncate">{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-white/8 space-y-3.5">
              <h3 className="text-[12px] font-medium text-slate-200">Real-Time FX Shaders</h3>

              <SliderRow
                label="Vignette"
                value={selectedClip.effects.vignette}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ vignette: v })}
                onReset={() => updateEffects({ vignette: 0 })}
              />
              <SliderRow
                label="35mm Film Grain"
                value={selectedClip.effects.grain}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ grain: v })}
                onReset={() => updateEffects({ grain: 0 })}
              />
              <SliderRow
                label="Halation Bloom"
                value={selectedClip.effects.halation}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ halation: v })}
                onReset={() => updateEffects({ halation: 0 })}
              />
              <SliderRow
                label="Chromatic Split"
                value={selectedClip.effects.chromatic}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ chromatic: v })}
                onReset={() => updateEffects({ chromatic: 0 })}
              />
              <SliderRow
                label="Glitch Tear"
                value={selectedClip.effects.glitch}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ glitch: v })}
                onReset={() => updateEffects({ glitch: 0 })}
              />
              <SliderRow
                label="VHS Scanlines"
                value={selectedClip.effects.vhs}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ vhs: v })}
                onReset={() => updateEffects({ vhs: 0 })}
              />
              <SliderRow
                label="Gaussian Blur"
                value={selectedClip.effects.blur}
                min={0}
                max={20}
                step={0.5}
                unit="px"
                onChange={(v) => updateEffects({ blur: v })}
                onReset={() => updateEffects({ blur: 0 })}
              />
              <SliderRow
                label="Mosaic Pixelate"
                value={selectedClip.effects.pixelate}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateEffects({ pixelate: v })}
                onReset={() => updateEffects({ pixelate: 0 })}
              />
            </div>
          </>
        )}

        {/* COLOR GRADING TAB */}
        {!isText && !isAudio && effectiveTab === 'color' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-slate-200">Primary Color Wheels</h3>
              <button
                type="button"
                onClick={() =>
                  updateEffects({
                    exposure: 0,
                    contrast: 0,
                    saturation: 0,
                    temperature: 0,
                    hue: 0,
                    fade: 0,
                  })
                }
                className="text-[11px] text-slate-400 hover:text-amber-400"
              >
                Reset Grade
              </button>
            </div>

            <SliderRow
              label="Exposure"
              value={selectedClip.effects.exposure}
              min={-80}
              max={80}
              onChange={(v) => updateEffects({ exposure: v })}
              onReset={() => updateEffects({ exposure: 0 })}
            />
            <SliderRow
              label="Contrast"
              value={selectedClip.effects.contrast}
              min={-80}
              max={100}
              onChange={(v) => updateEffects({ contrast: v })}
              onReset={() => updateEffects({ contrast: 0 })}
            />
            <SliderRow
              label="Saturation"
              value={selectedClip.effects.saturation}
              min={-100}
              max={100}
              onChange={(v) => updateEffects({ saturation: v })}
              onReset={() => updateEffects({ saturation: 0 })}
            />
            <SliderRow
              label="Temperature"
              value={selectedClip.effects.temperature}
              min={-100}
              max={100}
              onChange={(v) => updateEffects({ temperature: v })}
              onReset={() => updateEffects({ temperature: 0 })}
            />
            <SliderRow
              label="Hue Shift"
              value={selectedClip.effects.hue}
              min={-180}
              max={180}
              unit="°"
              onChange={(v) => updateEffects({ hue: v })}
              onReset={() => updateEffects({ hue: 0 })}
            />
            <SliderRow
              label="Matte Fade"
              value={selectedClip.effects.fade}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateEffects({ fade: v })}
              onReset={() => updateEffects({ fade: 0 })}
            />
          </div>
        )}

        {/* TRANSFORM TAB */}
        {!isAudio && effectiveTab === 'transform' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-slate-200">Geometry &amp; Compositing</h3>
              <button
                type="button"
                onClick={() => updateTransform({ ...DEFAULT_TRANSFORM })}
                className="text-[11px] text-slate-400 hover:text-amber-400"
              >
                Reset
              </button>
            </div>

            <SliderRow
              label="Scale"
              value={Math.round(selectedClip.transform.scale * 100)}
              min={20}
              max={250}
              unit="%"
              onChange={(v) => updateTransform({ scale: v / 100 })}
              onReset={() => updateTransform({ scale: 1 })}
            />
            <SliderRow
              label="Position X"
              value={selectedClip.transform.x}
              min={-50}
              max={50}
              unit="%"
              onChange={(v) => updateTransform({ x: v })}
              onReset={() => updateTransform({ x: 0 })}
            />
            <SliderRow
              label="Position Y"
              value={selectedClip.transform.y}
              min={-50}
              max={50}
              unit="%"
              onChange={(v) => updateTransform({ y: v })}
              onReset={() => updateTransform({ y: 0 })}
            />
            <SliderRow
              label="Rotation"
              value={selectedClip.transform.rotation}
              min={-180}
              max={180}
              unit="°"
              onChange={(v) => updateTransform({ rotation: v })}
              onReset={() => updateTransform({ rotation: 0 })}
            />
            <SliderRow
              label="Opacity"
              value={selectedClip.transform.opacity}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateTransform({ opacity: v })}
              onReset={() => updateTransform({ opacity: 100 })}
            />

            {!isText && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[12px] text-slate-300 block">Blend Mode</label>
                  <select
                    value={selectedClip.transform.blendMode}
                    onChange={(e) => updateTransform({ blendMode: e.target.value as BlendMode })}
                    className="w-full px-2.5 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
                  >
                    {BLEND_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => updateTransform({ flipX: !selectedClip.transform.flipX })}
                    className={`flex-1 py-1.5 px-2.5 rounded text-[12px] border flex items-center justify-center gap-1.5 transition-colors ${
                      selectedClip.transform.flipX
                        ? 'bg-amber-500/16 border-amber-500/50 text-amber-300'
                        : 'bg-[#171B24] border-white/8 text-slate-300 hover:bg-[#1E2430]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Flip H
                  </button>
                  <button
                    type="button"
                    onClick={() => updateTransform({ flipY: !selectedClip.transform.flipY })}
                    className={`flex-1 py-1.5 px-2.5 rounded text-[12px] border flex items-center justify-center gap-1.5 transition-colors ${
                      selectedClip.transform.flipY
                        ? 'bg-amber-500/16 border-amber-500/50 text-amber-300'
                        : 'bg-[#171B24] border-white/8 text-slate-300 hover:bg-[#1E2430]'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    Flip V
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* TIMING, TRANSITIONS & AUDIO TAB */}
        {effectiveTab === 'timing' && (
          <div className="space-y-4">
            <h3 className="text-[12px] font-medium text-slate-200">Transitions &amp; Retiming</h3>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <label className="text-[12px] text-slate-300 block">Intro</label>
                <select
                  value={selectedClip.transitionIn}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, (c) => ({
                      ...c,
                      transitionIn: e.target.value as TransitionType,
                    }))
                  }
                  className="w-full px-2 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
                >
                  {TRANSITION_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[12px] text-slate-300 block">Outro</label>
                <select
                  value={selectedClip.transitionOut}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, (c) => ({
                      ...c,
                      transitionOut: e.target.value as TransitionType,
                    }))
                  }
                  className="w-full px-2 py-1.5 text-[12px] bg-[#0B0D11] border border-white/10 rounded text-slate-100"
                >
                  {TRANSITION_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <SliderRow
              label="Transition Duration"
              value={selectedClip.transitionDuration}
              min={0.15}
              max={2.0}
              step={0.05}
              unit="s"
              onChange={(v) =>
                onUpdateClip(selectedClip.id, (c) => ({ ...c, transitionDuration: v }))
              }
              onReset={() =>
                onUpdateClip(selectedClip.id, (c) => ({ ...c, transitionDuration: 0.5 }))
              }
            />

            {!isText && (
              <SliderRow
                label="Playback Speed"
                value={selectedClip.speed}
                min={0.25}
                max={3.0}
                step={0.05}
                unit="x"
                onChange={(v) => onUpdateClip(selectedClip.id, (c) => ({ ...c, speed: v }))}
                onReset={() => onUpdateClip(selectedClip.id, (c) => ({ ...c, speed: 1 }))}
              />
            )}

            {(isAudio || selectedClip.kind === 'video') && (
              <SliderRow
                label="Clip Volume"
                value={selectedClip.volume}
                min={0}
                max={150}
                unit="%"
                onChange={(v) => onUpdateClip(selectedClip.id, (c) => ({ ...c, volume: v }))}
                onReset={() => onUpdateClip(selectedClip.id, (c) => ({ ...c, volume: 100 }))}
              />
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
