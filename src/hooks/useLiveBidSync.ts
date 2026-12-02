import { useCallback, useEffect, useRef, useState } from 'react';
import { PlayerRecord } from '@/lib/cricketTypes';

export const QUICK_BID_INCREMENTS = [10, 20, 50, 100, 250] as const;

interface UseLiveBidSyncOptions {
  player: PlayerRecord | null;
  syncedCurrentBid?: number;
  activeStatePlayerId?: string | null;
  onSyncLiveBid?: (amount: number, expectedPlayerId?: string) => Promise<void> | void;
}

/**
 * Manages the Admin podium bid input and synchronizes live increments,
 * resets, and typed values to the Hall TV stage without resetting when teams change.
 */
export function useLiveBidSync({
  player,
  syncedCurrentBid,
  activeStatePlayerId,
  onSyncLiveBid,
}: UseLiveBidSyncOptions) {
  const basePrice = player?.basePrice || 100;

  const resolveInitialAmount = () => {
    if (!player) return 100;
    if (player.auctionStatus === 'sold') {
      return player.soldPrice || player.basePrice || 100;
    }
    if (
      activeStatePlayerId === player.id &&
      typeof syncedCurrentBid === 'number' &&
      syncedCurrentBid > 0
    ) {
      return Math.max(player.basePrice || 100, syncedCurrentBid);
    }
    return player.basePrice || 100;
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
    if (!player) {
      setAmountAndRef(100);
      return;
    }
    const initial =
      player.auctionStatus === 'sold'
        ? player.soldPrice || player.basePrice || 100
        : activeStatePlayerId === player.id &&
            typeof syncedCurrentBid === 'number' &&
            syncedCurrentBid > 0
          ? Math.max(player.basePrice || 100, syncedCurrentBid)
          : player.basePrice || 100;
    setAmountAndRef(initial);
    // Intentionally scoped to player identity/status changes so picking a winning team never resets the price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id, player?.auctionStatus, player?.soldPrice, player?.basePrice, cancelPendingSync, setAmountAndRef]);

  useEffect(() => {
    if (
      !player ||
      isEditingRef.current ||
      player.auctionStatus === 'sold' ||
      activeStatePlayerId !== player.id ||
      typeof syncedCurrentBid !== 'number' ||
      syncedCurrentBid <= 0
    ) {
      return;
    }
    const clamped = Math.max(player.basePrice || 100, syncedCurrentBid);
    if (clamped !== amountRef.current) {
      setAmountAndRef(clamped);
    }
  }, [syncedCurrentBid, activeStatePlayerId, player, setAmountAndRef]);

  useEffect(() => () => cancelPendingSync(), [cancelPendingSync]);

  const syncImmediately = useCallback(
    (nextAmount: number) => {
      cancelPendingSync();
      if (!player || player.auctionStatus === 'sold') return;
      const sanitized = Math.max(player.basePrice || 100, Math.round(nextAmount || 0));
      setAmountAndRef(sanitized);
      onSyncLiveBid?.(sanitized, player.id);
    },
    [player, cancelPendingSync, setAmountAndRef, onSyncLiveBid]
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
    syncImmediately(basePrice);
  }, [basePrice, syncImmediately]);

  const handleInputChange = useCallback(
    (rawValue: string) => {
      isEditingRef.current = true;
      const parsed = Number(rawValue) || 0;
      setAmountAndRef(parsed);
      cancelPendingSync();
      if (!player || player.auctionStatus === 'sold') return;
      if (parsed >= (player.basePrice || 100)) {
        const targetPlayerId = player.id;
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          onSyncLiveBid?.(Math.round(parsed), targetPlayerId);
        }, 650);
      }
    },
    [player, setAmountAndRef, cancelPendingSync, onSyncLiveBid]
  );

  const commitInput = useCallback(() => {
    isEditingRef.current = false;
    syncImmediately(amountRef.current);
  }, [syncImmediately]);

  return {
    bidAmount,
    incrementBid,
    resetToBasePrice,
    handleInputChange,
    commitInput,
    cancelPendingSync,
  };
}
