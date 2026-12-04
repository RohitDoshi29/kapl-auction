import { lazy, Suspense } from 'react';
import { Gavel, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface EmptyStateCardProps {
  isAdmin: boolean;
  playerPoolLength: number;
  tournamentId: string;
  onAddPlayer?: (data: any) => Promise<any>;
  onResetAuction?: () => void;
}

const AddPlayerModal = lazy(() => import('@/components/auction/AddPlayerModal'));

export function EmptyStateCard({
  isAdmin,
  playerPoolLength,
  tournamentId,
  onAddPlayer,
  onResetAuction,
}: EmptyStateCardProps) {
  return (
    <Card className="p-5 sm:p-8 text-center border-dashed border-2 rounded-3xl bg-card/60 max-w-xl mx-auto shadow-xl">
      <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center mb-3 text-amber-400">
        <Gavel className="w-8 h-8" />
      </div>
      <h3 className="text-xl font-black mb-1 text-foreground">
        {playerPoolLength === 0 ? 'No Players in Auction Pool' : 'No Player Selected'}
      </h3>
      <p className="text-muted-foreground text-xs mb-5 max-w-md mx-auto">
        {playerPoolLength === 0
          ? isAdmin
            ? 'There are currently no candidates in the live auction queue. Add players to begin live bidding.'
            : 'There are currently no candidates in the live auction queue. An administrator can add players to begin live bidding.'
          : 'Select any candidate from the queue below to start the spotlight auction.'}
      </p>
      {isAdmin && (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Suspense fallback={
            <Button disabled className="min-h-[44px] bg-gray-600 text-slate-950 font-black gap-2 text-xs shadow-md">
              <UserPlus className="w-4 h-4 text-slate-950" />
              Add Player to Auction
            </Button>
          }>
            <AddPlayerModal
              tournamentId={tournamentId}
              onAddPlayer={onAddPlayer}
              trigger={
                <Button className="min-h-[44px] bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 text-slate-950 font-black gap-2 text-xs shadow-md touch-manipulation">
                  <UserPlus className="w-4 h-4 text-slate-950" />
                  Add Player to Auction
                </Button>
              }
            />
          </Suspense>
        </div>
      )}
    </Card>
  );
}