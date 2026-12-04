import { useState, useEffect, useMemo } from 'react';
import { PlayerRecord, Team, AuctionState } from '@/lib/cricketTypes';
import { formatMoney } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Gavel, ChevronLeft, ChevronRight, CheckCircle2, XCircle, Sparkles, Wallet, RotateCcw, User, Crown, Users, Clock, ArrowRight, Eye, AlertTriangle, ShieldAlert, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { QUICK_BID_INCREMENTS, useLiveBidSync } from '@/hooks/useLiveBidSync';

interface AdminDecisionPanelProps {
  player: PlayerRecord;
  teams: Team[];
  isAdmin: boolean;
  tournamentId: string;
  currentBid?: number;
  activeStatePlayerId?: string | null;
  auctionStatus?: AuctionState['status'];
  highestBidderTeamId?: string | null;
  onSyncLiveBid?: (amount: number, expectedPlayerId?: string) => Promise<void> | void;
  onDecideSold?: (playerId: string, teamId: string, amount: number) => void;
  onDecideUnsold?: (playerId: string) => void;
  onRevert?: (playerId: string) => void;
  salesHistory?: any[];
  autoAdvanceCountdown?: number | null;
  onCancelAutoAdvance?: () => void;
  selectedTeamId: string;
  setSelectedTeamId: (id: string) => void;
  setActiveOwnerTeamId: (id: string) => void;
}

