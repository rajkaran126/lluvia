/**
 * API contracts for /api/v1. These mirror the Pydantic schemas in
 * apps/api/app/schemas — keep the two in step (tests/contract checks the
 * OpenAPI document against these names).
 */

export type UUID = string;
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;

export type PlanCode = "free" | "plus";
export type ClientPlatform = "web" | "pwa" | "android" | "ios";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface NotificationPreferences {
  occasion_reminders: boolean;
  journal_reminders: boolean;
  delivery_updates: boolean;
  hide_sensitive_previews: boolean;
  /** HH:MM in the profile timezone; when occasion reminders arrive. */
  reminder_time: string;
}

export interface Profile {
  id: UUID;
  display_name: string;
  preferred_language: string;
  timezone: string;
  avatar_url: string | null;
  onboarding_completed: boolean;
  created_at: ISODateTime;
}

export interface ProfileUpdate {
  display_name?: string;
  preferred_language?: string;
  timezone?: string;
  avatar_url?: string | null;
  onboarding_completed?: boolean;
}

export interface UserPreferences {
  notifications: NotificationPreferences;
  hide_journal_previews: boolean;
  reduce_motion: boolean;
  journal_ai_enabled: boolean;
  /** Account-wide switch: may AI use saved memories? (Per-contact and per-memory switches still apply.) */
  memory_ai_enabled: boolean;
  on_this_day_enabled: boolean;
  on_this_day_excluded_dates: ISODate[];
  vault_auto_lock_minutes: number;
}

export type OccasionKind = "birthday" | "anniversary" | "custom";

export interface OccasionSummary {
  id: UUID;
  contact_id: UUID | null;
  contact_name: string | null;
  kind: OccasionKind;
  title: string;
  next_date: ISODate;
  days_until: number;
}

export interface UsageMeter {
  used: number;
  limit: number;
}

export interface Entitlements {
  plan: PlanCode;
  contacts: UsageMeter;
  ai_greetings_this_month: UsageMeter;
  surprise_pages_this_month: UsageMeter;
  journal_storage_bytes: UsageMeter;
  deliveries_this_month?: UsageMeter;
  features: Record<string, boolean>;
}

export interface DashboardSummary {
  display_name: string;
  stats: {
    circle_count: number;
    upcoming_count: number;
    scheduled_count: number;
  };
  upcoming_occasions: OccasionSummary[];
  hero_occasion: OccasionSummary | null;
  entitlements: Entitlements;
  journal_prompt: string;
  is_demo_data: boolean;
}

export interface DeviceRegistration {
  platform: ClientPlatform;
  device_name: string;
  app_version: string;
}

export interface Device extends DeviceRegistration {
  id: UUID;
  last_seen_at: ISODateTime;
  created_at: ISODateTime;
}

// ---------------------------------------------------------------------------
// LLUVIA Circle (Phase 2)
// ---------------------------------------------------------------------------
export type RelationshipType =
  | "family" | "friend" | "partner" | "colleague" | "mentor" | "classmate" | "professional" | "custom";
export type ContactSource =
  | "manual" | "android_contacts" | "ios_contacts" | "browser_contact_picker" | "google_contacts" | "csv" | "vcard";
export type ImportSource = Exclude<ContactSource, "manual" | "google_contacts">;
export type PreferenceField =
  | "languages" | "channels" | "interests" | "hobbies" | "favourite_colours" | "favourite_foods" | "gift_preferences";
export type AiField = PreferenceField | "nickname" | "notes" | "occasions";
export type ImportField = "phones" | "emails" | "birthday" | "organisation" | "job_title" | "nickname";

/** A calendar date whose year may be unknown (e.g. a birthday without a birth year). */
export interface PartialDate {
  year?: number | null;
  month: number;
  day: number;
}

export interface ContactPreferences extends Record<PreferenceField, string[]> {
  /** Which details LLUVIA Muse may use. Empty = none. */
  ai_allowed_fields: AiField[];
}

export interface Occasion {
  id: UUID;
  contact_id: UUID | null;
  kind: OccasionKind;
  title: string;
  month: number;
  day: number;
  year: number | null;
  recurrence: "yearly" | "none";
  feb29_policy: "feb28" | "mar1";
  reminder_offsets_days: number[];
  notes: string | null;
  next_date: ISODate | null;
  days_until: number | null;
  version: number;
}

