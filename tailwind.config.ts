import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";
import designSystem from "./src/lib/designSystem";

export default {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        cricket: {
          primary: "hsl(var(--cricket-primary))",
          secondary: "hsl(var(--cricket-secondary))",
          accent: "hsl(var(--cricket-accent))",
          four: "hsl(var(--cricket-four))",
          six: "hsl(var(--cricket-six))",
          extra: "hsl(var(--cricket-extra))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        ...designSystem.radii,
      },
      fontFamily: {
        display: ["Russo One", "sans-serif"],
        sans: ["Inter", "sans-serif"],
      },
      fontSize: designSystem.fontSizes,
      fontWeight: designSystem.fontWeights,
      spacing: designSystem.spacing,
      boxShadow: designSystem.shadows,
      transitionDuration: {
        fast: `${designSystem.durations.fast}ms`,
        normal: `${designSystem.durations.normal}ms`,
        slow: `${designSystem.durations.slow}ms`,
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.4, 0, 0.2, 1)',
        spring: 'cubic-bezier(0.16, 1, 0.3, 1)',
        bounce: 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
      },
      zIndex: designSystem.zIndices,
      screens: designSystem.breakpoints,
      maxWidth: designSystem.containerMaxWidths,
      minHeight: {
        ...designSystem.touchTargets,
      },
      height: {
        ...designSystem.touchTargets,
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "scale-in": {
          "0%": { transform: "scale(0.95)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        "slide-up": {
          "0%": { opacity: "0", transform: "translateY(20px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-glow": {
          "0%, 100%": { boxShadow: "0 0 0 0 hsl(var(--primary) / 0.4)" },
          "50%": { boxShadow: "0 0 20px 10px hsl(var(--primary) / 0)" },
        },
        "overlay-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "bounce-in": {
          "0%": { transform: "scale(0)", opacity: "0" },
          "50%": { transform: "scale(1.3)" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        "text-pop": {
          "0%": { transform: "scale(0) rotate(-10deg)", opacity: "0" },
          "50%": { transform: "scale(1.2) rotate(5deg)" },
          "100%": { transform: "scale(1) rotate(0deg)", opacity: "1" },
        },
        "particle": {
          "0%": { transform: "translateY(0) scale(1)", opacity: "1" },
          "100%": { transform: "translateY(-200px) scale(0)", opacity: "0" },
        },
        "confetti": {
          "0%": { transform: "translateY(-100vh) rotate(0deg)", opacity: "1" },
          "100%": { transform: "translateY(100vh) rotate(720deg)", opacity: "0" },
        },
        "shake": {
          "0%, 100%": { transform: "translateX(0)" },
          "25%": { transform: "translateX(-5px)" },
          "75%": { transform: "translateX(5px)" },
        },
        "shimmer": {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "gradient-x": {
          "0%, 100%": { backgroundPosition: "0% 50%" },
          "50%": { backgroundPosition: "100% 50%" },
        },
        "pulse-subtle": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.85" },
        },
        "kapl-ticker-scroll": {
          "0%": { transform: "translate3d(0, 0, 0)" },
          "100%": { transform: "translate3d(-50%, 0, 0)" },
        },
        "kapl-spotlight-enter": {
          from: { opacity: "0", transform: "translate3d(0, 8px, 0) scale(0.98)" },
          to: { opacity: "1", transform: "translate3d(0, 0, 0) scale(1)" },
        },
        "kapl-spotlight-glow": {
          "0%, 100%": { boxShadow: "0 0 28px -6px rgba(234, 179, 8, 0.25), 0 20px 50px -15px rgba(0, 0, 0, 0.75)" },
          "50%": { boxShadow: "0 0 42px -4px rgba(234, 179, 8, 0.42), 0 20px 50px -15px rgba(0, 0, 0, 0.75)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 250ms ease-out",
        "scale-in": "scale-in 150ms ease-out",
        "slide-up": "slide-up 350ms ease-out",
        "pulse-glow": "pulse-glow 2s ease-in-out infinite",
        "overlay-in": "overlay-in 0.3s ease-out",
        "bounce-in": "bounce-in 0.5s cubic-bezier(0.68, -0.55, 0.265, 1.55)",
        "text-pop": "text-pop 0.6s cubic-bezier(0.68, -0.55, 0.265, 1.55) forwards",
        "particle": "particle 1.5s ease-out forwards",
        "confetti": "confetti 3s linear forwards",
        "shake": "shake 0.5s ease-in-out",
        "shimmer": "shimmer 1.5s linear infinite",
        "gradient-x": "gradient-x 4s ease infinite",
        "pulse-subtle": "pulse-subtle 3s ease-in-out infinite",
        "kapl-ticker-scroll": "kapl-ticker-scroll 34s linear infinite",
        "kapl-spotlight-enter": "kapl-spotlight-enter 0.35s cubic-bezier(0.16, 1, 0.3, 1) both",
        "kapl-spotlight-glow": "kapl-spotlight-glow 5s ease-in-out infinite",
      },
      backgroundImage: {
        'gradient-primary': designSystem.gradients.primary,
        'gradient-amber': designSystem.gradients.amber,
        'gradient-emerald': designSystem.gradients.emerald,
        'gradient-cyan': designSystem.gradients.cyan,
        'gradient-stadium': designSystem.gradients.stadium,
        'gradient-gold-text': designSystem.gradients.goldText,
        'gradient-emerald-text': designSystem.gradients.emeraldText,
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;