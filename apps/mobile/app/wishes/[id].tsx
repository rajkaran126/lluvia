import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { isVersionConflict, newIdempotencyKey } from "@lluvia/api-client";
import type { Greeting, GreetingTone, GreetingVersion, TransformRequest } from "@lluvia/contracts";
import { GREETING_LANGUAGES, GREETING_TONE_LABELS, GREETING_TONES, JOB_STATUS_LABELS } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { GreetingControls, UsageLine, type GreetingSettings } from "@/components/wishes";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import {
  invalidateWishes, keys, useAIStatus, useCards, useContact, useGreeting, useGreetingVersions, useJobs,
} from "@/lib/queries";
import { theme } from "@/lib/theme";
import { CHANGE_LABELS, formatInZone, languageLabel, occasionLabel, relativeTime, whatsappUrl } from "@/lib/wishes";

type Save = "saved" | "editing" | "saving" | "error";

export default function GreetingScreen() {
  const { id, share } = useLocalSearchParams<{ id: string; share?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const greeting = useGreeting(id);
  const ai = useAIStatus();
  const [showHistory, setShowHistory] = useState(false);
  const versions = useGreetingVersions(id, showHistory);
  const contact = useContact(greeting.data?.contact_id ?? undefined);
  const cards = useCards(id);
  const jobs = useJobs({ active: true });
  const latest = useRef<Greeting | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [text, setText] = useState("");
  const [save, setSave] = useState<Save>("saved");
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [translateTo, setTranslateTo] = useState("hi");
  const [toneTo, setToneTo] = useState<GreetingTone>("poetic");
  const [rewrite, setRewrite] = useState<GreetingSettings | null>(null);
  const [variations, setVariations] = useState<GreetingVersion[] | null>(null);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const accept = useCallback((g: Greeting, replace = true) => {
    latest.current = g;
    qc.setQueryData(keys.greeting(g.id), g);
    if (replace) setText(g.body);
  }, [qc]);

  useEffect(() => {
    if (greeting.data && (!latest.current || latest.current.id !== greeting.data.id)) accept(greeting.data);
  }, [greeting.data, accept]);

  const persist = useCallback(async (body: string) => {
    const cur = latest.current;
    if (!cur || body === cur.body) { setSave("saved"); return; }
    setSave("saving");
    try {
      accept(await api.greetings.update(cur.id, { version: cur.version, body }), false);
      setSave("saved");
      void qc.invalidateQueries({ queryKey: keys.greetingVersions(cur.id) });
    } catch (err) {
      if (isVersionConflict(err)) { accept(err.details.current as Greeting); setConflict(true); setSave("saved"); }
      else setSave("error");
    }
  }, [accept, qc]);

  const onType = (t: string) => {
    setText(t);
    setSave("editing");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(t), 900);
  };
  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await persist(text);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const patch = useMutation({
    mutationFn: async (p: { is_favourite: boolean }) => { await flush(); return api.greetings.update(id, { version: latest.current!.version, ...p }); },
    onSuccess: (g) => { accept(g, false); void invalidateWishes(qc); },
  });
  const transform = useMutation({
    mutationFn: async (req: Omit<TransformRequest, "version">) => {
      await flush();
      return api.greetings.transform(id, { ...req, version: latest.current!.version });
    },
    onSuccess: (out) => { accept(out.greeting); setNotice(out.notice); void invalidateWishes(qc); },
    onError: (e) => { if (isVersionConflict(e)) { accept(e.details.current as Greeting); setConflict(true); } },
  });
  const rewriteKey = useRef<string | null>(null);
  const regenerate = useMutation({
    mutationFn: async () => {
      await flush();
      const g = latest.current!, s = rewrite!;
      rewriteKey.current ??= newIdempotencyKey();
      return api.greetings.generate({ greeting_id: g.id, contact_id: g.contact_id, occasion_id: g.occasion_id, occasion: s.occasion,
        custom_occasion: s.occasion === "custom" ? s.custom_occasion.trim() || null : null, language: s.language, tone: s.tone,
        length: s.length, options: s.options, recipient_name: g.recipient_name, count: 3 }, rewriteKey.current);
    },
    onSuccess: (out) => {
      rewriteKey.current = null;
      accept(out.greeting); setVariations(out.variations); setNotice(out.notice); setRewrite(null); void invalidateWishes(qc);
    },
    onError: (e) => { if ((e as { status?: number }).status) rewriteKey.current = null; },
  });
  const restore = useMutation({
    mutationFn: async (v: GreetingVersion) => { await flush(); return api.greetings.restore(id, v.id); },
    onSuccess: (g) => { accept(g); void invalidateWishes(qc); },
  });
  const remove = useMutation({
    mutationFn: () => api.greetings.remove(id),
    onSuccess: () => { void invalidateWishes(qc); router.back(); },
    onError: (e) => Alert.alert("Couldn't delete", errorMessage(e) ?? ""),
  });

  const g = latest.current ?? greeting.data;
  if (greeting.isError) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <ScreenHeader title="Greeting" />
        <View style={{ padding: 20 }}><Banner text="This greeting isn't here. It may have been deleted on another device." tone="error" /></View>
      </SafeAreaView>
    );
  }
  if (!g) return <SafeAreaView style={styles.screen} edges={["top"]}><ScreenHeader title="Greeting" /></SafeAreaView>;

  const simulated = ai.data?.simulated ?? false;
  const aiReady = ai.data?.available ?? false;
  const busy = transform.isPending || regenerate.isPending || restore.isPending;
  const phone = contact.data?.phones[0];
  const myJobs = (jobs.data ?? []).filter((j) => j.greeting_id === g.id);
  const empty = !text.trim();

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={g.contact_name ?? g.recipient_name ?? "Greeting"} right={
        <View style={{ flexDirection: "row", gap: 14 }}>
          <Pressable onPress={() => patch.mutate({ is_favourite: !g.is_favourite })} accessibilityRole="button"
            accessibilityLabel={g.is_favourite ? "Remove from favourites" : "Add to favourites"} accessibilityState={{ selected: g.is_favourite }} hitSlop={10}>
            <Ionicons name={g.is_favourite ? "star" : "star-outline"} size={22} color={theme.colors.metallicCrimson} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Delete greeting" hitSlop={10}
            onPress={() => Alert.alert("Delete this greeting?", "The greeting and its history are removed. Cards made from it are kept.", [
              { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => remove.mutate() }])}>
            <Ionicons name="trash-outline" size={22} color="#A30E19" />
          </Pressable>
        </View>
      } />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => { if (share === "1") scrollRef.current?.scrollToEnd({ animated: false }); }}>
          <Text style={styles.eyebrow}>{occasionLabel(g.occasion, g.custom_occasion)} · {languageLabel(g.language)} · {GREETING_TONE_LABELS[g.tone]}</Text>
          {conflict && <Banner text="This greeting was changed on another device, so we loaded the latest text. Your earlier wording is in History." />}
          <View style={{ gap: 6 }}>
            <View style={formStyles.rowBetween}>
              <Text style={styles.label} nativeID="greeting-label">Your greeting</Text>
              <Text style={[formStyles.muted, save === "error" && { color: "#A30E19" }]} accessibilityLiveRegion="polite">
                {save === "saving" ? "Saving…" : save === "editing" ? "Editing…" : save === "error" ? "Not saved" : "Saved"}
              </Text>
            </View>
            <TextInput value={text} onChangeText={onType} onBlur={() => void flush()} multiline maxLength={4000}
              accessibilityLabel="Your greeting" accessibilityLabelledBy="greeting-label" placeholder="Write your message…"
              placeholderTextColor="rgba(121,81,94,0.6)" style={styles.editor} textAlignVertical="top" />
            <Text style={[formStyles.muted, { textAlign: "right" }]}>{text.length} / 4000{text.length > 900 ? " · too long for automated WhatsApp" : ""}</Text>
            {save === "error" && <SecondaryButton label="Try saving again" onPress={() => void flush()} />}
          </View>
          <Banner text={notice} />

          {variations && variations.length > 1 && (
            <Card style={{ gap: 10 }}>
              <Text style={formStyles.section}>New versions</Text>
              {variations.map((v, i) => (
                <View key={v.id} style={{ gap: 6 }}>
                  <Text style={styles.small}>VERSION {i + 1}{v.body === g.body ? " · IN USE" : ""}</Text>
                  <Text style={formStyles.body}>{v.body}</Text>
                  {v.body !== g.body && <Pressable onPress={() => restore.mutate(v)} accessibilityRole="button"><Text style={formStyles.link}>Use this one</Text></Pressable>}
                </View>
              ))}
              <Pressable onPress={() => setVariations(null)} accessibilityRole="button"><Text style={formStyles.link}>Close</Text></Pressable>
            </Card>
          )}

          <Card style={{ gap: 12 }}>
            <Text style={formStyles.section} accessibilityRole="header">AI help</Text>
            {ai.data && <UsageLine usage={ai.data.usage} label="Used this month" />}
            {!aiReady ? <Text style={formStyles.muted}>AI writing isn't set up on this server yet.</Text> : (
              <>
                <Text style={styles.label}>Translate into</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {GREETING_LANGUAGES.filter((l) => l.code !== g.language).map((l) => (
                    <Chip key={l.code} label={l.code === "en" ? l.label : l.native} selected={translateTo === l.code} onPress={() => setTranslateTo(l.code)} />
                  ))}
                </ScrollView>
                <SecondaryButton label={`Translate${simulated ? " (needs AI provider)" : ""}`}
                  onPress={() => !simulated && !busy && !empty && transform.mutate({ action: "translate", language: translateTo })} />
                <Text style={styles.label}>Change tone to</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {GREETING_TONES.filter((t) => t !== g.tone).map((t) => (
                    <Chip key={t} label={GREETING_TONE_LABELS[t]} selected={toneTo === t} onPress={() => setToneTo(t)} />
                  ))}
                </ScrollView>
                <SecondaryButton label={`Change tone${simulated ? " (needs AI provider)" : ""}`}
                  onPress={() => !simulated && !busy && !empty && transform.mutate({ action: "tone", tone: toneTo })} />
                <SecondaryButton label="Fix grammar & spelling" onPress={() => !busy && !empty && transform.mutate({ action: "grammar" })} />
                <SecondaryButton label={rewrite ? "Hide" : "Write new versions…"}
                  onPress={() => setRewrite(rewrite ? null : { occasion: g.occasion, custom_occasion: g.custom_occasion ?? "", language: g.language, tone: g.tone, length: g.length, options: g.options })} />
                {rewrite && (
                  <View style={{ gap: 12 }}>
                    <GreetingControls value={rewrite} onChange={setRewrite} />
                    <MetallicButton label="Write three versions" busy={regenerate.isPending} onPress={() => regenerate.mutate()} />
                  </View>
                )}
                {busy && <Text style={formStyles.muted} accessibilityLiveRegion="polite">Working…</Text>}
                <Banner text={errorMessage(transform.error ?? regenerate.error)} tone="error" />
              </>
            )}
          </Card>

          <Card style={{ gap: 10 }}>
            <Text style={formStyles.section} accessibilityRole="header">Send it yourself</Text>
            <Text style={formStyles.muted}>WhatsApp and your other apps open with the text filled in. You choose who and press send there.</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <SecondaryButton label="WhatsApp" onPress={() => { if (!empty) void Linking.openURL(whatsappUrl(text, phone)).catch(() => Alert.alert("WhatsApp isn't available", "Use Share instead.")); }} />
              <SecondaryButton label="Share…" onPress={() => { if (!empty) void Share.share({ message: text }); }} />
              <SecondaryButton label={copied ? "Copied" : "Copy"} onPress={async () => { if (!empty) { await Clipboard.setStringAsync(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } }} />
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <Text style={formStyles.section} accessibilityRole="header">Schedule</Text>
            {myJobs.map((j) => (
              <Text key={j.id} style={formStyles.body}>
                {j.kind === "greeting_delivery" ? `Send by ${j.channel === "email" ? "email" : "WhatsApp"}` : "Reminder"} · {JOB_STATUS_LABELS[j.status]} · {formatInZone(j.next_run_at, j.timezone)}
              </Text>
            ))}
            <SecondaryButton label="Schedule…" onPress={async () => { await flush(); router.push({ pathname: "/flow/new", params: { greeting: g.id } }); }} />
          </Card>

          <Card style={{ gap: 10 }}>
            <Text style={formStyles.section} accessibilityRole="header">Card</Text>
            {(cards.data ?? []).map((c) => (
              <Pressable key={c.id} onPress={() => router.push({ pathname: "/cards/[id]", params: { id: c.id } })} accessibilityRole="link">
                <Text style={formStyles.link}>{c.title}</Text>
              </Pressable>
            ))}
            <SecondaryButton label="Design a card with this text" onPress={async () => { await flush(); router.push({ pathname: "/cards/new", params: { greeting: g.id } }); }} />
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={formStyles.rowBetween}>
              <Text style={formStyles.section} accessibilityRole="header">History</Text>
              <Pressable onPress={() => setShowHistory((s) => !s)} accessibilityRole="button" accessibilityState={{ expanded: showHistory }}>
                <Text style={formStyles.link}>{showHistory ? "Hide" : "Show"}</Text>
              </Pressable>
            </View>
            {showHistory && (versions.data ?? []).map((v) => (
              <View key={v.id} style={[{ gap: 4, paddingVertical: 8 }, formStyles.divider]}>
                <Text style={styles.label}>{v.provider === "dev" ? "Development sample text" : CHANGE_LABELS[v.change] ?? v.change}
                  <Text style={formStyles.muted}> · {relativeTime(v.created_at)}</Text></Text>
                <Text style={formStyles.body} numberOfLines={4}>{v.body}</Text>
                {v.body !== text && <Pressable onPress={() => restore.mutate(v)} accessibilityRole="button"><Text style={formStyles.link}>Restore</Text></Pressable>}
              </View>
            ))}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  eyebrow: { fontFamily: theme.fonts.semibold, fontSize: 12, letterSpacing: 1.2, color: theme.colors.metallicCrimson },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  small: { fontFamily: theme.fonts.semibold, fontSize: 11, letterSpacing: 1.2, color: theme.colors.mutedRose },
  editor: {
    minHeight: 220, borderRadius: 14, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    padding: 14, fontFamily: theme.fonts.display, fontSize: 19, lineHeight: 28, color: theme.colors.charcoal,
  },
});
