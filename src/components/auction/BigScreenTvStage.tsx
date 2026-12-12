import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AgeGroup, AgeSectionFilter, AuctionPhase, AuctionState, DEFAULT_TEAM_INITIAL_PURSE, PlayerRecord, PlayerRole, Team } from '@/lib/cricketTypes';
import {
  formatAgeBracket,
  formatAgeGroup,
  formatMoney,
  formatMultilineInline,
  formatPlayerExperience,
  formatPlayerRole,
  getPlayerStatusLabel,
  inferAgeGroup,
  resolvePlayerAgeBracket,
  resolveTeamMarqueePlayer,
} from '@/lib/utils';
import { AuctionSaleLog } from '@/hooks/useAuction';
import { DEFAULT_TEAM_BASE_PRICE } from '@/hooks/useLiveBidSync';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TeamBadge } from '@/components/cricket/TeamBadge';
import { PlayerHighlights } from '@/components/auction/PlayerHighlights';
import { triggerDialogConfetti } from '@/lib/confetti';
import { playBidRaiseChime } from '@/lib/soundEffects';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Gavel,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  Sparkles,
  Tv,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';

interface BigScreenTvStageProps {
  isOpen: boolean;
  dialogRef: RefObject<HTMLDialogElement>;
  onClose: () => void;
  isTvFullscreen: boolean;
  onToggleFullscreen: () => void;
  player: PlayerRecord | null;
  playerPool: PlayerRecord[];
  teams: Team[];
  tournamentId: string;
  selectedCategory?: PlayerRole | 'all';
  selectedAgeGroup?: AgeGroup | 'all';
  selectedAgeBracket?: AgeSectionFilter;
  currentBid?: number;
  auctionStatus?: AuctionState['status'];
  highestBidderTeamId?: string | null;
  auctionPhase?: AuctionPhase;
  currentTeam?: Team | null;
  teamBasePrice?: number;
  teamAuctionRound?: number;
  currentTeamBid?: number;
  teamBidStatus?: AuctionState['teamBidStatus'];
  teamHighestBidderName?: string | null;
  isAdmin?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  salesHistory: AuctionSaleLog[];
  getRoleBadge: (role: PlayerRole) => ReactNode;
}

const CATEGORY_ROUND_LABELS: Record<PlayerRole | 'all', string> = {
  all: 'Full Pool',
  batter: 'Batters Round',
  bowler: 'Bowlers Round',
  all_rounder: 'All-Rounders Round',
  wicket_keeper: 'Wicket-Keepers Round',
};

interface CelebrationOverlayState {
  key: number;
  kind: 'sold' | 'unsold';
  headline: string;
  subject: string;
  detail: string;
  priceLabel?: string;
  roundLabel?: string;
}

function SpotlightStageOverlays({ showSoldFlash }: { showSoldFlash: boolean }) {
  return (
    <>
      <div
        aria-hidden="true"
        className="kapl-tv-sweep motion-reduce:hidden pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-amber-300/20 to-transparent z-20"
      />
      {showSoldFlash && (
        <div
          aria-hidden="true"
          className="kapl-tv-sold-flash motion-reduce:hidden pointer-events-none absolute inset-0 rounded-3xl bg-[radial-gradient(circle_at_center,rgba(52,211,153,0.42),rgba(251,191,36,0.2)_45%,transparent_75%)] z-20"
        />
      )}
    </>
  );
}

