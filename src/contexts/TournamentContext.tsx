import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { firestore } from '@/integrations/firebase/client';
import { collection, query, orderBy, getDocs, onSnapshot } from 'firebase/firestore';
import { Tournament, DEFAULT_TOURNAMENTS } from '@/lib/cricketTypes';

interface TournamentContextType {
  tournaments: Tournament[];
  activeTournamentId: string;
  activeTournament: Tournament & { gender?: 'men' | 'women' };
  currentTournament: Tournament & { gender: 'men' | 'women' };
  setActiveTournamentId: (id: string) => void;
  toggleTournament: () => void;
  isMens: boolean;
  isWomens: boolean;
  isLoading: boolean;
}

const TournamentContext = createContext<TournamentContextType | undefined>(undefined);

const STORAGE_KEY = 'kapl_active_tournament_id';

export function TournamentProvider({ children }: { children: React.ReactNode }) {
  const [tournaments, setTournaments] = useState<Tournament[]>(DEFAULT_TOURNAMENTS);
  const [activeTournamentId, setActiveTournamentIdState] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'kapl-3-womens' || stored === 'kapl-3-mens') {
        return stored;
      }
    } catch (e) {}
    return 'kapl-3-mens';
  });
  const [isLoading, setIsLoading] = useState(false);

  // Load tournaments from Firebase
  useEffect(() => {
    const q = query(collection(firestore, 'tournaments'), orderBy('category'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        try {
          const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Tournament));
          if (data.length > 0) {
            setTournaments(data);
          }
        } catch (err) {
          console.warn('Error loading tournaments:', err);
          setTournaments(DEFAULT_TOURNAMENTS);
        } finally {
          setIsLoading(false);
        }
      },
      (err) => {
        console.warn('Error listening to tournaments:', err);
        setTournaments(DEFAULT_TOURNAMENTS);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const setActiveTournamentId = useCallback((id: string) => {
    setActiveTournamentIdState(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch (e) {}
  }, []);

  const toggleTournament = useCallback(() => {
    setActiveTournamentId(activeTournamentId === 'kapl-3-mens' ? 'kapl-3-womens' : 'kapl-3-mens');
  }, [activeTournamentId, setActiveTournamentId]);

  const rawActiveTournament = tournaments.find(t => t.id === activeTournamentId) || tournaments[0] || DEFAULT_TOURNAMENTS[0];
  const activeTournament: Tournament & { gender: 'men' | 'women' } = {
    ...rawActiveTournament,
    gender: rawActiveTournament.category === 'womens' ? 'women' : 'men',
  };
  const isMens = rawActiveTournament.category === 'mens';
  const isWomens = rawActiveTournament.category === 'womens';

  return (
    <TournamentContext.Provider
      value={{
        tournaments,
        activeTournamentId,
        activeTournament,
        currentTournament: activeTournament,
        setActiveTournamentId,
        toggleTournament,
        isMens,
        isWomens,
        isLoading,
      }}
    >
      {children}
    </TournamentContext.Provider>
  );
}

export function useTournament() {
  const context = useContext(TournamentContext);
  if (!context) {
    throw new Error('useTournament must be used within a TournamentProvider');
  }
  return context;
}

