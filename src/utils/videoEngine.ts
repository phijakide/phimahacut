import type { AspectRatio, ClipEffects, CloudAsset, TimelineClip, TrackConfig } from '../types/editor';

export interface RenderOptions {
  currentTime: number;
  isPlaying: boolean;
  clips: TimelineClip[];
  tracks: TrackConfig[];
  assetsMap: Map<string, CloudAsset>;
  aspectRatio: AspectRatio;
  bypassEffects: boolean;
  splitCompare: boolean;
  splitPosition: number; // 0..1
  showSafeGuides: boolean;
  masterMuted?: boolean;
  masterVolume?: number;
}

export function getCanvasDimensions(aspectRatio: AspectRatio, quality: '720p' | '1080p' | '480p' = '720p'): {
  width: number;
  height: number;
} {
  const base = quality === '1080p' ? 1080 : quality === '480p' ? 480 : 720;
  if (aspectRatio === '9:16') {
    const h = Math.round((base * 16) / 9);
    return { width: base % 2 === 0 ? base : base + 1, height: h % 2 === 0 ? h : h + 1 };
  }
  if (aspectRatio === '1:1') {
    return { width: base, height: base };
  }
  const w = Math.round((base * 16) / 9);
  return { width: w % 2 === 0 ? w : w + 1, height: base };
}

/**
 * Real-time multi-track HTML5 Canvas video compositor with live color grading,
 * LUT looks, chromatic aberration, glitch, VHS scanlines, film grain, halation,
 * pixelate, vignette, transitions, and split-screen FX comparison.
 */
