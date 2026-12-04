import { Sparkles, Trophy, Wallet, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatMoney } from '@/lib/utils';
import { Team } from '@/lib/cricketTypes';

interface AuctionCompletedBannerProps {
  playerPool: any[];
  teams: Team[];
}

export function AuctionCompletedBanner({ playerPool, teams }: AuctionCompletedBannerProps) {
  const isAllSold = playerPool.length > 0 && playerPool.every((p) => p.auctionStatus === 'sold');
  if (!isAllSold) return null;

  const auctionTotals = {
    totalInitialPurse: (teams || []).reduce((sum, t) => sum + (t.initialPurse || 10000), 0),
    totalSpent: (teams || []).reduce(
      (sum, t) => sum + (t.players || []).reduce((pSum, p) => pSum + (Number(p.soldPrice) || 0), 0),
      0
    ),
    activeTeamsCount: (teams || []).filter((t) => (t.players || []).length > 0).length,
  };

  return (
    <div className="relative overflow-hidden bg-gradient-to-r from-amber-500/20 via-yellow-500/15 to-emerald-500/20 border-2 border-amber-500/40 rounded-3xl p-4 md:p-5 shadow-2xl backdrop-blur-xl animate-fade-in">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-yellow-600 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/25 shrink-0">
            <Trophy className="w-6 h-6 text-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base md:text-lg font-black text-foreground tracking-tight">
                KAPL 3.0 Mega Auction Completed!
              </h2>
              <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-black">
                {playerPool.filter(p => p.auctionStatus === 'sold').length}/{playerPool.length} SOLD
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              All {playerPool.length} players in this division pool have been drafted.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono self-end sm:self-auto">
          <div className="text-right">
            <div className="text-[10px] text-muted-foreground uppercase font-sans">Total Purse Spent</div>
            <div className="font-bold text-emerald-400 font-mono">
              {formatMoney(auctionTotals.totalSpent)} / {formatMoney(auctionTotals.totalInitialPurse)}
            </div>
          </div>
          <div className="h-8 w-px bg-white/10" />
          <div className="text-right">
            <div className="text-[10px] text-muted-foreground uppercase font-sans">Active Teams</div>
            <div className="font-bold text-amber-400">
              {auctionTotals.activeTeamsCount} of {teams.length}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}