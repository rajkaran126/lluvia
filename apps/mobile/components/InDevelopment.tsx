import { Ionicons } from "@expo/vector-icons";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Eyebrow } from "@/components/ui";
import { theme } from "@/lib/theme";

export function InDevelopment({
  icon, module, tagline, summary, phase, plannedActions,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  module: string;
  tagline: string;
  summary: string;
  phase: number;
  plannedActions?: string[];
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 18, alignItems: "center" }}>
        <View style={styles.badge}>
          <Ionicons name={icon} size={40} color={theme.colors.metallicCrimson} />
        </View>
        <Eyebrow>{`${module} · In development`}</Eyebrow>
        <Text style={styles.title} accessibilityRole="header">{tagline}</Text>
        <Text style={styles.body}>{summary}</Text>
        {plannedActions && (
          <Card style={{ alignSelf: "stretch", gap: 10 }}>
            {plannedActions.map((a) => (
              <View key={a} style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                <View style={styles.dot} />
                <Text style={styles.item}>{a}</Text>
              </View>
            ))}
          </Card>
        )}
        <Text style={styles.phase}>Planned for build phase {phase}. Nothing here is available yet.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  badge: { width: 88, height: 88, borderRadius: 44, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", marginTop: 24, ...theme.shadow },
  title: { fontFamily: theme.fonts.display, fontSize: 28, textAlign: "center", color: theme.colors.deepBurgundy },
  body: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 24, textAlign: "center", color: theme.colors.charcoal },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.metallicCrimson },
  item: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.deepBurgundy, flex: 1 },
  phase: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.mutedRose, textAlign: "center" },
});
