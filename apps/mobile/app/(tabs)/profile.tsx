import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { UsageMeter } from "@lluvia/contracts";
import { Card, Eyebrow, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { Banner } from "@/components/form";
import { invalidateIntelligence, keys, useEntitlements, usePreferences, useProfile } from "@/lib/queries";
import { isDemoMode, signOut } from "@/lib/session";
import { theme } from "@/lib/theme";

function Meter({ label, meter }: { label: string; meter: UsageMeter }) {
  const pct = meter.limit ? Math.min(1, meter.used / meter.limit) : 0;
  return (
    <View style={{ gap: 6 }} accessible accessibilityLabel={`${label}: ${meter.used} of ${meter.limit}`}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={styles.body}>{label}</Text>
        <Text style={styles.muted}>{meter.used} / {meter.limit}</Text>
      </View>
      <View style={styles.track}>
        <LinearGradient {...theme.gradient("metallicCrimson")} style={{ width: `${pct * 100}%`, height: "100%", borderRadius: 4 }} />
      </View>
    </View>
  );
}

function AISettings() {
  const router = useRouter();
  const qc = useQueryClient();
  const prefs = usePreferences();
  const update = useMutation({
    mutationFn: (v: boolean) => api.me.updatePreferences({ memory_ai_enabled: v }),
    onSuccess: (p) => { qc.setQueryData(keys.preferences, p); void invalidateIntelligence(qc); },
  });
  if (!prefs.data) return null;
  return (
    <Card style={{ gap: 12 }}>
      <Eyebrow>AI &amp; memories</Eyebrow>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.body}>Let AI use my memories</Text>
          <Text style={styles.muted}>For greetings and Muse, only memories you've marked “AI may use this”.</Text>
        </View>
        <Switch value={prefs.data.memory_ai_enabled} onValueChange={(v) => update.mutate(v)} disabled={update.isPending}
          accessibilityLabel="Let AI use my memories" trackColor={{ true: theme.colors.metallicCrimson, false: "#E8D6DC" }} />
      </View>
      <Banner tone="error" text={errorMessage(update.error)} />
      <Text style={styles.muted}>
        Journal AI is {prefs.data.journal_ai_enabled ? "on" : "off"}. Change it, and your writing style, in Settings on the web.
      </Text>
      <View style={{ flexDirection: "row", gap: 20 }}>
        <Pressable onPress={() => router.push("/memories")} accessibilityRole="link" hitSlop={8}><Text style={styles.link}>Memories</Text></Pressable>
        <Pressable onPress={() => router.push("/muse")} accessibilityRole="link" hitSlop={8}><Text style={styles.link}>Muse</Text></Pressable>
      </View>
    </Card>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const profile = useProfile();
  const ent = useEntitlements();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Text style={styles.title} accessibilityRole="header">Profile</Text>
        {profile.data && (
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <LinearGradient {...theme.gradient("metallicRosePink")} style={styles.avatar}>
              <Text style={styles.avatarText}>{(profile.data.display_name || "?").charAt(0).toUpperCase()}</Text>
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{profile.data.display_name || "Your account"}</Text>
              <Text style={styles.muted}>{profile.data.timezone.replace(/_/g, " ")}</Text>
              {isDemoMode && <Text style={[styles.muted, { color: theme.colors.metallicCrimson }]}>Demo account</Text>}
            </View>
          </Card>
        )}
        {ent.data && (
          <Card style={{ gap: 14 }}>
            <Eyebrow>{ent.data.plan === "plus" ? "LLUVIA Plus" : "LLUVIA Free"}</Eyebrow>
            <Meter label="People in your Circle" meter={ent.data.contacts} />
            <Meter label="AI greetings this month" meter={ent.data.ai_greetings_this_month} />
            <Meter label="Surprise pages this month" meter={ent.data.surprise_pages_this_month} />
            <Text style={styles.muted}>Your plan follows your account on every device.</Text>
            <Pressable onPress={() => router.push("/billing")} accessibilityRole="button"><Text style={styles.link}>Plan, usage &amp; billing</Text></Pressable>
          </Card>
        )}
        <AISettings />
        <Text style={styles.muted}>
          Other privacy settings, devices and account deletion are available in LLUVIA on the web today and arrive in the app with the next release.
        </Text>
        <SecondaryButton
          label="Sign out"
          onPress={async () => {
            await signOut();
            router.replace("/sign-in");
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.deepBurgundy },
  name: { fontFamily: theme.fonts.display, fontSize: 22, color: theme.colors.deepBurgundy },
  body: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.charcoal },
  muted: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.mutedRose },
  link: { fontFamily: theme.fonts.medium, fontSize: 15, color: theme.colors.metallicCrimson },
  avatar: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: theme.fonts.display, fontSize: 26, color: "#fff" },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.colors.softBlush, overflow: "hidden" },
});
