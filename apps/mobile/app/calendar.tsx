import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { CalendarItem, OccasionKind } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card } from "@/components/ui";
import { errorMessage, isoDate, monthName, parseIso } from "@/lib/circle";
import { useCalendar } from "@/lib/queries";
import { theme } from "@/lib/theme";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export default function CalendarScreen() {
  const router = useRouter();
  const today = useMemo(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }, []);
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [kind, setKind] = useState<OccasionKind | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const gridStart = addDays(month, -((month.getDay() + 6) % 7));
  const gridEnd = addDays(gridStart, 41);
  const cal = useCalendar({ start: isoDate(gridStart), end: isoDate(gridEnd), kind: kind ?? undefined });
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of cal.data?.items ?? []) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [cal.data]);
  const inMonth = (cal.data?.items ?? []).filter((it) => parseIso(it.date).getMonth() === month.getMonth()
    && (!selected || it.date === selected));

  const shift = (n: number) => { setSelected(null); setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1)); };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScreenHeader title="Calendar" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60 }}>
        <View style={formStyles.rowBetween}>
          <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={12} style={styles.nav}>
            <Ionicons name="chevron-back" size={22} color={theme.colors.deepBurgundy} />
          </Pressable>
          <Text style={formStyles.section} accessibilityRole="header" accessibilityLiveRegion="polite">
            {monthName(month.getMonth() + 1)} {month.getFullYear()}
          </Text>
          <Pressable onPress={() => shift(1)} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={12} style={styles.nav}>
            <Ionicons name="chevron-forward" size={22} color={theme.colors.deepBurgundy} />
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label="All" selected={!kind} onPress={() => setKind(null)} />
          <Chip label="Birthdays" selected={kind === "birthday"} onPress={() => setKind("birthday")} />
          <Chip label="Anniversaries" selected={kind === "anniversary"} onPress={() => setKind("anniversary")} />
          <Chip label="Other" selected={kind === "custom"} onPress={() => setKind("custom")} />
        </View>

        <Card style={{ padding: 10 }}>
          <View style={styles.week}>{WEEKDAYS.map((w, i) => <Text key={i} style={styles.weekday} importantForAccessibility="no">{w}</Text>)}</View>
          <View style={styles.grid}>
            {Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)).map((d) => {
              const key = isoDate(d);
              const count = byDay.get(key)?.length ?? 0;
              const outside = d.getMonth() !== month.getMonth();
              const isToday = key === isoDate(today);
              const isSel = key === selected;
              return (
                <Pressable key={key} style={styles.cell} disabled={outside}
                  onPress={() => setSelected(isSel ? null : key)}
                  accessibilityRole="button" accessibilityState={{ selected: isSel, disabled: outside }}
                  accessibilityLabel={`${d.getDate()} ${monthName(d.getMonth() + 1)}${count ? `, ${count} ${count === 1 ? "occasion" : "occasions"}` : ""}`}>
                  <View style={[styles.day, isToday && styles.today, isSel && styles.selected]}>
                    <Text style={[styles.dayText, outside && { opacity: 0.35 }, isToday && { color: "#fff" }]}>{d.getDate()}</Text>
                  </View>
                  {count > 0 && !outside && <View style={styles.dot} />}
                </Pressable>
              );
            })}
          </View>
        </Card>

        <Banner tone="error" text={cal.isError ? errorMessage(cal.error) : null} />
        {cal.isLoading ? <ActivityIndicator color={theme.colors.metallicCrimson} /> : (
          <Card style={{ gap: 2 }}>
            <Text style={formStyles.section}>{selected ? parseIso(selected).toDateString() : "This month"}</Text>
            {inMonth.length === 0 ? (
              <Text style={formStyles.muted}>Nothing here.</Text>
            ) : inMonth.map((it) => (
              <Pressable key={it.occasion_id} disabled={!it.contact_id}
                onPress={() => it.contact_id && router.push({ pathname: "/contact/[id]", params: { id: it.contact_id } })}
                accessibilityRole={it.contact_id ? "button" : "text"}
                style={[formStyles.rowBetween, { paddingVertical: 10 }, formStyles.divider]}>
                <View style={styles.dateBadge}>
                  <Text style={styles.dateNum}>{parseIso(it.date).getDate()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={formStyles.body}>{it.title}</Text>
                  {it.years !== null && it.kind !== "custom" && (
                    <Text style={formStyles.muted}>{it.kind === "birthday" ? `Turns ${it.years}` : `${it.years} years`}</Text>
                  )}
                </View>
                {it.contact_id && <Ionicons name="chevron-forward" size={18} color={theme.colors.mutedRose} />}
              </Pressable>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  nav: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  week: { flexDirection: "row" },
  weekday: { flex: 1, textAlign: "center", fontFamily: theme.fonts.semibold, fontSize: 12, color: theme.colors.mutedRose, paddingVertical: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, height: 46, alignItems: "center", justifyContent: "center" },
  day: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  today: { backgroundColor: theme.colors.metallicCrimson },
  selected: { borderWidth: 2, borderColor: theme.colors.metallicCrimson },
  dayText: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.deepBurgundy },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: theme.colors.metallicCrimson, marginTop: 1 },
  dateBadge: { width: 40, height: 40, borderRadius: 10, backgroundColor: theme.colors.softBlush, alignItems: "center", justifyContent: "center" },
  dateNum: { fontFamily: theme.fonts.display, fontSize: 18, color: theme.colors.deepBurgundy },
});
