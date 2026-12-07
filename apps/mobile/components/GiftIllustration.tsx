import Svg, { Defs, Ellipse, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";

/** Metallic gift box — mirrors apps/web/components/illustrations/GiftIllustration.tsx. */
export function GiftIllustration({ size = 140 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id="box" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#E0365F" />
          <Stop offset="0.45" stopColor="#C1121F" />
          <Stop offset="1" stopColor="#67000D" />
        </LinearGradient>
        <LinearGradient id="side" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#8F0B1C" />
          <Stop offset="1" stopColor="#5A0010" />
        </LinearGradient>
        <LinearGradient id="ribbon" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#98645D" />
          <Stop offset="0.3" stopColor="#E8B8AF" />
          <Stop offset="0.5" stopColor="#FFF0EA" />
          <Stop offset="0.75" stopColor="#C58A82" />
          <Stop offset="1" stopColor="#B87F77" />
        </LinearGradient>
        <RadialGradient id="glow" cx="0.5" cy="0.9" r="0.6">
          <Stop offset="0" stopColor="#C9184A" stopOpacity={0.25} />
          <Stop offset="1" stopColor="#C9184A" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx="100" cy="182" rx="80" ry="12" fill="url(#glow)" />
      <Path d="M38 92 L128 82 L128 178 L38 178 Z" fill="url(#box)" />
      <Path d="M128 82 L168 96 L168 170 L128 178 Z" fill="url(#side)" />
      <Path d="M30 74 L130 62 L176 78 L132 92 L30 92 Z" fill="#E0365F" />
      <Path d="M30 74 L132 92 L132 104 L30 104 Z" fill="url(#box)" />
      <Path d="M132 92 L176 78 L176 90 L132 104 Z" fill="#7A0717" />
      <Path d="M78 64 L94 62 L96 178 L80 178 Z" fill="url(#ribbon)" />
      <Path d="M140 85 L152 89 L152 174 L140 176 Z" fill="url(#ribbon)" opacity={0.85} />
      <Path d="M86 62 C 60 30 34 40 44 58 C 52 70 74 68 86 62 Z" fill="url(#ribbon)" />
      <Path d="M88 62 C 108 26 140 32 132 54 C 126 68 102 68 88 62 Z" fill="url(#ribbon)" />
      <Path d="M84 62 C 76 78 70 88 62 96 L70 98 C 78 88 84 76 88 64 Z" fill="#B87F77" />
      <Path d="M90 62 C 100 78 108 88 118 94 L110 98 C 100 88 94 76 88 64 Z" fill="#B87F77" />
      <Ellipse cx="87" cy="62" rx="9" ry="7" fill="#F3CFC6" />
    </Svg>
  );
}
