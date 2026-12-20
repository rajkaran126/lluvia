import type {
  BookIn,
  BookRender,
  BookUpdate,
  CapsuleIn,
  CapsuleItemIn,
  CapsuleUpdate,
  LifeReplay,
  MemoryBook,
  PublicCapsule,
  PublicTogether,
  RecapStory,
  RelationshipRecap,
  ReplayCandidates,
  ReplayNarrative,
  ReplaySummary,
  Ritual,
  RitualIn,
  Slideshow,
  SlideshowStatus,
  TimeCapsule,
  TogetherInvite,
  BillingPayment,
  BillingReceipt,
  BillingStatus,
  CheckoutOut,
  Contribution,
  UsageMeter,
  DigitalGift,
  DigitalGiftIn,
  DigitalGiftUpdate,
  GiftIdea,
  GiftIdeaIn,
  GiftIdeaUpdate,
  GiftRecommendIn,
  GiftRecommendOut,
  GiftStatus,
  GiftSuggestion,
  Moment,
  MomentAsset,
  MomentCreate,
  MomentEventKind,
  MomentStats,
  MomentsStatus,
  MomentSummary,
  MomentTemplate,
  MomentUpdate,
  PriceBand,
  PublicContributionIn,
  PublicGift,
  PublicMoment,
  VoiceClip,
  VoiceStatus,
  VoiceTTSIn,
  ApiErrorBody,
  Attachment,
  BulkActionName,
  CalendarQuery,
  CalendarRange,
  ContactCreate,
  ContactDetail,
  ContactGroup,
  ContactList,
  ContactListQuery,
  ContactUpdate,
  DashboardSummary,
  Device,
  DeviceRegistration,
  DuplicateSuggestion,
  Entitlements,
  Entry,
  EntryCreate,
  EntryListQuery,
  EntryPage,
  EntryUpdate,
  HealthStatus,
  ImportBatch,
  ImportCandidate,
  ImportCommitItem,
  ImportPreview,
  ImportSource,
  ImportSummary,
  JournalCalendar,
  JournalCategory,
  JournalNotebook,
  MergeRequest,
  MoodCreate,
  MoodOverview,
  MoodRecord,
  MoodUpdate,
  Occasion,
  OccasionCreate,
  OccasionUpdate,
  OnThisDay,
  ParsedFile,
  Profile,
  ProfileUpdate,
  TagCount,
  UserPreferences,
  VaultKeyMaterial,
  VaultRewrap,
  VaultStatus,
  AIStatus,
  AppNotification,
  Card,
  CardAsset,
  CardCreate,
  CardSummary,
  CardUpdate,
  Channels,
  Consent,
  ConsentCreate,
  ConsentLink,
  Delivery,
  GenerateOut,
  GenerateRequest,
  Greeting,
  GreetingCreate,
  GreetingListQuery,
  GreetingPage,
  GreetingUpdate,
  GreetingVersion,
  JobCreate,
  JobListQuery,
  JobUpdate,
  NotificationPage,
  PublicConsent,
  ScheduledJob,
  ScheduledJobDetail,
  Template,
  TemplateCreate,
  TransformOut,
  TransformRequest,
  Unsubscribe,
  IntelligenceStatus,
  JournalAssist,
  JournalAssistRequest,
  JournalSearch,
  Memory,
  MemoryCreate,
  MemoryListQuery,
  MemoryPage,
  MemoryProposal,
  MemoryProposalRequest,
  MemorySearch,
  MemoryUpdate,
  MuseAction,
  MuseConversation,
  MuseConversationDetail,
  MuseTurn,
  Reflection,
  ReflectionCreate,
  Starters,
  Suggestion,
  WritingStyle,
  StyleExample,
  AdminAuditRow, AdminFlag, AdminJobs, AdminOverview, AdminProviders, AdminReport, AdminSubscription, AdminTemplates,
  AdminUserDetail, AdminUserRow, ReportIn, StaffRoleName,
} from "@lluvia/contracts";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** True for a 409 caused by editing a stale copy; `details.current` holds the latest server copy. */
export function isVersionConflict(err: unknown): err is ApiError & { details: { current: unknown } } {
  return err instanceof ApiError && err.code === "version_conflict";
}

/** A fresh key per user action; reuse the same key when retrying that action. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current access token, or null when signed out. */
  getAccessToken: () => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
}

type Query = Record<string, string | number | boolean | null | undefined>;

function queryString(q?: Query): string {
  if (!q) return "";
  const params = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return params.length ? `?${params.join("&")}` : "";
}

