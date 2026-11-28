import type { CloudAsset, TimelineClip, TrackConfig } from '../types/editor';

/**
 * Web Audio engine supporting both real uploaded audio files and built-in
 * ambient studio synth beds for sample audio clips, synchronized to the timeline.
 */
export class TimelineAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private audioElements = new Map<string, HTMLAudioElement>();
  private audioSources = new Map<string, MediaElementAudioSourceNode>();
  private audioGains = new Map<string, GainNode>();

  // Ambient synth voice for sample audio tracks
  private synthGain: GainNode | null = null;
  private synthOscs: OscillatorNode[] = [];
  private synthFilter: BiquadFilterNode | null = null;
  private synthPresetActive: string | null = null;

  private masterVolume = 0.85;
  private muted = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.streamDest);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getExportAudioStream(): MediaStream | null {
    this.ensureContext();
    return this.streamDest?.stream ?? null;
  }

  public setMasterVolume(volume: number, muted: boolean): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.03);
    }
  }

  private startSynth(preset: 'midnight-pad' | 'analog-pulse'): void {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    if (this.synthPresetActive === preset && this.synthOscs.length > 0) return;
    this.stopSynth();

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = preset === 'midnight-pad' ? 540 : 780;
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    filter.connect(gain);
    gain.connect(this.masterGain);

    const freqs = preset === 'midnight-pad' ? [110, 164.81, 220, 261.63] : [98, 146.83, 196, 293.66];
    const oscs = freqs.map((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      osc.detune.value = (idx - 1.5) * 6;
      osc.connect(filter);
      osc.start();
      return osc;
    });

    this.synthFilter = filter;
    this.synthGain = gain;
    this.synthOscs = oscs;
    this.synthPresetActive = preset;
  }

  private stopSynth(): void {
    if (this.synthGain && this.ctx) {
      try {
        this.synthGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
      } catch {
        // ignore
      }
    }
    const oldOscs = this.synthOscs;
    this.synthOscs = [];
    this.synthPresetActive = null;
    setTimeout(() => {
      for (const osc of oldOscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      }
    }, 80);
  }

  public sync(
    currentTime: number,
    isPlaying: boolean,
    clips: TimelineClip[],
    tracks: TrackConfig[],
    assetsMap: Map<string, CloudAsset>,
  ): void {
    if (!isPlaying) {
      this.pauseAll();
      return;
    }

    const ctx = this.ensureContext();
    const audioTrack = tracks.find((t) => t.id === 'A1');
    const trackMuted = audioTrack?.muted ?? false;

    const activeAudioClips = clips.filter(
      (c) =>
        c.kind === 'audio' &&
        !trackMuted &&
        currentTime >= c.start &&
        currentTime < c.start + c.duration,
    );

    let synthTargetGain = 0;
    let activeSynthPreset: 'midnight-pad' | 'analog-pulse' | null = null;
    const activeUrlIds = new Set<string>();

    for (const clip of activeAudioClips) {
      const asset = clip.assetId ? assetsMap.get(clip.assetId) : undefined;
      if (!asset) continue;

      const localTime = currentTime - clip.start;
      const fadeDur = Math.min(clip.transitionDuration, clip.duration * 0.4);
      let env = 1;
      if (clip.transitionIn !== 'cut' && localTime < fadeDur) {
        env *= Math.max(0, localTime / Math.max(0.05, fadeDur));
      }
      if (clip.transitionOut !== 'cut' && clip.duration - localTime < fadeDur) {
        env *= Math.max(0, (clip.duration - localTime) / Math.max(0.05, fadeDur));
      }
      const clipGain = (clip.volume / 100) * env;

      if (asset.url.startsWith('synth://') || asset.audioSynthPreset) {
        activeSynthPreset = asset.audioSynthPreset ?? 'midnight-pad';
        const mod = 0.78 + 0.22 * Math.sin(currentTime * (activeSynthPreset === 'analog-pulse' ? 3.2 : 0.9));
        synthTargetGain = Math.max(synthTargetGain, clipGain * 0.14 * mod);
        if (this.synthFilter) {
          const cutoff =
            (activeSynthPreset === 'analog-pulse' ? 620 : 440) +
            220 * Math.sin(currentTime * 0.6);
          this.synthFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.08);
        }
      } else {
        activeUrlIds.add(clip.id);
        let el = this.audioElements.get(clip.id);
        if (!el) {
          el = new Audio(asset.url);
          el.crossOrigin = 'anonymous';
          el.preload = 'auto';
          const src = ctx.createMediaElementSource(el);
          const gainNode = ctx.createGain();
          src.connect(gainNode);
          if (this.masterGain) gainNode.connect(this.masterGain);
          this.audioElements.set(clip.id, el);
          this.audioSources.set(clip.id, src);
          this.audioGains.set(clip.id, gainNode);
        }
        const gainNode = this.audioGains.get(clip.id);
        if (gainNode) {
          gainNode.gain.setTargetAtTime(clipGain, ctx.currentTime, 0.03);
        }

        const desiredMediaTime = Math.max(0, clip.sourceStart + localTime * clip.speed);
        el.playbackRate = Math.max(0.25, Math.min(4, clip.speed));
        if (Math.abs(el.currentTime - desiredMediaTime) > 0.22) {
          try {
            el.currentTime = desiredMediaTime;
          } catch {
            // ignore before metadata ready
          }
        }
        if (el.paused) {
          void el.play().catch(() => {});
        }
      }
    }

    if (activeSynthPreset && synthTargetGain > 0.001) {
      this.startSynth(activeSynthPreset);
      if (this.synthGain) {
        this.synthGain.gain.setTargetAtTime(synthTargetGain, ctx.currentTime, 0.06);
      }
    } else if (this.synthGain) {
      this.synthGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.06);
    }

    for (const [id, el] of this.audioElements.entries()) {
      if (!activeUrlIds.has(id) && !el.paused) {
        el.pause();
      }
    }
  }

  public pauseAll(): void {
    if (this.synthGain && this.ctx) {
      this.synthGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
    }
    for (const el of this.audioElements.values()) {
      if (!el.paused) el.pause();
    }
  }

  public dispose(): void {
    this.stopSynth();
    for (const el of this.audioElements.values()) {
      el.pause();
      el.src = '';
    }
    this.audioElements.clear();
    this.audioSources.clear();
    this.audioGains.clear();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
