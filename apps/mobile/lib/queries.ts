import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { CalendarQuery, ContactListQuery } from "@lluvia/contracts";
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