export interface Contact {
  id: UUID;
  display_name: string;
  first_name: string;
  last_name: string;
  nickname: string | null;
  relationship_type: RelationshipType;
  relationship_label: string | null;
  phones: string[];
  emails: string[];
  organisation: string | null;
  job_title: string | null;
  is_favourite: boolean;
  ai_context_allowed: boolean;
  archived: boolean;
  group_ids: UUID[];
  sources: ContactSource[];
  next_occasion: Occasion | null;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface ContactDetail extends Contact {
  notes: string | null;
  preferences: ContactPreferences;
  occasions: Occasion[];
}

export interface ContactFields {
  first_name?: string;
  last_name?: string;
  nickname?: string | null;
  relationship_type?: RelationshipType;
  relationship_label?: string | null;
  phones?: string[];
  emails?: string[];
  organisation?: string | null;
  job_title?: string | null;
  notes?: string | null;
  is_favourite?: boolean;
  ai_context_allowed?: boolean;
  preferences?: ContactPreferences;
  group_ids?: UUID[];
}

export interface ContactCreate extends ContactFields {
  display_name?: string | null;
  birthday?: PartialDate | null;
  anniversary?: PartialDate | null;
}

export interface ContactUpdate extends ContactFields {
  /** Must equal the version you last read; otherwise the API answers 409 version_conflict. */
  version: number;
  display_name?: string;
  archived?: boolean;
}

export interface ContactListQuery {
  q?: string;
  relationship?: RelationshipType;
  group_id?: UUID;
  favourite?: boolean;
  archived?: "exclude" | "include" | "only";
  sort?: "name" | "recent" | "updated" | "next_occasion";
  limit?: number;
  offset?: number;
}

export interface ContactList {
  items: Contact[];
  total: number;
  limit: number;
  offset: number;
  contacts_used: number;
  contacts_limit: number;
}

export type BulkActionName =
  | "archive" | "unarchive" | "delete" | "favourite" | "unfavourite" | "add_to_group" | "remove_from_group";

export interface ContactGroup {
  id: UUID;
  name: string;
  member_count: number;
  version: number;
}

export interface DuplicateSuggestion {
  contacts: [Contact, Contact];
  strength: "strong" | "possible";
  reasons: string[];
}

export type MergeField =
  | "display_name" | "first_name" | "last_name" | "nickname" | "relationship_type" | "organisation" | "job_title";

export interface MergeRequest {
  primary_id: UUID;
  merge_ids: UUID[];
  field_sources?: Partial<Record<MergeField, UUID>>;
}

export interface ImportCandidate {
  external_id?: string | null;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  nickname?: string | null;
  phones?: string[];
  emails?: string[];
  birthday?: PartialDate | null;
  organisation?: string | null;
  job_title?: string | null;
}

export interface ParsedFile {
  source: "csv" | "vcard";
  candidates: ImportCandidate[];
  warnings: string[];
}

export interface ImportPreviewItem {
  index: number;
  candidate: Required<Pick<ImportCandidate, "display_name" | "phones" | "emails">> & ImportCandidate;
  unrecognised_phones: string[];
  status: "new" | "duplicate" | "possible_duplicate" | "already_in_import";
  match: { contact_id: UUID; display_name: string; reasons: string[] } | null;
  new_fields: ImportField[];
}

export interface ImportPreview {
  items: ImportPreviewItem[];
  contacts_used: number;
  contacts_limit: number;
  remaining: number;
}

export interface ImportCommitItem {
  candidate: ImportCandidate;
  action: "create" | "merge" | "skip";
  merge_into_id?: UUID | null;
  fields?: ImportField[];
}

export interface ImportSummary {
  batch_id: UUID;
  created: number;
  merged: number;
  skipped: number;
  created_ids: UUID[];
  merged_ids: UUID[];
}

export interface ImportBatch {
  id: UUID;
  source: ContactSource;
  status: "previewing" | "confirmed" | "completed" | "failed" | "cancelled";
  selected_count: number;
  imported_count: number;
  duplicate_count: number;
  skipped_count: number;
  created_at: ISODateTime;
  completed_at: ISODateTime | null;
}

export interface OccasionCreate {
  contact_id?: UUID | null;
  kind: OccasionKind;
  title?: string | null;
  date: PartialDate;
  recurrence?: "yearly" | "none";
  feb29_policy?: "feb28" | "mar1";
  reminder_offsets_days?: number[];
  notes?: string | null;
}

export interface OccasionUpdate extends Partial<Omit<OccasionCreate, "contact_id">> {
  version: number;
}

export interface CalendarItem {
  occasion_id: UUID;
  contact_id: UUID | null;
  contact_name: string | null;
  kind: OccasionKind;
  title: string;
  date: ISODate;
  /** Age / years together when the original year is known. */
  years: number | null;
}

export interface CalendarRange {
  start: ISODate;
  end: ISODate;
  items: CalendarItem[];
}

export interface CalendarQuery {
  start?: ISODate;
  end?: ISODate;
  kind?: OccasionKind;
  contact_id?: UUID;
  include_archived?: boolean;
}

/** Body of a 409 `version_conflict` error: the latest server copy. */
export interface VersionConflictDetails<T> {
  current: T;
}

export interface HealthStatus {
  status: "ok";
  version: string;
  environment: string;
  database: "ok" | "unavailable";
}

export * from "./journal";
export * from "./wishes";
export * from "./intelligence";
export * from "./celebrations";
export * from "./billing";
export * from "./advanced";
export * from "./operations";
