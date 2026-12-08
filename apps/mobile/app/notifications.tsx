import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { AppNotification } from "@lluvia/contracts";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { Card } from "@/components/ui";
import { api } from "@/lib/api";
import { keys, useNotifications } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { relativeTime, routeForLink } from "@/lib/wishes";

export default function NotificationsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const list = useNotifications();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.notifications });
  const read = useMutation({ mutationFn: (id: string) => api.notifications.read(id), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.notifications.remove(id), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => api.notifications.readAll(), onSuccess: refresh });

  const open = (n: AppNotification) => {
    if (!n.read_at) read.mutate(n.id);
    const href = routeForLink(n.link);
    if (href) router.push(href);
  };
  const unread = list.data?.unread ?? 0;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Notifications" right={unread > 0 ? (
        <Pressable onPress={() => readAll.mutate()} accessibilityRole="button" hitSlop={10}><Text style={formStyles.link}>Mark all read</Text></Pressable>
      ) : undefined} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void refresh()} />}>
        <Text style={formStyles.muted} accessibilityLiveRegion="polite">{unread === 0 ? "You're all caught up." : `${unread} unread`}</Text>
        {list.isError && <Banner tone="error" text="Couldn't load notifications. Pull down to try again." />}
        {list.data?.items.length === 0 && <Text style={formStyles.body}>No notifications yet. Reminders you schedule in Flow appear here.</Text>}
        {list.data?.items.map((n) => (
          <Card key={n.id} style={[{ gap: 6 }, !n.read_at && { borderColor: theme.colors.metallicRoseGold }]}>
            <Pressable onPress={() => open(n)} accessibilityRole="button" accessibilityLabel={`${n.read_at ? "" : "Unread. "}${n.title}. ${n.body}`}
              style={{ gap: 4 }}>
              <View style={formStyles.rowBetween}>
                <Text style={[styles.title, !n.read_at && { fontFamily: theme.fonts.semibold }]} numberOfLines={2}>{n.title}</Text>
                {!n.read_at && <View style={styles.dot} />}
              </View>
              {n.body ? <Text style={formStyles.body}>{n.body}</Text> : null}
              <Text style={formStyles.muted}>{relativeTime(n.created_at)}</Text>
            </Pressable>
            <View style={{ flexDirection: "row", gap: 18 }}>
              {!n.read_at && <Pressable onPress={() => read.mutate(n.id)} accessibilityRole="button"><Text style={formStyles.link}>Mark read</Text></Pressable>}
              <Pressable onPress={() => remove.mutate(n.id)} accessibilityRole="button" accessibilityLabel={`Delete notification: ${n.title}`}>
                <Text style={formStyles.danger}>Delete</Text>
              </Pressable>
            </View>
          </Card>
        ))}
        <Text style={formStyles.muted}>Read notifications are kept for 180 days, unread ones for a year.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { flex: 1, fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.metallicCrimson },
});
