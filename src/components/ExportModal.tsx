import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CloudUpload, Download, Film, X } from 'lucide-react';
import type { AspectRatio, CloudAsset, TimelineClip, TrackConfig } from '../types/editor';
import { getCanvasDimensions, VideoCompositorEngine } from '../utils/videoEngine';
import { TimelineAudioEngine } from '../utils/audioSynth';
import { formatBytes, formatTimecode } from '../utils/format';

interface ExportModalProps {
  isOpen: boolean;
  projectName: string;
  aspectRatio: AspectRatio;
  totalDuration: number;
  clips: TimelineClip[];
  tracks: TrackConfig[];
  assetsMap: Map<string, CloudAsset>;
  onClose: () => void;
  onSaveExportToCloud: (blob: Blob, filename: string, duration: number, width: number, height: number) => Promise<void>;
}

export function ExportModal({
  isOpen,
  projectName,
  aspectRatio,
  totalDuration,
  clips,
  tracks,
  assetsMap,
  onClose,
  onSaveExportToCloud,
}: ExportModalProps) {
  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p'>('720p');
  const [fps, setFps] = useState<24 | 30>(30);
  const [bitrateMbps, setBitrateMbps] = useState<4 | 8>(8);
  const [saveToCloud, setSaveToCloud] = useState(true);

  const [status, setStatus] = useState<'idle' | 'rendering' | 'uploading' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [renderedTime, setRenderedTime] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [outputSize, setOutputSize] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const cancelRef = useRef(false);

  useEffect(() => {
    return () => {
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
  }, [downloadUrl]);

  if (!isOpen) return null;

  const dims = getCanvasDimensions(aspectRatio, resolution);
  const safeFileBase = (projectName.replace(/[^\w\-]+/g, '_') || 'SlateCut_Export').slice(0, 60);
  const outputFilename = `${safeFileBase}_${resolution}.webm`;

  const startRender = async () => {
    cancelRef.current = false;
    setErrorMessage(null);
    setProgress(0);
    setRenderedTime(0);
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }

    const duration = Math.max(1, totalDuration);
    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;

    const compositor = new VideoCompositorEngine();
    const audioEngine = new TimelineAudioEngine();

    try {
      setStatus('rendering');
      const videoStream = canvas.captureStream(fps);
      const audioStream = audioEngine.getExportAudioStream();
      const tracksCombined: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
      if (audioStream) {
        tracksCombined.push(...audioStream.getAudioTracks());
      }
      const combinedStream = new MediaStream(tracksCombined);

      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(combinedStream, {
        mimeType: chosenMime,
        videoBitsPerSecond: bitrateMbps * 1_000_000,
      });

      const finishedPromise = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        recorder.onerror = () => reject(new Error('Browser video encoder failed'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      recorder.start(250);
      const startPerf = performance.now();

      await new Promise<void>((resolve) => {
        const tick = () => {
          if (cancelRef.current) {
            resolve();
            return;
          }
          const elapsed = (performance.now() - startPerf) / 1000;
          const clamped = Math.min(duration, elapsed);

          compositor.syncMediaForTime(clamped, true, clips, tracks, assetsMap, false, 1);
          audioEngine.sync(clamped, true, clips, tracks, assetsMap);
          compositor.renderFrame(canvas, {
            currentTime: clamped,
            isPlaying: true,
            clips,
            tracks,
            assetsMap,
            aspectRatio,
            bypassEffects: false,
            splitCompare: false,
            splitPosition: 0.5,
            showSafeGuides: false,
          });

          setRenderedTime(clamped);
          setProgress(Math.min(99, Math.round((clamped / duration) * 100)));

          if (elapsed >= duration) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });

      audioEngine.pauseAll();
      compositor.pauseAllVideos();
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }

      const blob = await finishedPromise;
      compositor.dispose();
      audioEngine.dispose();

      if (cancelRef.current) {
        setStatus('idle');
        return;
      }

      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setOutputSize(blob.size);
      setProgress(100);

      if (saveToCloud) {
        setStatus('uploading');
        await onSaveExportToCloud(blob, outputFilename, Number(duration.toFixed(2)), dims.width, dims.height);
      }
      setStatus('done');
    } catch (err) {
      compositor.dispose();
      audioEngine.dispose();
      setErrorMessage(err instanceof Error ? err.message : 'Export failed');
      setStatus('error');
    }
  };

  const handleClose = () => {
    cancelRef.current = true;
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-6"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#131720] border border-white/12 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
          <div>
            <h2
              id="export-modal-title"
              className="text-[15px] font-semibold text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Export Master Video
            </h2>
            <p className="text-[12px] text-slate-400 mt-0.5 font-mono tabular-nums">
              {outputFilename} · {dims.width}×{dims.height} · {formatTimecode(totalDuration, fps)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close export modal"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {status === 'idle' || status === 'error' ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[12px] text-slate-300 block">Resolution</label>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as '480p' | '720p' | '1080p')}
                    className="w-full px-2.5 py-2 text-[12px] bg-[#0B0D11] border border-white/10 rounded-md text-slate-100"
                  >
                    <option value="480p">480p Fast</option>
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] text-slate-300 block">Frame Rate</label>
                  <select
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value) as 24 | 30)}
                    className="w-full px-2.5 py-2 text-[12px] bg-[#0B0D11] border border-white/10 rounded-md text-slate-100 font-mono"
                  >
                    <option value={24}>24 fps</option>
                    <option value={30}>30 fps</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] text-slate-300 block">Bitrate</label>
                  <select
                    value={bitrateMbps}
                    onChange={(e) => setBitrateMbps(Number(e.target.value) as 4 | 8)}
                    className="w-full px-2.5 py-2 text-[12px] bg-[#0B0D11] border border-white/10 rounded-md text-slate-100 font-mono"
                  >
                    <option value={4}>4 Mbps</option>
                    <option value={8}>8 Mbps</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#0E1117] border border-white/8 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToCloud}
                  onChange={(e) => setSaveToCloud(e.target.checked)}
                  className="mt-0.5 accent-amber-500"
                />
                <div className="text-[12px]">
                  <div className="font-medium text-slate-200 flex items-center gap-1.5">
                    <CloudUpload className="w-3.5 h-3.5 text-amber-400" />
                    Save rendered master to Cloud Vault (Exports)
                  </div>
                  <p className="text-slate-400 mt-0.5">
                    Automatically uploads the rendered WebM to your Cloud Storage Exports folder.
                  </p>
                </div>
              </label>

              {errorMessage && (
                <div className="p-3 rounded-md bg-rose-500/12 border border-rose-500/35 text-[12px] text-rose-200">
                  {errorMessage}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 text-[12px] font-medium text-slate-300 hover:text-slate-100 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={startRender}
                  className="px-4 py-2 text-[12px] font-semibold bg-amber-500 hover:bg-amber-400 text-[#0B0D11] rounded-md flex items-center gap-1.5 transition-colors"
                >
                  <Film className="w-3.5 h-3.5" />
                  Render &amp; Export
                </button>
              </div>
            </>
          ) : status === 'rendering' || status === 'uploading' ? (
            <div className="py-5 space-y-4">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-slate-200">
                  {status === 'rendering'
                    ? 'Rendering timeline with live effects...'
                    : 'Uploading master video to Cloud Vault...'}
                </span>
                <span className="font-mono tabular-nums text-amber-400 font-semibold">
                  {progress}%
                </span>
              </div>
              <div className="h-2 w-full bg-[#0B0D11] rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                <span>
                  {formatTimecode(renderedTime, fps)} / {formatTimecode(totalDuration, fps)}
                </span>
                <span>
                  {dims.width}×{dims.height} · WebM
                </span>
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-1.5 text-[12px] text-slate-300 hover:text-slate-100 border border-white/10 rounded-md"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="py-4 space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-[14px] font-semibold text-slate-100">
                    Export complete
                  </div>
                  <p className="text-[12px] text-slate-400 mt-0.5 font-mono tabular-nums">
                    {outputFilename} · {formatBytes(outputSize)}
                    {saveToCloud ? ' · Saved to Cloud Vault / Exports' : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 text-[12px] font-medium text-slate-300 hover:text-slate-100 rounded-md"
                >
                  Close
                </button>
                {downloadUrl && (
                  <a
                    href={downloadUrl}
                    download={outputFilename}
                    className="px-4 py-2 text-[12px] font-semibold bg-amber-500 hover:bg-amber-400 text-[#0B0D11] rounded-md flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download WebM
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
