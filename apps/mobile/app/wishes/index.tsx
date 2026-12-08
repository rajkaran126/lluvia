import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { GREETING_OCCASION_LABELS, GREETING_OCCASIONS } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { AIAvailability, UsageLine } from "@/components/wishes";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, useAIStatus, useCards, useGreetings, useTemplates } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { languageLabel, occasionLabel, relativeTime } from "@/lib/wishes";

type Tab = "greetings" | "cards" | "templates";

export default function WishesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("greetings");
  const [q, setQ] = useState("");
  const [occasion, setOccasion] = useState("");
  const [favourite, setFavourite] = useState(false);
  const ai = useAIStatus();
  const greetings = useGreetings({ q: q.trim() || undefined, occasion: occasion || undefined, favourite: favourite || undefined, limit: 50 });
  const cards = useCards();
  const templates = useTemplates();

  const applyTemplate = useMutation({
    mutationFn: (templateId: string) => api.greetings.create({ template_id: templateId }),
    onSuccess: (g) => { void invalidateWishes(qc); router.push({ pathname: "/wishes/[id]", params: { id: g.id } }); },
    onError: (e) => Alert.alert("Couldn't use template", errorMessage(e) ?? ""),
  });
  const applyCardTemplate = useMutation({
    mutationFn: async (templateId: string) => {
      const t = templates.data?.find((x) => x.id === templateId);
      if (!t?.card_doc) throw new Error("This template has no card design.");
      return api.cards.create({ title: t.title, doc: t.card_doc, template_ref: t.id });
    },
    onSuccess: (c) => { void invalidateWishes(qc); router.push({ pathname: "/cards/[id]", params: { id: c.id } }); },
    onError: (e) => Alert.alert("Couldn't use template", errorMessage(e) ?? (e as Error).message),
  });
  const deleteTemplate = useMutation({
    mutationFn: (id: string) => api.templates.remove(id),
    onSuccess: () => void invalidateWishes(qc),
  });

  const refreshing = greetings.isRefetching || cards.isRefetching || templates.isRefetching;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Wishes" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void invalidateWishes(qc)} />}>
        <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
          <MetallicButton label="New greeting" onPress={() => router.push("/wishes/new")} />
          <SecondaryButton label="New card" onPress={() => router.push("/cards/new")} />
        </View>
        {ai.data && <UsageLine usage={ai.data.usage} />}
        <AIAvailability status={ai.data} />

        <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="tablist">
          <Chip label="Greetings" selected={tab === "greetings"} onPress={() => setTab("greetings")} />
          <Chip label="Cards" selected={tab === "cards"} onPress={() => setTab("cards")} />
          <Chip label="Templates" selected={tab === "templates"} onPress={() => setTab("templates")} />
        </View>

        {tab === "greetings" && (
          <>
            <View style={styles.search}>
              <Ionicons name="search" size={18} color={theme.colors.mutedRose} />
              <TextInput value={q} onChangeText={setQ} placeholder="Search greetings" accessibilityLabel="Search greetings"
                placeholderTextColor="rgba(121,81,94,0.6)" style={styles.searchInput} returnKeyType="search" />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip label="★ Favourites" selected={favourite} onPress={() => setFavourite(!favourite)} />
              <Chip label="All occasions" selected={!occasion} onPress={() => setOccasion("")} />
              {GREETING_OCCASIONS.map((o) => <Chip key={o} label={GREETING_OCCASION_LABELS[o]} selected={occasion === o} onPress={() => setOccasion(o)} />)}
            </ScrollView>
            {greetings.isError && <Banner tone="error" text="Couldn't load greetings. Pull down to try again." />}
            {greetings.data?.items.length === 0 && (
              <Text style={formStyles.muted}>{q || occasion || favourite ? "No greetings match." : "No greetings yet. Write your first one."}</Text>
            )}
            {greetings.data?.items.map((g) => (
              <Pressable key={g.id} onPress={() => router.push({ pathname: "/wishes/[id]", params: { id: g.id } })} accessibilityRole="button"
                accessibilityLabel={`${g.contact_name ?? g.recipient_name ?? "Greeting"}, ${occasionLabel(g.occasion, g.custom_occasion)}${g.is_favourite ? ", favourite" : ""}`}>
                <Card style={{ gap: 6 }}>
                  <View style={formStyles.rowBetween}>
                    <Text style={styles.small}>{occasionLabel(g.occasion, g.custom_occasion).toUpperCase()} · {languageLabel(g.language)}</Text>
                    {g.is_favourite && <Ionicons name="star" size={16} color={theme.colors.metallicCrimson} />}
                  </View>
                  <Text style={styles.title}>{g.contact_name ?? g.recipient_name ?? "Untitled greeting"}</Text>
                  <Text style={formStyles.body} numberOfLines={3}>{g.body || "Empty — tap to write."}</Text>
                  <Text style={formStyles.muted}>
                    Edited {relativeTime(g.updated_at)}{g.scheduled_count > 0 ? ` · ${g.scheduled_count} scheduled` : ""}
                  </Text>
                </Card>
              </Pressable>
            ))}
          </>
        )}

        {tab === "cards" && (
          <>
            {cards.data?.length === 0 && <Text style={formStyles.muted}>No cards yet. Design one from a greeting or start blank.</Text>}
            {cards.data?.map((c) => (
              <Pressable key={c.id} onPress={() => router.push({ pathname: "/cards/[id]", params: { id: c.id } })} accessibilityRole="button">
                <Card style={{ gap: 4 }}>
                  <Text style={styles.title}>{c.title}</Text>
                  <Text style={formStyles.muted}>Edited {relativeTime(c.updated_at)}</Text>
                </Card>
              </Pressable>
            ))}
          </>
        )}

        {tab === "templates" && (
          <>
            {templates.data?.map((t) => (
              <Card key={t.id} style={{ gap: 6 }}>
                <Text style={styles.small}>{t.kind === "card" ? "CARD" : "GREETING"}{t.is_own ? " · YOURS" : ""}{t.occasion ? ` · ${occasionLabel(t.occasion).toUpperCase()}` : ""}</Text>
                <Text style={styles.title}>{t.title}</Text>
                {t.body ? <Text style={formStyles.body} numberOfLines={3}>{t.body}</Text> : null}
                <View style={{ flexDirection: "row", gap: 18, marginTop: 4 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Use template ${t.title}`}
                    onPress={() => (t.kind === "card" ? applyCardTemplate.mutate(t.id) : applyTemplate.mutate(t.id))}>
                    <Text style={formStyles.link}>Use</Text>
                  </Pressable>
                  {t.is_own && (
                    <Pressable accessibilityRole="button" accessibilityLabel={`Delete template ${t.title}`}
                      onPress={() => Alert.alert("Delete this template?", undefined, [{ text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: () => deleteTemplate.mutate(t.id) }])}>
                      <Text style={formStyles.danger}>Delete</Text>
                    </Pressable>
                  )}
                </View>
              </Card>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  small: { fontFamily: theme.fonts.semibold, fontSize: 11, letterSpacing: 1.1, color: theme.colors.mutedRose, flexShrink: 1 },
  title: { fontFamily: theme.fonts.display, fontSize: 19, color: theme.colors.deepBurgundy },
  search: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderRadius: 999, borderWidth: 1,
    borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff", paddingHorizontal: 16,
  },
  searchInput: { flex: 1, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal, minHeight: 44 },
});
