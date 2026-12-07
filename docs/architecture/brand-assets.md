# Brand assets

## Source of truth

The mark (continuous ribbon heart flowing into a raindrop loop) is **one SVG path** in
[`packages/design-tokens/src/logo.ts`](../../packages/design-tokens/src/logo.ts)
(`LOGO_RIBBON_PATH`, `LOGO_VIEWBOX`, `LOGO_RIBBON_WIDTH`). Everything else derives from it:

| Consumer | How |
| --- | --- |
| Web | `components/brand/LluviaMark.tsx` renders the path inline with the metallic gradient |
| Mobile | `components/LluviaMark.tsx` renders the same path with `react-native-svg` |
| Files | `pnpm brand:assets` (`scripts/generate-brand-assets.mjs`) writes the SVG lockups to `assets/brand/` and the PNG icons for web (favicon, PWA 192/512, maskable, apple-touch) and mobile (icon, adaptive icon, splash, white notification silhouette) |

Never edit generated files by hand. Change the path, then rerun `pnpm brand:assets`.

## Important: this is a redraw

The approved logo was supplied as a raster image. The vector in `logo.ts` is a careful redraw. It
was compared visually against the reference, but it is not the designer's master file. When the
master vector exists:

1. Replace `LOGO_RIBBON_PATH` / `LOGO_VIEWBOX` (and the stroke width if the master is a filled
   outline, render it as a fill instead).
2. Run `pnpm brand:assets`.
3. Check the web header, the mobile splash and the Android adaptive icon safe zone.

## Rules

- Do not alter the mark's shape, the metallic crimson/rose/pearl identity, or the
  "LET LOVE RAIN." tagline.
- Metallic gradient text is for display sizes only. Body text uses solid colours that meet WCAG AA.
- Notification icons must be a white silhouette (Android requirement).
