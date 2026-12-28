import type { Config } from "tailwindcss"

/* ═══════════════════════════════════════════════════════════════
   Warm Crafted Human palette remap (see design-system/inventory-lite/MASTER.md)
   - slate  → warm stone/beige neutrals (cool gray out, handmade warmth in)
   - indigo → terracotta/rust accent (white-text pairs >= 4.5:1)
   - emerald→ warm natural green (DB accent #059669)
   Lightness ramps preserve the original contrast hierarchy, so every
   existing `slate-*` / `indigo-*` / `emerald-*` class re-skins consistently.
   ═══════════════════════════════════════════════════════════════ */
const warmStone = {
  50: "#FAF8F4",
  100: "#F4F1EA",
  200: "#E9E4DA",
  300: "#D7D0C2",
  400: "#ABA294",
  500: "#7A7164",
  600: "#5E574B",
  700: "#443F37",
  800: "#2E2A25",
  900: "#1F1B16",
  950: "#14110D",
}

const terracotta = {
  50: "#FFF6F0",
  100: "#FFE9DC",
  200: "#FFD1BB",
  300: "#FDB494",
  400: "#E4761F",
  500: "#C2410C",
  600: "#9A3412",
  700: "#7C2D12",
  800: "#61230E",
  900: "#4A1B0B",
  950: "#2E1006",
}

const warmGreen = {
  50: "#EFFAF3",
  100: "#D9F5E4",
  200: "#B5EBCC",
  300: "#82DBAC",
  400: "#40C98A",
  500: "#12B76A",
  600: "#059669",
  700: "#047857",
  800: "#065F46",
  900: "#064E3B",
  950: "#022C22",
}

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'Plus Jakarta Sans', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'JetBrains Mono', 'Menlo', 'Monaco', 'monospace'],
      },
      colors: {
        slate: warmStone,
        indigo: terracotta,
        emerald: warmGreen,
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
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in-right": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(0)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.2s ease-out",
        "slide-in-right": "slide-in-right 0.2s ease-out",
      },
    },
  },
  plugins: [],
}
export default config
