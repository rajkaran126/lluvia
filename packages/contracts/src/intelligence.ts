/**
 * Phase 5 — Memories, relationship intelligence, writing style, Journal AI and Muse.
 * Mirrors apps/api/app/schemas/intelligence.py.
 */
import type { ISODate, ISODateTime, UUID } from "./index";
import type { AIUsage } from "./wishes";

export const MEMORY_CATEGORIES = [
  "shared_experience", "conversation", "favourite_activity", "achievement", "celebration", "preference", "gift",
  "milestone", "fact", "other",
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  shared_experience: "Shared experience",
  conversation: "Conversation",
  favourite_activity: "Favourite activity",
  achievement: "Achievement",
  celebration: "Celebration",
  preference: "Preference",
  gift: "Gift",
  milestone: "Milestone",
  fact: "Fact",
  other: "Other",
};

export type MemoryOrigin = "manual" | "journal" | "muse";

export interface MemorySource {
  source_type: "journal_entry" | "muse_conversation";
  source_id: UUID | null;
  consented_at: ISODateTime;
  /** Set when the source was deleted and the person kept this memory. */
  source_deleted_at: ISODateTime | null;
}

export interface Memory {
  id: UUID;
  contact_id: UUID | null;
  contact_name: string | null;
  category: MemoryCategory;
  title: string;
  body: string;
  happened_on: ISODate | null;
  origin: MemoryOrigin;
  ai_allowed: boolean;
  is_pinned: boolean;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  sources: MemorySource[];
  /** Similarity for search-by-meaning results. */
  score: number | null;
}

export interface MemoryPage {
  items: Memory[];
  next_cursor: string | null;
  total: number;
  limit: number;
}

export interface MemoryListQuery {
  q?: string;
  contact_id?: UUID;
  category?: MemoryCategory;
  unassigned?: boolean;
  /** Memories kept from this diary entry. */
  source_entry?: UUID;
  limit?: number;
  cursor?: string;
}

export interface SemanticStatus {
  available: boolean;
  /** True for the development word-matching stand-in (not semantic). */
  simulated: boolean;
  provider: string | null;
}

export interface MemorySearch {
  items: Memory[];
  mode: "semantic" | "keyword";
  search: SemanticStatus;
}

export interface MemoryCreate {
  contact_id?: UUID | null;
  category?: MemoryCategory;
  title: string;
  body?: string;
  happened_on?: ISODate | null;
  ai_allowed?: boolean;
  is_pinned?: boolean;
  /** From a diary entry: the person confirmed keeping it (consent is recorded). */
  source?: { type: "journal_entry"; id: UUID; consent: boolean } | null;
  allow_duplicate?: boolean;
}

export interface MemoryUpdate {
  version: number;
  contact_id?: UUID | null;
  category?: MemoryCategory;
  title?: string;
  body?: string;
  happened_on?: ISODate | null;
  ai_allowed?: boolean;
  is_pinned?: boolean;
}

export interface MemoryProposalRequest {
  entry_id: UUID;
  excerpt: string;
  contact_id?: UUID | null;
  category?: MemoryCategory | null;
  vault_confirmed?: boolean;
  use_ai?: boolean;
}

export interface MemoryProposal {
  contact_id: UUID | null;
  category: MemoryCategory;
  title: string;
  body: string;
  happened_on: ISODate | null;
  source: { type: "journal_entry"; id: UUID };
  provider: string | null;
  notice: string | null;
  duplicate_of: Memory | null;
}

// ---------------------------------------------------------------------------
// Writing style
// ---------------------------------------------------------------------------
export interface StyleExample {
  text: string;
  source?: "typed" | "greeting";
}

export interface WritingStyle {
  enabled: boolean;
  examples: StyleExample[];
  available_on_plan: boolean;
}

// ---------------------------------------------------------------------------
// Relationship intelligence
// ---------------------------------------------------------------------------
export interface IntelligenceStatus {
  ai: { available: boolean; providers: string[]; simulated: boolean };
  search: SemanticStatus;
  memory_ai_enabled: boolean;
  muse_on_plan: boolean;
  journal_ai_on_plan: boolean;
  advanced_memory_on_plan: boolean;
  assist_usage: AIUsage;
}

