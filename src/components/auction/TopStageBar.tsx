import { Gavel, ChevronLeft, ChevronRight, Sparkles, Wallet, Crown, Radio, Tv } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatMoney } from '@/lib/utils';
import { Team } from '@/lib/cricketTypes';

interface TopStageBarProps {
  isAdmin: boolean;
  userOwnedTeam: Team | null;
  onPrev: () => void;
  onNext: () => void;
  onProjectorMode: () => void;
}

export function TopStageBar({
  isAdmin,
  userOwnedTeam,
  onPrev,
  onNext,
  onProjectorMode,
}: TopStageBarProps) {
  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between bg-card/85 backdrop-blur-md border border-white/10 rounded-2xl p-2.5 px-3 sm:px-4 shadow-sm gap-2">
      <div className="flex items-center justify-between sm:justify-start gap-2">
        {isAdmin ? (
          <>
            <Button variant="ghost" size="sm" onClick={onPrev} className="gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground min-h-[44px] touch-manipulation">
              <ChevronLeft className="w-4 h-4" /> <span className="hidden sm:inline">Previous</span><span className="sm:hidden">Prev</span>
            </Button>

            <span className="text-xs font-black text-muted-foreground uppercase tracking-wider sm:hidden">
              Podium
            </span>

            <Button variant="ghost" size="sm" onClick={onNext} className="gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground sm:hidden min-h-[44px] touch-manipulation">
              Next <ChevronRight className="w-4 h-4" />
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-black tracking-wide">
              <Radio className="w-3.5 h-3.5 animate-pulse text-emerald-400" /> LIVE STAGE
            </span>
            <span className="text-[11px] text-muted-foreground hidden sm:inline">Official Broadcast</span>
          </div>
        )}
      </div>

      <div className="hidden sm:flex items-center gap-2">
        <span className="text-xs font-black text-muted-foreground uppercase tracking-wider">
          Spotlight Podium
        </span>
        {userOwnedTeam && (
          <Badge className="bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-black gap-1">
            <Crown className="w-3 h-3 text-amber-400" />
            My Franchise: {userOwnedTeam.name} (Purse: {formatMoney(userOwnedTeam.remainingPurse ?? 10000)})
          </Badge>
        )}
      </div>

      {userOwnedTeam && (
        <div className="flex sm:hidden items-center justify-center">
          <Badge className="bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-black gap-1">
            <Crown className="w-3 h-3 text-amber-400" />
            {userOwnedTeam.name} — {formatMoney(userOwnedTeam.remainingPurse ?? 10000)}
          </Badge>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onProjectorMode}
          className="h-8 text-xs font-bold gap-1.5 border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
        >
          <Tv className="w-3.5 h-3.5 text-amber-400" />
          Big Screen TV
        </Button>

        {isAdmin && (
          <Button variant="ghost" size="sm" onClick={onNext} className="hidden sm:inline-flex gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
            Next Candidate <ChevronRight className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}