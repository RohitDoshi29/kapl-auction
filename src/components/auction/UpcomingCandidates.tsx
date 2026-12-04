import { useMemo } from 'react';
import { PlayerRecord } from '@/lib/cricketTypes';
import { formatMoney, formatPlayerRole, formatAgeGroup, inferAgeGroup } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface UpcomingCandidatesProps {
  playerPool: PlayerRecord[];
  currentPlayerId?: string;
}

export function UpcomingCandidates({ playerPool, currentPlayerId }: UpcomingCandidatesProps) {
  const upcomingCandidates = useMemo(() => {
    if (!playerPool || playerPool.length === 0) return [];
    return playerPool
      .filter((p) => p.auctionStatus === 'pending' && p.id !== currentPlayerId)
      .slice(0, 5);
  }, [playerPool, currentPlayerId]);

  if (upcomingCandidates.length === 0) return null;

  return (
    <Card className="border border-white/10 bg-card/85 backdrop-blur-md rounded-2xl shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-bold flex items-center gap-2">
          <span className="text-amber-400">⏭️</span> Upcoming Candidates
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="space-y-2">
          {upcomingCandidates.map((player, index) => (
            <div key={player.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.02] border border-white/5 hover:bg-white/[0.04] transition-colors">
              <span className="w-6 text-center text-xs font-bold text-amber-400/80">{index + 1}.</span>
              <Avatar className="w-8 h-8 border border-white/10 shrink-0 shadow-xs">
                <AvatarImage src={player.photoUrl || undefined} alt={player.name} loading="lazy" className="object-cover" />
                <AvatarFallback className="bg-amber-500/10 text-amber-400 text-xs font-black">
                  {(player.name || 'P').slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-foreground truncate">{player.name}</p>
                <p className="text-[11px] text-muted-foreground truncate capitalize">
                  {formatPlayerRole(player.role)} • {formatAgeGroup(inferAgeGroup(player.tournamentId, player.gender, player.ageGroup))} • Base: {formatMoney(player.basePrice)}
                </p>
              </div>
              <Badge variant="outline" className="text-[10px] text-muted-foreground border-white/15">
                PENDING
              </Badge>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}