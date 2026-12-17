import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { MemoryRow } from "@/components/memories";
import { errorMessage } from "@/lib/circle";
import { invalidateIntelligence, useIntelligenceStatus, useMemories, useMemorySearch, usePreferences } from "@/lib/queries";
import { theme } from "@/lib/theme";

function useDebounced(v: string, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export default function MemoriesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ contact?: string }>();
  const status = useIntelligenceStatus();
  const prefs = usePreferences();
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const semantic = Boolean(status.data?.search.available && status.data.advanced_memory_on_plan && dq);
  const list = useMemories({ q: !semantic && dq ? dq : undefined, contact_id: params.contact, limit: 100 });
  const search = useMemorySearch(semantic ? dq : "");
  const items = semantic ? (search.data?.items ?? []) : (list.data?.items ?? []);
  const refresh = () => invalidateIntelligence(qc);

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Memories" right={
        <Pressable onPress={() => router.push({ pathname: "/memories/edit", params: params.contact ? { contact: params.contact } : {} })}
          accessibilityRole="button" accessibilityLabel="Add a memory" hitSlop={10}>
          <Text style={formStyles.link}>Add</Text>
        </Pressable>} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void refresh()} />}>
        <Text style={formStyles.body}>Moments and little facts about the people in your life. Only what you add or approve is kept.</Text>
        {prefs.data && !prefs.data.memory_ai_enabled && (
          <Banner text="AI use of memories is off for your account, so greetings and Muse won't use these." />
        )}
        <TextInput value={q} onChangeText={setQ} placeholder="Search memories" accessibilityLabel="Search memories"
          placeholderTextColor="rgba(121,81,94,0.6)" style={styles.search} returnKeyType="search" />
        <Text style={formStyles.muted}>
          {semantic ? `Searching by meaning${status.data?.search.simulated ? " (development: matches shared words, not meaning)" : ""}.`
            : status.data?.advanced_memory_on_plan ? "Searching by words." : "Searching by words. Plus adds search by meaning."}
          {list.data ? `  ${list.data.total} of ${list.data.limit} memories.` : ""}
        </Text>
        {(list.isError || search.isError) && <Banner tone="error" text={errorMessage(list.error ?? search.error)} />}
        {items.length === 0 && !list.isLoading && (
          <Text style={formStyles.body}>{dq ? "No memories match." : "No memories yet. Add one, or keep a line from your diary."}</Text>
        )}
        {items.map((m) => <MemoryRow key={m.id} m={m} onChanged={() => void refresh()} />)}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  search: {
    minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    paddingHorizontal: 14, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
});
