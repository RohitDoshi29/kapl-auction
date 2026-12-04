import { Sparkles } from 'lucide-react';
import { formatMoney } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

interface AuctionTickerProps {
  salesHistory: any[];
}

export function AuctionTicker({ salesHistory }: AuctionTickerProps) {
  if (!salesHistory || salesHistory.length === 0) return null;

  return (
    <div className="flex items-center gap-2 overflow-x-auto py-2 px-3 bg-white/[0.02] border border-white/5 rounded-2xl text-xs scrollbar-hide">
      <span className="text-[10px] font-black uppercase text-amber-400 tracking-wider shrink-0 flex items-center gap-1">
        <Sparkles className="w-3 h-3 text-amber-400" /> Recent Drafts:
      </span>
      {salesHistory.slice(0, 6).map((s, idx) => (
        <Badge
          key={s?.id || `recent-${idx}`}
          variant="outline"
          className="shrink-0 text-[11px] font-medium border-white/10 bg-card/60 gap-1.5 py-1 px-2.5"
        >
          <span className="font-bold text-foreground">{s.playerName}</span>
          <span className="text-muted-foreground">→</span>
          {s.status === 'sold' ? (
            <>
              <span className="text-amber-300 font-semibold">{s.teamName}</span>
              <span className="font-mono text-emerald-400 font-bold">{formatMoney(s.amount)}</span>
            </>
          ) : (
            <span className="text-destructive font-semibold">Unsold</span>
          )}
        </Badge>
      ))}
    </div>
  );
}