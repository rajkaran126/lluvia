import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { MuseAction, MuseMessage } from "@lluvia/contracts";
import { MUSE_TOOL_LABELS } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import {
  invalidateFlow, invalidateIntelligence, invalidateJournal, invalidateWishes, keys, useIntelligenceStatus,
  useMuseConversation, useMuseConversations,
} from "@/lib/queries";
import { theme } from "@/lib/theme";
import { routeForLink } from "@/lib/wishes";

const EXAMPLES = ["What birthdays are coming up?", "Draft a birthday greeting for Rohit", "Remind me to call Amma tomorrow at 6pm",
  "Gift ideas for Kabir"];
const STATE: Record<MuseAction["status"], string> = {
  proposed: "Waiting for your approval", executed: "Done", rejected: "Dismissed", failed: "Couldn't be done", expired: "Expired",
};

function ActionCard({ a, conversationId }: { a: MuseAction; conversationId: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const decide = useMutation({
    mutationFn: (approve: boolean) => (approve ? api.muse.approve(a.id) : api.muse.reject(a.id)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.museConversation(conversationId) });
      void invalidateFlow(qc); void invalidateIntelligence(qc); void invalidateJournal(qc);
    },
  });
  const href = a.status === "executed" ? routeForLink((a.result?.link as string | undefined) ?? null) : null;
  return (
    <Card style={{ gap: 8, borderColor: theme.colors.metallicRoseGold }}>
      <Text style={formStyles.muted}>Suggestion · {STATE[a.status]}</Text>
      <Text style={formStyles.body}>{a.summary}</Text>
      {a.error ? <Text style={formStyles.danger}>{a.error}</Text> : null}
      <Banner tone="error" text={errorMessage(decide.error)} />
      {a.status === "proposed" && (
        <View style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
          <MetallicButton label="Approve" busy={decide.isPending} onPress={() => decide.mutate(true)} />
          <Pressable onPress={() => decide.mutate(false)} accessibilityRole="button" hitSlop={10} disabled={decide.isPending}>
            <Text style={formStyles.link}>Dismiss</Text>
          </Pressable>
        </View>
      )}
      {href && <Pressable onPress={() => router.push(href)} accessibilityRole="link"><Text style={formStyles.link}>Open</Text></Pressable>}
    </Card>
  );
}

function Chat({ id }: { id: string }) {
  const qc = useQueryClient();
  const conv = useMuseConversation(id);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const send = useMutation({
    mutationFn: (t: string) => api.muse.send(id, t),
    onMutate: (t) => { setPending(t); setText(""); },
    onSuccess: (turn) => {
      setNotice(turn.notice);
      void qc.invalidateQueries({ queryKey: keys.museConversation(id) });
      void qc.invalidateQueries({ queryKey: keys.museConversations });
      void invalidateIntelligence(qc);
      if (turn.messages.some((m) => m.tool_name === "draft_greeting")) void invalidateWishes(qc);
    },
    onError: (_e, t) => setText(t),
    onSettled: () => setPending(null),
  });
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [conv.data?.messages.length, pending]);

  const blocks: { user?: MuseMessage; steps: MuseMessage[]; reply?: MuseMessage }[] = [];
  for (const m of conv.data?.messages ?? []) {
    if (m.role === "user") blocks.push({ user: m, steps: [] });
    else {
      if (!blocks.length) blocks.push({ steps: [] });
      const b = blocks[blocks.length - 1];
      if (m.role === "tool") b.steps.push(m); else b.reply = m;
    }
  }
  const actionsFor = (b: (typeof blocks)[number]) => {
    const ids = new Set(b.steps.map((s) => s.tool_payload?.result?.proposal_id as string | undefined).filter(Boolean));
    return (conv.data?.actions ?? []).filter((a) => ids.has(a.id));
  };
  const submit = () => { if (text.trim() && !send.isPending) send.mutate(text.trim()); };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {blocks.length === 0 && !pending && (
          <View style={{ gap: 10 }}>
            <Text style={formStyles.body}>Ask about upcoming occasions, get a greeting drafted, or set up a reminder.</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {EXAMPLES.map((e) => <Chip key={e} label={e} onPress={() => setText(e)} />)}
            </View>
          </View>
        )}
        {blocks.map((b, i) => (
          <View key={b.user?.id ?? `b${i}`} style={{ gap: 6 }}>
            {b.user && <Text style={styles.user} accessibilityLabel={`You: ${b.user.content}`}>{b.user.content}</Text>}
            {b.steps.map((s) => (
              <Text key={s.id} style={styles.step}>
                ✓ {MUSE_TOOL_LABELS[s.tool_name ?? ""] ?? s.tool_name}{s.tool_payload?.result && "error" in s.tool_payload.result ? " — didn't work" : ""}
              </Text>
            ))}
            {b.reply && <Text style={styles.reply} accessibilityLabel={`Muse: ${b.reply.content}`}>{b.reply.content}</Text>}
            {actionsFor(b).map((a) => <ActionCard key={a.id} a={a} conversationId={id} />)}
          </View>
        ))}
        {pending && (
          <View style={{ gap: 6 }}>
            <Text style={styles.user}>{pending}</Text>
            <Text style={formStyles.muted} accessibilityLiveRegion="polite">Muse is thinking…</Text>
          </View>
        )}
        {notice && <Banner text={notice} />}
        <Banner tone="error" text={errorMessage(send.error)} />
      </ScrollView>
      <View style={styles.composer}>
        <TextInput value={text} onChangeText={setText} placeholder="Ask Muse…" accessibilityLabel="Message Muse" multiline
          maxLength={2000} placeholderTextColor="rgba(121,81,94,0.6)" style={styles.input} />
        <Pressable onPress={submit} disabled={!text.trim() || send.isPending} accessibilityRole="button" accessibilityLabel="Send"
          accessibilityState={{ disabled: !text.trim() || send.isPending }} style={[styles.send, (!text.trim() || send.isPending) && { opacity: 0.5 }]}>
          <Text style={styles.sendText}>Send</Text>
        </Pressable>
      </View>
      <Text style={[formStyles.muted, { paddingHorizontal: 16, paddingBottom: 8 }]}>
        Muse uses only what you&apos;ve allowed AI to use, and never sends anything. Changes happen only when you approve them.
      </Text>
    </KeyboardAvoidingView>
  );
}

