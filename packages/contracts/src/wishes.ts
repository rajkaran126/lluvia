/**
 * Wishes (greetings, templates, cards), Flow (schedules, deliveries, consent) and notifications.
 * Mirrors apps/api/app/schemas/wishes.py and apps/api/app/services/card_doc.py.
 */
import type { ISODate, ISODateTime, UUID } from "./index";

// ---------------------------------------------------------------------------
// Greetings
// ---------------------------------------------------------------------------
export const GREETING_OCCASIONS = [
  "birthday", "anniversary", "wedding", "festival", "graduation", "promotion", "achievement", "farewell",
  "congratulations", "appreciation", "apology", "get_well", "condolence", "good_morning", "good_night", "custom",
] as const;
export type GreetingOccasion = (typeof GREETING_OCCASIONS)[number];

export const GREETING_OCCASION_LABELS: Record<GreetingOccasion, string> = {
  birthday: "Birthday", anniversary: "Anniversary", wedding: "Wedding", festival: "Festival",
  graduation: "Graduation", promotion: "Promotion", achievement: "Achievement", farewell: "Farewell",
  congratulations: "Congratulations", appreciation: "Appreciation", apology: "Apology", get_well: "Get well",
  condolence: "Condolence", good_morning: "Good morning", good_night: "Good night", custom: "Something else",
};

export const GREETING_TONES = [
  "heartfelt", "professional", "humorous", "emotional", "poetic", "casual", "formal", "minimal",
] as const;
export type GreetingTone = (typeof GREETING_TONES)[number];

export const GREETING_TONE_LABELS: Record<GreetingTone, string> = {
  heartfelt: "Heartfelt", professional: "Professional", humorous: "Humorous", emotional: "Emotional",
  poetic: "Poetic", casual: "Casual", formal: "Formal", minimal: "Minimal",
};

export type GreetingLength = "short" | "medium" | "long";
export type GreetingSource = "ai" | "template" | "manual";
export type GreetingChange =
  | "generated" | "regenerated" | "translated" | "grammar" | "tone" | "manual" | "template" | "restored";

/** Greeting languages (spec §21). Codes match SUPPORTED_LANGUAGES in the API. */
export const GREETING_LANGUAGES: { code: string; label: string; native: string }[] = [
  { code: "en", label: "English", native: "English" },
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "te", label: "Telugu", native: "తెలుగు" },
  { code: "ta", label: "Tamil", native: "தமிழ்" },
  { code: "kn", label: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ml", label: "Malayalam", native: "മലയാളം" },
  { code: "mr", label: "Marathi", native: "मराठी" },
  { code: "bn", label: "Bengali", native: "বাংলা" },
  { code: "gu", label: "Gujarati", native: "ગુજરાતી" },
  { code: "pa", label: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "es", label: "Spanish", native: "Español" },
];

/** Personalisation controls. Scales run 1 (least) to 5 (most). */
export interface GreetingOptions {
  emotional_intensity: number;
  humour: number;
  formality: number;
  personalisation: number;
  emoji: "none" | "some" | "lots";
  /** Use what's saved about this person and allowed for AI: profile fields (Circle → AI context) and memories
   * with AI allowed (unless memory AI is off in Settings). Never the diary. */
  use_contact_details: boolean;
  /** Match the sender's writing-style examples (Plus; only when their style profile is on). */
  use_writing_style?: boolean;
}

export const DEFAULT_GREETING_OPTIONS: GreetingOptions = {
  emotional_intensity: 3, humour: 2, formality: 2, personalisation: 3, emoji: "some", use_contact_details: false,
  use_writing_style: true,
};

/** What an AI request was given about the person (source attribution). */
export interface ContextUsed {
  fields: string[];
  memories: { id: UUID; title: string }[];
  previous_greetings: number;
  writing_style: boolean;
}

export interface GreetingBase {
  contact_id?: UUID | null;
  occasion_id?: UUID | null;
  occasion?: GreetingOccasion;
  custom_occasion?: string | null;
  language?: string;
  tone?: GreetingTone;
  length?: GreetingLength;
  options?: Partial<GreetingOptions>;
  recipient_name?: string | null;
}

export interface GreetingCreate extends GreetingBase {
  body?: string;
  template_id?: string | null;
}

export interface GenerateRequest extends GreetingBase {
  greeting_id?: UUID | null;
  /** Things to mention. Sent to the AI provider as information, never as instructions. */
  notes?: string | null;
  count?: number;
}

export interface TransformRequest {
  action: "translate" | "grammar" | "tone";
  language?: string | null;
  tone?: GreetingTone | null;
  version: number;
}

