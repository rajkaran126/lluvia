/** Journal calendar: which days have entries, and the entries for a chosen day. */
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { isoDate, journalError, moodInfo, newId, parseIso, typeLabel } from "@/lib/journal";
import { JournalGate } from "@/lib/journalLock";
import { useEntries, useJournalCalendar } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { useVault } from "@/lib/vault";

function Calendar() {
  const router = useRouter();
  const vault = useVault();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState(() => isoDate(new Date()));
  const start = month, end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const cal = useJournalCalendar(isoDate(start), isoDate(end));
  const day = useEntries({ from: selected, to: selected, limit: 50 });
  const byDay = new Map((cal.data?.days ?? []).map((d) => [d.date, d]));
  const gridStart = new Date(start.getFullYear(), start.getMonth(), 1 - ((start.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
  const today = isoDate(new Date());

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 16 }}>
      <View style={formStyles.rowBetween}>
        <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} accessibilityRole="button"
          accessibilityLabel="Previous month" style={styles.nav}><Text style={styles.navText}>‹</Text></Pressable>
        <Text style={styles.month} accessibilityRole="header" accessibilityLiveRegion="polite">
          {month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </Text>
        <Pressable onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} accessibilityRole="button"
          accessibilityLabel="Next month" style={styles.nav}><Text style={styles.navText}>›</Text></Pressable>
      </View>
      <Banner tone="error" text={cal.isError ? journalError(cal.error) : null} />
      <Card style={{ padding: 10 }}>
        <View style={{ flexDirection: "row" }} importantForAccessibility="no-hide-descendants">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <Text key={i} style={styles.weekday}>{d}</Text>)}
        </View>
        <View style={styles.grid}>
          {cells.map((d) => {
            const key = isoDate(d);
            const info = byDay.get(key);
            const outside = d.getMonth() !== month.getMonth();
            const isSel = key === selected;
            const n = info?.entry_count ?? 0;
            return (
              <Pressable key={key} onPress={() => { setSelected(key); if (outside) setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}
                accessibilityRole="button" accessibilityState={{ selected: isSel }}
                accessibilityLabel={`${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}, ${n ? `${n} ${n === 1 ? "entry" : "entries"}` : "no entries"}`}
                style={[styles.cell, outside && { opacity: 0.35 }, isSel && styles.cellOn, key === today && !isSel && styles.today]}>
                <Text style={[styles.dayNum, isSel && { color: "#fff" }]}>{d.getDate()}</Text>
                {n > 0 && <View style={[styles.dot, isSel && { backgroundColor: "#fff" }]} />}
                {info?.moods.length ? <Text style={{ fontSize: 11 }}>{moodInfo(info.moods[info.moods.length - 1]).emoji}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      </Card>

      <View style={formStyles.rowBetween}>
        <Text style={formStyles.section}>{parseIso(selected).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</Text>
      </View>
      {day.isLoading ? <ActivityIndicator color={theme.colors.metallicCrimson} /> : (
        <Card style={{ gap: 2 }}>
          {(day.data?.items ?? []).length === 0 && <Text style={formStyles.muted}>No entries on this day.</Text>}
          {(day.data?.items ?? []).map((e, i, arr) => {
            const title = e.sealed ? "Sealed letter" : e.is_vault
              ? vault.decrypt(e.id, e.vault_ciphertext, e.vault_nonce)?.title || (vault.unlocked ? typeLabel(e.entry_type) : "Locked entry")
              : e.title || typeLabel(e.entry_type);
            return (
              <Pressable key={e.id} onPress={() => router.push({ pathname: "/journal/[id]", params: { id: e.id } })} accessibilityRole="button"
                style={[{ paddingVertical: 10, minHeight: 44 }, i < arr.length - 1 && formStyles.divider]}>
                <Text style={styles.entryTitle} numberOfLines={1}>{e.is_vault ? "🔒 " : ""}{title}</Text>
                <Text style={formStyles.muted}>{typeLabel(e.entry_type)}{e.moods.length ? ` · ${e.moods.map((m) => moodInfo(m).emoji).join("")}` : ""}</Text>
              </Pressable>
            );
          })}
          <MetallicButton label="Write for this day" style={{ marginTop: 10 }}
            onPress={() => router.push({ pathname: "/journal/[id]", params: { id: newId(), new: "1", date: selected } })} />
        </Card>
      )}
    </ScrollView>
  );
}

export default function CalendarScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }}>
      <JournalGate>
        <ScreenHeader title="Journal calendar" />
        <Calendar />
      </JournalGate>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nav: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  navText: { fontSize: 26, color: theme.colors.metallicCrimson },
  month: { fontFamily: theme.fonts.medium, fontSize: 17, color: theme.colors.deepBurgundy },
  weekday: { flex: 1, textAlign: "center", fontFamily: theme.fonts.semibold, fontSize: 12, color: theme.colors.mutedRose },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 6 },
  cell: { width: `${100 / 7 - 1}%`, margin: "0.5%", minHeight: 48, borderRadius: 10, alignItems: "center", paddingVertical: 4, gap: 2 },
  cellOn: { backgroundColor: theme.colors.metallicCrimson },
  today: { borderWidth: 1, borderColor: theme.colors.metallicCrimson },
  dayNum: { fontFamily: theme.fonts.medium, fontSize: 13, color: theme.colors.deepBurgundy },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: theme.colors.metallicCrimson },
  entryTitle: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
});