export default function MuseScreen() {
  const qc = useQueryClient();
  const status = useIntelligenceStatus();
  const onPlan = status.data?.muse_on_plan ?? false;
  const convs = useMuseConversations(onPlan);
  const [active, setActive] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: api.muse.start,
    onSuccess: (c) => { setActive(c.id); void qc.invalidateQueries({ queryKey: keys.museConversations }); },
  });
  const current = active ?? convs.data?.[0]?.id ?? null;
  useEffect(() => {
    if (onPlan && status.data?.ai.available && convs.data && convs.data.length === 0 && !start.isPending && !start.isSuccess) start.mutate();
  }, [onPlan, status.data, convs.data, start]);
  const s = status.data;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScreenHeader title="Muse" right={onPlan && s?.ai.available ? (
        <Pressable onPress={() => start.mutate()} accessibilityRole="button" accessibilityLabel="New conversation" hitSlop={10}>
          <Text style={formStyles.link}>New</Text>
        </Pressable>) : undefined} />
      {!s ? null : !onPlan ? (
        <View style={{ padding: 20, gap: 10 }}>
          <Text style={formStyles.section}>Muse is part of LLUVIA Plus.</Text>
          <Text style={formStyles.body}>It looks up your occasions and memories, drafts greetings and suggests reminders — and always asks before it changes anything.</Text>
        </View>
      ) : !s.ai.available ? (
        <View style={{ padding: 20 }}><Banner text="Muse isn't available on this server yet: no AI provider is configured." /></View>
      ) : (
        <>
          {s.ai.simulated && (
            <View style={{ paddingHorizontal: 16 }}>
              <Banner text="Development mode: no AI provider is connected. This Muse is a rule-based stand-in that recognises a few fixed phrasings — it isn't AI." />
            </View>
          )}
          {(convs.data?.length ?? 0) > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
              {convs.data!.map((c) => <Chip key={c.id} label={c.title} selected={c.id === current} onPress={() => setActive(c.id)} />)}
            </ScrollView>
          )}
          <Text style={[formStyles.muted, { paddingHorizontal: 16 }]}>
            AI assistance this month: {s.assist_usage.used} of {s.assist_usage.limit}
          </Text>
          {current ? <Chat key={current} id={current} /> : <Banner tone="error" text={errorMessage(start.error)} />}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  user: {
    alignSelf: "flex-end", maxWidth: "85%", backgroundColor: theme.colors.deepBurgundy, color: "#fff", borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 10, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 21, overflow: "hidden",
  },
  reply: {
    alignSelf: "flex-start", maxWidth: "85%", backgroundColor: "#fff", color: theme.colors.charcoal, borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 10, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 21, overflow: "hidden",
  },
  step: { fontFamily: theme.fonts.body, fontSize: 12, color: theme.colors.mutedRose },
  composer: { flexDirection: "row", gap: 8, alignItems: "flex-end", paddingHorizontal: 12, paddingVertical: 8 },
  input: {
    flex: 1, minHeight: 48, maxHeight: 140, borderRadius: 12, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)",
    backgroundColor: "#fff", paddingHorizontal: 14, paddingVertical: 12, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
  send: { minHeight: 48, paddingHorizontal: 18, borderRadius: 999, backgroundColor: theme.colors.metallicCrimson, justifyContent: "center" },
  sendText: { color: "#fff", fontFamily: theme.fonts.semibold, fontSize: 15 },
});
