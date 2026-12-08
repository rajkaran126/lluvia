import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { CardCreate } from "@lluvia/contracts";
import { Banner, ScreenHeader, formStyles } from "@/components/form";
import { Card } from "@/components/ui";
import { api } from "@/lib/api";
import { CARD_SIZES, blankDoc, docForText } from "@/lib/cardDoc";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, useTemplates } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { occasionLabel } from "@/lib/wishes";

export default function NewCardScreen() {
  const { greeting } = useLocalSearchParams<{ greeting?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const templates = useTemplates("card");
  const started = useRef(false);

  const create = useMutation({
    mutationFn: (body: CardCreate) => api.cards.create(body),
    onSuccess: (c) => { void invalidateWishes(qc); router.replace({ pathname: "/cards/[id]", params: { id: c.id } }); },
  });

  // Opened from a greeting: start a card around its text straight away.
  useEffect(() => {
    if (!greeting || started.current) return;
    started.current = true;
    api.greetings.get(greeting).then(
      (g) => create.mutate({ title: g.contact_name || g.recipient_name ? `Card for ${g.contact_name ?? g.recipient_name}` : "Greeting card",
        doc: docForText(g.body || "Your words"), greeting_id: g.id }),
      () => create.mutate({ title: "Untitled card", doc: blankDoc() }),
    );
  }, [greeting, create]);

  if (greeting) {
    return (
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <ScreenHeader title="New card" />
        <View style={{ padding: 20 }}>
          {create.isError ? <Banner tone="error" text={errorMessage(create.error)} /> : <Text style={formStyles.muted} accessibilityLiveRegion="polite">Preparing your card…</Text>}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title="New card" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }}>
        <Banner tone="error" text={errorMessage(create.error)} />
        <Text style={formStyles.section} accessibilityRole="header">Blank</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {CARD_SIZES.map((s) => (
            <Pressable key={s.id} disabled={create.isPending} accessibilityRole="button" accessibilityLabel={`Blank card, ${s.label}`}
              onPress={() => create.mutate({ title: "Untitled card", doc: blankDoc(s.width, s.height) })} style={{ width: "47%" }}>
              <Card style={{ alignItems: "center", gap: 10 }}>
                <View style={{ width: (s.width / s.height) * 56, height: 56, borderWidth: 1, borderColor: "rgba(121,81,94,0.3)", borderRadius: 4, backgroundColor: "#fff" }} />
                <Text style={styles.label}>{s.label}</Text>
              </Card>
            </Pressable>
          ))}
        </View>
        <Text style={formStyles.section} accessibilityRole="header">From a template</Text>
        {templates.data?.length === 0 && <Text style={formStyles.muted}>No card templates yet.</Text>}
        {templates.data?.map((t) => (
          <Pressable key={t.id} disabled={create.isPending || !t.card_doc} accessibilityRole="button"
            onPress={() => t.card_doc && create.mutate({ title: t.title, doc: t.card_doc, template_ref: t.id })}>
            <Card style={{ gap: 4 }}>
              <Text style={styles.title}>{t.title}</Text>
              <Text style={formStyles.muted}>{t.occasion ? occasionLabel(t.occasion) : "Any occasion"}{t.is_own ? " · Yours" : ""}</Text>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  title: { fontFamily: theme.fonts.display, fontSize: 19, color: theme.colors.deepBurgundy },
});
