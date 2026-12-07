import { colors, gradients, radii } from "@lluvia/design-tokens";

export const theme = {
  colors,
  radii,
  fonts: {
    display: "PlayfairDisplay_400Regular",
    displayItalic: "PlayfairDisplay_400Regular_Italic",
    displaySemibold: "PlayfairDisplay_600SemiBold",
    body: "Inter_400Regular",
    medium: "Inter_500Medium",
    semibold: "Inter_600SemiBold",
  },
  /** expo-linear-gradient props derived from the shared CSS gradients (135deg ≈ top-left → bottom-right). */
  gradient: (name: keyof typeof gradients) => ({
    colors: gradients[name].stops.map((s) => s.color) as [string, string, ...string[]],
    locations: gradients[name].stops.map((s) => s.offset) as [number, number, ...number[]],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
  }),
  shadow: {
    shadowColor: "#590D22",
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
} as const;
