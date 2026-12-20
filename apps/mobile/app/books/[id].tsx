import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { theme } from "@/lib/theme";

const fmt = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" });

export default function BookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const r = useQuery({ queryKey: ["advanced", "book", id, "render"], queryFn: () => api.books.render(id) });
  const b = r.data?.book;
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={b?.title ?? "Memory book"} />
      <ScrollView contentContainerStyle={{ padding: 24, gap: 18, paddingBottom: 80 }}>
        {r.isError && <Banner tone="error" text={errorMessage(r.error)} />}
        {b && (
          <View style={{ alignItems: "center", paddingVertical: 32, gap: 6 }}>
            <Text style={styles.cover} accessibilityRole="header">{b.title}</Text>
            {b.subtitle ? <Text style={formStyles.muted}>{b.subtitle}</Text> : null}
          </View>
        )}
        {r.data?.chapters.map((ch, i) => (
          <View key={i} style={{ gap: 16 }}>
            <Text style={styles.chapter} accessibilityRole="header">{ch.title}</Text>
            {ch.entries.map((e) => (
              <View key={e.id} style={{ gap: 6 }}>
                <Text style={formStyles.muted}>{fmt(e.date)}</Text>
                {e.title ? <Text style={styles.entryTitle}>{e.title}</Text> : null}
                <Text style={styles.text}>{e.text}</Text>
                {b?.include_photos && e.photos.map((u, k) => (
                  <Image key={k} source={{ uri: u }} style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 10 }} accessibilityLabel={`Photo from ${e.title || fmt(e.date)}`} />
                ))}
              </View>
            ))}
            {ch.memories.map((m) => <View key={m.id}><Text style={styles.entryTitle}>{m.title}</Text>{m.body ? <Text style={styles.text}>{m.body}</Text> : null}</View>)}
          </View>
        ))}
        {(r.data?.unavailable ?? 0) > 0 && <Text style={formStyles.muted}>{r.data!.unavailable} entries are no longer available and are left out.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  cover: { fontFamily: theme.fonts.display, fontSize: 34, color: theme.colors.deepBurgundy, textAlign: "center" },
  chapter: { fontFamily: theme.fonts.display, fontSize: 26, color: theme.colors.deepBurgundy, textAlign: "center", marginTop: 12 },
  entryTitle: { fontFamily: theme.fonts.display, fontSize: 20, color: theme.colors.deepBurgundy },
  text: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 25, color: theme.colors.charcoal },
});
