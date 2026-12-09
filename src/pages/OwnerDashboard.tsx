import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useTournament } from '@/contexts/TournamentContext';
import { useAuction } from '@/hooks/useAuction';
import { firestore } from '@/integrations/firebase/client';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { Header } from '@/components/cricket/Header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DEFAULT_TEAM_INITIAL_PURSE } from '@/lib/cricketTypes';
import { Users, Wallet, Target, TrendingUp, Crown, BarChart3, Activity, Zap, PieChart, Radio, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { isEmailTeamOwner } from '@/lib/utils';
import { SinglePlayerAuctionStage } from '@/components/auction/SinglePlayerAuctionStage';
import { TeamAuctionStage } from '@/components/auction/TeamAuctionStage';
import { CategoryPlayerGrid } from '@/components/auction/CategoryPlayerGrid';
import { OwnerAnalyticsHub } from '@/components/owner/OwnerAnalyticsHub';

interface TeamData {
  id: string;
  name: string;
  logo?: string | null;
  group?: string;
  initialPurse?: number;
  initial_purse?: number;
  remainingPurse?: number;
  remaining_purse?: number;
  ownerName?: string;
  owner_name?: string;
  ownerEmail?: string | null;
  owner_email?: string | null;
  ownerEmails?: string[];
  owner_emails?: string[];
  players: any[];
}

interface TeamStats {
  teamId: string;
  teamName: string;
  ownerName: string;
  totalPlayers: number;
  soldPlayers: number;
  totalSpent: number;
  remainingPurse: number;
  initialPurse: number;
}

export default function OwnerDashboard() {
  const { isOwner, user, profile, isAdmin } = useAuth();
  const { activeTournamentId } = useTournament();
  const navigate = useNavigate();
  const {
    currentPlayer,
    currentTeam,
    teams: auctionTeams,
    salesHistory,
    playerPool,
    selectedCategory,
    setSelectedCategory,
    auctionState,
  } = useAuction(activeTournamentId || 'kapl-3-mens');

  const [myTeam, setMyTeam] = useState<TeamData | null>(null);
  const [otherTeams, setOtherTeams] = useState<TeamStats[]>([]);
  const [availableTeams, setAvailableTeams] = useState<any[]>([]);
  const [selectedAdminTeamId, setSelectedAdminTeamId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<string>('analytics');
  const [isLoading, setIsLoading] = useState(true);
  const [myStats, setMyStats] = useState({
    totalPlayers: 0,
    batters: 0,
    bowlers: 0,
    allRounders: 0,
    wicketKeepers: 0,
    totalValue: 0,
    soldPlayers: 0,
  });

  useEffect(() => {
    if (!isOwner && !isAdmin) {
      navigate('/');
      toast.error('Only franchise owners or administrators can access this page');
    } else {
      fetchDashboardData();
    }
  }, [isOwner, isAdmin, activeTournamentId, user, playerPool, selectedAdminTeamId]);

  const fetchDashboardData = async () => {
    if (!activeTournamentId || !user?.email) return;

    try {
      setIsLoading(true);
      const cleanEmail = user.email.toLowerCase().trim();

      // Fetch all teams from Firebase
      const teamsRef = collection(firestore, 'teams');
      const teamsQuery = query(teamsRef, where('tournament_id', '==', activeTournamentId));
      const teamsSnapshot = await getDocs(teamsQuery);
      const allTeamsData: any[] = teamsSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as any);

      setAvailableTeams(allTeamsData);

      // Fetch all tournament players once from Firebase (replaces per-team Supabase queries)
      let firestorePlayers: any[] = [];
      try {
        const playersSnapshot = await getDocs(
          query(collection(firestore, 'players'), where('tournament_id', '==', activeTournamentId))
        );
        firestorePlayers = playersSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as any);
      } catch (pErr) {
        console.warn('Firestore players lookup notice in OwnerDashboard:', pErr);
      }

      let myTeamData: any =
        allTeamsData.find(
          (t) => isEmailTeamOwner(t, cleanEmail) || t.owner_user_id === user.id
        ) || null;

      // If Admin visits without a designated team, inspect the selected or first franchise
      if (!myTeamData && isAdmin && allTeamsData.length > 0) {
        myTeamData = allTeamsData.find((t) => t.id === selectedAdminTeamId) || allTeamsData[0];
      }

      if (myTeamData) {
        const myPlayersData = firestorePlayers.filter((p) => p.team_id === myTeamData.id);

        // Merge in-memory sold players from playerPool
        const poolSold = (playerPool || []).filter(
          (p) => p.teamId === myTeamData.id && p.auctionStatus === 'sold'
        );
        const combined = [...myPlayersData];
        poolSold.forEach((p) => {
          if (!combined.some((cp) => cp.id === p.id)) {
            combined.push({
              id: p.id,
              name: p.name,
              photo_url: p.photoUrl || null,
              role: p.role,
              batting_style: p.battingStyle || null,
              bowling_style: p.bowlingStyle || null,
              tournament_id: p.tournamentId || activeTournamentId,
              team_id: myTeamData.id,
              jersey_number: p.jerseyNumber || null,
              base_price: p.basePrice || 100,
              sold_price: p.soldPrice || p.basePrice || 100,
              auction_status: 'sold',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            } as any);
          }
        });

        const teamWithPlayers: TeamData = {
          ...myTeamData,
          id: myTeamData.id,
          name: myTeamData.name || 'Franchise',
          players: combined,
        };

        setMyTeam(teamWithPlayers);
        calculateMyStats(teamWithPlayers);
      }

      if (allTeamsData.length > 0) {
        const allTeamsStats: TeamStats[] = allTeamsData.map((team) => {
          const fbPlayers = firestorePlayers.filter((p) => p.team_id === team.id);
          const poolPlayers = (playerPool || []).filter(
            (p) => p.teamId === team.id && p.auctionStatus === 'sold'
          );
          const mergedList = [...fbPlayers];
          poolPlayers.forEach((pp) => {
            if (!mergedList.some((fp) => fp.id === pp.id)) {
              mergedList.push(pp);
            }
          });

          const totalSpent = mergedList.reduce(
            (sum, p: any) => sum + Number(p.sold_price || p.soldPrice || p.base_price || p.basePrice || 0),
            0
          );
          const soldPlayers = mergedList.filter(
            (p: any) => p.auction_status === 'sold' || p.auctionStatus === 'sold'
          ).length;
          const initialPurse = Number(team.initial_purse || team.initialPurse || DEFAULT_TEAM_INITIAL_PURSE);

          return {
            teamId: team.id,
            teamName: team.name || 'Team',
            ownerName: team.owner_name || team.ownerName || 'TBD',
            totalPlayers: mergedList.length,
            soldPlayers,
            totalSpent,
            remainingPurse: initialPurse - totalSpent,
            initialPurse,
          };
        });

        const otherTeamsStats = allTeamsStats
          .filter((t) => !myTeamData || t.teamId !== myTeamData.id)
          .sort((a, b) => b.totalSpent - a.totalSpent);

        setOtherTeams(otherTeamsStats);
      }
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
      toast.error('Failed to load dashboard data');
    } finally {
      setIsLoading(false);
    }
  };

  const calculateMyStats = (teamData: TeamData) => {
    const players = teamData.players || [];
    const stats = {
      totalPlayers: players.length,
      batters: players.filter((p) => p.role === 'batter').length,
      bowlers: players.filter((p) => p.role === 'bowler').length,
      allRounders: players.filter((p) => p.role === 'all_rounder').length,
      wicketKeepers: players.filter((p) => p.role === 'wicket_keeper').length,
      totalValue: players.reduce((sum, p) => sum + (p.sold_price || p.soldPrice || p.base_price || p.basePrice || 0), 0),
      soldPlayers: players.filter((p) => p.auction_status === 'sold' || p.auctionStatus === 'sold').length,
    };
    setMyStats(stats);
  };

  if (!isOwner && !isAdmin) {
    return null;
  }

  const myTeamInitialPurse = myTeam
    ? (myTeam.initialPurse || myTeam.initial_purse || DEFAULT_TEAM_INITIAL_PURSE)
    : DEFAULT_TEAM_INITIAL_PURSE;
  const myTeamRemainingPurse = Math.max(0, myTeamInitialPurse - myStats.totalValue);

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <main className="container mx-auto px-4 py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border border-white/[0.08] bg-card/85 backdrop-blur-xl rounded-2xl p-5 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500/20 to-yellow-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Crown className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black text-foreground">Owner Command Center</h1>
                {myTeam && <Badge className="bg-amber-500 text-slate-950 font-black">{myTeam.name}</Badge>}
                {isAdmin && <Badge variant="outline" className="text-amber-400 border-amber-500/40 text-[10px]">Admin View</Badge>}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Track live auction broadcast, inspect your franchise squad analytics, and monitor competitor purse limits
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Admin Franchise Inspector Selector */}
            {isAdmin && availableTeams.length > 0 && (
              <div className="flex items-center gap-1.5 bg-white/[0.04] border border-white/10 rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] text-muted-foreground font-semibold">Inspect Team:</span>
                <select
                  value={myTeam?.id || ''}
                  onChange={(e) => setSelectedAdminTeamId(e.target.value)}
                  className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
                >
                  {availableTeams.map((t) => (
                    <option key={t.id} value={t.id} className="bg-slate-900 text-foreground">
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Quick Wallet Pill / Analytics Shortcut */}
            {myTeam && (
              <button
                type="button"
                onClick={() => setActiveTab('analytics')}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 font-mono text-xs font-bold transition-all cursor-pointer"
                title="Open Spider & Slider Graphs Analytics"
              >
                <Wallet className="w-4 h-4 text-amber-400" />
                <span>Wallet: ₹{myTeamRemainingPurse.toLocaleString()}</span>
                <span className="text-muted-foreground">• Squad: {myStats.totalPlayers}/10</span>
                <BarChart3 className="w-3.5 h-3.5 text-amber-400 ml-1" />
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-12 text-muted-foreground">Loading franchise dashboard...</div>
        ) : !myTeam ? (
          <Card className="border-amber-500/20 bg-amber-500/5">
            <CardContent className="pt-8 text-center space-y-3">
              <p className="text-muted-foreground">No franchise team is currently assigned to {user?.email}.</p>
              <p className="text-xs text-muted-foreground">Please request the tournament admin to assign an owner email to your franchise in Admin Settings.</p>
            </CardContent>
          </Card>
        ) : (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-6">
            <TabsList className="flex w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-w-3xl sm:grid sm:grid-cols-5 h-auto p-1.5 bg-card/80 backdrop-blur-md border border-white/10 rounded-2xl gap-1">
              <TabsTrigger value="analytics" className="shrink-0 rounded-xl py-2.5 font-bold text-xs gap-1.5 data-[state=active]:bg-amber-500 data-[state=active]:text-slate-950 touch-manipulation">
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Analytics</span>
              </TabsTrigger>
              <TabsTrigger value="spotlight" className="shrink-0 rounded-xl py-2.5 font-bold text-xs gap-1.5 data-[state=active]:bg-amber-500 data-[state=active]:text-slate-950 touch-manipulation">
                <Radio className="w-3.5 h-3.5" />
                <span>Live Stage</span>
              </TabsTrigger>
              <TabsTrigger value="players" className="shrink-0 rounded-xl py-2.5 font-bold text-xs gap-1.5 data-[state=active]:bg-amber-500 data-[state=active]:text-slate-950 touch-manipulation">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Player Pool</span>
              </TabsTrigger>
              <TabsTrigger value="my-team" className="shrink-0 rounded-xl py-2.5 font-bold text-xs gap-1.5 data-[state=active]:bg-amber-500 data-[state=active]:text-slate-950 touch-manipulation">
                <Crown className="w-3.5 h-3.5" />
                <span>My Squad ({myStats.totalPlayers})</span>
              </TabsTrigger>
              <TabsTrigger value="competition" className="shrink-0 rounded-xl py-2.5 font-bold text-xs gap-1.5 data-[state=active]:bg-amber-500 data-[state=active]:text-slate-950 touch-manipulation">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Competitors</span>
              </TabsTrigger>
            </TabsList>

            {/* 0. ANALYTICS & SPIDER GRAPHS TAB */}
            <TabsContent value="analytics" className="space-y-6">
              <OwnerAnalyticsHub
                myTeam={myTeam}
                otherTeams={otherTeams}
                playerPool={playerPool}
              />
            </TabsContent>

            {/* 1. SPOTLIGHT / LIVE AUCTION STAGE TAB (Read-only live broadcast for Franchise Owner) */}
            <TabsContent value="spotlight" className="space-y-6">
              {auctionState?.auctionPhase === 'team' ? (
                <TeamAuctionStage
                  teams={auctionTeams}
                  playerPool={playerPool}
                  currentTeam={currentTeam}
                  tournamentId={activeTournamentId}
                  isAdmin={false}
                  teamBasePrice={auctionState?.teamBasePrice}
                  teamAuctionRound={auctionState?.teamAuctionRound}
                  currentTeamBid={auctionState?.currentTeamBid}
                  teamBidStatus={auctionState?.teamBidStatus}
                  activeStateTeamId={auctionState?.currentTeamId}
                  salesHistory={salesHistory}
                />
              ) : currentPlayer ? (
                <SinglePlayerAuctionStage
                  player={currentPlayer}
                  playerPool={playerPool}
                  teams={auctionTeams}
                  isAdmin={false}
                  tournamentId={activeTournamentId}
                  currentBid={auctionState?.currentBid}
                  activeStatePlayerId={auctionState?.currentPlayerId}
                  auctionStatus={auctionState?.status}
                  highestBidderTeamId={auctionState?.highestBidderTeamId}
                  salesHistory={salesHistory}
                />
              ) : (
                <Card className="border border-white/10 p-8 text-center bg-card/60 rounded-3xl shadow-xl">
                  <CardContent className="space-y-3">
                    <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
                      <Radio className="w-8 h-8 animate-pulse" />
                    </div>
                    <p className="font-bold text-lg text-foreground">Waiting for Auction Spotlight</p>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                      No candidate is currently on the stage. Switch to the Player Pool tab to browse registered candidates and view their details.
                    </p>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            {/* 2. PLAYERS / CATEGORIES POOL TAB */}
            <TabsContent value="players" className="space-y-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border border-white/10 bg-card/85 p-4 rounded-2xl">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-500/20 flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-purple-400" />
                  </div>
                  <div>
                    <h3 className="font-black text-lg text-foreground">Auction Player Pool</h3>
                    <p className="text-xs text-muted-foreground">
                      {isAdmin
                        ? 'Browse all registered players, filter by role, and click any player to spotlight'
                        : 'Browse all registered candidates, filter by role, and click any player to inspect profile'}
                    </p>
                  </div>
                </div>
                <Badge className="bg-blue-500/20 text-blue-300 font-mono text-xs px-2.5 py-1">
                  {playerPool?.length || 0} Registered Candidates
                </Badge>
              </div>

              <CategoryPlayerGrid
                players={playerPool}
                teams={auctionTeams}
                selectedCategory={selectedCategory}
                selectedPlayerId={currentPlayer?.id}
                isAdmin={false}
                onSelectCategory={setSelectedCategory}
                onSelectPlayer={undefined}
              />
            </TabsContent>

            {/* 3. MY TEAM FRANCHISE SQUAD TAB */}
            <TabsContent value="my-team" className="space-y-6">
              {/* My Team Header Card */}
              <Card className="border-amber-500/20 bg-gradient-to-br from-amber-500/10 to-transparent">
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-2xl font-black">{myTeam.name}</CardTitle>
                      <CardDescription>Your Official KAPL 3.0 Franchise Squad</CardDescription>
                    </div>
                    {myTeam.group && (
                      <Badge className="bg-amber-500 text-black font-bold">Group {myTeam.group}</Badge>
                    )}
                  </div>
                </CardHeader>
              </Card>

              {/* My Team Stats */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-400" />
                      Squad Size
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{myStats.totalPlayers} / 10</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {10 - myStats.totalPlayers} Open Draft Slots Left
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-amber-400" />
                      Total Spent
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">₹{myStats.totalValue.toLocaleString()}</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Average: ₹{Math.round(myStats.totalValue / Math.max(myStats.totalPlayers, 1))}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                      <Target className="w-4 h-4 text-blue-400" />
                      Remaining Purse
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold text-emerald-400">
                      ₹{myTeamRemainingPurse.toLocaleString()}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      of ₹{myTeamInitialPurse.toLocaleString()} total budget
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-green-400" />
                      Budget Utilization
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">
                      {Math.round((myStats.totalValue / myTeamInitialPurse) * 100)}%
                    </div>
                    <div className="w-full bg-white/10 rounded-full h-2 mt-3">
                      <div
                        className="bg-amber-500 h-2 rounded-full transition-all"
                        style={{
                          width: `${Math.min((myStats.totalValue / myTeamInitialPurse) * 100, 100)}%`,
                        }}
                      />
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Player Composition Breakdown */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">🏏 Batters</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-blue-400">{myStats.batters}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">⚡ Bowlers</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-emerald-400">{myStats.bowlers}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">👑 All-Rounders</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-purple-400">{myStats.allRounders}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">🧤 Wicket Keepers</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-yellow-400">{myStats.wicketKeepers}</div>
                  </CardContent>
                </Card>
              </div>

              {/* Acquired Players Table */}
              <Card>
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <CardTitle>Drafted Roster ({myTeam.players.length})</CardTitle>
                      <CardDescription>Players acquired by your franchise</CardDescription>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveTab('analytics')}
                      className="border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-bold text-xs gap-1.5 self-start sm:self-auto"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
                      Spider &amp; Slider Graphs
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {myTeam.players.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground space-y-2">
                      <p className="font-semibold text-foreground">No players drafted yet</p>
                      <p className="text-xs">Watch the live auction broadcast on the Live Stage tab as candidates are auctioned by the administrator.</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-white/10">
                            <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Player</th>
                            <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Role</th>
                            <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Base Price</th>
                            <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Sold Price</th>
                            <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {myTeam.players.map((player) => (
                            <tr key={player.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                              <td className="py-3 px-4 font-medium">{player.name}</td>
                              <td className="py-3 px-4">
                                <Badge variant="outline" className="capitalize">
                                  {player.role?.replace('_', ' ')}
                                </Badge>
                              </td>
                              <td className="py-3 px-4">₹{(player.basePrice || player.base_price || 100).toLocaleString()}</td>
                              <td className="py-3 px-4 font-mono font-bold text-amber-400">
                                {player.soldPrice || player.sold_price ? `₹${(player.soldPrice || player.sold_price).toLocaleString()}` : '-'}
                              </td>
                              <td className="py-3 px-4">
                                <Badge className="bg-green-500/20 text-green-300 font-bold">
                                  SOLD
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 4. COMPETITORS ANALYSIS TAB */}
            <TabsContent value="competition" className="space-y-6">
              <Card>
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <BarChart3 className="w-5 h-5 text-blue-400" />
                        Franchise Spending &amp; Competitor Intelligence
                      </CardTitle>
                      <CardDescription>Real-time squad count and remaining purse across all rival teams</CardDescription>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveTab('analytics')}
                      className="border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 font-bold text-xs gap-1.5 self-start sm:self-auto"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-blue-400" />
                      View Purchasing Power Bars
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-white/10">
                          <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Franchise</th>
                          <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Owner</th>
                          <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Squad</th>
                          <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Total Spent</th>
                          <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Remaining Purse</th>
                          <th className="text-left py-3 px-4 font-semibold text-muted-foreground">Spending %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {otherTeams.map((team) => {
                          const spendingPercent = Math.round(
                            (team.totalSpent / team.initialPurse) * 100
                          );
                          return (
                            <tr key={team.teamId} className="border-b border-white/5 hover:bg-white/[0.02]">
                              <td className="py-3 px-4 font-medium">{team.teamName}</td>
                              <td className="py-3 px-4 text-muted-foreground">{team.ownerName}</td>
                              <td className="py-3 px-4">
                                {team.soldPlayers}/{team.totalPlayers || 10}
                              </td>
                              <td className="py-3 px-4 font-semibold">
                                ₹{team.totalSpent.toLocaleString()}
                              </td>
                              <td className="py-3 px-4 text-emerald-400 font-mono font-bold">
                                ₹{team.remainingPurse.toLocaleString()}
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-amber-400">
                                    {spendingPercent}%
                                  </span>
                                  <div className="w-16 bg-white/10 rounded-full h-2">
                                    <div
                                      className="bg-amber-500 h-2 rounded-full"
                                      style={{ width: `${Math.min(spendingPercent, 100)}%` }}
                                    />
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
}
