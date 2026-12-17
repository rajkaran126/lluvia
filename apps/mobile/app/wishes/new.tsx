import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { GenerateOut, GreetingOccasion } from "@lluvia/contracts";
import { DEFAULT_GREETING_OPTIONS, GREETING_LANGUAGES } from "@lluvia/contracts";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { AIAvailability, GreetingControls, UsageLine, type GreetingSettings } from "@/components/wishes";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, keys, useAIStatus, useContact, useContacts, usePreferences, useProfile } from "@/lib/queries";
import { theme } from "@/lib/theme";

const CONTEXT_FIELDS: Record<string, string> = {
  interests: "interests", hobbies: "hobbies", favourite_colours: "favourite colours", favourite_foods: "favourite foods",
  nickname: "nickname", notes: "private notes",
};

export default function NewGreetingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ contact?: string; occasion?: string; type?: string }>();
  const qc = useQueryClient();
  const ai = useAIStatus();
  const profile = useProfile();
  const contacts = useContacts({ sort: "name", limit: 200 });
  const [contactId, setContactId] = useState(params.contact ?? "");
  const [occasionId, setOccasionId] = useState(params.occasion ?? "");
  const contact = useContact(contactId || undefined);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [settings, setSettings] = useState<GreetingSettings>({
    occasion: (params.type as GreetingOccasion) || "birthday", custom_occasion: "", language: "en", tone: "heartfelt",
    length: "medium", options: { ...DEFAULT_GREETING_OPTIONS },
  });
  const [result, setResult] = useState<GenerateOut | null>(null);
  const langSet = useRef(false);

  useEffect(() => {
    const lang = profile.data?.preferred_language;
    if (!langSet.current && lang) {
      langSet.current = true;
      if (GREETING_LANGUAGES.some((l) => l.code === lang)) setSettings((s) => ({ ...s, language: lang }));
    }
  }, [profile.data]);

  useEffect(() => {
    const occ = contact.data?.occasions.find((o) => o.id === occasionId);
    if (occ) setSettings((s) => ({ ...s, occasion: occ.kind === "custom" ? "custom" : occ.kind,
      custom_occasion: occ.kind === "custom" ? occ.title.slice(0, 60) : s.custom_occasion }));
  }, [occasionId, contact.data]);

  const prefs = usePreferences();
  const shared = useMemo(() => {
    const c = contact.data;
    if (!c?.ai_context_allowed) return [];
    return c.preferences.ai_allowed_fields.filter((f) => f in CONTEXT_FIELDS).map((f) => CONTEXT_FIELDS[f]);
  }, [contact.data]);

  const base = () => ({
    contact_id: contactId || null, occasion_id: occasionId || null, occasion: settings.occasion,
    custom_occasion: settings.occasion === "custom" ? settings.custom_occasion.trim() || null : null,
    language: settings.language, tone: settings.tone, length: settings.length, options: settings.options,
    recipient_name: name.trim() || null,
  });

  const key = useRef<string | null>(null);
  const generate = useMutation({
    mutationFn: () => {
      key.current ??= newIdempotencyKey();
      return api.greetings.generate({ ...base(), notes: notes.trim() || null, count: 3 }, key.current);
    },
    onSuccess: (out) => {
      key.current = null;
      setResult(out);
      qc.setQueryData(keys.aiStatus, (s: unknown) => (s ? { ...(s as object), usage: out.usage } : s));
      void invalidateWishes(qc);
    },
    onError: (e) => { if ((e as { status?: number }).status) key.current = null; },
  });
  const manual = useMutation({
    mutationFn: () => api.greetings.create({ ...base(), body: "" }),
    onSuccess: (g) => { void invalidateWishes(qc); router.replace({ pathname: "/wishes/[id]", params: { id: g.id } }); },
  });
  const choose = useMutation({
    mutationFn: async (versionId: string) => {
      if (result && versionId !== result.variations[0]?.id) await api.greetings.restore(result.greeting.id, versionId);
    },
    onSuccess: () => { void invalidateWishes(qc); router.replace({ pathname: "/wishes/[id]", params: { id: result!.greeting.id } }); },
  });

  const ready = ai.data?.available ?? false;
  const out = ai.data ? ai.data.usage.used >= ai.data.usage.limit : false;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScreenHeader title="New greeting" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        {ai.data && <UsageLine usage={ai.data.usage} />}
        <AIAvailability status={ai.data} />
        {!result ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>Who is it for?</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="Someone else" selected={!contactId} onPress={() => { setContactId(""); setOccasionId(""); }} />
                {contacts.data?.items.map((c) => (
                  <Chip key={c.id} label={c.display_name} selected={contactId === c.id} onPress={() => { setContactId(c.id); setOccasionId(""); }} />
                ))}
              </ScrollView>
            </View>
            {!contactId ? (
              <Field label="Their name (optional)" value={name} onChangeText={setName} maxLength={120} placeholder="e.g. Ananya" />
            ) : contact.data && contact.data.occasions.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={styles.label}>Their occasion (optional)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  <Chip label="Not linked" selected={!occasionId} onPress={() => setOccasionId("")} />
                  {contact.data.occasions.map((o) => <Chip key={o.id} label={o.title} selected={occasionId === o.id} onPress={() => setOccasionId(o.id)} />)}
                </ScrollView>
              </View>
            ) : null}

            <GreetingControls value={settings} onChange={setSettings} />

            {contactId ? (
              <Card style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.label}>Use what I've saved about them</Text>
                  <Text style={formStyles.muted}>
                    {!contact.data ? "Loading…" : !contact.data.ai_context_allowed
                      ? "Off for this person. Turn on AI context on their page in My Circle."
                      : `Sends only ${[shared.length ? shared.join(", ") : null,
                          prefs.data?.memory_ai_enabled === false ? null : "memories about them that AI may use"].filter(Boolean).join(", and ") || "nothing yet — no details are allowed for AI"}. Your diary is never used.`}
                  </Text>
                </View>
                <Switch value={settings.options.use_contact_details} disabled={!contact.data?.ai_context_allowed}
                  accessibilityLabel="Use what I've saved about them"
                  trackColor={{ true: theme.colors.metallicCrimson, false: "#E8D6DC" }}
                  onValueChange={(v) => setSettings({ ...settings, options: { ...settings.options, use_contact_details: v } })} />
              </Card>
            ) : null}

            <Field label="Anything to mention? (optional)" value={notes} onChangeText={setNotes} maxLength={300} multiline
              placeholder="e.g. Our trip to Goa last spring" hint="Sent to the AI provider only to write this greeting." />

            <Banner text={errorMessage(generate.error ?? manual.error)} tone="error" />
            <MetallicButton label={generate.isPending ? "Writing…" : "Write with AI"} busy={generate.isPending}
              disabled={!ready || out} onPress={() => generate.mutate()} />
            <SecondaryButton label="Write it myself" onPress={() => manual.mutate()} />
          </>
        ) : (
          <>
            <Text style={formStyles.section} accessibilityRole="header">Pick one to edit</Text>
            <Banner text={result.notice} />
            <Text style={formStyles.muted} accessibilityLiveRegion="polite">{usedLine(result.context_used)}</Text>
            {result.variations.map((v, i) => (
              <Card key={v.id} style={{ gap: 10 }}>
                <Text style={styles.small}>VERSION {i + 1}</Text>
                <Text style={formStyles.body}>{v.body}</Text>
                <SecondaryButton label="Use this one" onPress={() => choose.mutate(v.id)} />
              </Card>
            ))}
            <Banner text={errorMessage(choose.error)} tone="error" />
            <SecondaryButton label="Change the settings" onPress={() => setResult(null)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  small: { fontFamily: theme.fonts.semibold, fontSize: 11, letterSpacing: 1.2, color: theme.colors.mutedRose },
});

function usedLine(u: GenerateOut["context_used"]) {
  const parts = [
    u.fields.length ? `${u.fields.length} saved detail${u.fields.length === 1 ? "" : "s"}` : null,
    u.memories.length ? `memories: ${u.memories.map((m) => `“${m.title}”`).join(", ")}` : null,
    u.previous_greetings ? "your earlier greetings to them, to avoid repeating" : null,
    u.writing_style ? "your writing style" : null,
  ].filter(Boolean);
  return parts.length ? `Written using ${parts.join("; ")}. Your diary was not used.` : "Written without anything saved about them. Your diary was not used.";
}
