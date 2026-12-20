import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "@lluvia/api-client";
import type { DashboardSummary } from "@lluvia/contracts";
import { GiftIllustration } from "@/components/GiftIllustration";
import { LluviaMark } from "@/components/LluviaMark";
import { Card, Eyebrow, MetallicButton } from "@/components/ui";
import { useDashboard, useNotifications, useProfile } from "@/lib/queries";
import { signOut } from "@/lib/session";
import { theme } from "@/lib/theme";

function greetingFor(timezone?: string) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: timezone }).format(new Date()));
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

function whenLabel(days: number) {
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${days} days`;
}

type IconName = React.ComponentProps<typeof Ionicons>["name"];

function Stat({ icon, value, label, onPress }: { icon: IconName; value: number; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`${value} ${label}`}>
      <Card style={styles.stat}>
        <Ionicons name={icon} size={26} color={theme.colors.metallicCrimson} />
        <Text style={styles.statValue}>{String(value).padStart(2, "0")}</Text>
        <Text style={styles.statLabel}>{label}</Text>
      </Card>
    </Pressable>
  );
}

function Tile({ icon, title, body, onPress }: { icon: IconName; title: string; body: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ width: "48%" }} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}>
      <Card style={{ gap: 6, minHeight: 124 }}>
        <Ionicons name={icon} size={30} color={theme.colors.metallicCrimson} />
        <Text style={styles.tileTitle}>{title}</Text>
        <Text style={styles.tileBody}>{body}</Text>
      </Card>
    </Pressable>
  );
}

function Home({ data, timezone }: { data: DashboardSummary; timezone?: string }) {
  const router = useRouter();
  const firstName = data.display_name.split(" ")[0];
  const hero = data.hero_occasion;

  return (
    <>
      <View>
        <Text style={styles.greeting} accessibilityRole="header">
          {greetingFor(timezone)}{firstName ? `, ${firstName}` : ""} <Text style={{ color: theme.colors.metallicCrimson }}>♡</Text>
        </Text>
        <Text style={styles.subtle}>Your personal celebration space.</Text>
        {data.is_demo_data && (
          <Text style={styles.demo}>You're viewing a fictional demo account. Nothing here is real.</Text>
        )}
      </View>

      <LinearGradient colors={["#FFF5F8", "#FFE5EC", "#FFD6E0"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={{ flex: 1, gap: 6, zIndex: 1 }}>
          <Eyebrow>{hero ? "Upcoming celebration" : "Upcoming celebrations"}</Eyebrow>
          <Text style={styles.heroTitle}>{hero ? hero.title : "Nothing in the next 30 days"}</Text>
          {hero ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Ionicons name="calendar-outline" size={16} color={theme.colors.metallicCrimson} />
              <Text style={styles.body}>{whenLabel(hero.days_until)}</Text>
            </View>
          ) : (
            <Text style={styles.body}>Add the people you love and LLUVIA will remind you in good time.</Text>
          )}
          <MetallicButton
            label={hero ? "Write a greeting  →" : "Add people"}
            onPress={() => (hero
              ? router.push({ pathname: "/wishes/new", params: { ...(hero.contact_id ? { contact: hero.contact_id, occasion: hero.id } : {}), type: hero.kind } })
              : router.push("/circle"))}
            style={{ marginTop: 10 }}
          />
        </View>
        {hero && (
          <View style={styles.gift} pointerEvents="none">
            <GiftIllustration size={150} />
          </View>
        )}
      </LinearGradient>

      <View style={{ flexDirection: "row", gap: 12 }}>
        <Stat icon="people" value={data.stats.circle_count} label="My Circle" onPress={() => router.push("/circle")} />
        <Stat icon="calendar" value={data.stats.upcoming_count} label="Upcoming" onPress={() => router.push("/calendar")} />
        <Stat icon="paper-plane" value={data.stats.scheduled_count} label="Scheduled" onPress={() => router.push("/flow")} />
      </View>

      <Pressable onPress={() => router.push("/journal")} accessibilityRole="button" accessibilityLabel={`My Journal. ${data.journal_prompt}`}>
        <Card style={{ gap: 8 }}>
          <Eyebrow>Today's journal prompt</Eyebrow>
          <Text style={styles.prompt}>{data.journal_prompt}</Text>
          <Text style={[styles.subtle, { color: theme.colors.metallicCrimson }]}>Write privately →</Text>
        </Card>
      </Pressable>

      <Text style={styles.section} accessibilityRole="header">Create something beautiful</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 }}>
        <Tile icon="mail-open-outline" title="LLUVIA Wishes" body="Personalised greetings" onPress={() => router.push("/wishes")} />
        <Tile icon="globe-outline" title="LLUVIA Moments" body="Interactive surprises" onPress={() => router.push("/moments")} />
        <Tile icon="sparkles-outline" title="LLUVIA Muse" body="Your AI companion" onPress={() => router.push("/muse")} />
        <Tile icon="heart-outline" title="LLUVIA Memories" body="Preserve your moments" onPress={() => router.push("/memories")} />
        <Tile icon="gift-outline" title="LLUVIA Gifts" body="Virtual gifts and ideas" onPress={() => router.push("/gifts")} />
        <Tile icon="musical-notes-outline" title="Voice greetings" body="Say it out loud" onPress={() => router.push("/voice")} />
        <Tile icon="hourglass-outline" title="Time capsules" body="Open it later" onPress={() => router.push("/capsules")} />
        <Tile icon="book-outline" title="Memory books" body="Your diary as a book" onPress={() => router.push("/books")} />
      </View>

      {data.upcoming_occasions.length > 1 && (
        <Card style={{ gap: 4 }}>
          <Text style={[styles.section, { marginTop: 0 }]}>Next 30 days</Text>
          {data.upcoming_occasions.map((o) => (
            <View key={o.id} style={styles.row} accessible accessibilityLabel={`${o.title}, ${whenLabel(o.days_until)}`}>
              <LinearGradient {...theme.gradient("metallicRosePink")} style={styles.avatar}>
                <Text style={styles.avatarText}>{(o.contact_name ?? o.title).charAt(0)}</Text>
              </LinearGradient>
              <Text style={[styles.body, { flex: 1 }]} numberOfLines={1}>{o.title}</Text>
              <Text style={[styles.subtle, o.days_until <= 3 && { color: theme.colors.metallicCrimson }]}>{whenLabel(o.days_until)}</Text>
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const dashboard = useDashboard();
  const notifications = useNotifications();
  const unread = notifications.data?.unread ?? 0;
  const profile = useProfile();
  const unauthorised = dashboard.error instanceof ApiError && dashboard.error.status === 401;

  useEffect(() => {
    if (unauthorised) signOut().then(() => router.replace("/sign-in"));
  }, [unauthorised, router]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <LluviaMark size={36} />
          <Text style={styles.wordmark}>LLUVIA</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Pressable onPress={() => router.push("/notifications")} accessibilityRole="button" hitSlop={8}
          accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
          <Ionicons name="notifications-outline" size={26} color={theme.colors.deepBurgundy} />
          {unread > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{unread > 9 ? "9+" : unread}</Text></View>}
        </Pressable>
        <Pressable onPress={() => router.push("/profile")} accessibilityRole="button" accessibilityLabel="Profile">
          <LinearGradient {...theme.gradient("metallicRosePink")} style={styles.headerAvatar}>
            <Text style={styles.avatarText}>{(profile.data?.display_name || "?").charAt(0).toUpperCase()}</Text>
          </LinearGradient>
        </Pressable>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={dashboard.isRefetching} onRefresh={() => { dashboard.refetch(); }} tintColor={theme.colors.metallicCrimson} />}
      >
        {dashboard.isPending ? (
          <ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 80 }} accessibilityLabel="Loading" />
        ) : dashboard.isError ? (
          <Card style={{ alignItems: "center", gap: 12, marginTop: 40 }}>
            <Text style={styles.heroTitle}>We can't reach LLUVIA</Text>
            <Text style={[styles.body, { textAlign: "center" }]}>Check your connection and try again. Nothing you've saved is lost.</Text>
            <MetallicButton label="Try again" onPress={() => dashboard.refetch()} style={{ alignSelf: "center" }} />
          </Card>
        ) : (
          <Home data={dashboard.data} timezone={profile.data?.timezone} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute", top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: "#C9184A", alignItems: "center", justifyContent: "center",
  },
  badgeText: { color: "#fff", fontFamily: theme.fonts.semibold, fontSize: 10 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 8 },
  wordmark: { fontFamily: theme.fonts.display, fontSize: 24, letterSpacing: 3, color: "#A4133C" },
  headerAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  greeting: { fontFamily: theme.fonts.display, fontSize: 30, color: theme.colors.deepBurgundy },
  subtle: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.mutedRose },
  demo: { marginTop: 10, fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.deepBurgundy, backgroundColor: theme.colors.softBlush, padding: 10, borderRadius: 10, overflow: "hidden" },
  hero: { borderRadius: 22, padding: 20, minHeight: 190, flexDirection: "row", overflow: "hidden", borderWidth: 1, borderColor: "#fff", ...theme.shadow },
  heroTitle: { fontFamily: theme.fonts.display, fontSize: 26, color: theme.colors.deepBurgundy, maxWidth: "70%" },
  gift: { position: "absolute", right: -8, bottom: -6 },
  body: { fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.charcoal },
  stat: { alignItems: "center", gap: 2, paddingVertical: 14 },
  statValue: { fontFamily: theme.fonts.display, fontSize: 28, color: theme.colors.deepBurgundy },
  statLabel: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.mutedRose },
  prompt: { fontFamily: theme.fonts.display, fontSize: 20, lineHeight: 27, color: theme.colors.deepBurgundy },
  section: { marginTop: 4, fontFamily: theme.fonts.display, fontSize: 22, color: theme.colors.deepBurgundy },
  tileTitle: { fontFamily: theme.fonts.displaySemibold, fontSize: 16, color: theme.colors.deepBurgundy },
  tileBody: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.mutedRose },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: theme.fonts.display, fontSize: 18, color: "#fff" },
});
