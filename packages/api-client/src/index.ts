import type {
  ApiErrorBody,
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
  HealthStatus,
  ImportBatch,
  ImportCandidate,
  ImportCommitItem,
  ImportPreview,
  ImportSource,
  ImportSummary,
  MergeRequest,
  Occasion,
  OccasionCreate,
  OccasionUpdate,
  ParsedFile,
  Profile,
  ProfileUpdate,
  UserPreferences,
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
                      accept = "application/json"): Promise<Response> {
    const token = await getAccessToken();
    const headers: Record<string, string> = { Accept: accept };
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

  async function request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const res = await send(method, path, body, idempotencyKey);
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
  };
}

export type LluviaApiClient = ReturnType<typeof createApiClient>;
