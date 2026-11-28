import React, { useMemo, useRef, useState } from 'react';
import {
  CloudUpload,
  Film,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Plus,
  Search,
  Trash2,
  Type,
  Save,
} from 'lucide-react';
import type {
  ClipTextStyle,
  CloudAsset,
  CloudFolder,
  EditorProject,
  LeftPanelTab,
} from '../types/editor';
import { TITLE_TEMPLATES } from '../data/presets';
import { formatBytes, formatShortDuration } from '../utils/format';

interface UploadProgressItem {
  id: string;
  name: string;
  progress: number;
}

interface CloudVaultPanelProps {
  activeTab: LeftPanelTab;
  assets: CloudAsset[];
  usedBytes: number;
  quotaBytes: number;
  uploads: UploadProgressItem[];
  isLoadingAssets: boolean;
  projects: EditorProject[];
  currentProjectId: string;
  onUploadFiles: (files: FileList | File[], folder: CloudFolder) => void;
  onDeleteAsset: (assetId: string) => void;
  onMoveAssetFolder: (assetId: string, folder: CloudFolder) => void;
  onAddAssetToTimeline: (asset: CloudAsset) => void;
  onAddTitleToTimeline: (name: string, style: ClipTextStyle) => void;
  onLoadProject: (project: EditorProject) => void;
  onDeleteProject: (projectId: string) => void;
  onSaveCurrentProject: () => void;
  onCreateNewProject: () => void;
}

const FOLDERS: ('All' | CloudFolder)[] = ['All', 'Dailies', 'B-Roll', 'Audio', 'Exports'];