export interface GreetingUpdate extends Omit<GreetingBase, "options"> {
  version: number;
  body?: string;
  is_favourite?: boolean;
  options?: GreetingOptions;
}

export interface Greeting {
  id: UUID;
  contact_id: UUID | null;
  contact_name: string | null;
  occasion_id: UUID | null;
  occasion: GreetingOccasion;
  custom_occasion: string | null;
  language: string;
  tone: GreetingTone;
  length: GreetingLength;
  options: GreetingOptions;
  recipient_name: string | null;
  body: string;
  source: GreetingSource;
  is_favourite: boolean;
  version: number;
  scheduled_count: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface GreetingVersion {
  id: UUID;
  body: string;
  change: GreetingChange;
  language: string;
  tone: string | null;
  provider: string | null;
  created_at: ISODateTime;
}

export interface AIUsage {
  used: number;
  limit: number;
}

export interface GenerateOut {
  greeting: Greeting;
  variations: GreetingVersion[];
  provider: string;
  /** Set when the text is development sample text rather than AI output. */
  notice: string | null;
  usage: AIUsage;
  context_used: ContextUsed;
}

export interface TransformOut {
  greeting: Greeting;
  version: GreetingVersion;
  provider: string;
  notice: string | null;
  usage: AIUsage;
}

export interface GreetingPage {
  items: Greeting[];
  next_cursor: string | null;
}

export interface GreetingListQuery {
  q?: string;
  favourite?: boolean;
  contact_id?: UUID;
  occasion?: string;
  limit?: number;
  cursor?: string;
}

export interface AIStatus {
  available: boolean;
  /** True when only the development generator is configured (labelled sample text, not AI). */
  simulated: boolean;
  providers: string[];
  usage: AIUsage;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
export interface Template {
  id: string;
  kind: "greeting" | "card";
  title: string;
  occasion: string | null;
  language: string | null;
  tone: string | null;
  body: string | null;
  card_doc: CardDoc | null;
  is_own: boolean;
  /** LLUVIA Plus template; content is withheld (`locked`) when the account doesn\'t have Plus. */
  premium?: boolean;
  locked?: boolean;
}

export interface TemplateCreate {
  kind: "greeting" | "card";
  title: string;
  greeting_id?: UUID;
  card_id?: UUID;
}

// ---------------------------------------------------------------------------
// Card document (version 1) — shared by the web (Fabric.js) and mobile (SVG) editors.
// ---------------------------------------------------------------------------
export const CARD_GRADIENTS = [
  "metallicCrimson", "metallicRuby", "metallicRosePink", "metallicRoseGold", "metallicPearl",
] as const;
export type CardGradient = (typeof CARD_GRADIENTS)[number];

// Gradient colours come from @lluvia/design-tokens `gradients` (same names).

export const CARD_STICKERS = [
  "heart", "star", "sparkle", "balloon", "cake", "flower", "gift", "ribbon", "confetti", "moon", "sun", "leaf",
] as const;
export type CardSticker = (typeof CARD_STICKERS)[number];

export type CardFont = "playfair" | "inter";
/** "#RRGGBB" or "gradient:<CardGradient>". */
export type CardPaint = string;

export interface CardBackground {
  kind: "solid" | "gradient" | "image";
  color: string;
  gradient?: CardGradient | null;
  asset_id?: UUID | null;
}

interface CardElementBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
}

export interface CardTextElement extends CardElementBase {
  type: "text";
  text: string;
  font?: CardFont;
  size?: number;
  weight?: 400 | 500 | 600 | 700;
  italic?: boolean;
  align?: "left" | "center" | "right";
  fill?: CardPaint;
  line_height?: number;
  letter_spacing?: number;
}

export interface CardImageElement extends CardElementBase {
  type: "image";
  asset_id: UUID;
  fit?: "cover" | "contain";
  radius?: number;
}

export interface CardShapeElement extends CardElementBase {
  type: "shape";
  shape: "rect" | "ellipse" | "heart" | "star" | "line";
  fill?: CardPaint | null;
  stroke?: string | null;
  stroke_width?: number;
  radius?: number;
}

export interface CardStickerElement extends CardElementBase {
  type: "sticker";
  sticker: CardSticker;
  fill?: CardPaint;
}

export type CardElement = CardTextElement | CardImageElement | CardShapeElement | CardStickerElement;

export interface CardDoc {
  version: 1;
  width: number;
  height: number;
  background: CardBackground;
  elements: CardElement[];
}

export const CARD_LIMITS = { minSize: 320, maxSize: 2400, maxElements: 80, maxText: 600 } as const;

/**
 * Sticker artwork as SVG path data in a 0..100 box, so both editors draw the same shapes.
 * Original simple geometric drawings.
 */
export const STICKER_PATHS: Record<CardSticker, string> = {
  heart: "M50 88 L14 52 A20 20 0 0 1 50 22 A20 20 0 0 1 86 52 Z",
  star: "M50 6 L61 38 L95 38 L67 58 L78 92 L50 72 L22 92 L33 58 L5 38 L39 38 Z",
  sparkle: "M50 4 C54 36 64 46 96 50 C64 54 54 64 50 96 C46 64 36 54 4 50 C36 46 46 36 50 4 Z",
  balloon: "M50 8 C72 8 84 26 84 44 C84 64 66 76 54 80 L58 88 L42 88 L46 80 C34 76 16 64 16 44 C16 26 28 8 50 8 Z",
  cake: "M14 50 H86 V90 H14 Z M20 34 H80 V50 H20 Z M47 14 H53 V34 H47 Z M50 4 C56 10 56 14 50 14 C44 14 44 10 50 4 Z",
  flower:
    "M50 38 A12 12 0 1 1 62 50 A12 12 0 1 1 50 62 A12 12 0 1 1 38 50 A12 12 0 1 1 50 38 Z " +
    "M50 30 A18 18 0 0 1 50 6 A18 18 0 0 1 50 30 Z M70 50 A18 18 0 0 1 94 50 A18 18 0 0 1 70 50 Z " +
    "M50 70 A18 18 0 0 1 50 94 A18 18 0 0 1 50 70 Z M30 50 A18 18 0 0 1 6 50 A18 18 0 0 1 30 50 Z",
  gift: "M10 36 H90 V52 H10 Z M16 52 H84 V92 H16 Z M45 36 H55 V92 H45 Z M50 36 C40 18 22 22 30 36 Z M50 36 C60 18 78 22 70 36 Z",
  ribbon: "M50 10 A22 22 0 1 1 49.9 10 Z M38 52 L26 94 L40 86 L50 96 L50 58 Z M62 52 L74 94 L60 86 L50 96 L50 58 Z",
  confetti:
    "M12 14 H24 V26 H12 Z M70 10 L80 20 L70 30 L60 20 Z M40 40 A7 7 0 1 1 39.9 40 Z M78 56 H90 V68 H78 Z " +
    "M18 66 L28 76 L18 86 L8 76 Z M52 78 A6 6 0 1 1 51.9 78 Z M44 8 H52 V20 H44 Z",
  moon: "M64 8 A42 42 0 1 0 92 70 A34 34 0 1 1 64 8 Z",
  sun:
    "M50 28 A22 22 0 1 1 49.9 28 Z M47 2 H53 V18 H47 Z M47 82 H53 V98 H47 Z M2 47 H18 V53 H2 Z M82 47 H98 V53 H82 Z " +
    "M15 19 L19 15 L30 26 L26 30 Z M70 74 L74 70 L85 81 L81 85 Z M15 81 L26 70 L30 74 L19 85 Z M70 26 L81 15 L85 19 L74 30 Z",
  leaf: "M88 10 C40 10 12 38 12 74 C12 80 14 86 16 90 C20 70 34 52 56 42 C38 56 26 72 22 92 C64 92 88 62 88 10 Z",
};

export interface CardCreate {
  title?: string;
  doc: CardDoc;
  greeting_id?: UUID | null;
  template_ref?: string | null;
}

export interface CardUpdate {
  version: number;
  title?: string;
  doc?: CardDoc;
  greeting_id?: UUID | null;
}

export interface Card {
  id: UUID;
  title: string;
  doc: CardDoc;
  greeting_id: UUID | null;
  template_ref: string | null;
  version: number;
  /** Signed, short-lived URLs keyed by asset id. */
  assets: Record<string, string>;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface CardSummary {
  id: UUID;
  title: string;
  greeting_id: UUID | null;
  version: number;
  updated_at: ISODateTime;
}

export interface CardAsset {
  id: UUID;
  url: string;
  width: number | null;
  height: number | null;
  mime_type: string;
}

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------
export type JobKind =
  | "occasion_reminder" | "journal_reminder" | "custom_reminder" | "greeting_reminder" | "greeting_delivery";
export type JobStatus =
  | "draft" | "approval_required" | "scheduled" | "queued" | "processing" | "submitted" | "delivered" | "failed"
  | "cancelled" | "expired";
export type Recurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";
export type DeliveryChannel = "in_app" | "push" | "email" | "whatsapp";
export type DeliveryStatus =
  | "queued" | "processing" | "submitted" | "delivered" | "failed" | "cancelled" | "expired";

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  draft: "Draft", approval_required: "Needs your approval", scheduled: "Scheduled", queued: "Queued",
  processing: "Sending", submitted: "Sent to provider", delivered: "Delivered", failed: "Failed",
  cancelled: "Cancelled", expired: "Missed",
};

/** "submitted" means the provider accepted it — not that it reached the person. */
export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  queued: "Queued", processing: "Sending", submitted: "Accepted by provider", delivered: "Delivered",
  failed: "Failed", cancelled: "Cancelled", expired: "Missed",
};

