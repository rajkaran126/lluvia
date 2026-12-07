import type { Contact, ContactSource, Occasion, OccasionKind, PartialDate, RelationshipType } from "@lluvia/contracts";

export const RELATIONSHIPS: { value: RelationshipType; label: string }[] = [
  { value: "family", label: "Family" },
  { value: "friend", label: "Friend" },
  { value: "partner", label: "Partner" },
  { value: "colleague", label: "Colleague" },
  { value: "mentor", label: "Mentor" },
  { value: "classmate", label: "Classmate" },
  { value: "professional", label: "Professional" },
  { value: "custom", label: "Other" },
];

export const relationshipLabel = (c: Pick<Contact, "relationship_type" | "relationship_label">) =>
  c.relationship_type === "custom"
    ? c.relationship_label || "Other"
    : RELATIONSHIPS.find((r) => r.value === c.relationship_type)?.label ?? c.relationship_type;

export const SOURCE_LABELS: Record<ContactSource, string> = {
  manual: "Added by you",
  android_contacts: "Android contacts",
  ios_contacts: "iPhone contacts",
  browser_contact_picker: "Phone contacts (browser)",
  google_contacts: "Google Contacts",
  csv: "CSV file",
  vcard: "vCard file",
};

export const KIND_LABELS: Record<OccasionKind, string> = { birthday: "Birthday", anniversary: "Anniversary", custom: "Occasion" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
export const monthName = (m: number) => MONTHS[m - 1];

export const formatPartialDate = (d: { day: number; month: number; year?: number | null }) =>
  `${d.day} ${MONTHS[d.month - 1]}${d.year ? ` ${d.year}` : ""}`;

export const whenLabel = (days: number | null | undefined) =>
  days === null || days === undefined ? "Passed" : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${days} days`;

export const occasionLine = (o: Occasion) => `${formatPartialDate(o)}${o.recurrence === "none" ? " · one-time" : ""}`;

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("") || "?";

export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const parseIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export interface DateDraft { day: string; month: string; year: string }
export const emptyDate: DateDraft = { day: "", month: "", year: "" };
export const draftFromPartial = (d?: { day: number; month: number; year?: number | null } | null): DateDraft =>
  d ? { day: String(d.day), month: String(d.month), year: d.year ? String(d.year) : "" } : emptyDate;

/** null = blank; "invalid" = incomplete or impossible. */
export function partialFromDraft(d: DateDraft): PartialDate | null | "invalid" {
  if (!d.day && !d.month && !d.year) return null;
  const day = Number(d.day), month = Number(d.month), year = d.year ? Number(d.year) : null;
  if (!day || !month || month > 12) return "invalid";
  if (year !== null && (year < 1900 || year > 2100)) return "invalid";
  const probe = new Date(year ?? 2000, month - 1, day);
  return probe.getMonth() === month - 1 ? { day, month, year } : "invalid";
}

/** A human message for API errors, with Circle-specific wording. */
export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string | null {
  if (!err) return null;
  const e = err as { code?: string; message?: string; details?: { used?: number; limit?: number; requested?: number } };
  if (e.code === "contact_limit_reached" && e.details?.limit !== undefined) {
    const left = Math.max(0, e.details.limit - (e.details.used ?? 0));
    return left === 0
      ? `Your Circle is full (${e.details.limit} people on your plan). Archived people still count — delete someone you no longer need, or upgrade to add more.`
      : `Your plan has room for ${left} more, but this would add ${e.details.requested}.`;
  }
  if (e.code === "network_unavailable") return "You're offline or LLUVIA can't be reached. Nothing was changed — try again when you're back online.";
  if (e.code === "version_conflict") return "This was changed on another device. We've loaded the latest copy.";
  return e.message || fallback;
}
