import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { CalendarQuery, ContactListQuery, EntryListQuery } from "@lluvia/contracts";
import { api } from "@/lib/api";

export const keys = {
  dashboard: ["dashboard"] as const,
  me: ["me"] as const,
  entitlements: ["me", "entitlements"] as const,
  circle: ["circle"] as const,
  contacts: (q: ContactListQuery) => ["circle", "contacts", q] as const,
  contact: (id: string) => ["circle", "contact", id] as const,
  groups: ["circle", "groups"] as const,
  calendar: (q: CalendarQuery) => ["circle", "calendar", q] as const,
  preferences: ["me", "preferences"] as const,
  journal: ["journal"] as const,
  entries: (q: EntryListQuery) => ["journal", "entries", q] as const,
  entry: (id: string) => ["journal", "entry", id] as const,
  journalCalendar: (start: string, end: string) => ["journal", "calendar", start, end] as const,
  onThisDay: ["journal", "on-this-day"] as const,
  moods: (start: string, end: string) => ["journal", "moods", start, end] as const,
  moodOverview: (start: string, end: string) => ["journal", "mood-overview", start, end] as const,
};

export const useDashboard = () => useQuery({ queryKey: keys.dashboard, queryFn: api.dashboard.summary });
export const useProfile = () => useQuery({ queryKey: keys.me, queryFn: api.me.get });
export const useEntitlements = () => useQuery({ queryKey: keys.entitlements, queryFn: api.me.entitlements });

export const useContacts = (q: ContactListQuery) =>
  useQuery({ queryKey: keys.contacts(q), queryFn: () => api.contacts.list(q), placeholderData: (prev) => prev });
export const useContact = (id: string | undefined) =>
  useQuery({ queryKey: keys.contact(id ?? ""), queryFn: () => api.contacts.get(id!), enabled: Boolean(id) });
export const useGroups = () => useQuery({ queryKey: keys.groups, queryFn: api.groups.list });
export const useCalendar = (q: CalendarQuery) =>
  useQuery({ queryKey: keys.calendar(q), queryFn: () => api.calendar.range(q), placeholderData: (prev) => prev });

/** Something in the Circle changed: refresh people, occasions, counts and limits. */
export function invalidateCircle(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.circle }),
    qc.invalidateQueries({ queryKey: keys.dashboard }),
    qc.invalidateQueries({ queryKey: keys.entitlements }),
  ]);
}

export const usePreferences = () => useQuery({ queryKey: keys.preferences, queryFn: api.me.preferences });

// ---- Journal ----
export const useEntries = (q: EntryListQuery, enabled = true) =>
  useQuery({ queryKey: keys.entries(q), queryFn: () => api.journal.entries(q), placeholderData: (prev) => prev, enabled });
export const useEntry = (id: string | null) =>
  useQuery({ queryKey: keys.entry(id ?? ""), queryFn: () => api.journal.entry(id!), enabled: Boolean(id),
    retry: (n, err) => (err as { status?: number }).status !== 404 && n < 1 });
export const useJournalCalendar = (start: string, end: string) =>
  useQuery({ queryKey: keys.journalCalendar(start, end), queryFn: () => api.journal.calendar(start, end), placeholderData: (p) => p });
export const useOnThisDay = () => useQuery({ queryKey: keys.onThisDay, queryFn: () => api.journal.onThisDay() });
export const useMoods = (start: string, end: string) =>
  useQuery({ queryKey: keys.moods(start, end), queryFn: () => api.moods.list(start, end), placeholderData: (p) => p });
export const useMoodOverview = (start: string, end: string) =>
  useQuery({ queryKey: keys.moodOverview(start, end), queryFn: () => api.moods.overview(start, end), placeholderData: (p) => p });

/** Something in the journal changed: refresh lists, calendars and storage use (except one open entry). */
export function invalidateJournal(qc: QueryClient, exceptEntry?: string) {
  return Promise.all([
    qc.invalidateQueries({
      queryKey: keys.journal,
      predicate: (q) => !(exceptEntry && q.queryKey[1] === "entry" && q.queryKey[2] === exceptEntry),
    }),
    qc.invalidateQueries({ queryKey: keys.entitlements }),
  ]);
}
