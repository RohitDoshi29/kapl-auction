import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { auth, firestore } from '@/integrations/firebase/client';
import {
  User as FirebaseUser,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updatePassword as firebaseUpdatePassword,
  updateProfile as firebaseUpdateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AgeGroup, PlayerRecord, PlayerRole } from '@/lib/cricketTypes';
import {
  getTournamentPlayerId,
  inferAgeGroup,
  isEmailTeamOwner,
  resolveTeamOwnerEmails,
  stripUndefined,
} from '@/lib/utils';
import { saveToPlayerVault } from '@/lib/exportRegistrations';

export interface AuthUser {
  id: string;
  uid: string;
  email: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  user_metadata?: Record<string, any>;
}

export interface AuthSession {
  user: AuthUser;
  access_token?: string;
}

const SUPER_ADMIN_EMAIL = 'rohit.doshi2007@gmail.com';
const ELEVATED_ROLES = ['co_admin', 'owner', 'primary_scorer', 'secondary_scorer', 'captain'] as const;

/**
 * Validates both Firebase Auth UIDs (alphanumeric 6-128 chars) and legacy UUID strings.
 */
export const isValidUuid = (id?: string | null): boolean =>
  Boolean(id && /^[a-zA-Z0-9_-]{6,128}$/.test(id.trim()));

export const isValidUserId = isValidUuid;

function toAuthUser(fbUser: FirebaseUser): AuthUser {
  return {
    id: fbUser.uid,
    uid: fbUser.uid,
    email: fbUser.email,
    displayName: fbUser.displayName,
    photoURL: fbUser.photoURL,
    user_metadata: {
      name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Player',
      full_name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Player',
      avatar_url: fbUser.photoURL || '',
      picture: fbUser.photoURL || '',
    },
  };
}

function mapFirebaseAuthError(err: unknown, fallbackMessage: string): Error {
  const code = (err as { code?: string })?.code || '';
  const rawMessage = (err as { message?: string })?.message || fallbackMessage;

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return new Error('Invalid login credentials. Please check your email and password.');
  }
  if (code === 'auth/email-already-in-use') {
    return new Error('This email is already registered. Please sign in instead.');
  }
  if (code === 'auth/weak-password') {
    return new Error('Password is too weak. Please choose at least 8 characters.');
  }
  if (code === 'auth/too-many-requests') {
    return new Error('Too many failed attempts. Please wait a moment and try again.');
  }
  if (code === 'auth/requires-recent-login') {
    return new Error('Please sign out and sign back in before changing your password.');
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error('Google sign-in popup was closed before completing sign-in.');
  }
  return new Error(rawMessage);
}

