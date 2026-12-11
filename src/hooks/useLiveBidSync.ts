import { useCallback, useEffect, useRef, useState } from 'react';
import { PlayerRecord, Team } from '@/lib/cricketTypes';

export const QUICK_BID_INCREMENTS = [10, 20, 50, 100, 250] as const;
export const TEAM_QUICK_BID_INCREMENTS = [100, 250, 500, 1000] as const;
export const DEFAULT_TEAM_BASE_PRICE = 8000;

interface LiveBidTargetOptions {
  targetId?: string | null;
  basePrice: number;
  isSold: boolean;
  soldPrice?: number | null;
  syncedCurrentBid?: number;
  activeStateTargetId?: string | null;
  selectedBidderTeamId?: string | null;
  resetBidderOnReset?: string | null;
  onSyncLiveBid?: (
    amount: number,
    expectedTargetId?: string,
    bidderTeamId?: string | null,
  ) => Promise<void> | void;
}

/**
 * Shared debounced/live bid controller used by both Player and Team auction stages
 * so increments, resets, and manual edits stay synced across Admin and Hall TV views.
 */
function useTargetLiveBidSync({
  targetId,
  basePrice,
  isSold,
  soldPrice,
  syncedCurrentBid,
  activeStateTargetId,
  selectedBidderTeamId,
  resetBidderOnReset = null,
  onSyncLiveBid,
}: LiveBidTargetOptions) {
  const resolveInitialAmount = () => {
    if (!targetId) return basePrice;
    if (isSold) {
      return soldPrice || basePrice;
    }
    if (
      activeStateTargetId === targetId &&
      typeof syncedCurrentBid === 'number' &&
      syncedCurrentBid > 0
    ) {
      return Math.max(basePrice, syncedCurrentBid);
    }
    return basePrice;
  };

  const [bidAmount, setBidAmount] = useState<number>(resolveInitialAmount);
  const amountRef = useRef<number>(bidAmount);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEditingRef = useRef(false);

  const setAmountAndRef = useCallback((nextValue: number) => {
    amountRef.current = nextValue;
    setBidAmount(nextValue);
  }, []);

  const cancelPendingSync = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    cancelPendingSync();
    if (!targetId) {
      setAmountAndRef(basePrice);
      return;
    }
    const initial = isSold
      ? soldPrice || basePrice
      : activeStateTargetId === targetId &&
          typeof syncedCurrentBid === 'number' &&
          syncedCurrentBid > 0
        ? Math.max(basePrice, syncedCurrentBid)
        : basePrice;
    setAmountAndRef(initial);
    // Intentionally scoped to lot identity/status changes so switching winning selections never resets price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, isSold, soldPrice, basePrice, cancelPendingSync, setAmountAndRef]);

  useEffect(() => {
    if (
      !targetId ||
      isEditingRef.current ||
      isSold ||
      activeStateTargetId !== targetId ||
      typeof syncedCurrentBid !== 'number' ||
      syncedCurrentBid <= 0
    ) {
      return;
    }
    const clamped = Math.max(basePrice, syncedCurrentBid);
    if (clamped !== amountRef.current) {
      setAmountAndRef(clamped);
    }
  }, [syncedCurrentBid, activeStateTargetId, targetId, isSold, basePrice, setAmountAndRef]);

  useEffect(() => () => cancelPendingSync(), [cancelPendingSync]);

  const syncImmediately = useCallback(
    (nextAmount: number, bidderOverride?: string | null) => {
      cancelPendingSync();
      isEditingRef.current = false;
      if (!targetId || isSold) return;
      const sanitized = Math.max(basePrice, Math.round(nextAmount || 0));
      setAmountAndRef(sanitized);
      const bidderToSync =
        bidderOverride !== undefined ? bidderOverride : selectedBidderTeamId;
      onSyncLiveBid?.(sanitized, targetId, bidderToSync);
    },
    [
      targetId,
      isSold,
      basePrice,
      selectedBidderTeamId,
      cancelPendingSync,
      setAmountAndRef,
      onSyncLiveBid,
    ]
  );

  const incrementBid = useCallback(
    (increment: number) => {
      const current = amountRef.current || basePrice;
      const next = Math.max(basePrice, current + increment);
      syncImmediately(next);
    },
    [basePrice, syncImmediately]
  );

  const resetToBasePrice = useCallback(() => {
    syncImmediately(basePrice, resetBidderOnReset);
  }, [basePrice, resetBidderOnReset, syncImmediately]);

  const selectBidderTeam = useCallback(
    (teamId: string | null) => {
      cancelPendingSync();
      isEditingRef.current = false;
      if (!targetId || isSold) return;
      const sanitized = Math.max(basePrice, Math.round(amountRef.current || basePrice));
      setAmountAndRef(sanitized);
      onSyncLiveBid?.(sanitized, targetId, teamId);
    },
    [targetId, isSold, basePrice, cancelPendingSync, setAmountAndRef, onSyncLiveBid]
  );

  const handleInputChange = useCallback(
    (rawValue: string) => {
      isEditingRef.current = true;
      const parsed = Number(rawValue) || 0;
      setAmountAndRef(parsed);
      cancelPendingSync();
      if (!targetId || isSold) return;
      if (parsed >= basePrice) {
        const currentTargetId = targetId;
        const bidderToSync = selectedBidderTeamId;
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          onSyncLiveBid?.(Math.round(parsed), currentTargetId, bidderToSync);
        }, 650);
      }
    },
    [
      targetId,
      isSold,
      basePrice,
      selectedBidderTeamId,
      setAmountAndRef,
      cancelPendingSync,
      onSyncLiveBid,
    ]
  );

  const commitInput = useCallback(() => {
    isEditingRef.current = false;
    syncImmediately(amountRef.current);
  }, [syncImmediately]);

  return {
    bidAmount,
    incrementBid,
    resetToBasePrice,
    selectBidderTeam,
    handleInputChange,
    commitInput,
    cancelPendingSync,
  };
}

