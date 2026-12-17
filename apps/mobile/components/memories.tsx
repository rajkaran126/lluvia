import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import type { Memory } from "@lluvia/contracts";
import { MEMORY_CATEGORY_LABELS } from "@lluvia/contracts";
import { Banner, formStyles } from "@/components/form";
import { Card } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { theme } from "@/lib/theme";

export function MemoryRow({ m, onChanged }: { m: Memory; onChanged: () => void }) {
  const router = useRouter();
  const toggle = useMutation({
    mutationFn: () => api.memories.update(m.id, { version: m.version, ai_allowed: !m.ai_allowed }), onSuccess: onChanged,
  });
  const remove = useMutation({ mutationFn: () => api.memories.remove(m.id), onSuccess: onChanged });
  const origin = m.origin === "journal"
    ? (m.sources[0]?.source_deleted_at ? "From a diary entry (since deleted)" : "From your diary")
    : m.origin === "muse" ? "Saved with Muse" : null;
  return (
    <Card style={{ gap: 6 }}>
      <Pressable onPress={() => router.push({ pathname: "/memories/edit", params: { id: m.id } })} accessibilityRole="button"
        accessibilityLabel={`${m.title}. ${MEMORY_CATEGORY_LABELS[m.category]}.${m.ai_allowed ? "" : " AI off."} Edit`} style={{ gap: 4 }}>
        <Text style={styles.title}>{m.is_pinned ? "★ " : ""}{m.title}</Text>
        {m.body ? <Text style={formStyles.body} numberOfLines={4}>{m.body}</Text> : null}
        <Text style={formStyles.muted}>
          {[MEMORY_CATEGORY_LABELS[m.category], m.contact_name, m.happened_on, origin, m.ai_allowed ? null : "AI off"].filter(Boolean).join(" · ")}
        </Text>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 18 }}>
        <Pressable onPress={() => toggle.mutate()} accessibilityRole="button" hitSlop={8}
          accessibilityLabel={`${m.ai_allowed ? "Stop AI using" : "Let AI use"} ${m.title}`}>
          <Text style={formStyles.link}>{m.ai_allowed ? "Turn AI off" : "Allow AI"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" hitSlop={8} accessibilityLabel={`Delete ${m.title}`}
          onPress={() => Alert.alert("Delete this memory?", `“${m.title}” will be deleted permanently.`, [
            { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => remove.mutate() }])}>
          <Text style={formStyles.danger}>Delete</Text>
        </Pressable>
      </View>
      {(toggle.error || remove.error) ? <Banner tone="error" text={errorMessage(toggle.error ?? remove.error)} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
});
