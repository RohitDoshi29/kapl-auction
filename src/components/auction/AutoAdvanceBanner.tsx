import { Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface AutoAdvanceBannerProps {
  autoAdvanceCountdown: number | null;
  onCancelAutoAdvance?: () => void;
}

export function AutoAdvanceBanner({ autoAdvanceCountdown, onCancelAutoAdvance }: AutoAdvanceBannerProps) {
  if (autoAdvanceCountdown === null) return null;

  return (
    <div className="flex items-center justify-between p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-black animate-pulse shadow-md">
      <span className="flex items-center gap-2">
        <Zap className="w-4 h-4 text-amber-400" />
        Auto-advancing to next candidate in {autoAdvanceCountdown}s...
      </span>
      {onCancelAutoAdvance && (
        <Button
          size="sm"
          variant="outline"
          onClick={onCancelAutoAdvance}
          className="h-7 text-[11px] font-bold border-amber-500/40 text-amber-300 hover:bg-amber-500/20"
        >
          Stay on this candidate
        </Button>
      )}
    </div>
  );
}