interface UseLiveBidSyncOptions {
  player: PlayerRecord | null;
  syncedCurrentBid?: number;
  activeStatePlayerId?: string | null;
  selectedBidderTeamId?: string | null;
  onSyncLiveBid?: (
    amount: number,
    expectedPlayerId?: string,
    bidderTeamId?: string | null,
  ) => Promise<void> | void;
}

/**
 * Manages the Admin podium bid input for Player Auction.
 */
export function useLiveBidSync({
  player,
  syncedCurrentBid,
  activeStatePlayerId,
  selectedBidderTeamId,
  onSyncLiveBid,
}: UseLiveBidSyncOptions) {
  return useTargetLiveBidSync({
    targetId: player?.id,
    basePrice: player?.basePrice || 100,
    isSold: player?.auctionStatus === 'sold',
    soldPrice: player?.soldPrice,
    syncedCurrentBid,
    activeStateTargetId: activeStatePlayerId,
    selectedBidderTeamId,
    onSyncLiveBid,
  });
}

interface UseTeamBidSyncOptions {
  team: Team | null;
  basePrice?: number;
  syncedCurrentBid?: number;
  activeStateTeamId?: string | null;
  selectedBidderName?: string | null;
  resetBidderOnReset?: string | null;
  onSyncLiveBid?: (
    amount: number,
    expectedTeamId?: string,
    highestBidderName?: string | null,
  ) => Promise<void> | void;
}

/**
 * Manages the Admin podium bid input for multi-round Franchise Team Auction.
 */
export function useTeamBidSync({
  team,
  basePrice = DEFAULT_TEAM_BASE_PRICE,
  syncedCurrentBid,
  activeStateTeamId,
  selectedBidderName,
  resetBidderOnReset = null,
  onSyncLiveBid,
}: UseTeamBidSyncOptions) {
  return useTargetLiveBidSync({
    targetId: team?.id,
    basePrice,
    isSold: team?.teamAuctionStatus === 'sold',
    soldPrice: team?.teamSoldPrice,
    syncedCurrentBid,
    activeStateTargetId: activeStateTeamId,
    selectedBidderTeamId: selectedBidderName,
    resetBidderOnReset,
    onSyncLiveBid,
  });
}
