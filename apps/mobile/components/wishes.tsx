import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AIStatus, AIUsage, GreetingLength, GreetingOccasion, GreetingOptions, GreetingTone } from "@lluvia/contracts";
import {
  GREETING_LANGUAGES, GREETING_OCCASION_LABELS, GREETING_OCCASIONS, GREETING_TONE_LABELS, GREETING_TONES,
} from "@lluvia/contracts";
import { Banner, Chip, Field } from "@/components/form";
import { theme } from "@/lib/theme";

export interface GreetingSettings {
  occasion: GreetingOccasion;
  custom_occasion: string;
  language: string;
  tone: GreetingTone;
  length: GreetingLength;
  options: GreetingOptions;
}

/** A labelled, horizontally scrolling single choice. */
export function ChoiceRow<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 12 }}>
        {options.map((o) => (
          <Chip key={String(o.value)} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
        ))}
      </ScrollView>
    </View>
  );
}

/** 1–5 scale as five large tap targets (accessible as an adjustable control). */
export function Scale({ label, low, high, value, onChange }: {
  label: string; low: string; high: string; value: number; onChange: (v: number) => void;
}) {
  return (
    <View
      style={{ gap: 6 }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 1, max: 5, now: value, text: `${value} of 5` }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => onChange(Math.max(1, Math.min(5, value + (e.nativeEvent.actionName === "increment" ? 1 : -1))))}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.muted}>{value} of 5</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => onChange(n)} importantForAccessibility="no" accessibilityElementsHidden
            style={[styles.step, n <= value && styles.stepOn]} hitSlop={4} />
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={styles.tiny}>{low}</Text>
        <Text style={styles.tiny}>{high}</Text>
      </View>
    </View>
  );
}

export function GreetingControls({ value, onChange }: { value: GreetingSettings; onChange: (v: GreetingSettings) => void }) {
  const set = <K extends keyof GreetingSettings>(k: K, v: GreetingSettings[K]) => onChange({ ...value, [k]: v });
  const setOpt = <K extends keyof GreetingOptions>(k: K, v: GreetingOptions[K]) => onChange({ ...value, options: { ...value.options, [k]: v } });
  return (
    <View style={{ gap: 16 }}>
      <ChoiceRow label="Occasion" value={value.occasion} onChange={(v) => set("occasion", v)}
        options={GREETING_OCCASIONS.map((o) => ({ value: o, label: GREETING_OCCASION_LABELS[o] }))} />
      {value.occasion === "custom" && (
        <Field label="What's the occasion?" value={value.custom_occasion} maxLength={60} placeholder="e.g. New home"
          onChangeText={(t) => set("custom_occasion", t)} />
      )}
      <ChoiceRow label="Language" value={value.language} onChange={(v) => set("language", v)}
        options={GREETING_LANGUAGES.map((l) => ({ value: l.code, label: l.code === "en" ? l.label : l.native }))} />
      <ChoiceRow label="Tone" value={value.tone} onChange={(v) => set("tone", v)}
        options={GREETING_TONES.map((t) => ({ value: t, label: GREETING_TONE_LABELS[t] }))} />
      <ChoiceRow label="Length" value={value.length} onChange={(v) => set("length", v)}
        options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} />
      <ChoiceRow label="Emoji" value={value.options.emoji} onChange={(v) => setOpt("emoji", v)}
        options={[{ value: "none", label: "None" }, { value: "some", label: "Some" }, { value: "lots", label: "Lots" }]} />
      <Scale label="Emotion" low="Light" high="Deep" value={value.options.emotional_intensity} onChange={(v) => setOpt("emotional_intensity", v)} />
      <Scale label="Humour" low="None" high="Playful" value={value.options.humour} onChange={(v) => setOpt("humour", v)} />
      <Scale label="Formality" low="Relaxed" high="Formal" value={value.options.formality} onChange={(v) => setOpt("formality", v)} />
      <Scale label="Personal touch" low="General" high="Very personal" value={value.options.personalisation} onChange={(v) => setOpt("personalisation", v)} />
    </View>
  );
}

export function UsageLine({ usage, label = "AI greetings this month" }: { usage: AIUsage; label?: string }) {
  const pct = usage.limit > 0 ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0;
  return (
    <View style={{ gap: 4 }} accessible accessibilityLabel={`${label}: ${usage.used} of ${usage.limit}`}>
      <Text style={styles.muted}>{label}: {usage.used} of {usage.limit}</Text>
      <View style={styles.track}><View style={[styles.fill, { width: `${pct}%` }, pct >= 100 && { backgroundColor: "#C1121F" }]} /></View>
    </View>
  );
}

export function AIAvailability({ status }: { status: AIStatus | undefined }) {
  if (!status) return null;
  if (!status.available) return <Banner text="AI writing isn't set up on this server yet. You can still write greetings yourself and use templates." />;
  if (status.simulated) {
    return <Banner text="Development mode: no AI provider is connected, so “Write with AI” produces clearly labelled sample text in English. It can't translate or change tone." />;
  }
  return null;
}

const styles = StyleSheet.create({
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  muted: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.mutedRose },
  tiny: { fontFamily: theme.fonts.body, fontSize: 11, color: theme.colors.mutedRose },
  step: { flex: 1, height: 28, borderRadius: 8, backgroundColor: theme.colors.softBlush },
  stepOn: { backgroundColor: theme.colors.metallicCrimson },
  track: { height: 6, borderRadius: 3, backgroundColor: theme.colors.softBlush, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: theme.colors.metallicCrimson },
});
