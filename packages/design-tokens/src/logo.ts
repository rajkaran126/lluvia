/**
 * Vector approximation of the approved LLUVIA mark: one continuous ribbon that
 * forms the heart, crosses beneath the point and closes into a raindrop loop.
 * Shared by web (inline SVG), native (react-native-svg) and
 * scripts/generate-brand-assets.mjs, so every surface renders identical
 * geometry. A designer-traced master should replace this path before store
 * submission — see docs/architecture/brand-assets.md.
 */
export const LOGO_VIEWBOX = "-14 40 528 534";

export const LOGO_RIBBON_PATH =
  "M250,185 " +
  "C262,110 320,58 386,58 " +
  "C456,58 494,114 488,176 " +
  "C482,246 400,322 292,392 " +
  "C252,418 190,452 190,500 " +
  "C190,538 220,560 250,560 " +
  "C280,560 310,538 310,500 " +
  "C310,452 248,418 208,392 " +
  "C100,322 18,246 12,176 " +
  "C6,114 44,58 114,58 " +
  "C180,58 238,110 250,185 Z";

/** Ribbon stroke width relative to the 500-unit artboard. Do not thicken. */
export const LOGO_RIBBON_WIDTH = 20;
