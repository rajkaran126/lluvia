"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import type {
  CalendarQuery, ContactListQuery, EntryListQuery, GreetingListQuery, JobListQuery, MemoryListQuery,
} from "@lluvia/contracts";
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
  job: (id: string) => ["flow", "job", id] as const,
  deliveries: ["flow", "deliveries"] as const,
  channels: ["flow", "channels"] as const,
  consents: ["flow", "consents"] as const,
  notifications: ["notifications"] as const,
  intelligence: ["intelligence"] as const,
  intelligenceStatus: ["intelligence", "status"] as const,
  suggestions: ["intelligence", "suggestions"] as const,
  writingStyle: ["intelligence", "writing-style"] as const,
  memories: (q: MemoryListQuery) => ["intelligence", "memories", q] as const,
  memorySearch: (q: string, contactId?: string) => ["intelligence", "memory-search", q, contactId ?? ""] as const,
  reflections: ["intelligence", "reflections"] as const,
  celebrations: ["celebrations"] as const,
  momentsStatus: ["celebrations", "moments-status"] as const,
  momentTemplates: ["celebrations", "moment-templates"] as const,
  moments: (contactId?: string) => ["celebrations", "moments", contactId ?? ""] as const,
  moment: (id: string) => ["celebrations", "moment", id] as const,
  contributions: (id: string) => ["celebrations", "contributions", id] as const,
  momentStats: (id: string) => ["celebrations", "moment-stats", id] as const,
  voiceStatus: ["celebrations", "voice-status"] as const,
  voiceClips: (kind?: string) => ["celebrations", "voice", kind ?? ""] as const,
  giftStatus: ["celebrations", "gift-status"] as const,
  gifts: (contactId?: string) => ["celebrations", "gifts", contactId ?? ""] as const,
  giftIdeas: (status?: string, contactId?: string) => ["celebrations", "gift-ideas", status ?? "", contactId ?? ""] as const,
  advanced: ["advanced"] as const,
  capsules: ["advanced", "capsules"] as const,
  capsule: (id: string) => ["advanced", "capsule", id] as const,
  rituals: (contactId?: string) => ["advanced", "rituals", contactId ?? ""] as const,
  replays: ["advanced", "replays"] as const,
  replay: (year: number) => ["advanced", "replay", year] as const,
  books: ["advanced", "books"] as const,
  book: (id: string) => ["advanced", "book", id] as const,
  slideshows: ["advanced", "slideshows"] as const,
  muse: ["muse"] as const,
  museConversations: ["muse", "conversations"] as const,
  museConversation: (id: string) => ["muse", "conversation", id] as const,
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

export const useGreetings = (q: GreetingListQuery) =>
  useQuery({ queryKey: queryKeys.greetings(q), queryFn: () => api.greetings.list(q), placeholderData: (prev) => prev });
export const useGreeting = (id: string | null) =>
  useQuery({ queryKey: queryKeys.greeting(id ?? ""), queryFn: () => api.greetings.get(id!), enabled: Boolean(id),
    retry: (n, err) => (err as { status?: number }).status !== 404 && n < 1 });
export const useGreetingVersions = (id: string | null, enabled = true) =>
  useQuery({ queryKey: queryKeys.greetingVersions(id ?? ""), queryFn: () => api.greetings.versions(id!),
    enabled: Boolean(id) && enabled });
export const useAIStatus = () => useQuery({ queryKey: queryKeys.aiStatus, queryFn: api.greetings.ai });
export const useTemplates = (kind?: "greeting" | "card") =>
  useQuery({ queryKey: queryKeys.templates(kind), queryFn: () => api.templates.list(kind) });
export const useCards = (greetingId?: string) =>
  useQuery({ queryKey: queryKeys.cards(greetingId), queryFn: () => api.cards.list(greetingId) });
export const useCard = (id: string | null) =>
  useQuery({ queryKey: queryKeys.card(id ?? ""), queryFn: () => api.cards.get(id!), enabled: Boolean(id),
    staleTime: Infinity, retry: (n, err) => (err as { status?: number }).status !== 404 && n < 1 });

export const useJobs = (q: JobListQuery = {}) =>
  useQuery({ queryKey: queryKeys.jobs(q), queryFn: () => api.flow.jobs(q), placeholderData: (prev) => prev });
export const useJob = (id: string | null) =>
  useQuery({ queryKey: queryKeys.job(id ?? ""), queryFn: () => api.flow.job(id!), enabled: Boolean(id) });
export const useDeliveries = () => useQuery({ queryKey: queryKeys.deliveries, queryFn: () => api.flow.deliveries(50) });
export const useChannels = () => useQuery({ queryKey: queryKeys.channels, queryFn: api.flow.channels });
export const useConsents = () => useQuery({ queryKey: queryKeys.consents, queryFn: api.flow.consents });
export const useNotifications = (enabled = true) =>
  useQuery({ queryKey: queryKeys.notifications, queryFn: () => api.notifications.list(false, 50), enabled,
    refetchInterval: enabled ? 60_000 : false, refetchOnWindowFocus: true });

export const useIntelligenceStatus = () =>
  useQuery({ queryKey: queryKeys.intelligenceStatus, queryFn: api.intelligence.status });
