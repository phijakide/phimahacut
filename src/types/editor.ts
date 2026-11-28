export type MediaKind = 'video' | 'motion' | 'image' | 'audio';

export type CloudFolder = 'Dailies' | 'B-Roll' | 'Audio' | 'Exports';

export interface CloudAsset {
  id: string;
  name: string;
  kind: MediaKind;
  folder: CloudFolder;
  url: string;
  thumbnailUrl?: string;
  mimeType: string;
  sizeBytes: number;
  duration: number;
  width?: number;
  height?: number;
  createdAt: string;
  isSample?: boolean;
  motionPreset?: 'pan-right' | 'zoom-in' | 'pan-left' | 'zoom-out' | 'drift-up';
  audioSynthPreset?: 'midnight-pad' | 'analog-pulse';
  waveform?: number[];
}

export type TrackId = 'T1' | 'V2' | 'V1' | 'A1';

export type TrackCategory = 'text' | 'video' | 'audio';

export interface TrackConfig {
  id: TrackId;
  label: string;
  category: TrackCategory;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
}

export type TransitionType = 'cut' | 'dissolve' | 'dip-black' | 'slide-left' | 'zoom-punch';

export type BlendMode = 'source-over' | 'screen' | 'multiply' | 'overlay' | 'lighten';

export interface ClipEffects {
  lookPreset: string;
  exposure: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  temperature: number; // -100 (cool) to 100 (warm)
  hue: number; // -180 to 180
  fade: number; // 0 to 100 (matte lift)
  vignette: number; // 0 to 100
  grain: number; // 0 to 100
  chromatic: number; // 0 to 100
  glitch: number; // 0 to 100
  vhs: number; // 0 to 100
  blur: number; // 0 to 20
  pixelate: number; // 0 to 100
  halation: number; // 0 to 100
}

export interface ClipTransform {
  scale: number; // 0.2 to 3.0
  x: number; // -50 to 50 (% of canvas)
  y: number; // -50 to 50 (% of canvas)
  rotation: number; // -180 to 180 deg
  opacity: number; // 0 to 100
  flipX: boolean;
  flipY: boolean;
  blendMode: BlendMode;
}

export interface ClipTextStyle {
  content: string;
  subtitle?: string;
  fontFamily: 'Plus Jakarta Sans' | 'DM Sans' | 'JetBrains Mono';
  fontSize: number; // px relative to 720p height
  color: string;
  backdrop: 'none' | 'minimal-bar' | 'lower-third' | 'cinematic-box';
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
}

export interface TimelineClip {
  id: string;
  assetId?: string;
  name: string;
  trackId: TrackId;
  kind: MediaKind | 'text';
  start: number; // seconds on timeline
  duration: number; // seconds on timeline
  sourceStart: number; // seconds into source media
  sourceDuration: number; // total source duration
  speed: number; // 0.25 to 4
  volume: number; // 0 to 150 (%)
  transitionIn: TransitionType;
  transitionOut: TransitionType;
  transitionDuration: number; // seconds (0.15 to 2.0)
  effects: ClipEffects;
  transform: ClipTransform;
  textStyle?: ClipTextStyle;
}

export type AspectRatio = '16:9' | '9:16' | '1:1';

export type ToolMode = 'select' | 'razor';

export type LeftPanelTab = 'vault' | 'titles' | 'projects';

export type InspectorTab = 'effects' | 'color' | 'transform' | 'timing';

export interface EditorProject {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  fps: number;
  clips: TimelineClip[];
  tracks: TrackConfig[];
  updatedAt: string;
}

export interface LookPreset {
  id: string;
  name: string;
  swatch: string;
  effects: Partial<ClipEffects>;
}
