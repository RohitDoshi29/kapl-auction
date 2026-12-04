import { useState, useEffect, useMemo, useRef } from 'react';
import { AgeGroup, AuctionState, PlayerRecord, Team, PlayerRole } from '@/lib/cricketTypes';
import { isEmailTeamOwner } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { Card } from '@/components/ui/card';
import { AuctionSaleLog } from '@/hooks/useAuction';
import { BigScreenTvStage } from '@/components/auction/BigScreenTvStage';
import { PlayerProfileCard, getRoleBadge } from './PlayerProfileCard';
import { AdminDecisionPanel } from './AdminDecisionPanel';
import { OwnerAnalyticsPanel } from './OwnerAnalyticsPanel';
import { AuctionTicker } from './AuctionTicker';
import { AutoAdvanceBanner } from './AutoAdvanceBanner';
import { TopStageBar } from './TopStageBar';
import { AuctionCompletedBanner } from './AuctionCompletedBanner';
import { EmptyStateCard } from './EmptyStateCard';
import { UpcomingCandidates } from './UpcomingCandidates';
import { SoldBanner, UnsoldBanner } from './StatusBanners';

interface SinglePlayerAuctionStageProps {
  player: PlayerRecord | null;
  playerPool?: PlayerRecord[];
  teams: Team[];
  isAdmin?: boolean;
  tournamentId?: string;
  selectedCategory?: PlayerRole | 'all';
  selectedAgeGroup?: AgeGroup | 'all';
  selectedPlayerId?: string;
  onAddPlayer?: (data: any) => Promise<any>;
  onResetAuction?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  onSpotlightPlayer?: (player: PlayerRecord) => void;
  currentBid?: number;
  activeStatePlayerId?: string | null;
  auctionStatus?: AuctionState['status'];
  highestBidderTeamId?: string | null;
  onSyncLiveBid?: (amount: number, expectedPlayerId?: string) => Promise<void> | void;
  onDecideSold?: (playerId: string, teamId: string, amount: number) => void;
  onDecideUnsold?: (playerId: string) => void;
  onRevert?: (playerId: string) => void;
  salesHistory?: AuctionSaleLog[];
  autoAdvanceCountdown?: number | null;
  onCancelAutoAdvance?: () => void;
}

