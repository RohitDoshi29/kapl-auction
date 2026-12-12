import { useState, useMemo } from 'react';
import { AgeBracket, AgeGroup, AgeSectionFilter, PlayerRecord, Team, PlayerRole } from '@/lib/cricketTypes';
import {
  AGE_BRACKET_SECTIONS,
  comparePlayersByAge,
  formatAgeBracket,
  formatAgeGroup,
  formatPlayerExperience,
  formatPlayerRole,
  formatMoney,
  getPlayerStatusLabel,
  inferAgeGroup,
  resolvePlayerAgeBracket,
} from '@/lib/utils';
import { AUCTION_CATEGORIES } from '@/hooks/useAuction';
import { AgeSectionSelector } from '@/components/auction/AgeSectionSelector';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { CheckCircle2, XCircle, Search, Filter, Sparkles, Gavel, User, Eye, Radio, Shield } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { TeamBadge } from '@/components/cricket/TeamBadge';
import { PlayerHighlights } from '@/components/auction/PlayerHighlights';

interface CategoryPlayerGridProps {
  players: PlayerRecord[];
  teams: Team[];
  selectedCategory: PlayerRole | 'all';
  selectedAgeGroup?: AgeGroup | 'all';
  selectedAgeBracket?: AgeSectionFilter;
  selectedPlayerId?: string;
  isAdmin?: boolean;
  onSelectCategory: (role: PlayerRole | 'all') => void;
  onSelectAgeGroup?: (ageGroup: AgeGroup | 'all') => void;
  onSelectAgeBracket?: (bracket: AgeSectionFilter) => void;
  onSelectPlayer?: (player: PlayerRecord) => void;
}

