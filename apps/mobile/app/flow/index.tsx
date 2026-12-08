import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ChannelInfo, ScheduledJob } from "@lluvia/contracts";
import { DELIVERY_STATUS_LABELS, JOB_STATUS_LABELS } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { UsageLine } from "@/components/wishes";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateFlow, keys, useChannels, useConsents, useDeliveries, useJobs } from "@/lib/queries";
import { disablePush, enablePush, isPushOn } from "@/lib/push";
import { theme } from "@/lib/theme";
import { formatInZone } from "@/lib/wishes";

const KIND_LABELS: Record<ScheduledJob["kind"], string> = {
  occasion_reminder: "Occasion reminder", journal_reminder: "Diary reminder", custom_reminder: "Reminder",
  greeting_reminder: "Greeting reminder", greeting_delivery: "Automated send",
};
const REPEAT: Record<string, string> = { none: "", daily: " · every day", weekly: " · every week", monthly: " · every month", yearly: " · every year" };

function JobRow({ job }: { job: ScheduledJob }) {
  const qc = useQueryClient();
  const router = useRouter();
  const act = useMutation({
    mutationFn: async (a: "approve" | "cancel" | "remove") => {
      if (a === "approve") await api.flow.approve(job.id);
      else if (a === "cancel") await api.flow.cancel(job.id);
      else await api.flow.remove(job.id);
    },
    onSuccess: () => void invalidateFlow(qc),
    onError: (e) => Alert.alert("Couldn't update", errorMessage(e) ?? ""),
  });
  const via = job.kind === "greeting_delivery" ? ` · ${job.channel === "email" ? "Email" : "WhatsApp"} to ${job.recipient_address ?? "—"}` : "";
  return (
    <View style={[styles.row, formStyles.divider]}>
      <View style={formStyles.rowBetween}>
        <Text style={styles.small}>{KIND_LABELS[job.kind].toUpperCase()}</Text>
        <Text style={[styles.status, job.status === "approval_required" && { color: theme.colors.metallicCrimson }, job.status === "failed" && { color: "#A30E19" }]}>
          {JOB_STATUS_LABELS[job.status]}
        </Text>
      </View>
      <Text style={styles.title}>{job.title}</Text>
      <Text style={formStyles.muted}>{formatInZone(job.next_run_at, job.timezone)}{REPEAT[job.recurrence] ?? ""}{via}</Text>
      {job.last_error ? <Text style={[formStyles.muted, { color: "#A30E19" }]}>{job.last_error}</Text> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, marginTop: 4 }}>
        {job.greeting_id && (
          <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/wishes/[id]", params: { id: job.greeting_id! } })}>
            <Text style={formStyles.link}>Open greeting</Text>
          </Pressable>
        )}
        {job.status === "approval_required" && (
          <Pressable accessibilityRole="button" onPress={() => act.mutate("approve")} disabled={act.isPending}>
            <Text style={formStyles.link}>Approve</Text>
          </Pressable>
        )}
        {!job.editable ? (
          <Text style={formStyles.muted}>Change in My Circle</Text>
        ) : ["scheduled", "approval_required", "queued", "draft"].includes(job.status) ? (
          <Pressable accessibilityRole="button" disabled={act.isPending}
            onPress={() => Alert.alert("Cancel this?", "It won't run again.", [{ text: "Keep" }, { text: "Cancel it", style: "destructive", onPress: () => act.mutate("cancel") }])}>
            <Text style={formStyles.danger}>Cancel</Text>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => act.mutate("remove")} disabled={act.isPending}>
            <Text style={formStyles.danger}>Remove</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function channelText(c: ChannelInfo) {
  if (!c.available) return c.reason ?? "Not set up on this server";
  return c.simulated ? "Development simulation — nothing is actually sent" : "Connected";
}

export default function FlowScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"upcoming" | "history">("upcoming");
  const jobs = useJobs({ active: true });
  const deliveries = useDeliveries();
  const channels = useChannels();
  const consents = useConsents();
  const [pushOn, setPushOn] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  useEffect(() => { void isPushOn().then(setPushOn); }, []);

  const push = useMutation({
    mutationFn: async () => {
      if (pushOn) { await disablePush(); return { ok: true as const, off: true }; }
      return { ...(await enablePush()), off: false };
    },
    onSuccess: (r) => {
      if (r.ok) { setPushOn(!r.off); setPushMsg(r.off ? "Push notifications are off on this phone." : "Push notifications are on for this phone."); }
      else setPushMsg(r.message);
    },
    onError: (e) => setPushMsg(errorMessage(e)),
  });
  const forget = useMutation({
    mutationFn: (id: string) => api.flow.withdrawConsent(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.consents }),
  });

  const ch = channels.data;
  const refreshing = jobs.isRefetching || deliveries.isRefetching;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Flow" right={
        <Pressable onPress={() => router.push("/flow/new")} accessibilityRole="button" accessibilityLabel="New reminder" hitSlop={10}>
          <Text style={formStyles.link}>New</Text>
        </Pressable>
      } />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void invalidateFlow(qc)} />}>
        <Text style={formStyles.muted}>Reminders and scheduled greetings. Statuses are exactly what happened — nothing is marked sent until a provider accepts it.</Text>
        <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="tablist">
          <Chip label="Upcoming" selected={tab === "upcoming"} onPress={() => setTab("upcoming")} />
          <Chip label="History" selected={tab === "history"} onPress={() => setTab("history")} />
        </View>

        {tab === "upcoming" ? (
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {jobs.isLoading && <Text style={[formStyles.muted, { padding: 12 }]}>Loading…</Text>}
            {jobs.isError && <Banner tone="error" text="Couldn't load your schedule. Pull down to try again." />}
            {jobs.data?.length === 0 && (
              <View style={{ padding: 12, gap: 10 }}>
                <Text style={formStyles.body}>Nothing scheduled yet.</Text>
                <MetallicButton label="Add a reminder" onPress={() => router.push("/flow/new")} />
              </View>
            )}
            {jobs.data?.map((j) => <JobRow key={j.id} job={j} />)}
          </Card>
        ) : (
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {deliveries.data?.length === 0 && <Text style={[formStyles.muted, { padding: 12 }]}>Nothing has run yet.</Text>}
            {deliveries.data?.map((d) => (
              <View key={d.id} style={[styles.row, formStyles.divider]}>
                <View style={formStyles.rowBetween}>
                  <Text style={styles.title} numberOfLines={1}>{d.job_title ?? "Reminder"}</Text>
                  <Text style={[styles.status, d.status === "failed" && { color: "#A30E19" }]}>
                    {DELIVERY_STATUS_LABELS[d.status]}{d.simulated ? " · simulated" : ""}
                  </Text>
                </View>
                <Text style={formStyles.muted}>
                  {formatInZone(d.occurrence_at)} · {d.channel === "in_app" ? "In the app" : d.channel === "push" ? "Push" : d.channel === "email" ? "Email" : "WhatsApp"}
                  {d.attempts > 1 ? ` · ${d.attempts} tries` : ""}
                </Text>
                {d.error_message ? <Text style={[formStyles.muted, { color: "#A30E19" }]}>{d.error_message}</Text> : null}
              </View>
            ))}
            <Text style={[formStyles.muted, { padding: 12 }]}>“Accepted by provider” means the email or WhatsApp service took the message. It doesn't confirm the person received it.</Text>
          </Card>
        )}

        <Card style={{ gap: 10 }}>
          <Text style={formStyles.section} accessibilityRole="header">Channels</Text>
          <View style={styles.channel}><Text style={styles.label}>In-app notifications</Text><Text style={formStyles.muted}>Connected</Text></View>
          {ch && (
            <>
              <View style={styles.channel}><Text style={styles.label}>Push on this phone</Text><Text style={formStyles.muted}>
                {!ch.push.available ? channelText(ch.push) : pushOn ? "On" : "Off"}</Text></View>
              {ch.push.available && <SecondaryButton label={pushOn ? "Turn off push on this phone" : "Turn on push on this phone"} onPress={() => !push.isPending && push.mutate()} />}
              <Banner text={pushMsg} />
              <View style={styles.channel}><Text style={styles.label}>Email</Text><Text style={formStyles.muted}>{channelText(ch.email)}</Text></View>
              <View style={styles.channel}><Text style={styles.label}>WhatsApp (LLUVIA business sender)</Text><Text style={formStyles.muted}>{channelText(ch.whatsapp)}</Text></View>
              {!ch.automated_delivery_on_plan && <Text style={formStyles.muted}>Automated email and WhatsApp sends are part of LLUVIA Plus.</Text>}
              {ch.automated_delivery_on_plan && <UsageLine usage={ch.deliveries_this_month} label="Automated sends this month" />}
              <Text style={formStyles.muted}>Push previews never include anything from your diary.</Text>
            </>
          )}
        </Card>

        {(consents.data?.length ?? 0) > 0 && (
          <Card style={{ gap: 8 }}>
            <Text style={formStyles.section} accessibilityRole="header">WhatsApp agreements</Text>
            {consents.data!.map((c) => (
              <View key={c.id} style={[formStyles.rowBetween, { paddingVertical: 6 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={formStyles.body}>{c.address}</Text>
                  <Text style={formStyles.muted}>{c.status === "pending" ? "Waiting for them" : c.status === "granted" ? "Agreed" : c.status === "declined" ? "Declined" : "Withdrawn"}</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => forget.mutate(c.id)} disabled={forget.isPending}>
                  <Text style={formStyles.danger}>{c.status === "pending" ? "Withdraw request" : "Forget agreement"}</Text>
                </Pressable>
              </View>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  row: { paddingVertical: 12, paddingHorizontal: 4, gap: 3 },
  small: { fontFamily: theme.fonts.semibold, fontSize: 11, letterSpacing: 1.1, color: theme.colors.mutedRose },
  status: { fontFamily: theme.fonts.medium, fontSize: 13, color: theme.colors.deepBurgundy },
  title: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.charcoal, flexShrink: 1 },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  channel: { gap: 2 },
});
