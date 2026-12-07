import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const useDashboard = () => useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard.summary });
export const useProfile = () => useQuery({ queryKey: ["me"], queryFn: api.me.get });
export const useEntitlements = () => useQuery({ queryKey: ["me", "entitlements"], queryFn: api.me.entitlements });
