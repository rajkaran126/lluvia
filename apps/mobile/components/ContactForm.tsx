import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import type { ContactCreate, ContactDetail, PartialDate, RelationshipType } from "@lluvia/contracts";
import { Banner, Chip, DateFields, Field, formStyles } from "@/components/form";
import { Card, MetallicButton } from "@/components/ui";
import { RELATIONSHIPS, draftFromPartial, emptyDate, partialFromDraft, type DateDraft } from "@/lib/circle";
import { theme } from "@/lib/theme";

export interface MobileContactDraft {
  first_name: string;
  last_name: string;
  nickname: string;
  relationship_type: RelationshipType;
  relationship_label: string;
  phones: string[];
  emails: string[];
  organisation: string;
  job_title: string;
  notes: string;
  is_favourite: boolean;
  birthday: DateDraft;
  anniversary: DateDraft;
}

export const emptyMobileDraft = (): MobileContactDraft => ({
  first_name: "", last_name: "", nickname: "", relationship_type: "friend", relationship_label: "",
  phones: [""], emails: [""], organisation: "", job_title: "", notes: "", is_favourite: false,
  birthday: emptyDate, anniversary: emptyDate,
});

export function draftFromDetail(c: ContactDetail): MobileContactDraft {
  return {
    first_name: c.first_name, last_name: c.last_name, nickname: c.nickname ?? "",
    relationship_type: c.relationship_type, relationship_label: c.relationship_label ?? "",
    phones: c.phones.length ? [...c.phones] : [""], emails: c.emails.length ? [...c.emails] : [""],
    organisation: c.organisation ?? "", job_title: c.job_title ?? "", notes: c.notes ?? "", is_favourite: c.is_favourite,
    birthday: draftFromPartial(c.occasions.find((o) => o.kind === "birthday")),
    anniversary: draftFromPartial(c.occasions.find((o) => o.kind === "anniversary")),
  };
}

type Errors = Partial<Record<"name" | "phones" | "emails" | "relationship_label" | "birthday" | "anniversary", string>>;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validates and builds the API payload. Preferences and Muse permissions aren't edited here, so they're never sent. */
export function buildMobilePayload(d: MobileContactDraft, withDates: boolean): { payload?: ContactCreate; errors: Errors } {
  const errors: Errors = {};
  if (!d.first_name.trim() && !d.last_name.trim()) errors.name = "Add at least a first or last name.";
  if (d.relationship_type === "custom" && !d.relationship_label.trim()) errors.relationship_label = "Describe the relationship.";
  const phones = d.phones.map((p) => p.trim()).filter(Boolean);
  if (phones.some((p) => !/\d/.test(p))) errors.phones = "A phone number needs digits.";
  const emails = d.emails.map((e) => e.trim()).filter(Boolean);
  if (emails.some((e) => !EMAIL_RE.test(e))) errors.emails = "Check the email address — it doesn't look complete.";
  let birthday: PartialDate | null = null, anniversary: PartialDate | null = null;
  if (withDates) {
    const b = partialFromDraft(d.birthday), a = partialFromDraft(d.anniversary);
    if (b === "invalid") errors.birthday = "Enter a real day and month (the year is optional)."; else birthday = b;
    if (a === "invalid") errors.anniversary = "Enter a real day and month (the year is optional)."; else anniversary = a;
  }
  if (Object.keys(errors).length) return { errors };
  const text = (v: string) => v.trim() || null;
  const fields: ContactCreate = {
    first_name: d.first_name.trim(), last_name: d.last_name.trim(), nickname: text(d.nickname),
    relationship_type: d.relationship_type,
    relationship_label: d.relationship_type === "custom" ? text(d.relationship_label) : null,
    phones, emails, organisation: text(d.organisation), job_title: text(d.job_title), notes: text(d.notes),
    is_favourite: d.is_favourite,
  };
  return { payload: withDates ? { ...fields, birthday, anniversary } : fields, errors };
}

