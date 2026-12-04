import { PlayerRecord, Team, PlayerRole } from '@/lib/cricketTypes';
import { formatAgeGroup, formatPlayerExperience, formatPlayerRole, formatMoney, getPlayerStatusLabel, inferAgeGroup } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { TeamBadge } from '@/components/cricket/TeamBadge';
import { PlayerHighlights } from '@/components/auction/PlayerHighlights';
import { CheckCircle2, XCircle, Sparkles, Wallet, User, Crown, Users, Clock, ArrowRight, Eye, AlertTriangle, Trophy, UserPlus, Radio, ShieldAlert } from 'lucide-react';

interface PlayerProfileCardProps {
  player: PlayerRecord;
  tournamentId: string;
  playerPool: PlayerRecord[];
  teams: Team[];
  assignedTeam?: Team;
  isSold: boolean;
  isUnsold: boolean;
}

export function getRoleBadge(role: PlayerRole) {
  switch (role) {
    case 'all_rounder':
      return <Badge className="bg-amber-500/20 text-amber-400 border border-amber-500/30 font-bold">👑 ALL-ROUNDER</Badge>;
    case 'batter':
      return <Badge className="bg-blue-500/20 text-blue-400 border border-blue-500/30 font-bold">🏏 BATTER</Badge>;
    case 'bowler':
      return <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold">⚡ BOWLER</Badge>;
    case 'wicket_keeper':
      return <Badge className="bg-purple-500/20 text-purple-400 border border-purple-500/30 font-bold">🧤 WICKET-KEEPER</Badge>;
  }
}

export function PlayerProfileCard({
  player,
  tournamentId,
  playerPool,
  teams,
  assignedTeam,
  isSold,
  isUnsold,
}: PlayerProfileCardProps) {

  return (
    <div className="flex flex-col items-center text-center space-y-4 border-b lg:border-b-0 lg:border-r border-white/10 pb-6 lg:pb-0 lg:pr-6">
      <div className="relative">
        <Avatar className="w-28 h-28 sm:w-36 sm:h-36 md:w-44 md:h-44 border-4 border-amber-500/30 shadow-2xl rounded-full">
          <AvatarImage
            src={player.photoUrl || undefined}
            alt={player.name}
            className="object-cover"
            {...({ fetchpriority: 'high' } as Record<string, string>)}
          />
          <AvatarFallback className="bg-amber-500/10 text-amber-400 text-3xl sm:text-4xl md:text-5xl font-black">
            {(player.name || 'P').slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        {player.jerseyNumber && (
          <Badge className="absolute bottom-1 right-2 bg-slate-950 border border-amber-400 text-amber-300 font-mono text-xs font-black px-2 py-0.5 rounded-full">
            #{player.jerseyNumber}
          </Badge>
        )}
      </div>

      <div className="w-full min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-center gap-1.5">
          {getRoleBadge(player.role)}
          <Badge variant="outline" className="text-[10px] font-bold border-white/15 bg-white/[0.04]">
            {formatAgeGroup(inferAgeGroup(player.tournamentId || tournamentId, player.gender, player.ageGroup))}
          </Badge>
          <Badge
            variant="outline"
            className={`text-[10px] font-bold ${
              getPlayerStatusLabel(player.playerStatus, player.experience) === 'Old Player'
                ? 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10'
                : 'border-white/15 text-muted-foreground bg-white/[0.04]'
            }`}
          >
            {getPlayerStatusLabel(player.playerStatus, player.experience)}
          </Badge>
          {formatPlayerExperience(player.experience) && (
            <Badge variant="outline" className="text-[10px] font-semibold border-amber-500/30 text-amber-300 bg-amber-500/10">
              {formatPlayerExperience(player.experience)}
            </Badge>
          )}
        </div>
        <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-foreground tracking-tight break-words">
          {player.name}
        </h2>
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground mt-2">
          {player.battingStyle && (
            <span className="bg-white/[0.04] border border-white/10 px-2.5 py-1 rounded-md font-medium">
              🏏 {player.battingStyle}
            </span>
          )}
          {player.bowlingStyle && (
            <span className="bg-white/[0.04] border border-white/10 px-2.5 py-1 rounded-md font-medium">
              ⚡ {player.bowlingStyle}
            </span>
          )}
          {player.previousTeam && (
            <span className="bg-amber-500/10 border border-amber-500/25 text-amber-300 px-2.5 py-1 rounded-md font-semibold">
              🏟️ Prev: {player.previousTeam}
            </span>
          )}
        </div>
      </div>

      {/* BASE VALUE / PRICE PROMINENT DISPLAY */}
      <div className="w-full bg-gradient-to-br from-amber-500/15 via-amber-500/5 to-transparent border border-amber-500/30 rounded-2xl p-4 flex items-center justify-around text-center shadow-inner">
        <div>
          <span className="text-[10px] text-amber-400/90 uppercase font-bold tracking-wider block">
            Current Player Base Value
          </span>
          <span className="text-2xl md:text-3xl font-black text-amber-400 font-mono">
            {formatMoney(player.basePrice)}
          </span>
        </div>
        <div className="h-10 w-px bg-white/10" />
        <div>
          <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">
            Auction Status
          </span>
          <span
            className={`text-xs font-black uppercase tracking-wider ${
              isSold ? 'text-emerald-400' : isUnsold ? 'text-destructive' : 'text-amber-400'
            }`}
          >
            {player.auctionStatus}
          </span>
        </div>
      </div>

      {/* Tournament Meta Pill */}
      <div className="w-full text-xs text-muted-foreground bg-white/[0.02] p-3 rounded-xl border border-white/5 text-left space-y-1">
        <div className="flex justify-between items-center text-[11px]">
          <span>Tournament League:</span>
          <span className="font-semibold text-foreground">KAPL Season 3.0</span>
        </div>
        <div className="flex justify-between items-center text-[11px]">
          <span>Candidate Pool:</span>
          <span className="font-semibold text-amber-400 capitalize">{formatPlayerRole(player.role)} ({playerPool.length} Pool)</span>
        </div>
        <div className="flex justify-between items-center text-[11px]">
          <span>Player History:</span>
          <span className="font-semibold text-foreground">
            {getPlayerStatusLabel(player.playerStatus, player.experience)}
            {formatPlayerExperience(player.experience) ? ` (${formatPlayerExperience(player.experience)})` : ''}
          </span>
        </div>
        {player.previousTeam && (
          <div className="flex justify-between items-center text-[11px]">
            <span>Previous Team:</span>
            <span className="font-semibold text-amber-300">{player.previousTeam}</span>
          </div>
        )}
      </div>

      <PlayerHighlights player={player} />
    </div>
  );
}