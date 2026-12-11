import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AuctionState, DEFAULT_TEAM_INITIAL_PURSE, PlayerRecord, PlayerRole, Team } from '@/lib/cricketTypes';
import {
  formatMoney,
  formatPlayerExperience,
  formatPlayerRole,
  getPlayerStatusLabel,
  normalizeOptionalText,
  resolveTeamMarqueePlayer,
} from '@/lib/utils';
import {
  DEFAULT_TEAM_BASE_PRICE,
  TEAM_QUICK_BID_INCREMENTS,
  useTeamBidSync,
} from '@/hooks/useLiveBidSync';
import { BigScreenTvStage } from '@/components/auction/BigScreenTvStage';
import { PlayerHighlights, PlayerRoleBadge } from '@/components/auction/PlayerHighlights';
import { TeamBadge } from '@/components/cricket/TeamBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Gavel,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Tv,
  Users,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AuctionSaleLog } from '@/hooks/useAuction';

interface TeamAuctionStageProps {
  teams: Team[];
  playerPool: PlayerRecord[];
  currentTeam: Team | null;
  tournamentId: string;
  isAdmin: boolean;
  teamBasePrice?: number;
  teamAuctionRound?: number;
  currentTeamBid?: number;
  teamBidStatus?: AuctionState['teamBidStatus'];
  teamHighestBidderName?: string | null;
  activeStateTeamId?: string | null;
  salesHistory?: AuctionSaleLog[];
  onSpotlightTeam?: (team: Team) => Promise<void> | void;
  onNextTeam?: () => Promise<void> | void;
  onPrevTeam?: () => Promise<void> | void;
  onSyncTeamLiveBid?: (
    amount: number,
    expectedTeamId?: string,
    highestBidderName?: string | null,
  ) => Promise<void> | void;
  onUpdateTeamBasePrice?: (basePrice: number) => Promise<void> | void;
  onDecideTeamSold?: (teamId: string, ownerName: string, soldPrice: number) => Promise<void> | void;
  onDecideTeamUnsold?: (
    teamId: string,
    currentBid?: number,
    highestBidderName?: string | null,
  ) => Promise<void> | void;
  onRevertTeamStatus?: (teamId: string) => Promise<void> | void;
  onStartNextRound?: () => Promise<void> | void;
  onResetTeamAuction?: () => Promise<void> | void;
  onStartPlayerAuction?: () => Promise<void> | void;
  onOpenTv?: () => void;
  onDraftTeamBidChange?: (
    targetId: string,
    amount: number,
    highestBidderName?: string | null,
  ) => void;
}

const renderRoleBadge = (role: PlayerRole) => <PlayerRoleBadge role={role} />;

/**
 * Live Franchise Team Auction stage where unlimited prospective owners bid on each
 * franchise lot (displayed with its assigned Marquee Player) across unlimited rounds,
 * before transitioning into the main Player Auction.
 */