function ListFields({ label, values, onChange, keyboardType, error, placeholder }: {
  label: string; values: string[]; onChange: (v: string[]) => void; keyboardType: "phone-pad" | "email-address";
  error?: string; placeholder: string;
}) {
  return (
    <View style={{ gap: 8 }}>
      {values.map((v, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <Field label={i === 0 ? label : `${label} ${i + 1}`} value={v} keyboardType={keyboardType} autoCapitalize="none"
            placeholder={placeholder} style={{ flex: 1 }} error={i === values.length - 1 ? error : undefined}
            onChangeText={(t) => onChange(values.map((x, j) => (j === i ? t : x)))} />
          {values.length > 1 && (
            <Pressable onPress={() => onChange(values.filter((_, j) => j !== i))} accessibilityRole="button"
              accessibilityLabel={`Remove ${label.toLowerCase()} ${i + 1}`} style={{ padding: 12 }}>
              <Text style={formStyles.danger}>Remove</Text>
            </Pressable>
          )}
        </View>
      ))}
      {values.length < 10 && (
        <Pressable onPress={() => onChange([...values, ""])} accessibilityRole="button" hitSlop={8}>
          <Text style={formStyles.link}>+ Add another {label.toLowerCase()}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function MobileContactForm({ initial, withDates, submitLabel, submitting, serverError, onSubmit }: {
  initial: MobileContactDraft;
  withDates: boolean;
  submitLabel: string;
  submitting: boolean;
  serverError: string | null;
  onSubmit: (payload: ContactCreate) => void;
}) {
  const [d, setD] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const set = <K extends keyof MobileContactDraft>(k: K, v: MobileContactDraft[K]) => setD((p) => ({ ...p, [k]: v }));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Banner tone="error" text={Object.keys(errors).length ? "A few details need attention before saving." : serverError} />
        <Card style={{ gap: 14 }}>
          <Field label="First name" value={d.first_name} onChangeText={(t) => set("first_name", t)} error={errors.name} autoComplete="off" maxLength={120} />
          <Field label="Last name" value={d.last_name} onChangeText={(t) => set("last_name", t)} autoComplete="off" maxLength={120} />
          <Field label="Nickname (optional)" value={d.nickname} onChangeText={(t) => set("nickname", t)} maxLength={200} />
          <Text style={{ fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy }}>Relationship</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
            {RELATIONSHIPS.map((r) => (
              <Chip key={r.value} label={r.label} selected={d.relationship_type === r.value} onPress={() => set("relationship_type", r.value)} />
            ))}
          </View>
          {d.relationship_type === "custom" && (
            <Field label="Describe the relationship" value={d.relationship_label} onChangeText={(t) => set("relationship_label", t)}
              placeholder="e.g. Neighbour" error={errors.relationship_label} maxLength={60} />
          )}
          <View style={formStyles.rowBetween}>
            <Text style={formStyles.body}>Favourite</Text>
            <Switch value={d.is_favourite} onValueChange={(v) => set("is_favourite", v)} accessibilityLabel="Favourite"
              trackColor={{ true: theme.colors.metallicCrimson, false: "#ddd" }} />
          </View>
        </Card>
        <Card style={{ gap: 14 }}>
          <Text style={formStyles.section}>Ways to reach them</Text>
          <ListFields label="Phone" values={d.phones} onChange={(v) => set("phones", v)} keyboardType="phone-pad" error={errors.phones} placeholder="+91 98000 00000" />
          <ListFields label="Email" values={d.emails} onChange={(v) => set("emails", v)} keyboardType="email-address" error={errors.emails} placeholder="name@example.com" />
          <Field label="Organisation (optional)" value={d.organisation} onChangeText={(t) => set("organisation", t)} maxLength={200} />
          <Field label="Job title (optional)" value={d.job_title} onChangeText={(t) => set("job_title", t)} maxLength={200} />
        </Card>
        {withDates && (
          <Card style={{ gap: 14 }}>
            <Text style={formStyles.section}>Special days</Text>
            <Text style={formStyles.muted}>Leave the year blank if you don&apos;t know it.</Text>
            <DateFields label="Birthday" value={d.birthday} onChange={(v) => set("birthday", v)} error={errors.birthday} />
            <DateFields label="Anniversary" value={d.anniversary} onChange={(v) => set("anniversary", v)} error={errors.anniversary} />
          </Card>
        )}
        <Card style={{ gap: 10 }}>
          <Field label="Private notes" value={d.notes} onChangeText={(t) => set("notes", t)} multiline maxLength={5000}
            style={{ minHeight: 90 }} />
          <Text style={formStyles.muted}>Groups, interests, gift ideas and LLUVIA Muse permissions can be edited in the web app for now.</Text>
        </Card>
        <MetallicButton label={submitLabel} busy={submitting} style={{ alignSelf: "stretch" }} onPress={() => {
          const { payload, errors: errs } = buildMobilePayload(d, withDates);
          setErrors(errs);
          if (payload) onSubmit(payload);
        }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
