"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const queryKeys = {
  me: ["me"] as const,
  preferences: ["me", "preferences"] as const,
  entitlements: ["me", "entitlements"] as const,
  dashboard: ["dashboard"] as const,
  devices: ["devices"] as const,
};

export const useProfile = () => useQuery({ queryKey: queryKeys.me, queryFn: api.me.get });
export const usePreferences = () => useQuery({ queryKey: queryKeys.preferences, queryFn: api.me.preferences });
export const useEntitlements = () => useQuery({ queryKey: queryKeys.entitlements, queryFn: api.me.entitlements });
export const useDashboard = () => useQuery({ queryKey: queryKeys.dashboard, queryFn: api.dashboard.summary });
export const useDevices = () => useQuery({ queryKey: queryKeys.devices, queryFn: api.devices.list });