export function CloudVaultPanel({
  activeTab,
  assets,
  usedBytes,
  quotaBytes,
  uploads,
  isLoadingAssets,
  projects,
  currentProjectId,
  onUploadFiles,
  onDeleteAsset,
  onMoveAssetFolder,
  onAddAssetToTimeline,
  onAddTitleToTimeline,
  onLoadProject,
  onDeleteProject,
  onSaveCurrentProject,
  onCreateNewProject,
}: CloudVaultPanelProps) {
  const [selectedFolder, setSelectedFolder] = useState<'All' | CloudFolder>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (selectedFolder !== 'All' && asset.folder !== selectedFolder) return false;
      if (q && !asset.name.toLowerCase().includes(q) && !asset.folder.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [assets, selectedFolder, searchQuery]);

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const targetFolder: CloudFolder = selectedFolder === 'All' ? 'Dailies' : selectedFolder;
      onUploadFiles(e.dataTransfer.files, targetFolder);
    }
  };

  const handleAssetDragStart = (e: React.DragEvent, asset: CloudAsset) => {
    e.dataTransfer.setData('application/x-slatecut-asset', JSON.stringify({ assetId: asset.id }));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const usedPercent = Math.min(100, Math.max(1, (usedBytes / Math.max(1, quotaBytes)) * 100));

  if (activeTab === 'titles') {
    return (
      <aside className="w-[310px] shrink-0 bg-[#12151C] border-r border-white/8 flex flex-col min-h-0">
        <div className="px-4 py-3 border-b border-white/8">
          <h2
            className="text-[13px] font-semibold text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Titles &amp; Overlays
          </h2>
          <p className="text-[12px] text-slate-400 mt-0.5">
            Click to insert onto track T1 at the playhead.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {TITLE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onAddTitleToTimeline(tpl.name, tpl.style)}
              className="w-full text-left p-3.5 rounded-lg bg-[#171B24] hover:bg-[#1D222E] border border-white/8 hover:border-amber-500/40 transition-colors duration-150 group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-slate-100 truncate">{tpl.name}</span>
                <Plus className="w-4 h-4 text-slate-400 group-hover:text-amber-400 shrink-0" />
              </div>
              <div className="mt-2.5 px-3 py-2.5 rounded bg-[#0B0D11] border border-white/6 flex items-center justify-center">
                <span
                  className="text-[12px] font-semibold tracking-wide truncate"
                  style={{
                    fontFamily: tpl.style.fontFamily,
                    color: tpl.style.color,
                  }}
                >
                  {tpl.preview}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
                <Type className="w-3 h-3 shrink-0" />
                <span>{tpl.style.fontFamily}</span>
                <span aria-hidden="true">·</span>
                <span>{tpl.style.align}</span>
              </div>
            </button>
          ))}
        </div>
      </aside>
    );
  }

  if (activeTab === 'projects') {
    return (
      <aside className="w-[310px] shrink-0 bg-[#12151C] border-r border-white/8 flex flex-col min-h-0">
        <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between gap-2">
          <div>
            <h2
              className="text-[13px] font-semibold text-slate-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Cloud Projects
            </h2>
            <p className="text-[12px] text-slate-400 mt-0.5">Saved sequences synced to vault</p>
          </div>
          <button
            type="button"
            onClick={onSaveCurrentProject}
            className="px-2.5 py-1.5 text-[12px] font-medium bg-[#1B202C] hover:bg-[#242B3B] text-slate-100 border border-white/10 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5 text-amber-400" />
            Save
          </button>
        </div>

        <div className="p-4 border-b border-white/8">
          <button
            type="button"
            onClick={onCreateNewProject}
            className="w-full py-2 px-3 rounded-md text-[12px] font-medium bg-[#181C25] hover:bg-[#202634] text-slate-200 border border-white/10 transition-colors flex items-center justify-center gap-2"
          >
            <Plus className="w-3.5 h-3.5" />
            New Blank Sequence
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {projects.length === 0 ? (
            <div className="py-10 text-center text-[12px] text-slate-400">
              No saved sequences yet. Click Save to store your current edit in Cloud Storage.
            </div>
          ) : (
            projects.map((proj) => {
              const isCurrent = proj.id === currentProjectId;
              return (
                <div
                  key={proj.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    isCurrent
                      ? 'bg-[#1A1F2B] border-amber-500/45'
                      : 'bg-[#161A22] border-white/8 hover:border-white/16'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onLoadProject(proj)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-[13px] font-medium text-slate-100 truncate">
                        {proj.name}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5">
                        <span>{proj.clips.length} clips</span>
                        <span aria-hidden="true">·</span>
                        <span>{proj.aspectRatio}</span>
                        <span aria-hidden="true">·</span>
                        <span>{proj.fps}fps</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(proj.id)}
                      aria-label={`Delete project ${proj.name}`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative w-[310px] shrink-0 bg-[#12151C] border-r border-white/8 flex flex-col min-h-0"
    >
      {/* Full-panel drag overlay when dragging OS files over vault */}
      {isDragOver && (
        <div className="absolute inset-2 z-30 rounded-lg bg-[#0E1117]/95 border-2 border-dashed border-amber-500 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
          <CloudUpload className="w-8 h-8 text-amber-400 mb-3" />
          <p
            className="text-[14px] font-semibold text-slate-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Drop to Upload to Cloud Vault
          </p>
          <p className="text-[12px] text-slate-400 mt-1">
            MP4, WebM, MOV, PNG, JPG, MP3, WAV · Folder:{' '}
            {selectedFolder === 'All' ? 'Dailies' : selectedFolder}
          </p>
        </div>
      )}

      {/* Vault Header + Upload trigger */}
      <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2
            className="text-[13px] font-semibold text-slate-100 truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Cloud Media Vault
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5 truncate">
            Drag clips to timeline or drop files here
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-2.5 py-1.5 text-[12px] font-medium bg-[#1C212E] hover:bg-[#252B3B] text-slate-100 border border-white/10 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <CloudUpload className="w-3.5 h-3.5 text-amber-400" />
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/mp4,video/webm,video/quicktime,video/ogg,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/ogg,audio/mp4"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              const targetFolder: CloudFolder = selectedFolder === 'All' ? 'Dailies' : selectedFolder;
              onUploadFiles(e.target.files, targetFolder);
              e.target.value = '';
            }
          }}
        />
      </div>

      {/* Folder Filter Bar & Search */}
      <div className="px-4 pt-3 pb-2.5 border-b border-white/8 space-y-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search cloud media..."
            className="w-full pl-8 pr-3 py-1.5 text-[12px] bg-[#0C0F14] border border-white/10 rounded-md text-slate-200 placeholder:text-slate-500 focus:border-amber-500/60"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {FOLDERS.map((folder) => {
            const active = selectedFolder === folder;
            return (
              <button
                key={folder}
                type="button"
                onClick={() => setSelectedFolder(folder)}
                className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 ${
                  active
                    ? 'bg-[#222836] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/4'
                }`}
              >
                {folder !== 'All' &&
                  (active ? (
                    <FolderOpen className="w-3 h-3 text-amber-400" />
                  ) : (
                    <Folder className="w-3 h-3 text-slate-500" />
                  ))}
                <span>{folder}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Upload Progress List */}
      {uploads.length > 0 && (
        <div className="px-4 py-2.5 border-b border-white/8 bg-[#151923] space-y-2">
          {uploads.map((u) => (
            <div key={u.id} className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span className="truncate pr-2">{u.name}</span>
                <span className="font-mono tabular-nums text-amber-400 shrink-0">{u.progress}%</span>
              </div>
              <div className="h-1 w-full bg-[#0B0D11] rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-150"
                  style={{ width: `${u.progress}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cloud Assets List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {isLoadingAssets ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-16 rounded-md bg-[#181C25] animate-pulse" />
            ))}
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="py-10 px-4 text-center border border-dashed border-white/10 rounded-lg">
            <CloudUpload className="w-6 h-6 text-slate-500 mx-auto mb-2" />
            <p className="text-[12px] font-medium text-slate-300">No files in this view</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Drag video, image, or audio files from your desktop to upload.
            </p>
          </div>
        ) : (
          filteredAssets.map((asset) => {
            const thumbFailed = failedThumbIds[asset.id];
            return (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => handleAssetDragStart(e, asset)}
                onDoubleClick={() => onAddAssetToTimeline(asset)}
                className="group flex items-center gap-2.5 p-2 rounded-md bg-[#171B24] hover:bg-[#1E2330] border border-white/6 hover:border-white/14 transition-colors cursor-grab active:cursor-grabbing"
              >
                {/* Media Preview Thumbnail */}
                <div className="w-16 h-11 rounded bg-[#0B0D11] shrink-0 overflow-hidden relative flex items-center justify-center border border-white/6">
                  {asset.thumbnailUrl && !thumbFailed ? (
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedThumbIds((prev) => ({ ...prev, [asset.id]: true }))}
                      className="w-full h-full object-cover"
                    />
                  ) : asset.kind === 'video' ? (
                    <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center">
                      <Film className="w-4 h-4 text-sky-400" />
                    </div>
                  ) : asset.kind === 'audio' ? (
                    <div className="w-full h-full bg-gradient-to-br from-teal-950/90 to-slate-950 flex items-center justify-center">
                      <Music className="w-4 h-4 text-teal-400" />
                    </div>
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center">
                      <ImageIcon className="w-4 h-4 text-amber-400" />
                    </div>
                  )}
                </div>

                {/* Unboxed metadata (zero pill discipline) */}
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-medium text-slate-100 truncate" title={asset.name}>
                    {asset.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5 truncate">
                    <span>{formatShortDuration(asset.duration)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(asset.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    {asset.isSample ? (
                      <span className="font-sans text-slate-500">{asset.folder}</span>
                    ) : (
                      <select
                        aria-label={`Folder for ${asset.name}`}
                        value={asset.folder}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onMoveAssetFolder(asset.id, e.target.value as CloudFolder)}
                        className="font-sans text-[11px] bg-transparent text-slate-400 hover:text-amber-300 cursor-pointer focus:bg-[#0B0D11] rounded"
                      >
                        <option value="Dailies">Dailies</option>
                        <option value="B-Roll">B-Roll</option>
                        <option value="Audio">Audio</option>
                        <option value="Exports">Exports</option>
                      </select>
                    )}
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAddAssetToTimeline(asset)}
                    title="Append to timeline"
                    aria-label={`Add ${asset.name} to timeline`}
                    className="p-1.5 rounded text-slate-400 hover:text-amber-400 hover:bg-white/6 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  {!asset.isSample && (
                    <button
                      type="button"
                      onClick={() => onDeleteAsset(asset.id)}
                      title="Delete from Cloud Vault"
                      aria-label={`Delete ${asset.name}`}
                      className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-white/6 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Cloud Storage Quota Footer */}
      <div className="px-4 py-2.5 border-t border-white/8 bg-[#0F1218]">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Cloud Vault Storage</span>
          <span className="font-mono tabular-nums text-slate-300">
            {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 w-full bg-[#1C212D] rounded-full overflow-hidden">
          <div
            className="h-full bg-amber-500/85 rounded-full transition-[width] duration-300"
            style={{ width: `${usedPercent}%` }}
          />
        </div>
      </div>
    </aside>
  );
}
