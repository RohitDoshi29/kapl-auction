import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { PlayerRecord, Team } from "@/lib/cricketTypes";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPlayerRole(role?: string | null): string {
  return String(role || 'all_rounder').replace(/_/g, ' ');
}

export function formatMoney(val?: number | null): string {
  const num = Number(val);
  return `₹${(Number.isFinite(num) ? num : 0).toLocaleString('en-IN')}`;
}

export function getTournamentPlayerId(
  rawId: string | null | undefined,
  tournamentId: string,
  fallbackName?: string | null,
): string {
  const baseId = String(rawId || fallbackName || '').trim();
  if (!baseId) return '';
  return tournamentId === 'kapl-3-womens'
    ? (baseId.endsWith('_w') ? baseId : `${baseId}_w`)
    : baseId.replace(/_w$/, '');
}

export function inferAgeGroup(
  tournamentId?: string | null,
  gender?: string | null,
  explicitAgeGroup?: string | null,
): 'mens' | 'womens' | 'boys' | 'girls' {
  if (
    explicitAgeGroup === 'mens' ||
    explicitAgeGroup === 'womens' ||
    explicitAgeGroup === 'boys' ||
    explicitAgeGroup === 'girls'
  ) {
    return explicitAgeGroup;
  }
  if (tournamentId === 'kapl-3-womens' || gender === 'female') {
    return 'womens';
  }
  return 'mens';
}

export function formatAgeGroup(ageGroup?: string | null): string {
  switch (ageGroup) {
    case 'mens':
      return "Men's";
    case 'womens':
      return "Women's";
    case 'boys':
      return 'Boys';
    case 'girls':
      return 'Girls';
    default:
      return "Men's";
  }
}

export function getPlayerStatusLabel(
  playerStatus?: string | null,
  experience?: string | null,
): 'New Player' | 'Old Player' {
  if (playerStatus === 'Old Player' || playerStatus === 'New Player') {
    return playerStatus;
  }
  if (experience === 'season_1' || experience === 'season_2' || experience === 'veteran') {
    return 'Old Player';
  }
  return 'New Player';
}

export function formatPlayerExperience(experience?: string | null): string | null {
  switch (experience) {
    case 'veteran':
      return 'Season 1 & 2';
    case 'season_2':
      return 'Season 2';
    case 'season_1':
      return 'Season 1';
    default:
      return null;
  }
}

/**
 * Normalize optional profile text fields, stripping empty placeholders like '-' or 'N/A'.
 */
export function normalizeOptionalText(val: unknown): string | undefined {
  const cleaned = String(val ?? '').trim();
  if (!cleaned || cleaned === '-' || cleaned.toLowerCase() === 'n/a') {
    return undefined;
  }
  return cleaned;
}

/**
 * Collapse multi-line player notes/achievements into clean bullet-separated prose for compact cards.
 */
export function formatMultilineInline(val: unknown): string | undefined {
  const normalized = normalizeOptionalText(val);
  if (!normalized) return undefined;
  return normalized
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' • ');
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailAddress(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

/**
 * Parse comma-, semicolon-, or whitespace-separated owner emails into deduplicated lowercase addresses.
 */
export function parseOwnerEmails(input: unknown): string[] {
  const rawList = Array.isArray(input)
    ? input.flatMap((item) => String(item ?? '').split(/[\s,;]+/))
    : String(input ?? '').split(/[\s,;]+/);

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawList) {
    const clean = raw.trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

/**
 * Collect all normalized owner emails from either legacy `owner_email` or multi-email `owner_emails` fields.
 */
export function resolveTeamOwnerEmails(
  team?: {
    ownerEmails?: string[] | null;
    owner_emails?: string[] | null;
    ownerEmail?: string | null;
    owner_email?: string | null;
  } | null,
): string[] {
  if (!team) return [];
  return parseOwnerEmails([
    ...(Array.isArray(team.ownerEmails) ? team.ownerEmails : []),
    ...(Array.isArray(team.owner_emails) ? team.owner_emails : []),
    team.ownerEmail || '',
    team.owner_email || '',
  ]);
}

/**
 * Check whether an email belongs to any assigned owner/co-owner on a team.
 */
export function isEmailTeamOwner(
  team: Parameters<typeof resolveTeamOwnerEmails>[0],
  email?: string | null,
): boolean {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  return resolveTeamOwnerEmails(team).includes(cleanEmail);
}

/**
 * Strip `undefined` fields recursively so Firestore never rejects writes.
 */
export function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const cleaned: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      cleaned[k] = v.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item) && !(item instanceof Date)
          ? stripUndefined(item)
          : item
      );
    } else if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      cleaned[k] = stripUndefined(v);
    } else {
      cleaned[k] = v;
    }
  }
  return cleaned as T;
}

/**
 * Resolve a franchise team's assigned Marquee Player from the live player pool or team roster fallback.
 */
export function resolveTeamMarqueePlayer(
  team?: Team | null,
  playerPool: PlayerRecord[] = [],
): PlayerRecord | null {
  if (!team) return null;

  if (team.marqueePlayerId) {
    const byId = playerPool.find((p) => p.id === team.marqueePlayerId);
    if (byId) return byId;
  }

  const flagged = playerPool.find(
    (p) => p.teamId === team.id && (p.isMarquee || (team.captainPlayerId && p.id === team.captainPlayerId)),
  );
  if (flagged) return flagged;

  const soldInTeam = playerPool.find((p) => p.teamId === team.id && p.auctionStatus === 'sold');
  if (soldInTeam) return soldInTeam;

  const squadMarquee = (team.players || []).find((p) => p.isMarquee) || (team.players || [])[0];
  if (squadMarquee) {
    return {
      id: squadMarquee.id,
      tournamentId: team.tournamentId || 'kapl-3-mens',
      teamId: team.id,
      name: squadMarquee.name,
      role: squadMarquee.role || 'all_rounder',
      battingStyle: squadMarquee.battingStyle,
      bowlingStyle: squadMarquee.bowlingStyle,
      photoUrl: squadMarquee.photo || null,
      basePrice: squadMarquee.basePrice || 100,
      soldPrice: squadMarquee.soldPrice ?? 1000,
      auctionStatus: squadMarquee.auctionStatus || 'sold',
      isMarquee: true,
    };
  }

  if (team.marqueePlayerName) {
    return {
      id: team.marqueePlayerId || `${team.id}_marquee`,
      tournamentId: team.tournamentId || 'kapl-3-mens',
      teamId: team.id,
      name: team.marqueePlayerName,
      role: 'all_rounder',
      photoUrl: null,
      basePrice: 100,
      soldPrice: 1000,
      auctionStatus: 'sold',
      isMarquee: true,
    };
  }

  return null;
}
