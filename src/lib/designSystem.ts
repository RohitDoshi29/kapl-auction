export const spacing = {
  0: '0',
  1: '0.25rem',   // 4px
  2: '0.5rem',    // 8px
  3: '0.75rem',   // 12px
  4: '1rem',      // 16px
  5: '1.25rem',   // 20px
  6: '1.5rem',    // 24px
  8: '2rem',      // 32px
  10: '2.5rem',   // 40px
  12: '3rem',     // 48px
  16: '4rem',     // 64px
  20: '5rem',     // 80px
  24: '6rem',     // 96px
} as const;

export const radii = {
  none: '0',
  sm: '0.375rem',   // 6px
  md: '0.5rem',     // 8px
  lg: '0.75rem',    // 12px
  xl: '1rem',       // 16px
  '2xl': '1.25rem', // 20px
  full: '9999px',
} as const;

export const shadows = {
  none: 'none',
  xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  sm: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)',
  inner: 'inset 0 2px 4px 0 rgb(0 0 0 / 0.05)',
  glow: '0 0 20px -5px rgb(234 179 8 / 0.35)',
  'glow-emerald': '0 0 20px -5px rgb(16 185 129 / 0.35)',
  'glow-amber': '0 0 20px -5px rgb(245 158 11 / 0.35)',
  card: '0 10px 30px -10px rgb(0 0 0 / 0.5), 0 0 0 1px rgb(255 255 255 / 0.05)',
} as const;

export const transitions = {
  fast: '150ms cubic-bezier(0.4, 0, 0.2, 1)',
  normal: '250ms cubic-bezier(0.4, 0, 0.2, 1)',
  slow: '350ms cubic-bezier(0.4, 0, 0.2, 1)',
  spring: '400ms cubic-bezier(0.16, 1, 0.3, 1)',
  bounce: '500ms cubic-bezier(0.68, -0.55, 0.265, 1.55)',
} as const;

export const durations = {
  fast: 150,
  normal: 250,
  slow: 350,
} as const;

export const zIndices = {
  hide: -1,
  base: 0,
  dropdown: 100,
  sticky: 200,
  fixed: 300,
  modalBackdrop: 400,
  modal: 500,
  popover: 600,
  tooltip: 700,
  toast: 800,
} as const;

export const breakpoints = {
  sm: '640px',
  md: '768px',
  lg: '1024px',
  xl: '1280px',
  '2xl': '1400px',
} as const;

export const containerMaxWidths = {
  sm: '640px',
  md: '768px',
  lg: '1024px',
  xl: '1280px',
  '2xl': '1400px',
  full: '100%',
} as const;

export const fontSizes = {
  xs: ['0.75rem', { lineHeight: '1rem' }],
  sm: ['0.875rem', { lineHeight: '1.25rem' }],
  base: ['1rem', { lineHeight: '1.5rem' }],
  lg: ['1.125rem', { lineHeight: '1.75rem' }],
  xl: ['1.25rem', { lineHeight: '1.75rem' }],
  '2xl': ['1.5rem', { lineHeight: '2rem' }],
  '3xl': ['1.875rem', { lineHeight: '2.25rem' }],
  '4xl': ['2.25rem', { lineHeight: '2.5rem' }],
  '5xl': ['3rem', { lineHeight: '1' }],
} as const;

export const fontWeights = {
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900',
} as const;

export const touchTargets = {
  sm: '40px',
  md: '44px',
  lg: '48px',
  xl: '56px',
} as const;

export const glass = {
  panel: {
    background: 'hsl(var(--card) / 0.8)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    boxShadow: shadows.card,
  },
  pill: {
    background: 'rgba(255, 255, 255, 0.04)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    transition: `all ${transitions.normal}`,
  },
  card: {
    background: 'hsl(var(--card) / 0.9)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(255, 255, 255, 0.08)',
    boxShadow: shadows.lg,
  },
  strong: {
    background: 'hsl(var(--card) / 0.95)',
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    boxShadow: shadows.xl,
  },
} as const;

export const gradients = {
  primary: 'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(var(--primary) / 0.8) 100%)',
  amber: 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 50%, #d97706 100%)',
  emerald: 'linear-gradient(135deg, #10b981 0%, #34d399 50%, #059669 100%)',
  cyan: 'linear-gradient(135deg, #06b6d4 0%, #22d3ee 50%, #0891b2 100%)',
  stadium: 'linear-gradient(135deg, hsl(var(--primary) / 0.15) 0%, hsl(var(--secondary) / 0.1) 50%, hsl(var(--accent) / 0.1) 100%)',
  goldText: 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 50%, #d97706 100%)',
  emeraldText: 'linear-gradient(135deg, #10b981 0%, #34d399 50%, #059669 100%)',
} as const;

export const cricketColors = {
  batter: '#38bdf8',
  bowler: '#34d399',
  allRounder: '#c084fc',
  wicketKeeper: '#facc15',
  unspent: '#10b981',
  four: '#10b981',
  six: '#f59e0b',
  extra: '#f59e0b',
} as const;

export const focusRing = {
  default: 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
  none: 'focus-visible:outline-none',
  inset: 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
} as const;

export const animations = {
  fadeIn: {
    keyframes: {
      '0%': { opacity: '0', transform: 'translateY(10px)' },
      '100%': { opacity: '1', transform: 'translateY(0)' },
    },
    duration: durations.normal,
    easing: 'ease-out',
  },
  scaleIn: {
    keyframes: {
      '0%': { transform: 'scale(0.95)', opacity: '0' },
      '100%': { transform: 'scale(1)', opacity: '1' },
    },
    duration: durations.fast,
    easing: 'ease-out',
  },
  slideUp: {
    keyframes: {
      '0%': { opacity: '0', transform: 'translateY(20px)' },
      '100%': { opacity: '1', transform: 'translateY(0)' },
    },
    duration: durations.slow,
    easing: 'ease-out',
  },
  pulseGlow: {
    keyframes: {
      '0%, 100%': { boxShadow: '0 0 0 0 hsl(var(--primary) / 0.4)' },
      '50%': { boxShadow: '0 0 20px 10px hsl(var(--primary) / 0)' },
    },
    duration: 2000,
    easing: 'ease-in-out',
    iterationCount: 'infinite',
  },
  shimmer: {
    keyframes: {
      '0%': { backgroundPosition: '-200% 0' },
      '100%': { backgroundPosition: '200% 0' },
    },
    duration: 1500,
    easing: 'linear',
    iterationCount: 'infinite',
  },
} as const;

export type SpacingKey = keyof typeof spacing;
export type RadiusKey = keyof typeof radii;
export type ShadowKey = keyof typeof shadows;
export type TransitionKey = keyof typeof transitions;
export type ZIndexKey = keyof typeof zIndices;
export type BreakpointKey = keyof typeof breakpoints;
export type FontSizeKey = keyof typeof fontSizes;
export type FontWeightKey = keyof typeof fontWeights;
export type TouchTargetKey = keyof typeof touchTargets;
export type GlassKey = keyof typeof glass;
export type GradientKey = keyof typeof gradients;
export type CricketColorKey = keyof typeof cricketColors;
export type AnimationKey = keyof typeof animations;

export const designSystem = {
  spacing,
  radii,
  shadows,
  transitions,
  durations,
  zIndices,
  breakpoints,
  containerMaxWidths,
  fontSizes,
  fontWeights,
  touchTargets,
  glass,
  gradients,
  cricketColors,
  focusRing,
  animations,
} as const;

export default designSystem;