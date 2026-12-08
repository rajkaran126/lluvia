"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { CalendarQuery, ContactListQuery, EntryListQuery } from "@lluvia/contracts";
import { api } from "@/lib/api";

export const queryKeys = {
  me: ["me"] as const,
  preferences: ["me", "preferences"] as const,
  entitlements: ["me", "entitlements"] as const,
  dashboard: ["dashboard"] as const,
  devices: ["devices"] as const,
  circle: ["circle"] as const,
  contacts: (q: ContactListQuery) => ["circle", "contacts", q] as const,
  contact: (id: string) => ["circle", "contact", id] as const,
  groups: ["circle", "groups"] as const,
  duplicates: ["circle", "duplicates"] as const,
  imports: ["circle", "imports"] as const,
  calendar: (q: CalendarQuery) => ["circle", "calendar", q] as const,
  journal: ["journal"] as const,
  entries: (q: EntryListQuery) => ["journal", "entries", q] as const,
  entry: (id: string) => ["journal", "entry", id] as const,
  notebooks: ["journal", "notebooks"] as const,
  categories: ["journal", "categories"] as const,
  tags: ["journal", "tags"] as const,
  journalCalendar: (start: string, end: string) => ["journal", "calendar", start, end] as const,
  onThisDay: ["journal", "on-this-day"] as const,
  moods: (start: string, end: string) => ["journal", "moods", start, end] as const,
  moodOverview: (start: string, end: string) => ["journal", "mood-overview", start, end] as const,
};

export const useProfile = () => useQuery({ queryKey: queryKeys.me, queryFn: api.me.get });
export const usePreferences = () => useQuery({ queryKey: queryKeys.preferences, queryFn: api.me.preferences });
export const useEntitlements = () => useQuery({ queryKey: queryKeys.entitlements, queryFn: api.me.entitlements });
export const useDashboard = () => useQuery({ queryKey: queryKeys.dashboard, queryFn: api.dashboard.summary });
export const useDevices = () => useQuery({ queryKey: queryKeys.devices, queryFn: api.devices.list });

export const useContacts = (q: ContactListQuery) =>
  useQuery({ queryKey: queryKeys.contacts(q), queryFn: () => api.contacts.list(q), placeholderData: (prev) => prev });
export const useContact = (id: string | null) =>
  useQuery({ queryKey: queryKeys.contact(id ?? ""), queryFn: () => api.contacts.get(id!), enabled: Boolean(id) });
export const useGroups = () => useQuery({ queryKey: queryKeys.groups, queryFn: api.groups.list });
export const useDuplicates = () => useQuery({ queryKey: queryKeys.duplicates, queryFn: api.contacts.duplicates });
export const useImportHistory = () => useQuery({ queryKey: queryKeys.imports, queryFn: api.imports.history });
export const useCalendar = (q: CalendarQuery) =>
  useQuery({ queryKey: queryKeys.calendar(q), queryFn: () => api.calendar.range(q), placeholderData: (prev) => prev });

export const useEntries = (q: EntryListQuery, enabled = true) =>
  useQuery({ queryKey: queryKeys.entries(q), queryFn: () => api.journal.entries(q), placeholderData: (prev) => prev, enabled });
export const useEntry = (id: string | null) =>
  useQuery({ queryKey: queryKeys.entry(id ?? ""), queryFn: () => api.journal.entry(id!), enabled: Boolean(id),
    retry: (n, err) => (err as { status?: number }).status !== 404 && n < 1 });
export const useNotebooks = () => useQuery({ queryKey: queryKeys.notebooks, queryFn: api.journal.notebooks });
export const useCategories = () => useQuery({ queryKey: queryKeys.categories, queryFn: api.journal.categories });
export const useTags = () => useQuery({ queryKey: queryKeys.tags, queryFn: api.journal.tags });
export const useJournalCalendar = (start: string, end: string) =>
  useQuery({ queryKey: queryKeys.journalCalendar(start, end), queryFn: () => api.journal.calendar(start, end),
    placeholderData: (prev) => prev });
export const useOnThisDay = () => useQuery({ queryKey: queryKeys.onThisDay, queryFn: () => api.journal.onThisDay() });
export const useMoods = (start: string, end: string) =>
  useQuery({ queryKey: queryKeys.moods(start, end), queryFn: () => api.moods.list(start, end) });
export const useMoodOverview = (start: string, end: string) =>
  useQuery({ queryKey: queryKeys.moodOverview(start, end), queryFn: () => api.moods.overview(start, end),
    placeholderData: (prev) => prev });

/** Anything in the Journal changed: refresh lists, calendars, counts and storage. */
export function invalidateJournal(qc: QueryClient, exceptEntry?: string) {
  return Promise.all([
    qc.invalidateQueries({
      queryKey: queryKeys.journal,
      predicate: (q) => !(exceptEntry && q.queryKey[1] === "entry" && q.queryKey[2] === exceptEntry),
    }),
    qc.invalidateQueries({ queryKey: queryKeys.entitlements }),
  ]);
}

/** Anything in Circle changed: refresh every view that shows people, occasions, counts or limits. */
export function invalidateCircle(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.circle }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard }),
    qc.invalidateQueries({ queryKey: queryKeys.entitlements }),
  ]);
}
