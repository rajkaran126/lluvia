import { Ionicons } from "@expo/vector-icons";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card } from "@/components/ui";
import { theme } from "@/lib/theme";

type Item = { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; phase: number };

// §7.4 Create menu. Each item becomes tappable when its module ships.
const ITEMS: Item[] = [
  { icon: "create-outline", label: "New diary entry", phase: 3 },
  { icon: "mic-outline", label: "Voice diary entry", phase: 3 },
  { icon: "camera-outline", label: "Photo diary entry", phase: 3 },
  { icon: "lock-closed-outline", label: "Private letter", phase: 3 },
  { icon: "sparkles-outline", label: "AI greeting", phase: 4 },
  { icon: "image-outline", label: "Greeting card", phase: 4 },
  { icon: "alarm-outline", label: "Reminder", phase: 4 },
  { icon: "globe-outline", label: "Surprise website", phase: 6 },
  { icon: "musical-notes-outline", label: "Voice greeting", phase: 6 },
  { icon: "gift-outline", label: "Digital gift", phase: 6 },
  { icon: "hourglass-outline", label: "Time capsule", phase: 8 },
  { icon: "mail-outline", label: "Invitation", phase: 6 },
];

export default function CreateScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Text style={styles.title} accessibilityRole="header">Create</Text>
        <Text style={styles.subtitle}>Everything you'll be able to make with LLUVIA. Items light up as each part is built.</Text>
        <Card style={{ paddingVertical: 4 }}>
          {ITEMS.map((item, i) => (
            <View
              key={item.label}
              style={[styles.row, i < ITEMS.length - 1 && styles.divider]}
              accessible
              accessibilityLabel={`${item.label}. Not available yet, planned for phase ${item.phase}.`}
              accessibilityState={{ disabled: true }}
            >
              <Ionicons name={item.icon} size={22} color={theme.colors.mutedRose} />
              <Text style={styles.label}>{item.label}</Text>
              <Text style={styles.soon}>SOON</Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.deepBurgundy },
  subtitle: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.mutedRose },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "rgba(121,81,94,0.2)" },
  label: { flex: 1, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal },
  soon: {
    fontFamily: theme.fonts.semibold, fontSize: 10, letterSpacing: 1, color: theme.colors.mutedRose,
    backgroundColor: theme.colors.softBlush, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: "hidden",
  },
});
