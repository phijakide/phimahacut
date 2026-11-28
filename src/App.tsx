import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { CloudVaultPanel } from './components/CloudVaultPanel';
import { PreviewMonitor } from './components/PreviewMonitor';
import { EffectsInspector } from './components/EffectsInspector';
import { Timeline } from './components/Timeline';
import { ExportModal } from './components/ExportModal';
import type {
  AspectRatio,
  ClipTextStyle,
  CloudAsset,
  CloudFolder,
  EditorProject,
  InspectorTab,
  LeftPanelTab,
  TimelineClip,
  ToolMode,
  TrackConfig,
  TrackId,
} from './types/editor';
import {
  DEFAULT_EFFECTS,
  DEFAULT_TRACKS,
  DEFAULT_TRANSFORM,
  INITIAL_PROJECT,
  SAMPLE_CLOUD_ASSETS,
} from './data/presets';
import { getCanvasDimensions, VideoCompositorEngine } from './utils/videoEngine';
import { TimelineAudioEngine } from './utils/audioSynth';
import { probeMediaFile } from './utils/format';

interface UploadItem {
  id: string;
  name: string;
  progress: number;
}

export default function App() {
  // Cloud Vault state
  const [uploadedAssets, setUploadedAssets] = useState<CloudAsset[]>([]);
  const [usedBytes, setUsedBytes] = useState(0);
  const [quotaBytes, setQuotaBytes] = useState(2 * 1024 * 1024 * 1024);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [savedProjects, setSavedProjects] = useState<EditorProject[]>([]);
  const [isSavingProject, setIsSavingProject] = useState(false);

  // Project & Timeline state
  const [projectId, setProjectId] = useState(INITIAL_PROJECT.id);
  const [projectName, setProjectName] = useState(INITIAL_PROJECT.name);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(INITIAL_PROJECT.aspectRatio);
  const [fps] = useState(INITIAL_PROJECT.fps);
  const [tracks, setTracks] = useState<TrackConfig[]>(INITIAL_PROJECT.tracks);
  const [clips, setClips] = useState<TimelineClip[]>(INITIAL_PROJECT.clips);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(INITIAL_PROJECT.clips[0]?.id ?? null);

  // Undo / Redo stacks
  const [past, setPast] = useState<TimelineClip[][]>([]);
  const [future, setFuture] = useState<TimelineClip[][]>([]);

  // Playback & Monitor state
  const [currentTime, setCurrentTime] = useState(1.2);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(true);
  const [bypassEffects, setBypassEffects] = useState(false);
  const [splitCompare, setSplitCompare] = useState(false);
  const [splitPosition, setSplitPosition] = useState(0.5);
  const [showSafeGuides, setShowSafeGuides] = useState(false);
  const [masterMuted, setMasterMuted] = useState(false);
  const [masterVolume, setMasterVolume] = useState(0.85);

  // Workspace UI state
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftPanelTab>('vault');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('effects');
  const [effectsFocused, setEffectsFocused] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for 60fps real-time engine
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositorRef = useRef<VideoCompositorEngine | null>(null);
  const audioRef = useRef<TimelineAudioEngine | null>(null);
  const currentTimeRef = useRef(currentTime);
  const isPlayingRef = useRef(isPlaying);
  const toastTimerRef = useRef<number | null>(null);

  currentTimeRef.current = currentTime;
  isPlayingRef.current = isPlaying;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const allAssets = useMemo(() => [...uploadedAssets, ...SAMPLE_CLOUD_ASSETS], [uploadedAssets]);

  const assetsMap = useMemo(() => {
    const map = new Map<string, CloudAsset>();
    for (const a of allAssets) map.set(a.id, a);
    return map;
  }, [allAssets]);

  const totalDuration = useMemo(() => {
    if (clips.length === 0) return 10;
    const maxEnd = clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
    return Math.max(4, Number(maxEnd.toFixed(2)));
  }, [clips]);

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) ?? null,
    [clips, selectedClipId],
  );

  // Commit clips change with undo history
  const commitClips = useCallback((updater: (prev: TimelineClip[]) => TimelineClip[]) => {
    setClips((prev) => {
      const next = updater(prev);
      setPast((p) => [...p.slice(-39), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setClips((curr) => {
        setFuture((f) => [curr, ...f.slice(0, 39)]);
        return previous;
      });
      return p.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setClips((curr) => {
        setPast((p) => [...p.slice(-39), curr]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  // Load Cloud Vault files & Cloud Projects from Express backend
  const fetchCloudVault = useCallback(async () => {
    try {
      const [filesRes, projRes] = await Promise.all([
        fetch('/api/cloud/files'),
        fetch('/api/projects'),
      ]);
      if (filesRes.ok) {
        const data = await filesRes.json();
        setUploadedAssets(Array.isArray(data.assets) ? data.assets : []);
        const sampleBytes = SAMPLE_CLOUD_ASSETS.reduce((s, a) => s + a.sizeBytes, 0);
        setUsedBytes((Number(data.usedBytes) || 0) + sampleBytes);
        if (data.quotaBytes) setQuotaBytes(Number(data.quotaBytes));
      }
      if (projRes.ok) {
        const pData = await projRes.json();
        setSavedProjects(Array.isArray(pData.projects) ? pData.projects : []);
      }
    } catch {
      const sampleBytes = SAMPLE_CLOUD_ASSETS.reduce((s, a) => s + a.sizeBytes, 0);
      setUsedBytes(sampleBytes);
    } finally {
      setIsLoadingAssets(false);
    }
  }, []);

  useEffect(() => {
    void fetchCloudVault();
  }, [fetchCloudVault]);

  // Initialize Video Compositor & Audio Engine
  useEffect(() => {
    compositorRef.current = new VideoCompositorEngine();
    audioRef.current = new TimelineAudioEngine();
    return () => {
      compositorRef.current?.dispose();
      audioRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    audioRef.current?.setMasterVolume(masterVolume, masterMuted);
  }, [masterVolume, masterMuted]);

  // Keep canvas pixel dimensions aligned with aspect ratio
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dims = getCanvasDimensions(aspectRatio, '720p');
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
  }, [aspectRatio]);

  // Real-time 60fps Canvas + Audio render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const renderLoop = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      let t = currentTimeRef.current;
      if (isPlayingRef.current) {
        t += dt;
        if (t >= totalDuration) {
          if (isLooping) {
            t = 0;
          } else {
            t = totalDuration;
            setIsPlaying(false);
            isPlayingRef.current = false;
          }
        }
        currentTimeRef.current = t;
        setCurrentTime(t);
      }

      const compositor = compositorRef.current;
      const audio = audioRef.current;
      const canvas = canvasRef.current;

      if (compositor && canvas) {
        compositor.syncMediaForTime(
          t,
          isPlayingRef.current,
          clips,
          tracks,
          assetsMap,
          masterMuted,
          masterVolume,
        );
        compositor.renderFrame(canvas, {
          currentTime: t,
          isPlaying: isPlayingRef.current,
          clips,
          tracks,
          assetsMap,
          aspectRatio,
          bypassEffects,
          splitCompare,
          splitPosition,
          showSafeGuides,
          masterMuted,
          masterVolume,
        });
      }

      if (audio) {
        audio.sync(t, isPlayingRef.current, clips, tracks, assetsMap);
      }

      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(rafId);
  }, [
    clips,
    tracks,
    assetsMap,
    aspectRatio,
    totalDuration,
    isLooping,
    bypassEffects,
    splitCompare,
    splitPosition,
    showSafeGuides,
    masterMuted,
    masterVolume,
  ]);

  // Upload a single file with XHR progress to /api/cloud/upload
  const uploadSingleFile = useCallback(
    async (file: File, folder: CloudFolder, overrideName?: string): Promise<CloudAsset | null> => {
      const uploadId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const displayName = overrideName || file.name;
      setUploads((prev) => [...prev, { id: uploadId, name: displayName, progress: 5 }]);

      try {
        const probed = await probeMediaFile(file);
        const formData = new FormData();
        formData.append('file', file, displayName);
        formData.append('name', displayName);
        formData.append('folder', folder);
        formData.append('duration', String(probed.duration));
        if (probed.width) formData.append('width', String(probed.width));
        if (probed.height) formData.append('height', String(probed.height));
        if (probed.waveform) formData.append('waveform', JSON.stringify(probed.waveform));

        const asset = await new Promise<CloudAsset>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', '/api/cloud/upload');
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              const pct = Math.min(98, Math.round((ev.loaded / ev.total) * 100));
              setUploads((prev) =>
                prev.map((item) => (item.id === uploadId ? { ...item, progress: pct } : item)),
              );
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                const parsed = JSON.parse(xhr.responseText);
                resolve(parsed.asset as CloudAsset);
              } catch {
                reject(new Error('Invalid upload response'));
              }
            } else {
              try {
                const errObj = JSON.parse(xhr.responseText);
                reject(new Error(errObj.error || 'Upload failed'));
              } catch {
                reject(new Error('Upload failed'));
              }
            }
          };
          xhr.onerror = () => reject(new Error('Network error during upload'));
          xhr.send(formData);
        });

        setUploadedAssets((prev) => [asset, ...prev]);
        setUsedBytes((prev) => prev + asset.sizeBytes);
        return asset;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Upload failed');
        return null;
      } finally {
        setUploads((prev) => prev.filter((item) => item.id !== uploadId));
      }
    },
    [showToast],
  );

  const handleUploadFiles = useCallback(
    async (files: FileList | File[], folder: CloudFolder) => {
      const list = Array.from(files);
      let uploadedCount = 0;
      for (const file of list) {
        const res = await uploadSingleFile(file, folder);
        if (res) uploadedCount++;
      }
      if (uploadedCount > 0) {
        showToast(`Uploaded ${uploadedCount} file${uploadedCount > 1 ? 's' : ''} to Cloud Vault`);
      }
    },
    [uploadSingleFile, showToast],
  );

  const handleDeleteAsset = useCallback(
    async (assetId: string) => {
      try {
        const res = await fetch(`/api/cloud/files/${encodeURIComponent(assetId)}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Failed to delete file');
        const target = uploadedAssets.find((a) => a.id === assetId);
        setUploadedAssets((prev) => prev.filter((a) => a.id !== assetId));
        if (target) setUsedBytes((prev) => Math.max(0, prev - target.sizeBytes));
        showToast('Removed asset from Cloud Vault');
      } catch {
        showToast('Could not delete asset');
      }
    },
    [uploadedAssets, showToast],
  );

  const handleMoveAssetFolder = useCallback(
    async (assetId: string, folder: CloudFolder) => {
      try {
        const res = await fetch(`/api/cloud/files/${encodeURIComponent(assetId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder }),
        });
        if (!res.ok) return;
        setUploadedAssets((prev) =>
          prev.map((a) => (a.id === assetId ? { ...a, folder } : a)),
        );
      } catch {
        // ignore
      }
    },
    [],
  );

  // Create TimelineClip from a CloudAsset
  const createClipFromAsset = useCallback(
    (asset: CloudAsset, trackId: TrackId, start: number): TimelineClip => {
      const resolvedTrack: TrackId =
        asset.kind === 'audio'
          ? 'A1'
          : trackId === 'V1' || trackId === 'V2'
            ? trackId
            : 'V1';

      return {
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        assetId: asset.id,
        name: asset.name,
        trackId: resolvedTrack,
        kind: asset.kind,
        start: Math.max(0, Number(start.toFixed(2))),
        duration: Math.max(0.5, Number(Math.min(asset.duration, 18).toFixed(2))),
        sourceStart: 0,
        sourceDuration: Math.max(1, asset.duration),
        speed: 1,
        volume: 100,
        transitionIn: 'cut',
        transitionOut: 'cut',
        transitionDuration: 0.45,
        effects: { ...DEFAULT_EFFECTS },
        transform:
          resolvedTrack === 'V2'
            ? { ...DEFAULT_TRANSFORM, scale: 0.42, x: 24, y: -20 }
            : { ...DEFAULT_TRANSFORM },
      };
    },
    [],
  );

  const handleAddAssetToTimeline = useCallback(
    (asset: CloudAsset) => {
      const targetTrack: TrackId = asset.kind === 'audio' ? 'A1' : 'V1';
      const trackEnd = clips
        .filter((c) => c.trackId === targetTrack)
        .reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);

      const newClip = createClipFromAsset(asset, targetTrack, trackEnd);
      commitClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      showToast(`Added ${asset.name} to ${targetTrack}`);
    },
    [clips, commitClips, createClipFromAsset, showToast],
  );

  const handleDropAssetOnTrack = useCallback(
    (assetId: string, trackId: TrackId, time: number) => {
      const asset = assetsMap.get(assetId);
      if (!asset) return;
      const newClip = createClipFromAsset(asset, trackId, time);
      commitClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      showToast(`Placed ${asset.name} on ${newClip.trackId}`);
    },
    [assetsMap, commitClips, createClipFromAsset, showToast],
  );

  const handleDropLocalFilesOnTrack = useCallback(
    async (files: FileList, trackId: TrackId, time: number) => {
      let cursor = time;
      for (const file of Array.from(files)) {
        const folder: CloudFolder = file.type.startsWith('audio/') ? 'Audio' : 'Dailies';
        const asset = await uploadSingleFile(file, folder);
        if (asset) {
          const newClip = createClipFromAsset(asset, trackId, cursor);
          commitClips((prev) => [...prev, newClip]);
          setSelectedClipId(newClip.id);
          cursor += newClip.duration;
        }
      }
      showToast('Uploaded & added media to timeline');
    },
    [uploadSingleFile, createClipFromAsset, commitClips, showToast],
  );

  const handleAddTitleToTimeline = useCallback(
    (name: string, style: ClipTextStyle) => {
      const newClip: TimelineClip = {
        id: `title_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        trackId: 'T1',
        kind: 'text',
        start: Number(currentTimeRef.current.toFixed(2)),
        duration: 3.5,
        sourceStart: 0,
        sourceDuration: 15,
        speed: 1,
        volume: 100,
        transitionIn: 'dissolve',
        transitionOut: 'dissolve',
        transitionDuration: 0.4,
        effects: { ...DEFAULT_EFFECTS },
        transform: { ...DEFAULT_TRANSFORM },
        textStyle: { ...style },
      };
      commitClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      setInspectorTab('effects');
      showToast(`Inserted "${name}" on T1`);
    },
    [commitClips, showToast],
  );

  // Split / Cut a clip cleanly at exact time
  const handleSplitClipAtTime = useCallback(
    (clipId: string, splitTime: number) => {
      const target = clips.find((c) => c.id === clipId);
      if (!target) return;
      const rel = splitTime - target.start;
      if (rel <= 0.15 || rel >= target.duration - 0.15) return;

      const firstHalf: TimelineClip = {
        ...target,
        duration: Number(rel.toFixed(3)),
        transitionOut: 'cut',
      };

      const secondHalf: TimelineClip = {
        ...target,
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        start: Number(splitTime.toFixed(3)),
        duration: Number((target.duration - rel).toFixed(3)),
        sourceStart: Number((target.sourceStart + rel * target.speed).toFixed(3)),
        transitionIn: 'cut',
        effects: { ...target.effects },
        transform: { ...target.transform },
        textStyle: target.textStyle ? { ...target.textStyle } : undefined,
      };

      commitClips((prev) => prev.flatMap((c) => (c.id === clipId ? [firstHalf, secondHalf] : [c])));
      setSelectedClipId(secondHalf.id);
      showToast(`Cut ${target.name} at ${splitTime.toFixed(2)}s`);
    },
    [clips, commitClips, showToast],
  );

  const handleSplitAtPlayhead = useCallback(() => {
    const t = currentTimeRef.current;
    // Prefer currently selected clip if under playhead, otherwise slice top-most visual/audio clip under playhead
    const candidate =
      (selectedClipId
        ? clips.find((c) => c.id === selectedClipId && t > c.start + 0.15 && t < c.start + c.duration - 0.15)
        : undefined) ??
      clips.find((c) => t > c.start + 0.15 && t < c.start + c.duration - 0.15);

    if (!candidate) {
      showToast('Move playhead inside a clip to split');
      return;
    }
    handleSplitClipAtTime(candidate.id, t);
  }, [clips, selectedClipId, handleSplitClipAtTime, showToast]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedClip) return;
    const copy: TimelineClip = {
      ...selectedClip,
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      start: Number((selectedClip.start + selectedClip.duration).toFixed(2)),
      effects: { ...selectedClip.effects },
      transform: { ...selectedClip.transform },
      textStyle: selectedClip.textStyle ? { ...selectedClip.textStyle } : undefined,
    };
    commitClips((prev) => [...prev, copy]);
    setSelectedClipId(copy.id);
  }, [selectedClip, commitClips]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedClipId) return;
    commitClips((prev) => prev.filter((c) => c.id !== selectedClipId));
    setSelectedClipId(null);
  }, [selectedClipId, commitClips]);

  // Clip move/trim updates
  const dragSnapshotRef = useRef<TimelineClip[] | null>(null);
  const handleMoveOrTrimClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, commitHistory: boolean) => {
      if (!commitHistory) {
        setClips((prev) => {
          if (!dragSnapshotRef.current) dragSnapshotRef.current = prev;
          return prev.map((c) => (c.id === clipId ? { ...c, ...patch } : c));
        });
      } else {
        const snapshot = dragSnapshotRef.current;
        dragSnapshotRef.current = null;
        if (snapshot) {
          setPast((p) => [...p.slice(-39), snapshot]);
          setFuture([]);
        }
        setClips((prev) => prev.map((c) => (c.id === clipId ? { ...c, ...patch } : c)));
      }
    },
    [],
  );

  const handleUpdateClip = useCallback(
    (clipId: string, updater: (clip: TimelineClip) => TimelineClip) => {
      setClips((prev) => prev.map((c) => (c.id === clipId ? updater(c) : c)));
    },
    [],
  );

  // Cloud Project Save / Load / New / Delete
  const handleSaveCurrentProject = useCallback(async () => {
    setIsSavingProject(true);
    try {
      const payload: EditorProject = {
        id: projectId,
        name: projectName.trim() || 'Untitled Sequence',
        aspectRatio,
        fps,
        clips,
        tracks,
        updatedAt: new Date().toISOString(),
      };
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Save failed');
      const data = await res.json();
      const saved = data.project as EditorProject;
      setProjectId(saved.id);
      setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      showToast(`Saved "${saved.name}" to Cloud Storage`);
    } catch {
      showToast('Could not save project to Cloud Storage');
    } finally {
      setIsSavingProject(false);
    }
  }, [projectId, projectName, aspectRatio, fps, clips, tracks, showToast]);

  const handleLoadProject = useCallback(
    (proj: EditorProject) => {
      setIsPlaying(false);
      setProjectId(proj.id);
      setProjectName(proj.name);
      setAspectRatio(proj.aspectRatio);
      setTracks(proj.tracks?.length ? proj.tracks : DEFAULT_TRACKS);
      setClips(proj.clips ?? []);
      setSelectedClipId(proj.clips?.[0]?.id ?? null);
      setCurrentTime(0);
      setPast([]);
      setFuture([]);
      showToast(`Loaded "${proj.name}"`);
    },
    [showToast],
  );

  const handleCreateNewProject = useCallback(() => {
    setIsPlaying(false);
    setProjectId(`proj_${Date.now().toString(36)}`);
    setProjectName('Untitled Cut');
    setAspectRatio('16:9');
    setTracks(DEFAULT_TRACKS);
    setClips([]);
    setSelectedClipId(null);
    setCurrentTime(0);
    setPast([]);
    setFuture([]);
    setLeftTab('vault');
    showToast('Created new blank sequence — drag media from Cloud Vault');
  }, [showToast]);

  const handleDeleteProject = useCallback(
    async (id: string) => {
      try {
        await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
        setSavedProjects((prev) => prev.filter((p) => p.id !== id));
        showToast('Deleted cloud project');
      } catch {
        showToast('Could not delete project');
      }
    },
    [showToast],
  );

  // Global NLE Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveCurrentProject();
      } else if (e.key.toLowerCase() === 'v') {
        setToolMode('select');
      } else if (e.key.toLowerCase() === 'c') {
        setToolMode('razor');
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
      } else if (e.key.toLowerCase() === 'n') {
        setSnapEnabled((s) => !s);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime((t) => Math.max(0, t - 1 / fps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime((t) => Math.min(totalDuration, t + 1 / fps));
      } else if (e.key === 'Home') {
        setIsPlaying(false);
        setCurrentTime(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    fps,
    totalDuration,
    selectedClipId,
    handleUndo,
    handleRedo,
    handleSplitAtPlayhead,
    handleDuplicateSelected,
    handleDeleteSelected,
    handleSaveCurrentProject,
  ]);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0D11] text-[#E6E9EF]">
      <TopBar
        activeLeftTab={leftTab}
        onSelectLeftTab={(tab) => {
          setEffectsFocused(false);
          setLeftTab(tab);
        }}
        effectsFocused={effectsFocused}
        onFocusEffects={() => {
          setEffectsFocused(true);
          setInspectorTab('effects');
          if (!selectedClipId && clips.length > 0) {
            setSelectedClipId(clips[0].id);
          }
        }}
        onOpenExport={() => {
          setIsPlaying(false);
          setExportOpen(true);
        }}
      />

      {/* Upper 3-Column Studio Workbench */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        <CloudVaultPanel
          activeTab={leftTab}
          assets={allAssets}
          usedBytes={usedBytes}
          quotaBytes={quotaBytes}
          uploads={uploads}
          isLoadingAssets={isLoadingAssets}
          projects={savedProjects}
          currentProjectId={projectId}
          onUploadFiles={handleUploadFiles}
          onDeleteAsset={handleDeleteAsset}
          onMoveAssetFolder={handleMoveAssetFolder}
          onAddAssetToTimeline={handleAddAssetToTimeline}
          onAddTitleToTimeline={handleAddTitleToTimeline}
          onLoadProject={handleLoadProject}
          onDeleteProject={handleDeleteProject}
          onSaveCurrentProject={handleSaveCurrentProject}
          onCreateNewProject={handleCreateNewProject}
        />

        <PreviewMonitor
          canvasRef={canvasRef}
          projectName={projectName}
          onProjectNameChange={setProjectName}
          onQuickSaveProject={handleSaveCurrentProject}
          isSavingProject={isSavingProject}
          currentTime={currentTime}
          totalDuration={totalDuration}
          fps={fps}
          isPlaying={isPlaying}
          isLooping={isLooping}
          aspectRatio={aspectRatio}
          bypassEffects={bypassEffects}
          splitCompare={splitCompare}
          splitPosition={splitPosition}
          showSafeGuides={showSafeGuides}
          masterMuted={masterMuted}
          masterVolume={masterVolume}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onJumpStart={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onStepFrame={(delta) => {
            setIsPlaying(false);
            setCurrentTime((t) => Math.max(0, Math.min(totalDuration, t + delta / fps)));
          }}
          onToggleLoop={() => setIsLooping((l) => !l)}
          onChangeAspectRatio={setAspectRatio}
          onToggleBypassEffects={() => setBypassEffects((b) => !b)}
          onToggleSplitCompare={() => {
            setBypassEffects(false);
            setSplitCompare((s) => !s);
          }}
          onChangeSplitPosition={setSplitPosition}
          onToggleSafeGuides={() => setShowSafeGuides((g) => !g)}
          onToggleMute={() => setMasterMuted((m) => !m)}
          onChangeMasterVolume={(vol) => {
            setMasterMuted(vol === 0);
            setMasterVolume(vol);
          }}
        />

        <EffectsInspector
          selectedClip={selectedClip}
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          onUpdateClip={handleUpdateClip}
        />
      </main>

      {/* Lower Multi-Track Cut Timeline */}
      <Timeline
        clips={clips}
        tracks={tracks}
        assetsMap={assetsMap}
        selectedClipId={selectedClipId}
        currentTime={currentTime}
        totalDuration={totalDuration}
        toolMode={toolMode}
        snapEnabled={snapEnabled}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onSelectClip={setSelectedClipId}
        onSeek={(time) => {
          setCurrentTime(time);
          currentTimeRef.current = time;
        }}
        onSetToolMode={setToolMode}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onSplitAtTime={handleSplitClipAtTime}
        onSplitAtPlayhead={handleSplitAtPlayhead}
        onDuplicateSelected={handleDuplicateSelected}
        onDeleteSelected={handleDeleteSelected}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onMoveOrTrimClip={handleMoveOrTrimClip}
        onToggleTrackMute={(trackId) =>
          setTracks((prev) =>
            prev.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
          )
        }
        onToggleTrackHide={(trackId) =>
          setTracks((prev) =>
            prev.map((t) => (t.id === trackId ? { ...t, hidden: !t.hidden } : t)),
          )
        }
        onDropAssetOnTrack={handleDropAssetOnTrack}
        onDropLocalFilesOnTrack={handleDropLocalFilesOnTrack}
      />

      {/* Real-Time Video Export Modal */}
      <ExportModal
        isOpen={exportOpen}
        projectName={projectName}
        aspectRatio={aspectRatio}
        totalDuration={totalDuration}
        clips={clips}
        tracks={tracks}
        assetsMap={assetsMap}
        onClose={() => setExportOpen(false)}
        onSaveExportToCloud={async (blob, filename, duration, width, height) => {
          const file = new File([blob], filename, { type: 'video/webm' });
          const formData = new FormData();
          formData.append('file', file, filename);
          formData.append('name', filename);
          formData.append('folder', 'Exports');
          formData.append('duration', String(duration));
          formData.append('width', String(width));
          formData.append('height', String(height));
          const res = await fetch('/api/cloud/upload', { method: 'POST', body: formData });
          if (res.ok) {
            const data = await res.json();
            if (data.asset) {
              setUploadedAssets((prev) => [data.asset as CloudAsset, ...prev]);
              setUsedBytes((prev) => prev + (data.asset as CloudAsset).sizeBytes);
            }
          }
        }}
      />

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[300px] left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-md bg-[#1B202C] border border-white/14 text-[12px] font-medium text-slate-100 shadow-lg pointer-events-none"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
