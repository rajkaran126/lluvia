import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Linking, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { ConsentLink, JobCreate, Recurrence } from "@lluvia/contracts";
import { Banner, Chip, DateFields, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateFlow, keys, useChannels, useConsents, useContact, useGreeting, usePreferences, useProfile } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { whatsappUrl } from "@/lib/wishes";

type Kind = "custom_reminder" | "journal_reminder" | "greeting_reminder" | "greeting_delivery";
const digits = (s: string) => s.replace(/\D/g, "");
const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = [
  { n: 1, short: "Mon", long: "Monday" }, { n: 2, short: "Tue", long: "Tuesday" }, { n: 3, short: "Wed", long: "Wednesday" },
  { n: 4, short: "Thu", long: "Thursday" }, { n: 5, short: "Fri", long: "Friday" }, { n: 6, short: "Sat", long: "Saturday" },
  { n: 7, short: "Sun", long: "Sunday" },
];
const REPEAT_LABELS: Record<Recurrence, string> = { none: "Once", daily: "Every day", weekly: "Every week", monthly: "Every month", yearly: "Every year" };

function toParts(iso: string) {
  const [year, month, day] = iso.split("-");
  return { day, month, year };
}

function ConsentBox({ contactId, phone }: { contactId: string | null; phone: string }) {
  const qc = useQueryClient();
  const consents = useConsents();
  const [link, setLink] = useState<ConsentLink | null>(null);
  const [copied, setCopied] = useState(false);
  const match = consents.data?.find((c) => digits(phone).length >= 8 && digits(c.address).endsWith(digits(phone).slice(-9)));
  const request = useMutation({
    mutationFn: () => api.flow.requestConsent({ contact_id: contactId!, phone }),
    onSuccess: (out) => { setLink(out); void qc.invalidateQueries({ queryKey: keys.consents }); },
  });
  if (match?.status === "granted") return <Banner tone="success" text="They've agreed to WhatsApp messages from LLUVIA." />;
  return (
    <Card style={{ gap: 10 }}>
      <Text style={formStyles.muted}>
        Automated WhatsApp messages come from LLUVIA's business number, not from you, and only after the person agrees.
        {match ? ` Status: ${match.status === "pending" ? "waiting for them" : match.status}.` : ""}
      </Text>
      {!contactId && <Text style={formStyles.muted}>Link this greeting to someone in My Circle to ask for their agreement.</Text>}
      {contactId && !link && digits(phone).length >= 8 && (
        <SecondaryButton label={match ? "Make a new consent link" : "Make a consent link"} onPress={() => !request.isPending && request.mutate()} />
      )}
      {link && (
        <View style={{ gap: 8 }}>
          <Text style={formStyles.muted}>Send them this yourself. LLUVIA doesn't message them to ask.</Text>
          <Text style={styles.mono} selectable>{link.link}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <SecondaryButton label={copied ? "Copied" : "Copy message"} onPress={async () => { await Clipboard.setStringAsync(link.share_text); setCopied(true); }} />
            <SecondaryButton label="Share in WhatsApp" onPress={() => void Linking.openURL(whatsappUrl(link.share_text, phone)).catch(() => undefined)} />
          </View>
        </View>
      )}
      <Banner text={errorMessage(request.error)} tone="error" />
    </Card>
  );
}

