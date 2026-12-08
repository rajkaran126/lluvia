import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { journalSync } from "@/lib/journalSync";
import { invalidateJournal, keys } from "@/lib/queries";

/** Diary changes on this phone that haven't reached the server yet, and whether the last try was offline. */
export function useJournalPending(): { pending: number; offline: boolean } {
  const engine = journalSync();
  useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  return { pending: engine.pendingCount, offline: engine.offline };
}

/** Keep screens in step with the sync engine (saved entries, uploads, conflicts). */
export function useJournalSyncBridge() {
  const qc = useQueryClient();
  useEffect(() => {
    const engine = journalSync();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (except?: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => void invalidateJournal(qc, except), 600);
    };
    const off = engine.onEvent((e) => {
      if (e.type === "saved") {
        qc.setQueryData(keys.entry(e.entry.id), e.entry);
        refresh(e.entry.id);
      } else if (e.type === "uploaded") {
        void qc.invalidateQueries({ queryKey: keys.entry(e.entryId) });
        refresh(e.entryId);
      } else {
        refresh();
      }
    });
    void engine.flush();
    return () => { clearTimeout(timer); off(); };
  }, [qc]);
}
