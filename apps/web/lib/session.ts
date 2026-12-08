"use client";

import { DEMO_SESSION_COOKIE, DEV_DEMO_TOKEN } from "@lluvia/config";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

/** Local demo mode is only offered when no Supabase project is configured. */
export const isDemoMode = !isSupabaseConfigured;

function hasDemoCookie() {
  return typeof document !== "undefined" && document.cookie.split("; ").some((c) => c === `${DEMO_SESSION_COOKIE}=1`);
}

export function startDemoSession() {
  if (!isDemoMode) throw new Error("Demo sessions are disabled when Supabase is configured");
  document.cookie = `${DEMO_SESSION_COOKIE}=1; path=/; max-age=${60 * 60 * 8}; samesite=lax`;
}

export async function getAccessToken(): Promise<string | null> {
  if (isDemoMode) return hasDemoCookie() ? DEV_DEMO_TOKEN : null;
  const supabase = createSupabaseBrowserClient();
  const { data } = await supabase!.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signOut() {
  // Local diary drafts and the offline cache belong to this account only.
  const { clearJournalDevice } = await import("@/lib/journalSync");
  await clearJournalDevice();
  if (isDemoMode) {
    document.cookie = `${DEMO_SESSION_COOKIE}=; path=/; max-age=0; samesite=lax`;
    return;
  }
  await createSupabaseBrowserClient()!.auth.signOut();
}