export interface JobCreate {
  kind: "journal_reminder" | "custom_reminder" | "greeting_reminder" | "greeting_delivery";
  title?: string | null;
  note?: string | null;
  channel?: DeliveryChannel;
  greeting_id?: UUID | null;
  card_id?: UUID | null;
  contact_id?: UUID | null;
  recipient_address?: string | null;
  timezone?: string | null;
  /** HH:MM or HH:MM:SS, in `timezone`. */
  local_time?: string;
  start_date: ISODate;
  end_date?: ISODate | null;
  recurrence?: Recurrence;
  /** ISO weekdays, 1 = Monday. */
  weekdays?: number[];
  feb29_policy?: "feb28" | "mar1";
  requires_approval?: boolean | null;
}

export interface JobUpdate {
  version: number;
  title?: string;
  note?: string | null;
  timezone?: string;
  local_time?: string;
  start_date?: ISODate;
  end_date?: ISODate | null;
  recurrence?: Recurrence;
  weekdays?: number[];
  recipient_address?: string | null;
  requires_approval?: boolean;
}

export interface Delivery {
  id: UUID;
  job_id: UUID;
  occurrence_at: ISODateTime;
  occurrence_date: ISODate | null;
  channel: DeliveryChannel;
  status: DeliveryStatus;
  /** True when a development adapter handled it: nothing was actually sent. */
  simulated: boolean;
  attempts: number;
  next_attempt_at: ISODateTime | null;
  provider: string | null;
  error_code: string | null;
  error_message: string | null;
  submitted_at: ISODateTime | null;
  delivered_at: ISODateTime | null;
  created_at: ISODateTime;
  job_title: string | null;
}

