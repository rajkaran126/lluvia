/**
 * Phase 6 contracts: Moments (surprise websites), voice greetings and digital gifts (spec §22.2, §23, §27).
 * The surprise page document mirrors apps/api/app/services/moments_doc.py: known component types with
 * plain-text fields only — no HTML, markdown or scripts.
 */
import type { UUID, UsageMeter } from "./index";

// ---------------------------------------------------------------------------
// Surprise page document
// ---------------------------------------------------------------------------
export type MomentTheme = "rose" | "midnight" | "pearl" | "gold";
export type MomentEffect = "confetti" | "hearts" | "petals" | "sparkles";

export interface PhotoRef {
  asset_id: UUID;
  caption?: string;
  alt?: string;
}

interface Base {
  id: string;
  hidden?: boolean;
}

export interface WelcomeComponent extends Base { type: "welcome"; title: string; subtitle: string; button_label: string }
export interface GreetingComponent extends Base { type: "greeting"; text: string; signature: string }
export interface CakeComponent extends Base {
  type: "cake";
  message: string;
  candles: number;
  flavour: "strawberry" | "chocolate" | "vanilla" | "red_velvet";
  allow_microphone: boolean;
}
export interface GiftComponent extends Base {
  type: "gift";
  style: "box" | "bag" | "envelope";
  wrap: "crimson" | "rose" | "gold" | "pearl";
  reveal_title: string;
  reveal_text: string;
  photo: PhotoRef | null;
}
export interface TimelineItem { date_label: string; title: string; text: string; photo?: PhotoRef | null }
export interface TimelineComponent extends Base { type: "timeline"; title: string; items: TimelineItem[] }
export interface GalleryComponent extends Base {
  type: "gallery";
  title: string;
  layout: "grid" | "scrapbook" | "slideshow";
  photos: PhotoRef[];
}
export interface CountdownComponent extends Base { type: "countdown"; title: string; target: string | null; done_text: string }
export interface LetterComponent extends Base { type: "letter"; title: string; text: string; signature: string }
export interface AudioComponent extends Base { type: "audio"; title: string; clip_id: UUID | null }
export interface CelebrationComponent extends Base { type: "celebration"; effect: MomentEffect; text: string }
export interface QuizQuestion { question: string; options: string[]; answer: number; explanation: string }
export interface QuizComponent extends Base { type: "quiz"; title: string; questions: QuizQuestion[] }
export interface HuntStep { clue: string; answer: string; hint: string }
export interface TreasureHuntComponent extends Base { type: "treasure_hunt"; title: string; steps: HuntStep[]; final_text: string }
export interface HiddenItem { label: string; message: string }
export interface HiddenMessagesComponent extends Base { type: "hidden_messages"; title: string; items: HiddenItem[] }
export interface MessageWallComponent extends Base { type: "message_wall"; title: string; prompt: string }
export interface TogetherComponent extends Base { type: "together"; title: string; prompt: string }
export interface InvitationComponent extends Base {
  type: "invitation";
  title: string;
  /** Local wall-clock time in `timezone`, "2027-01-31T19:30". */
  starts_at: string | null;
  timezone: string;
  venue: string;
  details: string;
  dress_code: string;
  map_url: string | null;
}
export interface RsvpComponent extends Base {
  type: "rsvp";
  title: string;
  question: string;
  deadline: string | null;
  ask_guests: boolean;
  max_guests: number;
}
export interface FinaleComponent extends Base { type: "finale"; title: string; text: string; effect: MomentEffect }

export type MomentComponent =
  | WelcomeComponent | GreetingComponent | CakeComponent | GiftComponent | TimelineComponent | GalleryComponent
  | CountdownComponent | LetterComponent | AudioComponent | CelebrationComponent | QuizComponent
  | TreasureHuntComponent | HiddenMessagesComponent | MessageWallComponent | TogetherComponent | InvitationComponent | RsvpComponent
  | FinaleComponent;
export type MomentComponentType = MomentComponent["type"];

export interface MomentDoc {
  version: 1;
  components: MomentComponent[];
}

export const MOMENT_COMPONENT_LABELS: Record<MomentComponentType, string> = {
  welcome: "Welcome screen",
  greeting: "Personal greeting",
  cake: "Birthday cake",
  gift: "Gift to unwrap",
  timeline: "Memory timeline",
  gallery: "Photo gallery",
  countdown: "Countdown",
  letter: "Letter",
  audio: "Voice or music",
  celebration: "Celebration effect",
  quiz: "Quiz",
  treasure_hunt: "Treasure hunt",
  hidden_messages: "Hidden messages",
  message_wall: "Message wall",
  together: "From all of us (Together)",
  invitation: "Invitation",
  rsvp: "RSVP form",
  finale: "Final surprise",
};

