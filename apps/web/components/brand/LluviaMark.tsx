import { useId } from "react";
import { LOGO_RIBBON_PATH, LOGO_RIBBON_WIDTH, LOGO_VIEWBOX, gradients } from "@lluvia/design-tokens";

interface LluviaMarkProps {
  size?: number;
  className?: string;
  /** Draw the ribbon in on mount (respects prefers-reduced-motion via CSS). */
  animate?: boolean;
  title?: string;
}

/** The approved heart-and-raindrop ribbon, rendered from the shared vector path. */
export function LluviaMark({ size = 40, className, animate = false, title = "LLUVIA" }: LluviaMarkProps) {
  const id = useId().replace(/:/g, "");
  const ribbon = `ribbon-${id}`;
  const sheen = `sheen-${id}`;
  return (
    <svg
      viewBox={LOGO_VIEWBOX}
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id={ribbon} x1="0" y1="0" x2="1" y2="1">
          {gradients.metallicCrimson.stops.map((s) => (
            <stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </linearGradient>
        <linearGradient id={sheen} x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" stopColor="#fff" stopOpacity="0.05" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.05" />
        </linearGradient>
      </defs>
      <path
        d={LOGO_RIBBON_PATH}
        fill="none"
        stroke="#590D22"
        strokeOpacity={0.16}
        strokeWidth={LOGO_RIBBON_WIDTH}
        strokeLinejoin="round"
        transform="translate(3 6)"
      />
      <path
        d={LOGO_RIBBON_PATH}
        fill="none"
        stroke={`url(#${ribbon})`}
        strokeWidth={LOGO_RIBBON_WIDTH}
        strokeLinejoin="round"
        pathLength={1}
        className={animate ? "ribbon-reveal" : undefined}
      />
      <path
        d={LOGO_RIBBON_PATH}
        fill="none"
        stroke={`url(#${sheen})`}
        strokeWidth={LOGO_RIBBON_WIDTH / 4}
        strokeLinejoin="round"
        pathLength={1}
        className={animate ? "ribbon-reveal" : undefined}
      />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display font-semibold uppercase tracking-[0.14em] text-[#A4133C] ${className}`}>
      LLUVIA
    </span>
  );
}

export function HorizontalLogo({ size = 34 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LluviaMark size={size} />
      <Wordmark className="text-[22px]" />
    </span>
  );
}