export function CategoryPlayerGrid({
  players = [],
  teams = [],
  selectedCategory,
  selectedAgeGroup: propSelectedAgeGroup,
  selectedAgeBracket: propSelectedAgeBracket,
  selectedPlayerId,
  isAdmin = false,
  onSelectCategory,
  onSelectAgeGroup,
  onSelectAgeBracket,
  onSelectPlayer,
}: CategoryPlayerGridProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'sold' | 'unsold'>('all');
  const [localAgeGroupFilter, setLocalAgeGroupFilter] = useState<AgeGroup | 'all'>('all');
  const [localAgeBracketFilter, setLocalAgeBracketFilter] = useState<AgeSectionFilter>('all');
  const ageGroupFilter = propSelectedAgeGroup !== undefined ? propSelectedAgeGroup : localAgeGroupFilter;
  const setAgeGroupFilter = (ag: AgeGroup | 'all') => {
    setLocalAgeGroupFilter(ag);
    onSelectAgeGroup?.(ag);
  };
  const ageBracketFilter =
    propSelectedAgeBracket !== undefined ? propSelectedAgeBracket : localAgeBracketFilter;
  const setAgeBracketFilter = (bracket: AgeSectionFilter) => {
    setLocalAgeBracketFilter(bracket);
    onSelectAgeBracket?.(bracket);
  };
  const [previewPlayer, setPreviewPlayer] = useState<PlayerRecord | null>(null);

  const roleScopedPlayers = useMemo(() => {
    if (selectedCategory === 'all') return players || [];
    return (players || []).filter((p) => p.role === selectedCategory);
  }, [players, selectedCategory]);

  // Filter players by selected category, status, age section, ageGroup, and search query, sorted age-wise
  const filteredPlayers = useMemo(() => {
    return (players || [])
      .filter((p) => {
        // Category filter
        if (selectedCategory !== 'all' && p.role !== selectedCategory) {
          return false;
        }
        // Age section (9-13 / 13-18 / 18+) filter
        if (ageBracketFilter !== 'all' && resolvePlayerAgeBracket(p) !== ageBracketFilter) {
          return false;
        }
        // Age group filter
        if (ageGroupFilter !== 'all') {
          const playerAgeGroup = inferAgeGroup(p.tournamentId, p.gender, p.ageGroup);
          if (playerAgeGroup !== ageGroupFilter) return false;
        }
        // Status filter
        if (statusFilter !== 'all' && p.auctionStatus !== statusFilter) {
          return false;
        }
        // Search query
        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase().trim();
          const matchesName = (p.name || '').toLowerCase().includes(query);
          const matchesJersey = p.jerseyNumber?.toString().includes(query);
          const matchesRole = (p.role || '').toLowerCase().includes(query);
          const assignedTeam = (teams || []).find((t) => t.id === p.teamId);
          const matchesTeam = (assignedTeam?.name || '').toLowerCase().includes(query);
          if (!matchesName && !matchesJersey && !matchesRole && !matchesTeam) {
            return false;
          }
        }
        return true;
      })
      .sort(comparePlayersByAge);
  }, [players, selectedCategory, ageBracketFilter, ageGroupFilter, statusFilter, searchQuery, teams]);

  const groupedBySection = useMemo(() => {
    const groups: Record<AgeBracket, PlayerRecord[]> = {
      '9-13': [],
      '13-18': [],
      '18+': [],
    };
    for (const player of filteredPlayers) {
      groups[resolvePlayerAgeBracket(player)].push(player);
    }
    return groups;
  }, [filteredPlayers]);

  const sectionsToDisplay =
    ageBracketFilter === 'all'
      ? AGE_BRACKET_SECTIONS
      : AGE_BRACKET_SECTIONS.filter((section) => section.id === ageBracketFilter);

  const activeCategoryInfo = (AUCTION_CATEGORIES || []).find((c) => c.id === selectedCategory) || AUCTION_CATEGORIES[0];

  const handlePlayerCardClick = (player: PlayerRecord) => {
    if (isAdmin && onSelectPlayer) {
      onSelectPlayer(player);
    } else {
      setPreviewPlayer(player);
    }
  };

  const previewAssignedTeam = previewPlayer
    ? (teams || []).find((t) => t.id === previewPlayer.teamId)
    : null;

  return (
    <div className="space-y-4">
      {/* Category Selection Cards (All 80, Batters 25, Bowlers 25, All-Rounders 20, Keepers 10) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {AUCTION_CATEGORIES.map((cat) => {
          const catPlayers = cat.id === 'all' ? (players || []) : (players || []).filter((p) => p.role === cat.id);
          const soldCount = catPlayers.filter((p) => p.auctionStatus === 'sold').length;
          const isSelected = selectedCategory === cat.id;

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={`p-3 rounded-2xl border text-left transition-all relative overflow-hidden flex flex-col justify-between touch-manipulation min-h-[84px] ${
                cat.id === 'all' ? 'col-span-2 sm:col-span-1' : ''
              } ${
                isSelected
                  ? 'border-amber-400 bg-amber-500/15 ring-2 ring-amber-400/50 shadow-md shadow-amber-500/15'
                  : 'border-white/10 bg-card/85 backdrop-blur-md hover:bg-white/[0.06] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-2xl">{cat.icon}</span>
                <Badge
                  variant={isSelected ? 'default' : 'secondary'}
                  className={`text-[10px] font-bold ${
                    isSelected ? 'bg-amber-500 text-slate-950 font-black' : 'bg-white/10 text-muted-foreground'
                  }`}
                >
                  {soldCount}/{catPlayers.length} Sold
                </Badge>
              </div>
              <div>
                <h4 className="text-sm font-black text-foreground">{cat.label}</h4>
                <p className="text-[11px] text-muted-foreground truncate">{cat.description}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Players Container with Filter & Search Controls */}
      <Card className="border border-white/10 bg-card/85 backdrop-blur-xl shadow-xl rounded-3xl overflow-hidden">
        <CardHeader className="p-4 md:p-5 border-b border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <CardTitle className="text-base md:text-lg font-black flex items-center gap-2">
              <span className="text-xl">{activeCategoryInfo.icon}</span>
              <span>{activeCategoryInfo.label} Pool</span>
              <Badge variant="outline" className="text-xs font-mono border-amber-500/30 text-amber-400 font-bold">
                {filteredPlayers.length} / {players.length} Players
              </Badge>
            </CardTitle>
          </div>

          {/* Search Bar & Status Chips */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
            <div className="relative w-full sm:flex-1 sm:max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search player by name or jersey #..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 min-h-[44px] sm:min-h-0 sm:h-9 text-xs bg-white/[0.04] border-white/10 rounded-xl"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {(['all', 'pending', 'sold', 'unsold'] as const).map((st) => {
                const count = (selectedCategory === 'all'
                  ? players
                  : players.filter((p) => p.role === selectedCategory)
                ).filter((p) => (st === 'all' ? true : p.auctionStatus === st)).length;

                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 sm:px-3 py-1.5 min-h-[40px] sm:min-h-[36px] rounded-xl text-xs font-bold transition-all capitalize whitespace-nowrap touch-manipulation ${
                      statusFilter === st
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'
                    }`}
                  >
                    {st} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Age Section (9-13, 13-18, 18+) & Group Filter Pills */}
          <div className="space-y-2 pt-1">
            <AgeSectionSelector
              players={roleScopedPlayers}
              selectedBracket={ageBracketFilter}
              onSelectBracket={setAgeBracketFilter}
              showSoldProgress
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-muted-foreground mr-1">Group:</span>
              {(['all', 'mens', 'womens', 'boys', 'girls'] as const).map((ag) => (
                <button
                  key={ag}
                  type="button"
                  onClick={() => setAgeGroupFilter(ag)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all touch-manipulation ${
                    ageGroupFilter === ag
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-white/[0.03] text-muted-foreground hover:text-foreground border border-transparent'
                  }`}
                >
                  {ag === 'all' ? 'All Groups' : formatAgeGroup(ag)}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 md:p-5 space-y-6">
          {filteredPlayers.length === 0 && ageBracketFilter !== 'all' ? (
            <div className="py-12 text-center text-muted-foreground text-xs space-y-2">
              <div className="w-12 h-12 mx-auto rounded-full bg-white/[0.04] flex items-center justify-center">
                <User className="w-6 h-6 opacity-40" />
              </div>
              <p className="font-semibold text-sm text-foreground">No players in {formatAgeBracket(ageBracketFilter)} match the current filters.</p>
              <p className="text-xs text-muted-foreground">Try switching age sections, status filters, or clearing search.</p>
            </div>
          ) : (
            sectionsToDisplay.map((section) => {
              const sectionPlayers = groupedBySection[section.id];
              const sectionSoldCount = sectionPlayers.filter((p) => p.auctionStatus === 'sold').length;
              const isUnfiltered = statusFilter === 'all' && !searchQuery.trim() && ageGroupFilter === 'all';
              if (sectionPlayers.length === 0 && !isUnfiltered && ageBracketFilter === 'all') {
                return null;
              }

              return (
                <section key={section.id} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-white/[0.04] border border-white/10">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge className="bg-amber-500 text-slate-950 text-[11px] font-black px-2.5 py-0.5 shrink-0">
                        {section.label}
                      </Badge>
                      <span className="text-xs font-bold text-muted-foreground truncate">
                        {section.description}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-mono">
                      <Badge variant="outline" className="border-white/15 text-foreground font-bold">
                        {sectionPlayers.length} {sectionPlayers.length === 1 ? 'Player' : 'Players'}
                      </Badge>
                      {sectionPlayers.length > 0 && (
                        <Badge variant="outline" className="border-emerald-500/35 text-emerald-300 bg-emerald-500/10 font-bold">
                          {sectionSoldCount}/{sectionPlayers.length} Sold
                        </Badge>
                      )}
                    </div>
                  </div>

                  {sectionPlayers.length === 0 ? (
                    <div className="py-5 px-4 rounded-2xl border border-dashed border-white/10 text-center text-xs text-muted-foreground">
                      No players listed in {section.label} for this filter.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {sectionPlayers.map((player) => {
                        const isSelected = player.id === selectedPlayerId;
                        const assignedTeam = (teams || []).find((t) => t.id === player.teamId);
                        const isSold = player.auctionStatus === 'sold';
                        const isUnsold = player.auctionStatus === 'unsold';

                        return (
                          <div
                            key={player.id}
                            onClick={() => handlePlayerCardClick(player)}
                            title={isAdmin ? 'Click to spotlight candidate on live stage' : 'Click to view player profile'}
                            className={`cursor-pointer p-3 rounded-2xl border flex items-center justify-between gap-3 transition-all duration-200 ${
                              isSelected
                                ? 'border-amber-400 bg-amber-500/15 ring-2 ring-amber-400/50 shadow-lg shadow-amber-500/15 scale-[1.01]'
                                : isSold
                                ? 'border-emerald-500/30 bg-emerald-500/5 hover:border-emerald-500/50'
                                : isUnsold
                                ? 'border-destructive/30 bg-destructive/5 opacity-80 hover:opacity-100'
                                : 'border-white/[0.08] bg-white/[0.02] hover:border-amber-400/50 hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar className="w-11 h-11 border border-white/10 shrink-0 shadow-xs">
                                <AvatarImage src={player.photoUrl || undefined} alt={player.name} loading="lazy" className="object-cover" />
                                <AvatarFallback className="bg-amber-500/10 text-amber-400 text-xs font-black">
                                  {(player.name || 'P').slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>

                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-sm text-foreground truncate">
                                    {player.name}
                                  </span>
                                  {player.isMarquee && (
                                    <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-black px-1.5 py-0">
                                      ⭐ MARQUEE
                                    </Badge>
                                  )}
                                  {player.jerseyNumber && (
                                    <span className="text-[10px] text-muted-foreground font-mono">
                                      #{player.jerseyNumber}
                                    </span>
                                  )}
                                </div>

                                <span className="text-[11px] text-muted-foreground block truncate capitalize">
                                  {player.age ? `Age ${player.age} • ` : ''}
                                  {formatPlayerRole(player.role)} • {formatAgeGroup(inferAgeGroup(player.tournamentId, player.gender, player.ageGroup))} • {formatMoney(player.basePrice)}
                                </span>

                                <span className="text-[10px] text-muted-foreground/90 block truncate">
                                  {getPlayerStatusLabel(player.playerStatus, player.experience)}
                                  {formatPlayerExperience(player.experience) ? ` (${formatPlayerExperience(player.experience)})` : ''}
                                  {player.previousTeam ? ` • Prev: ${player.previousTeam}` : ''}
                                </span>

                                {isSold && assignedTeam && (
                                  <span className="text-[11px] text-emerald-400 font-bold block truncate">
                                    ✓ {assignedTeam.name} ({formatMoney(player.soldPrice || player.basePrice)})
                                  </span>
                                )}
                                {isUnsold && (
                                  <span className="text-[11px] text-destructive font-semibold block">
                                    ✗ Unsold
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="shrink-0 flex items-center gap-1">
                              {isSold ? (
                                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                              ) : isUnsold ? (
                                <XCircle className="w-5 h-5 text-destructive" />
                              ) : isSelected ? (
                                <Badge className="bg-amber-500 text-slate-950 text-[10px] font-black tracking-wider animate-pulse">
                                  LIVE
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] text-muted-foreground border-white/15">
                                  PENDING
                                </Badge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* SPECTATOR PLAYER DETAILS PREVIEW MODAL */}
      <Dialog open={!!previewPlayer} onOpenChange={(open) => !open && setPreviewPlayer(null)}>
        <DialogContent className="sm:max-w-md bg-card/95 border-white/10 backdrop-blur-xl">
          <DialogHeader className="space-y-3">
            <div className="flex items-center justify-between">
              <Badge variant="outline" className="border-amber-500/30 text-amber-400 text-xs">
                Candidate Profile
              </Badge>
              {previewPlayer?.id === selectedPlayerId && (
                <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-black gap-1">
                  <Radio className="w-3 h-3 animate-pulse" /> Live on Stage
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-3.5 pt-1">
              <Avatar className="w-16 h-16 border-2 border-amber-400/50 shadow-md">
                <AvatarImage src={previewPlayer?.photoUrl || undefined} alt={previewPlayer?.name} className="object-cover" />
                <AvatarFallback className="bg-amber-500/20 text-amber-300 font-black text-xl">
                  {(previewPlayer?.name || 'P').slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-xl font-black text-foreground flex items-center gap-2">
                  <span>{previewPlayer?.name}</span>
                  {previewPlayer?.jerseyNumber && (
                    <span className="text-xs font-mono text-muted-foreground">
                      #{previewPlayer.jerseyNumber}
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-amber-400 font-bold capitalize mt-0.5">
                  {formatPlayerRole(previewPlayer?.role || 'all_rounder')} • {previewPlayer?.age ? `Age ${previewPlayer.age} yrs • ` : ''}{previewPlayer ? formatAgeBracket(resolvePlayerAgeBracket(previewPlayer)) : ''} • {formatAgeGroup(inferAgeGroup(previewPlayer?.tournamentId, previewPlayer?.gender, previewPlayer?.ageGroup))}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {previewPlayer && (
            <div className="space-y-3.5 py-2 text-xs">
              <div className="grid grid-cols-2 gap-2 bg-white/[0.03] p-3 rounded-2xl border border-white/5">
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                    Batting Style
                  </span>
                  <span className="font-semibold text-foreground">
                    🏏 {previewPlayer.battingStyle || 'Right-hand bat'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                    Bowling Style
                  </span>
                  <span className="font-semibold text-foreground">
                    ⚡ {previewPlayer.bowlingStyle || 'Right-arm medium'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                    Player Status
                  </span>
                  <span className="font-semibold text-foreground">
                    {getPlayerStatusLabel(previewPlayer.playerStatus, previewPlayer.experience)}
                    {formatPlayerExperience(previewPlayer.experience) ? ` (${formatPlayerExperience(previewPlayer.experience)})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                    Previous Team
                  </span>
                  <span className="font-semibold text-amber-300">
                    {previewPlayer.previousTeam || '—'}
                  </span>
                </div>
              </div>

              <PlayerHighlights player={previewPlayer} />

              <div className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.03] border border-white/5">
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                    Base Auction Value
                  </span>
                  <span className="font-mono font-black text-amber-400 text-base">
                    {formatMoney(previewPlayer.basePrice)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                    Auction Status
                  </span>
                  <span className="font-bold capitalize text-foreground">
                    {previewPlayer.auctionStatus === 'sold' ? (
                      <span className="text-emerald-400 font-black">Sold</span>
                    ) : previewPlayer.auctionStatus === 'unsold' ? (
                      <span className="text-destructive font-bold">Unsold</span>
                    ) : (
                      <span className="text-amber-400 font-bold">Pending Auction</span>
                    )}
                  </span>
                </div>
              </div>

              {previewPlayer.auctionStatus === 'sold' && previewAssignedTeam && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <TeamBadge team={previewAssignedTeam} size="sm" showName={false} />
                    <div>
                      <span className="text-[10px] text-emerald-300 uppercase font-bold block">
                        Winning Franchise
                      </span>
                      <span className="font-black text-sm text-foreground">
                        {previewAssignedTeam.name}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-emerald-300 uppercase font-bold block">
                      Draft Price
                    </span>
                    <span className="font-mono font-black text-emerald-400 text-sm">
                      {formatMoney(previewPlayer.soldPrice || previewPlayer.basePrice)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="pt-2 sm:justify-between flex-row">
            <span className="text-[11px] text-muted-foreground flex items-center gap-1.5 self-center">
              <Eye className="w-3.5 h-3.5 text-amber-400" /> Spectator Read-Only View
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPreviewPlayer(null)}
              className="text-xs font-bold"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
