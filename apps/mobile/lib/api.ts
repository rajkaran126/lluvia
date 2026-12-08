import { createApiClient } from "@lluvia/api-client";
import { DEFAULT_API_BASE_URL } from "@lluvia/config";
import { getAccessToken } from "@/lib/session";

export const api = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL,
  // Looked up at call time: session.ts imports modules that import this one.
  getAccessToken: () => getAccessToken(),
});
