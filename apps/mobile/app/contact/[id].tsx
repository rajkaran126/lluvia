import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError, isVersionConflict } from "@lluvia/api-client";
import type { ContactDetail, ContactUpdate, Occasion, OccasionKind } from "@lluvia/contracts";
import { Avatar, Banner, Chip, DateFields, Field, ScreenHeader, formStyles } from "@/components/form";
import { MemoryRow } from "@/components/memories";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import {
  KIND_LABELS, SOURCE_LABELS, emptyDate, errorMessage, occasionLine, partialFromDraft, relationshipLabel, whenLabel,
} from "@/lib/circle";
import { invalidateCircle, invalidateIntelligence, keys, useContact, useMemories } from "@/lib/queries";
import { theme } from "@/lib/theme";

function AddOccasion({ contactId, onDone }: { contactId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<OccasionKind>("birthday");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(emptyDate);
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => {
      const d = partialFromDraft(date);
      if (!d || d === "invalid") throw new Error("Enter a real day and month (the year is optional).");
      if (kind === "custom" && !title.trim()) throw new Error("Give this occasion a name.");
      return api.occasions.create({ contact_id: contactId, kind, date: d, title: title.trim() || null });
    },
    onSuccess: () => { void invalidateCircle(qc); onDone(); },
    onError: (e) => setError(e instanceof ApiError ? errorMessage(e) : (e as Error).message),
  });
  return (
    <View style={{ gap: 12, paddingTop: 8 }}>
      <Banner tone="error" text={error} />
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {(["birthday", "anniversary", "custom"] as OccasionKind[]).map((k) => (
          <Chip key={k} label={k === "custom" ? "Something else" : KIND_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </View>
      {kind === "custom" && <Field label="Name" value={title} onChangeText={setTitle} placeholder="e.g. Graduation" maxLength={120} />}
      <DateFields label="Date" value={date} onChange={setDate} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <SecondaryButton label="Cancel" onPress={onDone} />
        <MetallicButton label="Add" busy={add.isPending} onPress={() => { setError(null); add.mutate(); }} />
      </View>
    </View>
  );
}

export default function ContactScreen() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const contact = useContact(id);
  const [adding, setAdding] = useState(false);

  const update = useMutation({
    mutationFn: ({ patch, version }: { patch: Omit<ContactUpdate, "version">; version: number }) => api.contacts.update(id, { ...patch, version }),
    onSuccess: (c) => { qc.setQueryData(keys.contact(id), c); void invalidateCircle(qc); },
    onError: (err) => {
      if (isVersionConflict(err)) qc.setQueryData(keys.contact(id), err.details.current as ContactDetail);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.contacts.remove(id),
    onSuccess: () => { qc.removeQueries({ queryKey: keys.contact(id) }); void invalidateCircle(qc); router.back(); },
  });
  const removeOccasion = useMutation({
    mutationFn: (oid: string) => api.occasions.remove(oid),
    onSuccess: () => void invalidateCircle(qc),
  });

  if (contact.isLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }}>
        <ScreenHeader title="" />
        <ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 40 }} />
      </SafeAreaView>
    );
  }
  if (!contact.data) {
    const missing = contact.error instanceof ApiError && contact.error.status === 404;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }}>
        <ScreenHeader title="" />
        <View style={{ padding: 20 }}>
          <Banner tone="error" text={missing ? "This person isn't in your Circle any more. They may have been deleted or merged on another device." : errorMessage(contact.error)} />
        </View>
      </SafeAreaView>
    );
  }
  const c = contact.data;
  const quick = (patch: Omit<ContactUpdate, "version">) => update.mutate({ patch, version: c.version });

  const confirmDelete = () =>
    Alert.alert(`Delete ${c.display_name}?`,
      "Their occasions go too. This can't be undone in the app, and their details are permanently erased within 30 days.",
      [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => remove.mutate() }]);
  const confirmDeleteOccasion = (o: Occasion) =>
    Alert.alert(`Delete “${o.title}”?`, "It will disappear from your calendar.",
      [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => removeOccasion.mutate(o.id) }]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <ScreenHeader title="" right={
        <Pressable onPress={() => router.push({ pathname: "/contact/edit/[id]", params: { id } })} accessibilityRole="button" hitSlop={10}>
          <Text style={formStyles.link}>Edit</Text>
        </Pressable>
      } />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }}>
        {created ? <Banner tone="success" text={`${c.display_name} has been added to your Circle. Nothing was sent to them.`} /> : null}
        {c.archived ? <Banner text={`${c.display_name} is archived — hidden from your Circle and calendar, but nothing is lost.`} /> : null}
        <Banner tone="error" text={update.error ? errorMessage(update.error) : errorMessage(remove.error ?? removeOccasion.error)} />
        <View style={{ alignItems: "center", gap: 6 }}>
          <Avatar name={c.display_name} size={84} />
          <Text style={{ fontFamily: theme.fonts.display, fontSize: 30, color: theme.colors.deepBurgundy, textAlign: "center" }} accessibilityRole="header">
            {c.display_name}
          </Text>
          <Text style={formStyles.muted}>
            {relationshipLabel(c)}{c.nickname ? ` · “${c.nickname}”` : ""}
          </Text>
          <Chip label={c.is_favourite ? "★ Favourite" : "☆ Add to favourites"} selected={c.is_favourite}
            onPress={() => quick({ is_favourite: !c.is_favourite })} />
        </View>

        <Card style={{ gap: 4 }}>
          <View style={formStyles.rowBetween}>
            <Text style={formStyles.section}>Occasions</Text>
            {!adding && (
              <Pressable onPress={() => setAdding(true)} accessibilityRole="button" hitSlop={10}><Text style={formStyles.link}>+ Add</Text></Pressable>
            )}
          </View>
          {adding && <AddOccasion contactId={c.id} onDone={() => setAdding(false)} />}
          {c.occasions.length === 0 && !adding ? (
            <Text style={formStyles.muted}>No occasions yet.</Text>
          ) : c.occasions.map((o) => (
            <View key={o.id} style={[formStyles.rowBetween, { paddingVertical: 10 }]} accessible={false}>
              <Ionicons name="gift-outline" size={20} color={theme.colors.metallicCrimson} />
              <View style={{ flex: 1 }}>
                <Text style={formStyles.body}>{o.title}</Text>
                <Text style={formStyles.muted}>{occasionLine(o)} · {whenLabel(o.days_until)}</Text>
              </View>
              <Pressable onPress={() => confirmDeleteOccasion(o)} accessibilityRole="button" accessibilityLabel={`Delete ${o.title}`} hitSlop={10} style={{ padding: 6 }}>
                <Ionicons name="trash-outline" size={20} color={theme.colors.mutedRose} />
              </Pressable>
            </View>
          ))}
        </Card>

        <ContactMemoriesCard contactId={c.id} aiAllowed={c.ai_context_allowed} />

        <View style={{ flexDirection: "row", gap: 18, flexWrap: "wrap" }}>
          <Pressable onPress={() => router.push({ pathname: "/moments/new", params: { contact: c.id } })} accessibilityRole="button">
            <Text style={formStyles.link}>Make a surprise page</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: "/gifts/new", params: { contact: c.id } })} accessibilityRole="button">
            <Text style={formStyles.link}>Send a virtual gift</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: "/rituals", params: { contact: c.id } })} accessibilityRole="button">
            <Text style={formStyles.link}>Rituals</Text></Pressable>
          <Pressable onPress={() => router.push({ pathname: "/recap", params: { contact: c.id } })} accessibilityRole="button">
            <Text style={formStyles.link}>Year recap</Text></Pressable>
        </View>

        <Card style={{ gap: 8 }}>
          <Text style={formStyles.section}>Contact details</Text>
          {c.phones.length === 0 && c.emails.length === 0 && <Text style={formStyles.muted}>No phone or email saved.</Text>}
          {c.phones.map((p) => <Text key={p} style={formStyles.body} accessibilityLabel={`Phone ${p}`}>{p}</Text>)}
          {c.emails.map((e) => <Text key={e} style={formStyles.body} accessibilityLabel={`Email ${e}`}>{e}</Text>)}
          {(c.organisation || c.job_title) && <Text style={formStyles.muted}>{[c.job_title, c.organisation].filter(Boolean).join(", ")}</Text>}
          <Text style={[formStyles.muted, { fontSize: 12 }]}>Saving someone here never contacts them.</Text>
        </Card>

        {c.notes ? (
          <Card style={{ gap: 8 }}>
            <Text style={formStyles.section}>Private notes</Text>
            <Text style={formStyles.body}>{c.notes}</Text>
          </Card>
        ) : null}

        <Card style={{ gap: 8 }}>
          <Text style={formStyles.section}>Where this came from</Text>
          <Text style={formStyles.muted}>{c.sources.map((s) => SOURCE_LABELS[s]).join(", ")}</Text>
        </Card>

        <View style={{ gap: 10 }}>
          <SecondaryButton label={c.archived ? "Restore from archive" : "Archive"} onPress={() => quick({ archived: !c.archived })} />
          <Pressable onPress={confirmDelete} accessibilityRole="button" style={{ alignItems: "center", padding: 14 }}>
            <Text style={formStyles.danger}>Delete {c.first_name || c.display_name}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ContactMemoriesCard({ contactId, aiAllowed }: { contactId: string; aiAllowed: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const memories = useMemories({ contact_id: contactId, limit: 20 });
  const items = memories.data?.items ?? [];
  return (
    <View style={{ gap: 10 }}>
      <View style={formStyles.rowBetween}>
        <Text style={formStyles.section}>Memories</Text>
        <Pressable onPress={() => router.push({ pathname: "/memories/edit", params: { contact: contactId } })}
          accessibilityRole="button" accessibilityLabel="Add a memory about this person" hitSlop={10}>
          <Text style={formStyles.link}>Add</Text>
        </Pressable>
      </View>
      {items.length === 0 && <Text style={formStyles.muted}>Nothing yet. Keep moments you&apos;ve shared, or things they love.</Text>}
      {items.slice(0, 3).map((m) => <MemoryRow key={m.id} m={m} onChanged={() => void invalidateIntelligence(qc)} />)}
      {items.length > 3 && (
        <Pressable onPress={() => router.push({ pathname: "/memories", params: { contact: contactId } })} accessibilityRole="link">
          <Text style={formStyles.link}>All {items.length} memories</Text>
        </Pressable>
      )}
      {!aiAllowed && <Text style={formStyles.muted}>AI may not use anything you&apos;ve saved about this person.</Text>}
    </View>
  );
}
