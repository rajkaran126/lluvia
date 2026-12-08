import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { EntryListQuery, EntryType, MoodKind } from "@lluvia/contracts";
import { Banner, Chip, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { blocksText, docToBlocks } from "@/lib/blocks";
import { LETTER_TYPES, dayLabel, isoDate, journalError, moodInfo, newId, promptForDay, typeLabel } from "@/lib/journal";
import { JournalGate } from "@/lib/journalLock";
import { journalSync, type LocalEntry } from "@/lib/journalSync";
import { useEntries, useOnThisDay, usePreferences } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { useJournalPending } from "@/lib/useJournalSync";
import { useVault } from "@/lib/vault";

type Filter = "all" | "favourites" | "letters" | "photos" | "voice" | "vault";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" }, { value: "favourites", label: "Favourites" }, { value: "letters", label: "Letters" },
  { value: "photos", label: "Photos" }, { value: "voice", label: "Voice" }, { value: "vault", label: "Vault" },
];

function filterQuery(f: Filter): EntryListQuery {
  switch (f) {
    case "favourites": return { favourite: true };
    case "photos": return { has: "photo" };
    case "voice": return { has: "audio" };
    case "vault": return { vault: "only" };
    default: return {};
  }
}

interface Row {
  id: string; date: string; title: string; excerpt: string | null; moods: MoodKind[]; localOnly?: boolean;
  vault: boolean; sealed?: boolean; photos: number; audio: number; type: EntryType;
}

function useLocalDrafts(): LocalEntry[] {
  const engine = journalSync();
  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [drafts, setDrafts] = useState<LocalEntry[]>([]);
  useEffect(() => { void engine.localEntries().then((r) => setDrafts(r.filter((x) => !x.deleted))); }, [engine, snap]);
  return drafts;
}