export default function NewScheduleScreen() {
  const params = useLocalSearchParams<{ greeting?: string; kind?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const profile = useProfile();
  const prefs = usePreferences();
  const channels = useChannels();
  const greeting = useGreeting(params.greeting);
  const contact = useContact(greeting.data?.contact_id ?? undefined);
  const forGreeting = Boolean(params.greeting);

  const [kind, setKind] = useState<Kind>(forGreeting ? "greeting_reminder" : params.kind === "journal_reminder" ? "journal_reminder" : "custom_reminder");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const now = new Date();
  const [date, setDate] = useState({ day: pad(now.getDate()), month: pad(now.getMonth() + 1), year: String(now.getFullYear()) });
  const [time, setTime] = useState(`${pad((now.getHours() + 1) % 24)}:00`);
  const [recurrence, setRecurrence] = useState<Recurrence>(params.kind === "journal_reminder" ? "daily" : "none");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [address, setAddress] = useState("");
  const [approval, setApproval] = useState(false);
  const [done, setDone] = useState(false);
  const keyRef = useRef(newIdempotencyKey());

  const occasion = contact.data?.occasions.find((o) => o.id === greeting.data?.occasion_id);
  const dateSet = useRef(false);
  useEffect(() => {
    if (!dateSet.current && occasion?.next_date) { dateSet.current = true; setDate(toParts(occasion.next_date)); }
  }, [occasion]);
  useEffect(() => {
    const opts = channel === "email" ? contact.data?.emails : contact.data?.phones;
    setAddress(opts?.[0] ?? "");
  }, [channel, contact.data]);
  useEffect(() => { setApproval(recurrence !== "none"); }, [recurrence]);
  useEffect(() => { if (kind === "journal_reminder" && recurrence === "none") setRecurrence("daily"); }, [kind, recurrence]);

  const ch = channels.data;
  const allowRepeat = ch?.recurring_on_plan ?? false;
  const onPlan = ch?.automated_delivery_on_plan ?? false;
  const info = ch ? ch[channel] : undefined;
  const isoDate = `${date.year}-${pad(Number(date.month) || 0)}-${pad(Number(date.day) || 0)}`;
  const timeOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) && !Number.isNaN(new Date(`${isoDate}T00:00:00`).getTime());

  const create = useMutation({
    mutationFn: () => {
      const common = { local_time: time, start_date: isoDate, recurrence, weekdays: recurrence === "weekly" ? weekdays : [] };
      let body: JobCreate;
      if (kind === "greeting_delivery") {
        body = { ...common, kind, greeting_id: params.greeting!, contact_id: greeting.data?.contact_id ?? null, channel,
          recipient_address: address.trim(), timezone: profile.data?.timezone ?? null, requires_approval: approval };
      } else if (kind === "greeting_reminder") {
        body = { ...common, kind, greeting_id: params.greeting!, contact_id: greeting.data?.contact_id ?? null, note: note.trim() || null, timezone: null };
      } else if (kind === "journal_reminder") {
        body = { ...common, kind, title: title.trim() || null, timezone: null };
      } else {
        body = { ...common, kind, title: title.trim(), note: note.trim() || null, timezone: null };
      }
      return api.flow.create(body, keyRef.current);
    },
    onSuccess: () => { setDone(true); void invalidateFlow(qc); },
    onError: (e) => { if ((e as { status?: number }).status) keyRef.current = newIdempotencyKey(); },
  });

  const canSave = timeOk && dateOk && (kind !== "custom_reminder" || title.trim().length > 0)
    && (kind !== "greeting_delivery" || (onPlan && Boolean(info?.available) && address.trim().length > 3))
    && (recurrence !== "weekly" || allowRepeat);

  const repeatOptions: Recurrence[] = kind === "journal_reminder" ? ["daily", "weekly", "monthly"] : ["none", "yearly", "monthly", "weekly", "daily"];
  const addressOptions = channel === "email" ? contact.data?.emails ?? [] : contact.data?.phones ?? [];

  if (done) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <ScreenHeader title="Scheduled" />
        <View style={{ padding: 20, gap: 14 }}>
          <Text style={formStyles.body}>
            {kind === "greeting_delivery"
              ? approval ? "Scheduled. We'll ask you to approve it before it goes out." : "Scheduled. You can follow it in Flow."
              : "Reminder scheduled. It will appear in Notifications at that time."}
          </Text>
          {kind === "greeting_delivery" && info?.simulated && (
            <Banner text="Development mode: this server records the message locally instead of sending it. Its status will say “simulated”." />
          )}
          <MetallicButton label="Open Flow" onPress={() => router.replace("/flow")} />
          <SecondaryButton label="Done" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={forGreeting ? "Schedule greeting" : "New reminder"} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="What to schedule">
          <Text style={styles.label}>What to schedule</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {forGreeting ? (
              <>
                <Chip label="Remind me to send it" selected={kind === "greeting_reminder"} onPress={() => setKind("greeting_reminder")} />
                <Chip label={`Send it for me${onPlan ? "" : " (Plus)"}`} selected={kind === "greeting_delivery"} onPress={() => setKind("greeting_delivery")} />
              </>
            ) : (
              <>
                <Chip label="Reminder" selected={kind === "custom_reminder"} onPress={() => setKind("custom_reminder")} />
                <Chip label="Diary reminder" selected={kind === "journal_reminder"} onPress={() => setKind("journal_reminder")} />
              </>
            )}
          </View>
        </View>

        {kind === "journal_reminder" && prefs.data && !prefs.data.notifications.journal_reminders && (
          <Banner text="Diary reminders are switched off in your notification settings, so this one won't notify you until you turn them on." />
        )}
        {kind === "journal_reminder" && (
          <Text style={formStyles.muted}>The notification only says it's time to write. It never shows anything from your diary.</Text>
        )}

        {kind === "custom_reminder" && (
          <>
            <Field label="Remind me to…" value={title} onChangeText={setTitle} maxLength={120} placeholder="e.g. Call Amma" />
            <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} multiline />
          </>
        )}
        {kind === "greeting_reminder" && (
          <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} multiline placeholder="e.g. Call after lunch" />
        )}

        {kind === "greeting_delivery" && (
          !onPlan ? (
            <Banner text="Automated sending by email or WhatsApp is part of LLUVIA Plus. You can still schedule a reminder and send it yourself." />
          ) : ch ? (
            <View style={{ gap: 12 }}>
              <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Send by">
                <Text style={styles.label}>Send by</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {(["email", "whatsapp"] as const).map((c) => (
                    <Chip key={c} label={`${c === "email" ? "Email" : "WhatsApp"}${!ch[c].available ? " (not set up)" : ch[c].simulated ? " (simulated)" : ""}`}
                      selected={channel === c} onPress={ch[c].available ? () => setChannel(c) : undefined} />
                  ))}
                </View>
                {info?.reason && <Text style={formStyles.muted}>{info.reason}</Text>}
              </View>
              {addressOptions.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {addressOptions.map((a) => <Chip key={a} label={a} selected={address === a} onPress={() => setAddress(a)} />)}
                </ScrollView>
              )}
              <Field label={channel === "email" ? "Their email" : "Their WhatsApp number"} value={address} onChangeText={setAddress}
                keyboardType={channel === "email" ? "email-address" : "phone-pad"} autoCapitalize="none" autoComplete="off"
                placeholder={channel === "email" ? "name@example.com" : "+91 98765 43210"} />
              {channel === "whatsapp" && <ConsentBox contactId={greeting.data?.contact_id ?? null} phone={address} />}
              {channel === "whatsapp" && (greeting.data?.body.length ?? 0) > 900 && (
                <Banner tone="error" text="This greeting is longer than 900 characters, which is too long for an automated WhatsApp message." />
              )}
              <Text style={formStyles.muted}>Cards aren't attached yet. Scheduled sends carry the greeting text.</Text>
            </View>
          ) : null
        )}

        <DateFields label={recurrence === "none" ? "Date" : "Starting"} value={date} onChange={setDate} yearOptional={false}
          error={!dateOk && date.year.length === 4 ? "Enter a real date." : null} />
        <Field label="Time (24-hour, HH:MM)" value={time} onChangeText={setTime} maxLength={5} keyboardType="numbers-and-punctuation"
          placeholder="09:00" error={time.length >= 4 && !timeOk ? "Use HH:MM, for example 18:30." : null}
          hint={`In your timezone (${profile.data?.timezone.replace(/_/g, " ") ?? "…"}).`} />

        <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Repeat">
          <Text style={styles.label}>Repeat</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {repeatOptions.map((r) => (
              <Chip key={r} label={`${REPEAT_LABELS[r]}${r !== "none" && !allowRepeat ? " (Plus)" : ""}`} selected={recurrence === r}
                onPress={r === "none" || allowRepeat ? () => setRecurrence(r) : undefined} />
            ))}
          </View>
          {!allowRepeat && <Text style={formStyles.muted}>Repeating schedules are part of LLUVIA Plus.</Text>}
        </View>
        {recurrence === "weekly" && (
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>On</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {WEEKDAYS.map((d) => {
                const on = weekdays.includes(d.n);
                return <Chip key={d.n} label={d.short} selected={on} onPress={() => setWeekdays(on ? weekdays.filter((w) => w !== d.n) : [...weekdays, d.n].sort())} />;
              })}
            </View>
            <Text style={formStyles.muted}>None chosen means the same weekday as the start date.</Text>
          </View>
        )}

        {kind === "greeting_delivery" && onPlan && (
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Ask me before each send</Text>
              <Text style={formStyles.muted}>You'll get a notification to approve it first.</Text>
            </View>
            <Switch value={approval} onValueChange={setApproval} accessibilityLabel="Ask me before each send"
              trackColor={{ true: theme.colors.metallicCrimson, false: "#E8D6DC" }} />
          </Card>
        )}

        <Banner text={errorMessage(create.error)} tone="error" />
        <MetallicButton label="Schedule" busy={create.isPending} disabled={!canSave} onPress={() => create.mutate()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  mono: { fontFamily: "monospace", fontSize: 12, color: theme.colors.charcoal, backgroundColor: theme.colors.softBlush, padding: 10, borderRadius: 8 },
});
