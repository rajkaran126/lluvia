import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { GiftKind } from "@lluvia/contracts";
import { GIFT_KINDS } from "@lluvia/contracts";
import { pickAndUploadPhoto, shareLink } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { MetallicButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useContacts, useGiftStatus, useProfile, useVoiceClips, useVoiceStatus } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function NewGiftScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ contact?: string }>();
  const status = useGiftStatus();
  const profile = useProfile();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const voice = useVoiceStatus();
  const clips = useVoiceClips(Boolean(voice.data?.on_plan));
  const [kind, setKind] = useState<GiftKind>("flowers");
  const [style, setStyle] = useState("roses");
  const [contactId, setContactId] = useState<string | null>(params.contact ?? null);
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [clipId, setClipId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  useEffect(() => { if (profile.data && !from) setFrom(profile.data.display_name.split(" ")[0] ?? ""); }, [profile.data, from]);
  useEffect(() => {
    const c = contacts.data?.items.find((x) => x.id === contactId);
    if (c) setTo((c.first_name || c.display_name).replace("(Demo)", "").trim());
  }, [contactId, contacts.data]);

  const create = useMutation({
    mutationFn: async () => {
      const g = await api.gifts.create({ kind, style, recipient_name: to.trim(), sender_name: from.trim(), message: message.trim(),
        contact_id: contactId, photo_asset_id: photo, voice_greeting_id: clipId });
      return api.gifts.share(g.id);
    },
    onSuccess: async (g) => {
      void invalidateCelebrations(qc);
      if (g.public_url) await shareLink(g.public_url, "A gift for you");
      router.back();
    },
  });

  if (status.data && !status.data.virtual_gifts_on_plan) {
    return <SafeAreaView style={styles.screen}><ScreenHeader title="Virtual gift" /><Text style={[formStyles.body, { padding: 20 }]}>Virtual gifts are part of LLUVIA Plus.</Text></SafeAreaView>;
  }
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Virtual gift" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={formStyles.muted}>Gift</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {GIFT_KINDS.map((k) => <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => { setKind(k.value); setStyle(k.styles[0].value); }} />)}
        </ScrollView>
        <Text style={formStyles.muted}>Style</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {GIFT_KINDS.find((k) => k.value === kind)!.styles.map((s) => <Chip key={s.value} label={s.label} selected={style === s.value} onPress={() => setStyle(s.value)} />)}
        </ScrollView>
        <Text style={formStyles.muted}>Person (optional)</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          <Chip label="—" selected={!contactId} onPress={() => setContactId(null)} />
          {contacts.data?.items.map((c) => <Chip key={c.id} label={c.display_name} selected={contactId === c.id} onPress={() => setContactId(c.id)} />)}
        </ScrollView>
        <Field label="To" value={to} onChangeText={setTo} maxLength={60} />
        <Field label="From" value={from} onChangeText={setFrom} maxLength={60} />
        <Field label="Message" value={message} onChangeText={setMessage} maxLength={1000} multiline style={{ minHeight: 100 }} />
        <Pressable accessibilityRole="button" onPress={async () => {
          setPhotoError(null);
          try { const a = await pickAndUploadPhoto(); if (a) setPhoto(a.id); } catch (e) { setPhotoError(errorMessage(e)); }
        }}><Text style={formStyles.link}>{photo ? "Photo added — replace" : "Add a photo (optional)"}</Text></Pressable>
        {photo && <Pressable onPress={() => setPhoto(null)} accessibilityRole="button"><Text style={formStyles.danger}>Remove photo</Text></Pressable>}
        <Banner tone="error" text={photoError} />
        {voice.data?.on_plan && (clips.data?.filter((c) => c.kind === "voice").length ?? 0) > 0 && (
          <>
            <Text style={formStyles.muted}>Voice message (optional)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip label="None" selected={!clipId} onPress={() => setClipId(null)} />
              {clips.data!.filter((c) => c.kind === "voice").map((c) => <Chip key={c.id} label={c.title} selected={clipId === c.id} onPress={() => setClipId(c.id)} />)}
            </ScrollView>
          </>
        )}
        <Text style={formStyles.muted}>A delayed reveal time can be set on the web. Nothing is bought or delivered; you share the link yourself.</Text>
        <Banner tone="error" text={errorMessage(create.error)} />
        <MetallicButton label="Create and share" busy={create.isPending} disabled={!to.trim() || !from.trim()} onPress={() => create.mutate()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite } });
