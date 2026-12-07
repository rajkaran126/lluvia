"use client";

import { createBrowserClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Browser Supabase client. Returns `null` when credentials are not
 * configured (local dev without a Supabase project) so screens can fall
 * back to a clearly-labelled demo mode instead of crashing.
 */
export function createSupabaseBrowserClient() {
  if (!url || !anonKey) return null;
  return createBrowserClient(url, anonKey);
}

export const isSupabaseConfigured = Boolean(url && anonKey);