function resolveHighestRole(roles: Array<string | undefined | null>): UserRole {
  const priority: UserRole[] = [
    'admin',
    'co_admin',
    'primary_scorer',
    'secondary_scorer',
    'owner',
    'captain',
    'player',
    'user',
  ];
  for (const candidate of priority) {
    if (candidate && roles.includes(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function syncPlayerToAuctionAndTournament(playerRecord: PlayerRecord) {
  try {
    const targetTournaments =
      !playerRecord.tournamentId || playerRecord.tournamentId === 'all'
        ? ['kapl-3-mens', 'kapl-3-womens']
        : [playerRecord.tournamentId];
    localStorage.removeItem('kapl_all_players_cleared');
    targetTournaments.forEach((tId) => localStorage.removeItem(`kapl_everything_reset_${tId}`));

    // 0. Save permanently to registration vault
    saveToPlayerVault(playerRecord);

    // 1. Update master kapl_registered_players
    const regRaw = localStorage.getItem('kapl_registered_players');
    const regList: PlayerRecord[] = regRaw ? JSON.parse(regRaw) : [];
    const regIdx = regList.findIndex(
      (p) => p.id === playerRecord.id || (p.userId && playerRecord.userId && p.userId === playerRecord.userId)
    );
    if (regIdx >= 0) {
      regList[regIdx] = { ...regList[regIdx], ...playerRecord };
    } else {
      regList.push(playerRecord);
    }
    localStorage.setItem('kapl_registered_players', JSON.stringify(regList));

    // 2. Update auction pool for the target league(s) while preserving existing auction outcomes
    for (const tId of targetTournaments) {
      const auctionRaw = localStorage.getItem(`kapl_auction_players_${tId}`);
      let auctionList: PlayerRecord[] = [];
      if (auctionRaw) {
        try {
          const parsed = JSON.parse(auctionRaw);
          if (Array.isArray(parsed)) {
            auctionList = parsed.filter((p: any) => p && !/^[ab][1-4]-/.test(p.id));
          }
        } catch {
          // Ignore malformed local cache
        }
      }
      const tournRecordId = getTournamentPlayerId(playerRecord.id, tId, playerRecord.name);
      const tournRecord: PlayerRecord = {
        ...playerRecord,
        id: tournRecordId || playerRecord.id,
        tournamentId: tId,
        ageGroup: playerRecord.ageGroup || inferAgeGroup(tId, playerRecord.gender),
      };
      const aucIdx = auctionList.findIndex(
        (p) => p.id === tournRecord.id || (p.userId && tournRecord.userId && p.userId === tournRecord.userId)
      );
      if (aucIdx >= 0) {
        auctionList[aucIdx] = { ...tournRecord, ...auctionList[aucIdx], id: tournRecord.id, tournamentId: tId };
      } else {
        auctionList.push(tournRecord);
      }
      localStorage.setItem(`kapl_auction_players_${tId}`, JSON.stringify(auctionList));

      const activeId = localStorage.getItem(`kapl_auction_active_player_${tId}`);
      if (!activeId || auctionList.length === 1) {
        localStorage.setItem(`kapl_auction_active_player_${tId}`, tournRecord.id);
      }
    }

    // 3. Dispatch window events for instantaneous in-tab reactiveness
    if (typeof window !== 'undefined') {
      const tournamentsToDispatch =
        playerRecord.tournamentId === 'all'
          ? ['kapl-3-mens', 'kapl-3-womens']
          : [playerRecord.tournamentId || 'kapl-3-mens'];

      for (const tId of tournamentsToDispatch) {
        const tournRecordId = getTournamentPlayerId(playerRecord.id, tId, playerRecord.name);
        const dispatchRecord = {
          ...playerRecord,
          id: tournRecordId || playerRecord.id,
          tournamentId: tId,
          ageGroup: playerRecord.ageGroup || inferAgeGroup(tId, playerRecord.gender),
        };
        window.dispatchEvent(
          new CustomEvent('kapl_player_added', {
            detail: { player: dispatchRecord, tournamentId: tId },
          })
        );
        window.dispatchEvent(
          new CustomEvent('kapl-auction-local-update', {
            detail: {
              event: 'auction_player_added',
              player: dispatchRecord,
              tournamentId: tId,
            },
          })
        );
      }
    }

    // 4. Cross-tab synchronization via BroadcastChannel
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        const broadcastTournId = playerRecord.tournamentId || 'all';
        const tabChannel = new BroadcastChannel('kapl-shared-tab-channel');
        tabChannel.postMessage({
          event: 'auction_player_added',
          player: playerRecord,
          tournamentId: broadcastTournId,
        });

        const aucTabChannel = new BroadcastChannel('kapl_auction_tab_sync');
        aucTabChannel.postMessage({
          event: 'auction_player_added',
          player: playerRecord,
          tournamentId: broadcastTournId,
        });

        setTimeout(() => {
          tabChannel.close();
          aucTabChannel.close();
        }, 1000);
      }
    } catch {
      // Ignore BroadcastChannel restriction in private browsing
    }
  } catch (e) {
    console.warn('Failed to sync player to auction and tournament:', e);
  }
}

export type UserRole =
  | 'admin'
  | 'co_admin'
  | 'primary_scorer'
  | 'secondary_scorer'
  | 'owner'
  | 'captain'
  | 'player'
  | 'user'
  | null;

export type KaplExperienceLevel = 'new' | 'season_2' | 'season_1' | 'veteran';

export interface SignUpMetadata {
  name: string;
  mobileNumber?: string;
  role?: string;
  battingStyle?: string;
  bowlingStyle?: string;
  jerseyNumber?: number | null;
  bio?: string;
  tournamentId?: string;
  accountType?: 'player' | 'owner' | 'captain' | 'spectator' | 'user';
  photoUrl?: string;
  gender?: 'male' | 'female';
  ageGroup?: AgeGroup;
  experience?: KaplExperienceLevel;
  previousTeam?: string;
  pastAchievements?: string;
}

export interface UserProfile {
  name: string;
  email: string;
  photoUrl?: string;
  role: string;
  battingStyle: string;
  bowlingStyle: string;
  jerseyNumber?: number | null;
  mobileNumber?: string | null;
  bio?: string;
  tournamentId?: string;
  playerId?: string | null;
  gender?: 'male' | 'female';
  ageGroup?: AgeGroup;
  experience?: KaplExperienceLevel;
  previousTeam?: string;
  pastAchievements?: string;
}

interface AuthContextType {
  user: AuthUser | null;
  session: AuthSession | null;
  userRole: UserRole;
  profile: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isCoAdmin: boolean;
  isSuperAdmin: boolean;
  isMainAdmin: boolean;
  isScorer: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isPlayer: boolean;
  signInWithPassword: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, metadataOrRole?: string | SignUpMetadata) => Promise<{ error: Error | null }>;
  changePassword: (newPassword: string) => Promise<{ error: Error | null }>;
  signInWithGoogle: () => Promise<{ error: Error | null }>;
  signOut: () => Promise<{ error: Error | null }>;
  updateProfile: (updates: Partial<UserProfile>) => Promise<{ error: Error | null }>;
  refreshUserRole: () => Promise<void>;
  assignUserRole: (userId: string, role: UserRole) => Promise<{ error: Error | null }>;
  revokeUserRole: (userId: string, role?: UserRole) => Promise<{ error: Error | null }>;
  assignRoleByEmail: (
    email: string,
    role: UserRole,
    details?: { title?: string; teamName?: string; teamId?: string; assignedBy?: string; userId?: string }
  ) => Promise<{ error: Error | null }>;
  revokeRoleByEmail: (email: string, role?: UserRole) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function lookupFirestoreRoleByEmailOrUid(userId?: string | null, cleanEmail?: string): Promise<UserRole> {
  const foundRoles: string[] = [];

  if (cleanEmail) {
    try {
      const directSnap = await getDoc(doc(firestore, 'user_roles', cleanEmail));
      if (directSnap.exists() && directSnap.data()?.role) {
        foundRoles.push(String(directSnap.data().role));
      }
    } catch {
      // Ignore single-doc read error if Firestore not initialized
    }

    try {
      const emailSnap = await getDocs(
        query(collection(firestore, 'user_roles'), where('email', '==', cleanEmail))
      );
      emailSnap.docs.forEach((d) => {
        if (d.data()?.role) foundRoles.push(String(d.data().role));
      });
    } catch {
      // Ignore query fallback errors
    }
  }

  if (userId && isValidUuid(userId)) {
    try {
      const uidSnap = await getDocs(
        query(collection(firestore, 'user_roles'), where('user_id', '==', userId))
      );
      uidSnap.docs.forEach((d) => {
        if (d.data()?.role) foundRoles.push(String(d.data().role));
      });
    } catch {
      // Ignore query fallback errors
    }
  }

  return resolveHighestRole(foundRoles);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [userRole, setUserRole] = useState<UserRole>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchUserProfile = useCallback(async (userObj: AuthUser): Promise<UserProfile> => {
    const meta = userObj.user_metadata || {};
    const defaultName =
      userObj.displayName ||
      meta.name ||
      meta.full_name ||
      userObj.email?.split('@')[0] ||
      'Player';
    const defaultPhoto = userObj.photoURL || meta.avatar_url || meta.picture || '';

    let localProfile: Partial<UserProfile> & { accountType?: string } = {};
    try {
      const raw =
        localStorage.getItem(`kapl_profile_${userObj.id}`) ||
        (userObj.email ? localStorage.getItem(`kapl_profile_${userObj.email.toLowerCase()}`) : null);
      if (raw) localProfile = JSON.parse(raw);
    } catch {
      // Ignore localStorage parsing errors
    }

    let dbPlayer: any = null;
    try {
      if (localProfile.playerId) {
        const directPlayerSnap = await getDoc(doc(firestore, 'players', localProfile.playerId));
        if (directPlayerSnap.exists()) {
          dbPlayer = { id: directPlayerSnap.id, ...directPlayerSnap.data() };
        }
      }
      if (!dbPlayer && userObj.id) {
        const playerQuerySnap = await getDocs(
          query(collection(firestore, 'players'), where('user_id', '==', userObj.id))
        );
        if (!playerQuerySnap.empty) {
          const firstDoc = playerQuerySnap.docs[0];
          dbPlayer = { id: firstDoc.id, ...firstDoc.data() };
        }
      }
      if (!dbPlayer && userObj.email) {
        const cleanEmail = userObj.email.toLowerCase().trim();
        const emailPlayerSnap = await getDocs(
          query(collection(firestore, 'players'), where('email', '==', cleanEmail))
        );
        if (!emailPlayerSnap.empty) {
          const firstDoc = emailPlayerSnap.docs[0];
          dbPlayer = { id: firstDoc.id, ...firstDoc.data() };
        }
      }
    } catch (e) {
      console.warn('Could not query Firestore players collection for user profile:', e);
    }

    const explicitAccountType = localProfile.accountType || meta.account_type;
    if (!dbPlayer && isValidUuid(userObj.id) && (explicitAccountType === 'player' || explicitAccountType === 'captain')) {
      try {
        const genId = localProfile.playerId || `p_u_${userObj.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}`;
        const pTournament = localProfile.tournamentId || meta.tournament_id || 'kapl-3-mens';
        const pRole = localProfile.role || meta.role || 'all_rounder';
        const pName = localProfile.name || defaultName;
        const pGender = localProfile.gender || meta.gender || (pTournament === 'kapl-3-womens' ? 'female' : 'male');
        const pAgeGroup = localProfile.ageGroup || meta.ageGroup || inferAgeGroup(pTournament, pGender);
        const now = new Date().toISOString();

        await setDoc(
          doc(firestore, 'players', genId),
          stripUndefined({
            id: genId,
            user_id: userObj.id,
            name: pName,
            photo_url: localProfile.photoUrl || defaultPhoto || null,
            role: pRole,
            batting_style: localProfile.battingStyle || meta.batting_style || 'Right-hand bat',
            bowling_style: localProfile.bowlingStyle || meta.bowling_style || 'Right-arm medium',
            jersey_number: localProfile.jerseyNumber
              ? Number(localProfile.jerseyNumber)
              : meta.jersey_number
              ? Number(meta.jersey_number)
              : null,
            mobile_number: localProfile.mobileNumber || meta.phone || null,
            tournament_id: pTournament,
            gender: pGender,
            age_group: pAgeGroup,
            base_price: 100,
            auction_status: 'pending',
            created_at: now,
            updated_at: now,
          }),
          { merge: true }
        );
      } catch (e) {
        console.warn('Auto player sync on fetchUserProfile notice:', e);
      }
    }

    const resolvedTournament = dbPlayer?.tournament_id || localProfile.tournamentId || meta.tournament_id || 'kapl-3-mens';
    const resolvedGender = dbPlayer?.gender || localProfile.gender || meta.gender || (resolvedTournament === 'kapl-3-womens' ? 'female' : 'male');
    const resolvedAgeGroup =
      dbPlayer?.age_group ||
      dbPlayer?.ageGroup ||
      localProfile.ageGroup ||
      meta.ageGroup ||
      inferAgeGroup(resolvedTournament, resolvedGender);

    return {
      name: dbPlayer?.name || localProfile.name || defaultName,
      email: userObj.email || '',
      photoUrl: dbPlayer?.photo_url || localProfile.photoUrl || defaultPhoto,
      role: dbPlayer?.role || localProfile.role || meta.role || 'all_rounder',
      battingStyle: dbPlayer?.batting_style || localProfile.battingStyle || meta.batting_style || 'Right-hand bat',
      bowlingStyle: dbPlayer?.bowling_style || localProfile.bowlingStyle || meta.bowling_style || 'Right-arm medium',
      jerseyNumber:
        dbPlayer?.jersey_number ??
        localProfile.jerseyNumber ??
        (meta.jersey_number !== undefined && meta.jersey_number !== null ? Number(meta.jersey_number) : null),
      mobileNumber: dbPlayer?.mobile_number ?? localProfile.mobileNumber ?? meta.phone ?? null,
      bio: localProfile.bio || meta.bio || '',
      tournamentId: resolvedTournament,
      playerId: dbPlayer?.id || localProfile.playerId || null,
      gender: resolvedGender,
      ageGroup: resolvedAgeGroup,
      experience: localProfile.experience || meta.experience || 'new',
      previousTeam: localProfile.previousTeam || meta.previous_team || '',
      pastAchievements: localProfile.pastAchievements || meta.past_achievements || '',
    };
  }, []);

  const fetchUserRole = useCallback(async (userId: string, userEmail?: string | null): Promise<UserRole> => {
    const cleanEmail = (userEmail || '').toLowerCase().trim();
    if (cleanEmail === SUPER_ADMIN_EMAIL) {
      return 'admin';
    }

    // Check pre-assigned role in localStorage
    if (cleanEmail) {
      try {
        const storedRoles = JSON.parse(localStorage.getItem('kapl_email_roles') || '{}');
        if (storedRoles[cleanEmail]) {
          return storedRoles[cleanEmail] as UserRole;
        }
        const assignments = JSON.parse(localStorage.getItem('kapl_role_assignments') || '{}');
        if (assignments[cleanEmail]?.role) {
          return assignments[cleanEmail].role as UserRole;
        }
        const metaMap = JSON.parse(localStorage.getItem('kapl_team_metadata') || '{}');
        for (const tId of Object.keys(metaMap)) {
          if (isEmailTeamOwner(metaMap[tId], cleanEmail)) {
            return 'owner';
          }
        }
      } catch {
        // Ignore storage error
      }
    }

    try {
      const firestoreRole = await lookupFirestoreRoleByEmailOrUid(userId, cleanEmail);
      if (firestoreRole) {
        return firestoreRole;
      }

      // Check Firestore teams collection (both primary owner_email and multi-owner owner_emails)
      if (cleanEmail) {
        const [byEmailSnap, byArraySnap] = await Promise.all([
          getDocs(query(collection(firestore, 'teams'), where('owner_email', '==', cleanEmail))),
          getDocs(query(collection(firestore, 'teams'), where('owner_emails', 'array-contains', cleanEmail))),
        ]);
        if (!byEmailSnap.empty || !byArraySnap.empty) return 'owner';
      }
      if (isValidUuid(userId)) {
        const byUidSnap = await getDocs(
          query(collection(firestore, 'teams'), where('owner_user_id', '==', userId))
        );
        if (!byUidSnap.empty) return 'owner';
      }

      return 'player';
    } catch (err) {
      console.error('Error in fetchUserRole:', err);
      return 'player';
    }
  }, []);

  const refreshUserRole = useCallback(async () => {
    if (user) {
      const role = await fetchUserRole(user.id, user.email);
      setUserRole(role);
      const prof = await fetchUserProfile(user);
      setProfile(prof);
    }
  }, [user, fetchUserRole, fetchUserProfile]);

  const updateProfile = useCallback(
    async (updates: Partial<UserProfile>): Promise<{ error: Error | null }> => {
      if (!user) {
        return { error: new Error('You must be signed in to update your profile.') };
      }

      try {
        const current = profile || (await fetchUserProfile(user));
        const nextTournamentId = updates.tournamentId || current.tournamentId || 'kapl-3-mens';
        const nextGender = updates.gender || current.gender || (nextTournamentId === 'kapl-3-womens' ? 'female' : 'male');
        const nextAgeGroup = updates.ageGroup || current.ageGroup || inferAgeGroup(nextTournamentId, nextGender);

        const updated: UserProfile = {
          name: updates.name?.trim() || current.name || user.email?.split('@')[0] || 'Player',
          email: user.email || '',
          photoUrl: updates.photoUrl !== undefined ? updates.photoUrl : current.photoUrl || '',
          role: updates.role || current.role || 'all_rounder',
          battingStyle: updates.battingStyle || current.battingStyle || 'Right-hand bat',
          bowlingStyle: updates.bowlingStyle || current.bowlingStyle || 'Right-arm medium',
          jerseyNumber: updates.jerseyNumber !== undefined ? updates.jerseyNumber : current.jerseyNumber,
          mobileNumber: updates.mobileNumber !== undefined ? updates.mobileNumber : current.mobileNumber,
          bio: updates.bio !== undefined ? updates.bio : current.bio,
          tournamentId: nextTournamentId,
          playerId: current.playerId,
          gender: nextGender,
          ageGroup: nextAgeGroup,
          experience: updates.experience || current.experience,
          previousTeam: updates.previousTeam ?? current.previousTeam,
          pastAchievements: updates.pastAchievements ?? current.pastAchievements,
        };

        // 1. Update Firebase Auth profile metadata
        if (auth.currentUser) {
          try {
            await firebaseUpdateProfile(auth.currentUser, {
              displayName: updated.name,
              photoURL: updated.photoUrl || null,
            });
          } catch (e) {
            console.warn('Could not update Firebase Auth profile metadata:', e);
          }
        }

        // 2. Persist to localStorage
        try {
          localStorage.setItem(`kapl_profile_${user.id}`, JSON.stringify(updated));
          if (user.email) {
            localStorage.setItem(`kapl_profile_${user.email.toLowerCase()}`, JSON.stringify(updated));
          }
        } catch (e) {
          console.warn('Could not save profile to localStorage:', e);
        }

        // 3. Sync with Firestore players collection
        try {
          const targetPlayerId =
            current.playerId || (user.id ? `p_u_${user.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}` : null);

          if (targetPlayerId) {
            const playerDocRef = doc(firestore, 'players', targetPlayerId);
            const existingSnap = await getDoc(playerDocRef);
            const now = new Date().toISOString();

            if (existingSnap.exists()) {
              await updateDoc(
                playerDocRef,
                stripUndefined({
                  name: updated.name,
                  photo_url: updated.photoUrl || null,
                  role: updated.role,
                  batting_style: updated.battingStyle || null,
                  bowling_style: updated.bowlingStyle || null,
                  jersey_number: updated.jerseyNumber ? Number(updated.jerseyNumber) : null,
                  mobile_number: updated.mobileNumber || null,
                  tournament_id: nextTournamentId,
                  gender: nextGender,
                  age_group: nextAgeGroup,
                  updated_at: now,
                })
              );
            } else {
              await setDoc(
                playerDocRef,
                stripUndefined({
                  id: targetPlayerId,
                  user_id: user.id,
                  name: updated.name,
                  photo_url: updated.photoUrl || null,
                  role: updated.role,
                  batting_style: updated.battingStyle || null,
                  bowling_style: updated.bowlingStyle || null,
                  jersey_number: updated.jerseyNumber ? Number(updated.jerseyNumber) : null,
                  mobile_number: updated.mobileNumber || null,
                  tournament_id: nextTournamentId,
                  gender: nextGender,
                  age_group: nextAgeGroup,
                  base_price: 100,
                  auction_status: 'pending',
                  created_at: now,
                  updated_at: now,
                }),
                { merge: true }
              );
            }
            updated.playerId = targetPlayerId;
          }

          let existingAuctionStatus: any = 'pending';
          let existingTeamId: string | null = null;
          let existingSoldPrice: number | null = null;
          try {
            const regRaw = localStorage.getItem('kapl_registered_players');
            if (regRaw) {
              const regList: PlayerRecord[] = JSON.parse(regRaw);
              const found = regList.find((p) => p.id === targetPlayerId || (p.userId && p.userId === user.id));
              if (found) {
                existingAuctionStatus = found.auctionStatus || 'pending';
                existingTeamId = found.teamId || null;
                existingSoldPrice = found.soldPrice || null;
              }
            }
          } catch {
            // Ignore local cache miss
          }

          const finalPlayerId = updated.playerId || targetPlayerId || `p_u_${user.id.slice(0, 8)}`;
          const updatedRecord: PlayerRecord = {
            id: finalPlayerId,
            tournamentId: nextTournamentId,
            teamId: existingTeamId,
            userId: user.id,
            name: updated.name,
            role: (updated.role as PlayerRole) || 'all_rounder',
            battingStyle: updated.battingStyle || 'Right-hand bat',
            bowlingStyle: updated.bowlingStyle || 'Right-arm medium',
            photoUrl: updated.photoUrl || null,
            basePrice: 100,
            soldPrice: existingSoldPrice,
            auctionStatus: existingAuctionStatus,
            jerseyNumber: updated.jerseyNumber ? Number(updated.jerseyNumber) : null,
            mobileNumber: updated.mobileNumber || null,
            gender: nextGender,
            ageGroup: nextAgeGroup,
            updatedAt: new Date().toISOString(),
          };

          saveToPlayerVault({ ...updatedRecord, email: user.email || '' });
          await syncPlayerToAuctionAndTournament(updatedRecord);
        } catch (dbErr) {
          console.warn('Non-fatal error syncing player record with Firestore:', dbErr);
        }

        setProfile(updated);
        return { error: null };
      } catch (err: any) {
        console.error('Error in updateProfile:', err);
        return { error: new Error(err?.message || 'Failed to update profile') };
      }
    },
    [user, profile, fetchUserProfile]
  );

  useEffect(() => {
    let isMounted = true;

    const safetyTimer = setTimeout(() => {
      if (isMounted) setIsLoading(false);
    }, 1800);

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!isMounted) return;
      clearTimeout(safetyTimer);

      if (!fbUser) {
        try {
          localStorage.removeItem('kapl_active_session');
          localStorage.removeItem('kapl_active_user');
        } catch {
          // Ignore storage error
        }
        setSession(null);
        setUser(null);
        setUserRole(null);
        setProfile(null);
        setIsLoading(false);
        return;
      }

      const authUser = toAuthUser(fbUser);
      let token = '';
      try {
        token = await fbUser.getIdToken();
      } catch {
        // Ignore offline token fetch notice
      }
      const nextSession: AuthSession = { user: authUser, access_token: token };

      try {
        localStorage.setItem('kapl_active_session', JSON.stringify(nextSession));
        localStorage.setItem('kapl_active_user', JSON.stringify(authUser));
      } catch {
        // Ignore storage error
      }

      if (!isMounted) return;
      setSession(nextSession);
      setUser(authUser);

      const cleanEmail = (authUser.email || '').toLowerCase().trim();
      if (cleanEmail === SUPER_ADMIN_EMAIL) {
        setUserRole('admin');
      }

      try {
        const [role, prof] = await Promise.all([
          fetchUserRole(authUser.id, authUser.email),
          fetchUserProfile(authUser),
        ]);
        if (isMounted) {
          setUserRole(cleanEmail === SUPER_ADMIN_EMAIL ? 'admin' : role);
          setProfile(prof);
        }
      } catch (err) {
        console.warn('Error hydrating Firebase user role/profile:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
      unsubscribe();
    };
  }, [fetchUserRole, fetchUserProfile]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.toLowerCase().trim();
      try {
        const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
        const authUser = toAuthUser(credential.user);
        const token = await credential.user.getIdToken();
        const nextSession: AuthSession = { user: authUser, access_token: token };

        setSession(nextSession);
        setUser(authUser);
        try {
          localStorage.setItem('kapl_active_session', JSON.stringify(nextSession));
          localStorage.setItem('kapl_active_user', JSON.stringify(authUser));
        } catch {
          // Ignore storage error
        }

        const [role, prof] = await Promise.all([
          fetchUserRole(authUser.id, cleanEmail),
          fetchUserProfile(authUser),
        ]);
        setUserRole(cleanEmail === SUPER_ADMIN_EMAIL ? 'admin' : role);
        setProfile(prof);
        return { error: null };
      } catch (err) {
        return { error: mapFirebaseAuthError(err, 'Sign in failed') };
      }
    },
    [fetchUserRole, fetchUserProfile]
  );

  const signUp = useCallback(
    async (email: string, password: string, metadataOrRole?: string | SignUpMetadata) => {
      const meta: SignUpMetadata =
        typeof metadataOrRole === 'string'
          ? { name: email.split('@')[0], role: metadataOrRole }
          : metadataOrRole || { name: email.split('@')[0] };

      const cleanEmail = email.toLowerCase().trim();
      const effectiveRole = meta.role || 'all_rounder';
      const effectiveAccountType = meta.accountType || 'player';

      try {
        const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const fbUser = credential.user;

        try {
          await firebaseUpdateProfile(fbUser, {
            displayName: meta.name || cleanEmail.split('@')[0],
            photoURL: meta.photoUrl || null,
          });
        } catch {
          // Non-fatal profile update error
        }

        const authUser = toAuthUser(fbUser);
        const token = await fbUser.getIdToken();
        const activeSession: AuthSession = { user: authUser, access_token: token };
        const generatedPlayerId = `p_u_${authUser.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}`;
        const resolvedTournament = meta.tournamentId || 'kapl-3-mens';
        const resolvedGender = meta.gender || (resolvedTournament === 'kapl-3-womens' ? 'female' : 'male');
        const resolvedAgeGroup = meta.ageGroup || inferAgeGroup(resolvedTournament, resolvedGender);

        const profileData: UserProfile = {
          name: meta.name || cleanEmail.split('@')[0],
          email: cleanEmail,
          photoUrl: meta.photoUrl || '',
          role: effectiveRole,
          battingStyle: meta.battingStyle || 'Right-hand bat',
          bowlingStyle: meta.bowlingStyle || 'Right-arm medium',
          jerseyNumber: meta.jerseyNumber ?? null,
          mobileNumber: meta.mobileNumber ?? null,
          bio: meta.bio || '',
          tournamentId: resolvedTournament,
          playerId: generatedPlayerId,
          gender: resolvedGender,
          ageGroup: resolvedAgeGroup,
          experience: meta.experience || 'new',
          previousTeam: meta.previousTeam,
          pastAchievements: meta.pastAchievements,
        };

        // Determine safe role: honor pre-assigned Firestore/admin role, never allow self-escalation to admin/co_admin
        const preAssignedRole = await lookupFirestoreRoleByEmailOrUid(authUser.id, cleanEmail);
        const selfRequestedRole: UserRole =
          cleanEmail === SUPER_ADMIN_EMAIL
            ? 'admin'
            : preAssignedRole
            ? preAssignedRole
            : effectiveAccountType === 'owner'
            ? 'owner'
            : effectiveAccountType === 'captain'
            ? 'captain'
            : effectiveAccountType === 'spectator'
            ? 'user'
            : 'player';

        try {
          localStorage.setItem(`kapl_profile_${authUser.id}`, JSON.stringify(profileData));
          localStorage.setItem(`kapl_profile_${cleanEmail}`, JSON.stringify(profileData));
          localStorage.setItem('kapl_active_session', JSON.stringify(activeSession));
          localStorage.setItem('kapl_active_user', JSON.stringify(authUser));
        } catch {
          // Ignore storage error
        }

        try {
          const now = new Date().toISOString();
          await setDoc(
            doc(firestore, 'user_roles', cleanEmail),
            {
              email: cleanEmail,
              user_id: authUser.id,
              role: selfRequestedRole,
              updated_at: now,
              created_at: now,
            },
            { merge: true }
          );
        } catch (roleErr) {
          console.warn('Could not persist user_roles in Firestore:', roleErr);
        }

        if (
          effectiveAccountType === 'player' ||
          effectiveAccountType === 'captain' ||
          effectiveAccountType === 'user' ||
          effectiveAccountType === 'spectator' ||
          !effectiveAccountType
        ) {
          const now = new Date().toISOString();
          const newPlayerRecord: PlayerRecord = {
            id: generatedPlayerId,
            tournamentId: 'all',
            teamId: null,
            userId: authUser.id,
            name: profileData.name,
            role: (profileData.role as PlayerRole) || 'all_rounder',
            battingStyle: profileData.battingStyle || 'Right-hand bat',
            bowlingStyle: profileData.bowlingStyle || 'Right-arm medium',
            photoUrl: profileData.photoUrl || null,
            basePrice: 100,
            soldPrice: null,
            auctionStatus: 'pending',
            jerseyNumber: profileData.jerseyNumber ? Number(profileData.jerseyNumber) : null,
            mobileNumber: profileData.mobileNumber || null,
            gender: resolvedGender,
            ageGroup: resolvedAgeGroup,
            experience: meta.experience || 'new',
            previousTeam: meta.previousTeam,
            pastAchievements: meta.pastAchievements,
            bio: meta.bio,
            createdAt: now,
            updatedAt: now,
          };

          saveToPlayerVault({ ...newPlayerRecord, email: cleanEmail });

          for (const tId of ['kapl-3-mens', 'kapl-3-womens']) {
            const idForTourn = tId === 'kapl-3-womens' ? `${generatedPlayerId}_w` : generatedPlayerId;
            const tournAgeGroup = meta.ageGroup || inferAgeGroup(tId, resolvedGender);
            try {
              await setDoc(
                doc(firestore, 'players', idForTourn),
                stripUndefined({
                  id: idForTourn,
                  user_id: authUser.id,
                  name: profileData.name,
                  photo_url: profileData.photoUrl || null,
                  role: profileData.role,
                  batting_style: profileData.battingStyle || null,
                  bowling_style: profileData.bowlingStyle || null,
                  jersey_number: profileData.jerseyNumber ? Number(profileData.jerseyNumber) : null,
                  mobile_number: profileData.mobileNumber || null,
                  tournament_id: tId,
                  gender: resolvedGender,
                  age_group: tournAgeGroup,
                  base_price: 100,
                  auction_status: 'pending',
                  created_at: now,
                  updated_at: now,
                }),
                { merge: true }
              );
            } catch (dbErr) {
              console.warn(`Could not persist new player to Firestore (${tId}):`, dbErr);
            }
          }

          await syncPlayerToAuctionAndTournament(newPlayerRecord);
        }

        setSession(activeSession);
        setUser(authUser);
        setProfile(profileData);
        setUserRole(selfRequestedRole);
        setIsLoading(false);

        return { error: null };
      } catch (err) {
        return { error: mapFirebaseAuthError(err, 'Account creation failed') };
      }
    },
    []
  );

  const changePassword = useCallback(async (newPassword: string) => {
    if (!newPassword || newPassword.length < 8) {
      return { error: new Error('Password must be at least 8 characters') };
    }
    if (!auth.currentUser) {
      return { error: new Error('You must be signed in to update your password.') };
    }
    try {
      await firebaseUpdatePassword(auth.currentUser, newPassword);
      return { error: null };
    } catch (err) {
      return { error: mapFirebaseAuthError(err, 'Failed to update password') };
    }
  }, []);

  const revokeUserRole = useCallback(async (userId: string, role?: UserRole) => {
    if (!isValidUuid(userId)) return { error: null };
    try {
      const uidSnap = await getDocs(
        query(collection(firestore, 'user_roles'), where('user_id', '==', userId))
      );
      if (uidSnap.empty) return { error: null };

      const batch = writeBatch(firestore);
      let hasChanges = false;
      uidSnap.docs.forEach((d) => {
        const docRole = d.data()?.role;
        const matches =
          role && role !== 'player' && role !== 'user'
            ? docRole === role
            : ELEVATED_ROLES.includes(docRole);
        if (matches) {
          batch.delete(d.ref);
          hasChanges = true;
        }
      });
      if (hasChanges) {
        await batch.commit();
      }
      return { error: null };
    } catch (e: any) {
      return { error: new Error(e?.message || 'Failed to revoke role') };
    }
  }, []);

  const assignUserRole = useCallback(
    async (userId: string, role: UserRole) => {
      if (!isValidUuid(userId)) return { error: null };
      if (!role || role === 'player' || role === 'user') {
        return revokeUserRole(userId);
      }
      try {
        const existingSnap = await getDocs(
          query(collection(firestore, 'user_roles'), where('user_id', '==', userId))
        );
        const now = new Date().toISOString();

        if (!existingSnap.empty) {
          const targetRef = existingSnap.docs[0].ref;
          await setDoc(targetRef, { user_id: userId, role, updated_at: now }, { merge: true });
        } else {
          await setDoc(
            doc(firestore, 'user_roles', userId),
            { user_id: userId, role, created_at: now, updated_at: now },
            { merge: true }
          );
        }
        return { error: null };
      } catch (e: any) {
        return { error: new Error(e?.message || 'Failed to assign role') };
      }
    },
    [revokeUserRole]
  );

  const assignRoleByEmail = useCallback(
    async (
      email: string,
      role: UserRole,
      details?: { title?: string; teamName?: string; teamId?: string; assignedBy?: string; userId?: string }
    ) => {
      if (!email.trim() || !role) return { error: null };
      try {
        const cleanEmail = email.toLowerCase().trim();
        const now = new Date().toISOString();

        await setDoc(
          doc(firestore, 'user_roles', cleanEmail),
          stripUndefined({
            email: cleanEmail,
            role,
            user_id: details?.userId || null,
            title: details?.title || null,
            team_name: details?.teamName || null,
            team_id: details?.teamId || null,
            assigned_by: details?.assignedBy || 'Rohit Doshi (Main Admin)',
            updated_at: now,
            created_at: now,
          }),
          { merge: true }
        );

        const storedRoles = JSON.parse(localStorage.getItem('kapl_email_roles') || '{}');
        storedRoles[cleanEmail] = role;
        localStorage.setItem('kapl_email_roles', JSON.stringify(storedRoles));

        const assignments = JSON.parse(localStorage.getItem('kapl_role_assignments') || '{}');
        assignments[cleanEmail] = {
          email: cleanEmail,
          role,
          title: details?.title,
          teamName: details?.teamName,
          teamId: details?.teamId,
          userId: details?.userId,
          assignedBy: details?.assignedBy || 'Rohit Doshi (Main Admin)',
          assignedAt: now,
        };
        localStorage.setItem('kapl_role_assignments', JSON.stringify(assignments));

        if (user && user.email && user.email.toLowerCase().trim() === cleanEmail) {
          setUserRole(role);
        }
        return { error: null };
      } catch (e: any) {
        return { error: new Error(e?.message || 'Failed to assign role by email') };
      }
    },
    [user]
  );

  const revokeRoleByEmail = useCallback(
    async (email: string, role?: UserRole) => {
      const cleanEmail = email.toLowerCase().trim();
      if (!cleanEmail) return { error: null };
      try {
        const storedRoles = JSON.parse(localStorage.getItem('kapl_email_roles') || '{}');
        if (!role || storedRoles[cleanEmail] === role || role === 'owner' || role === 'co_admin') {
          delete storedRoles[cleanEmail];
          localStorage.setItem('kapl_email_roles', JSON.stringify(storedRoles));
        }

        const assignments = JSON.parse(localStorage.getItem('kapl_role_assignments') || '{}');
        if (!role || assignments[cleanEmail]?.role === role || role === 'owner' || role === 'co_admin') {
          delete assignments[cleanEmail];
          localStorage.setItem('kapl_role_assignments', JSON.stringify(assignments));
        }

        if (!role || role === 'co_admin') {
          const coAdmins = JSON.parse(localStorage.getItem('kapl_co_admins') || '[]');
          if (Array.isArray(coAdmins)) {
            const filtered = coAdmins.filter(
              (c: any) => (c?.email || '').toLowerCase().trim() !== cleanEmail
            );
            localStorage.setItem('kapl_co_admins', JSON.stringify(filtered));
          }
        }

        if (!role || role === 'owner') {
          const metaMap = JSON.parse(localStorage.getItem('kapl_team_metadata') || '{}');
          let metaChanged = false;
          for (const tId of Object.keys(metaMap)) {
            const meta = metaMap[tId];
            if (isEmailTeamOwner(meta, cleanEmail)) {
              const remainingEmails = resolveTeamOwnerEmails(meta).filter((em) => em !== cleanEmail);
              metaMap[tId] = {
                ...meta,
                ownerName: remainingEmails.length > 0 ? meta.ownerName : null,
                ownerEmail: remainingEmails[0] ?? null,
                ownerEmails: remainingEmails,
                ownerUserId: remainingEmails.length > 0 ? meta.ownerUserId : null,
              };
              metaChanged = true;
              if (remainingEmails.length === 0) {
                localStorage.removeItem(`kapl_team_meta_${tId}`);
              }
            }
          }
          if (metaChanged) {
            localStorage.setItem('kapl_team_metadata', JSON.stringify(metaMap));
          }

          for (const tId of ['kapl-3-mens', 'kapl-3-womens']) {
            const rawTeams = localStorage.getItem(`kapl_auction_teams_${tId}`);
            if (rawTeams) {
              const parsed = JSON.parse(rawTeams);
              if (Array.isArray(parsed)) {
                const cleaned = parsed.map((t: any) => {
                  if (!isEmailTeamOwner(t, cleanEmail)) return t;
                  const remainingEmails = resolveTeamOwnerEmails(t).filter((em) => em !== cleanEmail);
                  return {
                    ...t,
                    ownerName: remainingEmails.length > 0 ? t.ownerName : undefined,
                    ownerEmail: remainingEmails[0] ?? null,
                    ownerEmails: remainingEmails,
                    ownerUserId: remainingEmails.length > 0 ? t.ownerUserId : null,
                  };
                });
                localStorage.setItem(`kapl_auction_teams_${tId}`, JSON.stringify(cleaned));
              }
            }
          }
        }

        // Delete matching Firestore user_roles doc(s)
        try {
          await deleteDoc(doc(firestore, 'user_roles', cleanEmail));
          const matchingSnap = await getDocs(
            query(collection(firestore, 'user_roles'), where('email', '==', cleanEmail))
          );
          if (!matchingSnap.empty) {
            const batch = writeBatch(firestore);
            matchingSnap.docs.forEach((d) => batch.delete(d.ref));
            await batch.commit();
          }
        } catch (dbErr) {
          console.warn('Firestore role deletion notice:', dbErr);
        }

        if (user && user.email && user.email.toLowerCase().trim() === cleanEmail) {
          setUserRole('player');
        }
        return { error: null };
      } catch (e: any) {
        return { error: new Error(e?.message || 'Failed to revoke role by email') };
      }
    },
    [user]
  );

  const signInWithGoogle = useCallback(async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      return { error: null };
    } catch (err) {
      return { error: mapFirebaseAuthError(err, 'Google sign-in failed') };
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      localStorage.removeItem('kapl_active_session');
      localStorage.removeItem('kapl_active_user');
      localStorage.removeItem('kapl_ground_override');
      sessionStorage.removeItem('kapl_ground_override');
    } catch {
      // Ignore storage error
    }
    try {
      await firebaseSignOut(auth);
    } catch {
      // Ignore signout error
    }
    setUser(null);
    setSession(null);
    setUserRole(null);
    setProfile(null);
    return { error: null };
  }, []);

  const cleanUserEmail = (user?.email || session?.user?.email || '').toLowerCase().trim();
  const isMainAdmin = cleanUserEmail === SUPER_ADMIN_EMAIL;

  const hasGroundOverride =
    typeof window !== 'undefined' &&
    (localStorage.getItem('kapl_ground_override') === 'admin' ||
      sessionStorage.getItem('kapl_ground_override') === 'admin');

  const effectiveUserRole: UserRole = isMainAdmin || hasGroundOverride ? 'admin' : userRole;
  const isCoAdmin = !isMainAdmin && !hasGroundOverride && effectiveUserRole === 'co_admin';
  const isSuperAdmin = isMainAdmin || (effectiveUserRole === 'admin' && !isCoAdmin);
  const isAdmin =
    isMainAdmin || hasGroundOverride || effectiveUserRole === 'admin' || effectiveUserRole === 'co_admin';
  const isScorer =
    isAdmin || effectiveUserRole === 'primary_scorer' || effectiveUserRole === 'secondary_scorer';
  const isOwner = effectiveUserRole === 'owner';
  const isCaptain = isAdmin || effectiveUserRole === 'captain';
  const isPlayer =
    !isAdmin && (effectiveUserRole === 'player' || !effectiveUserRole || effectiveUserRole === 'user');

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        userRole: effectiveUserRole,
        profile,
        isLoading,
        isAuthenticated: !!session || hasGroundOverride,
        isAdmin,
        isCoAdmin,
        isSuperAdmin,
        isMainAdmin,
        isScorer,
        isOwner,
        isCaptain,
        isPlayer,
        signInWithPassword,
        signUp,
        changePassword,
        signInWithGoogle,
        signOut,
        updateProfile,
        refreshUserRole,
        assignUserRole,
        revokeUserRole,
        assignRoleByEmail,
        revokeRoleByEmail,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