export function SinglePlayerAuctionStage({
  player,
  playerPool = [],
  teams = [],
  isAdmin = false,
  tournamentId = 'kapl-3-mens',
  selectedCategory = 'all',
  selectedAgeGroup = 'all',
  onAddPlayer,
  onResetAuction,
  onNext = () => {},
  onPrev = () => {},
  onSpotlightPlayer,
  currentBid,
  activeStatePlayerId,
  auctionStatus,
  highestBidderTeamId,
  onSyncLiveBid,
  onDecideSold = () => {},
  onDecideUnsold = () => {},
  onRevert = () => {},
  salesHistory = [],
  autoAdvanceCountdown = null,
  onCancelAutoAdvance,
}: SinglePlayerAuctionStageProps) {
  const { user } = useAuth();
  const cleanUserEmail = user?.email?.toLowerCase().trim();

  // Projector / Stadium TV Mode Toggle & Native Top-Layer Dialog
  const [isProjectorMode, setIsProjectorMode] = useState(false);
  const [isTvFullscreen, setIsTvFullscreen] = useState(false);
  const tvDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = tvDialogRef.current;
    if (!dialog) return;
    if (isProjectorMode) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      if (document.fullscreenElement === dialog) {
        document.exitFullscreen().catch(() => {});
      }
      if (dialog.open) {
        dialog.close();
      }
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

  // Find user-owned franchise if logged in user is a Team Owner
  const userOwnedTeam = useMemo(() => {
    if (!cleanUserEmail) return null;
    return (teams || []).find((t) => isEmailTeamOwner(t, cleanUserEmail)) || null;
  }, [teams, cleanUserEmail]);

  // Selected team for Admin hammer decision
  const [selectedTeamId, setSelectedTeamId] = useState<string>(teams?.[0]?.id || '');

  // Selected team for Owner / Franchise Hub inspection
  const [activeOwnerTeamId, setActiveOwnerTeamId] = useState<string>(() => {
    return userOwnedTeam ? userOwnedTeam.id : teams?.[0]?.id || '';
  });

  const assignedTeam = (teams || []).find((t) => t.id === player?.teamId);
  const isSold = player?.auctionStatus === 'sold';
  const isUnsold = player?.auctionStatus === 'unsold';

  // Automatically spotlight first pending player if no player is spotlighted (Admin only)
  useEffect(() => {
    if (isAdmin && !player && playerPool.length > 0 && onSpotlightPlayer) {
      const firstPending = playerPool.find((p) => p.auctionStatus === 'pending') || playerPool[0];
      if (firstPending) {
        onSpotlightPlayer(firstPending);
      }
    }
  }, [isAdmin, player, playerPool, onSpotlightPlayer]);

  if (!player) {
    return <EmptyStateCard isAdmin={isAdmin} playerPoolLength={playerPool.length} tournamentId={tournamentId} onAddPlayer={onAddPlayer} onResetAuction={onResetAuction} />;
  }

  return (
    <div className="space-y-6">
      {/* AUCTION COMPLETED BANNER */}
      <AuctionCompletedBanner playerPool={playerPool} teams={teams} />

      {/* 1. TOP STAGE BAR */}
      <TopStageBar
        isAdmin={isAdmin}
        userOwnedTeam={userOwnedTeam}
        onPrev={onPrev}
        onNext={onNext}
        onProjectorMode={() => setIsProjectorMode(true)}
      />

      {/* RECENT SALES TICKER */}
      <AuctionTicker salesHistory={salesHistory} />

      {/* AUTO ADVANCE COUNTDOWN BANNER (Admin Only) */}
      {isAdmin && (
        <AutoAdvanceBanner autoAdvanceCountdown={autoAdvanceCountdown} onCancelAutoAdvance={onCancelAutoAdvance} />
      )}

      {/* 2. MAIN SINGLE PLAYER SPOTLIGHT CARD */}
      <Card className="relative overflow-hidden border-2 border-amber-500/30 rounded-3xl shadow-2xl bg-gradient-to-b from-card via-card to-amber-950/10">
        {/* SOLD Celebratory Banner */}
        {isSold && assignedTeam && <SoldBanner player={player} assignedTeam={assignedTeam} />}

        {/* UNSOLD Banner */}
        {isUnsold && <UnsoldBanner player={player} />}

        <div className="p-4 sm:p-6 md:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Player Profile & Base Value (Left 5 cols) */}
            <div className="lg:col-span-5">
              <PlayerProfileCard
                player={player}
                tournamentId={tournamentId}
                playerPool={playerPool}
                teams={teams}
                assignedTeam={assignedTeam}
                isSold={isSold}
                isUnsold={isUnsold}
              />
            </div>

            {/* Right Side: Admin Decision Panel (Admin Only) + Franchise Status & Analytics Hub (Owner + Admin) */}
            <div className="lg:col-span-7 space-y-6 min-w-0">
              {/* ADMIN DECISION CONSOLE (Only Visible to Admin) */}
              <AdminDecisionPanel
                player={player}
                teams={teams}
                isAdmin={isAdmin}
                tournamentId={tournamentId}
                currentBid={currentBid}
                activeStatePlayerId={activeStatePlayerId}
                highestBidderTeamId={highestBidderTeamId}
                onSyncLiveBid={onSyncLiveBid}
                onDecideSold={onDecideSold}
                onDecideUnsold={onDecideUnsold}
                onRevert={onRevert}
                salesHistory={salesHistory}
                autoAdvanceCountdown={autoAdvanceCountdown}
                onCancelAutoAdvance={onCancelAutoAdvance}
                selectedTeamId={selectedTeamId}
                setSelectedTeamId={setSelectedTeamId}
                setActiveOwnerTeamId={setActiveOwnerTeamId}
              />

              {/* OWNER FRANCHISE COMMAND & LIVE ANALYTICS HUB (Display & Analytics Only - NO BIDDING) */}
              <OwnerAnalyticsPanel
                player={player}
                teams={teams}
                isAdmin={isAdmin}
                tournamentId={tournamentId}
                currentBid={currentBid}
                activeStatePlayerId={activeStatePlayerId}
                auctionStatus={auctionStatus}
                highestBidderTeamId={highestBidderTeamId}
                cleanUserEmail={cleanUserEmail || ''}
                userOwnedTeam={userOwnedTeam}
                activeOwnerTeamId={activeOwnerTeamId}
                setActiveOwnerTeamId={setActiveOwnerTeamId}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Upcoming Candidates */}
      <UpcomingCandidates playerPool={playerPool} currentPlayerId={player.id} />

      {/* 6. PROJECTOR / BIG SCREEN TV MODE (FOR STADIUM & HALL SCREENS) */}
      <BigScreenTvStage
        isOpen={isProjectorMode}
        dialogRef={tvDialogRef}
        onClose={() => setIsProjectorMode(false)}
        isTvFullscreen={isTvFullscreen}
        onToggleFullscreen={toggleTvFullscreen}
        player={player}
        playerPool={playerPool}
        teams={teams}
        tournamentId={tournamentId}
        selectedCategory={selectedCategory}
        selectedAgeGroup={selectedAgeGroup}
        currentBid={
          !activeStatePlayerId || activeStatePlayerId === player.id ? currentBid : undefined
        }
        auctionStatus={
          !activeStatePlayerId || activeStatePlayerId === player.id ? auctionStatus : undefined
        }
        isAdmin={isAdmin}
        onPrev={onPrev}
        onNext={onNext}
        salesHistory={salesHistory}
        getRoleBadge={getRoleBadge}
      />
    </div>
  );
}