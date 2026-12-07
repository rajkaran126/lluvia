"use client";

import { useIsFetching, useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { invalidateCircle } from "@/lib/queries";

export type SyncState = "offline" | "saving" | "syncing" | "synced";

/** Online/offline plus in-flight work, for the header sync indicator (spec §10). */
export function useSyncState(): SyncState {
  const [online, setOnline] = useState(true);
  const mutating = useIsMutating();
  const fetching = useIsFetching();
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!online) return "offline";
  if (mutating > 0) return "saving";
  if (fetching > 0) return "syncing";
  return "synced";
}

/**
 * Cross-device sync: when Supabase is configured, listen for Circle changes made on other
 * devices (RLS limits events to the signed-in person's rows) and refresh affected views.
 * Without Supabase (local demo) views refresh on focus/reconnect instead.
 */
export function useCircleRealtime(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || !isSupabaseConfigured) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void invalidateCircle(qc), 400);
    };
    const channel = supabase.channel("circle-changes");
    for (const table of ["contacts", "occasions", "contact_groups", "contact_group_members"]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
    }
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [enabled, qc]);
}