export function createApiClient({ baseUrl, getAccessToken, fetchImpl }: ApiClientOptions) {
  const doFetch = fetchImpl ?? fetch;
  const root = baseUrl.replace(/\/+$/, "");

  async function send(method: string, path: string, body?: unknown, idempotencyKey?: string,
                      accept = "application/json", extra?: Record<string, string>): Promise<Response> {
    const token = await getAccessToken();
    const headers: Record<string, string> = { Accept: accept, ...extra };
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    let res: Response;
    try {
      res = await doFetch(`${root}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      });
    } catch (err) {
      throw new ApiError(0, "network_unavailable", "Could not reach LLUVIA. Check your connection.", err);
    }
    if (!res.ok) {
      const text = await res.text();
      let errBody: ApiErrorBody | undefined;
      try {
        errBody = text ? (JSON.parse(text) as ApiErrorBody) : undefined;
      } catch {
        errBody = undefined;
      }
      throw new ApiError(
        res.status,
        errBody?.error?.code ?? "http_error",
        errBody?.error?.message ?? `Request failed with status ${res.status}`,
        errBody?.error?.details,
      );
    }
    return res;
  }

  async function request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string,
                            extra?: Record<string, string>): Promise<T> {
    const res = await send(method, path, body, idempotencyKey, "application/json", extra);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const id = (value: string) => encodeURIComponent(value);

  return {
    health: () => request<HealthStatus>("GET", "/health"),
    me: {
      get: () => request<Profile>("GET", "/me"),
      update: (patch: ProfileUpdate) => request<Profile>("PATCH", "/me", patch),
      /** Irreversible. The caller must have collected explicit confirmation from the user. */
      deleteAccount: () => request<void>("DELETE", "/me", { confirm: "DELETE MY ACCOUNT" }),
      preferences: () => request<UserPreferences>("GET", "/me/preferences"),
      updatePreferences: (patch: Partial<UserPreferences>) =>
        request<UserPreferences>("PATCH", "/me/preferences", patch),
      entitlements: () => request<Entitlements>("GET", "/me/entitlements"),
      /** Zip of everything LLUVIA stores about the account. */
      exportData: async () => (await send("GET", "/me/export", undefined, undefined, "application/zip")).blob(),
    },
    dashboard: {
      summary: () => request<DashboardSummary>("GET", "/dashboard/summary"),
    },
    devices: {
      list: () => request<Device[]>("GET", "/devices"),
      register: (device: DeviceRegistration) => request<Device>("POST", "/devices", device),
      revoke: (deviceId: string) => request<void>("DELETE", `/devices/${id(deviceId)}`),
    },
    contacts: {
      list: (query: ContactListQuery = {}) =>
        request<ContactList>("GET", `/contacts${queryString(query as Query)}`),
      get: (contactId: string) => request<ContactDetail>("GET", `/contacts/${id(contactId)}`),
      create: (body: ContactCreate, idempotencyKey?: string) =>
        request<ContactDetail>("POST", "/contacts", body, idempotencyKey),
      update: (contactId: string, patch: ContactUpdate) =>
        request<ContactDetail>("PATCH", `/contacts/${id(contactId)}`, patch),
      remove: (contactId: string) => request<void>("DELETE", `/contacts/${id(contactId)}`),
      bulk: (action: BulkActionName, contactIds: string[], groupId?: string) =>
        request<{ affected: number }>("POST", "/contacts/bulk",
          { action, contact_ids: contactIds, ...(groupId ? { group_id: groupId } : {}) }),
      duplicates: () => request<DuplicateSuggestion[]>("GET", "/contacts/duplicates"),
      dismissDuplicate: (a: string, b: string) =>
        request<void>("POST", "/contacts/duplicates/dismiss", { contact_ids: [a, b] }),
      merge: (body: MergeRequest, idempotencyKey?: string) =>
        request<ContactDetail>("POST", "/contacts/merge", body, idempotencyKey),
    },
    imports: {
      /** `form` must contain a `file` field (a File on web; {uri, name, type} on React Native). */
      parse: (form: FormData) => request<ParsedFile>("POST", "/contacts/imports/parse", form),
      preview: (source: ImportSource, candidates: ImportCandidate[]) =>
        request<ImportPreview>("POST", "/contacts/imports/preview", { source, candidates }),
      commit: (source: ImportSource, items: ImportCommitItem[], idempotencyKey: string) =>
        request<ImportSummary>("POST", "/contacts/imports/commit", { source, items }, idempotencyKey),
      history: () => request<ImportBatch[]>("GET", "/contacts/imports"),
    },
    groups: {
      list: () => request<ContactGroup[]>("GET", "/groups"),
      create: (name: string) => request<ContactGroup>("POST", "/groups", { name }),
      rename: (groupId: string, name: string, version: number) =>
        request<ContactGroup>("PATCH", `/groups/${id(groupId)}`, { name, version }),
      remove: (groupId: string) => request<void>("DELETE", `/groups/${id(groupId)}`),
      addMembers: (groupId: string, contactIds: string[]) =>
        request<ContactGroup>("POST", `/groups/${id(groupId)}/members`, { contact_ids: contactIds }),
      removeMember: (groupId: string, contactId: string) =>
        request<void>("DELETE", `/groups/${id(groupId)}/members/${id(contactId)}`),
    },
    occasions: {
      list: (contactId?: string) => request<Occasion[]>("GET", `/occasions${queryString({ contact_id: contactId })}`),
      create: (body: OccasionCreate) => request<Occasion>("POST", "/occasions", body),
      update: (occasionId: string, patch: OccasionUpdate) =>
        request<Occasion>("PATCH", `/occasions/${id(occasionId)}`, patch),
      remove: (occasionId: string) => request<void>("DELETE", `/occasions/${id(occasionId)}`),
    },
    calendar: {
      range: (query: CalendarQuery = {}) => request<CalendarRange>("GET", `/calendar${queryString(query as Query)}`),
      /** iCalendar text of all active occasions (titles and dates only). */
      exportIcs: async () => (await send("GET", "/calendar/export.ics", undefined, undefined, "text/calendar")).text(),
    },
    journal: {
      notebooks: () => request<JournalNotebook[]>("GET", "/journal/journals"),
      createNotebook: (name: string, colour?: string | null) =>
        request<JournalNotebook>("POST", "/journal/journals", { name, colour: colour ?? null }),
      updateNotebook: (journalId: string, patch: { version: number; name?: string; colour?: string | null; sort_order?: number }) =>
        request<JournalNotebook>("PATCH", `/journal/journals/${id(journalId)}`, patch),
      removeNotebook: (journalId: string) => request<void>("DELETE", `/journal/journals/${id(journalId)}`),
      categories: () => request<JournalCategory[]>("GET", "/journal/categories"),
      createCategory: (name: string) => request<JournalCategory>("POST", "/journal/categories", { name }),
      renameCategory: (categoryId: string, name: string, version: number) =>
        request<JournalCategory>("PATCH", `/journal/categories/${id(categoryId)}`, { name, version }),
      removeCategory: (categoryId: string) => request<void>("DELETE", `/journal/categories/${id(categoryId)}`),
      entries: (query: EntryListQuery = {}) =>
        request<EntryPage>("GET", `/journal/entries${queryString(query as Query)}`),
      entry: (entryId: string) => request<Entry>("GET", `/journal/entries/${id(entryId)}`),
      /** Safe to retry with the same body.id: returns the stored entry instead of a duplicate. */
      create: (body: EntryCreate) => request<Entry>("POST", "/journal/entries", body),
      update: (entryId: string, patch: EntryUpdate) => request<Entry>("PATCH", `/journal/entries/${id(entryId)}`, patch),
      /** Memories saved from this entry are kept (marked "source deleted") unless `derivedMemories` is "delete". */
      remove: (entryId: string, derivedMemories: "keep" | "delete" = "keep") =>
        request<void>("DELETE", `/journal/entries/${id(entryId)}${queryString({ derived_memories: derivedMemories })}`),
      calendar: (start: string, end: string) =>
        request<JournalCalendar>("GET", `/journal/calendar${queryString({ start, end })}`),
      tags: () => request<TagCount[]>("GET", "/journal/tags"),
      onThisDay: (date?: string) => request<OnThisDay>("GET", `/journal/on-this-day${queryString({ date })}`),
      /** `form`: file, kind ("photo"|"audio"), optional id, duration_ms, encrypted, encryption_nonce, mime_type. */
      upload: (entryId: string, form: FormData) =>
        request<Attachment>("POST", `/journal/entries/${id(entryId)}/attachments`, form),
      attachment: (attachmentId: string) => request<Attachment>("GET", `/journal/attachments/${id(attachmentId)}`),
      updateAttachment: (attachmentId: string, patch: { transcript?: string | null; sort_order?: number }) =>
        request<Attachment>("PATCH", `/journal/attachments/${id(attachmentId)}`, patch),
      removeAttachment: (attachmentId: string) => request<void>("DELETE", `/journal/attachments/${id(attachmentId)}`),
      /** Zip of selected (or all) entries. Vault entries stay encrypted inside it. */
      exportZip: async (entryIds?: string[], media = true) =>
        (await send("GET", `/journal/export${queryString({ ids: entryIds?.join(","), media })}`, undefined, undefined,
          "application/zip")).blob(),
    },
    moods: {
      list: (start: string, end: string) => request<MoodRecord[]>("GET", `/journal/moods${queryString({ start, end })}`),
      record: (body: MoodCreate) => request<MoodRecord>("POST", "/journal/moods", body),
      update: (moodId: string, patch: MoodUpdate) => request<MoodRecord>("PATCH", `/journal/moods/${id(moodId)}`, patch),
      remove: (moodId: string) => request<void>("DELETE", `/journal/moods/${id(moodId)}`),
      overview: (start: string, end: string) =>
        request<MoodOverview>("GET", `/journal/moods/overview${queryString({ start, end })}`),
    },
    vault: {
      status: () => request<VaultStatus>("GET", "/journal/vault"),
      setUp: (material: VaultKeyMaterial) => request<VaultStatus>("POST", "/journal/vault", material),
      rewrap: (body: VaultRewrap) => request<VaultStatus>("PUT", "/journal/vault", body),
      /** Irreversible: erases every Vault entry. Only for someone who has lost both passphrase and recovery code. */
      reset: () => request<void>("POST", "/journal/vault/reset", { confirm: "ERASE MY VAULT" }),
    },
    greetings: {
      ai: () => request<AIStatus>("GET", "/wishes/ai"),
      list: (query: GreetingListQuery = {}) =>
        request<GreetingPage>("GET", `/greetings${queryString(query as Query)}`),
      get: (greetingId: string) => request<Greeting>("GET", `/greetings/${id(greetingId)}`),
      create: (body: GreetingCreate) => request<Greeting>("POST", "/greetings", body),
      update: (greetingId: string, patch: GreetingUpdate) =>
        request<Greeting>("PATCH", `/greetings/${id(greetingId)}`, patch),
      remove: (greetingId: string) => request<void>("DELETE", `/greetings/${id(greetingId)}`),
      versions: (greetingId: string) => request<GreetingVersion[]>("GET", `/greetings/${id(greetingId)}/versions`),
      restore: (greetingId: string, versionId: string) =>
        request<Greeting>("POST", `/greetings/${id(greetingId)}/versions/${id(versionId)}/restore`),
      /** Counts against the monthly AI allowance (refunded if the provider fails). Reuse the key on retry. */
      generate: (body: GenerateRequest, idempotencyKey: string) =>
        request<GenerateOut>("POST", "/greetings/generate", body, idempotencyKey),
      transform: (greetingId: string, body: TransformRequest) =>
        request<TransformOut>("POST", `/greetings/${id(greetingId)}/transform`, body),
    },
    templates: {
      list: (kind?: "greeting" | "card", occasion?: string) =>
        request<Template[]>("GET", `/templates${queryString({ kind, occasion })}`),
      save: (body: TemplateCreate) => request<Template>("POST", "/templates", body),
      remove: (templateId: string) => request<void>("DELETE", `/templates/${id(templateId)}`),
    },
    cards: {
      list: (greetingId?: string) => request<CardSummary[]>("GET", `/cards${queryString({ greeting_id: greetingId })}`),
      get: (cardId: string) => request<Card>("GET", `/cards/${id(cardId)}`),
      create: (body: CardCreate) => request<Card>("POST", "/cards", body),
      update: (cardId: string, patch: CardUpdate) => request<Card>("PATCH", `/cards/${id(cardId)}`, patch),
      remove: (cardId: string) => request<void>("DELETE", `/cards/${id(cardId)}`),
      /** `form` must contain a `file` field (JPEG, PNG or WebP). Metadata is stripped on the server. */
      uploadImage: (form: FormData) => request<CardAsset>("POST", "/cards/assets", form),
      image: (assetId: string) => request<CardAsset>("GET", `/cards/assets/${id(assetId)}`),
    },
    flow: {
      channels: () => request<Channels>("GET", "/flow/channels"),
      jobs: (query: JobListQuery = {}) => request<ScheduledJob[]>("GET", `/flow/jobs${queryString(query as Query)}`),
      job: (jobId: string) => request<ScheduledJobDetail>("GET", `/flow/jobs/${id(jobId)}`),
      create: (body: JobCreate, idempotencyKey: string) =>
        request<ScheduledJob>("POST", "/flow/jobs", body, idempotencyKey),
      update: (jobId: string, patch: JobUpdate) => request<ScheduledJob>("PATCH", `/flow/jobs/${id(jobId)}`, patch),
      approve: (jobId: string) => request<ScheduledJob>("POST", `/flow/jobs/${id(jobId)}/approve`),
      cancel: (jobId: string) => request<ScheduledJob>("POST", `/flow/jobs/${id(jobId)}/cancel`),
      remove: (jobId: string) => request<void>("DELETE", `/flow/jobs/${id(jobId)}`),
      deliveries: (limit?: number) => request<Delivery[]>("GET", `/flow/deliveries${queryString({ limit })}`),
      consents: () => request<Consent[]>("GET", "/flow/consents"),
      /** Returns a link for the user to forward themselves; LLUVIA never messages the recipient to ask. */
      requestConsent: (body: ConsentCreate) => request<ConsentLink>("POST", "/flow/consents", body),
      withdrawConsent: (consentId: string) => request<void>("DELETE", `/flow/consents/${id(consentId)}`),
    },
    notifications: {
      list: (unreadOnly = false, limit?: number) =>
        request<NotificationPage>("GET", `/notifications${queryString({ unread_only: unreadOnly || undefined, limit })}`),
      read: (notificationId: string) =>
        request<AppNotification>("POST", `/notifications/${id(notificationId)}/read`),
      readAll: () => request<void>("POST", "/notifications/read-all"),
      remove: (notificationId: string) => request<void>("DELETE", `/notifications/${id(notificationId)}`),
      setPushToken: (deviceId: string, token: string) =>
        request<void>("PUT", `/devices/${id(deviceId)}/push-token`, { provider: "expo", token }),
      removePushToken: (deviceId: string) => request<void>("DELETE", `/devices/${id(deviceId)}/push-token`),
    },
    memories: {
      list: (query: MemoryListQuery = {}) => request<MemoryPage>("GET", `/memories${queryString(query as Query)}`),
      /** By meaning on Plus when an embedding service is available; otherwise by words (`mode` says which). */
      search: (q: string, contactId?: string) =>
        request<MemorySearch>("GET", `/memories/search${queryString({ q, contact_id: contactId })}`),
      get: (memoryId: string) => request<Memory>("GET", `/memories/${id(memoryId)}`),
      /** 409 `possible_duplicate` (details.existing) unless `allow_duplicate`. */
      create: (body: MemoryCreate) => request<Memory>("POST", "/memories", body),
      update: (memoryId: string, patch: MemoryUpdate) => request<Memory>("PATCH", `/memories/${id(memoryId)}`, patch),
      remove: (memoryId: string) => request<void>("DELETE", `/memories/${id(memoryId)}`),
      setAIAccess: (ids: string[], aiAllowed: boolean) =>
        request<{ updated: number }>("POST", "/memories/ai-access", { ids, ai_allowed: aiAllowed }),
      /** Suggests a memory from a diary excerpt. Nothing is saved until `create` with a consented source. */
      propose: (body: MemoryProposalRequest) => request<MemoryProposal>("POST", "/memories/proposals", body),
      derivedFrom: (entryId: string) =>
        request<{ entry_id: string; memories: number }>("GET", `/memories/derived/${id(entryId)}`),
    },
    intelligence: {
      status: () => request<IntelligenceStatus>("GET", "/intelligence/status"),
      suggestions: (days?: number) => request<Suggestion[]>("GET", `/intelligence/suggestions${queryString({ days })}`),
      /** Plus. Uses the AI assistance allowance. */
      starters: (contactId: string) => request<Starters>("POST", `/intelligence/contacts/${id(contactId)}/starters`),
      writingStyle: () => request<WritingStyle>("GET", "/me/writing-style"),
      setWritingStyle: (enabled: boolean, examples: StyleExample[]) =>
        request<WritingStyle>("PUT", "/me/writing-style", { enabled, examples }),
    },
    journalAI: {
      /** Plus + Journal AI on. Reads only entries marked "AI may read this entry". */
      assist: (body: JournalAssistRequest) => request<JournalAssist>("POST", "/journal/ai/assist", body),
      search: (q: string) => request<JournalSearch>("GET", `/journal/ai/search${queryString({ q })}`),
      reflections: () => request<Reflection[]>("GET", "/journal/ai/reflections"),
      saveReflection: (body: ReflectionCreate) => request<Reflection>("POST", "/journal/ai/reflections", body),
      removeReflection: (reflectionId: string) =>
        request<void>("DELETE", `/journal/ai/reflections/${id(reflectionId)}`),
    },
    muse: {
      conversations: () => request<MuseConversation[]>("GET", "/muse/conversations"),
      start: () => request<MuseConversation>("POST", "/muse/conversations"),
      conversation: (conversationId: string) =>
        request<MuseConversationDetail>("GET", `/muse/conversations/${id(conversationId)}`),
      remove: (conversationId: string) => request<void>("DELETE", `/muse/conversations/${id(conversationId)}`),
      send: (conversationId: string, text: string) =>
        request<MuseTurn>("POST", `/muse/conversations/${id(conversationId)}/messages`, { text }),
      actions: (status: MuseAction["status"] | "all" = "proposed") =>
        request<MuseAction[]>("GET", `/muse/actions${queryString({ status })}`),
      approve: (actionId: string) => request<MuseAction>("POST", `/muse/actions/${id(actionId)}/approve`),
      reject: (actionId: string) => request<MuseAction>("POST", `/muse/actions/${id(actionId)}/reject`),
    },
    moments: {
      status: () => request<MomentsStatus>("GET", "/moments/status"),
      templates: () => request<MomentTemplate[]>("GET", "/moments/templates"),
      list: (contactId?: string) => request<MomentSummary[]>("GET", `/moments${queryString({ contact_id: contactId })}`),
      get: (pageId: string) => request<Moment>("GET", `/moments/${id(pageId)}`),
      create: (body: MomentCreate) => request<Moment>("POST", "/moments", body),
      update: (pageId: string, patch: MomentUpdate) => request<Moment>("PATCH", `/moments/${id(pageId)}`, patch),
      /** `null` removes the password. Any change signs out everyone who unlocked the page. */
      setPassword: (pageId: string, password: string | null) =>
        request<Moment>("POST", `/moments/${id(pageId)}/password`, { password }),
      publish: (pageId: string) =>
        request<{ moment: Moment; usage: UsageMeter }>("POST", `/moments/${id(pageId)}/publish`),
      unpublish: (pageId: string) => request<Moment>("POST", `/moments/${id(pageId)}/unpublish`),
      /** Replaces the public link; the old one stops working. */
      revokeLink: (pageId: string) => request<Moment>("POST", `/moments/${id(pageId)}/revoke-link`),
      previewLink: (pageId: string) =>
        request<{ url: string; expires_at: string | null }>("POST", `/moments/${id(pageId)}/preview-link`),
      remove: (pageId: string) => request<void>("DELETE", `/moments/${id(pageId)}`),
      contributions: (pageId: string, kind?: "wall" | "rsvp") =>
        request<Contribution[]>("GET", `/moments/${id(pageId)}/contributions${queryString({ kind })}`),
      moderate: (contributionId: string, status: "approved" | "hidden") =>
        request<Contribution>("PATCH", `/moments/contributions/${id(contributionId)}`, { status }),
      removeContribution: (contributionId: string) =>
        request<void>("DELETE", `/moments/contributions/${id(contributionId)}`),
      stats: (pageId: string) => request<MomentStats>("GET", `/moments/${id(pageId)}/stats`),
      /** `form` must contain a `file` field. Photos are re-encoded on the server (location data removed). */
      uploadPhoto: (form: FormData) => request<MomentAsset>("POST", "/moments/photos", form),
      removePhoto: (assetId: string) => request<void>("DELETE", `/moments/photos/${id(assetId)}`),
      photos: () => request<MomentAsset[]>("GET", "/moments/photos"),
      invites: (pageId: string) => request<TogetherInvite[]>("GET", `/moments/${id(pageId)}/invites`),
      /** The returned `url` is shown once; LLUVIA keeps only a hash of it. */
      createInvite: (pageId: string, body: { label?: string; days_valid?: number; max_uses?: number }) =>
        request<TogetherInvite>("POST", `/moments/${id(pageId)}/invites`, body),
      revokeInvite: (pageId: string, inviteId: string) => request<void>("DELETE", `/moments/${id(pageId)}/invites/${id(inviteId)}`),
    },
    capsules: {
      list: () => request<TimeCapsule[]>("GET", "/capsules"),
      get: (capsuleId: string) => request<TimeCapsule>("GET", `/capsules/${id(capsuleId)}`),
      create: (body: CapsuleIn) => request<TimeCapsule>("POST", "/capsules", body),
      update: (capsuleId: string, patch: CapsuleUpdate) => request<TimeCapsule>("PATCH", `/capsules/${id(capsuleId)}`, patch),
      addItem: (capsuleId: string, body: CapsuleItemIn) => request<TimeCapsule>("POST", `/capsules/${id(capsuleId)}/items`, body),
      /** `form`: file (MP4/MOV/WebM, ≤ 50 MB, ≤ 2 min), title?, duration_ms?. */
      addVideo: (capsuleId: string, form: FormData) => request<TimeCapsule>("POST", `/capsules/${id(capsuleId)}/video`, form),
      removeItem: (capsuleId: string, itemId: string) => request<TimeCapsule>("DELETE", `/capsules/${id(capsuleId)}/items/${id(itemId)}`),
      /** After sealing nothing can be changed, and the contents stay hidden (even from you) until the opening time. */
      seal: (capsuleId: string) => request<TimeCapsule>("POST", `/capsules/${id(capsuleId)}/seal`),
      remove: (capsuleId: string) => request<void>("DELETE", `/capsules/${id(capsuleId)}`),
    },
    rituals: {
      list: (contactId?: string) => request<Ritual[]>("GET", `/rituals${queryString({ contact_id: contactId })}`),
      create: (body: RitualIn) => request<Ritual>("POST", "/rituals", body),
      update: (ritualId: string, patch: { version: number; title?: string; note?: string; active?: boolean }) =>
        request<Ritual>("PATCH", `/rituals/${id(ritualId)}`, patch),
      done: (ritualId: string, note = "", doneOn?: string) =>
        request<Ritual>("POST", `/rituals/${id(ritualId)}/done`, { note, done_on: doneOn ?? null }),
      remove: (ritualId: string) => request<void>("DELETE", `/rituals/${id(ritualId)}`),
    },
    replay: {
      list: () => request<ReplaySummary[]>("GET", "/replay"),
      candidates: (year: number) => request<ReplayCandidates>("GET", `/replay/${year}/candidates`),
      get: (year: number) => request<LifeReplay>("GET", `/replay/${year}`),
      save: (year: number, body: { title: string; intro?: string; entry_ids: string[]; memory_ids: string[]; version?: number }) =>
        request<LifeReplay>("PUT", `/replay/${year}`, body),
      remove: (year: number) => request<void>("DELETE", `/replay/${year}`),
      narrative: (year: number) => request<ReplayNarrative>("POST", `/replay/${year}/narrative`),
      toBook: (year: number) => request<MemoryBook>("POST", `/replay/${year}/book`),
      recap: (contactId: string, year?: number) => request<RelationshipRecap>("GET", `/contacts/${id(contactId)}/recap${queryString({ year })}`),
      recapStory: (contactId: string, year?: number) => request<RecapStory>("POST", `/contacts/${id(contactId)}/recap/story${queryString({ year })}`),
    },
    books: {
      list: () => request<MemoryBook[]>("GET", "/books"),
      get: (bookId: string) => request<MemoryBook>("GET", `/books/${id(bookId)}`),
      create: (body: BookIn) => request<MemoryBook>("POST", "/books", body),
      update: (bookId: string, patch: BookUpdate) => request<MemoryBook>("PATCH", `/books/${id(bookId)}`, patch),
      remove: (bookId: string) => request<void>("DELETE", `/books/${id(bookId)}`),
      render: (bookId: string) => request<BookRender>("GET", `/books/${id(bookId)}/render`),
    },
    slideshows: {
      status: () => request<SlideshowStatus>("GET", "/slideshows/status"),
      list: () => request<Slideshow[]>("GET", "/slideshows"),
      create: (body: { title?: string; asset_ids: string[]; seconds_per_photo?: number; clip_id?: string | null }) =>
        request<Slideshow>("POST", "/slideshows", body),
    },
    voice: {
      status: () => request<VoiceStatus>("GET", "/voice/status"),
      list: (kind?: "voice" | "music") => request<VoiceClip[]>("GET", `/voice${queryString({ kind })}`),
      get: (clipId: string) => request<VoiceClip>("GET", `/voice/${id(clipId)}`),
      tts: (body: VoiceTTSIn, idempotencyKey: string) => request<VoiceClip>("POST", "/voice/tts", body, idempotencyKey),
      /** `form`: file, title, kind (voice|music), source (upload|recording), duration_ms?, rights_confirmed?. */
      upload: (form: FormData) => request<VoiceClip>("POST", "/voice/upload", form),
      update: (clipId: string, patch: { version: number; title?: string; contact_id?: string | null; greeting_id?: string | null }) =>
        request<VoiceClip>("PATCH", `/voice/${id(clipId)}`, patch),
      remove: (clipId: string) => request<void>("DELETE", `/voice/${id(clipId)}`),
    },
    gifts: {
      status: () => request<GiftStatus>("GET", "/gifts/status"),
      list: (contactId?: string) => request<DigitalGift[]>("GET", `/gifts/digital${queryString({ contact_id: contactId })}`),
      get: (giftId: string) => request<DigitalGift>("GET", `/gifts/digital/${id(giftId)}`),
      create: (body: DigitalGiftIn) => request<DigitalGift>("POST", "/gifts/digital", body),
      update: (giftId: string, patch: DigitalGiftUpdate) =>
        request<DigitalGift>("PATCH", `/gifts/digital/${id(giftId)}`, patch),
      /** Makes the reveal link (you share it yourself) and records the gift in history. */
      share: (giftId: string) => request<DigitalGift>("POST", `/gifts/digital/${id(giftId)}/share`),
      unshare: (giftId: string) => request<DigitalGift>("POST", `/gifts/digital/${id(giftId)}/unshare`),
      remind: (giftId: string, day: string, at: string) =>
        request<{ job_id: string; next_run_at: string }>("POST", `/gifts/digital/${id(giftId)}/reminder`, { day, at }),
      remove: (giftId: string) => request<void>("DELETE", `/gifts/digital/${id(giftId)}`),
      ideas: (q: { status?: "idea" | "given"; contact_id?: string } = {}) =>
        request<GiftIdea[]>("GET", `/gifts/ideas${queryString(q as Query)}`),
      createIdea: (body: GiftIdeaIn) => request<GiftIdea>("POST", "/gifts/ideas", body),
      updateIdea: (ideaId: string, patch: GiftIdeaUpdate) => request<GiftIdea>("PATCH", `/gifts/ideas/${id(ideaId)}`, patch),
      removeIdea: (ideaId: string) => request<void>("DELETE", `/gifts/ideas/${id(ideaId)}`),
      suggestions: (q: { occasion?: string; budget?: PriceBand; contact_id?: string; use_interests?: boolean } = {}) =>
        request<{ items: GiftSuggestion[]; used_interests: string[] }>("GET", `/gifts/suggestions${queryString(q as Query)}`),
      recommend: (body: GiftRecommendIn) => request<GiftRecommendOut>("POST", "/gifts/recommendations", body),
    },
    billing: {
      status: () => request<BillingStatus>("GET", "/billing/status"),
      /** Starts a web checkout. Nothing is granted until the payment is verified on the server. */
      checkout: (interval: "month" | "year") => request<CheckoutOut>("POST", "/billing/checkout", { interval }),
      verifyRazorpay: (body: { checkout_id: string; razorpay_payment_id: string; razorpay_subscription_id: string;
        razorpay_signature: string }) => request<BillingStatus>("POST", "/billing/razorpay/verify", body),
      /** Development only (simulated, no money moves). */
      devComplete: (checkoutId: string, outcome: "success" | "failure" = "success") =>
        request<BillingStatus>("POST", "/billing/dev/complete", { checkout_id: checkoutId, outcome }),
      devEvent: (event: "renewal" | "renewal_failed" | "expire") => request<BillingStatus>("POST", "/billing/dev/event", { event }),
      cancel: () => request<BillingStatus>("POST", "/billing/cancel"),
      sync: () => request<BillingStatus>("POST", "/billing/sync"),
      verifyGooglePlay: (productId: string, purchaseToken: string) =>
        request<BillingStatus>("POST", "/billing/google-play/verify", { product_id: productId, purchase_token: purchaseToken }),
      verifyAppStore: (signedTransaction: string) =>
        request<BillingStatus>("POST", "/billing/app-store/verify", { signed_transaction: signedTransaction }),
      payments: () => request<BillingPayment[]>("GET", "/billing/payments"),
      receipt: (paymentId: string) => request<BillingReceipt>("GET", `/billing/payments/${id(paymentId)}/receipt`),
    },
    /** Signed-link pages for people who aren't LLUVIA users (no sign-in). */
    public: {
      moment: (slug: string, accessToken?: string | null) =>
        request<PublicMoment>("GET", `/public/s/${id(slug)}`, undefined, undefined,
          accessToken ? { "X-Moment-Access": accessToken } : undefined),
      momentMeta: (slug: string) => request<{ title: string; description: string }>("GET", `/public/s/${id(slug)}/meta`),
      unlockMoment: (slug: string, password: string) =>
        request<{ access_token: string }>("POST", `/public/s/${id(slug)}/unlock`, { password }),
      momentEvent: (slug: string, kind: MomentEventKind, accessToken?: string | null) =>
        request<void>("POST", `/public/s/${id(slug)}/events`, { kind }, undefined,
          accessToken ? { "X-Moment-Access": accessToken } : undefined),
      contribute: (slug: string, body: PublicContributionIn, accessToken?: string | null) =>
        request<{ status: "pending" | "received"; message: string }>("POST", `/public/s/${id(slug)}/contributions`, body,
          undefined, accessToken ? { "X-Moment-Access": accessToken } : undefined),
      momentPreview: (token: string) => request<PublicMoment>("GET", `/public/moments/preview${queryString({ t: token })}`),
      gift: (slug: string) => request<PublicGift>("GET", `/public/g/${id(slug)}`),
      capsule: (slug: string) => request<PublicCapsule>("GET", `/public/c/${id(slug)}`),
      together: (token: string) => request<PublicTogether>("GET", `/public/together/${id(token)}`),
      /** `form`: name, message?, file? (photo), website (honeypot, leave empty). */
      contributeTogether: (token: string, form: FormData) =>
        request<{ status: "pending"; message: string }>("POST", `/public/together/${id(token)}`, form),
      giftOpened: (slug: string) => request<void>("POST", `/public/g/${id(slug)}/opened`),
      unsubscribeInfo: (token: string) => request<Unsubscribe>("GET", `/public/unsubscribe${queryString({ t: token })}`),
      unsubscribe: (token: string) => request<Unsubscribe>("POST", "/public/unsubscribe", { token }),
      consent: (token: string) => request<PublicConsent>("GET", `/public/consents/${id(token)}`),
      decideConsent: (token: string, decision: "grant" | "decline" | "revoke") =>
        request<PublicConsent>("POST", `/public/consents/${id(token)}`, { decision }),
      /** Report a public link to LLUVIA's team. The owner isn't told who reported it. */
      report: (body: ReportIn) => request<{ ok: true; message?: string }>("POST", "/public/reports", body),
    },
    /** Staff only (404 for everyone else). Aggregates and account metadata — never diary or other content. */
    admin: {
      me: () => request<{ role: StaffRoleName }>("GET", "/admin/me"),
      overview: () => request<AdminOverview>("GET", "/admin/overview"),
      providers: () => request<AdminProviders>("GET", "/admin/providers"),
      jobs: () => request<AdminJobs>("GET", "/admin/jobs"),
      users: (q = "") => request<AdminUserRow[]>("GET", `/admin/users${queryString({ q: q || undefined })}`),
      user: (userId: string) => request<AdminUserDetail>("GET", `/admin/users/${id(userId)}`),
      grant: (userId: string, body: { key: string; int_value?: number | null; bool_value?: boolean | null;
                                       expires_at?: string | null; note?: string }) =>
        request<{ ok: true }>("PUT", `/admin/users/${id(userId)}/grants`, body),
      revokeGrant: (userId: string, key: string) => request<void>("DELETE", `/admin/users/${id(userId)}/grants/${id(key)}`),
      subscriptions: (status?: string) => request<AdminSubscription[]>("GET", `/admin/subscriptions${queryString({ status })}`),
      reports: (status: "open" | "actioned" | "dismissed" | "all" = "open") =>
        request<AdminReport[]>("GET", `/admin/reports${queryString({ status })}`),
      resolveReport: (reportId: string, action: "dismiss" | "takedown" | "restore", note = "") =>
        request<{ ok: true; status: string }>("POST", `/admin/reports/${id(reportId)}/resolve`, { action, note }),
      flags: () => request<AdminFlag[]>("GET", "/admin/feature-flags"),
      setFlag: (key: string, enabled: boolean) => request<{ key: string; enabled: boolean }>("PUT", `/admin/feature-flags/${id(key)}`, { enabled }),
      templates: () => request<AdminTemplates>("GET", "/admin/templates"),
      audit: (action?: string) => request<AdminAuditRow[]>("GET", `/admin/audit${queryString({ action })}`),
    },
  };
}

export type LluviaApiClient = ReturnType<typeof createApiClient>;
