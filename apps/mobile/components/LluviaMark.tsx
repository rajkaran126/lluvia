import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { LOGO_RIBBON_PATH, LOGO_RIBBON_WIDTH, LOGO_VIEWBOX, gradients } from "@lluvia/design-tokens";

export function LluviaMark({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox={LOGO_VIEWBOX} accessibilityLabel="LLUVIA" accessibilityRole="image">
      <Defs>
        <LinearGradient id="ribbon" x1="0" y1="0" x2="1" y2="1">
          {gradients.metallicCrimson.stops.map((s) => (
            <Stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </LinearGradient>
        <LinearGradient id="sheen" x1="0" y1="0" x2="1" y2="0.6">
          <Stop offset="0" stopColor="#ffffff" stopOpacity={0.05} />
          <Stop offset="0.45" stopColor="#ffffff" stopOpacity={0.7} />
          <Stop offset="1" stopColor="#ffffff" stopOpacity={0.05} />
        </LinearGradient>
      </Defs>
      <Path d={LOGO_RIBBON_PATH} fill="none" stroke="#590D22" strokeOpacity={0.16}
        strokeWidth={LOGO_RIBBON_WIDTH} strokeLinejoin="round" translateX={3} translateY={6} />
      <Path d={LOGO_RIBBON_PATH} fill="none" stroke="url(#ribbon)" strokeWidth={LOGO_RIBBON_WIDTH} strokeLinejoin="round" />
      <Path d={LOGO_RIBBON_PATH} fill="none" stroke="url(#sheen)" strokeWidth={LOGO_RIBBON_WIDTH / 4} strokeLinejoin="round" />
    </Svg>
  );
}
