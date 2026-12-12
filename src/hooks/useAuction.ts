import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { firestore } from '@/integrations/firebase/client';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AgeGroup,
  AgeSectionFilter,
  AuctionState,
  BidHistoryEntry,
  DEFAULT_TEAM_INITIAL_PURSE,
  DEFAULT_TEAMS,
  DEFAULT_WOMENS_TEAMS,
  PlayerRecord,
  PlayerRole,
  Team,
} from '@/lib/cricketTypes';
import {
  comparePlayersByAge,
  formatPlayerRole,
  inferAgeGroup,
  normalizeOptionalText,
  resolvePlayerAgeBracket,
  resolveTeamOwnerEmails,
  stripUndefined,
} from '@/lib/utils';
import { useAuth, syncPlayerToAuctionAndTournament } from '@/contexts/AuthContext';
import { saveToPlayerVault, removePlayerFromLocalStores, clearLocalPlayersForTournament } from '@/lib/exportRegistrations';
import { toast } from 'sonner';
import { playAuctionGavel, playBoundaryFour } from '@/lib/soundEffects';
import { triggerQuickBurst } from '@/lib/confetti';
import { DEFAULT_TEAM_BASE_PRICE } from '@/hooks/useLiveBidSync';

function createDefaultAuctionState(tournamentId: string): AuctionState {
  return {
    id: tournamentId,
    tournamentId,
    currentPlayerId: null,
    currentBid: 100,
    highestBidderTeamId: null,
    bidHistory: [],
    status: 'idle',
    timerEndsAt: null,
    updatedAt: new Date().toISOString(),
    auctionPhase: 'player',
    teamBasePrice: DEFAULT_TEAM_BASE_PRICE,
    teamAuctionRound: 1,
    currentTeamId: null,
    currentTeamBid: DEFAULT_TEAM_BASE_PRICE,
    teamBidStatus: 'idle',
    teamHighestBidderName: null,
  };
}

function mapFirestoreAuctionState(stateData: any, tournamentId: string): AuctionState {
  const baseTeamPrice = Math.max(10, Number(stateData?.team_base_price ?? DEFAULT_TEAM_BASE_PRICE));
  return {
    id: stateData?.id || tournamentId,
    tournamentId: stateData?.tournament_id || tournamentId,
    currentPlayerId: stateData?.current_player_id || null,
    currentBid: Number(stateData?.current_bid || 0),
    highestBidderTeamId: stateData?.highest_bidder_team_id || null,
    bidHistory: (stateData?.bid_history as unknown as BidHistoryEntry[]) || [],
    status: stateData?.status || 'idle',
    timerEndsAt: stateData?.timer_ends_at || null,
    updatedAt: stateData?.updated_at,
    auctionPhase: stateData?.auction_phase === 'team' ? 'team' : 'player',
    teamBasePrice: baseTeamPrice,
    teamAuctionRound: Math.max(1, Number(stateData?.team_auction_round || 1)),
    currentTeamId: stateData?.current_team_id || null,
    currentTeamBid: Number(stateData?.current_team_bid ?? baseTeamPrice),
    teamBidStatus: stateData?.team_bid_status || 'idle',
    teamHighestBidderName: normalizeOptionalText(stateData?.team_highest_bidder_name ?? stateData?.teamHighestBidderName) ?? null,
  };
}

function mapFirestorePlayerDoc(p: any, fallbackTournamentId: string): PlayerRecord {
  const tId = p.tournament_id || p.tournamentId || fallbackTournamentId;
  const gender = p.gender || (tId === 'kapl-3-womens' ? 'female' : 'male');
  return {
    id: p.id,
    userId: p.user_id || p.userId || undefined,
    tournamentId: tId,
    teamId: p.team_id ?? p.teamId ?? null,
    name: p.name,
    role: (p.role as PlayerRole) || 'all_rounder',
    battingStyle: p.batting_style || p.battingStyle || undefined,
    bowlingStyle: p.bowling_style || p.bowlingStyle || undefined,
    photoUrl: p.photo_url ?? p.photoUrl ?? null,
    basePrice: Number(p.base_price ?? p.basePrice ?? 100),
    soldPrice: (p.sold_price ?? p.soldPrice) ? Number(p.sold_price ?? p.soldPrice) : null,
    auctionStatus: p.auction_status || p.auctionStatus || 'pending',
    jerseyNumber: p.jersey_number ?? p.jerseyNumber ?? null,
    mobileNumber: p.mobile_number ?? p.mobileNumber ?? null,
    gender,
    age: p.age != null && Number.isFinite(Number(p.age)) && Number(p.age) > 0 ? Number(p.age) : null,
    ageGroup: inferAgeGroup(tId, gender, p.age_group || p.ageGroup),
    playerStatus: p.player_status || p.playerStatus || undefined,
    experience: p.experience || undefined,
    previousTeam: normalizeOptionalText(p.previous_team || p.previousTeam),
    playerNotes: normalizeOptionalText(p.player_notes || p.playerNotes || p.bio),
    pastAchievements: normalizeOptionalText(p.past_achievements || p.pastAchievements),
    bio: normalizeOptionalText(p.bio),
    isMarquee: Boolean(p.is_marquee ?? p.isMarquee),
    createdAt: p.created_at || p.createdAt || undefined,
    updatedAt: p.updated_at || p.updatedAt || undefined,
  };
}

function formatFirestoreError(err: any): string {
  const msg = String(err?.message || err || 'Unknown Firestore error');
  const code = String(err?.code || '');
  if (code === 'not-found' || msg.includes('does not exist')) {
    return 'Firestore database (default) is not created yet for kapl-auction. Enable Cloud Firestore in Firebase Console.';
  }
  return msg;
}

export const AUCTION_CATEGORIES: { id: PlayerRole | 'all'; label: string; icon: string; description: string }[] = [
  { id: 'all', label: 'All Players', icon: '🌟', description: 'Complete roster of tournament candidates' },
  { id: 'batter', label: 'Batters', icon: '🏏', description: 'Top and middle order run-scorers' },
  { id: 'bowler', label: 'Bowlers', icon: '⚡', description: 'Pace spearheads and strike spinners' },
  { id: 'all_rounder', label: 'All-Rounders', icon: '👑', description: 'Impact players with both bat and ball' },
  { id: 'wicket_keeper', label: 'Wicket-Keepers', icon: '🧤', description: 'Specialist keepers and finishers' },
];



function filterValidSales(raw: unknown, validPlayers?: PlayerRecord[]): AuctionSaleLog[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter((s: any) => s && typeof s === 'object' && (s.id || s.playerName));
  if (!validPlayers) return valid;
  if (validPlayers.length === 0) return [];
  return valid.filter((s) =>
    validPlayers.some(
      (p) =>
        p.id === s.playerId ||
        (p.name && s.playerName && p.name.toLowerCase() === s.playerName.toLowerCase())
    )
  );
}

export interface AuctionSaleLog {
  id: string;
  playerId: string;
  playerName: string;
  playerRole: PlayerRole;
  teamId?: string | null;
  teamName?: string | null;
  teamLogo?: string | null;
  teamColor?: string | null;
  amount: number;
  status: 'sold' | 'unsold';
  timestamp: number;
}

let sharedAuctionTabSync: BroadcastChannel | null = null;
let sharedSharedTabSync: BroadcastChannel | null = null;
let broadcastChannelSupported = false;

function initializeBroadcastChannels() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return false;
  }

  try {
    sharedAuctionTabSync = new BroadcastChannel('kapl_auction_tab_sync');
    sharedSharedTabSync = new BroadcastChannel('kapl-shared-tab-channel');
    broadcastChannelSupported = true;
    return true;
  } catch (err) {
    console.warn('BroadcastChannel initialization failed, cross-tab sync disabled:', err);
    return false;
  }
}

initializeBroadcastChannels();

function isDummySeedPlayerId(id?: string | null): boolean {
  return Boolean(id && (/^(?:w_)?[ab][1-4]-/.test(id) || id.startsWith('seed_')));
}

function getDefaultTeamsForTournament(tId: string): Team[] {
  return (tId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS).map((t) => ({
    ...t,
    initialPurse: DEFAULT_TEAM_INITIAL_PURSE,
    remainingPurse: DEFAULT_TEAM_INITIAL_PURSE,
    players: [],
    playerCount: 0,
  }));
}

function readCachedTournamentPlayers(tId: string): PlayerRecord[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = localStorage.getItem(`kapl_auction_players_${tId}`);
    if (!raw) return [];
    const parsed: PlayerRecord[] = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && (p.id || p.name) && !isDummySeedPlayerId(p.id));
  } catch {
    return [];
  }
}

function readCachedActivePlayer(tId: string, pool: PlayerRecord[]): PlayerRecord | null {
  try {
    if (typeof window === 'undefined' || pool.length === 0) return null;
    const activeId = localStorage.getItem(`kapl_auction_active_player_${tId}`);
    if (activeId) {
      const found = pool.find((p) => p.id === activeId);
      if (found) return found;
    }
    return pool.find((p) => p.auctionStatus === 'pending') || pool[0] || null;
  } catch {
    return pool[0] || null;
  }
}

