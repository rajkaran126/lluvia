/**
 * LLUVIA — Luxury Metallic Minimalism colour tokens.
 * Source of truth for web (Tailwind), native (React Native) and brand assets.
 * Do not hand-edit per platform — change here and regenerate.
 */
export const colors = {
  metallicCrimson: "#C9184A",
  metallicRuby: "#C1121F",
  metallicRosePink: "#FF758F",
  metallicRoseGold: "#C58A82",
  metallicPearlWhite: "#F8F4F6",
  deepBurgundy: "#590D22",
  softBlush: "#FFE5EC",
  pureWhite: "#FFFFFF",
  charcoal: "#261C20",
  mutedRose: "#79515E",
} as const;

export type ColorToken = keyof typeof colors;

/** Semantic aliases so screens don't hardcode raw brand colours. */
export const semanticColors = {
  brandPrimary: colors.metallicCrimson,
  brandAccent: colors.metallicRuby,
  brandSecondary: colors.metallicRosePink,
  brandPremium: colors.metallicRoseGold,
  surface: colors.metallicPearlWhite,
  surfaceAlt: colors.softBlush,
  surfaceClean: colors.pureWhite,
  textHeading: colors.deepBurgundy,
  textBody: colors.charcoal,
  textMuted: colors.mutedRose,
  danger: colors.metallicRuby,
} as const;
