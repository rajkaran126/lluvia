import * as SecureStore from "expo-secure-store";
import { DEV_DEMO_TOKEN } from "@lluvia/config";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const DEMO_KEY = "lluvia.demo-session";

/** Local demo mode exists only when no Supabase project is configured (development). */
export const isDemoMode = !isSupabaseConfigured;

export async function startDemoSession() {
  if (!isDemoMode) throw new Error("Demo sessions are disabled when Supabase is configured");
  await SecureStore.setItemAsync(DEMO_KEY, "1");
}

export async function getAccessToken(): Promise<string | null> {
  if (isDemoMode) return (await SecureStore.getItemAsync(DEMO_KEY)) === "1" ? DEV_DEMO_TOKEN : null;
  const { data } = await supabase!.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function hasSession(): Promise<boolean> {
  return (await getAccessToken()) !== null;
}

export async function signOut() {
  await SecureStore.deleteItemAsync("lluvia.device.id");
  if (isDemoMode) {
    await SecureStore.deleteItemAsync(DEMO_KEY);
    return;
  }
  await supabase!.auth.signOut();
}
