import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { TimeCapsule } from "@lluvia/contracts";
import { AudioPlay, describeSummary, pickAndUploadPhoto, shareLink } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, keys, useCapsule, useMemories, useVoiceClips } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function CapsuleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const capsule = useCapsule(id);
  const clips = useVoiceClips(capsule.data?.status === "draft");
  const memories = useMemories({ limit: 100 });
  const [note, setNote] = useState("");
  const [recipient, setRecipient] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const set = (c: TimeCapsule) => { qc.setQueryData(keys.capsule(id), c); void invalidateAdvanced(qc); };
  const act = useMutation({ mutationFn: (fn: () => Promise<TimeCapsule | null>) => fn(),
    onSuccess: (c) => { if (c) set(c); }, onError: (e) => setMessage(errorMessage(e)) });
  const c = capsule.data;

  const addVideo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoMaxDuration: 120, quality: 1 });
    if (res.canceled || !res.assets[0]) return null;
    const a = res.assets[0];
    const type = a.mimeType ?? "video/mp4";
    const form = new FormData();
    form.append("file", { uri: a.uri, name: a.fileName ?? `video.${type.split("/")[1] ?? "mp4"}`, type } as unknown as Blob);
    if (a.duration) form.append("duration_ms", String(Math.round(a.duration)));
    return api.capsules.addVideo(id, form);
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={c?.title ?? "Time capsule"} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        {capsule.isError && <Banner tone="error" text={errorMessage(capsule.error)} />}
        {message && <Banner tone="error" text={message} />}
        {c && (
          <>
            <Text style={formStyles.body}>{c.is_open ? "Opened" : "Opens"} {new Date(c.unlock_at).toLocaleString()}{c.audience === "shared" ? ` · for ${c.recipient_name ?? "someone"}` : " · for you"}</Text>
            {c.status === "draft" && (
              <>
                <Card style={{ gap: 10 }}>
                  <Field label="Letter" value={note} onChangeText={setNote} maxLength={5000} multiline style={{ minHeight: 120 }} placeholder="Dear future me…" />
                  <SecondaryButton label="Add letter" onPress={() => act.mutate(async () => { const r = await api.capsules.addItem(id, { kind: "note", body: note }); setNote(""); return r; })} />
                </Card>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                  <Pressable accessibilityRole="button" onPress={() => act.mutate(async () => { const a = await pickAndUploadPhoto(); return a ? api.capsules.addItem(id, { kind: "photo", asset_id: a.id }) : null; })}>
                    <Text style={formStyles.link}>Add a photo</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => act.mutate(addVideo)}><Text style={formStyles.link}>Add a short video</Text></Pressable>
                </View>
                {(clips.data?.length ?? 0) > 0 && (
                  <>
                    <Text style={formStyles.muted}>Add a recording</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {clips.data!.map((x) => <Chip key={x.id} label={x.title} onPress={() => act.mutate(() => api.capsules.addItem(id, { kind: "audio", clip_id: x.id }))} />)}
                    </ScrollView>
                  </>
                )}
                {(memories.data?.items.length ?? 0) > 0 && (
                  <>
                    <Text style={formStyles.muted}>Add a memory (copied in)</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {memories.data!.items.map((m) => <Chip key={m.id} label={m.title} onPress={() => act.mutate(() => api.capsules.addItem(id, { kind: "memory", memory_id: m.id }))} />)}
                    </ScrollView>
                  </>
                )}
                {c.items?.map((it) => (
                  <Card key={it.id} style={{ gap: 4 }}>
                    <View style={formStyles.rowBetween}>
                      <Text style={[formStyles.body, { flex: 1 }]} numberOfLines={2}>{it.kind}: {it.title || it.body}</Text>
                      <Pressable onPress={() => act.mutate(() => api.capsules.removeItem(id, it.id))} accessibilityRole="button" accessibilityLabel={`Remove ${it.kind}`}>
                        <Text style={formStyles.danger}>Remove</Text></Pressable>
                    </View>
                  </Card>
                ))}
                {c.audience === "shared" && (
                  <Card style={{ gap: 8 }}>
                    <Field label="Who it's for (shown on the link)" value={recipient ?? c.recipient_name ?? ""} onChangeText={setRecipient} maxLength={60} />
                    <SecondaryButton label="Save" onPress={() => act.mutate(() => api.capsules.update(id, { version: c.version, recipient_name: recipient ?? "" }))} />
                  </Card>
                )}
                <MetallicButton label="Seal it" busy={act.isPending} disabled={!c.items?.length} onPress={() => Alert.alert("Seal this capsule?",
                  "After sealing you can't add, change or look at what's inside until it opens. You can still delete it.", [
                    { text: "Cancel", style: "cancel" }, { text: "Seal", onPress: () => act.mutate(() => api.capsules.seal(id)) }])} />
              </>
            )}
            {c.status === "sealed" && !c.is_open && (
              <Card style={{ gap: 8 }}>
                <Text style={formStyles.section}>Sealed</Text>
                <Text style={formStyles.body}>Inside: {describeSummary(c.summary)}. You&apos;ll get a notification when it opens.</Text>
                {c.public_url && <SecondaryButton label="Share the link" onPress={() => void shareLink(c.public_url!, `A time capsule for ${c.recipient_name ?? "you"}`)} />}
              </Card>
            )}
            {c.is_open && c.items?.map((it) => (
              <Card key={it.id} style={{ gap: 8 }}>
                {it.title ? <Text style={formStyles.section}>{it.title}</Text> : null}
                {it.kind === "photo" && it.url && <Image source={{ uri: it.url }} style={{ width: "100%", aspectRatio: 1, borderRadius: 10 }} accessibilityLabel={it.title || "A photo from the capsule"} />}
                {it.kind === "audio" && it.url && <AudioPlay uri={it.url} label={it.title || "recording"} />}
                {it.kind === "video" && it.url && <Text style={formStyles.muted}>Video — open on the web to play it.</Text>}
                {it.body ? <Text style={formStyles.body}>{it.body}</Text> : null}
              </Card>
            ))}
            <Pressable accessibilityRole="button" onPress={() => Alert.alert("Delete this capsule?", "Everything inside is deleted, including any shared link.", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => act.mutate(async () => { await api.capsules.remove(id); void invalidateAdvanced(qc); router.back(); return null; }) }])}>
              <Text style={[formStyles.danger, { textAlign: "center", padding: 12 }]}>Delete capsule</Text></Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite } });
