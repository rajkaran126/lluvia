import { useQuery, type QueryClient } from "@tanstack/react-query";
import type {
  CalendarQuery, ContactListQuery, EntryListQuery, GreetingListQuery, JobListQuery, MemoryListQuery,
} from "@lluvia/contracts";
import { api } from "@/lib/api";

export const keys = {
  intelligence: ["intelligence"] as const,
  intelligenceStatus: ["intelligence", "status"] as const,
  memories: (q: MemoryListQuery) => ["intelligence", "memories", q] as const,
  memorySearch: (q: string) => ["intelligence", "memory-search", q] as const,
  muse: ["muse"] as const,
  museConversations: ["muse", "conversations"] as const,
  museConversation: (id: string) => ["muse", "conversation", id] as const,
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
  wishes: ["wishes"] as const,
  greetings: (q: GreetingListQuery) => ["wishes", "greetings", q] as const,
  greeting: (id: string) => ["wishes", "greeting", id] as const,
  greetingVersions: (id: string) => ["wishes", "versions", id] as const,
  aiStatus: ["wishes", "ai"] as const,
  templates: (kind?: string) => ["wishes", "templates", kind ?? "all"] as const,
  cards: (greetingId?: string) => ["wishes", "cards", greetingId ?? "all"] as const,
  card: (id: string) => ["wishes", "card", id] as const,
  flow: ["flow"] as const,
  jobs: (q: JobListQuery) => ["flow", "jobs", q] as const,
  deliveries: ["flow", "deliveries"] as const,
  channels: ["flow", "channels"] as const,
  consents: ["flow", "consents"] as const,
  notifications: ["notifications"] as const,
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

export const useGreetings = (q: GreetingListQuery) =>
  useQuery({ queryKey: keys.greetings(q), queryFn: () => api.greetings.list(q), placeholderData: (prev) => prev });
export const useGreeting = (id: string | undefined) =>
  useQuery({ queryKey: keys.greeting(id ?? ""), queryFn: () => api.greetings.get(id!), enabled: Boolean(id) });
export const useGreetingVersions = (id: string | undefined, enabled: boolean) =>
  useQuery({ queryKey: keys.greetingVersions(id ?? ""), queryFn: () => api.greetings.versions(id!), enabled: Boolean(id) && enabled });
export const useAIStatus = () => useQuery({ queryKey: keys.aiStatus, queryFn: api.greetings.ai });
export const useTemplates = (kind?: "greeting" | "card") =>
  useQuery({ queryKey: keys.templates(kind), queryFn: () => api.templates.list(kind) });
export const useCards = (greetingId?: string) =>
  useQuery({ queryKey: keys.cards(greetingId), queryFn: () => api.cards.list(greetingId) });
export const useCard = (id: string | undefined) =>
  useQuery({ queryKey: keys.card(id ?? ""), queryFn: () => api.cards.get(id!), enabled: Boolean(id), staleTime: Infinity });
export const useJobs = (q: JobListQuery = {}) =>
  useQuery({ queryKey: keys.jobs(q), queryFn: () => api.flow.jobs(q) });
export const useDeliveries = () => useQuery({ queryKey: keys.deliveries, queryFn: () => api.flow.deliveries(50) });
export const useChannels = () => useQuery({ queryKey: keys.channels, queryFn: api.flow.channels });
export const useConsents = () => useQuery({ queryKey: keys.consents, queryFn: api.flow.consents });
export const useNotifications = () =>
  useQuery({ queryKey: keys.notifications, queryFn: () => api.notifications.list(false, 50), refetchInterval: 60_000 });

export function invalidateWishes(qc: QueryClient) {
  return Promise.all([qc.invalidateQueries({ queryKey: keys.wishes }), qc.invalidateQueries({ queryKey: keys.entitlements })]);
}

export function invalidateFlow(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.flow }),
    qc.invalidateQueries({ queryKey: keys.wishes }),
    qc.invalidateQueries({ queryKey: keys.dashboard }),
    qc.invalidateQueries({ queryKey: keys.notifications }),
  ]);
}

export const useIntelligenceStatus = () =>
  useQuery({ queryKey: keys.intelligenceStatus, queryFn: api.intelligence.status });
export const useMemories = (q: MemoryListQuery) =>
  useQuery({ queryKey: keys.memories(q), queryFn: () => api.memories.list(q), placeholderData: (prev) => prev });
export const useMemorySearch = (q: string) =>
  useQuery({ queryKey: keys.memorySearch(q), queryFn: () => api.memories.search(q), enabled: q.trim().length > 0,
    placeholderData: (prev) => prev });
export const useMuseConversations = (enabled: boolean) =>
  useQuery({ queryKey: keys.museConversations, queryFn: api.muse.conversations, enabled });
export const useMuseConversation = (id: string | null) =>
  useQuery({ queryKey: keys.museConversation(id ?? ""), queryFn: () => api.muse.conversation(id!), enabled: Boolean(id) });

/** Memories, reflections or AI usage changed. */
export function invalidateIntelligence(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: keys.intelligence });
}
