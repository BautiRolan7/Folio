import type { VisualTheme } from '../types/studio';

export interface ThemeTokens {
  isDusk: boolean;
  viewportBorder: string;
  cardClass: string;
  cardSubtleClass: string;
  titleText: string;
  bodyText: string;
  mutedText: string;
  accentBadge: string;
  primaryBtn: string;
  secondaryBtn: string;
  inputClass: string;
  dividerClass: string;
  pillActive: string;
  pillInactive: string;
}

/**
 * Single theme: smoked frosted glass with film grain over the page background,
 * white borders and white text.
 */
const GLASS_TOKENS: ThemeTokens = {
  isDusk: true,
  viewportBorder: 'border border-white/25',
  cardClass:
    'glass-noise bg-[rgba(12,22,48,0.48)] backdrop-blur-xl backdrop-saturate-150 border border-white/20 text-white shadow-[0_12px_40px_rgba(0,0,0,0.30),inset_0_1px_0_rgba(255,255,255,0.12)]',
  cardSubtleClass:
    'glass-noise bg-[rgba(10,18,40,0.36)] backdrop-blur-lg border border-white/15 text-white',
  titleText: 'text-white',
  bodyText: 'text-white/90',
  mutedText: 'text-white/70',
  accentBadge: 'bg-white/12 text-white border border-white/30',
  primaryBtn: 'bg-white text-[#09090B] hover:bg-white/85 font-semibold shadow-sm',
  secondaryBtn: 'bg-white/10 text-white border border-white/25 hover:bg-white/20 backdrop-blur-md',
  inputClass:
    'bg-black/25 border border-white/25 text-white placeholder:text-white/45 focus:border-white focus:outline-none backdrop-blur-md',
  dividerClass: 'border-white/15',
  pillActive: 'bg-white text-[#09090B] font-semibold',
  pillInactive: 'text-white/85 hover:text-white hover:bg-white/12',
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function getThemeTokens(_theme?: VisualTheme): ThemeTokens {
  return GLASS_TOKENS;
}
