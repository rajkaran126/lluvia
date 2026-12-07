import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Contact } from "@lluvia/contracts";
import { Avatar, Banner, Chip, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { KIND_LABELS, errorMessage, relationshipLabel, whenLabel } from "@/lib/circle";
import { useContacts } from "@/lib/queries";
import { theme } from "@/lib/theme";

const isNative = Platform.OS === "ios" || Platform.OS === "android";

function Row({ c, onPress }: { c: Contact; onPress: () => void }) {
  const o = c.next_occasion;
  const next = o && o.next_date ? `${KIND_LABELS[o.kind]} ${whenLabel(o.days_until)}` : null;
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${c.display_name}, ${relationshipLabel(c)}${c.is_favourite ? ", favourite" : ""}${next ? `. ${next}` : ""}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: "rgba(255,229,236,0.5)" }]}>
      <Avatar name={c.display_name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.name} numberOfLines={1}>{c.display_name}{c.is_favourite ? " ★" : ""}</Text>
        <Text style={formStyles.muted} numberOfLines={1}>{relationshipLabel(c)}</Text>
      </View>
      {next && <Text style={[styles.next, o!.days_until !== null && o!.days_until <= 7 && { color: theme.colors.metallicCrimson }]}>{next}</Text>}
    </Pressable>
  );
}

export default function CircleScreen() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [favourites, setFavourites] = useState(false);
  const [archived, setArchived] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const contacts = useContacts({ q: q || undefined, favourite: favourites || undefined, archived: archived ? "only" : "exclude", sort: "name", limit: 200 });
  const data = contacts.data;
  const full = data ? data.contacts_used >= data.contacts_limit : false;

  const header = (
    <View style={{ gap: 14, paddingBottom: 8 }}>
      <View style={formStyles.rowBetween}>
        <Text style={styles.title} accessibilityRole="header">My Circle</Text>
        <Pressable onPress={() => router.push("/calendar")} accessibilityRole="button" accessibilityLabel="Calendar" hitSlop={10}>
          <Ionicons name="calendar-outline" size={26} color={theme.colors.metallicCrimson} />
        </Pressable>
      </View>
      {data && (
        <View accessible accessibilityLabel={`${data.contacts_used} of ${data.contacts_limit} people on your plan`}>
          <Text style={formStyles.muted}>{data.contacts_used} of {data.contacts_limit} people</Text>
          <View style={styles.meter}><View style={[styles.meterFill, { width: `${Math.min(100, (data.contacts_used / Math.max(1, data.contacts_limit)) * 100)}%` }]} /></View>
        </View>
      )}
      {/* §8: on phones, two primary ways in. Phone import only where the OS contact store exists. */}
      <View style={{ gap: 10 }}>
        <MetallicButton label="Create Contact" onPress={() => router.push("/contact/new")} disabled={full}
          style={{ alignSelf: "stretch" }} accessibilityHint={full ? "Your Circle is full on this plan" : undefined} />
        {isNative && (
          <SecondaryButton label="Import from Phone Contacts" onPress={() => router.push("/import-contacts")} />
        )}
      </View>
      {full && <Banner tone="info" text="Your Circle is full on this plan. Delete someone you no longer need, or upgrade from the web app to add more." />}
      <View style={styles.search}>
        <Ionicons name="search" size={18} color={theme.colors.mutedRose} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search names, emails, numbers" accessibilityLabel="Search your Circle"
          placeholderTextColor="rgba(121,81,94,0.6)" style={styles.searchInput} returnKeyType="search" />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Chip label="Favourites" selected={favourites} onPress={() => setFavourites((f) => !f)} />
        <Chip label="Archived" selected={archived} onPress={() => setArchived((a) => !a)} />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top"]}>
      <FlatList
        data={data?.items ?? []}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={contacts.isRefetching} onRefresh={() => { void contacts.refetch(); }} tintColor={theme.colors.metallicCrimson} />}
        renderItem={({ item, index }) => (
          <View style={[index < (data?.items.length ?? 0) - 1 && formStyles.divider]}>
            <Row c={item} onPress={() => router.push({ pathname: "/contact/[id]", params: { id: item.id } })} />
          </View>
        )}
        ListEmptyComponent={
          contacts.isLoading ? <ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 30 }} />
            : contacts.isError ? (
              <Card style={{ gap: 10, marginTop: 8 }}>
                <Text style={formStyles.body}>{errorMessage(contacts.error)}</Text>
                <SecondaryButton label="Try again" onPress={() => contacts.refetch()} />
              </Card>
            ) : (
              <Card style={{ gap: 8, marginTop: 8, alignItems: "center" }}>
                <Ionicons name="people-outline" size={34} color={theme.colors.metallicRoseGold} />
                <Text style={formStyles.section}>{q || favourites || archived ? "No one matches" : "Your Circle is waiting"}</Text>
                <Text style={[formStyles.muted, { textAlign: "center" }]}>
                  {q || favourites || archived ? "Try a different search or filter." : "Add the people who matter and their special days. Adding someone never sends them anything."}
                </Text>
              </Card>
            )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.deepBurgundy },
  meter: { height: 6, borderRadius: 3, backgroundColor: theme.colors.softBlush, marginTop: 6, overflow: "hidden" },
  meterFill: { height: 6, backgroundColor: theme.colors.metallicCrimson },
  search: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, borderRadius: 12, borderWidth: 1,
    borderColor: "rgba(121,81,94,0.2)", backgroundColor: "#fff", paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal, minHeight: 44 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 64 },
  name: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
  next: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.mutedRose },
});
