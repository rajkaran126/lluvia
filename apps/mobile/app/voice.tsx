import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from "expo-audio";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { VoiceClip } from "@lluvia/contracts";
import { AudioPlay } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { formatDuration } from "@/lib/journal";
import { invalidateCelebrations, useVoiceClips, useVoiceStatus } from "@/lib/queries";
import { theme } from "@/lib/theme";

const MAX_MS = 10 * 60 * 1000;

function Recorder() {
  const qc = useQueryClient();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<"idle" | "recording" | "done">("idle");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const result = useRef<{ uri: string; ms: number } | null>(null);
  const start = async () => {
    setError(null);
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) { setError("LLUVIA needs microphone access to record. You can allow it in your phone's Settings."); return; }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setPhase("recording");
  };
  const stop = async () => {
    const ms = Math.min(state.durationMillis, MAX_MS);
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    result.current = recorder.uri ? { uri: recorder.uri, ms } : null;
    setPhase("done");
  };
  useEffect(() => { if (phase === "recording" && state.durationMillis >= MAX_MS) void stop(); });
  const save = useMutation({
    mutationFn: () => {
      const r = result.current!;
      const form = new FormData();
      form.append("file", { uri: r.uri, name: "recording.m4a", type: "audio/mp4" } as unknown as Blob);
      form.append("title", title.trim() || "Voice message");
      form.append("source", "recording");
      form.append("duration_ms", String(r.ms));
      return api.voice.upload(form);
    },
    onSuccess: () => { setPhase("idle"); setTitle(""); result.current = null; void invalidateCelebrations(qc); },
  });
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.time} accessibilityLiveRegion="polite">{formatDuration(phase === "done" ? result.current?.ms ?? 0 : state.durationMillis)}</Text>
      {phase === "idle" && <MetallicButton label="Start recording" onPress={() => void start()} />}
      {phase === "recording" && <MetallicButton label="Stop" onPress={() => void stop()} />}
      {phase === "done" && result.current && (
        <View style={{ gap: 10 }}>
          <AudioPlay uri={result.current.uri} label="your recording" />
          <Field label="Title" value={title} onChangeText={setTitle} maxLength={80} placeholder="Voice message" />
          <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
            <MetallicButton label="Save" busy={save.isPending} onPress={() => save.mutate()} />
            <SecondaryButton label="Discard" onPress={() => { result.current = null; setPhase("idle"); }} />
          </View>
        </View>
      )}
      <Banner tone="error" text={error ?? errorMessage(save.error)} />
      <Text style={formStyles.muted}>Up to 10 minutes. Saved only when you tap Save.</Text>
    </View>
  );
}

function TextToSpeech() {
  const qc = useQueryClient();
  const st = useVoiceStatus().data!;
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("en");
  const [voice, setVoice] = useState<"female" | "male">("female");
  const key = useRef<string | null>(null);
  const make = useMutation({
    mutationFn: () => { key.current ??= newIdempotencyKey(); return api.voice.tts({ title: title.trim() || "Voice greeting", text: text.trim(), language, voice, speaking_rate: 1 }, key.current); },
    onSuccess: () => { key.current = null; setText(""); setTitle(""); void invalidateCelebrations(qc); },
    onError: (e) => { if ((e as { status?: number }).status) key.current = null; },
  });
  if (!st.tts_available) return <Text style={formStyles.body}>Text-to-speech isn&apos;t set up on this server yet. You can record a voice message below.</Text>;
  return (
    <View style={{ gap: 10 }}>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={80} />
      <Field label="What should be said" value={text} onChangeText={setText} maxLength={1500} multiline style={{ minHeight: 100 }}
        hint="Write it in the language you choose; it reads, it doesn't translate." />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {st.languages.map((l) => <Chip key={l.code} label={l.label} selected={language === l.code} onPress={() => setLanguage(l.code)} />)}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Chip label="Female voice" selected={voice === "female"} onPress={() => setVoice("female")} />
        <Chip label="Male voice" selected={voice === "male"} onPress={() => setVoice("male")} />
      </View>
      <Banner tone="error" text={errorMessage(make.error)} />
      <MetallicButton label="Make voice greeting" busy={make.isPending} disabled={!text.trim()} onPress={() => make.mutate()} />
      <Text style={formStyles.muted}>Google Cloud Text-to-Speech, standard voices only. {st.usage.used} of {st.usage.limit} used this month.</Text>
    </View>
  );
}

async function shareClip(c: VoiceClip) {
  const res = await fetch(c.url!);
  const ext = c.mime_type === "audio/mpeg" ? "mp3" : c.mime_type === "audio/webm" ? "webm" : "m4a";
  const f = new File(Paths.cache, `${c.id}.${ext}`);
  if (f.exists) f.delete();
  f.create();
  f.write(new Uint8Array(await res.arrayBuffer()));
  await Sharing.shareAsync(f.uri, { mimeType: c.mime_type ?? undefined, dialogTitle: c.title });
}

export default function VoiceScreen() {
  const qc = useQueryClient();
  const status = useVoiceStatus();
  const clips = useVoiceClips(Boolean(status.data?.on_plan));
  const [shareError, setShareError] = useState<string | null>(null);
  const remove = useMutation({ mutationFn: (id: string) => api.voice.remove(id), onSuccess: () => void invalidateCelebrations(qc) });
  const st = status.data;
  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Voice greetings" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={formStyles.body}>Record your voice or turn text into speech. Use them in surprise pages and virtual gifts, or share the file.</Text>
        {status.isError && <Banner tone="error" text={errorMessage(status.error)} />}
        {st && !st.on_plan && <Card><Text style={formStyles.section}>Voice greetings are part of LLUVIA Plus.</Text></Card>}
        {st?.on_plan && (
          <>
            <Card style={{ gap: 10 }}><Text style={formStyles.section}>Record</Text><Recorder /></Card>
            <Card style={{ gap: 10 }}><Text style={formStyles.section}>From text</Text><TextToSpeech /></Card>
            <Text style={formStyles.section}>Your recordings</Text>
            {clips.data?.length === 0 && <Text style={formStyles.muted}>Nothing yet.</Text>}
            <Banner tone="error" text={shareError ?? errorMessage(clips.error ?? remove.error)} />
            {clips.data?.map((c) => (
              <Card key={c.id} style={{ gap: 8 }}>
                <Text style={styles.title}>{c.title}</Text>
                <Text style={formStyles.muted}>{c.kind === "music" ? "Music" : c.source === "tts" ? "Text-to-speech" : c.source === "recording" ? "Recording" : "Uploaded"}{c.duration_ms ? ` · ${formatDuration(c.duration_ms)}` : ""}</Text>
                <View style={{ flexDirection: "row", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                  {c.url && <AudioPlay uri={c.url} label={c.title} />}
                  {c.url && <Pressable onPress={() => { setShareError(null); shareClip(c).catch(() => setShareError("Couldn't share that recording.")); }} accessibilityRole="button"><Text style={formStyles.link}>Share file…</Text></Pressable>}
                  <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${c.title}`} onPress={() => Alert.alert(`Delete “${c.title}”?`,
                    "Pages and gifts that use it will show that the recording isn't available.", [
                      { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => remove.mutate(c.id) }])}>
                    <Text style={formStyles.danger}>Delete</Text></Pressable>
                </View>
              </Card>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
  time: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.deepBurgundy },
});
