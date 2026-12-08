/**
 * Moods (spec §14): only what the person records. Descriptive counts — LLUVIA doesn't score, interpret or
 * diagnose moods, and they never influence suggestions.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { MoodPicker } from "@/components/journal/MoodPicker";
import { Card } from "@/components/ui";
import { api } from "@/lib/api";
import { MOODS, isoDate, journalError, moodInfo, newId } from "@/lib/journal";
import { JournalGate } from "@/lib/journalLock";
import { journalSync } from "@/lib/journalSync";
import { invalidateJournal, useMoodOverview, useMoods } from "@/lib/queries";
import { theme } from "@/lib/theme";

type Period = "week" | "month";

function range(period: Period, anchor: Date): [Date, Date] {
  if (period === "week") {
    const s = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7));
    return [s, new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6)];
  }
  return [new Date(anchor.getFullYear(), anchor.getMonth(), 1), new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)];
}
const shift = (period: Period, a: Date, n: number) =>
  period === "week" ? new Date(a.getFullYear(), a.getMonth(), a.getDate() + 7 * n) : new Date(a.getFullYear(), a.getMonth() + n, 1);

function Moods() {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [start, end] = range(period, anchor);
  const s = isoDate(start), e = isoDate(end);
  const overview = useMoodOverview(s, e);
  const moods = useMoods(s, e);
  const byDay = useMemo(() => new Map((overview.data?.days ?? []).map((d) => [d.date, d.moods])), [overview.data]);

  const title = period === "month" ? start.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : `${start.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${end.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
  const total = overview.data?.total ?? 0;
  const max = Math.max(1, ...Object.values(overview.data?.counts ?? {}).map((n) => n ?? 0));
  const gridStart = period === "week" ? start : new Date(start.getFullYear(), start.getMonth(), 1 - ((start.getDay() + 6) % 7));
  const days = Array.from({ length: period === "week" ? 7 : 42 },
    (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));

  const remove = (id: string) => Alert.alert("Delete this mood?", "It's removed from your moods on every device.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: async () => {
      setError(null);
      try { await api.moods.remove(id); void invalidateJournal(qc); } catch (err) { setError(journalError(err)); }
    } },
  ]);

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 16 }}>
      <Text style={formStyles.muted}>
        Only what you record. LLUVIA doesn&apos;t analyse or diagnose your moods, and they never affect suggestions.
      </Text>
      <Card>
        <MoodPicker onSave={async (c) => {
          await journalSync().recordMood({ id: newId(), ...c, recorded_at: new Date().toISOString(), local_date: isoDate(new Date()) });
          await journalSync().flush();
          void invalidateJournal(qc);
          setSaved(`Saved: ${c.custom_label ?? moodInfo(c.mood).label}.`);
        }} />
        {saved && <Text style={[formStyles.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{saved}</Text>}
      </Card>

      <View style={formStyles.rowBetween}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip label="Week" selected={period === "week"} onPress={() => setPeriod("week")} />
          <Chip label="Month" selected={period === "month"} onPress={() => setPeriod("month")} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable onPress={() => setAnchor(shift(period, anchor, -1))} accessibilityRole="button" accessibilityLabel={`Previous ${period}`} style={styles.nav}>
            <Text style={styles.navText}>‹</Text>
          </Pressable>
          <Pressable onPress={() => setAnchor(shift(period, anchor, 1))} accessibilityRole="button" accessibilityLabel={`Next ${period}`} style={styles.nav}>
            <Text style={styles.navText}>›</Text>
          </Pressable>
        </View>
      </View>
      <Text style={styles.period} accessibilityRole="header" accessibilityLiveRegion="polite">{title}</Text>
      <Banner tone="error" text={overview.isError ? journalError(overview.error) : error} />

      <Card style={{ padding: 10 }}>
        <View style={styles.week} importantForAccessibility="no-hide-descendants">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <Text key={i} style={styles.weekday}>{d}</Text>)}
        </View>
        <View style={styles.grid}>
          {days.map((d) => {
            const key = isoDate(d);
            const list = byDay.get(key) ?? [];
            const last = list[list.length - 1];
            const outside = period === "month" && d.getMonth() !== start.getMonth();
            return (
              <View key={key} style={[styles.cell, { backgroundColor: last ? `${moodInfo(last).colour}26` : "rgba(255,229,236,0.35)" },
                outside && { opacity: 0.3 }]} accessible
                accessibilityLabel={`${d.toLocaleDateString(undefined, { day: "numeric", month: "long" })}: ${list.length ? list.map((m) => moodInfo(m).label).join(", ") : "no mood recorded"}`}>
                <Text style={styles.dayNum}>{d.getDate()}</Text>
                <Text style={{ fontSize: 13 }}>{list.slice(-2).map((m) => moodInfo(m).emoji).join("")}</Text>
              </View>
            );
          })}
        </View>
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={styles.label}>{total} {total === 1 ? "mood" : "moods"} recorded</Text>
        {total === 0 ? <Text style={formStyles.muted}>Nothing recorded in this {period}.</Text> : MOODS.filter((m) => overview.data?.counts[m.value]).map((m) => {
          const n = overview.data!.counts[m.value]!;
          const avg = overview.data!.average_intensity[m.value];
          return (
            <View key={m.value} style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessible
              accessibilityLabel={`${m.label}: ${n} ${n === 1 ? "time" : "times"}${avg ? `, average intensity ${avg.toFixed(1)} of 5` : ""}`}>
              <Text style={[formStyles.body, { width: 118 }]}>{m.emoji} {m.label}</Text>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: m.colour, width: `${(n / max) * 100}%`, minWidth: 6 }} />
              </View>
              <Text style={formStyles.body}>{n}</Text>
            </View>
          );
        })}
      </Card>

      {(moods.data?.length ?? 0) > 0 && (
        <Card style={{ gap: 4 }}>
          <Text style={styles.label}>Recorded</Text>
          {moods.data!.slice().reverse().map((m, i, arr) => (
            <View key={m.id} style={[formStyles.rowBetween, { paddingVertical: 8 }, i < arr.length - 1 && formStyles.divider]}>
              <View style={{ flex: 1 }}>
                <Text style={formStyles.body}>
                  {moodInfo(m.mood).emoji} {m.custom_label ?? moodInfo(m.mood).label}{m.intensity ? ` · ${m.intensity}/5` : ""}
                </Text>
                <Text style={[formStyles.muted, { fontSize: 13 }]}>
                  {new Date(m.recorded_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  {m.note ? ` · ${m.note}` : ""}
                </Text>
              </View>
              <Pressable onPress={() => remove(m.id)} accessibilityRole="button" accessibilityLabel="Delete this mood" hitSlop={8}>
                <Text style={formStyles.danger}>Delete</Text>
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

export default function MoodsScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }}>
      <JournalGate>
        <ScreenHeader title="Moods" />
        <Moods />
      </JournalGate>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nav: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  navText: { fontSize: 26, color: theme.colors.metallicCrimson },
  period: { fontFamily: theme.fonts.medium, fontSize: 17, color: theme.colors.deepBurgundy, textAlign: "center" },
  label: { fontFamily: theme.fonts.medium, fontSize: 15, color: theme.colors.deepBurgundy },
  week: { flexDirection: "row" },
  weekday: { flex: 1, textAlign: "center", fontFamily: theme.fonts.semibold, fontSize: 12, color: theme.colors.mutedRose },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 6 },
  cell: { width: `${100 / 7 - 1}%`, margin: "0.5%", minHeight: 48, borderRadius: 8, alignItems: "center", paddingVertical: 4 },
  dayNum: { fontFamily: theme.fonts.body, fontSize: 12, color: theme.colors.deepBurgundy },
});
