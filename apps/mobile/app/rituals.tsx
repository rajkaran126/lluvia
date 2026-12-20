import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Ritual, RitualKind } from "@lluvia/contracts";
import { RITUAL_KIND_LABELS } from "@lluvia/contracts";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, useContacts, useEntitlements, useRituals } from "@/lib/queries";
import { theme } from "@/lib/theme";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const cadence = (r: Ritual) => r.recurrence === "weekly" ? `Every ${r.weekdays.map((d) => DAYS[d - 1]).join(", ")}`
  : r.recurrence === "monthly" ? "Every month" : "Every year";

export default function RitualsScreen() {
  const params = useLocalSearchParams<{ contact?: string }>();
  const qc = useQueryClient();
  const ent = useEntitlements();
  const rituals = useRituals(params.contact);
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<RitualKind>("call");
  const [who, setWho] = useState<string | null>(params.contact ?? null);
  const [rec, setRec] = useState<"weekly" | "monthly" | "yearly">("weekly");
  const [days, setDays] = useState<number[]>([7]);
  const [at, setAt] = useState("19:00");
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: () => { setError(null); void invalidateAdvanced(qc); },
    onError: (e) => setError(errorMessage(e)) });
  const onPlan = ent.data?.features.recurring_scheduling;
  const today = new Date();
  const start = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Rituals" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={formStyles.body}>The small things you do again and again — a Sunday call, a monthly thank-you, a yearly tradition. LLUVIA reminds you; no streaks.</Text>
        {error && <Banner tone="error" text={error} />}
        {rituals.data?.map((r) => (
          <Card key={r.id} style={{ gap: 6 }}>
            <Text style={styles.title}>{r.title}</Text>
            <Text style={formStyles.muted}>{RITUAL_KIND_LABELS[r.kind]}{r.contact_name ? ` · ${r.contact_name}` : ""} · {cadence(r)}{r.at ? ` at ${r.at}` : ""}{r.active ? "" : " · paused"}</Text>
            <Text style={formStyles.muted}>{r.last_done_at ? `Last done ${new Date(r.last_done_at).toLocaleDateString()}` : "Not done yet"} · {r.times_done} in all</Text>
            <View style={{ flexDirection: "row", gap: 18, flexWrap: "wrap" }}>
              <Pressable onPress={() => act.mutate(() => api.rituals.done(r.id))} accessibilityRole="button"><Text style={formStyles.link}>Mark done</Text></Pressable>
              <Pressable onPress={() => act.mutate(() => api.rituals.update(r.id, { version: r.version, active: !r.active }))} accessibilityRole="button">
                <Text style={formStyles.link}>{r.active ? "Pause" : "Resume"}</Text></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${r.title}`} onPress={() => Alert.alert("Delete this ritual?", "Its reminders stop.", [
                { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => act.mutate(() => api.rituals.remove(r.id)) }])}>
                <Text style={formStyles.danger}>Delete</Text></Pressable>
            </View>
          </Card>
        ))}
        {ent.data && !onPlan ? <Text style={formStyles.muted}>Rituals repeat, and repeating reminders are part of LLUVIA Plus.</Text> : (
          <Card style={{ gap: 10 }}>
            <Text style={formStyles.section}>Add a ritual</Text>
            <Field label="What" value={title} onChangeText={setTitle} maxLength={120} placeholder="Sunday call with Amma" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(Object.keys(RITUAL_KIND_LABELS) as RitualKind[]).map((k) => <Chip key={k} label={RITUAL_KIND_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />)}
            </View>
            {!params.contact && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="No one in particular" selected={!who} onPress={() => setWho(null)} />
                {contacts.data?.items.map((c) => <Chip key={c.id} label={c.display_name} selected={who === c.id} onPress={() => setWho(c.id)} />)}
              </ScrollView>
            )}
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(["weekly", "monthly", "yearly"] as const).map((x) => <Chip key={x} label={x[0].toUpperCase() + x.slice(1)} selected={rec === x} onPress={() => setRec(x)} />)}
            </View>
            {rec === "weekly" && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {DAYS.map((d, i) => <Chip key={d} label={d} selected={days.includes(i + 1)} onPress={() => setDays(days.includes(i + 1) ? days.filter((x) => x !== i + 1) : [...days, i + 1])} />)}
              </View>
            )}
            <Field label="Remind me at (HH:MM)" value={at} onChangeText={setAt} maxLength={5} keyboardType="numbers-and-punctuation" />
            <MetallicButton label="Add ritual" busy={act.isPending} disabled={!title.trim() || (rec === "weekly" && !days.length) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)}
              onPress={() => act.mutate(async () => { await api.rituals.create({ title: title.trim(), kind, contact_id: who, recurrence: rec,
                weekdays: rec === "weekly" ? days : [], start_date: start, at }); setTitle(""); })} />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
});
