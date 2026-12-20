/** Phase 8: time capsules, Together, rituals, Life Replay, recaps, memory books, slideshow videos. */
import type { MemoryCategory } from "./intelligence";
import type { MomentTheme } from "./celebrations";
import type { UUID, UsageMeter } from "./index";

// --- Time capsules ---------------------------------------------------------------------------
export interface CapsuleItem { id: UUID; kind: "note" | "photo" | "audio" | "video" | "memory"; title: string; body: string; url: string | null; mime_type: string | null }
export interface TimeCapsule {
  id: UUID;
  title: string;
  audience: "private" | "shared";
  contact_id: UUID | null;
  recipient_name: string | null;
  sender_name: string | null;
  theme: MomentTheme;
  unlock_at: string;
  timezone: string;
  status: "draft" | "sealed";
  sealed_at: string | null;
  is_open: boolean;
  public_url: string | null;
  opened_at: string | null;
  /** Counts by kind — shown even while sealed. */
  summary: Partial<Record<CapsuleItem["kind"], number>>;
  /** Null while sealed and not yet open: the server withholds the contents. */
  items: CapsuleItem[] | null;
  version: number;
}
export interface CapsuleIn {
  title: string;
  audience?: "private" | "shared";
  unlock_at: string;
  timezone?: string;
  contact_id?: UUID | null;
  recipient_name?: string | null;
  sender_name?: string | null;
  theme?: MomentTheme;
}
export type CapsuleUpdate = Partial<CapsuleIn> & { version: number };
export interface CapsuleItemIn { kind: "note" | "photo" | "audio" | "memory"; title?: string; body?: string; asset_id?: UUID; clip_id?: UUID; memory_id?: UUID }
export interface PublicCapsule { state: "locked" | "open"; title: string; theme: MomentTheme; recipient_name: string | null; sender_name: string | null; unlock_at: string; items: CapsuleItem[] | null }

// --- Together ---------------------------------------------------------------------------------
export interface TogetherInvite { id: UUID; label: string; uses: number; max_uses: number; expires_at: string; revoked: boolean; url: string | null }
export interface PublicTogether { page_title: string; section_title: string; prompt: string; from_name: string }

// --- Rituals ----------------------------------------------------------------------------------
export type RitualKind = "call" | "message" | "visit" | "appreciation" | "tradition" | "custom";
export const RITUAL_KIND_LABELS: Record<RitualKind, string> = {
  call: "Call", message: "Message", visit: "Visit", appreciation: "Thank-you", tradition: "Tradition", custom: "Something else",
};
export interface Ritual {
  id: UUID;
  contact_id: UUID | null;
  contact_name: string | null;
  kind: RitualKind;
  title: string;
  note: string;
  active: boolean;
  recurrence: "weekly" | "monthly" | "yearly" | null;
  weekdays: number[];
  at: string | null;
  next_at: string | null;
  last_done_at: string | null;
  times_done: number;
  recent: { id: UUID; done_on: string; note: string }[];
  version: number;
}
export interface RitualIn {
  contact_id?: UUID | null;
  kind: RitualKind;
  title: string;
  note?: string;
  recurrence: "weekly" | "monthly" | "yearly";
  /** ISO weekdays: 1 = Monday … 7 = Sunday. */
  weekdays?: number[];
  start_date: string;
  at: string;
}

// --- Life Replay, memory books, recaps --------------------------------------------------------
export interface ReplayEntry {
  id: UUID; date: string; title: string | null; entry_type: string; text: string; snippet: string; tags: string[];
  mood: string | null; photos: string[]; reasons: string[]; ai_allowed: boolean;
}
export interface ReplayMemory { id: UUID; title: string; body: string; happened_on: string | null; contact_name: string | null; category: MemoryCategory }
export interface ReplayCandidates { year: number; entries: ReplayEntry[]; memories: ReplayMemory[]; vault_entries_not_shown: number; sealed_letters_not_shown: number }
export interface LifeReplay {
  id: UUID; year: number; title: string; intro: string; entries: ReplayEntry[]; memories: ReplayMemory[];
  unavailable: number; narrative: string; narrative_provider: string | null; version: number; updated_at: string;
}
export interface ReplaySummary { year: number; title: string; entries: number; memories: number; updated_at: string }
export interface ReplayNarrative { replay: LifeReplay; used_entries: number; skipped_entries: number; used_memories: number; notice: string | null }

export interface BookChapter { title: string; entry_ids: UUID[]; memory_ids: UUID[] }
export interface MemoryBook {
  id: UUID; title: string; subtitle: string; cover: "classic" | "floral" | "minimal" | "photo"; theme: MomentTheme;
  layout: "single" | "grid" | "scrapbook"; include_photos: boolean; chapters: BookChapter[];
  source: "manual" | "life_replay" | "recap"; entry_count: number; version: number; updated_at: string;
}
export interface BookIn {
  title: string; subtitle?: string; cover?: MemoryBook["cover"]; theme?: MomentTheme; layout?: MemoryBook["layout"];
  include_photos?: boolean; chapters?: BookChapter[]; from_date?: string; to_date?: string;
}
export type BookUpdate = Partial<Omit<BookIn, "from_date" | "to_date">> & { version: number };
export interface BookRender { book: MemoryBook; chapters: { title: string; entries: ReplayEntry[]; memories: ReplayMemory[] }[]; unavailable: number; author: string }

export interface RelationshipRecap {
  year: number; contact_id: UUID; contact_name: string; memories: ReplayMemory[]; greetings: number;
  surprise_pages: string[]; gifts_given: string[]; rituals_done: number;
}
export interface RecapStory { story: string; provider: string; used_memories: number; notice: string | null }

// --- Slideshow videos -------------------------------------------------------------------------
export interface Slideshow { id: UUID; title: string; status: "queued" | "rendering" | "done" | "failed"; error: string | null; url: string | null; photos: number; created_at: string }
export interface SlideshowStatus { available: boolean; on_plan: boolean; usage: UsageMeter }