function readCachedTournamentTeams(tId: string): Team[] {
  const fallback = getDefaultTeamsForTournament(tId);
  try {
    if (typeof window === 'undefined') return fallback;
    const isCleared =
      localStorage.getItem('kapl_all_players_cleared') === 'true' ||
      localStorage.getItem(`kapl_everything_reset_${tId}`) === 'true';
    const isReset = localStorage.getItem(`kapl_auction_manually_reset_${tId}`) === 'true';
    if (isCleared || isReset) return fallback;
    const raw = localStorage.getItem(`kapl_auction_teams_${tId}`);
    if (raw) {
      const parsed: Team[] = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return fallback;
}

function readCachedTournamentSales(tId: string): AuctionSaleLog[] {
  try {
    if (typeof window === 'undefined') return [];
    const isCleared =
      localStorage.getItem('kapl_all_players_cleared') === 'true' ||
      localStorage.getItem(`kapl_everything_reset_${tId}`) === 'true';
    const isReset = localStorage.getItem(`kapl_auction_manually_reset_${tId}`) === 'true';
    if (isCleared || isReset) return [];
    const raw = localStorage.getItem(`kapl_auction_sales_${tId}`);
    if (!raw) return [];
    return filterValidSales(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function useAuction(initialTournamentId: string = 'kapl-3-mens') {
  const { user, userRole, isAdmin } = useAuth();
  const [tournamentId, setTournamentId] = useState<string>(initialTournamentId);
  const [auctionState, setAuctionState] = useState<AuctionState | null>(null);

  // Initialize pool from cached auction state (strictly database derived)
  const [playerPool, setPlayerPool] = useState<PlayerRecord[]>(() =>
    readCachedTournamentPlayers(initialTournamentId),
  );

  const [currentPlayer, setCurrentPlayer] = useState<PlayerRecord | null>(() =>
    readCachedActivePlayer(initialTournamentId, readCachedTournamentPlayers(initialTournamentId)),
  );

  const [teams, setTeams] = useState<Team[]>(() => readCachedTournamentTeams(initialTournamentId));
  const [isLoading, setIsLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<PlayerRole | 'all'>('all');
  const [selectedAgeGroup, setSelectedAgeGroup] = useState<AgeGroup | 'all'>('all');
  const [selectedAgeBracket, setSelectedAgeBracket] = useState<AgeSectionFilter>('all');
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [salesHistory, setSalesHistory] = useState<AuctionSaleLog[]>(() =>
    readCachedTournamentSales(initialTournamentId),
  );
  const lastAddedPlayerIdRef = useRef<string | null>(null);
  const lastCelebratedSaleKeyRef = useRef<string | null>(null);
  const lastCelebratedTeamSaleKeyRef = useRef<string | null>(null);
  const playerPoolRef = useRef<PlayerRecord[]>(playerPool);
  playerPoolRef.current = playerPool;
  const teamsRef = useRef<Team[]>(teams);
  teamsRef.current = teams;
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const fetchDataDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // Auto-advance celebration countdown state & refs (disabled by default so admin advances manually)
  const [autoAdvanceCountdown, setAutoAdvanceCountdown] = useState<number | null>(null);
  const [isAutoAdvanceEnabled, setIsAutoAdvanceEnabled] = useState<boolean>(false);
  const autoAdvanceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const autoAdvanceIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const cancelAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    if (autoAdvanceIntervalRef.current) clearInterval(autoAdvanceIntervalRef.current);
    setAutoAdvanceCountdown(null);
  }, []);

  /**
   * Schedules an optional countdown to spotlight the next pending candidate.
   * Only runs when explicitly enabled by the admin.
   */
  const scheduleAutoAdvance = useCallback(
    (nextCandidate: PlayerRecord | undefined, onAdvance: (player: PlayerRecord) => void) => {
      cancelAutoAdvance();
      if (!isAdmin || !isAutoAdvanceEnabled || !nextCandidate) return;

      let secondsLeft = 3;
      setAutoAdvanceCountdown(secondsLeft);
      autoAdvanceIntervalRef.current = setInterval(() => {
        secondsLeft -= 1;
        if (secondsLeft <= 0) {
          if (autoAdvanceIntervalRef.current) clearInterval(autoAdvanceIntervalRef.current);
        } else {
          setAutoAdvanceCountdown(secondsLeft);
        }
      }, 1000);

      autoAdvanceTimerRef.current = setTimeout(() => {
        setAutoAdvanceCountdown(null);
        onAdvance(nextCandidate);
      }, 3500);
    },
    [cancelAutoAdvance, isAdmin, isAutoAdvanceEnabled]
  );

  useEffect(() => {
    if (initialTournamentId !== tournamentId) {
      console.log('🔄 Tournament changed from', tournamentId, 'to', initialTournamentId);
      const cachedPool = readCachedTournamentPlayers(initialTournamentId);
      setTournamentId(initialTournamentId);
      setPlayerPool(cachedPool);
      setCurrentPlayer(readCachedActivePlayer(initialTournamentId, cachedPool));
      setTeams(readCachedTournamentTeams(initialTournamentId));
      setSalesHistory(readCachedTournamentSales(initialTournamentId));
      setAuctionState(null);
      setSelectedCategory('all');
      setSelectedAgeGroup('all');
      setSelectedAgeBracket('all');
      lastCelebratedSaleKeyRef.current = null;
      lastCelebratedTeamSaleKeyRef.current = null;
    }
  }, [initialTournamentId, tournamentId]);

  const matchesActiveRound = useCallback(
    (p: PlayerRecord) => {
      if (selectedCategory !== 'all' && p.role !== selectedCategory) return false;
      if (selectedAgeGroup !== 'all') {
        const resolvedAg = inferAgeGroup(p.tournamentId || tournamentId, p.gender, p.ageGroup);
        if (resolvedAg !== selectedAgeGroup) return false;
      }
      if (selectedAgeBracket !== 'all' && resolvePlayerAgeBracket(p) !== selectedAgeBracket) {
        return false;
      }
      return true;
    },
    [selectedCategory, selectedAgeGroup, selectedAgeBracket, tournamentId],
  );

  // Fetch initial data
  const fetchData = useCallback(async () => {
    try {
      console.log('🎯 fetchData called for tournament:', tournamentId);
      setIsLoading(true);

      // 1. Fetch auction state from Firebase
      let activePlayerId: string | null = null;
      try {
        const stateDocRef = doc(firestore, 'auction_state', tournamentId);
        const stateDocSnap = await getDoc(stateDocRef);

        if (stateDocSnap.exists()) {
          const state = mapFirestoreAuctionState(stateDocSnap.data(), tournamentId);
          setAuctionState(state);
          activePlayerId = state.currentPlayerId || null;
        } else {
          setAuctionState(createDefaultAuctionState(tournamentId));
        }
      } catch (stateErr: any) {
        console.warn('Firestore auction_state fetch notice:', formatFirestoreError(stateErr));
      }

      // 2. Fetch players from Firebase
      console.log('👥 Fetching players for tournament:', tournamentId);

      // Clear any "cleared" flags
      try {
        localStorage.removeItem('kapl_all_players_cleared');
        localStorage.removeItem(`kapl_everything_reset_${tournamentId}`);
        localStorage.removeItem('kapl_auction_manually_reset_' + tournamentId);
      } catch {}

      let allPlayers: any[] = [];
      let playersError: Error | null = null;
      try {
        const playersRef = collection(firestore, 'players');
        const playersSnapshot = await getDocs(playersRef);
        allPlayers = playersSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (pErr: any) {
        playersError = pErr instanceof Error ? pErr : new Error(String(pErr?.message || pErr));
        console.warn('Firestore players fetch notice (falling back to local vault):', formatFirestoreError(pErr));
      }

      console.log('✅ Fetched total players from DB:', allPlayers.length);

      let mappedPlayers: PlayerRecord[] = allPlayers
        .filter((p: any) => {
          if (!p || !p.name || isDummySeedPlayerId(p.id)) return false;
          if (p.tournament_id && p.tournament_id !== 'all' && p.tournament_id !== tournamentId) {
            return false;
          }
          return true;
        })
        .map((p: any) => mapFirestorePlayerDoc(p, tournamentId))
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

      // Cache remote DB players into local vault
      allPlayers.forEach((rawPlayer: any) => {
        if (!rawPlayer || !rawPlayer.name || isDummySeedPlayerId(rawPlayer.id)) return;
        saveToPlayerVault(mapFirestorePlayerDoc(rawPlayer, tournamentId));
      });

      const isCleared = typeof window !== 'undefined' && (
        localStorage.getItem('kapl_all_players_cleared') === 'true' ||
        localStorage.getItem(`kapl_everything_reset_${tournamentId}`) === 'true'
      );

      if (mappedPlayers.length > 0) {
        try {
          localStorage.removeItem('kapl_all_players_cleared');
          localStorage.removeItem(`kapl_everything_reset_${tournamentId}`);
        } catch {}
      } else if (isCleared && !playersError) {
        setPlayerPool([]);
        setCurrentPlayer(null);
        setAuctionState({
          id: tournamentId,
          tournamentId,
          currentPlayerId: null,
          currentBid: 100,
          highestBidderTeamId: null,
          bidHistory: [],
          status: 'idle',
          timerEndsAt: null,
          updatedAt: new Date().toISOString(),
        });
        setTeams((tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS).map((t) => ({
          ...t,
          initialPurse: DEFAULT_TEAM_INITIAL_PURSE,
          remainingPurse: DEFAULT_TEAM_INITIAL_PURSE,
          players: [],
          playerCount: 0,
        })));
        setSalesHistory([]);
        setIsLoading(false);
        return;
      }

      if (mappedPlayers.length === 0 && playersError) {
        let cachedPlayers: PlayerRecord[] = [];
        try {
          const raw = localStorage.getItem(`kapl_auction_players_${tournamentId}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              cachedPlayers = parsed.filter((p: any) => p && !isDummySeedPlayerId(p.id));
            }
          }
        } catch {}

        mappedPlayers = cachedPlayers;
      } else {
        try {
          localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(mappedPlayers));
        } catch {}
      }

      if (mappedPlayers.length > 0 && mappedPlayers.every((p) => p.auctionStatus === 'sold')) {
        setAuctionState((prev) => ({
          id: tournamentId,
          tournamentId,
          currentPlayerId: mappedPlayers[mappedPlayers.length - 1]?.id || null,
          currentBid: mappedPlayers[mappedPlayers.length - 1]?.soldPrice || 350,
          highestBidderTeamId: mappedPlayers[mappedPlayers.length - 1]?.teamId || null,
          bidHistory: [],
          timerEndsAt: null,
          updatedAt: new Date().toISOString(),
          ...(prev || {}),
          status: 'completed',
        }));
      }

      if (mappedPlayers.length === 0) {
        setPlayerPool([]);
        setCurrentPlayer(null);
      } else {
        setPlayerPool(mappedPlayers);
        let targetActivePlayer: PlayerRecord | null = null;
        if (activePlayerId) {
          targetActivePlayer = mappedPlayers.find((p) => p.id === activePlayerId) || null;
        }
        if (!targetActivePlayer) {
          const localActive = typeof window !== 'undefined' ? localStorage.getItem(`kapl_auction_active_player_${tournamentId}`) : null;
          if (localActive) {
            targetActivePlayer = mappedPlayers.find((p) => p.id === localActive) || null;
          }
        }
        if (!targetActivePlayer) {
          const firstPending = mappedPlayers.find((p) => p.auctionStatus === 'pending');
          targetActivePlayer = firstPending || mappedPlayers[0] || null;
        }
        setCurrentPlayer(targetActivePlayer);
        if (targetActivePlayer) {
          try {
            localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, targetActivePlayer.id);
          } catch {}
        }
      }

      // 3. Fetch teams from Firebase
      console.log('📋 Fetching teams for tournament:', tournamentId);
      let teamsData: any[] = [];
      try {
        const teamsRef = collection(firestore, 'teams');
        const teamsQuery = query(teamsRef, where('tournament_id', '==', tournamentId));
        const teamsSnapshot = await getDocs(teamsQuery);
        teamsData = teamsSnapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }) as any)
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      } catch (tErr: any) {
        console.warn('Firestore teams fetch notice (using defaults/local cache):', formatFirestoreError(tErr));
      }

      console.log('✅ Fetched teams:', teamsData.length, 'teams for', tournamentId);

      let metaMap: Record<string, any> = {};
      try {
        metaMap = JSON.parse(localStorage.getItem('kapl_team_metadata') || '{}');
      } catch {}

      const cachedTeamsMap: Record<string, Team> = {};
      try {
        const raw = localStorage.getItem(`kapl_auction_teams_${tournamentId}`);
        if (raw) {
          const parsed: Team[] = JSON.parse(raw);
          parsed.forEach(t => { cachedTeamsMap[t.id] = t; });
        }
      } catch {}

      if (teamsData && teamsData.length > 0) {
        const mappedTeams: Team[] = teamsData.map((t: any) => {
          const meta = metaMap[t.id] || {};
          const localCached = cachedTeamsMap[t.id];

          // Determine sold players for this team from the auction player pool
          const soldFromPool = mappedPlayers.filter(
            (p) => p.teamId === t.id && p.auctionStatus === 'sold'
          );

          // Squad derivation: DB / real-time pool is the source of truth
          let teamPlayers: any[] = [];
          if (soldFromPool.length > 0) {
            teamPlayers = soldFromPool.map((p) => ({
              id: p.id,
              name: p.name,
              photo: p.photoUrl,
              role: p.role,
              soldPrice: p.soldPrice ?? p.basePrice ?? 0,
              isMarquee: Boolean(p.isMarquee),
            }));
          } else if (mappedPlayers.length > 0 && Array.isArray(t.players) && t.players.length > 0) {
            const validIds = new Set(mappedPlayers.map((mp) => mp.id));
            teamPlayers = t.players.filter((p: any) => p && validIds.has(p.id) && !isDummySeedPlayerId(p.id));
          }

          const initialPurse = Number(t.initial_purse || DEFAULT_TEAM_INITIAL_PURSE);
          // Ground truth calculation: remaining purse = initialPurse - sum of sold prices in squad
          const totalSpent = teamPlayers.reduce((sum: number, p: any) => sum + (Number(p.soldPrice) || 0), 0);
          const currentPurse = Math.max(0, initialPurse - totalSpent);

          const resolvedOwnerEmails = resolveTeamOwnerEmails(t);
          const marqueeCandidate =
            soldFromPool.find((p) => p.isMarquee) ||
            soldFromPool.find((p) => p.id === (t.marquee_player_id || t.captain_player_id)) ||
            soldFromPool[0];
          const resolvedOwnerName = normalizeOptionalText(t.owner_name) ?? undefined;
          const rawTeamStatus = t.team_auction_status || t.teamAuctionStatus;
          const resolvedTeamAuctionStatus: Team['teamAuctionStatus'] =
            rawTeamStatus === 'sold' || rawTeamStatus === 'unsold' || rawTeamStatus === 'pending'
              ? rawTeamStatus
              : resolvedOwnerName
                ? 'sold'
                : 'pending';
          return {
            id: t.id,
            name: t.name,
            group: t.group as any,
            logo: t.logo,
            primaryColor: t.primary_color,
            players: teamPlayers,
            playerCount: teamPlayers.length,
            tournamentId: t.tournament_id,
            initialPurse: initialPurse,
            remainingPurse: currentPurse,
            maxSquadSize: t.max_squad_size || 10,
            captainUserId: t.captain_user_id || meta.captainUserId || null,
            ownerName: resolvedOwnerName,
            ownerEmail: resolvedOwnerEmails[0] ?? null,
            ownerEmails: resolvedOwnerEmails,
            ownerUserId: t.owner_user_id ?? null,
            captainName: meta.captainName || t.captain_name || (tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS).find(d => d.id === t.id)?.captainName || (teamPlayers[0]?.name || undefined),
            captainPlayerId: meta.captainPlayerId || t.captain_player_id || (tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS).find(d => d.id === t.id)?.captainPlayerId || (teamPlayers[0]?.id || null),
            marqueePlayerId: t.marquee_player_id || marqueeCandidate?.id || null,
            marqueePlayerName: t.marquee_player_name || marqueeCandidate?.name || null,
            teamAuctionStatus: resolvedTeamAuctionStatus,
            teamSoldPrice: t.team_sold_price != null ? Number(t.team_sold_price) : null,
            teamLastBid: t.team_last_bid != null ? Number(t.team_last_bid) : null,
            teamHighestBidderName: normalizeOptionalText(t.team_highest_bidder_name ?? t.teamHighestBidderName) ?? null,
            teamAuctionRound: Math.max(1, Number(t.team_auction_round || 1)),
          };
        });

        console.log('✅ Setting teams from DB:', mappedTeams.length, 'teams');
        setTeams(mappedTeams);
        try {
          localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(mappedTeams));
        } catch {}
      } else {
        console.log('⚠️ No teams from DB, using fallback for', tournamentId);
        const fallback = tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS;
        const mappedTeams: Team[] = fallback.map((t) => {
          const meta = metaMap[t.id] || {};
          const localCached = cachedTeamsMap[t.id];
          const soldFromPool = mappedPlayers.filter(
            (p) => p.teamId === t.id && p.auctionStatus === 'sold'
          );

          let teamPlayers: any[] = [];
          if (soldFromPool.length > 0) {
            teamPlayers = soldFromPool.map((p) => ({
              id: p.id,
              name: p.name,
              photo: p.photoUrl,
              role: p.role,
              soldPrice: p.soldPrice || p.basePrice || 0,
              isMarquee: Boolean(p.isMarquee),
            }));
          } else if (mappedPlayers.length > 0 && localCached && Array.isArray(localCached.players) && localCached.players.length > 0) {
            const validIds = new Set(mappedPlayers.map((mp) => mp.id));
            teamPlayers = localCached.players.filter((p: any) => p && validIds.has(p.id) && !isDummySeedPlayerId(p.id));
          }

          const initialPurse = t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE;
          const totalSpent = teamPlayers.reduce((sum: number, p: any) => sum + (Number(p.soldPrice) || 0), 0);
          const currentPurse = Math.max(0, initialPurse - totalSpent);
          const marqueeCandidate =
            soldFromPool.find((p) => p.isMarquee) ||
            soldFromPool.find((p) => p.id === (t.marqueePlayerId || t.captainPlayerId)) ||
            soldFromPool[0];
          const resolvedFallbackOwner = 'ownerName' in meta ? (meta.ownerName ?? undefined) : t.ownerName;

          const resolvedFallbackEmails = resolveTeamOwnerEmails({
            ownerEmails: 'ownerEmails' in meta ? meta.ownerEmails : t.ownerEmails,
            ownerEmail: 'ownerEmail' in meta ? meta.ownerEmail : t.ownerEmail,
          });
          return {
            ...t,
            initialPurse,
            remainingPurse: currentPurse,
            players: teamPlayers,
            playerCount: teamPlayers.length,
            ownerName: resolvedFallbackOwner,
            ownerEmail: resolvedFallbackEmails[0] ?? null,
            ownerEmails: resolvedFallbackEmails,
            ownerUserId: 'ownerUserId' in meta ? (meta.ownerUserId ?? null) : t.ownerUserId,
            captainName: meta.captainName || t.captainName || (teamPlayers[0]?.name || undefined),
            captainPlayerId: meta.captainPlayerId || t.captainPlayerId || (teamPlayers[0]?.id || null),
            marqueePlayerId: t.marqueePlayerId || marqueeCandidate?.id || null,
            marqueePlayerName: t.marqueePlayerName || marqueeCandidate?.name || null,
            teamHighestBidderName: normalizeOptionalText(localCached?.teamHighestBidderName ?? t.teamHighestBidderName) ?? null,
            teamAuctionStatus: resolvedFallbackOwner ? 'sold' : (t.teamAuctionStatus || 'pending'),
          };
        });
        console.log('✅ Setting fallback teams:', mappedTeams.length, 'teams for', tournamentId);
        setTeams(mappedTeams);
        try {
          localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(mappedTeams));
        } catch {}
      }

      console.log('🎯 Fetch complete for tournament:', tournamentId, 'players:', mappedPlayers.length);
      // 4. Load sales history from Firebase
      try {
        const bidsRef = collection(firestore, 'auction_bids');
        const bidsQuery = query(bidsRef, where('tournament_id', '==', tournamentId));
        const bidsSnapshot = await getDocs(bidsQuery);
        const bidsData: any[] = bidsSnapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }) as any)
          .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
          .slice(0, 1000);

        const soldPlayerMap = new Map(
          mappedPlayers.filter((p) => p.auctionStatus === 'sold' && p.teamId).map((p) => [p.id, p])
        );
        const seenSoldIds = new Set<string>();
        const loadedHistory: AuctionSaleLog[] = [];

        for (const b of bidsData) {
          const soldPlayer = soldPlayerMap.get(b.player_id);
          if (!soldPlayer || seenSoldIds.has(soldPlayer.id)) continue;
          seenSoldIds.add(soldPlayer.id);
          const resolvedTeamId = soldPlayer.teamId || b.team_id;
          const team = (teamsData || []).find((t: any) => t.id === resolvedTeamId);
          loadedHistory.push({
            id: b.id,
            playerId: soldPlayer.id,
            playerName: soldPlayer.name,
            playerRole: soldPlayer.role,
            teamId: resolvedTeamId,
            teamName: team?.name || 'Team',
            teamLogo: team?.logo || null,
            teamColor: team?.primary_color || '0 0% 50%',
            amount: soldPlayer.soldPrice || Number(b.bid_amount) || 100,
            status: 'sold',
            timestamp: b.created_at ? new Date(b.created_at).getTime() : Date.now(),
          });
        }

        for (const p of soldPlayerMap.values()) {
          if (seenSoldIds.has(p.id)) continue;
          const team = (teamsData || []).find((t: any) => t.id === p.teamId);
          loadedHistory.push({
            id: `sale_${p.id}`,
            playerId: p.id,
            playerName: p.name,
            playerRole: p.role,
            teamId: p.teamId!,
            teamName: team?.name || 'Team',
            teamLogo: team?.logo || null,
            teamColor: team?.primary_color || '0 0% 50%',
            amount: p.soldPrice || p.basePrice || 100,
            status: 'sold',
            timestamp: p.updatedAt ? new Date(p.updatedAt).getTime() : Date.now(),
          });
        }

        if (loadedHistory.length > 0) {
          setSalesHistory(loadedHistory);
          try {
            localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(loadedHistory));
          } catch {}
        } else {
          let loadedSales: AuctionSaleLog[] = [];
          try {
            const rawSales = localStorage.getItem(`kapl_auction_sales_${tournamentId}`);
            if (rawSales) loadedSales = JSON.parse(rawSales);
          } catch {}
          const activeStatusSales = filterValidSales(loadedSales, mappedPlayers).filter((log) => {
            const mp = mappedPlayers.find((p) => p.id === log.playerId);
            return mp && (mp.auctionStatus === 'sold' || mp.auctionStatus === 'unsold');
          });
          setSalesHistory(activeStatusSales);
        }
      } catch (histErr) {
        console.warn('Error loading auction history from DB, falling back to local cache:', histErr);
        let loadedSales: AuctionSaleLog[] = [];
        try {
          const rawSales = localStorage.getItem(`kapl_auction_sales_${tournamentId}`);
          if (rawSales) loadedSales = JSON.parse(rawSales);
        } catch {}
        setSalesHistory(filterValidSales(loadedSales, mappedPlayers));
      }

      setIsLoading(false);
    } catch (err: any) {
      console.error('Error fetching auction data:', err);
      setIsLoading(false);
    }
  }, [tournamentId]);

  const setTournamentIdAndReset = useCallback(async (newTournamentId: string) => {
    if (newTournamentId === tournamentId) return;

    setTournamentId(newTournamentId);
    if (fetchDataDebounceRef.current) {
      clearTimeout(fetchDataDebounceRef.current);
    }
    await fetchData();
  }, [tournamentId, fetchData]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Network recovery: automatically re-synchronize when connection is restored
  useEffect(() => {
    let recoveryAttempt = 0;
    const maxRetries = 3;

    const handleOnline = async () => {
      recoveryAttempt = 0;
      toast.success('🌐 Connection restored! Re-synchronizing live auction...');

      const attemptRecovery = async () => {
        try {
          await fetchData();
          toast.success('✅ Live auction data synchronized.');
        } catch (err) {
          recoveryAttempt++;
          if (recoveryAttempt < maxRetries) {
            toast.warning(`Retry ${recoveryAttempt}/${maxRetries}...`);
            setTimeout(attemptRecovery, 1000 * recoveryAttempt);
          } else {
            toast.error('Unable to sync. Please refresh the page.');
          }
        }
      };

      attemptRecovery();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [fetchData]);

  // Realtime Subscriptions with sub-50ms Broadcast Sync across all viewers and devices
  useEffect(() => {
    const handleSyncPayload = (envelope: any) => {
      if (!envelope || (envelope.tournamentId && envelope.tournamentId !== tournamentId && envelope.tournamentId !== 'all')) return;
      const { event, log, targetPlayerId, player, newRemainingPurse } = envelope;

      if (event === 'auction_spotlight' && player) {
        const nowIso = new Date().toISOString();
        setCurrentPlayer(player);
        setSelectedCategory((prev) => (prev === 'all' ? 'all' : (player.role || 'all_rounder')));
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentPlayerId: player.id,
          currentBid: player.soldPrice || player.basePrice || 100,
          highestBidderTeamId: player.teamId || null,
          bidHistory: [],
          status: player.auctionStatus === 'sold' ? 'sold' : player.auctionStatus === 'unsold' ? 'unsold' : 'idle',
          timerEndsAt: null,
          updatedAt: nowIso,
        }));
        try {
          localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, player.id);
        } catch {}
      } else if (event === 'auction_bid_placed') {
        const { amount, teamId, teamName, playerId, bidHistoryEntry, silent, status } = envelope;
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentPlayerId: playerId || prev?.currentPlayerId || null,
          currentBid: amount,
          highestBidderTeamId: teamId !== undefined ? teamId : (prev?.highestBidderTeamId ?? null),
          bidHistory: bidHistoryEntry ? [bidHistoryEntry, ...(prev?.bidHistory || [])] : prev?.bidHistory || [],
          status: status || 'bidding',
          timerEndsAt: prev?.timerEndsAt || null,
          updatedAt: new Date().toISOString(),
        }));
        if (!silent) {
          playBoundaryFour();
          toast.info(`🔨 ₹${amount.toLocaleString('en-IN')} bid placed for ${teamName || 'Franchise'}!`);
        }
      } else if (event === 'auction_sold' && log) {
        setSalesHistory(prev => {
          const updated = [log, ...prev.filter(l => l.playerId !== log.playerId)];
          try {
            localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(updated.slice(0, 100)));
          } catch {}
          return updated;
        });

        setPlayerPool(prev => {
          const updated = prev.map(p => p.id === log.playerId ? { ...p, auctionStatus: 'sold' as const, teamId: log.teamId, soldPrice: log.amount } : p);
          try {
            localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });

        setTeams(prev => {
          const updated = prev.map(t => {
            if (t.id === log.teamId) {
              const currentSquad = t.players || [];
              const updatedSquad = [
                ...currentSquad.filter((p: any) => p.id !== log.playerId),
                { id: log.playerId, name: log.playerName, photo: null, role: log.playerRole, soldPrice: log.amount }
              ];
              const updatedPurse = newRemainingPurse ?? Math.max(0, (t.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE) - log.amount);
              return {
                ...t,
                remainingPurse: updatedPurse,
                players: updatedSquad,
                playerCount: updatedSquad.length,
              };
            }
            return t;
          });
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: updated }));
            }
          } catch {}
          return updated;
        });

        setCurrentPlayer(prev => prev && prev.id === log.playerId ? { ...prev, auctionStatus: 'sold', teamId: log.teamId, soldPrice: log.amount } : prev);
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentPlayerId: log.playerId,
          currentBid: log.amount,
          highestBidderTeamId: log.teamId,
          bidHistory: prev?.bidHistory || [],
          status: 'sold',
          timerEndsAt: null,
          updatedAt: new Date().toISOString(),
        }));
        lastCelebratedSaleKeyRef.current = `${log.playerId}:${log.amount}`;
        playAuctionGavel();
        triggerQuickBurst();
        toast.success(`🎉 SOLD! ${log.playerName} bought by ${log.teamName} for ₹${log.amount.toLocaleString('en-IN')}!`, { duration: 6000 });
      } else if (event === 'auction_unsold') {
        setPlayerPool(prev => {
          const updated = prev.map(p => p.id === targetPlayerId ? { ...p, auctionStatus: 'unsold' as const, teamId: null, soldPrice: null } : p);
          try {
            localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setCurrentPlayer(prev => prev && prev.id === targetPlayerId ? { ...prev, auctionStatus: 'unsold', teamId: null, soldPrice: null } : prev);
        setAuctionState((prev) =>
          prev && prev.currentPlayerId === targetPlayerId
            ? {
                ...prev,
                highestBidderTeamId: null,
                status: 'unsold',
                timerEndsAt: null,
                updatedAt: new Date().toISOString(),
              }
            : prev
        );
        toast.warning(`❌ Player marked UNSOLD.`);
      } else if (event === 'auction_revert') {
        setPlayerPool(prev => {
          const updated = prev.map(p => p.id === targetPlayerId ? { ...p, auctionStatus: 'pending' as const, teamId: null, soldPrice: null } : p);
          try {
            localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setCurrentPlayer(prev => prev && prev.id === targetPlayerId ? { ...prev, auctionStatus: 'pending', teamId: null, soldPrice: null } : prev);

        setTeams(prev => {
          const updated = prev.map(t => {
            const hadPlayer = (t.players || []).some((p: any) => p.id === targetPlayerId);
            if (hadPlayer) {
              const refundedPlayer = (t.players || []).find((p: any) => p.id === targetPlayerId);
              const remainingSquad = (t.players || []).filter((p: any) => p.id !== targetPlayerId);
              return {
                ...t,
                remainingPurse: (t.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE) + (refundedPlayer?.soldPrice || 0),
                players: remainingSquad,
                playerCount: remainingSquad.length,
              };
            }
            return t;
          });
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: updated }));
            }
          } catch {}
          return updated;
        });

        setSalesHistory(prev => {
          const updated = prev.filter(l => l.playerId !== targetPlayerId);
          try {
            localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });
        const revertedBasePrice =
          playerPoolRef.current.find((p) => p.id === targetPlayerId)?.basePrice || 100;
        setAuctionState((prev) =>
          prev && prev.currentPlayerId === targetPlayerId
            ? {
                ...prev,
                currentBid: revertedBasePrice,
                highestBidderTeamId: null,
                bidHistory: [],
                status: 'idle',
                timerEndsAt: null,
                updatedAt: new Date().toISOString(),
              }
            : prev
        );
        lastCelebratedSaleKeyRef.current = null;

        toast.info(`Player status reverted to Pending.`);
      } else if (event === 'auction_reset') {
        const resetTeams: Team[] = envelope.teams || (tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS).map((t: Team) => ({
          ...t,
          initialPurse: DEFAULT_TEAM_INITIAL_PURSE,
          remainingPurse: DEFAULT_TEAM_INITIAL_PURSE,
          players: [],
          playerCount: 0,
        }));
        const resetPlayers: PlayerRecord[] = Array.isArray(envelope.players) ? envelope.players : [];
        const resetCurrent = envelope.currentPlayer || resetPlayers[0] || null;

        setTeams(resetTeams);
        setPlayerPool(resetPlayers);
        setCurrentPlayer(resetCurrent);
        setSelectedCategory('all');
        setSelectedAgeGroup('all');
        setSelectedAgeBracket('all');
        setSalesHistory([]);
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentPlayerId: resetCurrent?.id || null,
          currentBid: resetCurrent?.basePrice || 100,
          highestBidderTeamId: null,
          bidHistory: [],
          status: 'idle',
          timerEndsAt: null,
          updatedAt: new Date().toISOString(),
        }));

        try {
          localStorage.removeItem(`kapl_auction_manually_reset_${tournamentId}`);
          localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(resetTeams));
          localStorage.setItem('kapl_teams', JSON.stringify(resetTeams));
          localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(resetPlayers));
          if (resetCurrent) {
            localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, resetCurrent.id);
          } else {
            localStorage.removeItem(`kapl_auction_active_player_${tournamentId}`);
          }
          localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify([]));
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: resetTeams }));
          }
        } catch {}

        toast.info(`🔄 Auction bids reset! All franchise purses restored to ₹${DEFAULT_TEAM_INITIAL_PURSE.toLocaleString('en-IN')}.`);
      } else if (event === 'auction_cleared') {
        const cleanTeams: Team[] = envelope.teams || (tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS).map((t: Team) => ({
          ...t,
          initialPurse: DEFAULT_TEAM_INITIAL_PURSE,
          remainingPurse: DEFAULT_TEAM_INITIAL_PURSE,
          players: [],
          playerCount: 0,
        }));

        clearLocalPlayersForTournament(tournamentId);
        setTeams(cleanTeams);
        setPlayerPool([]);
        setCurrentPlayer(null);
        setSelectedCategory('all');
        setSelectedAgeGroup('all');
        setSelectedAgeBracket('all');
        setSalesHistory([]);
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentPlayerId: null,
          currentBid: 100,
          highestBidderTeamId: null,
          bidHistory: [],
          status: 'idle',
          timerEndsAt: null,
          updatedAt: new Date().toISOString(),
        }));

        try {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: cleanTeams }));
          }
        } catch {}

        toast.info('🗑️ All players cleared from the auction pool.');
      } else if (event === 'auction_unsold_round_start') {
        setPlayerPool((prev) =>
          prev.map((p) => (p.auctionStatus === 'unsold' ? { ...p, auctionStatus: 'pending' as const, teamId: null, soldPrice: null } : p))
        );
        if (envelope.firstPlayer) {
          setCurrentPlayer(envelope.firstPlayer);
          setSelectedCategory((prev) => (prev === 'all' ? 'all' : (envelope.firstPlayer.role || 'all_rounder')));
          setAuctionState((prev) => ({
            ...(prev || createDefaultAuctionState(tournamentId)),
            currentPlayerId: envelope.firstPlayer.id,
            currentBid: envelope.firstPlayer.basePrice || 100,
            highestBidderTeamId: null,
            bidHistory: [],
            status: 'idle',
            timerEndsAt: null,
            updatedAt: new Date().toISOString(),
          }));
        }
        setSalesHistory((prev) => prev.filter((l) => l.status !== 'unsold'));
        toast.info('⚡ Accelerated Round Started! All unsold players are back on the podium.');
      } else if (event === 'auction_player_added' && envelope.player) {
        const addedPlayer: PlayerRecord = envelope.player;
        const isSelfAdded = lastAddedPlayerIdRef.current === addedPlayer.id;
        try {
          localStorage.removeItem('kapl_all_players_cleared');
          localStorage.removeItem(`kapl_everything_reset_${tournamentId}`);
        } catch {}

        let isNewPlayer = false;
        setPlayerPool((prev) => {
          const exists = prev.some((p) => p.id === addedPlayer.id || (p.userId && addedPlayer.userId && p.userId === addedPlayer.userId));
          if (!exists) isNewPlayer = true;
          const updated = exists
            ? prev.map((p) => (p.id === addedPlayer.id || (p.userId && addedPlayer.userId && p.userId === addedPlayer.userId)) ? { ...p, ...addedPlayer } : p)
            : [...prev, addedPlayer];
          try {
            localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });

        // Spotlight player on stage ready for live bidding if stage is empty or player matches
        setCurrentPlayer((current) => {
          if (!current || current.auctionStatus === 'sold' || current.auctionStatus === 'unsold' || current.id === addedPlayer.id) {
            try {
              localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, addedPlayer.id);
            } catch {}
            return addedPlayer;
          }
          return current;
        });

        if (!isSelfAdded && isNewPlayer) {
          toast.info(`🏏 New player added: ${addedPlayer.name}!`);
        }
      } else if (event === 'auction_player_removed' && envelope.playerId) {
        const removedId = envelope.playerId;
        removePlayerFromLocalStores(removedId, tournamentId);
        let remainingPool: PlayerRecord[] = [];
        setPlayerPool((prev) => {
          remainingPool = prev.filter((p) => p.id !== removedId);
          try {
            localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(remainingPool));
          } catch {}
          return remainingPool;
        });

        setCurrentPlayer((current) => {
          if (current?.id === removedId) {
            const replacement = remainingPool.find((p) => p.auctionStatus === 'pending') || remainingPool[0] || null;
            try {
              if (replacement) {
                localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, replacement.id);
              } else {
                localStorage.removeItem(`kapl_auction_active_player_${tournamentId}`);
              }
            } catch {}
            return replacement;
          }
          return current;
        });

        setSalesHistory((prev) => {
          const updated = prev.filter((l) => l.playerId !== removedId);
          try {
            localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });

        setTeams((prevTeams) => {
          const updated = prevTeams.map((t) => {
            const hasPlayer = (t.players || []).some((p) => p.id === removedId);
            if (!hasPlayer) return t;
            const targetPlayer = (t.players || []).find((p) => p.id === removedId);
            const refund = targetPlayer?.soldPrice || 0;
            return {
              ...t,
              players: (t.players || []).filter((p) => p.id !== removedId),
              playerCount: Math.max(0, (t.playerCount || 1) - 1),
              remainingPurse: (t.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE) + refund,
            };
          });
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      } else if (event === 'team_auction_phase_changed') {
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: envelope.phase === 'team' ? 'team' : 'player',
          teamBasePrice: envelope.teamBasePrice ?? prev?.teamBasePrice ?? DEFAULT_TEAM_BASE_PRICE,
          currentTeamId: envelope.currentTeamId !== undefined ? envelope.currentTeamId : prev?.currentTeamId ?? null,
          currentTeamBid: envelope.currentTeamBid ?? prev?.currentTeamBid ?? DEFAULT_TEAM_BASE_PRICE,
          teamBidStatus: envelope.teamBidStatus ?? prev?.teamBidStatus ?? 'idle',
          teamHighestBidderName:
            envelope.teamHighestBidderName !== undefined
              ? (envelope.teamHighestBidderName ?? null)
              : prev?.teamHighestBidderName ?? null,
          updatedAt: new Date().toISOString(),
        }));
      } else if (event === 'team_auction_spotlight') {
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          currentTeamId: envelope.teamId || null,
          currentTeamBid: envelope.currentBid ?? prev?.teamBasePrice ?? DEFAULT_TEAM_BASE_PRICE,
          teamBidStatus: envelope.teamBidStatus || 'idle',
          teamHighestBidderName:
            envelope.highestBidderName !== undefined
              ? (envelope.highestBidderName ?? null)
              : prev?.teamHighestBidderName ?? null,
          updatedAt: new Date().toISOString(),
        }));
      } else if (event === 'team_auction_bid_placed') {
        if (envelope.teamId) {
          setTeams((prev) => {
            const updated = prev.map((t) =>
              t.id === envelope.teamId && t.teamAuctionStatus !== 'sold'
                ? {
                    ...t,
                    teamLastBid: envelope.amount,
                    teamHighestBidderName:
                      envelope.highestBidderName !== undefined
                        ? (envelope.highestBidderName ?? null)
                        : t.teamHighestBidderName ?? null,
                    teamAuctionStatus:
                      envelope.teamBidStatus === 'bidding' && t.teamAuctionStatus === 'unsold'
                        ? ('pending' as const)
                        : t.teamAuctionStatus,
                  }
                : t,
            );
            try {
              localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
              localStorage.setItem('kapl_teams', JSON.stringify(updated));
            } catch {}
            return updated;
          });
        }
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          currentTeamId: envelope.teamId || prev?.currentTeamId || null,
          currentTeamBid: envelope.amount,
          teamBidStatus: envelope.teamBidStatus || 'bidding',
          teamHighestBidderName:
            envelope.highestBidderName !== undefined
              ? (envelope.highestBidderName ?? null)
              : prev?.teamHighestBidderName ?? null,
          updatedAt: new Date().toISOString(),
        }));
      } else if (event === 'team_auction_sold' && envelope.teamId) {
        const { teamId, ownerName, soldPrice, round } = envelope;
        let matchedTeamName = 'Franchise';
        setTeams((prev) => {
          const updated = prev.map((t) => {
            if (t.id !== teamId) return t;
            matchedTeamName = t.name;
            return {
              ...t,
              ownerName,
              teamAuctionStatus: 'sold' as const,
              teamSoldPrice: soldPrice,
              teamLastBid: soldPrice,
              teamHighestBidderName: ownerName ?? t.teamHighestBidderName ?? null,
              teamAuctionRound: round ?? t.teamAuctionRound ?? 1,
            };
          });
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          currentTeamId: teamId,
          currentTeamBid: soldPrice,
          teamBidStatus: 'sold',
          teamHighestBidderName: ownerName ?? null,
          updatedAt: new Date().toISOString(),
        }));
        lastCelebratedTeamSaleKeyRef.current = `${teamId}:${soldPrice}:${ownerName || ''}`;
        playAuctionGavel();
        triggerQuickBurst();
        toast.success(`🎉 FRANCHISE SOLD! ${matchedTeamName} acquired by ${ownerName} for ₹${Number(soldPrice || 0).toLocaleString('en-IN')}!`, { duration: 6000 });
      } else if (event === 'team_auction_unsold' && envelope.teamId) {
        const { teamId, preservedBid, highestBidderName } = envelope;
        setTeams((prev) => {
          const updated = prev.map((t) =>
            t.id === teamId
              ? {
                  ...t,
                  ownerName: undefined,
                  teamAuctionStatus: 'unsold' as const,
                  teamSoldPrice: null,
                  teamLastBid: preservedBid ?? t.teamLastBid ?? null,
                  teamHighestBidderName:
                    highestBidderName !== undefined
                      ? (highestBidderName ?? null)
                      : t.teamHighestBidderName ?? null,
                }
              : t
          );
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentTeamId: teamId,
          currentTeamBid: preservedBid ?? prev?.currentTeamBid ?? prev?.teamBasePrice ?? DEFAULT_TEAM_BASE_PRICE,
          teamBidStatus: 'unsold',
          teamHighestBidderName:
            highestBidderName !== undefined
              ? (highestBidderName ?? null)
              : prev?.teamHighestBidderName ?? null,
          updatedAt: new Date().toISOString(),
        }));
      } else if (event === 'team_auction_revert' && envelope.teamId) {
        const { teamId } = envelope;
        setTeams((prev) => {
          const updated = prev.map((t) =>
            t.id === teamId
              ? { ...t, ownerName: undefined, teamAuctionStatus: 'pending' as const, teamSoldPrice: null, teamLastBid: null, teamHighestBidderName: null }
              : t
          );
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          currentTeamId: teamId,
          currentTeamBid: prev?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE,
          teamBidStatus: 'idle',
          teamHighestBidderName: null,
          updatedAt: new Date().toISOString(),
        }));
      } else if (event === 'team_auction_next_round') {
        const nextRound = Math.max(2, Number(envelope.round || 2));
        const promotedIds = new Set<string>(Array.isArray(envelope.promotedTeamIds) ? envelope.promotedTeamIds : []);
        setTeams((prev) => {
          const updated = prev.map((t) =>
            promotedIds.has(t.id)
              ? {
                  ...t,
                  ownerName: undefined,
                  teamAuctionStatus: 'pending' as const,
                  teamSoldPrice: null,
                  teamHighestBidderName: t.teamHighestBidderName ?? null,
                  teamAuctionRound: nextRound,
                }
              : t
          );
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          teamAuctionRound: nextRound,
          currentTeamId: envelope.firstTeamId || prev?.currentTeamId || null,
          currentTeamBid: envelope.firstTeamBid ?? prev?.teamBasePrice ?? DEFAULT_TEAM_BASE_PRICE,
          teamBidStatus: envelope.firstTeamBidStatus || 'idle',
          teamHighestBidderName: envelope.firstTeamBidder ?? null,
          updatedAt: new Date().toISOString(),
        }));
        toast.info(`⚡ Team Auction Round #${nextRound} Started!`);
      } else if (event === 'team_auction_reset') {
        setTeams((prev) => {
          const updated = prev.map((t) => ({
            ...t,
            ownerName: undefined,
            teamAuctionStatus: 'pending' as const,
            teamSoldPrice: null,
            teamLastBid: null,
            teamHighestBidderName: null,
            teamAuctionRound: 1,
          }));
          try {
            localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updated));
            localStorage.setItem('kapl_teams', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          teamAuctionRound: 1,
          currentTeamId: envelope.firstTeamId || prev?.currentTeamId || null,
          currentTeamBid: prev?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE,
          teamBidStatus: 'idle',
          teamHighestBidderName: null,
          updatedAt: new Date().toISOString(),
        }));
      }
    };

    const debouncedFetchData = () => {
      if (fetchDataDebounceRef.current) {
        clearTimeout(fetchDataDebounceRef.current);
      }
      fetchDataDebounceRef.current = setTimeout(() => {
        fetchData();
        fetchDataDebounceRef.current = null;
      }, 300);
    };

    // Firestore real-time onSnapshot listeners across all viewers and devices
    let skipInitialState = true;
    const unsubscribeState = onSnapshot(
      doc(firestore, 'auction_state', tournamentId),
      (snap) => {
        if (skipInitialState) {
          skipInitialState = false;
          return;
        }
        if (!snap.exists()) return;
        const stateData = snap.data();
        const nextState = mapFirestoreAuctionState(stateData, tournamentId);
        setAuctionState(nextState);

        if (nextState.auctionPhase === 'team' && nextState.currentTeamId) {
          if (nextState.teamBidStatus === 'sold') {
            const soldTeam = teamsRef.current.find((t) => t.id === nextState.currentTeamId);
            const teamSaleKey = `${nextState.currentTeamId}:${nextState.currentTeamBid}:${soldTeam?.ownerName || ''}`;
            if (lastCelebratedTeamSaleKeyRef.current !== teamSaleKey) {
              lastCelebratedTeamSaleKeyRef.current = teamSaleKey;
              playAuctionGavel();
              triggerQuickBurst();
              if (soldTeam) {
                toast.success(
                  `🎉 FRANCHISE SOLD! ${soldTeam.name} won${soldTeam.ownerName ? ` by ${soldTeam.ownerName}` : ''} for ₹${Number(nextState.currentTeamBid || 0).toLocaleString('en-IN')}!`,
                  { duration: 6000 },
                );
              }
              debouncedFetchData();
            }
          } else {
            lastCelebratedTeamSaleKeyRef.current = null;
          }
        }

        if (nextState.currentPlayerId) {
          const matching = playerPoolRef.current.find((p) => p.id === nextState.currentPlayerId);
          if (matching) {
            const hydratedPlayer =
              nextState.status === 'sold'
                ? {
                    ...matching,
                    auctionStatus: 'sold' as const,
                    teamId: nextState.highestBidderTeamId || matching.teamId || null,
                    soldPrice: nextState.currentBid || matching.soldPrice || matching.basePrice,
                  }
                : nextState.status === 'unsold'
                  ? { ...matching, auctionStatus: 'unsold' as const, teamId: null, soldPrice: null }
                  : matching;
            setCurrentPlayer((prev) =>
              prev &&
              prev.id === hydratedPlayer.id &&
              prev.auctionStatus === hydratedPlayer.auctionStatus &&
              prev.teamId === hydratedPlayer.teamId &&
              prev.soldPrice === hydratedPlayer.soldPrice
                ? prev
                : hydratedPlayer
            );
            try {
              localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, hydratedPlayer.id);
            } catch {}
          } else {
            debouncedFetchData();
          }

          if (nextState.status === 'sold') {
            const saleKey = `${nextState.currentPlayerId}:${nextState.currentBid}`;
            if (lastCelebratedSaleKeyRef.current !== saleKey) {
              lastCelebratedSaleKeyRef.current = saleKey;
              const soldTeam = teamsRef.current.find((t) => t.id === nextState.highestBidderTeamId);
              playAuctionGavel();
              triggerQuickBurst();
              if (matching) {
                toast.success(
                  `🎉 SOLD! ${matching.name}${soldTeam ? ` bought by ${soldTeam.name}` : ''} for ₹${nextState.currentBid.toLocaleString('en-IN')}!`,
                  { duration: 6000 },
                );
              }
              debouncedFetchData();
            }
          } else {
            lastCelebratedSaleKeyRef.current = null;
          }
        }
      },
      (err) => {
        console.warn('Firestore auction_state listener notice:', formatFirestoreError(err));
      }
    );

    let skipInitialPlayers = true;
    const unsubscribePlayers = onSnapshot(
      collection(firestore, 'players'),
      () => {
        if (skipInitialPlayers) {
          skipInitialPlayers = false;
          return;
        }
        debouncedFetchData();
      },
      (err) => {
        console.warn('Firestore players listener notice:', formatFirestoreError(err));
      }
    );

    let skipInitialTeams = true;
    const unsubscribeTeams = onSnapshot(
      query(collection(firestore, 'teams'), where('tournament_id', '==', tournamentId)),
      () => {
        if (skipInitialTeams) {
          skipInitialTeams = false;
          return;
        }
        debouncedFetchData();
      },
      (err) => {
        console.warn('Firestore teams listener notice:', formatFirestoreError(err));
      }
    );

    // Cross-tab broadcast channel listener
    const handleTabMessage = (e: MessageEvent) => {
      if (e.data) handleSyncPayload(e.data);
    };
    if (sharedAuctionTabSync) {
      sharedAuctionTabSync.addEventListener('message', handleTabMessage);
    }
    if (sharedSharedTabSync) {
      sharedSharedTabSync.addEventListener('message', handleTabMessage);
    }

    // Local DOM event listener
    const handleLocalEvent = (e: any) => {
      if (e.detail) handleSyncPayload(e.detail);
    };
    window.addEventListener('kapl-auction-local-update', handleLocalEvent);

    // Listen for localStorage changes from other tabs
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === `kapl_auction_players_${tournamentId}` || e.key === 'kapl_registered_players') {
        try {
          const updated = e.newValue ? JSON.parse(e.newValue) : [];
          if (Array.isArray(updated) && updated.length > 0) {
            setPlayerPool(updated);
            // Reload from localStorage to ensure fresh state
            const aucRaw = localStorage.getItem(`kapl_auction_players_${tournamentId}`);
            if (aucRaw) {
              const parsed = JSON.parse(aucRaw);
              if (Array.isArray(parsed)) {
                setPlayerPool(parsed);
              }
            }
          }
        } catch {}
      }
    };
    window.addEventListener('storage', handleStorageChange);

    // Local window event for newly registered player or reset
    const handlePlayerAdded = (e: any) => {
      const { player: addedPlayer, tournamentId: targetTournamentId } = e.detail || {};
      if (addedPlayer === null) {
        setPlayerPool([]);
        setCurrentPlayer(null);
        return;
      }
      if (!addedPlayer || (targetTournamentId && targetTournamentId !== tournamentId && targetTournamentId !== 'all')) return;
      try {
        localStorage.removeItem('kapl_all_players_cleared');
        localStorage.removeItem(`kapl_everything_reset_${tournamentId}`);
      } catch {}

      setPlayerPool((prev) => {
        const exists = prev.some((p) => p.id === addedPlayer.id || (p.userId && addedPlayer.userId && p.userId === addedPlayer.userId));
        const updated = exists
          ? prev.map((p) => (p.id === addedPlayer.id || (p.userId && addedPlayer.userId && p.userId === addedPlayer.userId)) ? { ...p, ...addedPlayer } : p)
          : [...prev, addedPlayer];
        try {
          localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updated));
        } catch {}
        return updated;
      });

      setCurrentPlayer((current) => {
        if (!current || current.auctionStatus === 'sold' || current.auctionStatus === 'unsold' || current.id === addedPlayer.id) {
          try {
            localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, addedPlayer.id);
          } catch {}
          return addedPlayer;
        }
        return current;
      });
    };
    window.addEventListener('kapl_player_added', handlePlayerAdded);

    const handlePlayerRemoved = (e: any) => {
      const { playerId, tournamentId: targetTournamentId } = e.detail || {};
      if (playerId && (!targetTournamentId || targetTournamentId === tournamentId || targetTournamentId === 'all')) {
        handleSyncPayload({ event: 'auction_player_removed', playerId, tournamentId });
      }
    };
    window.addEventListener('kapl_player_removed', handlePlayerRemoved);

    // Sync latest DB edits (e.g. manual Supabase Table Editor updates) when returning to this tab
    let lastFocusSyncAt = Date.now();
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusSyncAt < 2000) return;
      lastFocusSyncAt = now;
      debouncedFetchData();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      unsubscribeState();
      unsubscribePlayers();
      unsubscribeTeams();
      if (fetchDataDebounceRef.current) {
        clearTimeout(fetchDataDebounceRef.current);
      }
      if (sharedAuctionTabSync) {
        sharedAuctionTabSync.removeEventListener('message', handleTabMessage);
      }
      if (sharedSharedTabSync) {
        sharedSharedTabSync.removeEventListener('message', handleTabMessage);
      }
      window.removeEventListener('kapl-auction-local-update', handleLocalEvent);
      window.removeEventListener('kapl_player_added', handlePlayerAdded);
      window.removeEventListener('kapl_player_removed', handlePlayerRemoved);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [tournamentId, fetchData]);

  // Broadcast helper across tabs and local window listeners
  const broadcastAuctionEvent = useCallback((event: string, data: any) => {
    const envelope = { event, ...data, tournamentId };

    if (broadcastChannelSupported) {
      try {
        if (sharedAuctionTabSync) {
          sharedAuctionTabSync.postMessage(envelope);
        }
        if (sharedSharedTabSync) {
          sharedSharedTabSync.postMessage(envelope);
        }
      } catch (err) {
        console.warn('BroadcastChannel postMessage failed:', err);
        if (!broadcastChannelSupported) {
          initializeBroadcastChannels();
        }
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kapl-auction-local-update', { detail: envelope }));
    }
  }, [tournamentId]);

  // Countdown timer handler with server-time sync
  useEffect(() => {
    if (!auctionState?.timerEndsAt || auctionState.status === 'idle' || auctionState.status === 'sold' || auctionState.status === 'unsold') {
      setTimeLeft(0);
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    const updateTimer = () => {
      const end = new Date(auctionState.timerEndsAt!).getTime();
      const now = Date.now();
      const diff = Math.max(0, Math.ceil((end - now) / 1000));

      if (diff <= 0 && (auctionState.status === 'bidding' || auctionState.status === 'fair_warning')) {
        setTimeLeft(0);
        if (timerRef.current) clearInterval(timerRef.current);
        toast.warning('⏰ Auction timer expired. Admin action required.');
      } else {
        setTimeLeft(diff);
      }
    };

    updateTimer();
    timerRef.current = setInterval(updateTimer, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [auctionState?.timerEndsAt, auctionState?.status]);

  // Spotlight a specific player on the auction podium (broadcast to all users - Admin only)
  const spotlightPlayer = async (player: PlayerRecord) => {
    if (!isAdmin) {
      console.warn('Unauthorized: Non-admin attempted to spotlight player');
      return;
    }
    cancelAutoAdvance();
    const nextStatus = player.auctionStatus === 'sold' ? 'sold' : player.auctionStatus === 'unsold' ? 'unsold' : 'idle';
    const nextBid = player.soldPrice || player.basePrice || 100;
    const nowIso = new Date().toISOString();
    setCurrentPlayer(player);
    setSelectedCategory((prev) => (prev === 'all' ? 'all' : player.role));
    setAuctionState((prev) => ({
      ...(prev || createDefaultAuctionState(tournamentId)),
      currentPlayerId: player.id,
      currentBid: nextBid,
      highestBidderTeamId: player.teamId || null,
      bidHistory: [],
      status: nextStatus,
      timerEndsAt: null,
      updatedAt: nowIso,
    }));

    try {
      localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, player.id);
    } catch {}

    // Broadcast immediately so every viewer's screen updates in <30ms
    broadcastAuctionEvent('auction_spotlight', {
      player,
      playerId: player.id,
    });

    try {
      const stateId = auctionState?.id || tournamentId;
      await setDoc(
        doc(firestore, 'auction_state', tournamentId),
        stripUndefined({
          id: stateId,
          tournament_id: tournamentId,
          current_player_id: player.id,
          current_bid: nextBid,
          highest_bidder_team_id: player.teamId || null,
          bid_history: [],
          status: nextStatus,
          timer_ends_at: null,
          updated_at: nowIso,
        }),
        { merge: true }
      );
      toast.info(`⚡ Now in Spotlight: ${player.name || 'Player'} (${formatPlayerRole(player.role)})`);
    } catch (err: any) {
      console.error('Firestore update exception for spotlight player:', formatFirestoreError(err));
      toast.error('Spotlight sync notice: ' + formatFirestoreError(err));
    }
  };

  // Navigate to Next Player in Category & Age Group (Admin only)
  const nextPlayer = (direction: 'next' | 'prev' = 'next') => {
    if (!isAdmin) return;
    const categoryPlayers = playerPool.filter((p) => matchesActiveRound(p));
    if (categoryPlayers.length === 0) return;

    const currentIndex = categoryPlayers.findIndex((p) => p.id === currentPlayer?.id);
    let targetIndex = 0;

    if (direction === 'next') {
      targetIndex = currentIndex >= 0 && currentIndex < categoryPlayers.length - 1 ? currentIndex + 1 : 0;
    } else {
      targetIndex = currentIndex > 0 ? currentIndex - 1 : categoryPlayers.length - 1;
    }

    const targetPlayer = categoryPlayers[targetIndex];
    if (targetPlayer) {
      spotlightPlayer(targetPlayer);
    }
  };

  // Switch active player-auction age section (9-13 / 13-18 / 18+ / All) and bring matching candidate to stage
  const selectAgeBracketSection = (bracket: AgeSectionFilter) => {
    setSelectedAgeBracket(bracket);
    if (!isAdmin || bracket === 'all') return;
    if (currentPlayer && resolvePlayerAgeBracket(currentPlayer) === bracket) return;

    const matching = playerPool
      .filter(
        (p) =>
          resolvePlayerAgeBracket(p) === bracket &&
          (selectedCategory === 'all' || p.role === selectedCategory) &&
          (selectedAgeGroup === 'all' ||
            inferAgeGroup(p.tournamentId || tournamentId, p.gender, p.ageGroup) === selectedAgeGroup),
      )
      .sort(comparePlayersByAge);

    const nextCandidate = matching.find((p) => p.auctionStatus === 'pending') || matching[0];
    if (nextCandidate) {
      spotlightPlayer(nextCandidate);
    }
  };

  // Lightweight live bid price + leading team sync for fast mic auctions (syncs to Hall TV without ledger spam)
  const syncLiveBid = useCallback(
    async (bidAmount: number, expectedPlayerId?: string, bidderTeamId?: string | null) => {
      if (!isAdmin || !currentPlayer) return;
      if (expectedPlayerId && currentPlayer.id !== expectedPlayerId) return;
      if (currentPlayer.auctionStatus === 'sold') return;

      const minBasePrice = currentPlayer.basePrice || 100;
      const sanitizedAmount = Math.max(minBasePrice, Math.round(Number(bidAmount) || minBasePrice));
      const resolvedBidderId =
        bidderTeamId !== undefined
          ? bidderTeamId
          : (auctionState?.highestBidderTeamId ?? null);
      const nextStatus: AuctionState['status'] =
        sanitizedAmount > minBasePrice || Boolean(resolvedBidderId) ? 'bidding' : 'idle';
      const now = new Date().toISOString();

      setAuctionState((prev) => ({
        ...(prev || createDefaultAuctionState(tournamentId)),
        currentPlayerId: currentPlayer.id,
        currentBid: sanitizedAmount,
        highestBidderTeamId: resolvedBidderId,
        bidHistory: prev?.bidHistory || [],
        status: nextStatus,
        timerEndsAt: prev?.timerEndsAt || null,
        updatedAt: now,
      }));

      broadcastAuctionEvent('auction_bid_placed', {
        amount: sanitizedAmount,
        teamId: resolvedBidderId,
        playerId: currentPlayer.id,
        status: nextStatus,
        silent: true,
      });

      try {
        await setDoc(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            current_player_id: currentPlayer.id,
            current_bid: sanitizedAmount,
            highest_bidder_team_id: resolvedBidderId,
            status: nextStatus,
            updated_at: now,
          }),
          { merge: true }
        );
      } catch (dbErr) {
        console.warn('Live bid sync background notice:', formatFirestoreError(dbErr));
      }
    },
    [
      isAdmin,
      currentPlayer,
      auctionState?.id,
      auctionState?.highestBidderTeamId,
      tournamentId,
      broadcastAuctionEvent,
    ]
  );

  // ADMIN ACTION: Place Live Bid (Only Admin is permitted to conduct the auction)
  const placeBid = useCallback(
    async (teamId: string, bidAmount: number) => {
      if (!isAdmin) {
        toast.error('Unauthorized: Only administrators can place bids in the live auction.');
        return;
      }
      const targetPlayer = currentPlayer;
      if (!targetPlayer) {
        toast.error('No player currently selected on the auction stage');
        return;
      }

      if (targetPlayer.auctionStatus === 'sold') {
        toast.warning(`⚠️ ${targetPlayer.name} is already SOLD!`);
        return;
      }

      const targetTeam = (teams || []).find((t) => t.id === teamId);
      if (!targetTeam) {
        toast.error('Please select a valid franchise team');
        return;
      }

      const currentSquadCount = (targetTeam.players || []).filter((p: any) => p.id !== targetPlayer.id).length;
      const maxSquad = targetTeam.maxSquadSize || 10;
      if (currentSquadCount >= maxSquad) {
        toast.error(`⛔ ${targetTeam.name} has already reached the maximum squad limit of ${maxSquad} players!`);
        return;
      }

      const minBasePrice = targetPlayer.basePrice || 100;
      if (!Number.isFinite(bidAmount) || bidAmount < minBasePrice) {
        toast.error(`⛔ Bid must be at least the base price (₹${minBasePrice.toLocaleString('en-IN')}).`);
        return;
      }

      const availablePurse =
        currentSquadCount === 0
          ? (targetTeam.initialPurse || DEFAULT_TEAM_INITIAL_PURSE)
          : (targetTeam.remainingPurse !== undefined && targetTeam.remainingPurse !== null
              ? targetTeam.remainingPurse
              : (targetTeam.initialPurse || DEFAULT_TEAM_INITIAL_PURSE));

      if (bidAmount > availablePurse) {
        toast.error(`⛔ Insufficient purse! ${targetTeam.name} only has ₹${availablePurse.toLocaleString('en-IN')} available.`);
        return;
      }

      const now = new Date().toISOString();
      const newBidEntry: BidHistoryEntry = {
        teamId: targetTeam.id,
        teamName: targetTeam.name,
        amount: bidAmount,
        timestamp: now,
      };

      // 1. Immediately update local auctionState
      setAuctionState((prev) => ({
        id: prev?.id || tournamentId,
        tournamentId,
        currentPlayerId: targetPlayer.id,
        currentBid: bidAmount,
        highestBidderTeamId: targetTeam.id,
        bidHistory: [newBidEntry, ...(prev?.bidHistory || [])],
        status: 'bidding',
        timerEndsAt: prev?.timerEndsAt || null,
        updatedAt: now,
      }));

      playBoundaryFour();
      toast.success(`🔨 ₹${bidAmount.toLocaleString('en-IN')} bid placed for ${targetTeam.name}!`);

      // 2. Broadcast across tabs and devices
      broadcastAuctionEvent('auction_bid_placed', {
        amount: bidAmount,
        teamId: targetTeam.id,
        teamName: targetTeam.name,
        playerId: targetPlayer.id,
        bidHistoryEntry: newBidEntry,
      });

      // 3. Persist to Firestore
      try {
        const updatedBidHistory = [newBidEntry, ...(auctionState?.bidHistory || [])].slice(0, 50);
        await setDoc(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            current_player_id: targetPlayer.id,
            current_bid: bidAmount,
            highest_bidder_team_id: targetTeam.id,
            bid_history: updatedBidHistory,
            status: 'bidding',
            updated_at: now,
          }),
          { merge: true }
        );

        await addDoc(
          collection(firestore, 'auction_bids'),
          stripUndefined({
            tournament_id: tournamentId,
            player_id: targetPlayer.id,
            team_id: targetTeam.id,
            bid_amount: bidAmount,
            bidder_user_id: user?.id || null,
            created_at: now,
          })
        );
      } catch (dbErr) {
        console.warn('Bid sync background notice:', formatFirestoreError(dbErr));
      }
    },
    [currentPlayer, teams, tournamentId, user, isAdmin, auctionState, broadcastAuctionEvent]
  );

  // ADMIN ACTION: Decide SOLD (Select Team & Price)
  const adminDecideSold = async (playerId: string, teamId: string, soldPrice: number) => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can finalize player sales.');
      return;
    }
    const targetPlayer = (playerPool || []).find((p) => p.id === playerId) || currentPlayer;
    if (!targetPlayer) {
      toast.error('No player selected');
      return;
    }

    if (targetPlayer.auctionStatus === 'sold') {
      toast.warning(`⚠️ ${targetPlayer.name} is already marked SOLD! Please revert the status first if you wish to re-auction.`);
      return;
    }

    const targetTeam = (teams || []).find((t) => t.id === teamId);
    if (!targetTeam) {
      toast.error('Please select a valid franchise team');
      return;
    }

    const currentSquadCount = (targetTeam.players || []).filter((p: any) => p.id !== targetPlayer.id).length;
    const maxSquad = targetTeam.maxSquadSize || 10;
    if (currentSquadCount >= maxSquad) {
      toast.error(`⛔ ${targetTeam.name} has already reached the maximum squad limit of ${maxSquad} players!`);
      return;
    }

    const minBasePrice = targetPlayer.basePrice || 100;
    if (!Number.isFinite(soldPrice) || soldPrice < minBasePrice) {
      toast.error(`⛔ Winning bid must be at least the base price (₹${minBasePrice.toLocaleString('en-IN')}).`);
      return;
    }

    const availablePurse =
      currentSquadCount === 0
        ? (targetTeam.initialPurse || DEFAULT_TEAM_INITIAL_PURSE)
        : (targetTeam.remainingPurse !== undefined && targetTeam.remainingPurse !== null
            ? targetTeam.remainingPurse
            : (targetTeam.initialPurse || DEFAULT_TEAM_INITIAL_PURSE));

    if (soldPrice > availablePurse) {
      toast.error(`⛔ Insufficient purse! ${targetTeam.name} only has ₹${availablePurse.toLocaleString('en-IN')} available.`);
      return;
    }

    const now = new Date().toISOString();
    const newRemainingPurse = Math.max(0, availablePurse - soldPrice);
    const updatedPlayersJson = [
      ...(targetTeam.players || []).filter((p) => p.id !== targetPlayer.id),
      { id: targetPlayer.id, name: targetPlayer.name, photo: targetPlayer.photoUrl, role: targetPlayer.role, soldPrice },
    ];

    // 1. Atomically persist sale across players, teams, auction_state, and auction_bids in Firestore
    try {
      const dbTournamentId =
        targetPlayer.tournamentId && targetPlayer.tournamentId !== 'all'
          ? targetPlayer.tournamentId
          : tournamentId;

      const batch = writeBatch(firestore);

      batch.set(
        doc(firestore, 'players', targetPlayer.id),
        stripUndefined({
          id: targetPlayer.id,
          tournament_id: dbTournamentId,
          name: targetPlayer.name,
          role: targetPlayer.role || 'all_rounder',
          batting_style: targetPlayer.battingStyle || null,
          bowling_style: targetPlayer.bowlingStyle || null,
          photo_url: targetPlayer.photoUrl || null,
          jersey_number: targetPlayer.jerseyNumber ?? null,
          gender: targetPlayer.gender || (dbTournamentId === 'kapl-3-womens' ? 'female' : 'male'),
          age: targetPlayer.age ?? null,
          age_group: targetPlayer.ageGroup || inferAgeGroup(dbTournamentId, targetPlayer.gender),
          previous_team: targetPlayer.previousTeam ?? null,
          player_notes: targetPlayer.playerNotes ?? null,
          past_achievements: targetPlayer.pastAchievements ?? null,
          base_price: minBasePrice,
          team_id: targetTeam.id,
          sold_price: soldPrice,
          auction_status: 'sold',
          updated_at: now,
        }),
        { merge: true }
      );

      batch.set(
        doc(firestore, 'teams', targetTeam.id),
        stripUndefined({
          id: targetTeam.id,
          tournament_id: targetTeam.tournamentId || dbTournamentId,
          name: targetTeam.name,
          remaining_purse: newRemainingPurse,
          players: updatedPlayersJson,
          player_count: updatedPlayersJson.length,
          updated_at: now,
        }),
        { merge: true }
      );

      batch.set(
        doc(firestore, 'auction_state', tournamentId),
        stripUndefined({
          id: auctionState?.id || tournamentId,
          tournament_id: tournamentId,
          current_player_id: targetPlayer.id,
          current_bid: soldPrice,
          highest_bidder_team_id: targetTeam.id,
          status: 'sold',
          timer_ends_at: null,
          updated_at: now,
        }),
        { merge: true }
      );

      const bidDocRef = doc(collection(firestore, 'auction_bids'));
      batch.set(
        bidDocRef,
        stripUndefined({
          tournament_id: tournamentId,
          player_id: targetPlayer.id,
          team_id: targetTeam.id,
          bid_amount: soldPrice,
          bidder_user_id: user?.id || null,
          created_at: now,
        })
      );

      await batch.commit();
    } catch (dbErr: any) {
      console.warn('Auction sale Firestore notice (proceeding with local state & broadcast):', formatFirestoreError(dbErr));
    }

    // 2. Database confirmed sale. Now update UI state, vault, localStorage, and broadcast.
    const soldPlayerRecord: PlayerRecord = {
      ...targetPlayer,
      auctionStatus: 'sold',
      teamId: targetTeam.id,
      soldPrice,
    };
    saveToPlayerVault(soldPlayerRecord);

    const updatedPool = playerPool.map((p) => (p.id === targetPlayer.id ? soldPlayerRecord : p));
    const updatedTeams = teams.map((t) =>
      t.id === targetTeam.id
        ? { ...t, remainingPurse: newRemainingPurse, players: updatedPlayersJson, playerCount: updatedPlayersJson.length }
        : t
    );
    
    setPlayerPool(updatedPool);
    setTeams(updatedTeams);
    setCurrentPlayer(prev => prev && prev.id === targetPlayer.id ? { ...prev, auctionStatus: 'sold', teamId: targetTeam.id, soldPrice } : prev);
    setAuctionState((prev) => ({
      ...(prev || createDefaultAuctionState(tournamentId)),
      currentPlayerId: targetPlayer.id,
      currentBid: soldPrice,
      highestBidderTeamId: targetTeam.id,
      bidHistory: prev?.bidHistory || [],
      status: 'sold',
      timerEndsAt: null,
      updatedAt: new Date().toISOString(),
    }));

    // Persist to localStorage
    try {
      localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updatedPool));
      localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updatedTeams));
    } catch {}

    const saleLog: AuctionSaleLog = {
      id: `${targetPlayer.id}-${Date.now()}`,
      playerId: targetPlayer.id,
      playerName: targetPlayer.name,
      playerRole: targetPlayer.role,
      teamId: targetTeam.id,
      teamName: targetTeam.name,
      teamLogo: targetTeam.logo,
      teamColor: targetTeam.primaryColor,
      amount: soldPrice,
      status: 'sold',
      timestamp: Date.now(),
    };

    setSalesHistory(prev => {
      const updated = [saleLog, ...prev.filter(l => l.playerId !== targetPlayer.id)];
      try {
        localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(updated.slice(0, 100)));
      } catch {}
      return updated;
    });

    // Broadcast across all devices & anonymous viewers
    broadcastAuctionEvent('auction_sold', {
      log: saleLog,
      targetPlayerId: targetPlayer.id,
      targetTeamId: targetTeam.id,
      soldPrice,
      newRemainingPurse,
    });

    lastCelebratedSaleKeyRef.current = `${targetPlayer.id}:${soldPrice}`;
    toast.success(`🎉 SOLD! ${targetPlayer.name} assigned to ${targetTeam.name} for ₹${soldPrice.toLocaleString('en-IN')}!`);
    playAuctionGavel();
    triggerQuickBurst();

    // Stay on sold candidate by default until admin manually selects next player
    const remainingPending = updatedPool.filter((p) => matchesActiveRound(p) && p.auctionStatus === 'pending' && p.id !== targetPlayer.id);
    scheduleAutoAdvance(remainingPending[0], spotlightPlayer);
  };

  // ADMIN ACTION: Decide UNSOLD
  const adminDecideUnsold = async (playerId: string) => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can mark players as unsold.');
      return;
    }
    const targetPlayer = (playerPool || []).find((p) => p.id === playerId) || currentPlayer;
    if (!targetPlayer) return;

    const updatedPool = playerPool.map(p => p.id === targetPlayer.id ? { ...p, auctionStatus: 'unsold' as const, teamId: null, soldPrice: null } : p);
    setPlayerPool(updatedPool);
    setCurrentPlayer(prev => prev && prev.id === targetPlayer.id ? { ...prev, auctionStatus: 'unsold', teamId: null, soldPrice: null } : prev);
    setAuctionState((prev) => ({
      ...(prev || createDefaultAuctionState(tournamentId)),
      currentPlayerId: targetPlayer.id,
      currentBid: targetPlayer.basePrice || 100,
      highestBidderTeamId: null,
      bidHistory: [],
      status: 'unsold',
      timerEndsAt: null,
      updatedAt: new Date().toISOString(),
    }));

    try {
      localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updatedPool));
    } catch {}

    const unsoldLog: AuctionSaleLog = {
      id: `${targetPlayer.id}-${Date.now()}`,
      playerId: targetPlayer.id,
      playerName: targetPlayer.name,
      playerRole: targetPlayer.role,
      amount: targetPlayer.basePrice,
      status: 'unsold',
      timestamp: Date.now(),
    };

    setSalesHistory(prev => {
      const updated = [unsoldLog, ...prev.filter(l => l.playerId !== targetPlayer.id)];
      try {
        localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(updated.slice(0, 100)));
      } catch {}
      return updated;
    });

    broadcastAuctionEvent('auction_unsold', {
      targetPlayerId: targetPlayer.id,
      log: unsoldLog,
    });

    toast.warning(`❌ ${targetPlayer.name} marked UNSOLD.`);

    // Stay on unsold candidate by default until admin manually selects next player
    const remainingPending = updatedPool.filter((p) => matchesActiveRound(p) && p.auctionStatus === 'pending' && p.id !== targetPlayer.id);
    scheduleAutoAdvance(remainingPending[0], spotlightPlayer);

    try {
      const now = new Date().toISOString();
      const dbTournamentId =
        targetPlayer.tournamentId && targetPlayer.tournamentId !== 'all'
          ? targetPlayer.tournamentId
          : tournamentId;

      saveToPlayerVault({ ...targetPlayer, auctionStatus: 'unsold', teamId: null, soldPrice: null });

      const batch = writeBatch(firestore);
      batch.set(
        doc(firestore, 'players', targetPlayer.id),
        stripUndefined({
          id: targetPlayer.id,
          tournament_id: dbTournamentId,
          name: targetPlayer.name,
          role: targetPlayer.role || 'all_rounder',
          batting_style: targetPlayer.battingStyle || null,
          bowling_style: targetPlayer.bowlingStyle || null,
          photo_url: targetPlayer.photoUrl || null,
          jersey_number: targetPlayer.jerseyNumber ?? null,
          gender: targetPlayer.gender || (dbTournamentId === 'kapl-3-womens' ? 'female' : 'male'),
          age: targetPlayer.age ?? null,
          age_group: targetPlayer.ageGroup || inferAgeGroup(dbTournamentId, targetPlayer.gender),
          previous_team: targetPlayer.previousTeam ?? null,
          player_notes: targetPlayer.playerNotes ?? null,
          past_achievements: targetPlayer.pastAchievements ?? null,
          base_price: targetPlayer.basePrice || 100,
          auction_status: 'unsold',
          team_id: null,
          sold_price: null,
          updated_at: now,
        }),
        { merge: true }
      );

      const stateId = auctionState?.id || tournamentId;
      batch.set(
        doc(firestore, 'auction_state', tournamentId),
        stripUndefined({
          id: stateId,
          tournament_id: tournamentId,
          current_player_id: targetPlayer.id,
          status: 'unsold',
          highest_bidder_team_id: null,
          timer_ends_at: null,
          updated_at: now,
        }),
        { merge: true }
      );

      await batch.commit();
    } catch (err: any) {
      console.error('Firestore persistence error for unsold player:', formatFirestoreError(err));
    }
  };

  // ADMIN ACTION: Revert / Re-auction a player
  const revertPlayerStatus = async (playerId: string) => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can revert player status.');
      return;
    }
    const targetPlayer = (playerPool || []).find((p) => p.id === playerId);
    if (!targetPlayer) return;

    const previousTeamId = targetPlayer.teamId;
    const previousPrice = targetPlayer.soldPrice || 0;

    const revertedPlayer: PlayerRecord = {
      ...targetPlayer,
      auctionStatus: 'pending',
      teamId: null,
      soldPrice: null,
    };
    const updatedPool = playerPool.map((p) => (p.id === targetPlayer.id ? revertedPlayer : p));
    let updatedTeamRecord: Team | null = null;
    const updatedTeams = teams.map((t) => {
      const hadPlayer = (t.players || []).some((p) => p.id === targetPlayer.id);
      if (t.id === previousTeamId || hadPlayer) {
        const remainingSquad = (t.players || []).filter((p) => p.id !== targetPlayer.id);
        const totalSpent = remainingSquad.reduce((sum: number, p: any) => sum + (Number(p.soldPrice) || 0), 0);
        const restoredPurse = Math.max(0, (t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE) - totalSpent);
        updatedTeamRecord = {
          ...t,
          remainingPurse: previousTeamId && remainingSquad.length === (t.players || []).length
            ? (t.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE) + previousPrice
            : restoredPurse,
          players: remainingSquad,
          playerCount: remainingSquad.length,
        };
        return updatedTeamRecord;
      }
      return t;
    });

    const nextSales = salesHistory.filter((l) => l.playerId !== targetPlayer.id);

    setPlayerPool(updatedPool);
    setTeams(updatedTeams);
    setCurrentPlayer((prev) => (prev && prev.id === targetPlayer.id ? revertedPlayer : prev));
    setSalesHistory(nextSales);
    setAuctionState((prev) =>
      prev && (prev.currentPlayerId === targetPlayer.id || currentPlayer?.id === targetPlayer.id)
        ? {
            ...prev,
            currentPlayerId: targetPlayer.id,
            currentBid: targetPlayer.basePrice || 100,
            highestBidderTeamId: null,
            bidHistory: [],
            status: 'idle',
            timerEndsAt: null,
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
    saveToPlayerVault(revertedPlayer);

    try {
      localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updatedPool));
      localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updatedTeams));
      localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(nextSales));
      localStorage.setItem('kapl_teams', JSON.stringify(updatedTeams));
    } catch {}

    broadcastAuctionEvent('auction_revert', {
      targetPlayerId: targetPlayer.id,
    });

    toast.info(`${targetPlayer.name} has been reset to Pending.`);

    try {
      const now = new Date().toISOString();
      const batch = writeBatch(firestore);

      if (updatedTeamRecord) {
        const ut = updatedTeamRecord as Team;
        batch.set(
          doc(firestore, 'teams', ut.id),
          stripUndefined({
            id: ut.id,
            tournament_id: ut.tournamentId || tournamentId,
            remaining_purse: ut.remainingPurse,
            players: ut.players || [],
            player_count: ut.playerCount,
            updated_at: now,
          }),
          { merge: true }
        );
      }

      batch.set(
        doc(firestore, 'players', targetPlayer.id),
        {
          auction_status: 'pending',
          team_id: null,
          sold_price: null,
          updated_at: now,
        },
        { merge: true }
      );

      const bidSnap = await getDocs(
        query(collection(firestore, 'auction_bids'), where('player_id', '==', targetPlayer.id))
      );
      bidSnap.docs.forEach((bDoc) => {
        if (!bDoc.data()?.tournament_id || bDoc.data()?.tournament_id === tournamentId) {
          batch.delete(bDoc.ref);
        }
      });

      if (auctionState?.currentPlayerId === targetPlayer.id || currentPlayer?.id === targetPlayer.id) {
        batch.set(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            current_player_id: targetPlayer.id,
            current_bid: targetPlayer.basePrice || 100,
            highest_bidder_team_id: null,
            bid_history: [],
            status: 'idle',
            timer_ends_at: null,
            updated_at: now,
          }),
          { merge: true }
        );
      }

      await batch.commit();
    } catch (err: any) {
      console.warn('Firestore persistence notice for revert player:', formatFirestoreError(err));
    }
  };

  // ADMIN ACTION: Start Accelerated Round (Re-auction all unsold players)
  const startAcceleratedUnsoldRound = async () => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can start the accelerated round.');
      return;
    }
    cancelAutoAdvance();
    const unsoldPlayers = playerPool.filter((p) => p.auctionStatus === 'unsold');
    if (unsoldPlayers.length === 0) {
      toast.info('No unsold players available to re-auction.');
      return;
    }

    const updatedPool = playerPool.map((p) =>
      p.auctionStatus === 'unsold'
        ? { ...p, auctionStatus: 'pending' as const, teamId: null, soldPrice: null }
        : p
    );
    const nextSales = salesHistory.filter((l) => l.status !== 'unsold');
    setPlayerPool(updatedPool);
    setSalesHistory(nextSales);
    unsoldPlayers.forEach((p) =>
      saveToPlayerVault({ ...p, auctionStatus: 'pending', teamId: null, soldPrice: null })
    );

    try {
      localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updatedPool));
      localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(nextSales));
    } catch {}

    spotlightPlayer({ ...unsoldPlayers[0], auctionStatus: 'pending', teamId: null, soldPrice: null });

    broadcastAuctionEvent('auction_unsold_round_start', {
      unsoldIds: unsoldPlayers.map((p) => p.id),
      firstPlayer: { ...unsoldPlayers[0], auctionStatus: 'pending', teamId: null, soldPrice: null },
    });

    toast.success(`⚡ Accelerated Round Started! ${unsoldPlayers.length} unsold players are back on the podium.`);

    try {
      const now = new Date().toISOString();
      for (let i = 0; i < unsoldPlayers.length; i += 450) {
        const batch = writeBatch(firestore);
        unsoldPlayers.slice(i, i + 450).forEach((p) => {
          batch.set(
            doc(firestore, 'players', p.id),
            { auction_status: 'pending', team_id: null, sold_price: null, updated_at: now },
            { merge: true }
          );
        });
        await batch.commit();
      }
    } catch (err: any) {
      console.warn('Firestore update for accelerated round:', formatFirestoreError(err));
    }
  };

  const removePlayerFromAuction = useCallback(async (playerId: string) => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can remove players from the auction.');
      return;
    }
    const remainingPool = playerPool.filter((p) => p.id !== playerId);
    const nextSpotlight =
      currentPlayer?.id === playerId
        ? remainingPool.find((p) => p.auctionStatus === 'pending') || remainingPool[0] || null
        : currentPlayer;

    // 1. Remove from local pool, stage, sales history & all local stores (including vault)
    setPlayerPool(remainingPool);
    setCurrentPlayer(nextSpotlight);
    const nextSales = salesHistory.filter((l) => l.playerId !== playerId);
    setSalesHistory(nextSales);
    removePlayerFromLocalStores(playerId, tournamentId);

    try {
      localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(remainingPool));
      localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify(nextSales));
      if (nextSpotlight) {
        localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, nextSpotlight.id);
      } else {
        localStorage.removeItem(`kapl_auction_active_player_${tournamentId}`);
      }
    } catch {}

    // 2. Refund team if drafted
    const affectedTeams: Team[] = [];
    const updatedTeams = teams.map((t) => {
      const hasPlayer = (t.players || []).some((p) => p.id === playerId);
      if (!hasPlayer) return t;
      const targetPlayer = (t.players || []).find((p) => p.id === playerId);
      const refund = targetPlayer?.soldPrice || 0;
      const filteredSquad = (t.players || []).filter((p) => p.id !== playerId);
      const nextTeam: Team = {
        ...t,
        players: filteredSquad,
        playerCount: filteredSquad.length,
        remainingPurse: (t.remainingPurse ?? DEFAULT_TEAM_INITIAL_PURSE) + refund,
      };
      affectedTeams.push(nextTeam);
      return nextTeam;
    });
    setTeams(updatedTeams);
    try {
      localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(updatedTeams));
      localStorage.setItem('kapl_teams', JSON.stringify(updatedTeams));
    } catch {}

    // 3. Broadcast event across tabs & Supabase
    broadcastAuctionEvent('auction_player_removed', { playerId, tournamentId });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('kapl_player_removed', { detail: { playerId, tournamentId } }));
      window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: updatedTeams }));
    }

    // 4. Delete from Firestore & sync affected teams/state
    try {
      const now = new Date().toISOString();
      const batch = writeBatch(firestore);

      const bidSnap = await getDocs(
        query(collection(firestore, 'auction_bids'), where('player_id', '==', playerId))
      );
      bidSnap.docs.forEach((bDoc) => batch.delete(bDoc.ref));

      batch.delete(doc(firestore, 'players', playerId));

      for (const ut of affectedTeams) {
        batch.set(
          doc(firestore, 'teams', ut.id),
          stripUndefined({
            id: ut.id,
            tournament_id: ut.tournamentId || tournamentId,
            remaining_purse: ut.remainingPurse,
            players: ut.players || [],
            player_count: ut.playerCount,
            updated_at: now,
          }),
          { merge: true }
        );
      }

      if (currentPlayer?.id === playerId || auctionState?.currentPlayerId === playerId) {
        batch.set(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            current_player_id: nextSpotlight?.id || null,
            current_bid: nextSpotlight?.soldPrice || nextSpotlight?.basePrice || 100,
            highest_bidder_team_id: nextSpotlight?.teamId || null,
            status: nextSpotlight?.auctionStatus === 'sold' ? 'sold' : nextSpotlight?.auctionStatus === 'unsold' ? 'unsold' : 'idle',
            timer_ends_at: null,
            updated_at: now,
          }),
          { merge: true }
        );
      }

      await batch.commit();
    } catch (e) {
      console.warn('Firestore player delete notice in auction:', formatFirestoreError(e));
    }
    toast.success('Player permanently deleted from auction');
  }, [tournamentId, playerPool, teams, currentPlayer, salesHistory, auctionState?.id, auctionState?.currentPlayerId, broadcastAuctionEvent, isAdmin, user?.id]);

  // ADD NEW PLAYER DIRECTLY TO AUCTION POOL & TOURNAMENTS
  const addPlayerToAuction = useCallback(async (playerInput: {
    name: string;
    role: PlayerRole;
    battingStyle?: string;
    bowlingStyle?: string;
    basePrice?: number;
    jerseyNumber?: number | null;
    mobileNumber?: string | null;
    photoUrl?: string | null;
    gender?: 'male' | 'female';
    age?: number | null;
    ageGroup?: AgeGroup;
    tournamentId?: string;
  }): Promise<{ success: boolean; player?: PlayerRecord; error?: string }> => {
    try {
      console.log('🟢 addPlayerToAuction called', { playerName: playerInput.name });
      if (!isAdmin) {
        const msg = 'Only administrators can add players to the auction.';
        toast.error(msg);
        return { success: false, error: msg };
      }
      const cleanName = playerInput.name.trim();
      if (!cleanName) {
        return { success: false, error: 'Player name is required' };
      }

      const targetTourn = playerInput.tournamentId || 'all';
      const generatedId = `p_c_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const basePrice = Number(playerInput.basePrice || 100);
      const now = new Date().toISOString();

      const dualTournaments = targetTourn === 'all'
        ? ['kapl-3-mens', 'kapl-3-womens']
        : [targetTourn];

      let createdForCurrent: PlayerRecord | null = null;

      for (const tId of dualTournaments) {
        const idForTourn = tId === 'kapl-3-womens' ? `${generatedId}_w` : generatedId;
        const resolvedGender = playerInput.gender || (tId === 'kapl-3-womens' ? 'female' : 'male');
        const resolvedAgeGroup = playerInput.ageGroup || inferAgeGroup(tId, resolvedGender);

        const playerRecord: PlayerRecord = {
          id: idForTourn,
          name: cleanName,
          role: playerInput.role || 'all_rounder',
          battingStyle: playerInput.battingStyle || 'Right-hand bat',
          bowlingStyle: playerInput.bowlingStyle || 'Right-arm medium',
          basePrice: basePrice,
          soldPrice: null,
          auctionStatus: 'pending',
          tournamentId: tId,
          jerseyNumber: playerInput.jerseyNumber ? Number(playerInput.jerseyNumber) : null,
          mobileNumber: playerInput.mobileNumber || null,
          photoUrl: playerInput.photoUrl || null,
          gender: resolvedGender,
          age: playerInput.age ?? null,
          ageGroup: resolvedAgeGroup,
          createdAt: now,
          updatedAt: now,
        };

        if (tId === tournamentId) {
          createdForCurrent = playerRecord;
        }

        try {
          await setDoc(
            doc(firestore, 'players', idForTourn),
            stripUndefined({
              id: idForTourn,
              name: cleanName,
              photo_url: playerInput.photoUrl || null,
              role: playerInput.role || 'all_rounder',
              batting_style: playerInput.battingStyle || null,
              bowling_style: playerInput.bowlingStyle || null,
              jersey_number: playerInput.jerseyNumber ? Number(playerInput.jerseyNumber) : null,
              mobile_number: playerInput.mobileNumber || null,
              tournament_id: tId,
              gender: resolvedGender,
              age: playerInput.age ?? null,
              age_group: resolvedAgeGroup,
              base_price: basePrice,
              auction_status: 'pending',
              created_at: now,
              updated_at: now,
            }),
            { merge: true }
          );
        } catch (dbErr: any) {
          const errMsg = formatFirestoreError(dbErr);
          console.error(`Failed to save player to Firestore (${idForTourn}):`, errMsg);
          throw new Error(errMsg);
        }
      }

      const masterGender = playerInput.gender || (targetTourn === 'kapl-3-womens' ? 'female' : 'male');
      const masterAgeGroup = playerInput.ageGroup || inferAgeGroup(targetTourn, masterGender);
      const masterRecord: PlayerRecord = {
        id: generatedId,
        name: cleanName,
        role: playerInput.role || 'all_rounder',
        battingStyle: playerInput.battingStyle || 'Right-hand bat',
        bowlingStyle: playerInput.bowlingStyle || 'Right-arm medium',
        basePrice: basePrice,
        soldPrice: null,
        auctionStatus: 'pending',
        tournamentId: targetTourn,
        jerseyNumber: playerInput.jerseyNumber ? Number(playerInput.jerseyNumber) : null,
        mobileNumber: playerInput.mobileNumber || null,
        photoUrl: playerInput.photoUrl || null,
        gender: masterGender,
        age: playerInput.age ?? null,
        ageGroup: masterAgeGroup,
        createdAt: now,
        updatedAt: now,
      };

      // 3. Save to unresettable registration vault
      saveToPlayerVault(masterRecord);

      // 4. Update in-memory state & localStorage only when the active tournament was included
      const activeCandidate = createdForCurrent || masterRecord;
      if (dualTournaments.includes(tournamentId)) {
        lastAddedPlayerIdRef.current = activeCandidate.id;

        setPlayerPool((prev) => {
          const exists = prev.some((p) => p.id === activeCandidate.id);
          const updated = exists
            ? prev.map((p) => p.id === activeCandidate.id ? { ...p, ...activeCandidate } : p)
            : [...prev, activeCandidate];
          try {
            localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });

        setCurrentPlayer((current) => {
          if (!current || current.auctionStatus === 'sold' || current.auctionStatus === 'unsold') {
            try {
              localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, activeCandidate.id);
            } catch {}
            return activeCandidate;
          }
          return current;
        });

        setSelectedCategory('all');
      }

      // 5. Sync to registered players list and auction across all tabs
      try {
        await syncPlayerToAuctionAndTournament(masterRecord);
      } catch (syncErr) {
        console.warn('Player local sync notice:', syncErr);
      }

      // 6. Broadcast across tabs
      try {
        broadcastAuctionEvent('auction_player_added', {
          player: activeCandidate,
          tournamentId: targetTourn,
        });
      } catch (bErr) {
        console.warn('Broadcast notice:', bErr);
      }

      setTimeout(() => {
        fetchData();
      }, 300);

      toast.success(`🏏 ${cleanName} added to Firebase and live auction!`);
      return { success: true, player: activeCandidate };
    } catch (err: any) {
      console.error('❌ Error adding player to auction:', err);
      return { success: false, error: formatFirestoreError(err) };
    }
  }, [tournamentId, broadcastAuctionEvent, isAdmin, fetchData]);

  // Derived active franchise lot for Team Auction phase
  const currentTeam = useMemo(() => {
    if (!teams.length) return null;
    if (auctionState?.currentTeamId) {
      const matched = teams.find((t) => t.id === auctionState.currentTeamId);
      if (matched) return matched;
    }
    return (
      teams.find((t) => t.teamAuctionStatus === 'pending') ||
      teams.find((t) => t.teamAuctionStatus === 'unsold') ||
      teams[0] ||
      null
    );
  }, [teams, auctionState?.currentTeamId]);

  const persistTeamsLocalAndEvent = useCallback(
    (nextTeams: Team[], broadcastEventName?: string, extraPayload?: Record<string, any>) => {
      setTeams(nextTeams);
      try {
        localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(nextTeams));
        localStorage.setItem('kapl_teams', JSON.stringify(nextTeams));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: nextTeams }));
        }
      } catch {}
      if (broadcastEventName) {
        broadcastAuctionEvent(broadcastEventName, extraPayload || {});
      }
    },
    [tournamentId, broadcastAuctionEvent],
  );

  const persistTeamAuctionStateDoc = useCallback(
    async (
      firestoreFields: Record<string, any>,
      localPatch: Partial<AuctionState>,
    ) => {
      const nowIso = new Date().toISOString();
      setAuctionState((prev) => ({
        ...(prev || createDefaultAuctionState(tournamentId)),
        ...localPatch,
        updatedAt: nowIso,
      }));
      try {
        await setDoc(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            ...firestoreFields,
            updated_at: nowIso,
          }),
          { merge: true },
        );
      } catch (err: any) {
        console.warn('Team auction state sync notice:', formatFirestoreError(err));
      }
    },
    [tournamentId, auctionState?.id],
  );

  const spotlightTeam = useCallback(
    async (team: Team, baseOverride?: number) => {
      if (!isAdmin) return;
      const base = Math.max(10, Number(baseOverride ?? auctionState?.teamBasePrice ?? DEFAULT_TEAM_BASE_PRICE));

      // Preserve any live raised bid or bidder on the previous active team before switching stage focus
      const prevTeam = currentTeam;
      if (
        prevTeam &&
        prevTeam.id !== team.id &&
        prevTeam.teamAuctionStatus !== 'sold' &&
        auctionState?.currentTeamId === prevTeam.id
      ) {
        const liveBidIncreased =
          typeof auctionState?.currentTeamBid === 'number' &&
          auctionState.currentTeamBid > (prevTeam.teamLastBid ?? base);
        const livePrevBidder = normalizeOptionalText(auctionState?.teamHighestBidderName) ?? null;
        const storedPrevBidder = normalizeOptionalText(prevTeam.teamHighestBidderName) ?? null;
        const bidderUpdated = livePrevBidder !== null && livePrevBidder !== storedPrevBidder;

        if (liveBidIncreased || bidderUpdated) {
          const savedPrevBid = liveBidIncreased
            ? Math.max(base, auctionState.currentTeamBid as number)
            : Math.max(base, Number(prevTeam.teamLastBid ?? base));
          const savedPrevBidder = livePrevBidder ?? storedPrevBidder;
          const updatedWithPrevBid = teams.map((t) =>
            t.id === prevTeam.id
              ? { ...t, teamLastBid: savedPrevBid, teamHighestBidderName: savedPrevBidder }
              : t,
          );
          persistTeamsLocalAndEvent(updatedWithPrevBid);
          setDoc(
            doc(firestore, 'teams', prevTeam.id),
            {
              team_last_bid: savedPrevBid,
              team_highest_bidder_name: savedPrevBidder,
              updated_at: new Date().toISOString(),
            },
            { merge: true },
          ).catch(() => {});
        }
      }

      const carriedFloor = Math.max(base, Number(team.teamLastBid ?? 0));
      const carriedBidder = normalizeOptionalText(team.teamHighestBidderName) ?? null;
      const nextStatus: AuctionState['teamBidStatus'] =
        team.teamAuctionStatus === 'sold'
          ? 'sold'
          : team.teamAuctionStatus === 'unsold'
            ? 'unsold'
            : carriedFloor > base
              ? 'bidding'
              : 'idle';
      const nextBid =
        team.teamAuctionStatus === 'sold'
          ? (team.teamSoldPrice ?? carriedFloor)
          : carriedFloor;
      const nextHighestBidder =
        team.teamAuctionStatus === 'sold'
          ? (normalizeOptionalText(team.ownerName) ?? carriedBidder)
          : carriedBidder;

      broadcastAuctionEvent('team_auction_spotlight', {
        teamId: team.id,
        currentBid: nextBid,
        teamBidStatus: nextStatus,
        highestBidderName: nextHighestBidder,
      });

      await persistTeamAuctionStateDoc(
        {
          auction_phase: 'team',
          team_base_price: base,
          current_team_id: team.id,
          current_team_bid: nextBid,
          team_bid_status: nextStatus,
          team_highest_bidder_name: nextHighestBidder,
        },
        {
          auctionPhase: 'team',
          teamBasePrice: base,
          currentTeamId: team.id,
          currentTeamBid: nextBid,
          teamBidStatus: nextStatus,
          teamHighestBidderName: nextHighestBidder,
        },
      );
      toast.info(`🏟️ On Stage: ${team.name}`);
    },
    [isAdmin, auctionState?.teamBasePrice, auctionState?.currentTeamId, auctionState?.currentTeamBid, auctionState?.teamHighestBidderName, currentTeam, teams, persistTeamsLocalAndEvent, broadcastAuctionEvent, persistTeamAuctionStateDoc],
  );

  const startTeamAuctionPhase = useCallback(
    async (customBasePrice?: number) => {
      if (!isAdmin) {
        toast.error('Unauthorized: Only administrators can start the Team Auction.');
        return;
      }
      cancelAutoAdvance();
      const base = Math.max(10, Math.round(Number(customBasePrice ?? auctionState?.teamBasePrice ?? DEFAULT_TEAM_BASE_PRICE)));
      const targetTeam =
        teams.find((t) => t.teamAuctionStatus === 'pending') ||
        teams.find((t) => t.teamAuctionStatus === 'unsold') ||
        currentTeam ||
        teams[0] ||
        null;
      const carriedFloor = Math.max(base, Number(targetTeam?.teamLastBid ?? 0));
      const nextBid =
        targetTeam?.teamAuctionStatus === 'sold'
          ? (targetTeam.teamSoldPrice ?? carriedFloor)
          : carriedFloor;
      const nextBidStatus: AuctionState['teamBidStatus'] =
        targetTeam?.teamAuctionStatus === 'sold'
          ? 'sold'
          : targetTeam?.teamAuctionStatus === 'unsold'
            ? 'unsold'
            : carriedFloor > base
              ? 'bidding'
              : 'idle';
      const nextHighestBidder =
        targetTeam?.teamAuctionStatus === 'sold'
          ? (normalizeOptionalText(targetTeam.ownerName) ?? normalizeOptionalText(targetTeam.teamHighestBidderName) ?? null)
          : (normalizeOptionalText(targetTeam?.teamHighestBidderName) ?? null);
      const roundNum = Math.max(1, Number(auctionState?.teamAuctionRound || 1));

      broadcastAuctionEvent('team_auction_phase_changed', {
        phase: 'team',
        teamBasePrice: base,
        currentTeamId: targetTeam?.id || null,
        currentTeamBid: nextBid,
        teamBidStatus: nextBidStatus,
        teamHighestBidderName: nextHighestBidder,
      });

      await persistTeamAuctionStateDoc(
        {
          auction_phase: 'team',
          team_base_price: base,
          team_auction_round: roundNum,
          current_team_id: targetTeam?.id || null,
          current_team_bid: nextBid,
          team_bid_status: nextBidStatus,
          team_highest_bidder_name: nextHighestBidder,
        },
        {
          auctionPhase: 'team',
          teamBasePrice: base,
          teamAuctionRound: roundNum,
          currentTeamId: targetTeam?.id || null,
          currentTeamBid: nextBid,
          teamBidStatus: nextBidStatus,
          teamHighestBidderName: nextHighestBidder,
        },
      );
      toast.success(`🏆 Team Auction Started (Round #${roundNum})!`);
    },
    [isAdmin, cancelAutoAdvance, auctionState?.teamBasePrice, auctionState?.teamAuctionRound, teams, currentTeam, broadcastAuctionEvent, persistTeamAuctionStateDoc],
  );

  const startPlayerAuctionPhase = useCallback(async () => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can start the Player Auction.');
      return;
    }
    const nextPendingPlayer =
      currentPlayer && currentPlayer.auctionStatus === 'pending'
        ? currentPlayer
        : playerPool.find((p) => p.auctionStatus === 'pending') || currentPlayer || playerPool[0] || null;

    broadcastAuctionEvent('team_auction_phase_changed', {
      phase: 'player',
    });

    const fields: Record<string, any> = { auction_phase: 'player' };
    const localPatch: Partial<AuctionState> = { auctionPhase: 'player' };

    if (nextPendingPlayer && nextPendingPlayer.id !== currentPlayer?.id) {
      setCurrentPlayer(nextPendingPlayer);
      fields.current_player_id = nextPendingPlayer.id;
      fields.current_bid = nextPendingPlayer.basePrice || 100;
      fields.highest_bidder_team_id = null;
      fields.status = 'idle';
      localPatch.currentPlayerId = nextPendingPlayer.id;
      localPatch.currentBid = nextPendingPlayer.basePrice || 100;
      localPatch.highestBidderTeamId = null;
      localPatch.status = 'idle';
      try {
        localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, nextPendingPlayer.id);
      } catch {}
    }

    await persistTeamAuctionStateDoc(fields, localPatch);
    toast.success('🏏 Switched to Live Player Auction!');
  }, [isAdmin, currentPlayer, playerPool, tournamentId, broadcastAuctionEvent, persistTeamAuctionStateDoc]);

  const nextTeamInRound = useCallback(
    async (direction: 'next' | 'prev' = 'next') => {
      if (!isAdmin || !teams.length) return;
      const pendingOrUnsold = teams.filter((t) => t.teamAuctionStatus === 'pending');
      const queue = pendingOrUnsold.length > 0 ? pendingOrUnsold : teams;
      const idx = queue.findIndex((t) => t.id === currentTeam?.id);
      const nextIdx =
        direction === 'next'
          ? (idx >= 0 && idx < queue.length - 1 ? idx + 1 : 0)
          : (idx > 0 ? idx - 1 : queue.length - 1);
      const target = queue[nextIdx] || teams[0];
      if (target) await spotlightTeam(target);
    },
    [isAdmin, teams, currentTeam?.id, spotlightTeam],
  );

  const syncTeamLiveBid = useCallback(
    async (bidAmount: number, expectedTeamId?: string, highestBidderName?: string | null) => {
      if (!isAdmin || !currentTeam) return;
      if (expectedTeamId && currentTeam.id !== expectedTeamId) return;
      if (currentTeam.teamAuctionStatus === 'sold') return;

      const base = Math.max(10, Number(auctionState?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE));
      const sanitizedAmount = Math.max(base, Math.round(Number(bidAmount) || base));
      const nextStatus: AuctionState['teamBidStatus'] = sanitizedAmount > base ? 'bidding' : 'idle';
      const reopenedFromUnsold = currentTeam.teamAuctionStatus === 'unsold' && sanitizedAmount > base;
      const resolvedBidder =
        highestBidderName !== undefined
          ? (normalizeOptionalText(highestBidderName) ?? null)
          : (normalizeOptionalText(
              auctionState?.currentTeamId === currentTeam.id
                ? auctionState?.teamHighestBidderName
                : undefined,
            ) ??
            normalizeOptionalText(currentTeam.teamHighestBidderName) ??
            null);

      const updatedTeams = teams.map((t) =>
        t.id === currentTeam.id
          ? {
              ...t,
              teamLastBid: sanitizedAmount,
              teamHighestBidderName: resolvedBidder,
              teamAuctionStatus: reopenedFromUnsold ? ('pending' as const) : t.teamAuctionStatus,
            }
          : t,
      );
      persistTeamsLocalAndEvent(updatedTeams, 'team_auction_bid_placed', {
        teamId: currentTeam.id,
        amount: sanitizedAmount,
        teamBidStatus: nextStatus,
        highestBidderName: resolvedBidder,
      });

      if (reopenedFromUnsold || highestBidderName !== undefined || sanitizedAmount > base) {
        setDoc(
          doc(firestore, 'teams', currentTeam.id),
          {
            ...(reopenedFromUnsold ? { team_auction_status: 'pending' } : {}),
            team_last_bid: sanitizedAmount,
            team_highest_bidder_name: resolvedBidder,
            updated_at: new Date().toISOString(),
          },
          { merge: true },
        ).catch(() => {});
      }

      await persistTeamAuctionStateDoc(
        {
          auction_phase: 'team',
          current_team_id: currentTeam.id,
          current_team_bid: sanitizedAmount,
          team_bid_status: nextStatus,
          team_highest_bidder_name: resolvedBidder,
        },
        {
          auctionPhase: 'team',
          currentTeamId: currentTeam.id,
          currentTeamBid: sanitizedAmount,
          teamBidStatus: nextStatus,
          teamHighestBidderName: resolvedBidder,
        },
      );
    },
    [isAdmin, currentTeam, teams, auctionState?.teamBasePrice, auctionState?.currentTeamId, auctionState?.teamHighestBidderName, persistTeamsLocalAndEvent, persistTeamAuctionStateDoc],
  );

  const updateTeamBasePrice = useCallback(
    async (newBasePrice: number) => {
      if (!isAdmin) return;
      const sanitizedBase = Math.max(10, Math.round(Number(newBasePrice) || DEFAULT_TEAM_BASE_PRICE));
      const carried = Number(currentTeam?.teamLastBid ?? 0);
      const shouldLiftBid =
        currentTeam &&
        currentTeam.teamAuctionStatus !== 'sold' &&
        auctionState?.teamBidStatus !== 'bidding';
      const nextBid = shouldLiftBid
        ? Math.max(sanitizedBase, carried)
        : Math.max(sanitizedBase, carried, Number(auctionState?.currentTeamBid || sanitizedBase));

      await persistTeamAuctionStateDoc(
        {
          team_base_price: sanitizedBase,
          current_team_bid: nextBid,
        },
        {
          teamBasePrice: sanitizedBase,
          currentTeamBid: nextBid,
        },
      );
      toast.info(`Team Base Price updated to ₹${sanitizedBase.toLocaleString('en-IN')}`);
    },
    [isAdmin, currentTeam, auctionState?.teamBidStatus, auctionState?.currentTeamBid, persistTeamAuctionStateDoc],
  );

  const adminDecideTeamSold = useCallback(
    async (teamId: string, ownerName: string, soldPrice: number) => {
      if (!isAdmin) {
        toast.error('Unauthorized: Only administrators can finalize Team sales.');
        return;
      }
      const cleanOwner = ownerName.trim();
      if (!cleanOwner) {
        toast.error('Please enter the winning Owner name');
        return;
      }
      const targetTeam = teams.find((t) => t.id === teamId) || currentTeam;
      if (!targetTeam) return;

      const base = Math.max(10, Number(auctionState?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE));
      if (!Number.isFinite(soldPrice) || soldPrice < base) {
        toast.error(`Winning bid must be at least Team Base Price (₹${base.toLocaleString('en-IN')}).`);
        return;
      }

      const currentRound = Math.max(1, Number(auctionState?.teamAuctionRound || 1));
      const nowIso = new Date().toISOString();

      const updatedTeams = teams.map((t) =>
        t.id === targetTeam.id
          ? {
              ...t,
              ownerName: cleanOwner,
              teamAuctionStatus: 'sold' as const,
              teamSoldPrice: soldPrice,
              teamLastBid: soldPrice,
              teamHighestBidderName: cleanOwner,
              teamAuctionRound: currentRound,
            }
          : t,
      );

      persistTeamsLocalAndEvent(updatedTeams, 'team_auction_sold', {
        teamId: targetTeam.id,
        ownerName: cleanOwner,
        soldPrice,
        round: currentRound,
      });

      lastCelebratedTeamSaleKeyRef.current = `${targetTeam.id}:${soldPrice}:${cleanOwner}`;
      playAuctionGavel();
      triggerQuickBurst();
      toast.success(`🎉 FRANCHISE SOLD! ${targetTeam.name} acquired by ${cleanOwner} for ₹${soldPrice.toLocaleString('en-IN')}!`);

      try {
        const batch = writeBatch(firestore);
        batch.set(
          doc(firestore, 'teams', targetTeam.id),
          stripUndefined({
            id: targetTeam.id,
            tournament_id: targetTeam.tournamentId || tournamentId,
            name: targetTeam.name,
            owner_name: cleanOwner,
            team_auction_status: 'sold',
            team_sold_price: soldPrice,
            team_last_bid: soldPrice,
            team_highest_bidder_name: cleanOwner,
            team_auction_round: currentRound,
            updated_at: nowIso,
          }),
          { merge: true },
        );
        batch.set(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            auction_phase: 'team',
            current_team_id: targetTeam.id,
            current_team_bid: soldPrice,
            team_bid_status: 'sold',
            team_highest_bidder_name: cleanOwner,
            updated_at: nowIso,
          }),
          { merge: true },
        );
        await batch.commit();
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          currentTeamId: targetTeam.id,
          currentTeamBid: soldPrice,
          teamBidStatus: 'sold',
          teamHighestBidderName: cleanOwner,
          updatedAt: nowIso,
        }));
      } catch (err: any) {
        console.warn('Firestore team sale persistence notice:', formatFirestoreError(err));
      }
    },
    [isAdmin, teams, currentTeam, auctionState?.teamBasePrice, auctionState?.teamAuctionRound, auctionState?.id, tournamentId, persistTeamsLocalAndEvent],
  );

  const adminDecideTeamUnsold = useCallback(
    async (teamId: string, currentBidOverride?: number, highestBidderName?: string | null) => {
      if (!isAdmin) {
        toast.error('Unauthorized: Only administrators can pass a team.');
        return;
      }
      const targetTeam = teams.find((t) => t.id === teamId) || currentTeam;
      if (!targetTeam) return;
      const base = Math.max(10, Number(auctionState?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE));
      const activeStageBid =
        auctionState?.currentTeamId === targetTeam.id ? auctionState?.currentTeamBid : undefined;
      const preservedBid = Math.max(
        base,
        Math.round(Number(currentBidOverride ?? activeStageBid ?? targetTeam.teamLastBid ?? base)),
      );
      const resolvedHighestBidder =
        highestBidderName !== undefined
          ? (normalizeOptionalText(highestBidderName) ?? null)
          : (normalizeOptionalText(
              auctionState?.currentTeamId === targetTeam.id
                ? auctionState?.teamHighestBidderName
                : undefined,
            ) ??
            normalizeOptionalText(targetTeam.teamHighestBidderName) ??
            null);
      const nowIso = new Date().toISOString();

      const updatedTeams = teams.map((t) =>
        t.id === targetTeam.id
          ? {
              ...t,
              ownerName: undefined,
              teamAuctionStatus: 'unsold' as const,
              teamSoldPrice: null,
              teamLastBid: preservedBid,
              teamHighestBidderName: resolvedHighestBidder,
            }
          : t,
      );

      persistTeamsLocalAndEvent(updatedTeams, 'team_auction_unsold', {
        teamId: targetTeam.id,
        preservedBid,
        highestBidderName: resolvedHighestBidder,
      });

      toast.warning(
        resolvedHighestBidder
          ? `⏭️ ${targetTeam.name} passed to Next Round (Highest Bidder: ${resolvedHighestBidder} @ ₹${preservedBid.toLocaleString('en-IN')}).`
          : `⏭️ ${targetTeam.name} passed to Next Round (Bid ₹${preservedBid.toLocaleString('en-IN')} preserved).`,
      );

      try {
        const batch = writeBatch(firestore);
        batch.set(
          doc(firestore, 'teams', targetTeam.id),
          {
            owner_name: null,
            team_auction_status: 'unsold',
            team_sold_price: null,
            team_last_bid: preservedBid,
            team_highest_bidder_name: resolvedHighestBidder,
            updated_at: nowIso,
          },
          { merge: true },
        );
        batch.set(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            auction_phase: 'team',
            current_team_id: targetTeam.id,
            current_team_bid: preservedBid,
            team_bid_status: 'unsold',
            team_highest_bidder_name: resolvedHighestBidder,
            updated_at: nowIso,
          }),
          { merge: true },
        );
        await batch.commit();
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          currentTeamId: targetTeam.id,
          currentTeamBid: preservedBid,
          teamBidStatus: 'unsold',
          teamHighestBidderName: resolvedHighestBidder,
          updatedAt: nowIso,
        }));
      } catch (err: any) {
        console.warn('Firestore team unsold notice:', formatFirestoreError(err));
      }
    },
    [isAdmin, teams, currentTeam, auctionState?.teamBasePrice, auctionState?.currentTeamId, auctionState?.currentTeamBid, auctionState?.teamHighestBidderName, auctionState?.id, tournamentId, persistTeamsLocalAndEvent],
  );

  const revertTeamAuctionStatus = useCallback(
    async (teamId: string) => {
      if (!isAdmin) return;
      const targetTeam = teams.find((t) => t.id === teamId);
      if (!targetTeam) return;
      const base = Math.max(10, Number(auctionState?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE));
      const nowIso = new Date().toISOString();

      const updatedTeams = teams.map((t) =>
        t.id === targetTeam.id
          ? {
              ...t,
              ownerName: undefined,
              teamAuctionStatus: 'pending' as const,
              teamSoldPrice: null,
              teamLastBid: null,
              teamHighestBidderName: null,
            }
          : t,
      );

      persistTeamsLocalAndEvent(updatedTeams, 'team_auction_revert', {
        teamId: targetTeam.id,
      });

      try {
        const batch = writeBatch(firestore);
        batch.set(
          doc(firestore, 'teams', targetTeam.id),
          {
            owner_name: null,
            owner_email: null,
            owner_emails: [],
            owner_user_id: null,
            team_auction_status: 'pending',
            team_sold_price: null,
            team_last_bid: null,
            team_highest_bidder_name: null,
            updated_at: nowIso,
          },
          { merge: true },
        );
        batch.set(
          doc(firestore, 'auction_state', tournamentId),
          stripUndefined({
            id: auctionState?.id || tournamentId,
            tournament_id: tournamentId,
            auction_phase: 'team',
            current_team_id: targetTeam.id,
            current_team_bid: base,
            team_bid_status: 'idle',
            team_highest_bidder_name: null,
            updated_at: nowIso,
          }),
          { merge: true },
        );
        await batch.commit();
        setAuctionState((prev) => ({
          ...(prev || createDefaultAuctionState(tournamentId)),
          auctionPhase: 'team',
          currentTeamId: targetTeam.id,
          currentTeamBid: base,
          teamBidStatus: 'idle',
          teamHighestBidderName: null,
          updatedAt: nowIso,
        }));
        toast.info(`↩️ ${targetTeam.name} ownership reverted for re-auction.`);
      } catch (err: any) {
        console.warn('Firestore team revert notice:', formatFirestoreError(err));
      }
    },
    [isAdmin, teams, auctionState?.teamBasePrice, auctionState?.id, tournamentId, persistTeamsLocalAndEvent],
  );

  const startNextTeamAuctionRound = useCallback(async () => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can start the next round.');
      return;
    }
    const unsoldTeams = teams.filter((t) => t.teamAuctionStatus === 'unsold');
    const pendingTeams = teams.filter((t) => t.teamAuctionStatus === 'pending');
    const eligible = unsoldTeams.length > 0 ? unsoldTeams : pendingTeams;

    if (eligible.length === 0) {
      toast.success('🏆 All teams already have assigned Owners! Ready to start Player Auction.');
      return;
    }

    const nextRound = Math.max(1, Number(auctionState?.teamAuctionRound || 1)) + 1;
    const base = Math.max(10, Number(auctionState?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE));
    const eligibleIds = new Set(eligible.map((t) => t.id));
    const firstTeam = eligible[0];
    const firstTeamBid = Math.max(base, Number(firstTeam.teamLastBid ?? 0));
    const firstTeamBidder = normalizeOptionalText(firstTeam.teamHighestBidderName) ?? null;
    const firstTeamBidStatus: AuctionState['teamBidStatus'] = firstTeamBid > base ? 'bidding' : 'idle';
    const nowIso = new Date().toISOString();

    const updatedTeams = teams.map((t) =>
      eligibleIds.has(t.id)
        ? {
            ...t,
            ownerName: undefined,
            teamAuctionStatus: 'pending' as const,
            teamSoldPrice: null,
            teamLastBid: t.teamLastBid ?? null,
            teamHighestBidderName: t.teamHighestBidderName ?? null,
            teamAuctionRound: nextRound,
          }
        : t,
    );

    persistTeamsLocalAndEvent(updatedTeams, 'team_auction_next_round', {
      round: nextRound,
      promotedTeamIds: Array.from(eligibleIds),
      firstTeamId: firstTeam.id,
      firstTeamBid,
      firstTeamBidStatus,
      firstTeamBidder,
    });

    try {
      const batch = writeBatch(firestore);
      for (const t of eligible) {
        batch.set(
          doc(firestore, 'teams', t.id),
          {
            owner_name: null,
            team_auction_status: 'pending',
            team_sold_price: null,
            team_highest_bidder_name: t.teamHighestBidderName ?? null,
            team_auction_round: nextRound,
            updated_at: nowIso,
          },
          { merge: true },
        );
      }
      batch.set(
        doc(firestore, 'auction_state', tournamentId),
        stripUndefined({
          id: auctionState?.id || tournamentId,
          tournament_id: tournamentId,
          auction_phase: 'team',
          team_auction_round: nextRound,
          current_team_id: firstTeam.id,
          current_team_bid: firstTeamBid,
          team_bid_status: firstTeamBidStatus,
          team_highest_bidder_name: firstTeamBidder,
          updated_at: nowIso,
        }),
        { merge: true },
      );
      await batch.commit();
      setAuctionState((prev) => ({
        ...(prev || createDefaultAuctionState(tournamentId)),
        auctionPhase: 'team',
        teamAuctionRound: nextRound,
        currentTeamId: firstTeam.id,
        currentTeamBid: firstTeamBid,
        teamBidStatus: firstTeamBidStatus,
        teamHighestBidderName: firstTeamBidder,
        updatedAt: nowIso,
      }));
      toast.success(`⚡ Team Auction Round #${nextRound} started with ${eligible.length} franchise(s)!`);
    } catch (err: any) {
      console.warn('Firestore next team round notice:', formatFirestoreError(err));
    }
  }, [isAdmin, teams, auctionState?.teamAuctionRound, auctionState?.teamBasePrice, auctionState?.id, tournamentId, persistTeamsLocalAndEvent]);

  const resetTeamAuction = useCallback(async () => {
    if (!isAdmin) {
      toast.error('Unauthorized: Only administrators can reset the Team Auction.');
      return;
    }
    const base = Math.max(10, Number(auctionState?.teamBasePrice || DEFAULT_TEAM_BASE_PRICE));
    const firstTeam = teams[0] || null;
    const nowIso = new Date().toISOString();

    const updatedTeams = teams.map((t) => ({
      ...t,
      ownerName: undefined,
      ownerEmail: null,
      ownerEmails: [],
      ownerUserId: null,
      teamAuctionStatus: 'pending' as const,
      teamSoldPrice: null,
      teamLastBid: null,
      teamHighestBidderName: null,
      teamAuctionRound: 1,
    }));

    persistTeamsLocalAndEvent(updatedTeams, 'team_auction_reset', {
      firstTeamId: firstTeam?.id || null,
    });

    try {
      const batch = writeBatch(firestore);
      for (const t of teams) {
        batch.set(
          doc(firestore, 'teams', t.id),
          {
            owner_name: null,
            owner_email: null,
            owner_emails: [],
            owner_user_id: null,
            team_auction_status: 'pending',
            team_sold_price: null,
            team_last_bid: null,
            team_highest_bidder_name: null,
            team_auction_round: 1,
            updated_at: nowIso,
          },
          { merge: true },
        );
      }
      batch.set(
        doc(firestore, 'auction_state', tournamentId),
        stripUndefined({
          id: auctionState?.id || tournamentId,
          tournament_id: tournamentId,
          team_auction_round: 1,
          current_team_id: firstTeam?.id || null,
          current_team_bid: base,
          team_bid_status: 'idle',
          team_highest_bidder_name: null,
          updated_at: nowIso,
        }),
        { merge: true },
      );
      await batch.commit();
      setAuctionState((prev) => ({
        ...(prev || createDefaultAuctionState(tournamentId)),
        teamAuctionRound: 1,
        currentTeamId: firstTeam?.id || null,
        currentTeamBid: base,
        teamBidStatus: 'idle',
        teamHighestBidderName: null,
        updatedAt: nowIso,
      }));
      toast.info('🔄 Team ownership bids reset to Round #1 (Marquee players & existing purses preserved).');
    } catch (err: any) {
      console.warn('Firestore reset team auction notice:', formatFirestoreError(err));
    }
  }, [isAdmin, teams, auctionState?.teamBasePrice, auctionState?.id, tournamentId, persistTeamsLocalAndEvent]);

  return {
    tournamentId,
    setTournamentId: setTournamentIdAndReset,
    auctionState,
    currentPlayer,
    setCurrentPlayer,
    currentTeam,
    playerPool,
    teams,
    isLoading,
    isAdmin,
    selectedCategory,
    setSelectedCategory,
    selectedAgeGroup,
    setSelectedAgeGroup,
    selectedAgeBracket,
    setSelectedAgeBracket,
    selectAgeBracketSection,
    spotlightPlayer,
    nextPlayer,
    syncLiveBid,
    placeBid,
    adminDecideSold,
    buyPlayerForTeam: adminDecideSold,
    adminDecideUnsold,
    revertPlayerStatus,
    addPlayerToAuction,
    removePlayerFromAuction,
    startAcceleratedUnsoldRound,
    startTeamAuctionPhase,
    startPlayerAuctionPhase,
    spotlightTeam,
    nextTeamInRound,
    syncTeamLiveBid,
    updateTeamBasePrice,
    adminDecideTeamSold,
    adminDecideTeamUnsold,
    revertTeamAuctionStatus,
    startNextTeamAuctionRound,
    resetTeamAuction,
    autoAdvanceCountdown,
    cancelAutoAdvance,
    isAutoAdvanceEnabled,
    setIsAutoAdvanceEnabled,
    salesHistory,
    initializeAuctionData: async () => {
      if (!isAdmin) {
        return { success: false, message: 'Unauthorized: Only administrators can reset the auction.' };
      }
      cancelAutoAdvance();
      const resetPlayers: PlayerRecord[] = playerPool.map((p) => ({
        ...p,
        auctionStatus: 'pending',
        teamId: null,
        soldPrice: null,
      }));
      const baseTeams = teams.length > 0 ? teams : (tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS);
      const freshTeams: Team[] = baseTeams.map((t) => {
        const purseCap = t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE;
        return {
          ...t,
          initialPurse: purseCap,
          remainingPurse: purseCap,
          players: [],
          playerCount: 0,
        };
      });
      const firstSpotlight = resetPlayers[0] || null;

      setPlayerPool(resetPlayers);
      setTeams(freshTeams);
      setCurrentPlayer(firstSpotlight);
      setSelectedCategory('all');
      setSelectedAgeBracket('all');
      setSalesHistory([]);
      setAuctionState((prev) => ({
        id: prev?.id || tournamentId,
        tournamentId,
        currentPlayerId: firstSpotlight?.id || null,
        currentBid: firstSpotlight?.basePrice || 100,
        highestBidderTeamId: null,
        bidHistory: [],
        status: 'idle',
        timerEndsAt: null,
        updatedAt: new Date().toISOString(),
      }));
      resetPlayers.forEach((p) => saveToPlayerVault(p));

      try {
        localStorage.removeItem(`kapl_auction_manually_reset_${tournamentId}`);
        localStorage.setItem(`kapl_auction_players_${tournamentId}`, JSON.stringify(resetPlayers));
        localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(freshTeams));
        if (firstSpotlight) {
          localStorage.setItem(`kapl_auction_active_player_${tournamentId}`, firstSpotlight.id);
        } else {
          localStorage.removeItem(`kapl_auction_active_player_${tournamentId}`);
        }
        localStorage.setItem(`kapl_auction_sales_${tournamentId}`, JSON.stringify([]));
        localStorage.setItem('kapl_teams', JSON.stringify(freshTeams));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: freshTeams }));
        }
      } catch {}

      broadcastAuctionEvent('auction_reset', {
        teams: freshTeams,
        players: resetPlayers,
        currentPlayer: firstSpotlight,
      });

      try {
        const now = new Date().toISOString();
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

        const bidsSnap = await getDocs(
          query(collection(firestore, 'auction_bids'), where('tournament_id', '==', tournamentId))
        );
        bidsSnap.docs.forEach((bDoc) => ops.push((b) => b.delete(bDoc.ref)));

        resetPlayers.forEach((p) => {
          ops.push((b) =>
            b.set(
              doc(firestore, 'players', p.id),
              { auction_status: 'pending', team_id: null, sold_price: null, updated_at: now },
              { merge: true }
            )
          );
        });

        freshTeams.forEach((t) => {
          ops.push((b) =>
            b.set(
              doc(firestore, 'teams', t.id),
              stripUndefined({
                id: t.id,
                tournament_id: tournamentId,
                initial_purse: t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE,
                remaining_purse: t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE,
                players: [],
                player_count: 0,
                updated_at: now,
              }),
              { merge: true }
            )
          );
        });

        ops.push((b) =>
          b.set(
            doc(firestore, 'auction_state', tournamentId),
            stripUndefined({
              id: auctionState?.id || tournamentId,
              tournament_id: tournamentId,
              current_player_id: firstSpotlight?.id || null,
              current_bid: firstSpotlight?.basePrice || 100,
              highest_bidder_team_id: null,
              bid_history: [],
              status: 'idle',
              timer_ends_at: null,
              updated_at: now,
            }),
            { merge: true }
          )
        );

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(firestore);
          ops.slice(i, i + 450).forEach((applyOp) => applyOp(batch));
          await batch.commit();
        }
      } catch (err: any) {
        console.warn('Firestore reset background notice:', formatFirestoreError(err));
      }

      return {
        success: true,
        count: resetPlayers.length,
        message:
          resetPlayers.length > 0
            ? `Auction reset! All ${resetPlayers.length} players set to Pending and all franchise purses restored to full initial purse.`
            : 'All franchise purses restored.',
      };
    },
    clearAllPlayers: async () => {
      if (!isAdmin) {
        return { success: false, message: 'Unauthorized: Only administrators can clear players from the auction.' };
      }
      cancelAutoAdvance();
      const baseTeams = teams.length > 0 ? teams : (tournamentId === 'kapl-3-womens' ? DEFAULT_WOMENS_TEAMS : DEFAULT_TEAMS);
      const freshTeams: Team[] = baseTeams.map((t) => {
        const purseCap = t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE;
        return {
          ...t,
          initialPurse: purseCap,
          remainingPurse: purseCap,
          players: [],
          playerCount: 0,
        };
      });

      clearLocalPlayersForTournament(tournamentId);
      setPlayerPool([]);
      setCurrentPlayer(null);
      setTeams(freshTeams);
      setSelectedCategory('all');
      setSelectedAgeBracket('all');
      setSalesHistory([]);

      try {
        localStorage.setItem(`kapl_auction_teams_${tournamentId}`, JSON.stringify(freshTeams));
        localStorage.setItem('kapl_teams', JSON.stringify(freshTeams));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('kapl-teams-updated', { detail: freshTeams }));
        }
      } catch {}

      broadcastAuctionEvent('auction_cleared', { teams: freshTeams });

      try {
        const now = new Date().toISOString();
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

        const bidsSnap = await getDocs(
          query(collection(firestore, 'auction_bids'), where('tournament_id', '==', tournamentId))
        );
        bidsSnap.docs.forEach((bDoc) => ops.push((b) => b.delete(bDoc.ref)));

        const playersSnap = await getDocs(
          query(collection(firestore, 'players'), where('tournament_id', 'in', [tournamentId, 'all']))
        );
        playersSnap.docs.forEach((pDoc) => ops.push((b) => b.delete(pDoc.ref)));

        freshTeams.forEach((t) => {
          ops.push((b) =>
            b.set(
              doc(firestore, 'teams', t.id),
              stripUndefined({
                id: t.id,
                tournament_id: tournamentId,
                initial_purse: t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE,
                remaining_purse: t.initialPurse || DEFAULT_TEAM_INITIAL_PURSE,
                players: [],
                player_count: 0,
                updated_at: now,
              }),
              { merge: true }
            )
          );
        });

        ops.push((b) =>
          b.set(
            doc(firestore, 'auction_state', tournamentId),
            stripUndefined({
              id: auctionState?.id || tournamentId,
              tournament_id: tournamentId,
              current_player_id: null,
              current_bid: 100,
              highest_bidder_team_id: null,
              bid_history: [],
              status: 'idle',
              timer_ends_at: null,
              updated_at: now,
            }),
            { merge: true }
          )
        );

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(firestore);
          ops.slice(i, i + 450).forEach((applyOp) => applyOp(batch));
          await batch.commit();
        }
      } catch (err: any) {
        console.warn('Firestore clear players background notice:', formatFirestoreError(err));
      }

      return {
        success: true,
        message: 'All players cleared from the auction pool and franchise purses restored.',
      };
    },
    refreshData: fetchData,
  };
}