export const useSuggestions = () =>
  useQuery({ queryKey: queryKeys.suggestions, queryFn: () => api.intelligence.suggestions(30) });
export const useWritingStyle = () => useQuery({ queryKey: queryKeys.writingStyle, queryFn: api.intelligence.writingStyle });
export const useMemories = (q: MemoryListQuery, enabled = true) =>
  useQuery({ queryKey: queryKeys.memories(q), queryFn: () => api.memories.list(q), placeholderData: (prev) => prev, enabled });
export const useMemorySearch = (q: string, contactId?: string) =>
  useQuery({ queryKey: queryKeys.memorySearch(q, contactId), queryFn: () => api.memories.search(q, contactId),
    enabled: q.trim().length > 0, placeholderData: (prev) => prev });
export const useReflections = (enabled = true) =>
  useQuery({ queryKey: queryKeys.reflections, queryFn: api.journalAI.reflections, enabled });
export const useMuseConversations = (enabled = true) =>
  useQuery({ queryKey: queryKeys.museConversations, queryFn: api.muse.conversations, enabled });
export const useMuseConversation = (id: string | null) =>
  useQuery({ queryKey: queryKeys.museConversation(id ?? ""), queryFn: () => api.muse.conversation(id!),
    enabled: Boolean(id) });

/** Memories, reflections, style or AI usage changed. */
export function invalidateIntelligence(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: queryKeys.intelligence });
}

/** Greetings, cards or templates changed. */
export function invalidateWishes(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.wishes }),
    qc.invalidateQueries({ queryKey: queryKeys.entitlements }),
  ]);
}

/** Schedules changed: refresh Flow, greetings (scheduled counts) and the overview. */
export function invalidateFlow(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.flow }),
    qc.invalidateQueries({ queryKey: queryKeys.wishes }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard }),
    qc.invalidateQueries({ queryKey: queryKeys.notifications }),
  ]);
}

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

// --- Phase 6: Moments, voice greetings, gifts ---------------------------------------------------
export const useMomentsStatus = () => useQuery({ queryKey: queryKeys.momentsStatus, queryFn: api.moments.status });
export const useMomentTemplates = () => useQuery({ queryKey: queryKeys.momentTemplates, queryFn: api.moments.templates });
export const useMoments = (contactId?: string) =>
  useQuery({ queryKey: queryKeys.moments(contactId), queryFn: () => api.moments.list(contactId) });
export const useMoment = (id: string | undefined) =>
  useQuery({ queryKey: queryKeys.moment(id ?? ""), queryFn: () => api.moments.get(id!), enabled: Boolean(id) });
export const useContributions = (id: string | undefined) =>
  useQuery({ queryKey: queryKeys.contributions(id ?? ""), queryFn: () => api.moments.contributions(id!), enabled: Boolean(id) });
export const useMomentStats = (id: string | undefined, enabled = true) =>
  useQuery({ queryKey: queryKeys.momentStats(id ?? ""), queryFn: () => api.moments.stats(id!), enabled: Boolean(id) && enabled });
export const useVoiceStatus = () => useQuery({ queryKey: queryKeys.voiceStatus, queryFn: api.voice.status });
export const useVoiceClips = (kind?: "voice" | "music", enabled = true) =>
  useQuery({ queryKey: queryKeys.voiceClips(kind), queryFn: () => api.voice.list(kind), enabled });
export const useGiftStatus = () => useQuery({ queryKey: queryKeys.giftStatus, queryFn: api.gifts.status });
export const useGifts = (contactId?: string) =>
  useQuery({ queryKey: queryKeys.gifts(contactId), queryFn: () => api.gifts.list(contactId) });
export const useGiftIdeas = (status?: "idea" | "given", contactId?: string) =>
  useQuery({ queryKey: queryKeys.giftIdeas(status, contactId), queryFn: () => api.gifts.ideas({ status, contact_id: contactId }) });

/** Pages, recordings, gifts or ideas changed (also refreshes plan meters). */
export function invalidateCelebrations(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.celebrations }),
    qc.invalidateQueries({ queryKey: queryKeys.entitlements }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard }),
  ]);
}

// --- Phase 8 ------------------------------------------------------------------------------------
export const useCapsules = () => useQuery({ queryKey: queryKeys.capsules, queryFn: api.capsules.list });
export const useCapsule = (id: string | undefined) =>
  useQuery({ queryKey: queryKeys.capsule(id ?? ""), queryFn: () => api.capsules.get(id!), enabled: Boolean(id) });
export const useRituals = (contactId?: string) =>
  useQuery({ queryKey: queryKeys.rituals(contactId), queryFn: () => api.rituals.list(contactId) });
export const useReplays = () => useQuery({ queryKey: queryKeys.replays, queryFn: api.replay.list });
export const useBooks = () => useQuery({ queryKey: queryKeys.books, queryFn: api.books.list });
export const useSlideshows = () => useQuery({ queryKey: queryKeys.slideshows, queryFn: api.slideshows.list,
  refetchInterval: (q) => (q.state.data?.some((j) => j.status === "queued" || j.status === "rendering") ? 5000 : false) });

export function invalidateAdvanced(qc: QueryClient) {
  return Promise.all([qc.invalidateQueries({ queryKey: queryKeys.advanced }), qc.invalidateQueries({ queryKey: queryKeys.entitlements })]);
}
