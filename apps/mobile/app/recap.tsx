import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { theme } from "@/lib/theme";

/** Your year with someone, from what you saved and made — never from the diary. */
export default function RecapScreen() {
  const { contact } = useLocalSearchParams<{ contact: string }>();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const recap = useQuery({ queryKey: ["advanced", "recap", contact, year], queryFn: () => api.replay.recap(contact, year), enabled: Boolean(contact) });
  const r = recap.data;
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={r ? `Your ${r.year} with ${r.contact_name.split(" ")[0]}` : "Year recap"} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 64 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => <Chip key={y} label={String(y)} selected={year === y} onPress={() => setYear(y)} />)}
        </ScrollView>
        {recap.isError && <Banner tone="error" text={errorMessage(recap.error)} />}
        {r && (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {([["Memories", r.memories.length], ["Greetings", r.greetings], ["Surprises", r.surprise_pages.length], ["Rituals kept", r.rituals_done]] as const).map(([l, v]) => (
                <Card key={l} style={{ minWidth: "45%", flexGrow: 1, alignItems: "center", gap: 2 }}>
                  <Text style={styles.big}>{v}</Text><Text style={formStyles.muted}>{l}</Text>
                </Card>
              ))}
            </View>
            {r.memories.map((m) => <Card key={m.id} style={{ gap: 4 }}><Text style={styles.title}>{m.title}</Text>{m.body ? <Text style={formStyles.body}>{m.body}</Text> : null}</Card>)}
            {r.surprise_pages.map((p) => <Text key={`p-${p}`} style={formStyles.body}>Surprise page: {p}</Text>)}
            {r.gifts_given.map((g) => <Text key={`g-${g}`} style={formStyles.body}>Gift: {g}</Text>)}
            <Text style={formStyles.muted}>A written story of your year together is on the web (LLUVIA Plus).</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
  big: { fontFamily: theme.fonts.display, fontSize: 30, color: theme.colors.deepBurgundy },
});
