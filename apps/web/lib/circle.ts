import type {
  AiField, Contact, ContactSource, Occasion, OccasionKind, PartialDate, PreferenceField, RelationshipType,
} from "@lluvia/contracts";

export const RELATIONSHIPS: { value: RelationshipType; label: string }[] = [
  { value: "family", label: "Family" },
  { value: "friend", label: "Friend" },
  { value: "partner", label: "Partner" },
  { value: "colleague", label: "Colleague" },
  { value: "mentor", label: "Mentor" },
  { value: "classmate", label: "Classmate" },
  { value: "professional", label: "Professional" },
  { value: "custom", label: "Other…" },
];

export const relationshipLabel = (c: Pick<Contact, "relationship_type" | "relationship_label">) =>
  c.relationship_type === "custom"
    ? c.relationship_label || "Other"
    : RELATIONSHIPS.find((r) => r.value === c.relationship_type)?.label ?? c.relationship_type;

export const PREFERENCE_FIELDS: { key: PreferenceField; label: string; hint: string }[] = [
  { key: "languages", label: "Preferred languages", hint: "e.g. Hindi, Kannada" },
  { key: "channels", label: "Preferred ways to reach them", hint: "e.g. WhatsApp, email, a call" },
  { key: "interests", label: "Interests", hint: "e.g. cricket, poetry" },
  { key: "hobbies", label: "Hobbies", hint: "e.g. baking, trekking" },
  { key: "favourite_colours", label: "Favourite colours", hint: "e.g. teal" },
  { key: "favourite_foods", label: "Favourite foods", hint: "e.g. masala dosa" },
  { key: "gift_preferences", label: "Gift ideas", hint: "e.g. books, plants" },
];

export const AI_FIELDS: { key: AiField; label: string }[] = [
  ...PREFERENCE_FIELDS.map((f) => ({ key: f.key as AiField, label: f.label })),
  { key: "nickname", label: "Nickname" },
  { key: "occasions", label: "Occasions" },
  { key: "notes", label: "Private notes" },
];

export const SOURCE_LABELS: Record<ContactSource, string> = {
  manual: "Added by you",
  android_contacts: "Android contacts",
  ios_contacts: "iPhone contacts",
  browser_contact_picker: "Phone contacts (browser)",
  google_contacts: "Google Contacts",
  csv: "CSV file",
  vcard: "vCard file",
};

export const KIND_LABELS: Record<OccasionKind, string> = {
  birthday: "Birthday",
  anniversary: "Anniversary",
  custom: "Occasion",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];

export const monthName = (m: number) => MONTHS[m - 1];

export function formatPartialDate(d: Pick<PartialDate, "month" | "day"> & { year?: number | null }) {
  return `${d.day} ${MONTHS[d.month - 1]}${d.year ? ` ${d.year}` : ""}`;
}

export function whenLabel(days: number | null | undefined) {
  if (days === null || days === undefined) return "Passed";
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${days} days`;
}

export function occasionLine(o: Occasion) {
  const date = formatPartialDate(o);
  return o.recurrence === "none" ? `${date} · one-time` : date;
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("") || "?";

/** Splits a comma/newline separated entry into tags, keeping order and dropping blanks/duplicates. */
export function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const v = raw.trim().replace(/\s+/g, " ");
    if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}

export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const parseIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** A human message for an API failure, with specific wording for the Circle's known error codes. */
export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string | null {
  if (!err) return null;
  const e = err as { code?: string; message?: string; details?: { used?: number; limit?: number; requested?: number } };
  if (e.code === "contact_limit_reached" && e.details?.limit !== undefined) {
    const left = Math.max(0, e.details.limit - (e.details.used ?? 0));
    return left === 0
      ? `Your Circle is full (${e.details.limit} people on your plan). Archived people still count — delete someone you no longer need, or upgrade to add more.`
      : `Your plan has room for ${left} more ${left === 1 ? "person" : "people"}, but this would add ${e.details.requested}.`;
  }
  if (e.code === "network_unavailable") return "You're offline or LLUVIA can't be reached. Nothing was changed — try again when you're back online.";
  if (e.code === "version_conflict") return "This was changed somewhere else (perhaps on another device). We've loaded the latest copy.";
  return e.message || fallback;
}
