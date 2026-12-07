import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Contacts from "expo-contacts/legacy";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, AppState, FlatList, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { ImportCandidate, ImportCommitItem, ImportField, ImportPreview, ImportSummary } from "@lluvia/contracts";
import { Banner, Chip, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, formatPartialDate } from "@/lib/circle";
import { invalidateCircle } from "@/lib/queries";
import { theme } from "@/lib/theme";

/**
 * Spec §9: explain → ask → select → preview → confirm → summary.
 * Every permission outcome has its own honest state; nothing is read before the person agrees,
 * and only the contacts they tick are sent to LLUVIA.
 */
type Access = "checking" | "unsupported" | "undetermined" | "denied" | "blocked" | "granted" | "limited";
type Step = "access" | "loading" | "select" | "preview" | "done";
type Action = ImportCommitItem["action"];

const MAX_CONTACTS = 2000;
const SOURCE = Platform.OS === "ios" ? "ios_contacts" : "android_contacts";
const FIELD_LABELS: Record<ImportField, string> = {
  phones: "Phone numbers", emails: "Emails", birthday: "Birthdays", organisation: "Organisation", job_title: "Job title", nickname: "Nickname",
};
const ALL_FIELDS = Object.keys(FIELD_LABELS) as ImportField[];

async function readAccess(): Promise<Access> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return "unsupported";
  try {
    if (!(await Contacts.isAvailableAsync())) return "unsupported";
  } catch {
    return "unsupported";
  }
  const p = await Contacts.getPermissionsAsync();
  if (p.status === "granted") return p.accessPrivileges === "limited" ? "limited" : "granted";
  if (p.status === "undetermined") return "undetermined";
  // Denied for good, revoked in Settings, or restricted by parental controls / device management.
  return p.canAskAgain ? "denied" : "blocked";
}

function toCandidate(c: Contacts.ExistingContact): ImportCandidate {
  return {
    external_id: c.id ?? null,
    first_name: c.firstName ?? "",
    last_name: c.lastName ?? "",
    display_name: c.name ?? "",
    nickname: c.nickname ?? null,
    phones: (c.phoneNumbers ?? []).map((p) => p.number ?? "").filter(Boolean),
    emails: (c.emails ?? []).map((e) => e.email ?? "").filter(Boolean),
    // expo-contacts months are 0-based (like JavaScript Date).
    birthday: c.birthday && c.birthday.day && c.birthday.month !== undefined
      ? { day: c.birthday.day, month: c.birthday.month + 1, year: c.birthday.year ?? null } : null,
    organisation: c.company ?? null,
    job_title: c.jobTitle ?? null,
  };
}

const nameOf = (c: ImportCandidate) =>
  c.display_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || c.emails?.[0] || c.phones?.[0] || "Unnamed";