export interface Suggestion {
  kind: "occasion_greeting";
  contact_id: UUID | null;
  contact_name: string | null;
  occasion_id: UUID;
  occasion_kind: string;
  title: string;
  date: ISODate;
  days_until: number;
  has_greeting: boolean;
}

export interface Starters {
  contact_id: UUID;
  starters: { text: string; memory_ids: UUID[] }[];
  context_used: { fields: string[]; memories: { id: UUID; title: string }[]; previous_greetings: number };
  provider: string;
  notice: string | null;
}

// ---------------------------------------------------------------------------
// Journal AI
// ---------------------------------------------------------------------------
export type JournalAITask = "summary" | "reflection" | "gratitude" | "achievements" | "themes" | "organise" | "grammar";

export interface JournalAssistRequest {
  task: JournalAITask;
  entry_ids?: UUID[];
  start?: ISODate;
  end?: ISODate;
  /** Vault text decrypted on this device, for this request only. Requires vault_confirmed. */
  vault_items?: { entry_id: UUID; text: string }[];
  vault_confirmed?: boolean;
  /** For organise / grammar. */
  text?: string;
}

export interface RecordedPoint {
  text: string;
  entry_ids: UUID[];
}

export interface JournalAssist {
  task: JournalAITask;
  /** What the entries say, with the entries each point comes from. */
  recorded: RecordedPoint[];
  /** The AI's own interpretation — label it as generated. */
  generated: string;
  scope: { id: UUID; date: ISODate; title: string | null; vault: boolean }[];
  skipped: { not_allowed: number; vault: number; sealed: number; over_limit: number };
  provider: string;
  notice: string | null;
  usage: AIUsage;
  can_save: boolean;
}

export interface Reflection {
  id: UUID;
  kind: "summary" | "reflection" | "gratitude" | "achievements" | "themes";
  title: string;
  period_start: ISODate | null;
  period_end: ISODate | null;
  entry_ids: UUID[];
  recorded: RecordedPoint[];
  reflection: string;
  provider: string;
  created_at: ISODateTime;
}

export type ReflectionCreate = Omit<Reflection, "id" | "created_at">;

export interface JournalSearch {
  items: { id: UUID; date: ISODate; title: string | null; snippet: string; score: number }[];
  searched: number;
  search: SemanticStatus;
}

// ---------------------------------------------------------------------------
// Muse
// ---------------------------------------------------------------------------
export type MuseActionKind = "create_reminder" | "greeting_reminder" | "cancel_scheduled" | "save_memory"
  | "create_journal_entry";

export interface MuseAction {
  id: UUID;
  kind: MuseActionKind;
  summary: string;
  payload: Record<string, unknown>;
  status: "proposed" | "executed" | "rejected" | "failed" | "expired";
  result: { link?: string; [k: string]: unknown } | null;
  error: string | null;
  created_at: ISODateTime;
  decided_at: ISODateTime | null;
}

export interface MuseMessage {
  id: UUID;
  role: "user" | "assistant" | "tool";
  content: string;
  tool_name: string | null;
  tool_payload: { args: Record<string, unknown>; result: Record<string, unknown> } | null;
  provider: string | null;
  created_at: ISODateTime;
}

export interface MuseConversation {
  id: UUID;
  title: string;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface MuseConversationDetail extends MuseConversation {
  messages: MuseMessage[];
  actions: MuseAction[];
}

export interface MuseTurn {
  conversation: MuseConversation;
  messages: MuseMessage[];
  actions: MuseAction[];
  provider: string;
  notice: string | null;
  usage: AIUsage;
}

/** Friendly names for Muse's tools, shown as "Looked up …" in the chat. */
export const MUSE_TOOL_LABELS: Record<string, string> = {
  search_contacts: "Looked in your Circle",
  get_contact: "Read a contact",
  search_memories: "Searched your memories",
  search_occasions: "Checked upcoming occasions",
  search_journal: "Searched diary entries you allowed",
  list_scheduled: "Checked your schedule",
  draft_greeting: "Drafted a greeting",
  create_reminder: "Suggested a reminder",
  greeting_reminder: "Suggested a reminder to send a greeting",
  cancel_scheduled: "Suggested cancelling a schedule",
  save_memory: "Suggested saving a memory",
  create_journal_entry: "Suggested a diary entry",
  suggest_gifts: "Looked up gift ideas",
  create_surprise_page: "Suggested a surprise page",
};