function JournalList() {
  const router = useRouter();
  const vault = useVault();
  const prefs = usePreferences();
  const { pending, offline } = useJournalPending();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 250); return () => clearTimeout(t); }, [search]);

  const entries = useEntries({ ...filterQuery(filter), q: q || undefined, limit: 100 });
  // The server can't search Vault entries (it only has ciphertext): while the Vault is unlocked they're
  // fetched without the search words and matched on this phone.
  const searchVault = Boolean(q) && vault.unlocked;
  const vaultEntries = useEntries({ ...filterQuery(filter), vault: "only", limit: 100 }, searchVault);
  const onThisDay = useOnThisDay();
  const drafts = useLocalDrafts();
  const hidePreviews = prefs.data?.hide_journal_previews ?? true;

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const serverIds = new Set(entries.data?.items.map((e) => e.id));
    for (const d of drafts) {
      if (d.baseVersion !== null || serverIds.has(d.id)) continue;
      const f = d.fields;
      const p = f.is_vault ? vault.decrypt(d.id, f.vault_ciphertext ?? null, f.vault_nonce ?? null) : null;
      const title = f.is_vault ? p?.title ?? (vault.unlocked ? "" : "Locked entry") : f.title ?? "";
      if (q && !title.toLowerCase().includes(q.toLowerCase())) continue;
      out.push({ id: d.id, date: f.entry_date, title: title || typeLabel(f.entry_type ?? "daily"), excerpt: null, moods: [],
        localOnly: true, vault: Boolean(f.is_vault), photos: 0, audio: 0, type: f.entry_type ?? "daily" });
    }
    for (const e of entries.data?.items ?? []) {
      if (filter === "letters" && !LETTER_TYPES.includes(e.entry_type)) continue;
      let title = e.title ?? "";
      if (e.is_vault) title = vault.decrypt(e.id, e.vault_ciphertext, e.vault_nonce)?.title ?? (vault.unlocked ? "" : "Locked entry");
      out.push({
        id: e.id, date: e.entry_date, type: e.entry_type, vault: e.is_vault, sealed: e.sealed, moods: e.moods,
        photos: e.photo_count, audio: e.audio_count,
        title: e.sealed ? "Sealed letter" : title || typeLabel(e.entry_type),
        excerpt: e.sealed ? `Opens ${e.unlock_at ? new Date(e.unlock_at).toLocaleDateString() : "later"}` : e.is_vault || hidePreviews ? null : e.excerpt,
      });
    }
    if (searchVault) {
      const seen = new Set(out.map((x) => x.id));
      const needle = q.toLowerCase();
      for (const e of vaultEntries.data?.items ?? []) {
        if (seen.has(e.id) || e.sealed) continue;
        if (filter === "letters" && !LETTER_TYPES.includes(e.entry_type)) continue;
        const p = vault.decrypt(e.id, e.vault_ciphertext, e.vault_nonce);
        if (!p || !`${p.title ?? ""}
${blocksText(docToBlocks(p.body))}
${p.tags.join(" ")}`.toLowerCase().includes(needle)) continue;
        out.push({ id: e.id, date: e.entry_date, type: e.entry_type, vault: true, moods: e.moods, photos: e.photo_count,
          audio: e.audio_count, title: p.title || typeLabel(e.entry_type), excerpt: null });
      }
    }
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }, [entries.data, vaultEntries.data, searchVault, drafts, vault, q, filter, hidePreviews]);

  const startNew = (params: Record<string, string> = {}) =>
    router.push({ pathname: "/journal/[id]", params: { id: newId(), new: "1", date: isoDate(new Date()), ...params } });

  const header = (
    <View style={{ gap: 14, paddingBottom: 8 }}>
      <View style={formStyles.rowBetween}>
        <Text style={styles.title} accessibilityRole="header">My Journal</Text>
        <View style={{ flexDirection: "row", gap: 16 }}>
          <Pressable onPress={() => router.push("/journal/calendar")} accessibilityRole="button" accessibilityLabel="Journal calendar" hitSlop={10}>
            <Ionicons name="calendar-outline" size={25} color={theme.colors.metallicCrimson} />
          </Pressable>
          <Pressable onPress={() => router.push("/journal/moods")} accessibilityRole="button" accessibilityLabel="Moods" hitSlop={10}>
            <Ionicons name="happy-outline" size={25} color={theme.colors.metallicCrimson} />
          </Pressable>
          <Pressable onPress={() => router.push("/journal/privacy")} accessibilityRole="button" accessibilityLabel="Vault, lock and privacy" hitSlop={10}>
            <Ionicons name="lock-closed-outline" size={25} color={theme.colors.metallicCrimson} />
          </Pressable>
        </View>
      </View>
      {pending > 0 && (
        <Text style={formStyles.muted} accessibilityLiveRegion="polite">
          {offline ? `Offline · ${pending} saved on this phone` : `${pending} waiting to sync`}
        </Text>
      )}
      <Card style={{ gap: 10 }}>
        <Text style={styles.eyebrow}>TODAY&apos;S REFLECTION</Text>
        <Text style={styles.prompt}>{promptForDay()}</Text>
        <MetallicButton label="Start writing" onPress={() => startNew()} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label="+ Gratitude" onPress={() => startNew({ type: "gratitude" })} />
          <Chip label="+ Letter to future me" onPress={() => startNew({ type: "future_letter" })} />
          <Chip label="+ Unsent letter" onPress={() => startNew({ type: "unsent_letter" })} />
          {vault.status?.configured && <Chip label="+ Vault entry" onPress={() => startNew({ vault: "1" })} />}
        </View>
        <Text style={formStyles.muted}>Private to you. Saves as you type and works offline.</Text>
      </Card>
      {onThisDay.data?.enabled && onThisDay.data.items.length > 0 && (
        <Card style={{ gap: 6 }}>
          <Text style={styles.eyebrow}>ON THIS DAY</Text>
          {onThisDay.data.items.slice(0, 3).map((it) => (
            <Pressable key={it.entry.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/journal/[id]", params: { id: it.entry.id } })}>
              <Text style={formStyles.muted}>{it.years_ago === 1 ? "1 year ago" : `${it.years_ago} years ago`}</Text>
              <Text style={styles.rowTitle}>{it.entry.title || typeLabel(it.entry.entry_type)}</Text>
            </Pressable>
          ))}
        </Card>
      )}
      <View style={styles.search}>
        <Ionicons name="search" size={18} color={theme.colors.mutedRose} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search words and titles" accessibilityLabel="Search your journal"
          placeholderTextColor="rgba(121,81,94,0.6)" style={styles.searchInput} returnKeyType="search" />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {FILTERS.map((f) => <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />)}
      </View>
      {q && vault.status?.configured ? (
        <Text style={formStyles.muted}>
          {vault.unlocked ? "Your 100 most recent Vault entries are searched on this phone." : "Unlock your Vault to search its entries too."}
        </Text>
      ) : null}
    </View>
  );

  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.id}
      contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
      ListHeaderComponent={header}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={entries.isRefetching} onRefresh={() => { void entries.refetch(); void journalSync().flush(); }}
        tintColor={theme.colors.metallicCrimson} />}
      renderItem={({ item, index }) => (
        <Pressable onPress={() => router.push({ pathname: "/journal/[id]", params: { id: item.id } })} accessibilityRole="button"
          accessibilityLabel={`${dayLabel(item.date)}. ${item.title}${item.vault ? ", Private Vault" : ""}${item.localOnly ? ", on this phone, not synced yet" : ""}`}
          style={({ pressed }) => [styles.row, index < rows.length - 1 && formStyles.divider, pressed && { backgroundColor: "rgba(255,229,236,0.5)" }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={formStyles.muted}>{dayLabel(item.date)}</Text>
            {item.moods.slice(-2).map((m, i) => <Text key={i} importantForAccessibility="no">{moodInfo(m).emoji}</Text>)}
            {item.vault && <Ionicons name="lock-closed" size={13} color={theme.colors.metallicCrimson} />}
            {item.photos > 0 && <Ionicons name="image-outline" size={14} color={theme.colors.mutedRose} />}
            {item.audio > 0 && <Ionicons name="mic-outline" size={14} color={theme.colors.mutedRose} />}
            {item.localOnly && <Text style={styles.badge}>On this phone</Text>}
          </View>
          <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
          {item.excerpt ? <Text style={formStyles.muted} numberOfLines={2}>{item.excerpt}</Text> : null}
        </Pressable>
      )}
      ListEmptyComponent={
        entries.isLoading ? <ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 24 }} />
          : entries.isError ? <Banner tone="info" text={journalError(entries.error, "Your entries couldn't be loaded.")} />
            : (
              <Card style={{ alignItems: "center", gap: 6 }}>
                <Text style={formStyles.section}>{q || filter !== "all" ? "Nothing matches" : "A quiet page"}</Text>
                <Text style={[formStyles.muted, { textAlign: "center" }]}>
                  {q || filter !== "all" ? "Try another search or filter." : "Your first entry is just for you."}
                </Text>
              </Card>
            )
      }
    />
  );
}

export default function JournalScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <JournalGate><JournalList /></JournalGate>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.deepBurgundy },
  eyebrow: { fontFamily: theme.fonts.semibold, fontSize: 12, letterSpacing: 1.8, color: theme.colors.metallicCrimson },
  prompt: { fontFamily: theme.fonts.display, fontSize: 22, lineHeight: 30, color: theme.colors.deepBurgundy },
  search: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, borderRadius: 12, borderWidth: 1,
    borderColor: "rgba(121,81,94,0.2)", backgroundColor: "#fff", paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal, minHeight: 44 },
  row: { paddingVertical: 12, gap: 3, minHeight: 64 },
  rowTitle: { fontFamily: theme.fonts.medium, fontSize: 17, color: theme.colors.deepBurgundy },
  badge: { fontFamily: theme.fonts.medium, fontSize: 11, color: theme.colors.deepBurgundy, backgroundColor: theme.colors.softBlush,
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: "hidden" },
});
