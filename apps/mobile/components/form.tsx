import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { initials } from "@/lib/circle";
import { theme } from "@/lib/theme";

export function ScreenHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} style={styles.back}>
        <Ionicons name="chevron-back" size={26} color={theme.colors.deepBurgundy} />
      </Pressable>
      <Text style={styles.headerTitle} accessibilityRole="header" numberOfLines={1}>{title}</Text>
      <View style={{ minWidth: 40, alignItems: "flex-end" }}>{right}</View>
    </View>
  );
}

export function Field({ label, error, hint, style, ...input }: TextInputProps & { label: string; error?: string | null; hint?: string; style?: ViewStyle }) {
  return (
    <View style={[{ gap: 6 }, style]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor="rgba(121,81,94,0.6)"
        style={[styles.input, error ? { borderColor: "#C1121F" } : null]}
        {...input}
      />
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : "text"}
      accessibilityState={onPress ? { selected } : undefined}
      style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]} accessibilityElementsHidden importantForAccessibility="no">
      <Text style={[styles.avatarText, { fontSize: size * 0.38 }]}>{initials(name)}</Text>
    </View>
  );
}

export function Banner({ text, tone = "info" }: { text: string | null; tone?: "info" | "error" | "success" }) {
  if (!text) return null;
  const palette = {
    info: { bg: theme.colors.softBlush, fg: theme.colors.deepBurgundy },
    error: { bg: "#FFF1F2", fg: "#A30E19" },
    success: { bg: "#F0FAF4", fg: "#1E4D38" },
  }[tone];
  return (
    <View style={[styles.banner, { backgroundColor: palette.bg }]} accessibilityRole={tone === "error" ? "alert" : "text"} accessibilityLiveRegion="polite">
      <Text style={{ color: palette.fg, fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

export function DateFields({ label, value, onChange, error, yearOptional = true }: {
  label: string;
  value: { day: string; month: string; year: string };
  onChange: (v: { day: string; month: string; year: string }) => void;
  error?: string | null;
  yearOptional?: boolean;
}) {
  const digits = (s: string) => s.replace(/\D/g, "");
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput accessibilityLabel={`${label} day`} placeholder="DD" keyboardType="number-pad" maxLength={2}
          placeholderTextColor="rgba(121,81,94,0.6)" style={[styles.input, { flex: 1 }]} value={value.day}
          onChangeText={(t) => onChange({ ...value, day: digits(t) })} />
        <TextInput accessibilityLabel={`${label} month`} placeholder="MM" keyboardType="number-pad" maxLength={2}
          placeholderTextColor="rgba(121,81,94,0.6)" style={[styles.input, { flex: 1 }]} value={value.month}
          onChangeText={(t) => onChange({ ...value, month: digits(t) })} />
        <TextInput accessibilityLabel={`${label} year${yearOptional ? ", optional" : ""}`} placeholder={yearOptional ? "Year?" : "YYYY"}
          keyboardType="number-pad" maxLength={4} placeholderTextColor="rgba(121,81,94,0.6)" style={[styles.input, { flex: 1.4 }]}
          value={value.year} onChangeText={(t) => onChange({ ...value, year: digits(t) })} />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export const formStyles = StyleSheet.create({
  section: { fontFamily: theme.fonts.display, fontSize: 22, color: theme.colors.deepBurgundy },
  muted: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.mutedRose, lineHeight: 20 },
  body: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.charcoal, lineHeight: 22 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "rgba(121,81,94,0.2)" },
  link: { fontFamily: theme.fonts.medium, fontSize: 15, color: theme.colors.metallicCrimson },
  danger: { fontFamily: theme.fonts.medium, fontSize: 15, color: "#A30E19" },
});

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 52 },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, fontFamily: theme.fonts.display, fontSize: 22, color: theme.colors.deepBurgundy },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  input: {
    minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    paddingHorizontal: 14, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
  error: { fontFamily: theme.fonts.body, fontSize: 13, color: "#A30E19" },
  chip: {
    minHeight: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)",
    justifyContent: "center", backgroundColor: "#fff",
  },
  chipOn: { borderColor: theme.colors.metallicCrimson, backgroundColor: theme.colors.softBlush },
  chipText: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.charcoal },
  chipTextOn: { fontFamily: theme.fonts.medium, color: theme.colors.deepBurgundy },
  avatar: { backgroundColor: "#E0466F", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#fff", fontFamily: theme.fonts.display },
  banner: { borderRadius: 12, padding: 12 },
});
