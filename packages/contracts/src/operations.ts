/** Phase 9: abuse reports and the privacy-preserving admin area (aggregates and metadata only, never content). */

export type ReportTarget = "surprise_page" | "gift" | "capsule" | "together";
export type ReportReason =
  | "harassment" | "hate" | "sexual" | "violence" | "spam" | "impersonation" | "privacy" | "illegal" | "other";

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate", label: "Hate speech" },
  { value: "sexual", label: "Sexual content" },
  { value: "violence", label: "Violence or threats" },
  { value: "spam", label: "Spam or scam" },
  { value: "impersonation", label: "Pretending to be someone else" },
  { value: "privacy", label: "Shares my private information" },
  { value: "illegal", label: "Something illegal" },
  { value: "other", label: "Something else" },
];

export interface ReportIn {
  target_type: ReportTarget;
  /** The link's slug, or the Together invitation token. */
  ref: string;
  reason: ReportReason;
  details?: string;
  contact?: string;
  /** Honeypot: leave empty. */
  website?: string;
}

export type StaffRoleName = "support" | "admin";

export interface AdminOverview {
  version: string;
  environment: string;
  users: { total: number; new_7_days: number; new_30_days: number };
  subscriptions: { plan: string; provider: string; status: string; simulated: boolean; count: number }[];
  ai_and_usage_this_month: Record<string, number>;
  storage_bytes: Record<string, number>;
  jobs_by_status: Record<string, number>;
  deliveries_last_7_days: { channel: string; status: string; count: number }[];
  open_reports: number;
  workers: { worker: string; version: string; last_beat_at: string; seconds_ago: number; last_job: string | null }[];
}

export interface AdminUserRow {
  id: string;
  display_name: string | null;
  created_at: string;
  plan: string;
  subscription_status: string | null;
}

export interface AdminUserDetail {
  id: string;
  display_name: string | null;
  timezone: string;
  created_at: string;
  plan: string;
  subscription: null | {
    provider: string; status: string; interval: string | null; current_period_end: string | null;
    cancel_at_period_end: boolean; simulated: boolean;
  };
  grants: { key: string; int_value: number | null; bool_value: boolean | null; source: string; expires_at: string | null }[];
  usage_this_month: Record<string, number>;
  counts: { people: number; diary_entries: number; cards: number; devices: number };
  storage_bytes: number;
  staff_role: StaffRoleName | null;
}

export interface AdminSubscription {
  id: string; user_id: string; plan: string; provider: string; status: string; interval: string | null;
  current_period_end: string | null; grace_until: string | null; cancel_at_period_end: boolean; simulated: boolean;
}

export interface AdminReport {
  id: string; target_type: ReportTarget; target_id: string; owner_id: string | null; reason: ReportReason;
  details: string; contact: string | null; status: "open" | "actioned" | "dismissed"; created_at: string;
  resolution_note: string | null; public_url: string | null; taken_down: boolean;
}

export interface AdminJobs {
  jobs: { kind: string; status: string; count: number }[];
  failed_deliveries: {
    id: string; job_id: string; owner_id: string; channel: string; created_at: string;
    error_code: string | null; error: string; attempts: number | null;
  }[];
}

export interface AdminProviders {
  ai: { configured: string[]; simulated: boolean | undefined };
  embeddings: Record<string, unknown>;
  text_to_speech: { google: boolean };
  email: { resend: boolean };
  whatsapp: { meta: boolean };
  push: { expo: boolean };
  payments: { razorpay: boolean; google_play: boolean; app_store: boolean; dev_simulation: boolean };
  video_rendering: { ffmpeg: boolean };
  media_storage: { supabase: boolean };
  deliveries_last_24h: { channel: string; status: string; count: number }[];
}

export interface AdminFlag { key: string; enabled: boolean; description: string; updated_at: string }

export interface AdminTemplates {
  cards: { id: string; title: string; premium: boolean; uses: number }[];
  greetings: { id: string; title: string; premium: boolean }[];
  surprise_pages: { key: string; name: string; premium: boolean; uses: number }[];
}

export interface AdminAuditRow {
  id: string; action: string; actor_id: string | null; target_type: string | null; target_id: string | null;
  created_at: string; metadata: Record<string, unknown>;
}
