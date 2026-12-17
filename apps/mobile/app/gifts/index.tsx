import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { GiftSuggestion, PriceBand } from "@lluvia/contracts";
import { GIFT_KINDS, PRICE_BAND_LABELS } from "@lluvia/contracts";
import { Pill, shareLink } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useContacts, useGiftIdeas, useGiftStatus, useGifts } from "@/lib/queries";
import { theme } from "@/lib/theme";

type Tab = "gifts" | "ideas" | "lists";
const OCCASIONS = ["birthday", "anniversary", "wedding", "festival", "graduation", "appreciation"];

function Virtual() {
  const router = useRouter();
  const qc = useQueryClient();
  const status = useGiftStatus();
  const gifts = useGifts();
  const done = () => void invalidateCelebrations(qc);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: done });
  if (status.data && !status.data.virtual_gifts_on_plan) {
    return (
      <Card style={{ gap: 8 }}>
        <Text style={formStyles.section}>Virtual gifts are part of LLUVIA Plus</Text>
        <Text style={formStyles.body}>Flowers, a gift box to unwrap or a greeting gift with your message. Ideas, wishlists and history work on every plan.</Text>
      </Card>
    );
  }
  return (
    <View style={{ gap: 12 }}>
      <Text style={formStyles.muted}>Animated reveals with your message. Nothing is bought or delivered — you share the link yourself.</Text>
      <MetallicButton label="New virtual gift" onPress={() => router.push("/gifts/new")} />
      {(gifts.error || act.error) && <Banner tone="error" text={errorMessage(gifts.error ?? act.error)} />}
      {gifts.data?.length === 0 && <Text style={formStyles.body}>No virtual gifts yet.</Text>}
      {gifts.data?.map((g) => (
        <Card key={g.id} style={{ gap: 6 }}>
          <View style={formStyles.rowBetween}>
            <Text style={styles.title}>{GIFT_KINDS.find((k) => k.value === g.kind)?.label} for {g.recipient_name}</Text>
            <Pill text={g.opened_at ? "Opened" : g.public_url ? "Shared" : "Not shared"} strong={Boolean(g.opened_at)} />
          </View>
          {g.message ? <Text style={formStyles.body} numberOfLines={3}>{g.message}</Text> : null}
          <View style={{ flexDirection: "row", gap: 18, flexWrap: "wrap" }}>
            {g.public_url ? (
              <>
                <Pressable onPress={() => void shareLink(g.public_url!, "A gift for you")} accessibilityRole="button"><Text style={formStyles.link}>Share link…</Text></Pressable>
                <Pressable onPress={() => act.mutate(() => api.gifts.unshare(g.id))} accessibilityRole="button"><Text style={formStyles.link}>Stop sharing</Text></Pressable>
              </>
            ) : <Pressable onPress={() => act.mutate(() => api.gifts.share(g.id))} accessibilityRole="button"><Text style={formStyles.link}>Make a link</Text></Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete gift for ${g.recipient_name}`}
              onPress={() => Alert.alert("Delete this gift?", "Its link stops working. The entry in your gift history stays.", [
                { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => act.mutate(() => api.gifts.remove(g.id)) }])}>
              <Text style={formStyles.danger}>Delete</Text></Pressable>
          </View>
        </Card>
      ))}
    </View>
  );
}

function Ideas() {
  const qc = useQueryClient();
  const status = useGiftStatus();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [contactId, setContactId] = useState<string | null>(null);
  const [occasion, setOccasion] = useState("birthday");
  const [budget, setBudget] = useState<PriceBand | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const cat = useMutation({ mutationFn: () => api.gifts.suggestions({ contact_id: contactId ?? undefined, occasion, budget: budget ?? undefined }) });
  const ai = useMutation({ mutationFn: () => api.gifts.recommend({ contact_id: contactId, occasion, budget, use_contact_details: true }) });
  const keep = useMutation({
    mutationFn: (s: GiftSuggestion & { source: "suggestion" | "recommendation" }) => api.gifts.createIdea({
      title: s.title, note: s.why, price_band: s.price_band, occasion, contact_id: contactId, source: s.source }),
    onSuccess: (i) => { setSaved(new Set(saved).add(i.title)); void invalidateCelebrations(qc); },
  });
  const list = (items: GiftSuggestion[], source: "suggestion" | "recommendation") => items.map((s) => (
    <Card key={s.title} style={{ gap: 4 }}>
      <Text style={styles.title}>{s.title}</Text>
      <Text style={formStyles.body}>{s.why}</Text>
      <Text style={formStyles.muted}>{PRICE_BAND_LABELS[s.price_band]}</Text>
      <Pressable disabled={saved.has(s.title)} onPress={() => keep.mutate({ ...s, source })} accessibilityRole="button">
        <Text style={formStyles.link}>{saved.has(s.title) ? "Saved to wishlist" : "Save to wishlist"}</Text></Pressable>
    </Card>
  ));
  const st = status.data;
  return (
    <View style={{ gap: 12 }}>
      <Text style={formStyles.muted}>For</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label="Anyone" selected={!contactId} onPress={() => setContactId(null)} />
        {contacts.data?.items.map((c) => <Chip key={c.id} label={c.display_name} selected={contactId === c.id} onPress={() => setContactId(c.id)} />)}
      </ScrollView>
      <Text style={formStyles.muted}>Occasion</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{OCCASIONS.map((o) => <Chip key={o} label={o} selected={occasion === o} onPress={() => setOccasion(o)} />)}</View>
      <Text style={formStyles.muted}>Budget</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip label="Any" selected={!budget} onPress={() => setBudget(null)} />
        {(Object.keys(PRICE_BAND_LABELS) as PriceBand[]).map((b) => <Chip key={b} label={PRICE_BAND_LABELS[b]} selected={budget === b} onPress={() => setBudget(b)} />)}
      </View>
      <SecondaryButton label="Show ideas" onPress={() => cat.mutate()} />
      <Text style={formStyles.muted}>From LLUVIA&apos;s list, matched to the interests you saved for them. No AI, no shopping.</Text>
      {(cat.error || keep.error) && <Banner tone="error" text={errorMessage(cat.error ?? keep.error)} />}
      {cat.data && (cat.data.items.length ? list(cat.data.items, "suggestion") : <Text style={formStyles.body}>Nothing in that budget for this occasion.</Text>)}
      {st?.recommendations_on_plan && st.ai_available && (
        <Card style={{ gap: 8 }}>
          <Text style={formStyles.section}>Personalised recommendations</Text>
          {st.ai_simulated && <Text style={formStyles.muted}>Development mode: these come from LLUVIA&apos;s fixed list (not AI).</Text>}
          <Text style={formStyles.muted}>Uses only what you allowed AI to use about them, and 1 of your AI assistance this month ({st.assist_usage.used} of {st.assist_usage.limit}).</Text>
          <MetallicButton label="Recommend" busy={ai.isPending} onPress={() => ai.mutate()} />
          {ai.error && <Banner tone="error" text={errorMessage(ai.error)} />}
          {ai.data?.notice && <Banner text={ai.data.notice} />}
          {ai.data && list(ai.data.items, "recommendation")}
        </Card>
      )}
    </View>
  );
}

function Lists() {
  const qc = useQueryClient();
  const ideas = useGiftIdeas("idea");
  const given = useGiftIdeas("given");
  const [title, setTitle] = useState("");
  const refresh = () => void invalidateCelebrations(qc);
  const add = useMutation({ mutationFn: (status: "idea" | "given") => api.gifts.createIdea({ title: title.trim(), status }), onSuccess: () => { setTitle(""); refresh(); } });
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: refresh });
  return (
    <View style={{ gap: 12 }}>
      <Field label="Gift" value={title} onChangeText={setTitle} maxLength={120} />
      <View style={{ flexDirection: "row", gap: 18 }}>
        <Pressable disabled={!title.trim()} onPress={() => add.mutate("idea")} accessibilityRole="button"><Text style={[formStyles.link, !title.trim() && { opacity: 0.4 }]}>Add to wishlist</Text></Pressable>
        <Pressable disabled={!title.trim()} onPress={() => add.mutate("given")} accessibilityRole="button"><Text style={[formStyles.link, !title.trim() && { opacity: 0.4 }]}>Record as given</Text></Pressable>
      </View>
      {(add.error || act.error) && <Banner tone="error" text={errorMessage(add.error ?? act.error)} />}
      <Text style={formStyles.section}>Wishlist</Text>
      {ideas.data?.length === 0 && <Text style={formStyles.muted}>No ideas saved yet.</Text>}
      {ideas.data?.map((i) => (
        <Card key={i.id} style={{ gap: 4 }}>
          <Text style={styles.title}>{i.title}</Text>
          <Text style={formStyles.muted}>{[i.contact_name, i.price_band ? PRICE_BAND_LABELS[i.price_band] : null].filter(Boolean).join(" · ")}</Text>
          <View style={{ flexDirection: "row", gap: 18 }}>
            <Pressable onPress={() => act.mutate(() => api.gifts.updateIdea(i.id, { version: i.version, status: "given" }))} accessibilityRole="button"><Text style={formStyles.link}>Mark as given</Text></Pressable>
            <Pressable onPress={() => act.mutate(() => api.gifts.removeIdea(i.id))} accessibilityRole="button" accessibilityLabel={`Delete ${i.title}`}><Text style={formStyles.danger}>Delete</Text></Pressable>
          </View>
        </Card>
      ))}
      <Text style={formStyles.section}>Gift history</Text>
      {given.data?.length === 0 && <Text style={formStyles.muted}>Nothing recorded yet.</Text>}
      {given.data?.map((i) => (
        <Card key={i.id} style={{ gap: 4 }}>
          <Text style={styles.title}>{i.title}</Text>
          <Text style={formStyles.muted}>{[i.contact_name, i.given_on ? `given ${i.given_on}` : null].filter(Boolean).join(" · ")}</Text>
        </Card>
      ))}
    </View>
  );
}

export default function GiftsScreen() {
  const [tab, setTab] = useState<Tab>("gifts");
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Gifts" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={formStyles.body}>Virtual gifts, ideas for real ones, and a record of what you&apos;ve given. LLUVIA doesn&apos;t sell gifts or take payments.</Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Chip label="Virtual gifts" selected={tab === "gifts"} onPress={() => setTab("gifts")} />
          <Chip label="Ideas" selected={tab === "ideas"} onPress={() => setTab("ideas")} />
          <Chip label="Wishlist & history" selected={tab === "lists"} onPress={() => setTab("lists")} />
        </View>
        {tab === "gifts" ? <Virtual /> : tab === "ideas" ? <Ideas /> : <Lists />}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { flex: 1, fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
});
