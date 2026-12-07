import { useId } from 'react';

interface ShinyBorderProps {
  /** Color of the travelling gleam. */
  accentColor?: string;
  /** Color at the brightest point of the gleam (on hover of the parent). */
  accentSoftColor?: string;
  /** Seconds per full turn. */
  sweepDuration?: number;
  /** Arc length of the gleam, in % of the perimeter. */
  arcWidth?: number;
  /** Must match the parent's border-radius (outer edge), in px. */
  cornerRadius?: number;
  /** Ring thickness, in px. */
  borderWidth?: number;
  /** Opacity of the soft blurred halo behind the ring (0 = off). */
  glowOpacity?: number;
}

/**
 * Animated gleaming edge (same conic-sweep idea as ShinyButton) drawn as an overlay
 * on top of any container's border. Place it as a direct child of a `position: relative`
 * element; it doesn't touch the container's background, so it works over glass cards.
 * Hovering the parent widens and brightens the gleam.
 */
export function ShinyBorder({
  accentColor = '#ffffff',
  accentSoftColor = '#ffffff',
  sweepDuration = 6,
  arcWidth = 6,
  cornerRadius = 12,
  borderWidth = 1.5,
  glowOpacity = 0.55,
}: ShinyBorderProps) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const scope = `shiny-border-${id}`;
  const angle = `--sb-angle-${id}`;
  const pct = `--sb-pct-${id}`;
  const shine = `--sb-shine-${id}`;

  const css = `
    @property ${angle} { syntax: "<angle>"; initial-value: 0deg; inherits: false; }
    @property ${pct} { syntax: "<percentage>"; initial-value: ${arcWidth}%; inherits: false; }
    @property ${shine} { syntax: "<color>"; initial-value: ${accentColor}; inherits: false; }

    .${scope}, .${scope}-glow {
      position: absolute;
      inset: -1px;
      border-radius: ${cornerRadius}px;
      pointer-events: none;
      background: conic-gradient(
        from var(${angle}),
        transparent,
        ${accentColor} var(${pct}),
        var(${shine}) calc(var(${pct}) * 2),
        ${accentColor} calc(var(${pct}) * 3),
        transparent calc(var(${pct}) * 4)
      );
      animation: ${scope}-spin ${sweepDuration}s linear infinite;
      transition: ${pct} 0.8s cubic-bezier(0.25, 1, 0.5, 1), ${shine} 0.8s ease;
    }
    .${scope} {
      padding: ${borderWidth}px;
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor;
      mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
      z-index: 2;
    }
    .${scope}-glow {
      padding: 6px;
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor;
      mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
      filter: blur(10px);
      opacity: ${glowOpacity};
      z-index: -1;
    }
    *:hover > .${scope}, *:hover > .${scope}-glow,
    *:focus-within > .${scope}, *:focus-within > .${scope}-glow {
      ${pct}: 14%;
      ${shine}: ${accentSoftColor};
    }
    @keyframes ${scope}-spin { to { ${angle}: 360deg; } }
    @media (prefers-reduced-motion: reduce) {
      .${scope}, .${scope}-glow { animation: none; transition: none; }
    }
  `;

  return (
    <>
      <style>{css}</style>
      <span aria-hidden="true" className={`${scope}-glow`} />
      <span aria-hidden="true" className={scope} />
    </>
  );
}

export default ShinyBorder;
