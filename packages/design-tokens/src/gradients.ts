/**
 * LLUVIA metallic gradients. CSS-syntax strings for web; `stops` arrays are
 * provided for platforms (React Native / SVG / Skia) that need colour+offset
 * pairs instead of a CSS gradient string.
 */
export interface GradientStop {
  offset: number; // 0..1
  color: string;
}

export interface GradientToken {
  css: string;
  angleDeg: number;
  stops: GradientStop[];
}

export const gradients: Record<
  "metallicCrimson" | "metallicRuby" | "metallicRosePink" | "metallicRoseGold" | "metallicPearl",
  GradientToken
> = {
  metallicCrimson: {
    angleDeg: 135,
    css: "linear-gradient(135deg, #590D22 0%, #C9184A 30%, #FF9DB5 49%, #A4133C 72%, #C9184A 100%)",
    stops: [
      { offset: 0, color: "#590D22" },
      { offset: 0.3, color: "#C9184A" },
      { offset: 0.49, color: "#FF9DB5" },
      { offset: 0.72, color: "#A4133C" },
      { offset: 1, color: "#C9184A" },
    ],
  },
  metallicRuby: {
    angleDeg: 135,
    css: "linear-gradient(135deg, #67000D 0%, #C1121F 30%, #FF8585 49%, #9D0208 72%, #C1121F 100%)",
    stops: [
      { offset: 0, color: "#67000D" },
      { offset: 0.3, color: "#C1121F" },
      { offset: 0.49, color: "#FF8585" },
      { offset: 0.72, color: "#9D0208" },
      { offset: 1, color: "#C1121F" },
    ],
  },
  metallicRosePink: {
    angleDeg: 135,
    css: "linear-gradient(135deg, #AD496B 0%, #FF758F 30%, #FFE0EA 49%, #D85C85 72%, #FF758F 100%)",
    stops: [
      { offset: 0, color: "#AD496B" },
      { offset: 0.3, color: "#FF758F" },
      { offset: 0.49, color: "#FFE0EA" },
      { offset: 0.72, color: "#D85C85" },
      { offset: 1, color: "#FF758F" },
    ],
  },
  metallicRoseGold: {
    angleDeg: 135,
    css: "linear-gradient(135deg, #98645D 0%, #D6A19A 30%, #FFE6DE 49%, #B87F77 72%, #C58A82 100%)",
    stops: [
      { offset: 0, color: "#98645D" },
      { offset: 0.3, color: "#D6A19A" },
      { offset: 0.49, color: "#FFE6DE" },
      { offset: 0.72, color: "#B87F77" },
      { offset: 1, color: "#C58A82" },
    ],
  },
  metallicPearl: {
    angleDeg: 135,
    css: "linear-gradient(135deg, #E5DCE0 0%, #F8F4F6 35%, #FFFFFF 55%, #F3E9ED 100%)",
    stops: [
      { offset: 0, color: "#E5DCE0" },
      { offset: 0.35, color: "#F8F4F6" },
      { offset: 0.55, color: "#FFFFFF" },
      { offset: 1, color: "#F3E9ED" },
    ],
  },
};
