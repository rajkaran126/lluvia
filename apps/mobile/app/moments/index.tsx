import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Pill } from "@/components/celebrations";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useMoments, useMomentsStatus } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function MomentsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const pages = useMoments();
  const status = useMomentsStatus();
  const u = status.data?.usage;
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Surprise pages" right={
        <Pressable onPress={() => router.push("/moments/new")} accessibilityRole="button" accessibilityLabel="Create a surprise page" hitSlop={10}>
          <Text style={formStyles.link}>New</Text>
        </Pressable>} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={pages.isRefetching} onRefresh={() => void invalidateCelebrations(qc)} />}>
        <Text style={formStyles.body}>A little website for someone: a cake to blow out, a gift to unwrap, your story, a wall of wishes. They open a private link — no account needed.</Text>
        {u && <Text style={formStyles.muted}>Published this month: {u.used} of {u.limit}. A page counts once, the first time you publish it.</Text>}
        {pages.isError && <Banner tone="error" text={errorMessage(pages.error)} />}
        {pages.data?.length === 0 && (
          <Card style={{ gap: 10 }}>
            <Text style={formStyles.section}>No surprise pages yet</Text>
            <MetallicButton label="Choose a template" onPress={() => router.push("/moments/new")} />
          </Card>
        )}
        {pages.data?.map((p) => (
          <Pressable key={p.id} onPress={() => router.push({ pathname: "/moments/[id]", params: { id: p.id } })} accessibilityRole="button"
            accessibilityLabel={`${p.title}. ${p.status === "published" ? "Live" : p.status}. Edit`}>
            <Card style={{ gap: 6 }}>
              <View style={formStyles.rowBetween}>
                <Text style={styles.title} numberOfLines={2}>{p.title}</Text>
                <Pill text={p.status === "published" ? "Live" : p.status === "draft" ? "Draft" : "Unpublished"} strong={p.status === "published"} />
              </View>
              <Text style={formStyles.muted}>{[p.contact_name ? `For ${p.contact_name}` : null, `${p.section_count} sections`, p.has_password ? "Password" : null].filter(Boolean).join(" · ")}</Text>
              {p.pending_messages > 0 && <Text style={formStyles.link}>{p.pending_messages} message{p.pending_messages === 1 ? "" : "s"} to review</Text>}
              {p.rsvps > 0 && <Text style={formStyles.muted}>{p.rsvps} RSVP{p.rsvps === 1 ? "" : "s"}</Text>}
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
