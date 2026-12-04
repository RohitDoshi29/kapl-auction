import { useState, useEffect, useMemo } from 'react';
import { PlayerRecord, Team, AuctionState } from '@/lib/cricketTypes';
import { formatMoney, isEmailTeamOwner } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { TeamBadge } from '@/components/cricket/TeamBadge';
import { Wallet, Users, Target, ShieldAlert, Crown, Sparkles, Radio, Gavel } from 'lucide-react';

interface OwnerAnalyticsPanelProps {
  player: PlayerRecord;
  teams: Team[];
  isAdmin: boolean;
  tournamentId: string;
  currentBid?: number;
  activeStatePlayerId?: string | null,
  auctionStatus?: AuctionState['status'],
  highestBidderTeamId?: string | null,
  cleanUserEmail: string,
  userOwnedTeam: Team | null,
  activeOwnerTeamId: string,
  setActiveOwnerTeamId: (id: string) => void,
}

export function OwnerAnalyticsPanel({
  player,
  teams,
  isAdmin,
  tournamentId,
  currentBid,
  highestBidderTeamId,
  cleanUserEmail,
  userOwnedTeam,
  activeOwnerTeamId,
  setActiveOwnerTeamId,
}: OwnerAnalyticsPanelProps) {
  const inspectedTeam = useMemo(() => {
    return (teams || []).find((t) => t.id === activeOwnerTeamId) || userOwnedTeam || teams?.[0];
  }, [teams, activeOwnerTeamId, userOwnedTeam]);

  const assignedTeam = (teams || []).find((t) => t.id === player?.teamId);
  const isSold = player?.auctionStatus === 'sold';
  const isUnsold = player?.auctionStatus === 'unsold';

  const squadPlayers = inspectedTeam?.players || [];
  const initialPurse = inspectedTeam?.initialPurse || 10000;
  const spentFromSquad = squadPlayers.reduce((acc: number, p: any) => acc + (Number(p.soldPrice) || 0), 0);
  const remainingPurse = inspectedTeam?.remainingPurse !== undefined && inspectedTeam?.remainingPurse !== null
    ? (squadPlayers.length === 0 ? initialPurse : inspectedTeam.remainingPurse)
    : Math.max(0, initialPurse - spentFromSquad);
  const spentPurse = Math.max(0, initialPurse - remainingPurse);
  const spentPercent = Math.min(100, Math.round((spentPurse / initialPurse) * 100));

  const maxSquadSize = inspectedTeam?.maxSquadSize || 10;
  const currentSquadCount = squadPlayers.length;
  const openSlots = Math.max(0, maxSquadSize - currentSquadCount);

  const minBasePrice = 100;
  const maxSafeBid = Math.max(0, remainingPurse - Math.max(0, openSlots - 1) * minBasePrice);

  const battersCount = squadPlayers.filter((p: any) => p.role === 'batter').length;
  const bowlersCount = squadPlayers.filter((p: any) => p.role === 'bowler').length;
  const allRoundersCount = squadPlayers.filter((p: any) => p.role === 'all_rounder').length;
  const keepersCount = squadPlayers.filter((p: any) => p.role === 'wicket_keeper').length;

  const isViewerTheOwner = Boolean(
    cleanUserEmail && isEmailTeamOwner(inspectedTeam, cleanUserEmail)
  );

  // Keep activeOwnerTeamId synced if user owns a team or division changes
  useEffect(() => {
    if (userOwnedTeam) {
      setActiveOwnerTeamId(userOwnedTeam.id);
    } else if ((teams || []).length > 0 && (!activeOwnerTeamId || !(teams || []).some((t) => t.id === activeOwnerTeamId))) {
      setActiveOwnerTeamId(teams[0].id);
    }
  }, [userOwnedTeam, teams, activeOwnerTeamId, setActiveOwnerTeamId]);

  return (
    <div className="space-y-4 bg-gradient-to-br from-card via-card/95 to-amber-950/10 border border-white/10 rounded-2xl p-5 shadow-md">
      {/* Hub Header & Franchise Selector */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-center gap-3">
          <TeamBadge team={inspectedTeam} size="md" showName={false} />
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-black text-lg text-foreground">
                {inspectedTeam?.name}
              </h4>
              {isViewerTheOwner ? (
                <Badge className="bg-amber-500 text-slate-950 font-black text-[10px] gap-1 shadow-xs">
                  <Crown className="w-3 h-3" /> YOUR FRANCHISE
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] font-semibold border-white/20">
                  Group {inspectedTeam?.group}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Owner: <span className="font-semibold text-foreground">{inspectedTeam?.ownerName || 'Designated by Admin'}</span>
              {inspectedTeam?.captainName && ` • Captain: ${inspectedTeam.captainName}`}
            </p>
          </div>
        </div>

        {/* Switch Team to inspect */}
        {teams.length > 1 && (
          <div className="flex items-center gap-1.5 self-end sm:self-auto">
            <span className="text-[11px] text-muted-foreground">Inspect:</span>
            <select
              value={activeOwnerTeamId}
              onChange={(e) => setActiveOwnerTeamId(e.target.value)}
              className="bg-white/[0.04] text-xs font-bold rounded-lg px-2.5 py-1.5 border border-white/10 text-foreground"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id} className="bg-slate-900 text-foreground">
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 1. Live Wallet & Money Statistics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Remaining Purse */}
        <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-left space-y-1">
          <span className="text-[10px] text-muted-foreground uppercase font-bold flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5 text-amber-400" />
            Wallet Purse Left
          </span>
          <p className="font-mono font-black text-xl text-amber-400">
            {formatMoney(remainingPurse)}
          </p>
          <span className="text-[10px] text-muted-foreground block">
            Initial: {formatMoney(initialPurse)}
          </span>
        </div>

        {/* Max Permissible Bid */}
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-left space-y-1">
          <span className="text-[10px] text-amber-300 uppercase font-black flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            Max Safe Bid
          </span>
          <p className="font-mono font-black text-xl text-amber-300">
            {formatMoney(maxSafeBid)}
          </p>
          <span className="text-[10px] text-amber-400/80 block">
            Reserves ₹100/slot ({openSlots} open)
          </span>
        </div>

        {/* Purse Spent */}
        <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-left space-y-1.5">
          <div className="flex justify-between items-center text-[10px] font-bold text-muted-foreground uppercase">
            <span>Purse Spent</span>
            <span>{spentPercent}%</span>
          </div>
          <p className="font-mono font-black text-lg text-foreground">
            {formatMoney(spentPurse)}
          </p>
          <Progress value={spentPercent} className="h-1.5" />
        </div>

        {/* Squad Count */}
        <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-left space-y-1">
          <span className="text-[10px] text-muted-foreground uppercase font-bold flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            Squad Quota
          </span>
          <p className="font-mono font-black text-xl text-foreground">
            {currentSquadCount} / {maxSquadSize}
          </p>
          <span className="text-[10px] text-emerald-400 font-semibold block">
            {openSlots} Slots Open
          </span>
        </div>
      </div>

      {/* 1.5 LIVE AUCTION STAGE MONITOR (SPECTATORS & NON-ADMIN VIEWERS) */}
      {!isAdmin && player && (
        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              <span className="font-black text-xs sm:text-sm text-foreground uppercase tracking-wider">
                Live Stage Monitor
              </span>
            </div>
            <Badge className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-black self-start sm:self-auto">
              Live Feed Sync
            </Badge>
          </div>

          {highestBidderTeamId ? (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">
                  Current Highest Bid
                </span>
                <span className="text-xl sm:text-2xl font-black font-mono text-amber-300">
                  {formatMoney(currentBid || player.basePrice || 100)}
                </span>
              </div>
              <div className="text-right">
                <Badge className="bg-amber-500 text-slate-950 font-black text-xs gap-1.5 px-2.5 py-1">
                  <Crown className="w-3.5 h-3.5" />
                  {teams.find((t) => t.id === highestBidderTeamId)?.name || 'Franchise'}
                </Badge>
                <span className="text-[10px] text-emerald-400 font-bold block mt-1">
                  Leading Bidder
                </span>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                  Opening Base Price
                </span>
                <span className="text-lg font-black font-mono text-foreground">
                  {formatMoney(player.basePrice || 100)}
                </span>
              </div>
              <span className="text-[11px] text-amber-400 font-semibold flex items-center gap-1.5">
                <Gavel className="w-3.5 h-3.5 animate-pulse" />
                {isSold ? 'Auction Concluded' : isUnsold ? 'Candidate Passed' : 'Awaiting Auctioneer Call'}
              </span>
            </div>
          )}

          <div className="p-2.5 rounded-xl bg-amber-500/[0.04] border border-amber-500/15 text-[11px] text-muted-foreground flex items-center gap-2">
            <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              {isSold
                ? `SOLD to ${assignedTeam?.name} for ${formatMoney(player.soldPrice || player.basePrice)}`
                : isUnsold
                ? 'Player marked unsold by auctioneer'
                : 'Live bid updates will appear here as the auction progresses'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}