import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from "react-native-svg";
import { LluviaMark } from "@/components/LluviaMark";
import { hasSession } from "@/lib/session";
import { theme } from "@/lib/theme";

const MIN_SPLASH_MS = 900;

function FlowingCurves({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <SvgGradient id="silk" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FF9DB5" stopOpacity={0.0} />
          <Stop offset="0.5" stopColor="#FF9DB5" stopOpacity={0.35} />
          <Stop offset="1" stopColor="#C9184A" stopOpacity={0.15} />
        </SvgGradient>
      </Defs>
      <Path d={`M-40 ${height * 0.18} C ${width * 0.3} ${height * 0.05}, ${width * 0.2} ${height * 0.42}, -20 ${height * 0.5}`}
        stroke="url(#silk)" strokeWidth={60} fill="none" />
      <Path d={`M${width + 40} ${height * 0.66} C ${width * 0.55} ${height * 0.72}, ${width * 0.8} ${height * 0.96}, ${width * 0.3} ${height + 40}`}
        stroke="url(#silk)" strokeWidth={80} fill="none" />
    </Svg>
  );
}

function Raindrop({ left, top, size }: { left: number; top: number; size: number }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute", left, top, width: size, height: size * 1.4,
        borderTopLeftRadius: size, borderTopRightRadius: size, borderBottomLeftRadius: size, borderBottomRightRadius: size,
        backgroundColor: "rgba(255, 220, 230, 0.75)", borderWidth: 1, borderColor: "rgba(255,255,255,0.9)",
      }}
    />
  );
}

export default function BrandSplash() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const reveal = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const reduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
      if (reduceMotion) reveal.setValue(1);
      else Animated.timing(reveal, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();

      const [signedIn] = await Promise.all([
        hasSession().catch(() => false),
        new Promise((r) => setTimeout(r, reduceMotion ? 0 : MIN_SPLASH_MS)),
      ]);
      if (!cancelled) router.replace(signedIn ? "/(tabs)" : "/sign-in");
    })();
    return () => { cancelled = true; };
  }, [reveal, router]);

  return (
    <LinearGradient {...theme.gradient("metallicPearl")} style={styles.root}>
      <FlowingCurves width={width} height={height} />
      <Raindrop left={width * 0.78} top={height * 0.12} size={14} />
      <Raindrop left={width * 0.84} top={height * 0.2} size={8} />
      <Raindrop left={width * 0.2} top={height * 0.7} size={10} />
      <Animated.View
        style={{ alignItems: "center", opacity: reveal, transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}
        accessible
        accessibilityLabel="LLUVIA. Let love rain."
      >
        <LluviaMark size={Math.min(width * 0.52, 240)} />
        <Text style={styles.wordmark}>LLUVIA</Text>
        <View style={styles.taglineRow}>
          <View style={styles.rule} />
          <Text style={styles.tagline}>LET LOVE RAIN.</Text>
          <View style={styles.rule} />
        </View>
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  wordmark: {
    marginTop: 18,
    fontFamily: theme.fonts.display,
    fontSize: 46,
    letterSpacing: 6,
    color: "#A4133C",
  },
  taglineRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10 },
  rule: { width: 32, height: 1, backgroundColor: "rgba(201,24,74,0.6)" },
  tagline: { fontFamily: theme.fonts.medium, fontSize: 13, letterSpacing: 4, color: theme.colors.metallicCrimson },
});
