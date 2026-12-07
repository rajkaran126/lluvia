"use client";

import { createApiClient } from "@lluvia/api-client";
import { DEFAULT_API_BASE_URL } from "@lluvia/config";
import { getAccessToken } from "@/lib/session";

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL,
  getAccessToken,
});
