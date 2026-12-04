import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wider transition-all duration-fast ease-spring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 select-none",
  {
    variants: {
      variant: {
        default:
          "border-amber-500/40 bg-gradient-to-r from-amber-500/20 to-yellow-500/15 text-amber-300 font-black shadow-xs",
        secondary:
          "border-emerald-500/30 bg-emerald-500/15 text-emerald-300 font-semibold",
        destructive:
          "border-red-500/30 bg-red-500/15 text-red-300 font-semibold",
        outline:
          "border-white/10 bg-white/[0.04] text-muted-foreground backdrop-blur-sm",
        gold:
          "border-amber-400/50 bg-gradient-to-r from-amber-500/30 to-yellow-400/25 text-amber-300 font-black shadow-sm shadow-amber-500/20",
        cyan:
          "border-cyan-500/30 bg-cyan-500/15 text-cyan-300 font-semibold",
        emerald:
          "border-emerald-500/40 bg-gradient-to-r from-emerald-500/20 to-teal-400/15 text-emerald-300 font-black shadow-xs",
        violet:
          "border-purple-500/40 bg-gradient-to-r from-purple-500/20 to-violet-400/15 text-purple-300 font-black shadow-xs",
        rose:
          "border-rose-500/40 bg-gradient-to-r from-rose-500/20 to-pink-400/15 text-rose-300 font-black shadow-xs",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };