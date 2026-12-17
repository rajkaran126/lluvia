import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MOMENT_COMPONENT_LABELS } from "@lluvia/contracts";
import { Pill } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useContacts, useMomentTemplates } from "@/lib/queries";
import { theme } from "@/lib/theme";

export default function NewMomentScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ template?: string; contact?: string }>();
  const templates = useMomentTemplates();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [picked, setPicked] = useState<string | null>(params.template ?? null);
  const [contactId, setContactId] = useState<string | null>(params.contact ?? null);
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => api.moments.create({ template_key: picked!, contact_id: contactId, recipient_name: name.trim() || undefined }),
    onSuccess: (m) => { void invalidateCelebrations(qc); router.replace({ pathname: "/moments/[id]", params: { id: m.id } }); },
  });
  const chosen = templates.data?.find((t) => t.key === picked);

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="Choose a template" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        {templates.isError && <Banner tone="error" text={errorMessage(templates.error)} />}
        {templates.data?.map((t) => (
          <Pressable key={t.key} disabled={!t.available} onPress={() => setPicked(t.key)} accessibilityRole="radio"
            accessibilityState={{ selected: picked === t.key, disabled: !t.available }}
            accessibilityLabel={`${t.name}. ${t.description}${t.premium ? " LLUVIA Plus." : ""}`}>
            <Card style={[{ gap: 4 }, picked === t.key && { borderColor: theme.colors.metallicCrimson, borderWidth: 2 }, !t.available && { opacity: 0.55 }]}>
              <View style={formStyles.rowBetween}>
                <Text style={styles.title}>{t.name}</Text>
                {t.premium && <Pill text="Plus" strong />}
              </View>
              <Text style={formStyles.body}>{t.description}</Text>
              <Text style={formStyles.muted}>{t.sections.map((s) => MOMENT_COMPONENT_LABELS[s]).join(" · ")}</Text>
            </Card>
          </Pressable>
        ))}
        {chosen && (
          <Card style={{ gap: 12 }}>
            <Text style={formStyles.section}>Who&apos;s it for?</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip label="No one in particular" selected={!contactId} onPress={() => setContactId(null)} />
              {contacts.data?.items.map((c) => <Chip key={c.id} label={c.display_name} selected={contactId === c.id} onPress={() => setContactId(c.id)} />)}
            </ScrollView>
            <Field label="Name to show on the page" value={name} onChangeText={setName} maxLength={60}
              placeholder={contactId ? "Their first name" : "e.g. Asha"} hint="Only what you type or choose appears on the page." />
            <Text style={formStyles.muted}>Choosing a person only helps you find the page later. Their details aren&apos;t put on it.</Text>
            <Banner tone="error" text={errorMessage(create.error)} />
            <MetallicButton label="Create and edit" busy={create.isPending} onPress={() => create.mutate()} />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  title: { flex: 1, fontFamily: theme.fonts.display, fontSize: 19, color: theme.colors.deepBurgundy },
});
