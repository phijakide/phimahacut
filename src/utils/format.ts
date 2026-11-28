export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.floor(safe * fps + 0.0001);
  const frames = totalFrames % fps;
  const totalSecs = Math.floor(totalFrames / fps);
  const secs = totalSecs % 60;
  const mins = Math.floor(totalSecs / 60) % 60;
  const hrs = Math.floor(totalSecs / 3600);

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
  }
  return `${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatShortDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (mins > 0) {
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }
  return `${safe.toFixed(1)}s`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export interface ProbedMedia {
  duration: number;
  width?: number;
  height?: number;
  waveform?: number[];
}

export async function probeMediaFile(file: File): Promise<ProbedMedia> {
  const mime = file.type.toLowerCase();

  if (mime.startsWith('image/')) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ duration: 5, width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ duration: 5 });
      };
      img.src = url;
    });
  }

  if (mime.startsWith('video/')) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 8;
        const result: ProbedMedia = {
          duration: Number(dur.toFixed(2)),
          width: video.videoWidth || 1280,
          height: video.videoHeight || 720,
        };
        URL.revokeObjectURL(url);
        resolve(result);
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ duration: 8 });
      };
      video.src = url;
    });
  }

  if (mime.startsWith('audio/')) {
    try {
      const arrayBuf = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const channel = decoded.getChannelData(0);
      const bars = 64;
      const blockSize = Math.max(1, Math.floor(channel.length / bars));
      const waveform: number[] = [];
      let peakMax = 0.01;
      for (let i = 0; i < bars; i++) {
        let sum = 0;
        const start = i * blockSize;
        for (let j = 0; j < blockSize; j += Math.max(1, Math.floor(blockSize / 64))) {
          sum += Math.abs(channel[start + j] || 0);
        }
        const avg = sum / Math.min(64, blockSize);
        if (avg > peakMax) peakMax = avg;
        waveform.push(avg);
      }
      const normalized = waveform.map((v) => Number(Math.max(0.1, Math.min(0.98, v / peakMax)).toFixed(2)));
      await ctx.close();
      return {
        duration: Number(decoded.duration.toFixed(2)),
        waveform: normalized,
      };
    } catch {
      return { duration: 10 };
    }
  }

  return { duration: 6 };
}
