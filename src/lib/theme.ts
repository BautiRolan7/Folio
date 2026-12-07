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
 * Folio design tokens, based on the Notion design system (clear hierarchy by weight/size,
 * primary blue #097fe8, hairline borders, small radii, fast motion), on top of our
 * smoked frosted glass with film grain.
 */
export const FOLIO_COLORS = {
  primary: '#097fe8',
  primaryHover: '#0a6fcb',
  onPrimary: '#ffffff',
  accent: '#9c7054',
  textMuted: '#a39e98',
} as const;

const GLASS_TOKENS: ThemeTokens = {
  isDusk: true,
  viewportBorder: 'border border-white/15',
  cardClass:
    'glass-noise bg-[rgba(12,22,48,0.48)] backdrop-blur-xl backdrop-saturate-150 border border-white/15 text-white shadow-[0_0.8px_2.9px_rgba(0,0,0,0.04),0_4px_18px_rgba(0,0,0,0.10),0_36px_89px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.10)]',
  cardSubtleClass:
    'glass-noise bg-[rgba(10,18,40,0.36)] backdrop-blur-lg border border-white/12 text-white',
  titleText: 'text-white',
  bodyText: 'text-white/90',
  mutedText: 'text-white/65',
  accentBadge: 'bg-white/[0.08] text-white border border-white/15',
  primaryBtn:
    'bg-[#097fe8] text-white border border-[#097fe8] hover:bg-[#0a6fcb] hover:border-[#0a6fcb] font-semibold',
  secondaryBtn:
    'bg-white/[0.06] text-white border border-white/15 hover:bg-white/[0.12] hover:border-white/25 font-medium',
  inputClass:
    'bg-black/25 border border-white/15 text-white placeholder:text-white/40 focus:border-[#097fe8] focus:outline-none focus:ring-2 focus:ring-[#097fe8]/40',
  dividerClass: 'border-white/12',
  pillActive: 'bg-[#097fe8] text-white font-semibold',
  pillInactive: 'text-white/80 hover:text-white hover:bg-white/[0.08]',
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function getThemeTokens(_theme?: VisualTheme): ThemeTokens {
  return GLASS_TOKENS;
}