export class VideoCompositorEngine {
  private imageCache = new Map<string, HTMLImageElement>();
  private videoCache = new Map<string, HTMLVideoElement>();
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private fxCanvas: HTMLCanvasElement;
  private fxCtx: CanvasRenderingContext2D;
  private grainCanvas: HTMLCanvasElement;
  private grainCtx: CanvasRenderingContext2D;
  private lastGrainFrame = -1;

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.offCtx = this.offscreen.getContext('2d', { willReadFrequently: false })!;
    this.fxCanvas = document.createElement('canvas');
    this.fxCtx = this.fxCanvas.getContext('2d', { willReadFrequently: false })!;
    this.grainCanvas = document.createElement('canvas');
    this.grainCanvas.width = 160;
    this.grainCanvas.height = 90;
    this.grainCtx = this.grainCanvas.getContext('2d')!;
  }

  private getImage(asset: CloudAsset): HTMLImageElement | null {
    let img = this.imageCache.get(asset.id);
    if (!img) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = asset.url;
      this.imageCache.set(asset.id, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private getVideo(asset: CloudAsset): HTMLVideoElement {
    let video = this.videoCache.get(asset.id);
    if (!video) {
      video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.src = asset.url;
      video.playsInline = true;
      video.preload = 'auto';
      video.muted = true;
      this.videoCache.set(asset.id, video);
    }
    return video;
  }

  public pauseAllVideos(): void {
    for (const v of this.videoCache.values()) {
      if (!v.paused) v.pause();
    }
  }

  public syncMediaForTime(
    currentTime: number,
    isPlaying: boolean,
    clips: TimelineClip[],
    tracks: TrackConfig[],
    assetsMap: Map<string, CloudAsset>,
    masterMuted: boolean,
    masterVolume: number,
  ): void {
    const activeVideoAssetIds = new Set<string>();

    for (const clip of clips) {
      if (clip.kind !== 'video' || !clip.assetId) continue;
      const track = tracks.find((t) => t.id === clip.trackId);
      if (track?.hidden) continue;

      if (currentTime >= clip.start && currentTime < clip.start + clip.duration) {
        const asset = assetsMap.get(clip.assetId);
        if (!asset) continue;
        activeVideoAssetIds.add(asset.id);
        const video = this.getVideo(asset);
        const targetTime = Math.max(
          0,
          Math.min(
            (video.duration && Number.isFinite(video.duration) ? video.duration - 0.04 : clip.sourceDuration),
            clip.sourceStart + (currentTime - clip.start) * clip.speed,
          ),
        );

        video.playbackRate = Math.max(0.25, Math.min(4, clip.speed));
        video.muted = masterMuted || Boolean(track?.muted) || clip.volume <= 0;
        video.volume = Math.max(0, Math.min(1, (clip.volume / 100) * masterVolume));

        if (isPlaying) {
          if (Math.abs(video.currentTime - targetTime) > 0.25 && video.readyState >= 1) {
            try {
              video.currentTime = targetTime;
            } catch {
              // ignore seek while loading
            }
          }
          if (video.paused && video.readyState >= 2) {
            void video.play().catch(() => {});
          }
        } else {
          if (!video.paused) video.pause();
          if (Math.abs(video.currentTime - targetTime) > 0.03 && video.readyState >= 1) {
            try {
              video.currentTime = targetTime;
            } catch {
              // ignore
            }
          }
        }
      }
    }

    for (const [id, video] of this.videoCache.entries()) {
      if (!activeVideoAssetIds.has(id) && !video.paused) {
        video.pause();
      }
    }
  }

  private buildCssFilter(fx: ClipEffects): string {
    const brightness = 1 + fx.exposure / 120;
    const contrast = 1 + fx.contrast / 110;
    const saturate = Math.max(0, 1 + fx.saturation / 100);
    const parts: string[] = [];
    if (Math.abs(fx.exposure) > 0.5) parts.push(`brightness(${brightness.toFixed(3)})`);
    if (Math.abs(fx.contrast) > 0.5) parts.push(`contrast(${contrast.toFixed(3)})`);
    if (Math.abs(fx.saturation) > 0.5) parts.push(`saturate(${saturate.toFixed(3)})`);
    if (Math.abs(fx.hue) > 0.5) parts.push(`hue-rotate(${fx.hue.toFixed(1)}deg)`);
    if (fx.blur > 0.1) parts.push(`blur(${(fx.blur * 0.8).toFixed(1)}px)`);
    return parts.length > 0 ? parts.join(' ') : 'none';
  }

  private updateGrainTexture(frameBucket: number): void {
    if (this.lastGrainFrame === frameBucket) return;
    this.lastGrainFrame = frameBucket;
    const w = this.grainCanvas.width;
    const h = this.grainCanvas.height;
    const imgData = this.grainCtx.createImageData(w, h);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    this.grainCtx.putImageData(imgData, 0, 0);
  }

  private renderScene(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    options: RenderOptions,
    applyFx: boolean,
  ): void {
    const { currentTime, clips, tracks, assetsMap } = options;

    ctx.save();
    ctx.fillStyle = '#06070A';
    ctx.fillRect(0, 0, width, height);

    const trackOrder: ('V1' | 'V2' | 'T1')[] = ['V1', 'V2', 'T1'];

    for (const trackId of trackOrder) {
      const track = tracks.find((t) => t.id === trackId);
      if (track?.hidden) continue;

      const activeClips = clips
        .filter((c) => c.trackId === trackId && currentTime >= c.start && currentTime < c.start + c.duration)
        .sort((a, b) => a.start - b.start);

      for (const clip of activeClips) {
        const localTime = currentTime - clip.start;
        const progress = Math.max(0, Math.min(1, localTime / Math.max(0.05, clip.duration)));
        const transDur = Math.min(clip.transitionDuration, clip.duration * 0.45);

        let transAlpha = 1;
        let transOffsetX = 0;
        let transScale = 1;
        let dipBlackAmount = 0;

        // Intro transition
        if (clip.transitionIn !== 'cut' && localTime < transDur) {
          const p = Math.max(0, Math.min(1, localTime / Math.max(0.05, transDur)));
          const eased = 1 - Math.pow(1 - p, 3);
          if (clip.transitionIn === 'dissolve') transAlpha *= eased;
          if (clip.transitionIn === 'dip-black') dipBlackAmount = Math.max(dipBlackAmount, 1 - eased);
          if (clip.transitionIn === 'slide-left') transOffsetX += (1 - eased) * width * 0.45;
          if (clip.transitionIn === 'zoom-punch') transScale *= 1 + (1 - eased) * 0.22;
        }

        // Outro transition
        if (clip.transitionOut !== 'cut' && clip.duration - localTime < transDur) {
          const p = Math.max(0, Math.min(1, (clip.duration - localTime) / Math.max(0.05, transDur)));
          const eased = 1 - Math.pow(1 - p, 3);
          if (clip.transitionOut === 'dissolve') transAlpha *= eased;
          if (clip.transitionOut === 'dip-black') dipBlackAmount = Math.max(dipBlackAmount, 1 - eased);
          if (clip.transitionOut === 'slide-left') transOffsetX -= (1 - eased) * width * 0.45;
          if (clip.transitionOut === 'zoom-punch') transScale *= 1 + (1 - eased) * 0.16;
        }

        if (clip.kind === 'text') {
          this.renderTextClip(ctx, width, height, clip, transAlpha, transOffsetX);
          continue;
        }

        const asset = clip.assetId ? assetsMap.get(clip.assetId) : undefined;
        if (!asset) continue;

        let sourceEl: HTMLImageElement | HTMLVideoElement | null = null;
        let srcW = width;
        let srcH = height;

        if (clip.kind === 'video') {
          const vid = this.getVideo(asset);
          if (vid.readyState >= 2) {
            sourceEl = vid;
            srcW = vid.videoWidth || width;
            srcH = vid.videoHeight || height;
          }
        } else {
          const img = this.getImage(asset);
          if (img) {
            sourceEl = img;
            srcW = img.naturalWidth;
            srcH = img.naturalHeight;
          }
        }

        if (!sourceEl) continue;

        // Prepare offscreen buffer for clip compositing + per-clip pixel/shader effects
        if (this.offscreen.width !== width || this.offscreen.height !== height) {
          this.offscreen.width = width;
          this.offscreen.height = height;
          this.fxCanvas.width = width;
          this.fxCanvas.height = height;
        }

        const octx = this.offCtx;
        octx.save();
        octx.clearRect(0, 0, width, height);

        // Cover-fit geometry
        const coverScale = Math.max(width / srcW, height / srcH);
        let drawW = srcW * coverScale;
        let drawH = srcH * coverScale;

        // Smooth Ken Burns camera motion for motion dailies (continuous across cuts via sourceStart!)
        let kbScale = 1;
        let kbX = 0;
        let kbY = 0;
        if (asset.kind === 'motion') {
          const mediaProgress = Math.max(
            0,
            Math.min(1, (clip.sourceStart + localTime * clip.speed) / Math.max(1, clip.sourceDuration)),
          );
          const preset = asset.motionPreset ?? 'zoom-in';
          if (preset === 'zoom-in') {
            kbScale = 1.0 + mediaProgress * 0.11;
            kbX = -mediaProgress * width * 0.015;
          } else if (preset === 'zoom-out') {
            kbScale = 1.12 - mediaProgress * 0.1;
            kbY = (mediaProgress - 0.5) * height * 0.02;
          } else if (preset === 'pan-right') {
            kbScale = 1.1;
            kbX = (mediaProgress - 0.5) * width * 0.065;
          } else if (preset === 'pan-left') {
            kbScale = 1.1;
            kbX = (0.5 - mediaProgress) * width * 0.065;
          } else if (preset === 'drift-up') {
            kbScale = 1.09;
            kbY = (0.5 - mediaProgress) * height * 0.05;
          }
        }

        const fx = clip.effects;

        // Apply CSS filter grading on offscreen draw
        octx.filter = applyFx ? this.buildCssFilter(fx) : 'none';

        octx.translate(
          width / 2 + (clip.transform.x / 100) * width + transOffsetX + kbX,
          height / 2 + (clip.transform.y / 100) * height + kbY,
        );
        octx.rotate((clip.transform.rotation * Math.PI) / 180);
        const finalScale = clip.transform.scale * transScale * kbScale;
        octx.scale(
          clip.transform.flipX ? -finalScale : finalScale,
          clip.transform.flipY ? -finalScale : finalScale,
        );

        // Pixelate effect via low-res intermediate draw
        if (applyFx && fx.pixelate > 1) {
          const factor = Math.max(0.03, 1 - (fx.pixelate / 100) * 0.94);
          const pw = Math.max(16, Math.round(width * factor));
          const ph = Math.max(9, Math.round(height * factor));
          this.fxCtx.save();
          this.fxCtx.clearRect(0, 0, pw, ph);
          this.fxCtx.drawImage(sourceEl, 0, 0, pw, ph);
          this.fxCtx.restore();
          octx.imageSmoothingEnabled = false;
          octx.drawImage(this.fxCanvas, 0, 0, pw, ph, -drawW / 2, -drawH / 2, drawW, drawH);
          octx.imageSmoothingEnabled = true;
        } else {
          octx.drawImage(sourceEl, -drawW / 2, -drawH / 2, drawW, drawH);
        }

        // Subtle frame border when scaled down as PiP on V2
        if (clip.trackId === 'V2' && clip.transform.scale < 0.85) {
          octx.filter = 'none';
          octx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
          octx.lineWidth = Math.max(1.5, 2 / finalScale);
          octx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
        }
        octx.restore();

        // Post-pass real-time effects on offscreen buffer
        if (applyFx) {
          this.applyCreativeEffects(octx, width, height, fx, currentTime, progress);
        }

        if (dipBlackAmount > 0.01) {
          octx.save();
          octx.fillStyle = `rgba(0, 0, 0, ${dipBlackAmount.toFixed(3)})`;
          octx.fillRect(0, 0, width, height);
          octx.restore();
        }

        // Composite clip layer onto main canvas
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, (clip.transform.opacity / 100) * transAlpha));
        ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';
        ctx.drawImage(this.offscreen, 0, 0);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private applyCreativeEffects(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    fx: ClipEffects,
    time: number,
    _progress: number,
  ): void {
    // 1. Color Temperature (warm amber / cool slate tint)
    if (Math.abs(fx.temperature) > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      if (fx.temperature > 0) {
        ctx.fillStyle = `rgba(255, 166, 72, ${(fx.temperature / 100) * 0.45})`;
      } else {
        ctx.fillStyle = `rgba(74, 152, 255, ${(Math.abs(fx.temperature) / 100) * 0.48})`;
      }
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // 2. Matte Fade / Lifted Blacks
    if (fx.fade > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighten';
      const lift = Math.round(18 + (fx.fade / 100) * 44);
      ctx.fillStyle = `rgba(${lift}, ${lift + 2}, ${lift + 6}, ${(fx.fade / 100) * 0.65})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // 3. Halation / Highlight Bloom Glow
    if (fx.halation > 1) {
      ctx.save();
      this.fxCtx.clearRect(0, 0, width, height);
      this.fxCtx.drawImage(this.offscreen, 0, 0);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = (fx.halation / 100) * 0.48;
      ctx.filter = `blur(${Math.round(6 + (fx.halation / 100) * 16)}px) saturate(1.4) brightness(1.08)`;
      ctx.drawImage(this.fxCanvas, 0, 0);
      ctx.restore();
    }

    // 4. Chromatic Aberration (RGB Channel Split)
    if (fx.chromatic > 1) {
      const shift = Math.max(1.5, (fx.chromatic / 100) * (width * 0.014));
      this.fxCtx.clearRect(0, 0, width, height);
      this.fxCtx.drawImage(this.offscreen, 0, 0);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(0.55, 0.2 + (fx.chromatic / 100) * 0.35);
      // Warm red/amber shifted left
      ctx.drawImage(this.fxCanvas, -shift, 0);
      // Cool cyan tint shifted right
      ctx.globalAlpha = Math.min(0.4, 0.14 + (fx.chromatic / 100) * 0.25);
      ctx.drawImage(this.fxCanvas, shift, 0);
      ctx.restore();
    }

    // 5. Real-Time Glitch Horizontal Slice Tears
    if (fx.glitch > 1) {
      const intensity = fx.glitch / 100;
      const sliceCount = Math.floor(3 + intensity * 12);
      const tick = Math.floor(time * 18);
      this.fxCtx.clearRect(0, 0, width, height);
      this.fxCtx.drawImage(this.offscreen, 0, 0);

      ctx.save();
      for (let i = 0; i < sliceCount; i++) {
        const hash = Math.sin((tick + 1) * 12.9898 + i * 78.233) * 43758.5453;
        const r = hash - Math.floor(hash);
        const y = Math.floor(r * height);
        const sh = Math.max(4, Math.floor((0.015 + (r * 0.055)) * height));
        const dx = Math.sin(tick * 2.1 + i * 3.7) * width * 0.065 * intensity;
        ctx.drawImage(this.fxCanvas, 0, y, width, sh, dx, y, width, sh);

        if (i % 3 === 0) {
          ctx.fillStyle = i % 2 === 0 ? `rgba(245, 158, 11, ${0.14 * intensity})` : `rgba(56, 189, 248, ${0.14 * intensity})`;
          ctx.fillRect(0, y, width, Math.max(2, sh * 0.35));
        }
      }
      ctx.restore();
    }

    // 6. VHS Scanlines & Tracking Band
    if (fx.vhs > 1) {
      const amt = fx.vhs / 100;
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${0.28 * amt})`;
      const step = Math.max(3, Math.round(height / 180));
      for (let y = 0; y < height; y += step) {
        ctx.fillRect(0, y, width, 1);
      }
      // Traveling analog tracking band
      const bandY = ((time * 90) % (height + 80)) - 40;
      const grad = ctx.createLinearGradient(0, bandY - 24, 0, bandY + 24);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, `rgba(255,255,255,${0.12 * amt})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, bandY - 24, width, 48);
      ctx.restore();
    }

    // 7. Animated 35mm Film Grain
    if (fx.grain > 1) {
      const bucket = Math.floor(time * 24);
      this.updateGrainTexture(bucket);
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = (fx.grain / 100) * 0.38;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.grainCanvas, 0, 0, width, height);
      ctx.restore();
    }

    // 8. Studio Lens Vignette
    if (fx.vignette > 1) {
      const amt = fx.vignette / 100;
      ctx.save();
      const cx = width / 2;
      const cy = height / 2;
      const rInner = Math.min(width, height) * (0.42 - amt * 0.14);
      const rOuter = Math.hypot(cx, cy) * 1.05;
      const grad = ctx.createRadialGradient(cx, cy, Math.max(10, rInner), cx, cy, rOuter);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.65, `rgba(0,0,0,${(amt * 0.25).toFixed(3)})`);
      grad.addColorStop(1, `rgba(0,0,0,${(amt * 0.88).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  private renderTextClip(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    clip: TimelineClip,
    transAlpha: number,
    transOffsetX: number,
  ): void {
    const style = clip.textStyle;
    if (!style || (!style.content.trim() && !style.subtitle?.trim())) return;

    const scaleFactor = height / 720;
    const fontSize = Math.round(style.fontSize * scaleFactor * clip.transform.scale);
    const subSize = Math.round(Math.max(14, style.fontSize * 0.42) * scaleFactor * clip.transform.scale);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (clip.transform.opacity / 100) * transAlpha));

    const padX = width * 0.065;
    const baseY =
      style.backdrop === 'lower-third' || style.backdrop === 'minimal-bar'
        ? height * 0.82
        : height * 0.5;
    const baseX =
      style.align === 'left' ? padX : style.align === 'right' ? width - padX : width / 2;

    const x = baseX + (clip.transform.x / 100) * width + transOffsetX;
    const y = baseY + (clip.transform.y / 100) * height;

    ctx.font = `700 ${fontSize}px "${style.fontFamily}", sans-serif`;
    ctx.textAlign = style.align;
    ctx.textBaseline = 'middle';

    const titleMetrics = ctx.measureText(style.content);
    const titleW = titleMetrics.width;

    // Optional tasteful backdrop plate
    if (style.backdrop === 'lower-third') {
      const boxH = style.subtitle ? fontSize * 1.9 : fontSize * 1.35;
      const boxW = Math.max(titleW + 44 * scaleFactor, 260 * scaleFactor);
      const boxX = style.align === 'left' ? x - 18 * scaleFactor : style.align === 'right' ? x - boxW + 18 * scaleFactor : x - boxW / 2;
      const boxY = y - boxH * 0.46;

      ctx.fillStyle = 'rgba(10, 12, 17, 0.72)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = Math.max(1, 1.2 * scaleFactor);
      ctx.strokeRect(boxX, boxY, boxW, boxH);
    } else if (style.backdrop === 'minimal-bar') {
      const barH = fontSize * 1.5;
      ctx.fillStyle = 'rgba(8, 10, 14, 0.76)';
      ctx.fillRect(0, y - barH / 2, width, barH);
    } else if (style.backdrop === 'cinematic-box') {
      const boxH = style.subtitle ? fontSize * 2.15 : fontSize * 1.5;
      const boxW = Math.max(titleW + 52 * scaleFactor, 280 * scaleFactor);
      const boxX = style.align === 'left' ? x - 22 * scaleFactor : style.align === 'right' ? x - boxW + 22 * scaleFactor : x - boxW / 2;
      const boxY = y - boxH * 0.46;
      ctx.fillStyle = 'rgba(11, 13, 17, 0.85)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
      ctx.strokeRect(boxX, boxY, boxW, boxH);
    }

    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 14 * scaleFactor;
    ctx.shadowOffsetY = 2 * scaleFactor;

    ctx.fillStyle = style.color;
    ctx.fillText(style.content, x, style.subtitle ? y - subSize * 0.45 : y);

    if (style.subtitle) {
      ctx.font = `500 ${subSize}px "DM Sans", sans-serif`;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.84)';
      ctx.fillText(style.subtitle, x, y + fontSize * 0.52);
    }

    ctx.restore();
  }

  public renderFrame(canvas: HTMLCanvasElement, options: RenderOptions): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;

    if (options.splitCompare && !options.bypassEffects) {
      const splitX = Math.round(width * Math.max(0.05, Math.min(0.95, options.splitPosition)));

      // Left half: Original ungraded
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, height);
      ctx.clip();
      this.renderScene(ctx, width, height, options, false);
      ctx.restore();

      // Right half: Graded + Real-Time FX
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, width - splitX, height);
      ctx.clip();
      this.renderScene(ctx, width, height, options, true);
      ctx.restore();

      // Divider line & subtle labels
      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, height);
      ctx.stroke();

      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(11, 13, 17, 0.78)';
      ctx.fillRect(14, 14, 76, 24);
      ctx.fillRect(width - 96, 14, 82, 24);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText('Original', 22, 30);
      ctx.fillStyle = '#F59E0B';
      ctx.fillText('Live FX', width - 86, 30);
      ctx.restore();
    } else {
      this.renderScene(ctx, width, height, options, !options.bypassEffects);
    }

    if (options.showSafeGuides) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      // Action safe (90%)
      ctx.strokeRect(width * 0.05, height * 0.05, width * 0.9, height * 0.9);
      // Title safe (80%)
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
      ctx.strokeRect(width * 0.1, height * 0.1, width * 0.8, height * 0.8);
      // Center crosshair
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(width / 2 - 10, height / 2);
      ctx.lineTo(width / 2 + 10, height / 2);
      ctx.moveTo(width / 2, height / 2 - 10);
      ctx.lineTo(width / 2, height / 2 + 10);
      ctx.stroke();
      ctx.restore();
    }
  }

  public dispose(): void {
    this.pauseAllVideos();
    this.videoCache.clear();
    this.imageCache.clear();
  }
}
