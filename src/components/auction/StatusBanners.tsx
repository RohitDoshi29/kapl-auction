import { Sparkles, XCircle } from 'lucide-react';
import { formatMoney } from '@/lib/utils';
import { Team } from '@/lib/cricketTypes';

interface SoldBannerProps {
  player: any;
  assignedTeam: Team;
}

export function SoldBanner({ player, assignedTeam }: SoldBannerProps) {
  return (
    <div className="bg-gradient-to-r from-emerald-600 via-teal-500 to-emerald-600 text-white p-3 text-center font-black tracking-wide text-sm md:text-base flex items-center justify-center gap-2 shadow-md">
      <Sparkles className="w-4 h-4 text-yellow-300" />
      SOLD TO {assignedTeam.name.toUpperCase()} FOR {formatMoney(player.soldPrice || player.basePrice)}!
      <Sparkles className="w-4 h-4 text-yellow-300" />
    </div>
  );
}

interface UnsoldBannerProps {
  player: any;
}

export function UnsoldBanner({ player }: UnsoldBannerProps) {
  return (
    <div className="bg-destructive text-destructive-foreground p-2.5 text-center font-black tracking-wide text-xs md:text-sm">
      <XCircle className="w-4 h-4 inline mr-1" /> PLAYER MARKED UNSOLD
    </div>
  );
}