export function AdminDecisionPanel({
  player,
  teams = [],
  isAdmin,
  tournamentId = 'kapl-3-mens',
  currentBid,
  activeStatePlayerId,
  highestBidderTeamId,
  onSyncLiveBid,
  onDecideSold = () => {},
  onDecideUnsold = () => {},
  onRevert = () => {},
  salesHistory = [],
  autoAdvanceCountdown = null,
  onCancelAutoAdvance,
  selectedTeamId,
  setSelectedTeamId,
  setActiveOwnerTeamId,
}: AdminDecisionPanelProps) {
  const {
    bidAmount: soldAmount,
    incrementBid,
    resetToBasePrice,
    handleInputChange,
    commitInput,
    cancelPendingSync,
  } = useLiveBidSync({
    player,
    syncedCurrentBid: currentBid,
    activeStatePlayerId,
    onSyncLiveBid,
  });

  // Keep valid team selection synced without resetting bid amount on team selection
  useEffect(() => {
    if (player?.teamId && (teams || []).some((t) => t.id === player.teamId)) {
      setSelectedTeamId(player.teamId);
    }
  }, [player?.id, player?.teamId, teams, setSelectedTeamId]);

  useEffect(() => {
    if ((teams || []).length > 0 && (!selectedTeamId || !(teams || []).some((t) => t.id === selectedTeamId))) {
      setSelectedTeamId(teams[0].id);
    }
  }, [teams, selectedTeamId, setSelectedTeamId]);

  // Sync admin decision team when a live bid specifies highestBidderTeamId
  useEffect(() => {
    if (highestBidderTeamId && (teams || []).some((t) => t.id === highestBidderTeamId)) {
      setSelectedTeamId(highestBidderTeamId);
    }
  }, [highestBidderTeamId, teams, setSelectedTeamId]);

  const fallbackTeam: Team = {
    id: 'placeholder',
    name: 'Franchise Hub',
    group: 'A',
    logo: null,
    primaryColor: '0 84% 60%',
    players: [],
    playerCount: 0,
    initialPurse: 10000,
    remainingPurse: 10000,
    maxSquadSize: 10,
  };

  const selectedTeam = (teams || []).find((t) => t.id === selectedTeamId) || teams?.[0] || fallbackTeam;
  const isSold = player?.auctionStatus === 'sold';
  const isUnsold = player?.auctionStatus === 'unsold';

  const handleConfirmSale = () => {
    if (!player) return;
    if (isSold) {
      toast.error('This candidate is already marked SOLD. Click Revert to refund first.');
      return;
    }
    if (!selectedTeamId) {
      toast.error('Please select a winning franchise for this candidate');
      return;
    }
    const targetTeam = (teams || []).find((t) => t.id === selectedTeamId);
    if (!targetTeam) return;

    const targetSquad = targetTeam.players?.length || 0;
    const targetMaxSquad = targetTeam.maxSquadSize || 10;
    if (targetSquad >= targetMaxSquad) {
      toast.error(`Squad Full: ${targetTeam.name} already has ${targetSquad}/${targetMaxSquad} players.`);
      return;
    }

    const targetPurse = targetTeam.remainingPurse !== undefined && targetSquad === 0
      ? (targetTeam.initialPurse || 10000)
      : (targetTeam.remainingPurse ?? 10000);

    if (soldAmount > targetPurse) {
      toast.error(`Purse Deficit: ${targetTeam.name} has only ${formatMoney(targetPurse)} left, but sold price is ${formatMoney(soldAmount)}.`);
      return;
    }

    if (soldAmount < player.basePrice) {
      toast.error(`Sold amount cannot be less than base price (${formatMoney(player.basePrice)})`);
      return;
    }
    cancelPendingSync();
    onDecideSold(player.id, selectedTeamId, soldAmount);
  };

  const selSquadCount = selectedTeam?.players?.length || 0;
  const selMaxSquad = selectedTeam?.maxSquadSize || 10;
  const isSelFull = selSquadCount >= selMaxSquad;
  const selPurse = selectedTeam?.remainingPurse !== undefined && selSquadCount === 0
    ? (selectedTeam.initialPurse || 10000)
    : (selectedTeam.remainingPurse ?? 10000);
  const canSelAfford = selPurse >= soldAmount;
  const isHammerBlocked = isSold || isSelFull || !canSelAfford;

  if (!isAdmin) return null;

  return (
    <div className="space-y-4 bg-card/90 border border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-lg">
      <div>
        <h3 className="text-base sm:text-lg font-black flex flex-wrap items-center gap-2 text-foreground">
          <Gavel className="w-5 h-5 text-amber-400 shrink-0" />
          <span>Auctioneer Decision Console</span>
          <Badge className="bg-amber-500/20 text-amber-400 text-[10px] font-black">
            Admin Only
          </Badge>
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Award the player to the winning franchise or pass as unsold. Real-time syncs to all devices.
        </p>
      </div>

      {/* Step 1: Select Winning Team */}
      <div className="space-y-2">
        <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex flex-wrap items-center justify-between gap-1">
          <span>1. Select Winning Team</span>
          {selectedTeam && (
            <span className="text-amber-400 font-bold font-mono text-[11px]">
              Purse: {formatMoney(selectedTeam.remainingPurse ?? 10000)} • Squad: {selectedTeam.players?.length || 0}/10
            </span>
          )}
        </Label>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {teams.map((t) => {
            const isSelected = t.id === selectedTeamId;
            const tSquadCount = t.players?.length || 0;
            const tMaxSquad = t.maxSquadSize || 10;
            const isFull = tSquadCount >= tMaxSquad;
            const tPurse = t.remainingPurse !== undefined && tSquadCount === 0
              ? (t.initialPurse || 10000)
              : (t.remainingPurse ?? 10000);
            const canAfford = tPurse >= soldAmount;

            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedTeamId(t.id);
                  setActiveOwnerTeamId(t.id);
                }}
                className={`flex flex-col items-center justify-center p-2.5 min-h-[56px] rounded-xl border text-center transition-all touch-manipulation ${
                  isSelected
                    ? 'border-amber-400 bg-amber-500/20 ring-2 ring-amber-400 text-amber-300 font-bold shadow-sm'
                    : isFull
                    ? 'border-white/10 bg-white/[0.01] opacity-60 text-muted-foreground'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-foreground'
                }`}
              >
                <span className="text-xs font-bold truncate max-w-full">{t.name}</span>
                <span className={`text-[10px] font-mono ${canAfford ? 'opacity-75' : 'text-destructive font-bold'}`}>
                  {formatMoney(tPurse)}
                </span>
                <span className={`text-[9px] ${isFull ? 'text-destructive font-black' : 'text-muted-foreground'}`}>
                  {isFull ? 'FULL (10/10)' : `${tSquadCount}/${tMaxSquad}`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Final Sold Price */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            2. Live Bid / Final Sold Amount
          </Label>
          <span className="text-[10px] font-semibold text-amber-400/90">
            Syncs live to Big Screen TV
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-muted-foreground">
                ₹
              </span>
              <Input
                type="number"
                value={soldAmount || ''}
                onChange={(e) => handleInputChange(e.target.value)}
                onBlur={commitInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitInput();
                  }
                }}
                className="pl-8 text-lg font-black tracking-tight h-11 bg-white/[0.03] border-white/10 rounded-xl"
                min={player.basePrice}
                step={10}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetToBasePrice}
              className="h-11 px-3 text-xs rounded-xl shrink-0"
              title="Reset to Base Price"
            >
              Reset
            </Button>
          </div>

          {/* Quick Increments */}
          <div className="grid grid-cols-5 sm:flex sm:flex-wrap gap-1.5">
            {QUICK_BID_INCREMENTS.map((inc) => (
              <Button
                key={inc}
                type="button"
                variant="outline"
                size="sm"
                className="h-11 px-1.5 sm:px-2.5 font-bold text-xs rounded-xl sm:flex-1 sm:min-w-[52px] touch-manipulation"
                onClick={() => incrementBid(inc)}
              >
                +{inc}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Step 3: Hammer Actions */}
      <div className="space-y-2 pt-2">
        {isSelFull && (
          <div className="flex items-center gap-1.5 text-xs text-destructive bg-destructive/10 border border-destructive/20 p-2.5 rounded-xl font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>⛔ Squad Full: {selectedTeam?.name} has reached max roster limit ({selSquadCount}/{selMaxSquad}).</span>
          </div>
        )}
        {!canSelAfford && (
          <div className="flex items-center gap-1.5 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>⚠️ Purse Deficit: {selectedTeam?.name} has only {formatMoney(selPurse)} left (requires {formatMoney(soldAmount)}).</span>
          </div>
        )}
        {isSold && (
          <div className="flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-2.5 rounded-xl font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Candidate is already marked SOLD. Click "Revert to Pending" below to refund and re-auction.</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button
            type="button"
            size="lg"
            disabled={isHammerBlocked}
            className="min-h-[48px] h-auto py-2.5 px-4 whitespace-normal text-center leading-snug bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-black text-sm gap-2 rounded-xl shadow-lg disabled:opacity-50"
            onClick={handleConfirmSale}
          >
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>Hammer SOLD to {selectedTeam?.name} ({formatMoney(soldAmount)})</span>
          </Button>

          <Button
            type="button"
            size="lg"
            variant="destructive"
            className="min-h-[48px] h-auto py-2.5 font-black text-sm gap-2 rounded-xl"
            onClick={() => {
              cancelPendingSync();
              onDecideUnsold(player.id);
            }}
          >
            <XCircle className="w-5 h-5 shrink-0" />
            <span>Mark UNSOLD</span>
          </Button>
        </div>
      </div>

      {/* Revert Option */}
      {(isSold || isUnsold) && (
        <div className="pt-2 border-t border-white/10 flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => onRevert(player.id)}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Revert to Pending (Refund Team)
          </Button>
        </div>
      )}
    </div>
  );
}