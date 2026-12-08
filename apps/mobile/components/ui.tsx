import { LinearGradient } from "expo-linear-gradient";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { theme } from "@/lib/theme";

export function MetallicButton({
  label, onPress, disabled, busy, style, accessibilityHint,
}: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; style?: ViewStyle; accessibilityHint?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [{ opacity: disabled ? 0.55 : pressed ? 0.9 : 1, alignSelf: "flex-start" }, style]}
    >
      <LinearGradient colors={["#8D1236", "#C9184A", "#A4133C"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.button}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{label}</Text>}
      </LinearGradient>
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.8 }]}>
      <Text style={styles.secondaryText}>{label}</Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Eyebrow({ children }: { children: string }) {
  return <Text style={styles.eyebrow}>{children.toUpperCase()}</Text>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 999,
    paddingHorizontal: 22,
    alignItems: "center",
    justifyContent: "center",
    ...theme.shadow,
    shadowColor: "#C9184A",
    shadowOpacity: 0.25,
  },
  buttonText: { color: "#fff", fontFamily: theme.fonts.medium, fontSize: 16 },
  secondary: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(201,24,74,0.4)",
    paddingHorizontal: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.75)",
  },
  secondaryText: { color: theme.colors.deepBurgundy, fontFamily: theme.fonts.medium, fontSize: 16 },
  card: {
    backgroundColor: "rgba(255,255,255,0.86)",
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
    padding: 16,
    ...theme.shadow,
  },
  eyebrow: {
    fontFamily: theme.fonts.semibold,
    fontSize: 12,
    letterSpacing: 1.8,
    color: theme.colors.metallicCrimson,
  },
});
