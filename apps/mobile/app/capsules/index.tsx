import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Pill, describeSummary } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, useCapsules, useEntitlements } from "@/lib/queries";
import { theme } from "@/lib/theme";

const parseLocal = (t: string) => {
  const m = t.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isNaN(d.getTime()) ? null : d;
};

export default function CapsulesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const ent = useEntitlements();
  const caps = useCapsules();
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [shared, setShared] = useState(false);
  const at = parseLocal(when);
  const create = useMutation({
    mutationFn: () => api.capsules.create({ title: title.trim(), audience: shared ? "shared" : "private", unlock_at: at!.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    onSuccess: (c) => { void invalidateAdvanced(qc); router.push({ pathname: "/capsules/[id]", params: { id: c.id } }); },
  });
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Time capsules" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={formStyles.body}>Letters, photos, voice notes, short videos and memories that open on a date you choose. Once sealed, not even you can look inside until then.</Text>
        <Text style={formStyles.muted}>Kept closed by LLUVIA&apos;s server — an access rule, not unbreakable encryption.</Text>
        {ent.data && !ent.data.features.time_capsules ? (
          <Card><Text style={formStyles.section}>Time capsules are part of LLUVIA Plus.</Text></Card>
        ) : (
          <Card style={{ gap: 10 }}>
            <Field label="Name" value={title} onChangeText={setTitle} maxLength={80} placeholder="For my 40th birthday" />
            <Field label="Opens on (YYYY-MM-DD HH:MM)" value={when} onChangeText={setWhen} maxLength={16} placeholder="2030-01-01 09:00"
              error={when && !at ? "Use the format 2030-01-01 09:00." : null} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Chip label="For me" selected={!shared} onPress={() => setShared(false)} />
              <Chip label="For someone else" selected={shared} onPress={() => setShared(true)} />
            </View>
            <Banner tone="error" text={errorMessage(create.error)} />
            <MetallicButton label="Create" busy={create.isPending} disabled={!title.trim() || !at} onPress={() => create.mutate()} />
          </Card>
        )}
        {caps.isError && <Banner tone="error" text={errorMessage(caps.error)} />}
        {caps.data?.map((c) => (
          <Pressable key={c.id} onPress={() => router.push({ pathname: "/capsules/[id]", params: { id: c.id } })} accessibilityRole="button">
            <Card style={{ gap: 4 }}>
              <View style={formStyles.rowBetween}>
                <Text style={styles.title}>{c.title}</Text>
                <Pill text={c.is_open ? "Open" : c.status === "sealed" ? "Sealed" : "Draft"} strong={c.is_open} />
              </View>
              <Text style={formStyles.muted}>{c.is_open ? "Opened" : "Opens"} {new Date(c.unlock_at).toLocaleString()}</Text>
              <Text style={formStyles.body}>{describeSummary(c.summary)}</Text>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { flex: 1, fontFamily: theme.fonts.display, fontSize: 19, color: theme.colors.deepBurgundy },
});
