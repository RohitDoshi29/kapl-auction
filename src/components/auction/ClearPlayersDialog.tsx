import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DEFAULT_TEAM_INITIAL_PURSE } from '@/lib/cricketTypes';

interface ClearPlayersDialogProps {
  playerCount: number;
  trigger: ReactNode;
  onConfirm: () => Promise<unknown> | void;
}

/**
 * Safeguarded confirmation dialog requiring the admin to type "CLEAR"
 * before deleting all players and resetting franchise purses.
 */
export function ClearPlayersDialog({
  playerCount,
  trigger,
  onConfirm,
}: ClearPlayersDialogProps) {
  const [confirmText, setConfirmText] = useState('');
  const isConfirmed = confirmText.trim().toUpperCase() === 'CLEAR';

  return (
    <AlertDialog onOpenChange={(open) => { if (!open) setConfirmText(''); }}>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove All {playerCount} Players from Auction?</AlertDialogTitle>
          <AlertDialogDescription>
            This will permanently delete all {playerCount} player{playerCount === 1 ? '' : 's'} from this auction division, empty team squads, and restore every franchise purse to ₹{DEFAULT_TEAM_INITIAL_PURSE.toLocaleString('en-IN')}.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-1.5 py-2">
          <Label htmlFor="clear-players-confirm" className="text-xs font-bold text-foreground">
            Type <span className="font-mono text-rose-400">CLEAR</span> to confirm
          </Label>
          <Input
            id="clear-players-confirm"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="Type CLEAR"
            autoComplete="off"
            className="font-mono text-xs"
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => setConfirmText('')}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!isConfirmed}
            onClick={() => {
              setConfirmText('');
              onConfirm();
            }}
            className="bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-40"
          >
            Remove All Players
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
