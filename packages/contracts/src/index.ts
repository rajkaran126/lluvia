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
}

export type OccasionKind = "birthday" | "anniversary" | "custom";

export interface OccasionSummary {
  id: UUID;
  contact_id: UUID;
  contact_name: string;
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

export interface HealthStatus {
  status: "ok";
  version: string;
  environment: string;
  database: "ok" | "unavailable";
}
