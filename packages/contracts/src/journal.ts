/** LLUVIA Journal contracts — mirror apps/api/app/schemas/journal.py. */
import type { ISODate, ISODateTime, UUID } from "./index";

export type EntryType =
  | "daily" | "personal" | "gratitude" | "dream" | "travel" | "relationship" | "achievement" | "reflection"
  | "goals" | "private_letter" | "unsent_letter" | "future_letter" | "photo" | "voice";

export type MoodKind =
  | "happy" | "excited" | "calm" | "grateful" | "neutral" | "tired" | "stressed" | "sad" | "frustrated" | "custom";

export type AttachmentKind = "photo" | "audio" | "video" | "document";

// ---- Structured document (never HTML). See apps/api/app/services/journal_doc.py ----
export type Mark = { type: "bold" | "italic" | "underline" };
export type InlineNode = { type: "text"; text: string; marks?: Mark[] } | { type: "hardBreak" };
export type ParagraphNode = { type: "paragraph"; content?: InlineNode[] };
export type HeadingNode = { type: "heading"; attrs: { level: 1 | 2 | 3 }; content?: InlineNode[] };
export type ItemChild = BlockNode;
export type ListNode =
  | { type: "bulletList"; content: { type: "listItem"; content: ItemChild[] }[] }
  | { type: "orderedList"; attrs?: { start: number }; content: { type: "listItem"; content: ItemChild[] }[] }
  | { type: "taskList"; content: { type: "taskItem"; attrs: { checked: boolean }; content: ItemChild[] }[] };
export type BlockNode =
  | ParagraphNode | HeadingNode | ListNode
  | { type: "blockquote"; content: BlockNode[] }
  | { type: "horizontalRule" }
  | { type: "attachment"; attrs: { id: UUID } };
export interface JournalDoc { type: "doc"; content: BlockNode[] }

export interface JournalNotebook {
  id: UUID;
  name: string;
  colour: string | null;
  is_default: boolean;
  sort_order: number;
  entry_count: number;
  version: number;
}

export interface JournalCategory { id: UUID; name: string; version: number }

export interface Attachment {
  id: UUID;
  entry_id: UUID;
  kind: AttachmentKind;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  is_encrypted: boolean;
  encryption_nonce: string | null;
  transcript: string | null;
  sort_order: number;
  created_at: ISODateTime;
  /** Signed, expires after 30 minutes. Re-fetch the attachment for a fresh one. */
  url: string | null;
  thumbnail_url: string | null;
}

export interface MoodRecord {
  id: UUID;
  mood: MoodKind;
  custom_label: string | null;
  intensity: number | null;
  note: string | null;
  recorded_at: ISODateTime;
  local_date: ISODate;
  entry_id: UUID | null;
  version: number;
}

export interface MoodCreate {
  id: UUID;
  mood: MoodKind;
  custom_label?: string | null;
  intensity?: number | null;
  note?: string | null;
  recorded_at: ISODateTime;
  local_date?: ISODate;
  entry_id?: UUID | null;
}

export type MoodUpdate = Partial<Omit<MoodCreate, "id" | "recorded_at" | "local_date">> & { version: number };

export interface MoodOverview {
  start: ISODate;
  end: ISODate;
  total: number;
  counts: Partial<Record<MoodKind, number>>;
  average_intensity: Partial<Record<MoodKind, number>>;
  days: { date: ISODate; moods: MoodKind[] }[];
}

export interface EntrySummary {
  id: UUID;
  journal_id: UUID | null;
  category_id: UUID | null;
  entry_type: EntryType;
  title: string | null;
  excerpt: string | null;
  word_count: number;
  entry_date: ISODate;
  tags: string[];
  is_favourite: boolean;
  is_pinned: boolean;
  is_vault: boolean;
  vault_ciphertext: string | null;
  vault_nonce: string | null;
  vault_key_id: UUID | null;
  unlock_at: ISODateTime | null;
  /** A letter to your future self before its opening time: content is withheld by the API. */
  sealed: boolean;
  letter_recipient_label: string | null;
  letter_recipient_contact_id: UUID | null;
  attachment_count: number;
  photo_count: number;
  audio_count: number;
  moods: MoodKind[];
  archived_at: ISODateTime | null;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Entry extends EntrySummary {
  body: JournalDoc | null;
  exclude_from_resurfacing: boolean;
  ai_allowed: boolean;
  timezone: string;
  attachments: Attachment[];
  mood_records: MoodRecord[];
}

export interface EntryFields {
  journal_id?: UUID | null;
  category_id?: UUID | null;
  entry_type?: EntryType;
  title?: string | null;
  body?: JournalDoc | null;
  entry_date: ISODate;
  tags?: string[];
  is_favourite?: boolean;
  is_pinned?: boolean;
  letter_recipient_contact_id?: UUID | null;
  letter_recipient_label?: string | null;
  unlock_at?: ISODateTime | null;
  exclude_from_resurfacing?: boolean;
  ai_allowed?: boolean;
}

export interface EntryCreate extends EntryFields {
  /** Generated on the device so offline retries never duplicate an entry. */
  id: UUID;
  is_vault?: boolean;
  vault_ciphertext?: string | null;
  vault_nonce?: string | null;
  vault_key_id?: UUID | null;
}

export type EntryUpdate = Partial<EntryFields> & {
  version: number;
  archived?: boolean;
  vault_ciphertext?: string;
  vault_nonce?: string;
};

export interface EntryPage { items: EntrySummary[]; total: number; offset: number; limit: number }

export interface EntryListQuery {
  journal_id?: UUID;
  category_id?: UUID;
  entry_type?: EntryType;
  tag?: string;
  favourite?: boolean;
  pinned?: boolean;
  archived?: "exclude" | "only" | "include";
  vault?: "include" | "exclude" | "only";
  has?: "photo" | "audio" | "any";
  mood?: MoodKind;
  from?: ISODate;
  to?: ISODate;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface TagCount { tag: string; count: number }

export interface JournalCalendar {
  start: ISODate;
  end: ISODate;
  days: { date: ISODate; entry_count: number; moods: MoodKind[] }[];
}

export interface OnThisDay {
  enabled: boolean;
  date: ISODate;
  items: { years_ago: number; entry: EntrySummary }[];
}

// ---- Private Vault ----
export interface KdfParams {
  name: "scrypt" | "hkdf-sha256";
  salt: string;
  N?: number;
  r?: number;
  p?: number;
}

export interface VaultKeyMaterial {
  key_id: UUID;
  algorithm: "xchacha20poly1305";
  passphrase_kdf: KdfParams;
  wrapped_key_passphrase: string;
  wrapped_key_passphrase_nonce: string;
  recovery_kdf: KdfParams;
  wrapped_key_recovery: string;
  wrapped_key_recovery_nonce: string;
}

export interface VaultStatus extends Partial<VaultKeyMaterial> {
  configured: boolean;
  version: number | null;
  entry_count: number;
  updated_at: ISODateTime | null;
}

export type VaultRewrap = { version: number; key_id: UUID } & Partial<
  Pick<VaultKeyMaterial, "passphrase_kdf" | "wrapped_key_passphrase" | "wrapped_key_passphrase_nonce"
    | "recovery_kdf" | "wrapped_key_recovery" | "wrapped_key_recovery_nonce">>;
