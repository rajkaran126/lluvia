import { Ionicons } from "@expo/vector-icons";
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { MetallicButton, SecondaryButton } from "@/components/ui";
import { formatDuration } from "@/lib/journal";
import { theme } from "@/lib/theme";

const MAX_MS = 30 * 60 * 1000;

/**
 * Records a voice note on the phone (AAC in an .m4a file). The recording stays on the phone until it's
 * added to the entry; nothing is sent anywhere else and it isn't transcribed automatically.
 */
export function VoiceRecorder({ visible, onClose, onDone }: {
  visible: boolean;
  onClose: () => void;
  onDone: (uri: string, durationMs: number) => void;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<"idle" | "recording" | "paused" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const result = useRef<{ uri: string; ms: number } | null>(null);

  useEffect(() => {
    if (!visible) { setPhase("idle"); setError(null); result.current = null; }
  }, [visible]);

  const stop = async () => {
    const ms = state.durationMillis;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    result.current = recorder.uri ? { uri: recorder.uri, ms } : null;
    setPhase("done");
  };

  useEffect(() => {
    if (phase === "recording" && state.durationMillis >= MAX_MS) void stop();
  });

  const start = async () => {
    setError(null);
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setError("LLUVIA needs microphone access to record. You can allow it in your phone's Settings.");
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setPhase("recording");
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">Voice note</Text>
          <Text style={styles.time} accessibilityLiveRegion="polite"
            accessibilityLabel={`Recorded ${formatDuration(phase === "done" ? result.current?.ms ?? 0 : state.durationMillis)}`}>
            {formatDuration(phase === "done" ? result.current?.ms ?? 0 : state.durationMillis)}
          </Text>
          <Text style={styles.meta}>
            {phase === "recording" ? "Recording…" : phase === "paused" ? "Paused" : phase === "done" ? "Ready to add" : "Up to 30 minutes."}
          </Text>
          {error && <Text style={[styles.meta, { color: "#A30E19" }]} accessibilityRole="alert">{error}</Text>}
          <View style={styles.row}>
            {phase === "idle" && (
              <Pressable onPress={() => void start()} accessibilityRole="button" accessibilityLabel="Start recording" style={styles.rec}>
                <Ionicons name="mic" size={30} color="#fff" />
              </Pressable>
            )}
            {(phase === "recording" || phase === "paused") && (
              <>
                <SecondaryButton label={phase === "paused" ? "Resume" : "Pause"} onPress={() => {
                  if (phase === "paused") { recorder.record(); setPhase("recording"); } else { recorder.pause(); setPhase("paused"); }
                }} />
                <MetallicButton label="Stop" onPress={() => void stop()} />
              </>
            )}
            {phase === "done" && result.current && (
              <>
                <SecondaryButton label="Record again" onPress={() => { result.current = null; setPhase("idle"); }} />
                <MetallicButton label="Add to entry" onPress={() => { const r = result.current!; onDone(r.uri, r.ms); }} />
              </>
            )}
          </View>
          <Pressable onPress={async () => {
            if (phase === "recording" || phase === "paused") await recorder.stop();
            onClose();
          }} accessibilityRole="button" style={{ alignSelf: "center", padding: 10 }}>
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(89,13,34,0.35)", justifyContent: "flex-end" },
  sheet: { backgroundColor: theme.colors.metallicPearlWhite, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 10, paddingBottom: 40 },
  title: { fontFamily: theme.fonts.display, fontSize: 24, color: theme.colors.deepBurgundy, textAlign: "center" },
  time: { fontFamily: theme.fonts.semibold, fontSize: 40, color: theme.colors.deepBurgundy, textAlign: "center", fontVariant: ["tabular-nums"] },
  meta: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.mutedRose, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "center", gap: 12, marginTop: 8 },
  rec: { width: 72, height: 72, borderRadius: 36, backgroundColor: theme.colors.metallicCrimson, alignItems: "center", justifyContent: "center" },
  cancel: { fontFamily: theme.fonts.medium, fontSize: 15, color: theme.colors.metallicCrimson },
});