export function TeamAuctionStage({
  teams = [],
  playerPool = [],
  currentTeam,
  tournamentId,
  isAdmin,
  teamBasePrice = DEFAULT_TEAM_BASE_PRICE,
  teamAuctionRound = 1,
  currentTeamBid,
  teamBidStatus,
  teamHighestBidderName,
  activeStateTeamId,
  salesHistory = [],
  onSpotlightTeam,
  onNextTeam,
  onPrevTeam,
  onSyncTeamLiveBid,
  onUpdateTeamBasePrice,
  onDecideTeamSold,
  onDecideTeamUnsold,
  onRevertTeamStatus,
  onStartNextRound,
  onResetTeamAuction,
  onStartPlayerAuction,
  onOpenTv,
  onDraftTeamBidChange,
}: TeamAuctionStageProps) {
  const ownerInputId = useId();
  const basePriceInputId = useId();
  const bidInputId = useId();

  const syncedHighestBidder =
    normalizeOptionalText(
      activeStateTeamId === currentTeam?.id ? teamHighestBidderName : undefined,
    ) ??
    normalizeOptionalText(currentTeam?.teamHighestBidderName) ??
    null;

  const [ownerNameInput, setOwnerNameInput] = useState(
    () => currentTeam?.ownerName || syncedHighestBidder || '',
  );
  const [basePriceDraft, setBasePriceDraft] = useState(String(teamBasePrice));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isProjectorMode, setIsProjectorMode] = useState(false);
  const [isTvFullscreen, setIsTvFullscreen] = useState(false);
  const [showEarlyStartWarning, setShowEarlyStartWarning] = useState(false);
  const tvDialogRef = useRef<HTMLDialogElement>(null);
  const ownerInputRef = useRef<HTMLInputElement>(null);
  const isEditingOwnerRef = useRef(false);
  const ownerSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTeamIdRef = useRef<string | undefined>(currentTeam?.id);

  useEffect(() => {
    setBasePriceDraft(String(teamBasePrice));
  }, [teamBasePrice]);

  useEffect(() => {
    const teamChanged = prevTeamIdRef.current !== currentTeam?.id;
    prevTeamIdRef.current = currentTeam?.id;

    if (teamChanged) {
      if (ownerSyncTimerRef.current) {
        clearTimeout(ownerSyncTimerRef.current);
        ownerSyncTimerRef.current = null;
      }
      isEditingOwnerRef.current = false;
      setOwnerNameInput(currentTeam?.ownerName || syncedHighestBidder || '');
      return;
    }

    if (!isEditingOwnerRef.current) {
      setOwnerNameInput(currentTeam?.ownerName || syncedHighestBidder || '');
    }
  }, [currentTeam?.id, currentTeam?.ownerName, syncedHighestBidder]);

  useEffect(() => {
    return () => {
      if (ownerSyncTimerRef.current) {
        clearTimeout(ownerSyncTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const dialog = tvDialogRef.current;
    if (!dialog) return;
    if (isProjectorMode) {
      if (!dialog.open) dialog.showModal();
    } else {
      if (document.fullscreenElement === dialog) {
        document.exitFullscreen().catch(() => {});
      }
      if (dialog.open) dialog.close();
    }
  }, [isProjectorMode]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsTvFullscreen(document.fullscreenElement === tvDialogRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleTvFullscreen = async () => {
    const dialog = tvDialogRef.current;
    if (!dialog) return;
    try {
      if (document.fullscreenElement === dialog) {
        await document.exitFullscreen();
      } else if (dialog.requestFullscreen) {
        await dialog.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on unsupported browsers
    }
  };

  const effectiveLotFloorBid = Math.max(teamBasePrice, Number(currentTeam?.teamLastBid ?? 0));
  const activeHighestBidder =
    normalizeOptionalText(ownerNameInput) ?? syncedHighestBidder ?? null;
  const carriedHighestBidder =
    currentTeam?.teamLastBid && currentTeam.teamLastBid > teamBasePrice
      ? normalizeOptionalText(currentTeam.teamHighestBidderName) ?? null
      : null;

  const {
    bidAmount,
    incrementBid,
    resetToBasePrice,
    selectBidderTeam,
    handleInputChange,
    commitInput,
    cancelPendingSync,
  } = useTeamBidSync({
    team: currentTeam,
    basePrice: effectiveLotFloorBid,
    syncedCurrentBid: currentTeamBid,
    activeStateTeamId,
    selectedBidderName: activeHighestBidder,
    resetBidderOnReset: carriedHighestBidder,
    onSyncLiveBid: onSyncTeamLiveBid,
  });

  const stats = useMemo(() => {
    const total = teams.length;
    const sold = teams.filter((t) => t.teamAuctionStatus === 'sold' || Boolean(t.ownerName)).length;
    const unsold = teams.filter((t) => t.teamAuctionStatus === 'unsold').length;
    const pending = Math.max(0, total - sold - unsold);
    const totalTeamBids = teams.reduce((sum, t) => sum + (Number(t.teamSoldPrice) || 0), 0);
    return { total, sold, unsold, pending, totalTeamBids };
  }, [teams]);

  const activeMarquee = useMemo(
    () => resolveTeamMarqueePlayer(currentTeam, playerPool),
    [currentTeam, playerPool],
  );

  const isTeamSold = Boolean(currentTeam && (currentTeam.teamAuctionStatus === 'sold' || currentTeam.ownerName));
  const isTeamUnsold = Boolean(currentTeam && currentTeam.teamAuctionStatus === 'unsold');
  const isAllTeamsSold = stats.total > 0 && stats.sold === stats.total;
  const remainingTeamsMissingOwner = stats.total - stats.sold;

  const hasCarriedBid = Boolean(currentTeam?.teamLastBid && currentTeam.teamLastBid > teamBasePrice);

  const displayedBid =
    isTeamSold
      ? (currentTeam?.teamSoldPrice ?? bidAmount)
      : activeStateTeamId === currentTeam?.id && typeof currentTeamBid === 'number' && currentTeamBid > 0
        ? Math.max(effectiveLotFloorBid, currentTeamBid)
        : effectiveLotFloorBid;

  const liveNumericBid = isTeamSold
    ? (currentTeam?.teamSoldPrice ?? displayedBid)
    : Math.max(displayedBid, Number(bidAmount) || 0);

  const isLiveBidding = Boolean(
    currentTeam &&
      !isTeamSold &&
      (hasCarriedBid ||
        liveNumericBid > teamBasePrice ||
        (activeStateTeamId === currentTeam.id && teamBidStatus === 'bidding')),
  );

  useEffect(() => {
    if (!currentTeam || isTeamSold) return;
    onDraftTeamBidChange?.(currentTeam.id, liveNumericBid, activeHighestBidder);
  }, [currentTeam, isTeamSold, liveNumericBid, activeHighestBidder, onDraftTeamBidChange]);

  const handleApplyBasePrice = async () => {
    const parsed = Math.round(Number(basePriceDraft) || 0);
    if (parsed < 10) {
      toast.error('Team base price must be at least ₹10');
      return;
    }
    await onUpdateTeamBasePrice?.(parsed);
  };

  const handleHammerTeamSold = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!currentTeam) return;
    if (isTeamSold) {
      toast.warning(`${currentTeam.name} already has an assigned owner. Revert status first to re-bid.`);
      return;
    }
    const cleanOwner = ownerNameInput.trim();
    if (!cleanOwner) {
      toast.error('Enter the winning Owner name before hammering SOLD');
      return;
    }
    if (!Number.isFinite(bidAmount) || bidAmount < teamBasePrice) {
      toast.error(`Winning bid must be at least ${formatMoney(teamBasePrice)}`);
      return;
    }
    cancelPendingSync();
    if (ownerSyncTimerRef.current) {
      clearTimeout(ownerSyncTimerRef.current);
      ownerSyncTimerRef.current = null;
    }
    isEditingOwnerRef.current = false;
    setIsSubmitting(true);
    try {
      await onDecideTeamSold?.(currentTeam.id, cleanOwner, bidAmount);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePassTeamUnsold = async () => {
    if (!currentTeam || isTeamSold) return;
    const cleanOwner = ownerNameInput.trim();
    const hasBidActivity =
      liveNumericBid > teamBasePrice ||
      (activeStateTeamId === currentTeam.id && teamBidStatus === 'bidding') ||
      hasCarriedBid;
    if (!cleanOwner && hasBidActivity) {
      toast.error(
        `Enter the Highest Bidder / Owner name for ${currentTeam.name} before passing to Round #${teamAuctionRound + 1}.`,
      );
      ownerInputRef.current?.focus();
      return;
    }
    cancelPendingSync();
    if (ownerSyncTimerRef.current) {
      clearTimeout(ownerSyncTimerRef.current);
      ownerSyncTimerRef.current = null;
    }
    isEditingOwnerRef.current = false;
    setIsSubmitting(true);
    try {
      await onDecideTeamUnsold?.(currentTeam.id, bidAmount, cleanOwner || null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOwnerNameChange = (nextValue: string) => {
    isEditingOwnerRef.current = true;
    setOwnerNameInput(nextValue);
    if (ownerSyncTimerRef.current) {
      clearTimeout(ownerSyncTimerRef.current);
      ownerSyncTimerRef.current = null;
    }
    if (!currentTeam || isTeamSold) return;
    const normalized = nextValue.trim() || null;
    ownerSyncTimerRef.current = setTimeout(() => {
      ownerSyncTimerRef.current = null;
      selectBidderTeam(normalized);
    }, 400);
  };

  const handleOwnerNameBlur = () => {
    if (ownerSyncTimerRef.current) {
      clearTimeout(ownerSyncTimerRef.current);
      ownerSyncTimerRef.current = null;
    }
    isEditingOwnerRef.current = false;
    if (!currentTeam || isTeamSold) return;
    selectBidderTeam(ownerNameInput.trim() || null);
  };

  const handleSwitchToPlayerAuctionClick = () => {
    if (remainingTeamsMissingOwner > 0) {
      setShowEarlyStartWarning(true);
      return;
    }
    onStartPlayerAuction?.();
  };

  const marqueeStatusLabel = activeMarquee
    ? getPlayerStatusLabel(activeMarquee.playerStatus, activeMarquee.experience)
    : null;
  const marqueeExpLabel = activeMarquee ? formatPlayerExperience(activeMarquee.experience) : null;

  return (
    <div className="space-y-6">
      {/* 1. TEAM AUCTION PHASE BANNER & CONTROLS */}
      <div className="rounded-3xl border-2 border-amber-500/35 bg-gradient-to-r from-amber-500/15 via-card/90 to-emerald-500/10 p-4 sm:p-5 shadow-xl backdrop-blur-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 to-yellow-500 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/25 shrink-0">
              <Crown className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                  Phase 1: Franchise Team Auction
                </h2>
                <Badge className="bg-amber-500 text-slate-950 font-black text-[10px] tracking-wider uppercase">
                  ROUND #{teamAuctionRound} • UNLIMITED ROUNDS
                </Badge>
                <Badge
                  variant="outline"
                  className="text-[10px] font-bold border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                >
                  {stats.sold}/{stats.total} Teams Sold
                </Badge>
                {stats.unsold > 0 && (
                  <Badge
                    variant="outline"
                    className="text-[10px] font-bold border-rose-500/40 bg-rose-500/10 text-rose-300"
                  >
                    {stats.unsold} Waiting Next Round
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Prospective owners bid on each Franchise containing its Marquee Player. Team acquisition bids are tracked separately—every team carries its full Player Auction purse into Phase 2.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => (onOpenTv ? onOpenTv() : setIsProjectorMode(true))}
              className="h-9 text-xs font-bold gap-1.5 border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
            >
              <Tv className="w-3.5 h-3.5 text-amber-400" />
              Big Screen TV
            </Button>

            {isAdmin && (stats.unsold > 0 || (stats.pending === 0 && !isAllTeamsSold)) && (
              <Button
                type="button"
                size="sm"
                onClick={() => onStartNextRound?.()}
                className="h-9 text-xs font-black gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Start Round #{teamAuctionRound + 1} ({stats.unsold > 0 ? `${stats.unsold} Unsold` : `${stats.pending} Pending`})
              </Button>
            )}

            {isAdmin && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-9 text-xs font-bold gap-1.5 border-rose-500/40 text-rose-300 hover:bg-rose-500/10"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Team Bids
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reset Team Auction Ownerships?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This clears assigned Owners and Team bids across all {stats.total} teams and restarts at Team Auction Round #1. Assigned Marquee Players and existing Player Auction purses will stay intact.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => onResetTeamAuction?.()}
                      className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
                    >
                      Confirm Reset Teams
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}

            {isAdmin && (
              <Button
                type="button"
                size="sm"
                onClick={handleSwitchToPlayerAuctionClick}
                className="h-9 text-xs font-black gap-1.5 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow-md"
              >
                <span>Start Player Auction</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Admin Base Price Bar */}
        {isAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor={basePriceInputId} className="text-xs font-bold text-amber-300">
                Team Base Price (₹):
              </Label>
              <Input
                id={basePriceInputId}
                type="number"
                min={10}
                step={50}
                value={basePriceDraft}
                onChange={(e) => setBasePriceDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleApplyBasePrice()}
                className="w-28 h-8 text-xs font-mono font-bold bg-background/70 border-amber-500/30"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleApplyBasePrice}
                className="h-8 text-xs font-bold border-amber-500/35 text-amber-300 hover:bg-amber-500/15"
              >
                Apply Base
              </Button>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-muted-foreground font-mono">
              <span>Round #{teamAuctionRound}</span>
              <span>•</span>
              <span>Total Franchise Value: <strong className="text-emerald-400">{formatMoney(stats.totalTeamBids)}</strong></span>
            </div>
          </div>
        )}
      </div>

      {/* Warning Dialog if starting Player Auction while teams still have no Owner */}
      <AlertDialog open={showEarlyStartWarning} onOpenChange={setShowEarlyStartWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start Player Auction with {remainingTeamsMissingOwner} Unassigned Team(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              {stats.sold} of {stats.total} teams currently have Owners assigned. You can still start the Player Auction now and return to Team Auction anytime, or finish Round #{teamAuctionRound} / start Round #{teamAuctionRound + 1} first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay in Team Auction</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowEarlyStartWarning(false);
                onStartPlayerAuction?.();
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              Start Player Auction Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 2. ACTIVE TEAM + MARQUEE SPOTLIGHT */}
      {currentTeam && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <Card className="lg:col-span-7 border-2 border-amber-500/35 bg-gradient-to-b from-card via-card/95 to-amber-500/[0.04] rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <CardHeader className="p-4 sm:p-5 border-b border-white/10 bg-white/[0.02]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {isAdmin && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => onPrevTeam?.()}
                      aria-label="Previous team"
                      className="h-8 w-8 shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Button>
                  )}
                  <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black tracking-wider uppercase">
                    ROUND #{teamAuctionRound} LOT
                  </Badge>
                  <Badge variant="outline" className="text-[10px] font-bold">
                    Group {currentTeam.group}
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className="text-[11px] font-mono font-bold border-emerald-500/35 text-emerald-300 bg-emerald-500/10 gap-1"
                  >
                    <Wallet className="w-3 h-3" />
                    Player Purse: {formatMoney(currentTeam.remainingPurse ?? currentTeam.initialPurse ?? DEFAULT_TEAM_INITIAL_PURSE)}
                  </Badge>
                  {isAdmin && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => onNextTeam?.()}
                      aria-label="Next team"
                      className="h-8 w-8 shrink-0"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-5 sm:p-6 space-y-5 flex-1 flex flex-col justify-between">
              {/* Team Identity & Status */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <TeamBadge team={currentTeam} size="lg" showName={false} className="shrink-0" />
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground block">
                      {tournamentId === 'kapl-3-womens' ? "Women's Franchise" : "Men's Franchise"}
                    </span>
                    <h3 className="text-2xl sm:text-3xl font-black text-foreground tracking-tight truncate">
                      {currentTeam.name}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Carries <strong className="text-foreground">{currentTeam.playerCount || 0}/{currentTeam.maxSquadSize || 10}</strong> pre-signed players • <strong className="text-emerald-400">{formatMoney(currentTeam.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE)}</strong> for Player Auction
                    </p>
                  </div>
                </div>

                {isTeamSold ? (
                  <div className="rounded-2xl border-2 border-emerald-500/60 bg-emerald-500/15 px-4 py-2.5 text-right shrink-0">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
                      OWNER CONFIRMED
                    </span>
                    <span className="text-base font-black text-white block">
                      👑 {currentTeam.ownerName}
                    </span>
                    <span className="text-xs font-mono font-bold text-emerald-300">
                      Won at {formatMoney(currentTeam.teamSoldPrice ?? displayedBid)}
                    </span>
                  </div>
                ) : isTeamUnsold ? (
                  <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
                    <Badge variant="destructive" className="px-3.5 py-1.5 text-xs font-black">
                      PASSED TO ROUND #{teamAuctionRound + 1}
                    </Badge>
                    {syncedHighestBidder && (
                      <span className="text-[11px] font-bold text-amber-300">
                        👑 Highest Bidder: {syncedHighestBidder}
                      </span>
                    )}
                  </div>
                ) : isLiveBidding ? (
                  <Badge className="bg-amber-500/15 text-amber-300 border border-amber-500/40 px-3 py-1 text-xs font-black shrink-0 self-start sm:self-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-red-400 animate-pulse" />
                    LIVE TEAM BIDDING
                  </Badge>
                ) : (
                  <Badge className="bg-amber-500/15 text-amber-300 border border-amber-500/40 px-3 py-1 text-xs font-black shrink-0 self-start sm:self-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-red-400 animate-pulse" />
                    OPEN FOR OWNER BIDS
                  </Badge>
                )}
              </div>

              {/* Embedded Marquee Player Showcase */}
              <div className="rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-500/[0.08] via-background/80 to-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    Included Marquee Player
                  </span>
                  {activeMarquee?.soldPrice && (
                    <Badge variant="outline" className="text-[10px] font-mono font-bold border-amber-500/30 text-amber-300">
                      Squad Slot #1 • {formatMoney(activeMarquee.soldPrice)}
                    </Badge>
                  )}
                </div>

                {activeMarquee ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3.5">
                      <Avatar className="w-16 h-16 border-2 border-amber-400 shadow-lg shrink-0">
                        <AvatarImage src={activeMarquee.photoUrl || undefined} alt={activeMarquee.name} className="object-cover" />
                        <AvatarFallback className="bg-amber-500/20 text-amber-300 font-black text-lg">
                          {activeMarquee.name.slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-lg sm:text-xl font-black text-foreground truncate">
                            {activeMarquee.name}
                          </h4>
                          <PlayerRoleBadge role={activeMarquee.role} />
                          {marqueeStatusLabel && (
                            <Badge variant="outline" className="text-[10px] font-bold border-white/15">
                              {marqueeStatusLabel}
                              {marqueeExpLabel ? ` • ${marqueeExpLabel}` : ''}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          🏏 {activeMarquee.battingStyle || 'Right-hand bat'} • ⚡ {activeMarquee.bowlingStyle || 'None'}
                          {activeMarquee.previousTeam ? ` • Prev: ${activeMarquee.previousTeam}` : ''}
                        </p>
                      </div>
                    </div>
                    <PlayerHighlights player={activeMarquee} variant="panel" />
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic py-2">
                    No pre-assigned Marquee Player linked to {currentTeam.name} yet—owners bid for full franchise rights.
                  </p>
                )}
              </div>

              {/* Live Bid Bar */}
              <div className="rounded-2xl border-2 border-amber-500/45 bg-slate-950/80 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-center sm:text-left">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground block">
                    {hasCarriedBid ? 'Base / Carried Floor' : 'Team Base Price'}
                  </span>
                  <span className="text-lg font-mono font-black text-slate-200">
                    {hasCarriedBid
                      ? `${formatMoney(teamBasePrice)} / ${formatMoney(effectiveLotFloorBid)}`
                      : formatMoney(teamBasePrice)}
                  </span>
                </div>

                <div className="text-center sm:text-right">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300">
                    {isLiveBidding && <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />}
                    {isTeamSold
                      ? 'FINAL FRANCHISE BID'
                      : isLiveBidding
                        ? (hasCarriedBid ? 'CARRIED / LIVE TEAM BID' : 'LIVE TEAM BID')
                        : 'OPENING RESERVE BID'}
                  </span>
                  <span className="block text-3xl sm:text-4xl font-mono font-black text-amber-400">
                    {formatMoney(liveNumericBid)}
                  </span>
                  {!isTeamSold && activeHighestBidder && (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                      <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                      Highest Bidder: {activeHighestBidder}
                    </span>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* RIGHT PANEL: ADMIN TEAM HAMMER CONTROLS (or LIVE BOARD FOR SPECTATORS) */}
          <Card className="lg:col-span-5 border border-white/10 bg-card/90 rounded-3xl shadow-xl flex flex-col justify-between">
            <CardHeader className="p-4 sm:p-5 border-b border-white/10">
              <CardTitle className="text-base font-black flex items-center gap-2">
                <Gavel className="w-4 h-4 text-amber-400" />
                {isAdmin ? 'Team Hammer & Owner Assignment' : 'Live Franchise Standings'}
              </CardTitle>
              <CardDescription className="text-xs">
                {isAdmin
                  ? `Raise live bid for ${currentTeam.name}, enter winning Owner name, or pass to Round #${teamAuctionRound + 1}.`
                  : 'Watch live team bids and see which owners secure each franchise.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="p-4 sm:p-5 space-y-4 flex-1 flex flex-col justify-between">
              {isAdmin ? (
                <>
                  <div className="space-y-4">
                    {/* Quick Increments */}
                    <div className="space-y-2">
                      <Label htmlFor={bidInputId} className="text-xs font-bold">
                        Live Bid Amount (₹)
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id={bidInputId}
                          type="number"
                          min={teamBasePrice}
                          step={50}
                          disabled={isTeamSold}
                          value={bidAmount}
                          onChange={(e) => handleInputChange(e.target.value)}
                          onBlur={commitInput}
                          onKeyDown={(e) => e.key === 'Enter' && commitInput()}
                          className="font-mono text-lg font-black h-11 bg-background/70 border-amber-500/35"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isTeamSold}
                          onClick={resetToBasePrice}
                          className="h-11 px-3 text-xs font-bold shrink-0"
                        >
                          {hasCarriedBid ? 'Reset Floor' : 'Reset Base'}
                        </Button>
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-1">
                        {TEAM_QUICK_BID_INCREMENTS.map((inc) => (
                          <Button
                            key={inc}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isTeamSold}
                            onClick={() => incrementBid(inc)}
                            className="h-10 font-mono font-black text-xs border-amber-500/35 text-amber-300 hover:bg-amber-500/15"
                          >
                            +{inc}
                          </Button>
                        ))}
                      </div>
                    </div>

                    {/* Owner Name Input */}
                    <form onSubmit={handleHammerTeamSold} className="space-y-3 pt-2 border-t border-white/10">
                      <div className="space-y-1.5">
                        <Label htmlFor={ownerInputId} className="text-xs font-bold flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-amber-400" />
                          Highest Bidder / Owner Name (for {currentTeam.name})
                        </Label>
                        <Input
                          ref={ownerInputRef}
                          id={ownerInputId}
                          type="text"
                          placeholder="Type highest bidder / owner full name..."
                          disabled={isTeamSold || isSubmitting}
                          value={ownerNameInput}
                          onChange={(e) => handleOwnerNameChange(e.target.value)}
                          onBlur={handleOwnerNameBlur}
                          className="h-11 text-sm font-semibold bg-background/70 border-white/15"
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Used for Hammer SOLD, and saved as Highest Bidder if passed to Round #{teamAuctionRound + 1}.
                        </p>
                      </div>

                      <Button
                        type="submit"
                        disabled={isSubmitting || isTeamSold || !ownerNameInput.trim()}
                        className="w-full h-12 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-black text-sm gap-2 shadow-lg"
                      >
                        <Gavel className="w-4 h-4" />
                        Hammer SOLD to {ownerNameInput.trim() || 'Owner'} ({formatMoney(bidAmount)})
                      </Button>
                    </form>
                  </div>

                  {/* Pass / Revert Controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10">
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={isSubmitting || isTeamSold}
                      onClick={handlePassTeamUnsold}
                      className="flex-1 h-10 text-xs font-bold gap-1.5"
                    >
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        Pass to Round #{teamAuctionRound + 1}
                        {ownerNameInput.trim() ? ` (Save: ${ownerNameInput.trim()})` : ''}
                      </span>
                    </Button>

                    {(isTeamSold || isTeamUnsold) && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isSubmitting}
                        onClick={() => onRevertTeamStatus?.(currentTeam.id)}
                        className="h-10 px-3 text-xs font-bold gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Revert Team
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-2.5 overflow-y-auto max-h-[380px] pr-1">
                  {teams.map((t) => {
                    const sold = t.teamAuctionStatus === 'sold' || Boolean(t.ownerName);
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/10"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <TeamBadge team={t} size="sm" showName={false} />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{t.name}</p>
                            <p className="text-[10px] text-muted-foreground truncate">
                              {sold
                                ? `Owner: ${t.ownerName}`
                                : t.teamAuctionStatus === 'unsold'
                                  ? t.teamHighestBidderName
                                    ? `Highest: ${t.teamHighestBidderName} -> Next Round`
                                    : 'Passed -> Next Round'
                                  : t.teamHighestBidderName
                                    ? `Highest: ${t.teamHighestBidderName}`
                                    : 'Awaiting Bid'}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-mono font-bold text-amber-400 shrink-0">
                          {sold && t.teamSoldPrice
                            ? formatMoney(t.teamSoldPrice)
                            : t.id === currentTeam?.id
                              ? formatMoney(liveNumericBid)
                              : formatMoney(Math.max(teamBasePrice, Number(t.teamLastBid ?? 0)))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 3. FRANCHISE LOT QUEUE GRID */}
      <Card className="border border-white/10 bg-card/85 rounded-3xl shadow-lg">
        <CardHeader className="p-4 sm:p-5 border-b border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-black flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                Franchise Lots — Round #{teamAuctionRound} ({stats.sold}/{stats.total} Assigned)
              </CardTitle>
              <CardDescription className="text-xs">
                {isAdmin
                  ? 'Click any Franchise card to bring that Team + its Marquee Player onto the live stage.'
                  : 'Live overview of all Franchise Teams, their Marquee Players, and assigned Owners.'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          <div
            className={`grid gap-3 ${
              teams.length <= 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
            }`}
          >
            {teams.map((team) => {
              const marquee = resolveTeamMarqueePlayer(team, playerPool);
              const isSelected = currentTeam?.id === team.id;
              const isSold = team.teamAuctionStatus === 'sold' || Boolean(team.ownerName);
              const isUnsold = team.teamAuctionStatus === 'unsold';

              return (
                <button
                  key={team.id}
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => isAdmin && onSpotlightTeam?.(team)}
                  className={`text-left p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'border-2 border-amber-400 bg-amber-500/15 shadow-md shadow-amber-500/10'
                      : isSold
                        ? 'border-emerald-500/35 bg-emerald-500/[0.06] hover:border-emerald-400/60'
                        : isUnsold
                          ? 'border-rose-500/35 bg-rose-500/[0.05] hover:border-rose-400/60'
                          : 'border-white/10 bg-white/[0.03] hover:border-amber-400/45'
                  } ${!isAdmin ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <TeamBadge team={team} size="sm" showName={true} />
                    </div>
                    {isSold ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : isUnsold ? (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : isSelected ? (
                      <Badge className="bg-amber-400 text-slate-950 text-[9px] font-black shrink-0">
                        LIVE
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[9px] shrink-0">
                        PENDING
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1 text-xs">
                    <p className="text-[11px] text-amber-300 font-semibold truncate">
                      ⭐ Marquee: {marquee?.name || 'Open Franchise'}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {isSold
                        ? `👑 Owner: ${team.ownerName} (${formatMoney(team.teamSoldPrice ?? teamBasePrice)})`
                        : isSelected && liveNumericBid > teamBasePrice
                          ? `🔥 Live Bid: ${formatMoney(liveNumericBid)}${activeHighestBidder ? ` • ${activeHighestBidder}` : ''}`
                          : isUnsold
                            ? `⏭️ ${team.teamHighestBidderName ? `${team.teamHighestBidderName} @ ` : 'Passed @ '}${formatMoney(Math.max(teamBasePrice, Number(team.teamLastBid ?? 0)))} -> Round #${teamAuctionRound + 1}`
                            : team.teamLastBid && team.teamLastBid > teamBasePrice
                              ? `🔥 Carried: ${team.teamHighestBidderName ? `${team.teamHighestBidderName} @ ` : ''}${formatMoney(team.teamLastBid)}`
                              : team.teamHighestBidderName
                                ? `🔥 Highest: ${team.teamHighestBidderName} (${formatMoney(teamBasePrice)})`
                                : `Player Purse Ready: ${formatMoney(team.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE)}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 4. TEAM AUCTION BIG SCREEN TV STAGE (fallback when opened standalone) */}
      {!onOpenTv && (
        <BigScreenTvStage
          isOpen={isProjectorMode}
          dialogRef={tvDialogRef}
          onClose={() => setIsProjectorMode(false)}
          isTvFullscreen={isTvFullscreen}
          onToggleFullscreen={toggleTvFullscreen}
          player={null}
          playerPool={playerPool}
          teams={teams}
          tournamentId={tournamentId}
          auctionPhase="team"
          currentTeam={currentTeam}
          teamBasePrice={teamBasePrice}
          teamAuctionRound={teamAuctionRound}
          currentTeamBid={liveNumericBid}
          teamBidStatus={isLiveBidding ? 'bidding' : teamBidStatus}
          teamHighestBidderName={activeHighestBidder}
          isAdmin={isAdmin}
          onPrev={onPrevTeam}
          onNext={onNextTeam}
          salesHistory={salesHistory}
          getRoleBadge={renderRoleBadge}
        />
      )}
    </div>
  );
}
