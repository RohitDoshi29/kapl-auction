import { useMemo } from 'react';
import { AgeSectionFilter } from '@/lib/cricketTypes';
import { AGE_BRACKET_SECTIONS, getAgeBracketStats } from '@/lib/utils';

interface AgeSectionSelectorProps {
  players: ReadonlyArray<{
    age?: number | null;
    ageGroup?: string | null;
    tournamentId?: string | null;
    gender?: string | null;
    auctionStatus?: string;
  }>;
  selectedBracket: AgeSectionFilter;
  onSelectBracket: (bracket: AgeSectionFilter) => void;
  showSoldProgress?: boolean;
  label?: string;
  className?: string;
}

/**
 * Shared Age Section selector (All Ages, 9-13, 13-18, 18+) used across
 * Player Auction spotlight, player pool lists, and Admin queue controls.
 */
export function AgeSectionSelector({
  players,
  selectedBracket,
  onSelectBracket,
  showSoldProgress = false,
  label = 'Age Section:',
  className = '',
}: AgeSectionSelectorProps) {
  const stats = useMemo(() => getAgeBracketStats(players), [players]);
  const totalCount = players.length;
  const totalSold =
    stats['9-13'].sold + stats['13-18'].sold + stats['18+'].sold;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {label && (
        <span className="text-[11px] font-bold text-muted-foreground mr-0.5 shrink-0">
          {label}
        </span>
      )}
      <button
        type="button"
        onClick={() => onSelectBracket('all')}
        className={`px-2.5 py-1.5 sm:py-1 rounded-xl text-[11px] font-bold transition-all touch-manipulation whitespace-nowrap ${
          selectedBracket === 'all'
            ? 'bg-amber-500 text-slate-950 font-black shadow-sm'
            : 'bg-white/[0.04] text-muted-foreground hover:text-foreground border border-white/10'
        }`}
      >
        All Ages ({totalCount})
        {showSoldProgress && totalCount > 0 ? ` • ${totalSold} sold` : ''}
      </button>

      {AGE_BRACKET_SECTIONS.map((section) => {
        const s = stats[section.id];
        const isActive = selectedBracket === section.id;
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => onSelectBracket(section.id)}
            title={section.description}
            className={`px-2.5 py-1.5 sm:py-1 rounded-xl text-[11px] font-bold transition-all touch-manipulation whitespace-nowrap ${
              isActive
                ? 'bg-amber-500 text-slate-950 font-black shadow-sm ring-1 ring-amber-300/60'
                : 'bg-white/[0.04] text-muted-foreground hover:text-foreground border border-white/10'
            }`}
          >
            {section.label} ({s.total})
            {showSoldProgress && s.total > 0 ? ` • ${s.sold} sold` : ''}
          </button>
        );
      })}
    </div>
  );
}
