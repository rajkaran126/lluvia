import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { MoodKind } from "@lluvia/contracts";
import { MetallicButton } from "@/components/ui";
import { MOODS } from "@/lib/journal";
import { theme } from "@/lib/theme";

export interface MoodChoice { mood: MoodKind; intensity: number | null; custom_label: string | null; note: string | null }

/** Self-reported mood (spec §14). Nothing here is scored, interpreted or diagnosed. */
export function MoodPicker({ onSave, compact }: { onSave: (c: MoodChoice) => Promise<void> | void; compact?: boolean }) {
  const [mood, setMood] = useState<MoodKind | null>(null);
  const [intensity, setIntensity] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.label}>How are you feeling?</Text>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Mood">
        {MOODS.map((m) => (
          <Pressable key={m.value} onPress={() => setMood(m.value)} accessibilityRole="radio" accessibilityLabel={m.label}
            accessibilityState={{ checked: mood === m.value }}
            style={[styles.mood, mood === m.value && { borderColor: theme.colors.metallicCrimson, backgroundColor: theme.colors.softBlush }]}>
            <Text style={{ fontSize: 18 }} importantForAccessibility="no">{m.emoji}</Text>
            <Text style={styles.moodText}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      {mood && (
        <>
          {mood === "custom" && (
            <TextInput value={label} onChangeText={setLabel} placeholder="Your word for it" maxLength={40}
              accessibilityLabel="Your word for the mood" placeholderTextColor="rgba(121,81,94,0.6)" style={styles.input} />
          )}
          <Text style={styles.label}>How strongly? (optional)</Text>
          <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Intensity">
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable key={n} onPress={() => setIntensity(intensity === n ? null : n)} accessibilityRole="radio"
                accessibilityLabel={`${n} of 5`} accessibilityState={{ checked: intensity === n }}
                style={[styles.dot, intensity === n && { backgroundColor: theme.colors.metallicCrimson, borderColor: theme.colors.metallicCrimson }]}>
                <Text style={[styles.moodText, intensity === n && { color: "#fff" }]}>{n}</Text>
              </Pressable>
            ))}
          </View>
          {!compact && (
            <TextInput value={note} onChangeText={setNote} placeholder="A few words (optional)" maxLength={500}
              accessibilityLabel="A few words about the mood, optional" placeholderTextColor="rgba(121,81,94,0.6)" style={styles.input} />
          )}
          <MetallicButton label="Save mood" busy={busy} disabled={mood === "custom" && !label.trim()} onPress={async () => {
            setBusy(true);
            try {
              await onSave({ mood, intensity, custom_label: mood === "custom" ? label.trim() : null, note: note.trim() || null });
              setMood(null); setIntensity(null); setLabel(""); setNote("");
            } finally {
              setBusy(false);
            }
          }} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  mood: {
    flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 999,
    borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
  },
  moodText: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.charcoal },
  dot: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: "rgba(121,81,94,0.3)", alignItems: "center",
    justifyContent: "center", backgroundColor: "#fff",
  },
  input: {
    minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    paddingHorizontal: 14, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
});
