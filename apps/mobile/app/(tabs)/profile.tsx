import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { UsageMeter } from "@lluvia/contracts";
import { Card, Eyebrow, SecondaryButton } from "@/components/ui";
import { useEntitlements, useProfile } from "@/lib/queries";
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
          </Card>
        )}
        <Text style={styles.muted}>
          Privacy settings, devices and account deletion are available in LLUVIA on the web today and arrive in the app with the next release.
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
  avatar: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: theme.fonts.display, fontSize: 26, color: "#fff" },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.colors.softBlush, overflow: "hidden" },
});
