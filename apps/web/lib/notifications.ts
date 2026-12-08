"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/queries";

/** Only links inside the app are followed. */
export const safeLink = (link: string | null) => (link && link.startsWith("/app") && !link.startsWith("//") ? link : null);

export function useNotificationActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.notifications });
  const read = useMutation({ mutationFn: (id: string) => api.notifications.read(id), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => api.notifications.readAll(), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.notifications.remove(id), onSuccess: refresh });
  return { read, readAll, remove };
}