function LiveBidPanel({
  basePrice,
  bidAmount,
  bidLabel,
  lotKey,
  bidPopTick,
  leadingTeam = null,
  leadingBidderLabel = null,
}: {
  basePrice: number;
  bidAmount: number;
  bidLabel: string;
  lotKey: string | null;
  bidPopTick: number;
  leadingTeam?: Team | null;
  leadingBidderLabel?: string | null;
}) {
  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="rounded-2xl border-2 border-amber-400/75 bg-gradient-to-r from-slate-950 via-amber-950/45 to-slate-950 px-5 py-3.5 sm:py-4 shadow-[0_0_36px_-6px_rgba(234,179,8,0.55)] grid grid-cols-[auto_auto_1fr] items-center gap-4 sm:gap-6"
    >
      <div className="text-center px-2 sm:px-3 shrink-0">
        <span className="text-[10px] sm:text-xs font-bold tracking-widest text-amber-200/70 uppercase block">
          Base Price
        </span>
        <span className="text-lg sm:text-2xl font-black font-mono text-slate-200 tabular-nums">
          {formatMoney(basePrice)}
        </span>
      </div>
      <div className="h-12 w-px bg-amber-400/30" aria-hidden="true" />
      <div className="text-center min-w-0">
        <span className="inline-flex items-center justify-center gap-1.5 text-[10px] sm:text-xs font-black tracking-widest text-amber-300 uppercase">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
          </span>
          {bidLabel}
        </span>
        <span
          key={bidPopTick > 0 ? `${lotKey ?? 'lot'}-bid-${bidPopTick}` : 'bid-static'}
          className={`block mt-0.5 text-[clamp(1.85rem,1.2rem+2vw,3.35rem)] leading-none font-black font-mono text-amber-400 tracking-tight tabular-nums ${
            bidPopTick > 0 ? 'kapl-tv-bid-pop' : ''
          }`}
        >
          {formatMoney(bidAmount)}
        </span>
        {leadingTeam && (
          <div
            key={leadingTeam.id}
            className="kapl-tv-bid-pop mt-2 inline-flex items-center justify-center gap-2 rounded-xl border border-amber-400/60 bg-amber-500/20 px-3 py-1 max-w-full shadow-sm"
          >
            <TeamBadge team={leadingTeam} size="sm" showName={false} className="shrink-0" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-200 truncate">
              Current Bid By {leadingTeam.name}
            </span>
          </div>
        )}
        {!leadingTeam && leadingBidderLabel && (
          <div
            key={leadingBidderLabel}
            className="kapl-tv-bid-pop mt-2 inline-flex items-center justify-center gap-2 rounded-xl border border-amber-400/60 bg-amber-500/20 px-3 py-1 max-w-full shadow-sm"
          >
            <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-200 truncate">
              Current Bid By {leadingBidderLabel}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function StageCelebrationOverlay({ overlay }: { overlay: CelebrationOverlayState | null }) {
  if (!overlay) return null;
  const isSoldStamp = overlay.kind === 'sold';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4"
    >
      <div
        key={overlay.key}
        className={`max-w-lg w-full rounded-3xl border-4 px-6 py-5 sm:px-8 sm:py-6 text-center backdrop-blur-md shadow-2xl ${
          isSoldStamp
            ? 'kapl-tv-sold-stamp border-emerald-400 bg-gradient-to-br from-slate-950/95 via-emerald-950/90 to-slate-950/95 shadow-[0_0_60px_-8px_rgba(16,185,129,0.7)]'
            : 'kapl-tv-unsold-stamp border-red-400/90 bg-gradient-to-br from-slate-950/95 via-red-950/85 to-slate-950/95 shadow-[0_0_50px_-8px_rgba(239,68,68,0.65)]'
        }`}
      >
        <div
          className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-black uppercase tracking-widest mb-2 border ${
            isSoldStamp
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
              : 'bg-red-500/20 border-red-400/50 text-red-200'
          }`}
        >
          {isSoldStamp ? (
            <Gavel className="w-4 h-4 text-amber-300" />
          ) : (
            <XCircle className="w-4 h-4 text-red-300" />
          )}
          {overlay.roundLabel || (isSoldStamp ? 'OFFICIAL HAMMER DOWN' : 'LOT PASSED')}
        </div>

        <p
          className={`text-[clamp(2.25rem,1.4rem+3vw,4rem)] leading-none font-black tracking-wider uppercase drop-shadow ${
            isSoldStamp ? 'text-emerald-300' : 'text-red-300'
          }`}
        >
          {overlay.headline}
        </p>

        <p className="mt-2 text-lg sm:text-2xl font-black text-white truncate">{overlay.subject}</p>
        <p
          className={`mt-1 text-xs sm:text-sm font-extrabold uppercase tracking-wider truncate ${
            isSoldStamp ? 'text-emerald-200/90' : 'text-red-200/90'
          }`}
        >
          {overlay.detail}
        </p>

        {overlay.priceLabel && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-2xl border border-amber-400/50 bg-amber-500/15 px-4 py-1.5">
            <span className="text-[11px] font-bold uppercase tracking-widest text-amber-200/80">
              Final Bid
            </span>
            <span className="text-xl sm:text-3xl font-black font-mono text-amber-300 tabular-nums">
              {overlay.priceLabel}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Broadcast-grade 16:9 Live Stadium Stage view rendered inside a top-layer modal dialog.
 * Preserves the Stadium Obsidian & Electric Amber/Emerald palette while highlighting the active
 * candidate dead-center alongside Base Price and synced Live Current Bid updates.
 */
export function BigScreenTvStage({
  isOpen,
  dialogRef,
  onClose,
  isTvFullscreen,
  onToggleFullscreen,
  player,
  playerPool,
  teams,
  tournamentId,
  selectedCategory = 'all',
  selectedAgeGroup = 'all',
  selectedAgeBracket = 'all',
  currentBid,
  auctionStatus,
  highestBidderTeamId = null,
  auctionPhase = 'player',
  currentTeam = null,
  teamBasePrice = DEFAULT_TEAM_BASE_PRICE,
  teamAuctionRound = 1,
  currentTeamBid,
  teamBidStatus,
  teamHighestBidderName,
  isAdmin = false,
  onPrev,
  onNext,
  salesHistory,
  getRoleBadge,
}: BigScreenTvStageProps) {
  const [isTickerPaused, setIsTickerPaused] = useState(false);
  const [pendingNavDirection, setPendingNavDirection] = useState<'next' | 'prev' | null>(null);
  const [bidPopTick, setBidPopTick] = useState(0);
  const [showSoldFlash, setShowSoldFlash] = useState(false);
  const [celebrationOverlay, setCelebrationOverlay] = useState<CelebrationOverlayState | null>(null);

  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const celebrationTimerRef = useRef<number | null>(null);
  const soldFlashTimerRef = useRef<number | null>(null);
  const prevLotSnapshotRef = useRef<{
    lotKey: string | null;
    status: 'idle' | 'sold' | 'unsold';
    bidAmount: number;
    isLiveBidding: boolean;
  }>({
    lotKey: null,
    status: 'idle',
    bidAmount: 0,
    isLiveBidding: false,
  });

  const handlePrevLot = useCallback(() => {
    if (!onPrev) return;
    setPendingNavDirection('prev');
    onPrev();
  }, [onPrev]);

  const handleNextLot = useCallback(() => {
    if (!onNext) return;
    setPendingNavDirection('next');
    onNext();
  }, [onNext]);

  // Admin keyboard arrow navigation while TV Mode is open
  useEffect(() => {
    if (!isOpen || !isAdmin) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrevLot();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNextLot();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isAdmin, handlePrevLot, handleNextLot]);

  const isTeamPhase = auctionPhase === 'team';
  const activeTeam = useMemo(
    () => currentTeam || teams[0] || null,
    [currentTeam, teams],
  );
  const activeMarquee = useMemo(
    () => resolveTeamMarqueePlayer(activeTeam, playerPool),
    [activeTeam, playerPool],
  );

  const isSold = player?.auctionStatus === 'sold';
  const isUnsold = player?.auctionStatus === 'unsold';
  const playerBasePrice = player?.basePrice || 100;
  const liveBidAmount =
    typeof currentBid === 'number' && currentBid > 0
      ? Math.max(playerBasePrice, currentBid)
      : playerBasePrice;
  const leadingBidderTeam = useMemo(
    () =>
      highestBidderTeamId
        ? (teams || []).find((t) => t.id === highestBidderTeamId) || null
        : null,
    [teams, highestBidderTeamId],
  );
  const isLiveBidding =
    Boolean(player) &&
    !isSold &&
    !isUnsold &&
    (Boolean(leadingBidderTeam) ||
      (typeof currentBid === 'number' &&
        currentBid > 0 &&
        (auctionStatus === 'bidding' || auctionStatus === 'fair_warning' || currentBid > playerBasePrice)));
  const assignedTeam = useMemo(
    () => (player?.teamId ? (teams || []).find((t) => t.id === player.teamId) || null : null),
    [teams, player?.teamId],
  );

  const isTeamLotSold = Boolean(
    activeTeam && (activeTeam.teamAuctionStatus === 'sold' || activeTeam.ownerName),
  );
  const isTeamLotUnsold = Boolean(activeTeam && activeTeam.teamAuctionStatus === 'unsold');
  const activeTeamFloorBid = Math.max(teamBasePrice, Number(activeTeam?.teamLastBid ?? 0));
  const liveTeamBidAmount =
    typeof currentTeamBid === 'number' && currentTeamBid > 0
      ? Math.max(activeTeamFloorBid, currentTeamBid)
      : activeTeamFloorBid;
  const activeTeamHighestBidder = activeTeam
    ? isTeamLotSold
      ? activeTeam.ownerName || null
      : teamHighestBidderName !== undefined
        ? teamHighestBidderName
        : activeTeam.teamHighestBidderName ?? null
    : null;
  const isTeamLiveBidding = Boolean(
    activeTeam &&
      !isTeamLotSold &&
      (liveTeamBidAmount > teamBasePrice ||
        teamBidStatus === 'bidding' ||
        Boolean(activeTeamHighestBidder)),
  );

  const stagePhase: AuctionPhase = isTeamPhase ? 'team' : 'player';
  const lotKey = isOpen
    ? isTeamPhase
      ? activeTeam
        ? `team:${activeTeam.id}`
        : null
      : player
        ? `player:${player.id}`
        : null
    : null;

  const currentLotIndex = isTeamPhase
    ? activeTeam
      ? teams.findIndex((t) => t.id === activeTeam.id)
      : -1
    : player
      ? playerPool.findIndex((p) => p.id === player.id)
      : -1;

  const currentLotStatus: 'idle' | 'sold' | 'unsold' = isTeamPhase
    ? isTeamLotSold
      ? 'sold'
      : isTeamLotUnsold
        ? 'unsold'
        : 'idle'
    : isSold
      ? 'sold'
      : isUnsold
        ? 'unsold'
        : 'idle';

  const currentLotBidAmount = isTeamPhase ? liveTeamBidAmount : liveBidAmount;
  const currentLotIsLiveBidding = isTeamPhase ? isTeamLiveBidding : isLiveBidding;

  const [lotTracker, setLotTracker] = useState<{
    key: string | null;
    index: number;
    phase: AuctionPhase;
    direction: 'next' | 'prev';
  }>({
    key: null,
    index: -1,
    phase: stagePhase,
    direction: 'next',
  });

  if (lotKey !== lotTracker.key) {
    let nextDirection: 'next' | 'prev' = 'next';
    if (lotKey !== null) {
      if (pendingNavDirection !== null) {
        nextDirection = pendingNavDirection;
      } else if (
        lotTracker.key !== null &&
        lotTracker.phase === stagePhase &&
        currentLotIndex >= 0 &&
        lotTracker.index >= 0 &&
        currentLotIndex !== lotTracker.index
      ) {
        nextDirection = currentLotIndex < lotTracker.index ? 'prev' : 'next';
      }
    }
    setLotTracker({
      key: lotKey,
      index: currentLotIndex,
      phase: stagePhase,
      direction: nextDirection,
    });
    if (pendingNavDirection !== null) {
      setPendingNavDirection(null);
    }
  } else if (currentLotIndex !== lotTracker.index) {
    setLotTracker((prev) => ({
      ...prev,
      index: currentLotIndex,
      phase: stagePhase,
    }));
  }

  useEffect(() => {
    if (!pendingNavDirection) return;
    const timer = window.setTimeout(() => setPendingNavDirection(null), 500);
    return () => window.clearTimeout(timer);
  }, [pendingNavDirection]);

  useEffect(() => {
    return () => {
      if (celebrationTimerRef.current !== null) {
        window.clearTimeout(celebrationTimerRef.current);
      }
      if (soldFlashTimerRef.current !== null) {
        window.clearTimeout(soldFlashTimerRef.current);
      }
    };
  }, []);

  const clearCelebrationTimers = useCallback(() => {
    if (celebrationTimerRef.current !== null) {
      window.clearTimeout(celebrationTimerRef.current);
      celebrationTimerRef.current = null;
    }
    if (soldFlashTimerRef.current !== null) {
      window.clearTimeout(soldFlashTimerRef.current);
      soldFlashTimerRef.current = null;
    }
  }, []);

  const activeTeamName = activeTeam?.name || 'Franchise';
  const activeTeamOwnerName = activeTeam?.ownerName || '';
  const activeTeamSoldPrice = activeTeam?.teamSoldPrice ?? liveTeamBidAmount;
  const activePlayerName = player?.name || 'Player';
  const activePlayerSoldPrice = player?.soldPrice || liveBidAmount;
  const assignedTeamName = assignedTeam?.name || '';

  useEffect(() => {
    if (!isOpen || !lotKey) {
      prevLotSnapshotRef.current = {
        lotKey: null,
        status: 'idle',
        bidAmount: 0,
        isLiveBidding: false,
      };
      clearCelebrationTimers();
      setCelebrationOverlay(null);
      setShowSoldFlash(false);
      setBidPopTick(0);
      return;
    }

    const prev = prevLotSnapshotRef.current;
    if (prev.lotKey !== lotKey) {
      prevLotSnapshotRef.current = {
        lotKey,
        status: currentLotStatus,
        bidAmount: currentLotBidAmount,
        isLiveBidding: currentLotIsLiveBidding,
      };
      clearCelebrationTimers();
      setCelebrationOverlay(null);
      setShowSoldFlash(false);
      setBidPopTick(0);
      return;
    }

    prevLotSnapshotRef.current = {
      lotKey,
      status: currentLotStatus,
      bidAmount: currentLotBidAmount,
      isLiveBidding: currentLotIsLiveBidding,
    };

    if (prev.status !== 'sold' && currentLotStatus === 'sold') {
      clearCelebrationTimers();
      triggerDialogConfetti(confettiCanvasRef.current);
      setShowSoldFlash(true);
      soldFlashTimerRef.current = window.setTimeout(() => {
        soldFlashTimerRef.current = null;
        setShowSoldFlash(false);
      }, 1150);

      setCelebrationOverlay(
        isTeamPhase
          ? {
              key: Date.now(),
              kind: 'sold',
              headline: 'FRANCHISE SOLD!',
              subject: activeTeamName,
              detail: activeTeamOwnerName
                ? `OWNED BY ${activeTeamOwnerName.toUpperCase()}`
                : 'OWNER ASSIGNED',
              priceLabel: formatMoney(activeTeamSoldPrice),
              roundLabel: `ROUND #${teamAuctionRound}`,
            }
          : {
              key: Date.now(),
              kind: 'sold',
              headline: 'SOLD!',
              subject: activePlayerName,
              detail: assignedTeamName
                ? `SOLD TO ${assignedTeamName.toUpperCase()}`
                : 'HAMMER DOWN',
              priceLabel: formatMoney(activePlayerSoldPrice),
            },
      );
      celebrationTimerRef.current = window.setTimeout(() => {
        celebrationTimerRef.current = null;
        setCelebrationOverlay(null);
      }, 2500);
      return;
    }

    if (prev.status !== 'unsold' && currentLotStatus === 'unsold') {
      clearCelebrationTimers();
      setShowSoldFlash(false);
      setCelebrationOverlay(
        isTeamPhase
          ? {
              key: Date.now(),
              kind: 'unsold',
              headline: 'PASSED',
              subject: activeTeamName,
              detail: activeTeamHighestBidder
                ? `HIGHEST BIDDER: ${activeTeamHighestBidder.toUpperCase()} (${formatMoney(liveTeamBidAmount)}) • ROUND #${teamAuctionRound + 1}`
                : `PASSED TO ROUND #${teamAuctionRound + 1}`,
              roundLabel: `ROUND #${teamAuctionRound}`,
            }
          : {
              key: Date.now(),
              kind: 'unsold',
              headline: 'UNSOLD',
              subject: activePlayerName,
              detail: 'MARKED UNSOLD',
            },
      );
      celebrationTimerRef.current = window.setTimeout(() => {
        celebrationTimerRef.current = null;
        setCelebrationOverlay(null);
      }, 1600);
      return;
    }

    if (
      currentLotStatus === 'idle' &&
      (currentLotBidAmount > prev.bidAmount || (!prev.isLiveBidding && currentLotIsLiveBidding))
    ) {
      setBidPopTick((tick) => tick + 1);
      playBidRaiseChime();
      return;
    }

    if (prev.status !== 'idle' && currentLotStatus === 'idle') {
      clearCelebrationTimers();
      setShowSoldFlash(false);
      setCelebrationOverlay(null);
    }
  }, [
    isOpen,
    lotKey,
    currentLotStatus,
    currentLotBidAmount,
    currentLotIsLiveBidding,
    isTeamPhase,
    teamAuctionRound,
    activeTeamName,
    activeTeamOwnerName,
    activeTeamSoldPrice,
    activeTeamHighestBidder,
    liveTeamBidAmount,
    activePlayerName,
    activePlayerSoldPrice,
    assignedTeamName,
    clearCelebrationTimers,
  ]);

  const lotEntranceClass = lotTracker.direction === 'prev' ? 'kapl-tv-enter-prev' : 'kapl-tv-enter-next';

  const teamStats = useMemo(() => {
    const total = teams.length;
    const sold = teams.filter((t) => t.teamAuctionStatus === 'sold' || Boolean(t.ownerName)).length;
    const unsold = teams.filter((t) => t.teamAuctionStatus === 'unsold').length;
    return { total, sold, pending: Math.max(0, total - sold), unsold };
  }, [teams]);

  const { soldCount, pendingCount, totalPlayers } = useMemo(() => {
    const total = playerPool.length;
    let sold = 0;
    let pending = 0;
    for (const item of playerPool) {
      if (item.auctionStatus === 'sold') sold += 1;
      else if (item.auctionStatus === 'pending') pending += 1;
    }
    return { soldCount: sold, pendingCount: pending, totalPlayers: total };
  }, [playerPool]);

  // Sync queue with active round category, age section & age group while keeping spotlighted player highlighted at #1
  const auctionQueue = useMemo(() => {
    if (!player) return [];
    const pendingOthers = playerPool.filter(
      (item) =>
        item.auctionStatus === 'pending' &&
        item.id !== player.id &&
        (selectedCategory === 'all' || item.role === selectedCategory) &&
        (selectedAgeGroup === 'all' ||
          inferAgeGroup(item.tournamentId || tournamentId, item.gender, item.ageGroup) ===
            selectedAgeGroup) &&
        (selectedAgeBracket === 'all' || resolvePlayerAgeBracket(item) === selectedAgeBracket),
    );
    return [player, ...pendingOthers];
  }, [playerPool, player, selectedCategory, selectedAgeGroup, selectedAgeBracket, tournamentId]);

  // Real application events only — never fabricate bid activity
  const tickerItems = useMemo(() => {
    const events: Array<{ id: string; tone: 'sold' | 'unsold' | 'live' | 'info'; text: string }> = [];

    if (isTeamPhase) {
      if (activeTeam) {
        events.push({
          id: `team-stage-${activeTeam.id}`,
          tone: 'live',
          text: `ROUND #${teamAuctionRound} • ON STAGE: ${activeTeam.name}${activeMarquee ? ` (Marquee: ${activeMarquee.name})` : ''} • ${
            activeTeamHighestBidder
              ? `Current Bid ${formatMoney(liveTeamBidAmount)} by ${activeTeamHighestBidder}`
              : `Base ${formatMoney(teamBasePrice)}`
          }`,
        });
      }
      for (const t of teams) {
        if (t.teamAuctionStatus === 'sold' || t.ownerName) {
          events.push({
            id: `team-sold-${t.id}`,
            tone: 'sold',
            text: `FRANCHISE SOLD: ${t.name} acquired by ${t.ownerName} for ${formatMoney(t.teamSoldPrice ?? teamBasePrice)}`,
          });
        } else if (t.teamAuctionStatus === 'unsold') {
          events.push({
            id: `team-unsold-${t.id}`,
            tone: 'unsold',
            text: `PASSED TO ROUND #${teamAuctionRound + 1}: ${t.name} (${
              t.teamHighestBidderName
                ? `Highest: ${t.teamHighestBidderName} @ `
                : 'Bid '
            }${formatMoney(Math.max(teamBasePrice, Number(t.teamLastBid ?? 0)))})`,
          });
        }
      }
      events.push({
        id: 'team-pool-summary',
        tone: 'info',
        text: `TEAM AUCTION ROUND #${teamAuctionRound}: ${teamStats.sold}/${teamStats.total} Owners Assigned • ${teamStats.pending} Remaining`,
      });
      return events;
    }

    if (player) {
      events.push({
        id: `stage-${player.id}`,
        tone: 'live',
        text:
          isLiveBidding && leadingBidderTeam
            ? `ON STAGE: ${player.name} (${formatPlayerRole(player.role)}) • Current Bid ${formatMoney(liveBidAmount)} by ${leadingBidderTeam.name}`
            : `ON STAGE: ${player.name} (${formatPlayerRole(player.role)}) • Base Price ${formatMoney(player.basePrice)}`,
      });
    }

    for (const log of salesHistory.slice(0, 12)) {
      if (log.status === 'sold') {
        events.push({
          id: log.id || `sold-${log.playerId}`,
          tone: 'sold',
          text: `SOLD: ${log.playerName} (${formatPlayerRole(log.playerRole)}) joined ${log.teamName || 'Franchise'} for ${formatMoney(log.amount)}`,
        });
      } else {
        events.push({
          id: log.id || `unsold-${log.playerId}`,
          tone: 'unsold',
          text: `UNSOLD: ${log.playerName} (${formatPlayerRole(log.playerRole)}) returns to unsold pool`,
        });
      }
    }

    events.push({
      id: 'pool-summary',
      tone: 'info',
      text: `KAPL 3.0 POOL: ${soldCount}/${totalPlayers} Sold • ${pendingCount} Pending • ${teams.length} Franchises`,
    });

    return events;
  }, [
    isTeamPhase,
    activeTeam,
    activeMarquee,
    activeTeamHighestBidder,
    liveTeamBidAmount,
    teamAuctionRound,
    teamBasePrice,
    teams,
    teamStats,
    player,
    isLiveBidding,
    leadingBidderTeam,
    liveBidAmount,
    salesHistory,
    soldCount,
    totalPlayers,
    pendingCount,
  ]);

  const resolvedAgeGroup = player
    ? inferAgeGroup(player.tournamentId || tournamentId, player.gender, player.ageGroup)
    : 'mens';
  const genderLabel =
    player && (player.gender === 'female' || resolvedAgeGroup === 'womens' || resolvedAgeGroup === 'girls')
      ? 'Female'
      : 'Male';
  const statusLabel = player ? getPlayerStatusLabel(player.playerStatus, player.experience) : 'New Player';
  const experienceLabel = player ? formatPlayerExperience(player.experience) : null;
  const hasStoryHighlights = Boolean(
    player &&
      (formatMultilineInline(player.playerNotes || player.bio) ||
        formatMultilineInline(player.pastAchievements)),
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="tv-stage-title"
      onClose={onClose}
      className="open:flex flex-col m-0 p-2.5 sm:p-4 lg:p-5 w-full max-w-none h-[100dvh] max-h-none bg-slate-950 text-foreground border-0 backdrop:bg-slate-950/95 overflow-hidden relative"
    >
      {isOpen && (
        <>
          {/* Subtle Stadium Obsidian Floodlights (preserving existing amber/cyan/emerald palette) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <div className="absolute -top-24 left-1/4 w-96 h-64 rounded-full bg-amber-500/10 blur-3xl" />
            <div className="absolute -top-24 right-1/4 w-96 h-64 rounded-full bg-cyan-500/10 blur-3xl" />
            <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-[36rem] h-48 rounded-full bg-amber-500/5 blur-3xl" />
          </div>

          {/* 1. HEADER */}
          <header className="relative z-10 flex items-center justify-between gap-3 pb-2.5 lg:pb-3 border-b border-white/10 shrink-0">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-amber-400 via-amber-500 to-yellow-400 flex items-center justify-center shadow-lg shadow-amber-500/25 text-slate-950 font-black shrink-0">
                <span className="text-base sm:text-lg" aria-hidden="true">🔨</span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display text-sm sm:text-base font-black text-foreground tracking-tight">
                    KAPL
                  </span>
                  <Badge variant="gold" className="text-[10px] px-1.5 py-0 font-black tracking-wider">
                    3.0
                  </Badge>
                  <span className="hidden sm:inline text-white/25">|</span>
                  <h1
                    id="tv-stage-title"
                    className="text-xs sm:text-base lg:text-lg font-black text-amber-400 tracking-wide truncate uppercase"
                  >
                    KAPL 3.0 LIVE STADIUM STAGE
                  </h1>
                  <Badge
                    variant="outline"
                    className="hidden md:inline-flex text-[10px] font-bold border-white/20 bg-white/[0.05] text-slate-200 uppercase tracking-wider"
                  >
                    {tournamentId === 'kapl-3-womens' ? "Women's League" : "Men's League"}
                    {isTeamPhase
                      ? ` • Team Auction • Round #${teamAuctionRound}`
                      : `${selectedAgeBracket !== 'all' ? ` • ${formatAgeBracket(selectedAgeBracket)}` : ''}${selectedAgeGroup !== 'all' ? ` • ${formatAgeGroup(selectedAgeGroup)}` : ''} • ${CATEGORY_ROUND_LABELS[selectedCategory]}`}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-red-600/20 border border-red-500/50 text-red-400 text-[11px] sm:text-xs font-black tracking-wider uppercase">
                <span className="relative flex h-2 w-2">
                  <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
                </span>
                <Radio className="w-3.5 h-3.5 text-red-400 hidden sm:inline" />
                <span>LIVE AUCTION</span>
              </div>

              {isAdmin && (onPrev || onNext) && (
                <div className="hidden sm:flex items-center gap-1 border-r border-white/15 pr-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handlePrevLot}
                    aria-label="Previous candidate"
                    className="h-8 w-8 border-white/20 bg-white/[0.04] text-foreground hover:bg-white/10"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleNextLot}
                    aria-label="Next candidate"
                    className="h-8 w-8 border-white/20 bg-white/[0.04] text-foreground hover:bg-white/10"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onToggleFullscreen}
                className="h-8 text-xs font-bold border-white/20 bg-white/[0.04] text-foreground hover:bg-white/10 gap-1.5"
              >
                {isTvFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isTvFullscreen ? 'Window' : 'Fullscreen'}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="h-8 text-xs font-bold border-white/20 bg-white/[0.04] text-foreground hover:bg-white/10 gap-1"
              >
                <Tv className="w-3.5 h-3.5 text-amber-400" />
                <span>Exit</span>
              </Button>
            </div>
          </header>

          {/* 3-COLUMN STAGE: Left 24% Wallets | Centre 52% Spotlight | Right 24% Queue */}
          <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,24fr)_minmax(0,52fr)_minmax(0,24fr)] gap-3 lg:gap-4 items-stretch my-2.5 lg:my-3 min-h-0 overflow-y-auto lg:overflow-hidden">
            {/* 3. CENTRE SECTION – PLAYER OR TEAM SPOTLIGHT (first on mobile/tablet, middle 52% on desktop) */}
            <section
              aria-label={isTeamPhase ? 'Franchise Team Spotlight' : 'Player Spotlight'}
              className="lg:col-start-2 lg:row-start-1 flex flex-col items-center justify-center min-h-0 min-w-0"
            >
              {isTeamPhase && activeTeam ? (
                <div
                  key={activeTeam.id}
                  className={`${lotEntranceClass} relative overflow-hidden w-full h-full flex flex-col items-center justify-between text-center rounded-3xl border-2 bg-gradient-to-b backdrop-blur-xl p-4 sm:p-6 lg:p-7 min-w-0 ${
                    isTeamLotSold
                      ? 'border-emerald-400/75 from-slate-900/95 via-emerald-950/35 to-emerald-950/30 shadow-[0_0_40px_-8px_rgba(16,185,129,0.45)]'
                      : 'kapl-tv-spotlight-glow border-amber-500/45 from-slate-900/95 via-slate-900/80 to-amber-950/20'
                  }`}
                >
                  <SpotlightStageOverlays showSoldFlash={showSoldFlash} />
                  {/* Top Status Pill / Owner Confirmed Banner */}
                  <div className="kapl-tv-stagger-1 w-full flex justify-center shrink-0">
                    {isTeamLotSold ? (
                      <div className="w-full max-w-xl rounded-2xl border-2 border-emerald-400/70 bg-gradient-to-r from-emerald-950/90 via-emerald-700/80 to-emerald-950/90 px-4 py-2.5 sm:py-3 shadow-xl shadow-emerald-500/25 flex items-center justify-center gap-3 min-w-0">
                        <TeamBadge team={activeTeam} size="md" showName={false} className="shrink-0" />
                        <div className="text-left min-w-0">
                          <span className="text-[10px] sm:text-xs font-black tracking-widest text-emerald-200 uppercase block">
                            FRANCHISE HAMMER DOWN • ROUND #{teamAuctionRound}
                          </span>
                          <span className="text-sm sm:text-lg lg:text-xl font-black text-white truncate block">
                            OWNED BY {String(activeTeam.ownerName || 'OWNER').toUpperCase()} FOR {formatMoney(activeTeam.teamSoldPrice ?? liveTeamBidAmount)}
                          </span>
                        </div>
                        <Crown className="w-5 h-5 sm:w-6 sm:h-6 text-yellow-300 shrink-0 hidden sm:block" />
                      </div>
                    ) : isTeamLotUnsold ? (
                      <div className="inline-flex items-center gap-2 bg-destructive text-destructive-foreground px-5 py-2 rounded-full font-black text-xs sm:text-base shadow-lg max-w-full truncate">
                        PASSED TO ROUND #{teamAuctionRound + 1}
                        {activeTeamHighestBidder ? ` • HIGHEST: ${activeTeamHighestBidder.toUpperCase()}` : ''}
                      </div>
                    ) : isTeamLiveBidding ? (
                      <div className="inline-flex items-center gap-2 bg-amber-500/15 border border-amber-400/50 text-amber-300 px-4 py-1.5 rounded-full font-black text-xs sm:text-sm tracking-wider uppercase">
                        <Radio className="w-3.5 h-3.5 text-red-400 animate-pulse" />
                        TEAM AUCTION • ROUND #{teamAuctionRound}
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-2 bg-amber-500/15 border border-amber-400/50 text-amber-300 px-4 py-1.5 rounded-full font-black text-xs sm:text-sm tracking-wider uppercase">
                        <Crown className="w-3.5 h-3.5 text-amber-400" />
                        TEAM AUCTION • ROUND #{teamAuctionRound}
                      </div>
                    )}
                  </div>

                  {/* Team Crest + Name + Included Marquee Player */}
                  <div className="kapl-tv-stagger-2 flex flex-col items-center justify-center my-2 min-w-0 min-h-0 flex-1 w-full overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <div className="flex items-center justify-center gap-4 mb-2">
                      <TeamBadge team={activeTeam} size="lg" showName={false} />
                    </div>
                    <div className="flex items-center justify-center gap-2 mb-1">
                      <Badge variant="outline" className="text-xs font-bold border-white/20">
                        Group {activeTeam.group}
                      </Badge>
                      <Badge variant="outline" className="text-xs font-mono font-bold border-emerald-500/35 text-emerald-300 bg-emerald-500/10">
                        Player Purse Ready: {formatMoney(activeTeam.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE)}
                      </Badge>
                    </div>
                    <h2 className="text-[clamp(1.75rem,1.2rem+2vw,3.5rem)] leading-tight font-black text-white tracking-tight break-words max-w-full px-2">
                      {activeTeam.name}
                    </h2>

                    {activeMarquee && (
                      <div className="mt-3 w-full max-w-xl rounded-2xl border-2 border-amber-400/40 bg-amber-500/[0.08] p-3.5 sm:p-4 text-left space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-300">
                            <Sparkles className="w-3.5 h-3.5" />
                            INCLUDED MARQUEE PLAYER
                          </span>
                          {getRoleBadge(activeMarquee.role)}
                        </div>
                        <div className="flex items-center gap-3.5">
                          <Avatar className="w-16 h-16 sm:w-20 sm:h-20 border-2 border-amber-400 shadow-lg shrink-0">
                            <AvatarImage src={activeMarquee.photoUrl || undefined} alt={activeMarquee.name} className="object-cover" />
                            <AvatarFallback className="bg-amber-500/20 text-amber-300 text-xl font-black">
                              {activeMarquee.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="text-xl sm:text-2xl font-black text-white truncate">
                              {activeMarquee.name}
                            </p>
                            <p className="text-xs sm:text-sm text-slate-200">
                              🏏 {activeMarquee.battingStyle || 'Right-hand bat'} • ⚡ {activeMarquee.bowlingStyle || 'None'}
                            </p>
                            {activeMarquee.previousTeam && (
                              <p className="text-xs text-amber-200/90 mt-0.5">
                                🏟️ Prev Team: {activeMarquee.previousTeam}
                              </p>
                            )}
                          </div>
                        </div>
                        <PlayerHighlights player={activeMarquee} variant="tv" />
                      </div>
                    )}
                  </div>

                  {/* Base Price & Live Team Bid */}
                  <div className="kapl-tv-stagger-3 w-full max-w-2xl shrink-0">
                    {isTeamLotSold ? (
                      <div className="rounded-2xl border-2 border-emerald-400/60 bg-gradient-to-r from-slate-950 via-emerald-950/35 to-slate-950 px-5 py-3.5 sm:py-4 shadow-[0_0_32px_-8px_rgba(16,185,129,0.4)] grid grid-cols-[1fr_auto_1fr] items-center gap-4">
                        <div className="text-center min-w-0">
                          <span className="text-[10px] sm:text-xs font-bold tracking-widest text-slate-300/80 uppercase block">
                            Owner Assigned
                          </span>
                          <span className="text-lg sm:text-2xl font-black text-white truncate block">
                            {activeTeam.ownerName}
                          </span>
                        </div>
                        <div className="h-10 w-px bg-emerald-400/30" aria-hidden="true" />
                        <div className="text-center min-w-0">
                          <span className="text-[10px] sm:text-xs font-black tracking-widest text-emerald-300 uppercase block">
                            Franchise Bid
                          </span>
                          <span className="text-[clamp(1.5rem,1.05rem+1.6vw,2.75rem)] leading-none font-black font-mono text-emerald-400 tabular-nums">
                            {formatMoney(activeTeam.teamSoldPrice ?? liveTeamBidAmount)}
                          </span>
                        </div>
                      </div>
                    ) : isTeamLiveBidding ? (
                      <LiveBidPanel
                        basePrice={teamBasePrice}
                        bidAmount={liveTeamBidAmount}
                        bidLabel={isTeamLotUnsold ? 'PASSED • CARRIED BID' : 'LIVE FRANCHISE BID'}
                        lotKey={lotKey}
                        bidPopTick={bidPopTick}
                        leadingBidderLabel={activeTeamHighestBidder}
                      />
                    ) : (
                      <div
                        aria-live="polite"
                        aria-atomic="true"
                        className="rounded-2xl border-2 border-amber-400/60 bg-gradient-to-r from-slate-950 via-amber-950/35 to-slate-950 px-5 py-4 sm:py-5 shadow-[0_0_32px_-8px_rgba(234,179,8,0.45)] flex flex-col items-center justify-center gap-1"
                      >
                        <span className="text-[clamp(1.65rem,1.1rem+1.9vw,3.15rem)] leading-none font-black font-mono text-amber-400 tracking-tight tabular-nums">
                          BASE PRICE – {formatMoney(teamBasePrice)}
                        </span>
                        <span className="text-[11px] sm:text-xs font-semibold tracking-widest text-amber-200/75 uppercase">
                          Franchise Ownership Starting Bid
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : player ? (
                <div
                  key={player.id}
                  className={`${lotEntranceClass} relative overflow-hidden w-full h-full flex flex-col items-center justify-between text-center rounded-3xl border-2 bg-gradient-to-b backdrop-blur-xl p-4 sm:p-6 lg:p-7 min-w-0 ${
                    isSold
                      ? 'border-emerald-400/75 from-slate-900/95 via-emerald-950/35 to-emerald-950/30 shadow-[0_0_40px_-8px_rgba(16,185,129,0.45)]'
                      : 'kapl-tv-spotlight-glow border-amber-500/45 from-slate-900/95 via-slate-900/80 to-amber-950/20'
                  }`}
                >
                <SpotlightStageOverlays showSoldFlash={showSoldFlash} />
                {/* Status Pill / Sold Franchise Crest Celebration */}
                <div className="kapl-tv-stagger-1 w-full flex justify-center shrink-0">
                  {isSold && assignedTeam ? (
                    <div className="w-full max-w-xl rounded-2xl border-2 border-emerald-400/70 bg-gradient-to-r from-emerald-950/90 via-emerald-700/80 to-emerald-950/90 px-4 py-2.5 sm:py-3 shadow-xl shadow-emerald-500/25 flex items-center justify-center gap-3 min-w-0">
                      <TeamBadge team={assignedTeam} size="md" showName={false} className="shrink-0" />
                      <div className="text-left min-w-0">
                        <span className="text-[10px] sm:text-xs font-black tracking-widest text-emerald-200 uppercase block">
                          HAMMER DOWN • WINNING FRANCHISE
                        </span>
                        <span className="text-sm sm:text-lg lg:text-xl font-black text-white truncate block">
                          SOLD TO {assignedTeam.name.toUpperCase()} FOR {formatMoney(player.soldPrice || player.basePrice)}
                        </span>
                      </div>
                      <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-yellow-300 shrink-0 hidden sm:block" />
                    </div>
                  ) : isUnsold ? (
                    <div className="inline-flex items-center gap-2 bg-destructive text-destructive-foreground px-5 py-2 rounded-full font-black text-sm sm:text-lg shadow-lg">
                      MARKED UNSOLD
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 bg-amber-500/15 border border-amber-400/50 text-amber-300 px-4 py-1.5 rounded-full font-black text-xs sm:text-sm tracking-wider uppercase">
                      <Radio className="w-3.5 h-3.5 text-red-400" />
                      PLAYER SPOTLIGHT
                    </div>
                  )}
                </div>

                {/* Avatar + Identity + Styles + Notes & Achievements */}
                <div className="kapl-tv-stagger-2 flex flex-col items-center justify-center my-1.5 sm:my-2 min-w-0 min-h-0 flex-1 w-full overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <div className={`relative shrink-0 ${hasStoryHighlights ? 'mb-2 sm:mb-3' : 'mb-3 sm:mb-4'}`}>
                    <Avatar
                      className={`border-4 border-amber-400 shadow-2xl shadow-amber-500/20 rounded-full ${
                        hasStoryHighlights
                          ? 'w-24 h-24 sm:w-32 sm:h-32 md:w-36 md:h-36 xl:w-40 xl:h-40'
                          : 'w-28 h-28 sm:w-36 sm:h-36 md:w-44 md:h-44 xl:w-48 xl:h-48'
                      }`}
                    >
                      <AvatarImage
                        src={player.photoUrl || undefined}
                        alt={player.name}
                        className="object-cover"
                        {...({ fetchpriority: 'high' } as Record<string, string>)}
                      />
                      <AvatarFallback className="bg-amber-500/20 text-amber-300 text-3xl sm:text-5xl font-black">
                        {(player.name || 'P').slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    {player.jerseyNumber && (
                      <Badge className="absolute -bottom-1 -right-1 bg-slate-950 border-2 border-amber-400 text-amber-300 font-mono text-xs sm:text-sm font-black px-2.5 py-0.5 rounded-full shadow-lg">
                        #{player.jerseyNumber}
                      </Badge>
                    )}
                  </div>

                  {/* Badges Row: Role, Gender (+ Age & Section), New Player (when applicable) / History */}
                  <div className="flex flex-wrap items-center justify-center gap-2 mb-1.5">
                    {getRoleBadge(player.role)}
                    <Badge
                      variant="outline"
                      className="text-xs font-bold border-cyan-500/35 text-cyan-300 bg-cyan-500/10"
                    >
                      {player.age ? `Age ${player.age} yrs • ` : ''}
                      {formatAgeBracket(resolvePlayerAgeBracket(player))} • {genderLabel}
                    </Badge>
                    {statusLabel === 'New Player' ? (
                      <Badge
                        variant="outline"
                        className="text-xs font-bold border-emerald-500/40 text-emerald-300 bg-emerald-500/10"
                      >
                        New Player
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-xs font-bold border-amber-500/40 text-amber-300 bg-amber-500/10"
                      >
                        Old Player{experienceLabel ? ` • ${experienceLabel}` : ''}
                      </Badge>
                    )}
                  </div>

                  {/* Large Player Name */}
                  <h2
                    className={`leading-tight font-black text-white tracking-tight break-words max-w-full px-2 ${
                      hasStoryHighlights
                        ? 'text-[clamp(1.65rem,1.15rem+1.8vw,3.25rem)]'
                        : 'text-[clamp(1.85rem,1.25rem+2.1vw,3.75rem)]'
                    }`}
                  >
                    {player.name}
                  </h2>

                  {/* Batting Style, Bowling Style & Previous Team */}
                  <div className="flex items-center justify-center gap-2 sm:gap-2.5 text-xs sm:text-sm lg:text-base text-slate-200 mt-2 flex-wrap">
                    <span className="bg-white/[0.05] border border-white/15 px-3 py-1 rounded-xl font-semibold">
                      🏏 Batting: {player.battingStyle || 'Right-hand bat'}
                    </span>
                    <span className="bg-white/[0.05] border border-white/15 px-3 py-1 rounded-xl font-semibold">
                      ⚡ Bowling: {player.bowlingStyle || 'None'}
                    </span>
                    {player.previousTeam && (
                      <span className="bg-amber-500/10 border border-amber-500/30 text-amber-200 px-3 py-1 rounded-xl font-semibold">
                        🏟️ Prev Team: {player.previousTeam}
                      </span>
                    )}
                  </div>

                  {/* Player Note & Past Achievements */}
                  <PlayerHighlights player={player} variant="tv" className="mt-2.5" />
                </div>

                {/* BASE PRICE & LIVE CURRENT BID PANEL */}
                <div className="kapl-tv-stagger-3 w-full max-w-2xl shrink-0">
                  {isSold ? (
                    <div className="rounded-2xl border-2 border-emerald-400/60 bg-gradient-to-r from-slate-950 via-emerald-950/35 to-slate-950 px-5 py-3.5 sm:py-4 shadow-[0_0_32px_-8px_rgba(16,185,129,0.4)] grid grid-cols-[1fr_auto_1fr] items-center gap-4">
                      <div className="text-center min-w-0">
                        <span className="text-[10px] sm:text-xs font-bold tracking-widest text-slate-300/80 uppercase block">
                          Base Price
                        </span>
                        <span className="text-lg sm:text-2xl font-black font-mono text-amber-300/90 tabular-nums">
                          {formatMoney(player.basePrice)}
                        </span>
                      </div>
                      <div className="h-10 w-px bg-emerald-400/30" aria-hidden="true" />
                      <div className="text-center min-w-0">
                        <span className="text-[10px] sm:text-xs font-black tracking-widest text-emerald-300 uppercase block">
                          Final Sold Price
                        </span>
                        <span className="text-[clamp(1.5rem,1.05rem+1.6vw,2.75rem)] leading-none font-black font-mono text-emerald-400 tabular-nums">
                          {formatMoney(player.soldPrice || liveBidAmount)}
                        </span>
                      </div>
                    </div>
                  ) : isLiveBidding ? (
                    <LiveBidPanel
                      basePrice={player.basePrice}
                      bidAmount={liveBidAmount}
                      bidLabel="LIVE CURRENT BID"
                      lotKey={lotKey}
                      bidPopTick={bidPopTick}
                      leadingTeam={leadingBidderTeam}
                    />
                  ) : (
                    <div
                      aria-live="polite"
                      aria-atomic="true"
                      className="rounded-2xl border-2 border-amber-400/60 bg-gradient-to-r from-slate-950 via-amber-950/35 to-slate-950 px-5 py-4 sm:py-5 shadow-[0_0_32px_-8px_rgba(234,179,8,0.45)] flex flex-col items-center justify-center gap-1"
                    >
                      <span className="text-[clamp(1.65rem,1.1rem+1.9vw,3.15rem)] leading-none font-black font-mono text-amber-400 tracking-tight tabular-nums">
                        BASE PRICE – {formatMoney(player.basePrice)}
                      </span>
                      <span className="text-[11px] sm:text-xs font-semibold tracking-widest text-amber-200/75 uppercase">
                        Official Starting Auction Reserve
                      </span>
                    </div>
                  )}
                </div>
              </div>
              ) : null}
            </section>

            {/* 2. LEFT SECTION – FRANCHISE WALLETS (24% on lg+) */}
            <aside
              aria-label="Franchise Wallets"
              className="lg:col-start-1 lg:row-start-1 flex flex-col min-h-0 min-w-0 bg-card/80 backdrop-blur-md border border-amber-500/20 rounded-3xl p-3 lg:p-3.5 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-white/10 shrink-0">
                <h2 className="text-xs font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5 font-sans">
                  <Wallet className="w-3.5 h-3.5 shrink-0" />
                  {isTeamPhase ? 'Franchise Owners & Purses' : 'Franchise Wallets'}
                </h2>
                <Badge variant="outline" className="text-[10px] font-mono border-white/15 text-muted-foreground">
                  {teams.length} Teams
                </Badge>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain min-h-0 pr-0.5">
                <div className="flex flex-col gap-2">
                  {teams.map((t) => {
                    const squadCount = t.players?.length || 0;
                    const maxSquad = t.maxSquadSize || 10;
                    const initialPurse = t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE;
                    const remainingPurse =
                      t.remainingPurse !== undefined && squadCount === 0
                        ? initialPurse
                        : t.remainingPurse ?? initialPurse;
                    const spentPurse = Math.max(0, initialPurse - remainingPurse);
                    const budgetUsedPct =
                      initialPurse > 0 ? Math.min(100, Math.round((spentPurse / initialPurse) * 100)) : 0;
                    const hasOwner = t.teamAuctionStatus === 'sold' || Boolean(t.ownerName);

                    return (
                      <div
                        key={t.id}
                        className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-400/40 hover:bg-white/[0.07] min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <TeamBadge team={t} size="sm" showName={false} />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-white truncate">{t.name}</p>
                              <p className="text-[10px] text-muted-foreground flex items-center gap-1 truncate">
                                <Users className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                <span className="truncate">
                                  {isTeamPhase
                                    ? (hasOwner
                                        ? `Owner: ${t.ownerName}`
                                        : t.teamAuctionStatus === 'unsold'
                                          ? (t.teamHighestBidderName ? `Highest: ${t.teamHighestBidderName} • Next Rd` : `Next Round`)
                                          : t.teamHighestBidderName
                                            ? `Highest: ${t.teamHighestBidderName}`
                                            : `Purse: ${formatMoney(remainingPurse)}`)
                                    : `Squad ${squadCount}/${maxSquad}`}
                                </span>
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-mono font-black text-amber-400 leading-none">
                              {isTeamPhase && hasOwner && t.teamSoldPrice
                                ? formatMoney(t.teamSoldPrice)
                                : formatMoney(remainingPurse)}
                            </p>
                            <p className="text-[9px] text-muted-foreground mt-0.5 tabular-nums">
                              {isTeamPhase
                                ? (hasOwner ? `Purse ${formatMoney(remainingPurse)}` : 'Unassigned')
                                : `${budgetUsedPct}% used`}
                            </p>
                          </div>
                        </div>

                        {/* Budget Usage Progress Bar */}
                        <div
                          className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden"
                          aria-label={`${t.name} budget usage ${budgetUsedPct}%`}
                        >
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-500"
                            style={{ width: `${budgetUsedPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </aside>

            {/* 4. RIGHT SECTION – AUCTION QUEUE (24% on lg+) */}
            <aside
              aria-label={isTeamPhase ? 'Franchise Lot Queue' : 'Auction Queue'}
              className="lg:col-start-3 lg:row-start-1 flex flex-col gap-2.5 min-h-0 min-w-0 bg-card/80 backdrop-blur-md border border-amber-500/20 rounded-3xl p-3 lg:p-3.5 shadow-xl"
            >
              {/* Top Stats: SOLD and PENDING */}
              <div className="grid grid-cols-2 gap-2 shrink-0">
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 p-2.5 text-center">
                  <span className="text-[10px] text-emerald-300 uppercase font-black tracking-wider block">
                    {isTeamPhase ? 'OWNERS SET' : 'SOLD'}
                  </span>
                  <span className="text-lg sm:text-xl font-black font-mono text-emerald-400 tabular-nums transition-all duration-300">
                    {isTeamPhase ? `${teamStats.sold}/${teamStats.total}` : `${soldCount}/${totalPlayers}`}
                  </span>
                </div>
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-2.5 text-center">
                  <span className="text-[10px] text-amber-300 uppercase font-black tracking-wider block">
                    {isTeamPhase ? `ROUND #${teamAuctionRound}` : 'PENDING'}
                  </span>
                  <span className="text-lg sm:text-xl font-black font-mono text-amber-400 tabular-nums transition-all duration-300">
                    {isTeamPhase ? teamStats.pending : pendingCount}
                  </span>
                </div>
              </div>

              {/* Upcoming Queue Header */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 shrink-0">
                <h2 className="text-xs font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5 font-sans">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  {isTeamPhase ? 'Franchise Lots' : 'Auction Queue'}
                </h2>
                <span className="text-[10px] text-muted-foreground font-mono">
                  {isTeamPhase ? `${teams.length} Teams` : `${auctionQueue.length} Listed`}
                </span>
              </div>

              {/* Queue Cards */}
              <div className="flex-1 overflow-y-auto overscroll-contain min-h-0 pr-0.5 space-y-2">
                {isTeamPhase ? (
                  teams.map((t, idx) => {
                    const isCurrentSelected = t.id === activeTeam?.id;
                    const marquee = resolveTeamMarqueePlayer(t, playerPool);
                    const tSold = t.teamAuctionStatus === 'sold' || Boolean(t.ownerName);
                    const tUnsold = t.teamAuctionStatus === 'unsold';
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border transition-all min-w-0 ${
                          isCurrentSelected
                            ? 'bg-amber-500/15 border-2 border-amber-400 shadow-md shadow-amber-500/15'
                            : tSold
                              ? 'bg-emerald-500/10 border-emerald-500/30'
                              : 'bg-white/[0.04] border-white/10'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-black font-mono shrink-0 ${
                            isCurrentSelected
                              ? 'bg-amber-400 text-slate-950'
                              : tSold
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-white/10 text-amber-300'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <TeamBadge team={t} size="sm" showName={false} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-xs font-bold text-white truncate">{t.name}</p>
                            {isCurrentSelected && (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                                LIVE
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {tSold
                              ? `👑 ${t.ownerName}`
                              : tUnsold
                                ? t.teamHighestBidderName
                                  ? `⏭️ Highest: ${t.teamHighestBidderName}`
                                  : `⏭️ Next Round`
                                : t.teamHighestBidderName
                                  ? `🔥 Highest: ${t.teamHighestBidderName}`
                                  : `⭐ ${marquee?.name || 'Franchise Lot'}`}
                          </p>
                        </div>
                        <span className="text-xs font-mono font-black text-amber-400 shrink-0">
                          {tSold && t.teamSoldPrice
                            ? formatMoney(t.teamSoldPrice)
                            : isCurrentSelected
                              ? formatMoney(liveTeamBidAmount)
                              : formatMoney(Math.max(teamBasePrice, Number(t.teamLastBid ?? 0)))}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  auctionQueue.map((item, idx) => {
                  const isCurrentSelected = item.id === player?.id;
                  const itemAgeGroup = inferAgeGroup(
                    item.tournamentId || tournamentId,
                    item.gender,
                    item.ageGroup,
                  );
                  const itemGender =
                    item.gender === 'female' ||
                    itemAgeGroup === 'womens' ||
                    itemAgeGroup === 'girls'
                      ? 'Female'
                      : 'Male';

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center gap-2.5 p-2 rounded-xl border transition-all min-w-0 ${
                        isCurrentSelected
                          ? 'bg-amber-500/15 border-2 border-amber-400 shadow-md shadow-amber-500/15'
                          : 'bg-white/[0.04] border-white/10'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-black font-mono shrink-0 ${
                          isCurrentSelected
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-white/10 text-amber-300'
                        }`}
                      >
                        {idx + 1}
                      </span>

                      <Avatar className="w-9 h-9 border border-white/15 shrink-0">
                        <AvatarImage
                          src={item.photoUrl || undefined}
                          alt={item.name}
                          loading={isCurrentSelected ? undefined : 'lazy'}
                          className="object-cover"
                        />
                        <AvatarFallback className="bg-amber-500/15 text-amber-300 text-[10px] font-black">
                          {(item.name || 'P').slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-xs font-bold text-white truncate">{item.name}</p>
                          {isCurrentSelected && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                              LIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground capitalize truncate">
                          {item.age ? `Age ${item.age} • ` : ''}{formatAgeBracket(resolvePlayerAgeBracket(item))} • {formatPlayerRole(item.role)} • {itemGender}
                        </p>
                      </div>

                      <span className="text-xs font-mono font-black text-amber-400 shrink-0">
                        {formatMoney(item.basePrice)}
                      </span>
                    </div>
                  );
                })
                )}
              </div>
            </aside>
          </div>

          {/* 5. BOTTOM SECTION – LIVE ACTIVITY TICKER */}
          <footer className="relative z-10 shrink-0 border-t border-white/10 pt-2">
            <div className="kapl-tv-ticker flex items-center gap-2 bg-card/90 border border-amber-500/25 rounded-2xl px-2.5 py-1.5 overflow-hidden">
              <div className="inline-flex items-center gap-1.5 bg-red-600/20 border border-red-500/40 text-red-400 px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                LIVE FEED
              </div>

              <div className="flex-1 min-w-0 overflow-hidden">
                <div
                  data-paused={isTickerPaused ? 'true' : 'false'}
                  className="kapl-tv-ticker-track flex items-center gap-6 whitespace-nowrap w-max motion-reduce:w-full motion-reduce:overflow-x-auto"
                >
                  {[...tickerItems, ...tickerItems].map((ev, idx) => (
                    <span
                      key={`${ev.id}-${idx}`}
                      aria-hidden={idx >= tickerItems.length ? 'true' : undefined}
                      className={`inline-flex items-center gap-2 text-xs font-semibold ${
                        ev.tone === 'sold'
                          ? 'text-emerald-400'
                          : ev.tone === 'unsold'
                            ? 'text-red-400'
                            : ev.tone === 'live'
                              ? 'text-amber-300'
                              : 'text-slate-200'
                      } ${idx >= tickerItems.length ? 'motion-reduce:hidden' : ''}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400/70 shrink-0" />
                      <span>{ev.text}</span>
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsTickerPaused((prev) => !prev)}
                aria-label={isTickerPaused ? 'Play live activity ticker' : 'Pause live activity ticker'}
                className="h-7 w-7 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                {isTickerPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
            </div>
          </footer>

          <StageCelebrationOverlay overlay={celebrationOverlay} />
          <canvas
            ref={confettiCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full z-40"
          />
        </>
      )}
    </dialog>
  );
}
