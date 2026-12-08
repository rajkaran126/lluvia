"use client";

import { useIsFetching, useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { journalSync } from "@/lib/journalSync";
import { invalidateCircle, invalidateJournal, queryKeys, useProfile } from "@/lib/queries";

export type SyncState = "offline" | "saving" | "syncing" | "synced" | "pending";

/** Number of diary changes saved on this device that haven't reached the server yet. */
export function usePendingJournalChanges(): number {
  const engine = journalSync();
  useSyncExternalStore(engine.subscribe, engine.getSnapshot, () => 0);
  return typeof window === "undefined" ? 0 : engine.pendingCount;
}

/** Online/offline plus in-flight work, for the header sync indicator (spec §10). */
export function useSyncState(): SyncState {
  const [online, setOnline] = useState(true);
  const mutating = useIsMutating();
  const fetching = useIsFetching();
  const pending = usePendingJournalChanges();
  // The browser can be online while LLUVIA's API can't be reached: that's offline too, for diary purposes.
  const qc = useQueryClient();
  const profile = useProfile();
  const unreachable = (profile.error as { code?: string } | null)?.code === "network_unavailable";
  useEffect(() => {
    if (!unreachable) return;
    const t = setInterval(() => {
      void qc.invalidateQueries({ queryKey: queryKeys.me, exact: true });
      void journalSync().flush();
    }, 15_000);
    return () => clearInterval(t);
  }, [unreachable, qc]);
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
  if (!online || unreachable) return "offline";
  if (mutating > 0) return "saving";
  if (pending > 0) return "pending";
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

/**
 * Keeps the Journal views in step with the offline sync engine and, when Supabase is configured,
 * with changes made on other devices.
 */
export function useJournalSync(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const engine = journalSync();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (except?: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => void invalidateJournal(qc, except), 600);
    };
    const off = engine.onEvent((e) => {
      if (e.type === "saved") {
        qc.setQueryData(queryKeys.entry(e.entry.id), e.entry);
        refresh(e.entry.id);
      } else if (e.type === "uploaded") {
        void qc.invalidateQueries({ queryKey: queryKeys.entry(e.entryId) });
        refresh(e.entryId);
      } else {
        refresh();
      }
    });
    void engine.flush();

    let removeChannel: (() => void) | undefined;
    if (isSupabaseConfigured) {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        const channel = supabase.channel("journal-changes");
        for (const table of ["journal_entries", "mood_records", "journals", "journal_attachments"]) {
          channel.on("postgres_changes", { event: "*", schema: "public", table }, () => refresh());
        }
        channel.subscribe();
        removeChannel = () => void supabase.removeChannel(channel);
      }
    }
    return () => {
      clearTimeout(timer);
      off();
      removeChannel?.();
    };
  }, [enabled, qc]);
}
