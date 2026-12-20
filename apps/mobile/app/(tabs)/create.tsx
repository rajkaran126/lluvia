import { Ionicons } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card } from "@/components/ui";
import { newId } from "@/lib/journal";
import { theme } from "@/lib/theme";

type Item = { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; href?: () => Href; phase?: number };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const entry = (type: string): Href => ({ pathname: "/journal/[id]", params: { id: newId(), new: "1", date: today(), type } });

// §7.4 Create menu. Items without a destination are planned for a later phase and say so.
const ITEMS: Item[] = [
  { icon: "create-outline", label: "New diary entry", href: () => entry("daily") },
  { icon: "mic-outline", label: "Voice diary entry", href: () => entry("voice") },
  { icon: "camera-outline", label: "Photo diary entry", href: () => entry("photo") },
  { icon: "lock-closed-outline", label: "Private letter", href: () => entry("private_letter") },
  { icon: "sparkles-outline", label: "AI greeting", href: () => "/wishes/new" },
  { icon: "image-outline", label: "Greeting card", href: () => "/cards/new" },
  { icon: "alarm-outline", label: "Reminder", href: () => "/flow/new" },
  { icon: "heart-outline", label: "Memory", href: () => "/memories/edit" },
  { icon: "chatbubble-ellipses-outline", label: "Ask Muse", href: () => "/muse" },
  { icon: "globe-outline", label: "Surprise website", href: () => "/moments/new" },
  { icon: "musical-notes-outline", label: "Voice greeting", href: () => "/voice" },
  { icon: "gift-outline", label: "Digital gift", href: () => "/gifts/new" },
  { icon: "hourglass-outline", label: "Time capsule", href: () => "/capsules" },
  { icon: "repeat-outline", label: "Ritual", href: () => "/rituals" },
  { icon: "mail-outline", label: "Invitation", href: () => ({ pathname: "/moments/new", params: { template: "invitation" } }) },
];

export default function CreateScreen() {
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Text style={styles.title} accessibilityRole="header">Create</Text>
        <Text style={styles.subtitle}>Everything you can make with LLUVIA.</Text>
        <Card style={{ paddingVertical: 4 }}>
          {ITEMS.map((item, i) => {
            const row = [styles.row, i < ITEMS.length - 1 && styles.divider];
            if (item.href) {
              const go = item.href;
              return (
                <Pressable key={item.label} style={({ pressed }) => [...row, pressed && { opacity: 0.7 }]} accessibilityRole="button"
                  onPress={() => router.push(go())}>
                  <Ionicons name={item.icon} size={22} color={theme.colors.metallicCrimson} />
                  <Text style={styles.label}>{item.label}</Text>
                  <Ionicons name="chevron-forward" size={18} color={theme.colors.mutedRose} />
                </Pressable>
              );
            }
            return (
              <View key={item.label} style={row} accessible accessibilityState={{ disabled: true }}
                accessibilityLabel={`${item.label}. Not available yet, planned for phase ${item.phase}.`}>
                <Ionicons name={item.icon} size={22} color={theme.colors.mutedRose} />
                <Text style={[styles.label, { color: theme.colors.mutedRose }]}>{item.label}</Text>
                <Text style={styles.soon}>SOON</Text>
              </View>
            );
          })}
        </Card>
        <Pressable onPress={() => router.push("/wishes")} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>Your greetings and cards</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.metallicCrimson} />
        </Pressable>
        <Pressable onPress={() => router.push("/flow")} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>Flow — scheduled reminders and sends</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.metallicCrimson} />
        </Pressable>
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
  link: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, paddingHorizontal: 4 },
  linkText: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.metallicCrimson },
});
