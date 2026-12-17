import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Memory, MemoryCategory } from "@lluvia/contracts";
import { MEMORY_CATEGORIES, MEMORY_CATEGORY_LABELS } from "@lluvia/contracts";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateIntelligence, useContacts, useIntelligenceStatus, usePreferences } from "@/lib/queries";
import { theme } from "@/lib/theme";

/**
 * Add or edit a memory. With `entry`, it starts by asking for the part of that diary entry to keep
 * (Journal-to-Memories); saving records the person's choice to keep it.
 */
export default function MemoryEditScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ id?: string; contact?: string; entry?: string; vault?: string }>();
  const existing = useQuery({ queryKey: ["intelligence", "memory", p.id ?? ""], queryFn: () => api.memories.get(p.id!), enabled: Boolean(p.id) });
  const contacts = useContacts({ limit: 200, sort: "name" });
  const status = useIntelligenceStatus();
  const prefs = usePreferences();
  const fromEntry = !p.id && Boolean(p.entry);
  const [step, setStep] = useState<"excerpt" | "form">(fromEntry ? "excerpt" : "form");
  const [excerpt, setExcerpt] = useState("");
  const [tidy, setTidy] = useState(false);
  const [contactId, setContactId] = useState<string | null>(p.contact ?? null);
  const [category, setCategory] = useState<MemoryCategory>("other");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [when, setWhen] = useState("");
  const [aiAllowed, setAiAllowed] = useState(true);
  const [duplicate, setDuplicate] = useState<Memory | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const m = existing.data;
    if (!m) return;
    setContactId(m.contact_id); setCategory(m.category); setTitle(m.title); setBody(m.body);
    setWhen(m.happened_on ?? ""); setAiAllowed(m.ai_allowed);
  }, [existing.data]);

  const propose = useMutation({
    mutationFn: () => api.memories.propose({ entry_id: p.entry!, excerpt: excerpt.trim(), contact_id: contactId,
      vault_confirmed: p.vault === "1", use_ai: tidy }),
    onSuccess: (r) => {
      setCategory(r.category); setTitle(r.title); setBody(r.body); setWhen(r.happened_on ?? "");
      setNote([r.notice, r.duplicate_of ? `You already have a similar memory: “${r.duplicate_of.title}”.` : null].filter(Boolean).join(" ") || null);
      setStep("form");
    },
  });
  const save = useMutation({
    mutationFn: (allowDuplicate: boolean) => {
      const fields = { contact_id: contactId, category, title: title.trim(), body: body.trim(),
        happened_on: /^\d{4}-\d{2}-\d{2}$/.test(when.trim()) ? when.trim() : null, ai_allowed: aiAllowed };
      if (existing.data) return api.memories.update(existing.data.id, { version: existing.data.version, ...fields });
      return api.memories.create({ ...fields, allow_duplicate: allowDuplicate,
        source: fromEntry ? { type: "journal_entry", id: p.entry!, consent: true } : null });
    },
    onSuccess: () => { void invalidateIntelligence(qc); router.back(); },
    onError: (e) => {
      const err = e as { code?: string; details?: { existing?: Memory } };
      if (err.code === "possible_duplicate" && err.details?.existing) setDuplicate(err.details.existing);
    },
  });
  const badDate = when.trim() !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(when.trim());
  const canTidy = Boolean(status.data?.journal_ai_on_plan && status.data.ai.available && prefs.data?.journal_ai_enabled);

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={p.id ? "Edit memory" : fromEntry ? "Keep as a memory" : "Add a memory"} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={formStyles.muted}>Who it&apos;s about</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="No one in particular" selected={!contactId} onPress={() => setContactId(null)} />
          {contacts.data?.items.map((c) => <Chip key={c.id} label={c.display_name} selected={contactId === c.id} onPress={() => setContactId(c.id)} />)}
        </ScrollView>

        {step === "excerpt" ? (
          <>
            <Field label="The part of your entry to keep" value={excerpt} onChangeText={setExcerpt} multiline maxLength={2000}
              style={{ minHeight: 100 }} hint="Copy a sentence from your entry. Only this part is kept." />
            <Text style={formStyles.muted}>Copy a sentence or two from your entry. Only this part is kept — the rest of your entry isn&apos;t.</Text>
            {p.vault === "1" && <Banner text="This is a Vault entry. A memory is stored outside the Vault, protected by your account but not end-to-end encrypted." />}
            {canTidy && (
              <View style={formStyles.rowBetween}>
                <Text style={[formStyles.body, { flex: 1 }]}>Tidy it into a memory with AI (sends only this excerpt)</Text>
                <Switch value={tidy} onValueChange={setTidy} accessibilityLabel="Tidy it into a memory with AI"
                  trackColor={{ true: theme.colors.metallicCrimson, false: "#ccc" }} />
              </View>
            )}
            <Banner tone="error" text={(propose.error as { code?: string } | null)?.code === "excerpt_mismatch"
              ? "That text isn't in the saved entry. Copy it exactly — and if you just edited the entry, wait a moment for it to sync."
              : errorMessage(propose.error)} />
            <MetallicButton label="Review memory" busy={propose.isPending} disabled={!excerpt.trim()} onPress={() => propose.mutate()} />
          </>
        ) : (
          <>
            {note && <Banner text={note} />}
            <Text style={formStyles.muted}>Kind</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {MEMORY_CATEGORIES.map((c) => <Chip key={c} label={MEMORY_CATEGORY_LABELS[c]} selected={category === c} onPress={() => setCategory(c)} />)}
            </View>
            <Field label="Memory" value={title} onChangeText={setTitle} maxLength={120} placeholder="e.g. Our trip to Kochi" />
            <Field label="Details (optional)" value={body} onChangeText={setBody} multiline maxLength={2000} style={{ minHeight: 100 }} />
            <Field label="When (optional, YYYY-MM-DD)" value={when} onChangeText={setWhen} maxLength={10}
              error={badDate ? "Use the format 2025-01-31." : null} keyboardType="numbers-and-punctuation" />
            <View style={formStyles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={formStyles.body}>AI may use this</Text>
                <Text style={formStyles.muted}>For greetings and Muse, when you allow it.</Text>
              </View>
              <Switch value={aiAllowed} onValueChange={setAiAllowed} accessibilityLabel="AI may use this memory"
                trackColor={{ true: theme.colors.metallicCrimson, false: "#ccc" }} />
            </View>
            {fromEntry && <Text style={formStyles.muted}>Saving records that you chose to keep this, and links it to the diary entry.</Text>}
            {duplicate ? (
              <View style={{ gap: 10 }}>
                <Banner text={`You already have a memory like this: “${duplicate.title}”.`} />
                <SecondaryButton label="Save anyway" onPress={() => save.mutate(true)} />
              </View>
            ) : (
              <Banner tone="error" text={(save.error as { code?: string } | null)?.code === "possible_duplicate" ? null : errorMessage(save.error)} />
            )}
            <MetallicButton label="Save memory" busy={save.isPending} disabled={!title.trim() || badDate} onPress={() => save.mutate(false)} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite } });
