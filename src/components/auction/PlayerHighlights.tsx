import { FileText, Trophy } from 'lucide-react';
import { PlayerRecord, PlayerRole } from '@/lib/cricketTypes';
import { formatMultilineInline } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

const ROLE_BADGE_MAP: Record<PlayerRole, { label: string; className: string }> = {
  all_rounder: {
    label: '👑 ALL-ROUNDER',
    className: 'bg-amber-500/20 text-amber-400 border border-amber-500/30 font-bold',
  },
  batter: {
    label: '🏏 BATTER',
    className: 'bg-blue-500/20 text-blue-400 border border-blue-500/30 font-bold',
  },
  bowler: {
    label: '⚡ BOWLER',
    className: 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold',
  },
  wicket_keeper: {
    label: '🧤 WICKET-KEEPER',
    className: 'bg-purple-500/20 text-purple-400 border border-purple-500/30 font-bold',
  },
};

/**
 * Renders a consistent styled role pill across auction stages and Big Screen TV.
 */
export function PlayerRoleBadge({ role }: { role?: PlayerRole | null }) {
  const cfg = ROLE_BADGE_MAP[role || 'all_rounder'] || ROLE_BADGE_MAP.all_rounder;
  return <Badge className={cfg.className}>{cfg.label}</Badge>;
}

interface PlayerHighlightsProps {
  player: Pick<PlayerRecord, 'playerNotes' | 'pastAchievements' | 'bio'>;
  variant?: 'tv' | 'panel';
  className?: string;
}

/**
 * Displays normalized Player Note and Past Achievements panels when present on a player record.
 */
export function PlayerHighlights({
  player,
  variant = 'panel',
  className = '',
}: PlayerHighlightsProps) {
  const playerNote = formatMultilineInline(player.playerNotes || player.bio);
  const pastAchievement = formatMultilineInline(player.pastAchievements);

  if (!playerNote && !pastAchievement) {
    return null;
  }

  const isTv = variant === 'tv';
  const gridCols = isTv && playerNote && pastAchievement ? 'max-w-2xl sm:grid-cols-2' : isTv ? 'max-w-xl' : '';

  return (
    <div
      className={`w-full grid grid-cols-1 gap-2 text-left shrink-0 ${gridCols} ${className}`}
    >
      {playerNote && (
        <div
          className={`rounded-2xl border border-cyan-500/30 bg-cyan-500/[0.07] backdrop-blur-sm min-w-0 ${
            isTv ? 'px-3.5 py-2' : 'p-3'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-cyan-300 mb-0.5">
            <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
            Player Note
          </span>
          <p
            className={`leading-snug text-slate-100/95 font-medium break-words ${
              isTv ? 'text-xs sm:text-[13px] line-clamp-3' : 'text-xs'
            }`}
          >
            {playerNote}
          </p>
        </div>
      )}
      {pastAchievement && (
        <div
          className={`rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] backdrop-blur-sm min-w-0 ${
            isTv ? 'px-3.5 py-2' : 'p-3'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-300 mb-0.5">
            <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
            Past Achievements
          </span>
          <p
            className={`leading-snug text-amber-50/95 font-medium break-words ${
              isTv ? 'text-xs sm:text-[13px] line-clamp-3' : 'text-xs'
            }`}
          >
            {pastAchievement}
          </p>
        </div>
      )}
    </div>
  );
}
