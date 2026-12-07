"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { CalendarQuery, ContactListQuery } from "@lluvia/contracts";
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

/** Anything in Circle changed: refresh every view that shows people, occasions, counts or limits. */
export function invalidateCircle(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.circle }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard }),
    qc.invalidateQueries({ queryKey: queryKeys.entitlements }),
  ]);
}