export const MOMENT_THEMES: { value: MomentTheme; label: string }[] = [
  { value: "rose", label: "Rose" },
  { value: "midnight", label: "Midnight" },
  { value: "pearl", label: "Pearl" },
  { value: "gold", label: "Gold" },
];

// ---------------------------------------------------------------------------
// Owner API
// ---------------------------------------------------------------------------
export interface MomentTemplate {
  key: string;
  name: string;
  category: string;
  description: string;
  theme: MomentTheme;
  premium: boolean;
  available: boolean;
  sections: MomentComponentType[];
}

export interface MomentSummary {
  id: UUID;
  title: string;
  template_key: string;
  theme: MomentTheme;
  status: "draft" | "published" | "unpublished";
  contact_id: UUID | null;
  contact_name: string | null;
  public_url: string | null;
  has_password: boolean;
  unlock_at: string | null;
  expires_at: string | null;
  pending_messages: number;
  rsvps: number;
  section_count: number;
  updated_at: string;
  published_at: string | null;
}

export interface MediaRef {
  url: string;
  width?: number | null;
  height?: number | null;
  duration_ms?: number | null;
  mime_type?: string | null;
  title?: string;
}

export interface Moment extends MomentSummary {
  version: number;
  doc: MomentDoc;
  published_doc: MomentDoc | null;
  has_unpublished_changes: boolean;
  share_title: string | null;
  share_description: string | null;
  analytics_enabled: boolean;
  /** Signed URLs for the photos (by asset id) and audio clips (by clip id) the draft uses. */
  media: Record<string, MediaRef>;
  /** Why the page can't be published yet (empty when it can). */
  publish_problems: string[];
}

export interface MomentCreate {
  template_key: string;
  title?: string;
  contact_id?: UUID | null;
  recipient_name?: string;
}

export interface MomentUpdate {
  version: number;
  title?: string;
  theme?: MomentTheme;
  doc?: MomentDoc;
  contact_id?: UUID | null;
  share_title?: string | null;
  share_description?: string | null;
  analytics_enabled?: boolean;
  unlock_at?: string | null;
  expires_at?: string | null;
}

export interface MomentsStatus {
  usage: UsageMeter;
  premium_templates: boolean;
  media_used: number;
  media_limit: number;
}

export interface MomentAsset { id: UUID; url: string; width: number | null; height: number | null }

export interface Contribution {
  id: UUID;
  component_id: string;
  kind: "wall" | "rsvp" | "together";
  photo_url?: string | null;
  name: string;
  message: string;
  rsvp_response: "yes" | "no" | "maybe" | null;
  guests: number | null;
  status: "pending" | "approved" | "hidden" | "received";
  created_at: string;
}

export interface MomentStats {
  enabled: boolean;
  totals: Partial<Record<MomentEventKind, number>>;
  days: ({ day: string } & Partial<Record<MomentEventKind, number>>)[];
}

// ---------------------------------------------------------------------------
// Public (no account)
// ---------------------------------------------------------------------------
export type MomentEventKind = "view" | "candles" | "gift_opened" | "quiz_completed" | "hunt_completed" | "finale";

export interface WallMessage { id: UUID; component_id: string; kind?: "wall" | "together"; name: string; message: string; photo_url?: string | null; created_at: string }

export interface PublicMoment {
  state: "open" | "password" | "locked" | "expired";
  title: string;
  theme: MomentTheme;
  unlock_at: string | null;
  doc: MomentDoc | null;
  media: Record<string, MediaRef>;
  wall: WallMessage[];
  /** The owner turned on anonymous counts; the page says so. */
  analytics_notice: boolean;
  preview: boolean;
}

export interface PublicContributionIn {
  component_id: string;
  name: string;
  message?: string;
  rsvp_response?: "yes" | "no" | "maybe";
  guests?: number;
  /** Honeypot: leave empty. */
  website?: string;
}

// ---------------------------------------------------------------------------
// Voice greetings
// ---------------------------------------------------------------------------
export interface VoiceStatus {
  on_plan: boolean;
  tts_available: boolean;
  tts_provider: string | null;
  languages: { code: string; label: string }[];
  voices: ("female" | "male")[];
  usage: UsageMeter;
  media_used: number;
  media_limit: number;
}

export interface VoiceClip {
  id: UUID;
  kind: "voice" | "music";
  source: "tts" | "recording" | "upload";
  title: string;
  text: string | null;
  language: string | null;
  voice: string | null;
  speaking_rate: number | null;
  duration_ms: number | null;
  contact_id: UUID | null;
  greeting_id: UUID | null;
  provider: string | null;
  url: string | null;
  mime_type: string | null;
  version: number;
  created_at: string;
}

