import type { LeftPanelTab } from '../types/editor';

interface TopBarProps {
  activeLeftTab: LeftPanelTab;
  onSelectLeftTab: (tab: LeftPanelTab) => void;
  onFocusEffects: () => void;
  effectsFocused: boolean;
  onOpenExport: () => void;
}

export function TopBar({
  activeLeftTab,
  onSelectLeftTab,
  onFocusEffects,
  effectsFocused,
  onOpenExport,
}: TopBarProps) {
  const navItems: { id: string; label: string; active: boolean; onClick: () => void }[] = [
    {
      id: 'vault',
      label: 'Media Vault',
      active: activeLeftTab === 'vault' && !effectsFocused,
      onClick: () => onSelectLeftTab('vault'),
    },
    {
      id: 'titles',
      label: 'Titles',
      active: activeLeftTab === 'titles' && !effectsFocused,
      onClick: () => onSelectLeftTab('titles'),
    },
    {
      id: 'effects',
      label: 'Color & FX',
      active: effectsFocused,
      onClick: onFocusEffects,
    },
    {
      id: 'projects',
      label: 'Projects',
      active: activeLeftTab === 'projects' && !effectsFocused,
      onClick: () => onSelectLeftTab('projects'),
    },
  ];

  return (
    <header className="h-13 shrink-0 bg-[#0E1117] border-b border-white/8 px-6 flex items-center justify-between gap-8 select-none">
      {/* Zone 1: Single text element wordmark */}
      <span
        className="text-[17px] font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        SlateCut
      </span>

      {/* Zone 2: Clean single-line text navigation links */}
      <nav aria-label="Workspace sections" className="flex items-center gap-7">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={`relative py-3.5 text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
              item.active ? 'text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
            {item.active && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] bg-amber-500" aria-hidden="true" />
            )}
          </button>
        ))}
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          className="px-4 py-1.5 text-[13px] font-semibold bg-amber-500 hover:bg-amber-400 text-[#0B0D11] rounded-md transition-colors duration-150 whitespace-nowrap shrink-0"
        >
          Export Video
        </button>
      </div>
    </header>
  );
}
