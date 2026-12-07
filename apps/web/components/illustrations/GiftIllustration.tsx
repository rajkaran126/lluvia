import { useId } from "react";

/** Metallic gift box in the LLUVIA palette. Decorative. */
export function GiftIllustration({ size = 160, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`box-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E0365F" />
          <stop offset="0.45" stopColor="#C1121F" />
          <stop offset="1" stopColor="#67000D" />
        </linearGradient>
        <linearGradient id={`side-${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8F0B1C" />
          <stop offset="1" stopColor="#5A0010" />
        </linearGradient>
        <linearGradient id={`ribbon-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#98645D" />
          <stop offset="0.3" stopColor="#E8B8AF" />
          <stop offset="0.5" stopColor="#FFF0EA" />
          <stop offset="0.75" stopColor="#C58A82" />
          <stop offset="1" stopColor="#B87F77" />
        </linearGradient>
        <radialGradient id={`glow-${id}`} cx="0.5" cy="0.9" r="0.6">
          <stop offset="0" stopColor="#C9184A" stopOpacity="0.25" />
          <stop offset="1" stopColor="#C9184A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="182" rx="80" ry="12" fill={`url(#glow-${id})`} />
      {/* body */}
      <path d="M38 92 L128 82 L128 178 L38 178 Z" fill={`url(#box-${id})`} />
      <path d="M128 82 L168 96 L168 170 L128 178 Z" fill={`url(#side-${id})`} />
      {/* lid */}
      <path d="M30 74 L130 62 L176 78 L132 92 L30 92 Z" fill="#E0365F" />
      <path d="M30 74 L132 92 L132 104 L30 104 Z" fill={`url(#box-${id})`} />
      <path d="M132 92 L176 78 L176 90 L132 104 Z" fill="#7A0717" />
      {/* vertical ribbon */}
      <path d="M78 64 L94 62 L96 178 L80 178 Z" fill={`url(#ribbon-${id})`} />
      <path d="M140 85 L152 89 L152 174 L140 176 Z" fill={`url(#ribbon-${id})`} opacity="0.85" />
      {/* bow */}
      <path d="M86 62 C 60 30 34 40 44 58 C 52 70 74 68 86 62 Z" fill={`url(#ribbon-${id})`} />
      <path d="M88 62 C 108 26 140 32 132 54 C 126 68 102 68 88 62 Z" fill={`url(#ribbon-${id})`} />
      <path d="M84 62 C 76 78 70 88 62 96 L70 98 C 78 88 84 76 88 64 Z" fill="#B87F77" />
      <path d="M90 62 C 100 78 108 88 118 94 L110 98 C 100 88 94 76 88 64 Z" fill="#B87F77" />
      <ellipse cx="87" cy="62" rx="9" ry="7" fill="#F3CFC6" />
      {/* specular */}
      <path d="M44 100 L70 98 L64 170 L44 172 Z" fill="#fff" opacity="0.08" />
    </svg>
  );
}
