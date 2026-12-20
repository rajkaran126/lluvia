import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as ImagePicker from "expo-image-picker";
import { Pressable, Share, StyleSheet, Text, View } from "react-native";
import type { MomentAsset } from "@lluvia/contracts";
import { api } from "@/lib/api";
import { theme } from "@/lib/theme";

/** Pick a photo from the library and upload it for a surprise page or gift (re-encoded on the server). */
export async function pickAndUploadPhoto(): Promise<MomentAsset | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  const type = a.mimeType ?? "image/jpeg";
  const form = new FormData();
  form.append("file", { uri: a.uri, name: a.fileName ?? `photo.${type.split("/")[1] ?? "jpg"}`, type } as unknown as Blob);
  return api.moments.uploadPhoto(form);
}

const KIND: Record<string, string> = { note: "letter", photo: "photo", audio: "recording", video: "video", memory: "memory" };
/** "1 letter, 2 photos" — what's inside a time capsule, without showing it. */
export const describeSummary = (s: Record<string, number | undefined>) =>
  Object.entries(s).filter(([, n]) => n).map(([k, n]) => `${n} ${KIND[k] ?? k}${n === 1 ? "" : "s"}`).join(", ") || "Empty";

/** The system share sheet with a link. LLUVIA sends nothing itself. */
export function shareLink(url: string, message: string) {
  return Share.share({ message: `${message} ${url}`, url }).catch(() => undefined);
}

export function AudioPlay({ uri, label }: { uri: string; label: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const toggle = () => {
    if (status.playing) player.pause();
    else {
      if (status.didJustFinish || (status.duration && status.currentTime >= status.duration - 0.05)) player.seekTo(0);
      player.play();
    }
  };
  return (
    <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={`${status.playing ? "Pause" : "Play"} ${label}`}
      style={styles.play}>
      <Ionicons name={status.playing ? "pause" : "play"} size={18} color="#fff" />
      <Text style={styles.playText}>{status.playing ? "Pause" : "Play"}</Text>
    </Pressable>
  );
}

export function Pill({ text, strong }: { text: string; strong?: boolean }) {
  return (
    <View style={[styles.pill, strong && { backgroundColor: "#FBD5DE" }]}>
      <Text style={[styles.pillText, strong && { color: "#8D1236", fontFamily: theme.fonts.semibold }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  play: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 40, paddingHorizontal: 14,
    borderRadius: 999, backgroundColor: theme.colors.metallicCrimson },
  playText: { color: "#fff", fontFamily: theme.fonts.medium, fontSize: 14 },
  pill: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: theme.colors.softBlush },
  pillText: { fontFamily: theme.fonts.medium, fontSize: 12, color: theme.colors.deepBurgundy },
});