export interface VoiceTTSIn {
  title: string;
  text: string;
  language: string;
  voice: "female" | "male";
  speaking_rate: number;
  contact_id?: UUID | null;
  greeting_id?: UUID | null;
}

// ---------------------------------------------------------------------------
// Gifts
// ---------------------------------------------------------------------------
export type PriceBand = "under_500" | "500_2000" | "2000_5000" | "over_5000";
export const PRICE_BAND_LABELS: Record<PriceBand, string> = {
  under_500: "Under ₹500",
  "500_2000": "₹500–2,000",
  "2000_5000": "₹2,000–5,000",
  over_5000: "Over ₹5,000",
};

export type GiftKind = "flowers" | "gift_box" | "greeting_gift";
export const GIFT_KINDS: { value: GiftKind; label: string; styles: { value: string; label: string }[] }[] = [
  {
    value: "flowers", label: "Virtual flowers", styles: [
      { value: "roses", label: "Roses" }, { value: "lilies", label: "Lilies" },
      { value: "sunflowers", label: "Sunflowers" }, { value: "tulips", label: "Tulips" },
      { value: "marigolds", label: "Marigolds" }, { value: "mixed", label: "Mixed bouquet" },
    ],
  },
  {
    value: "gift_box", label: "Virtual gift box", styles: [
      { value: "crimson", label: "Crimson" }, { value: "rose", label: "Rose" },
      { value: "gold", label: "Gold" }, { value: "pearl", label: "Pearl" },
    ],
  },
  {
    value: "greeting_gift", label: "Digital greeting gift", styles: [
      { value: "classic", label: "Classic" }, { value: "floral", label: "Floral" }, { value: "starry", label: "Starry" },
    ],
  },
];

export interface GiftStatus {
  virtual_gifts_on_plan: boolean;
  recommendations_on_plan: boolean;
  ai_available: boolean;
  ai_simulated: boolean;
  assist_usage: UsageMeter;
}

export interface DigitalGift {
  id: UUID;
  kind: GiftKind;
  style: string;
  recipient_name: string;
  sender_name: string;
  message: string;
  contact_id: UUID | null;
  contact_name: string | null;
  photo_asset_id: UUID | null;
  photo_url: string | null;
  voice_greeting_id: UUID | null;
  public_url: string | null;
  reveal_at: string | null;
  shared_at: string | null;
  opened_at: string | null;
  version: number;
  created_at: string;
}

export interface DigitalGiftIn {
  kind: GiftKind;
  style: string;
  recipient_name: string;
  sender_name: string;
  message?: string;
  contact_id?: UUID | null;
  photo_asset_id?: UUID | null;
  voice_greeting_id?: UUID | null;
  reveal_at?: string | null;
}

export type DigitalGiftUpdate = Partial<Omit<DigitalGiftIn, "kind">> & { version: number };

export interface GiftIdea {
  id: UUID;
  title: string;
  note: string;
  url: string | null;
  price_band: PriceBand | null;
  occasion: string | null;
  contact_id: UUID | null;
  contact_name: string | null;
  status: "idea" | "given";
  given_on: string | null;
  source: "manual" | "suggestion" | "recommendation" | "digital_gift";
  digital_gift_id: UUID | null;
  version: number;
  created_at: string;
}

export interface GiftIdeaIn {
  title: string;
  note?: string;
  url?: string | null;
  price_band?: PriceBand | null;
  occasion?: string | null;
  contact_id?: UUID | null;
  status?: "idea" | "given";
  given_on?: string | null;
  source?: "manual" | "suggestion" | "recommendation";
}

export type GiftIdeaUpdate = Partial<Omit<GiftIdeaIn, "source">> & { version: number };

export interface GiftSuggestion { title: string; why: string; price_band: PriceBand; tags: string[] }

export interface GiftRecommendIn {
  contact_id?: UUID | null;
  occasion: string;
  budget?: PriceBand | null;
  notes?: string;
  use_contact_details: boolean;
}

export interface GiftRecommendOut {
  items: GiftSuggestion[];
  provider: string;
  simulated: boolean;
  notice: string | null;
  context_used: { fields: string[]; memories: { id: UUID; title: string }[]; previous_greetings: number; writing_style: boolean };
  usage: UsageMeter;
}

export interface PublicGift {
  state: "open" | "locked";
  kind: GiftKind;
  style: string;
  recipient_name: string;
  sender_name: string;
  reveal_at: string | null;
  message: string | null;
  photo_url: string | null;
  audio_url: string | null;
  opened_notice: boolean;
}
