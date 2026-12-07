export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export const shadows = {
  soft: "0 2px 8px rgba(89, 13, 34, 0.08)",
  elevated: "0 8px 24px rgba(89, 13, 34, 0.12)",
  metallic: "0 4px 16px rgba(201, 24, 74, 0.18)",
} as const;

export const motion = {
  durationFast: 150,
  durationBase: 250,
  durationSlow: 400,
  easingStandard: "cubic-bezier(0.4, 0, 0.2, 1)",
} as const;
