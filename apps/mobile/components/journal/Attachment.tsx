import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { formatDuration } from "@/lib/journal";
import { theme } from "@/lib/theme";

export interface AttachmentView {
  id: string;
  kind: "photo" | "audio";
  /** File or signed URL; null while locked, decrypting or missing. */
  uri: string | null;
  state: "uploaded" | "pending" | "failed" | "locked";
  error?: string;
  durationMs: number | null;
  width?: number | null;
  height?: number | null;
}

function AudioRow({ uri, durationMs }: { uri: string; durationMs: number | null }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const total = (status.duration ? status.duration * 1000 : durationMs) ?? 0;
  return (
    <View style={styles.audio}>
      <Pressable onPress={() => (status.playing ? player.pause() : (status.didJustFinish || (total && status.currentTime * 1000 >= total - 50) ? (player.seekTo(0), player.play()) : player.play()))}
        accessibilityRole="button" accessibilityLabel={status.playing ? "Pause voice note" : "Play voice note"} style={styles.play}>
        <Ionicons name={status.playing ? "pause" : "play"} size={22} color="#fff" />
      </Pressable>
      <Text style={styles.meta}>{formatDuration(status.currentTime * 1000)} / {formatDuration(total)}</Text>
    </View>
  );
}

export function AttachmentCard({ view, onRemove }: { view: AttachmentView | undefined; onRemove?: () => void }) {
  if (!view) {
    return <View style={styles.card}><Text style={styles.meta}>This file isn&apos;t available.</Text></View>;
  }
  const label = view.kind === "photo" ? "Photo" : "Voice note";
  const note = view.state === "pending" ? "Waiting to upload" : view.state === "failed" ? `Couldn't upload: ${view.error ?? "try again later"}`
    : view.state === "locked" ? "Unlock your Vault to see this" : null;
  return (
    <View style={styles.card}>
      {view.kind === "photo" ? (
        view.uri ? (
          <Image source={{ uri: view.uri }} accessibilityLabel="Photo in this entry" resizeMode="cover"
            style={{ width: "100%", aspectRatio: view.width && view.height ? view.width / view.height : 4 / 3, borderRadius: 10 }} />
        ) : (
          <View style={styles.placeholder}><Ionicons name="image-outline" size={28} color={theme.colors.mutedRose} /></View>
        )
      ) : view.uri ? (
        <AudioRow uri={view.uri} durationMs={view.durationMs} />
      ) : (
        <View style={styles.audio}><Ionicons name="mic-outline" size={22} color={theme.colors.mutedRose} />
          <Text style={styles.meta}>{label}{view.durationMs ? ` · ${formatDuration(view.durationMs)}` : ""}</Text></View>
      )}
      <View style={styles.footer}>
        {note ? <Text style={[styles.meta, view.state === "failed" && { color: "#A30E19" }]}>{note}</Text> : <View />}
        {onRemove && (
          <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${label.toLowerCase()}`} hitSlop={8}>
            <Text style={styles.remove}>Remove</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: 1, borderColor: "rgba(121,81,94,0.15)", backgroundColor: "#fff", padding: 8, gap: 6 },
  placeholder: { height: 160, borderRadius: 10, backgroundColor: theme.colors.softBlush, alignItems: "center", justifyContent: "center" },
  audio: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 4 },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.metallicCrimson, alignItems: "center", justifyContent: "center" },
  meta: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.mutedRose },
  footer: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 4 },
  remove: { fontFamily: theme.fonts.medium, fontSize: 14, color: "#A30E19" },
});