export default function ImportContactsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [access, setAccess] = useState<Access>("checking");
  const [step, setStep] = useState<Step>("access");
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [actions, setActions] = useState<Record<number, Action>>({});
  const [fields, setFields] = useState<ImportField[]>(ALL_FIELDS);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commitKey = useRef(newIdempotencyKey());

  const refreshAccess = useCallback(async () => {
    const a = await readAccess();
    setAccess(a);
    // Access revoked while choosing: drop what was read and go back to the explanation.
    if (a !== "granted" && a !== "limited") {
      setStep((s) => (s === "select" || s === "loading" ? "access" : s));
      setCandidates((c) => (c.length ? [] : c));
    }
    return a;
  }, []);

  useEffect(() => {
    void refreshAccess();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") void refreshAccess(); });
    return () => sub.remove();
  }, [refreshAccess]);

  const load = async () => {
    setError(null);
    setStep("loading");
    try {
      const out: ImportCandidate[] = [];
      let offset = 0;
      for (;;) {
        const page = await Contacts.getContactsAsync({
          fields: [Contacts.Fields.FirstName, Contacts.Fields.LastName, Contacts.Fields.Name, Contacts.Fields.Nickname,
            Contacts.Fields.PhoneNumbers, Contacts.Fields.Emails, Contacts.Fields.Birthday, Contacts.Fields.Company,
            Contacts.Fields.JobTitle],
          pageSize: 500, pageOffset: offset, sort: Contacts.SortTypes.FirstName,
        });
        out.push(...page.data.map(toCandidate).filter((c) => nameOf(c) !== "Unnamed"));
        offset += page.data.length;
        if (!page.hasNextPage || page.data.length === 0 || out.length >= MAX_CONTACTS) break;
      }
      setTruncated(out.length >= MAX_CONTACTS);
      const list = out.slice(0, MAX_CONTACTS);
      setCandidates(list);
      setChosen(new Set()); // nothing is pre-selected: the person picks who comes in
      setFilter("");
      setStep("select");
    } catch {
      setError("Your contacts couldn't be read. You can still create contacts by hand.");
      setStep("access");
    }
  };

  const ask = async () => {
    setError(null);
    const p = await Contacts.requestPermissionsAsync();
    const a = await refreshAccess();
    if (p.status === "granted" && (a === "granted" || a === "limited")) await load();
  };

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return candidates.map((c, i) => ({ c, i })).filter(({ c }) =>
      !f || [nameOf(c), ...(c.phones ?? []), ...(c.emails ?? [])].some((v) => v.toLowerCase().includes(f)));
  }, [candidates, filter]);
  const allVisible = visible.length > 0 && visible.every(({ i }) => chosen.has(i));

  const previewMut = useMutation({
    mutationFn: () => api.imports.preview(SOURCE, [...chosen].sort((a, b) => a - b).map((i) => candidates[i])),
    onSuccess: (p) => {
      setPreview(p);
      setActions(Object.fromEntries(p.items.map((it) => [it.index,
        (it.status === "duplicate" ? "merge" : it.status === "already_in_import" ? "skip" : "create") as Action])));
      commitKey.current = newIdempotencyKey();
      setStep("preview");
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const commit = useMutation({
    mutationFn: () => api.imports.commit(SOURCE, preview!.items.map((it) => ({
      candidate: it.candidate, action: actions[it.index], fields,
      merge_into_id: actions[it.index] === "merge" ? it.match?.contact_id : null,
    })), commitKey.current),
    onSuccess: (s) => { setSummary(s); setStep("done"); void invalidateCircle(qc); },
    onError: (e) => setError(errorMessage(e)),
  });

  const creating = preview ? preview.items.filter((it) => actions[it.index] === "create").length : 0;
  const overLimit = preview ? creating > preview.remaining : false;

  const container = (children: React.ReactNode) => (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top", "bottom"]}>
      <ScreenHeader title="Import from Phone" />
      <View style={{ paddingHorizontal: 20 }}><Banner tone="error" text={error} /></View>
      {children}
    </SafeAreaView>
  );

  if (step === "loading" || access === "checking") {
    return container(<ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 40 }} accessibilityLabel="Reading your contacts" />);
  }

  if (step === "access") {
    const explain = (
      <Card style={{ gap: 10 }}>
        <Ionicons name="people-circle-outline" size={40} color={theme.colors.metallicCrimson} />
        <Text style={formStyles.section}>Bring in people from your phone</Text>
        <Text style={formStyles.body}>
          LLUVIA will show your phone contacts here so you can tick the people you want. Only the people you choose are sent to LLUVIA — names, numbers, emails and birthdays.
        </Text>
        <Text style={formStyles.body}>Importing never messages anyone, and LLUVIA never changes your phone&apos;s address book.</Text>
      </Card>
    );
    return container(
      <View style={{ padding: 20, gap: 16 }}>
        {explain}
        {access === "unsupported" && (
          <Banner text="Phone contacts aren't available on this device. You can create contacts by hand instead." />
        )}
        {access === "undetermined" && <MetallicButton label="Continue" onPress={ask} style={{ alignSelf: "stretch" }} accessibilityHint="Your phone will ask for permission" />}
        {access === "denied" && (
          <>
            <Banner text="LLUVIA doesn't have permission to see your contacts yet." />
            <MetallicButton label="Ask again" onPress={ask} style={{ alignSelf: "stretch" }} />
          </>
        )}
        {access === "blocked" && (
          <>
            <Banner text="Access to contacts is turned off for LLUVIA (or restricted on this device). You can turn it on in Settings, then come back." />
            <MetallicButton label="Open Settings" onPress={() => Linking.openSettings()} style={{ alignSelf: "stretch" }} />
          </>
        )}
        {(access === "granted" || access === "limited") && (
          <>
            {access === "limited" && <Banner text="You've shared only some contacts with LLUVIA. You can choose more at any time." />}
            <MetallicButton label="Choose people" onPress={load} style={{ alignSelf: "stretch" }} />
          </>
        )}
        <SecondaryButton label="Create a contact by hand instead" onPress={() => router.replace("/contact/new")} />
      </View>,
    );
  }

  if (step === "select") {
    return container(
      <View style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: 20, gap: 10, paddingBottom: 8 }}>
          {access === "limited" && Platform.OS === "ios" && (
            <Pressable onPress={async () => { await Contacts.presentAccessPickerAsync(); await load(); }} accessibilityRole="button">
              <Text style={formStyles.link}>Share more contacts with LLUVIA</Text>
            </Pressable>
          )}
          {truncated && <Banner text={`Showing the first ${MAX_CONTACTS} contacts. Import these, then search for others.`} />}
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={theme.colors.mutedRose} />
            <TextInput value={filter} onChangeText={setFilter} placeholder="Search" accessibilityLabel="Search your phone contacts"
              placeholderTextColor="rgba(121,81,94,0.6)" style={styles.searchInput} />
          </View>
          <View style={formStyles.rowBetween}>
            <Text style={formStyles.muted} accessibilityLiveRegion="polite">{chosen.size} of {candidates.length} selected</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setChosen((s) => {
              const n = new Set(s);
              visible.forEach(({ i }) => (allVisible ? n.delete(i) : n.add(i)));
              return n;
            })}>
              <Text style={formStyles.link}>{allVisible ? "Select none" : filter ? "Select all matches" : "Select all"}</Text>
            </Pressable>
          </View>
        </View>
        <FlatList
          data={visible}
          keyExtractor={({ i }) => String(i)}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
          ListEmptyComponent={<Text style={[formStyles.muted, { textAlign: "center", marginTop: 20 }]}>{candidates.length ? "No one matches." : "Your phone has no contacts LLUVIA can show."}</Text>}
          renderItem={({ item: { c, i } }) => {
            const on = chosen.has(i);
            return (
              <Pressable onPress={() => setChosen((s) => { const n = new Set(s); if (on) n.delete(i); else n.add(i); return n; })}
                accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={nameOf(c)}
                style={[styles.pick, formStyles.divider]}>
                <Ionicons name={on ? "checkbox" : "square-outline"} size={24} color={on ? theme.colors.metallicCrimson : theme.colors.mutedRose} />
                <View style={{ flex: 1 }}>
                  <Text style={formStyles.body} numberOfLines={1}>{nameOf(c)}</Text>
                  <Text style={formStyles.muted} numberOfLines={1}>
                    {[...(c.phones ?? []), ...(c.emails ?? [])].join(" · ") || "No phone or email"}
                    {c.birthday ? ` · ${formatPartialDate(c.birthday)}` : ""}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
        <View style={styles.footer}>
          <MetallicButton label={previewMut.isPending ? "Checking…" : `Review ${chosen.size}`} busy={previewMut.isPending}
            disabled={chosen.size === 0} onPress={() => { setError(null); previewMut.mutate(); }} style={{ alignSelf: "stretch" }} />
        </View>
      </View>,
    );
  }

  if (step === "preview" && preview) {
    return container(
      <View style={{ flex: 1 }}>
        <FlatList
          data={preview.items}
          keyExtractor={(it) => String(it.index)}
          contentContainerStyle={{ padding: 20, gap: 12 }}
          ListHeaderComponent={
            <View style={{ gap: 12, marginBottom: 8 }}>
              <Card style={{ gap: 10 }}>
                <Text style={formStyles.section}>Details to bring in</Text>
                <Text style={formStyles.muted}>For people already in your Circle, only missing details are added — nothing you saved is overwritten.</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {ALL_FIELDS.map((f) => (
                    <Chip key={f} label={FIELD_LABELS[f]} selected={fields.includes(f)}
                      onPress={() => setFields((cur) => cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f])} />
                  ))}
                </View>
              </Card>
              <Banner tone={overLimit ? "error" : "info"} text={overLimit
                ? `That's ${creating - preview.remaining} more than your plan allows (${preview.contacts_used}/${preview.contacts_limit} used). Skip some people — nothing is imported until it fits.`
                : `Adding ${creating} new · room for ${preview.remaining} more on your plan.`} />
            </View>
          }
          renderItem={({ item: it }) => (
            <Card style={{ gap: 8 }}>
              <Text style={formStyles.body}>{it.candidate.display_name}</Text>
              <Text style={formStyles.muted} numberOfLines={2}>
                {it.status === "new" ? "New" : it.status === "duplicate" ? `Already in your Circle as ${it.match?.display_name}`
                  : it.status === "possible_duplicate" ? `Might be ${it.match?.display_name} (${it.match?.reasons.join(", ")})` : "Repeated in this import"}
              </Text>
              {it.unrecognised_phones.length > 0 && <Text style={[formStyles.muted, { color: "#8A5A00" }]}>Couldn&apos;t read: {it.unrecognised_phones.join(", ")} (kept as typed)</Text>}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={`What to do with ${it.candidate.display_name}`}>
                <Chip label="Add as new" selected={actions[it.index] === "create"} onPress={() => setActions((a) => ({ ...a, [it.index]: "create" }))} />
                {it.match && <Chip label="Add details to existing" selected={actions[it.index] === "merge"} onPress={() => setActions((a) => ({ ...a, [it.index]: "merge" }))} />}
                <Chip label="Skip" selected={actions[it.index] === "skip"} onPress={() => setActions((a) => ({ ...a, [it.index]: "skip" }))} />
              </View>
            </Card>
          )}
        />
        <View style={[styles.footer, { flexDirection: "row", gap: 10 }]}>
          <SecondaryButton label="Back" onPress={() => setStep("select")} />
          <MetallicButton label="Confirm import" busy={commit.isPending} style={{ flex: 1 }}
            disabled={overLimit || preview.items.every((it) => actions[it.index] === "skip")}
            onPress={() => { setError(null); commit.mutate(); }} />
        </View>
      </View>,
    );
  }

  return container(
    <View style={{ padding: 20, gap: 16 }}>
      <Card style={{ gap: 8, alignItems: "center" }}>
        <Ionicons name="checkmark-circle" size={44} color={theme.colors.metallicCrimson} />
        <Text style={formStyles.section} accessibilityRole="header">Import complete</Text>
        <Text style={formStyles.body}>{summary?.created} added · {summary?.merged} updated · {summary?.skipped} skipped</Text>
        <Text style={formStyles.muted}>No one was contacted.</Text>
      </Card>
      <MetallicButton label="Go to My Circle" onPress={() => router.back()} style={{ alignSelf: "stretch" }} />
    </View>,
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, borderRadius: 12, borderWidth: 1,
    borderColor: "rgba(121,81,94,0.2)", backgroundColor: "#fff", paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal, minHeight: 44 },
  pick: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 8 },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(121,81,94,0.2)", backgroundColor: "rgba(255,255,255,0.95)" },
});
