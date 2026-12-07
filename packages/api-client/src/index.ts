import type {
  ApiErrorBody,
  DashboardSummary,
  Device,
  DeviceRegistration,
  Entitlements,
  HealthStatus,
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

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current access token, or null when signed out. */
  getAccessToken: () => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
}

export function createApiClient({ baseUrl, getAccessToken, fetchImpl }: ApiClientOptions) {
  const doFetch = fetchImpl ?? fetch;
  const root = baseUrl.replace(/\/+$/, "");

  async function request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const token = await getAccessToken();
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    let res: Response;
    try {
      res = await doFetch(`${root}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new ApiError(0, "network_unavailable", "Could not reach LLUVIA. Check your connection.", err);
    }

    if (res.status === 204) return undefined as T;

    const text = await res.text();
    const json = text ? JSON.parse(text) : undefined;

    if (!res.ok) {
      const errBody = json as ApiErrorBody | undefined;
      throw new ApiError(
        res.status,
        errBody?.error?.code ?? "http_error",
        errBody?.error?.message ?? `Request failed with status ${res.status}`,
        errBody?.error?.details,
      );
    }
    return json as T;
  }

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
      revoke: (id: string) => request<void>("DELETE", `/devices/${encodeURIComponent(id)}`),
    },
  };
}

export type LluviaApiClient = ReturnType<typeof createApiClient>;