export interface ScheduledJob {
  id: UUID;
  kind: JobKind;
  status: JobStatus;
  title: string;
  note: string | null;
  channel: DeliveryChannel;
  greeting_id: UUID | null;
  card_id: UUID | null;
  contact_id: UUID | null;
  contact_name: string | null;
  occasion_id: UUID | null;
  recipient_address: string | null;
  timezone: string;
  local_time: string;
  start_date: ISODate;
  end_date: ISODate | null;
  recurrence: Recurrence;
  weekdays: number[];
  feb29_policy: "feb28" | "mar1";
  offsets_days: number[];
  next_run_at: ISODateTime | null;
  next_occurrence_date: ISODate | null;
  requires_approval: boolean;
  approved_at: ISODateTime | null;
  last_run_at: ISODateTime | null;
  last_error: string | null;
  version: number;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  /** False for occasion reminders, which follow the occasion and your notification settings. */
  editable: boolean;
}

export interface ScheduledJobDetail extends ScheduledJob {
  deliveries: Delivery[];
}

export interface JobListQuery {
  kind?: JobKind;
  active?: boolean;
  limit?: number;
}

export interface ChannelInfo {
  available: boolean;
  /** A development adapter is in use: messages are recorded locally, not sent. */
  simulated: boolean;
  reason: string | null;
}

export interface Channels {
  email: ChannelInfo;
  whatsapp: ChannelInfo;
  push: ChannelInfo;
  automated_delivery_on_plan: boolean;
  recurring_on_plan: boolean;
  deliveries_this_month: AIUsage;
}

export type ConsentStatus = "pending" | "granted" | "declined" | "revoked";

export interface ConsentCreate {
  contact_id: UUID;
  phone: string;
}

export interface Consent {
  id: UUID;
  contact_id: UUID | null;
  channel: "whatsapp";
  address: string;
  status: ConsentStatus;
  requested_at: ISODateTime;
  responded_at: ISODateTime | null;
  expires_at: ISODateTime;
}

export interface ConsentLink {
  consent: Consent;
  link: string;
  share_text: string;
}

export interface PublicConsent {
  sender_name: string;
  channel: string;
  phone_hint: string;
  status: ConsentStatus;
  expired: boolean;
  business_sender: string;
  /** "whatsapp_message": confirm by sending `code` from their own number. "page": development simulation only. */
  confirm_method: "whatsapp_message" | "page";
  code: string | null;
  whatsapp_link: string | null;
}

export interface Unsubscribe {
  channel: string;
  address_hint: string;
  unsubscribed: boolean;
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export interface AppNotification {
  id: UUID;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  job_id: UUID | null;
  read_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface NotificationPage {
  items: AppNotification[];
  unread: number;
}
