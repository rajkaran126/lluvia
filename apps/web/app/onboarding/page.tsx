"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError } from "@lluvia/api-client";
import { onboardingSchema } from "@lluvia/validation";
import { AuthShell, FormError } from "@/components/auth/AuthShell";
import { ProfileFields, type ProfileDraft } from "@/components/app/ProfileFields";
import { api } from "@/lib/api";
import { queryKeys, useProfile } from "@/lib/queries";
import { detectTimezone } from "@/lib/timezones";

export default function OnboardingPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const profile = useProfile();
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (profile.data && !draft) {
      if (profile.data.onboarding_completed) router.replace("/app");
      setDraft({
        display_name: profile.data.display_name,
        preferred_language: profile.data.preferred_language,
        timezone: detectTimezone(),
      });
    }
  }, [profile.data, draft, router]);

  const save = useMutation({
    mutationFn: (d: ProfileDraft) => api.me.update({ ...d, onboarding_completed: true }),
    onSuccess: (p) => {
      qc.setQueryData(queryKeys.me, p);
      router.replace("/app");
    },
  });

  return (
    <AuthShell title="Welcome to LLUVIA" subtitle="Just three things, and your space is ready. You can change them anytime.">
      {!draft ? (
        <div aria-busy="true" className="h-48 animate-pulse rounded-xl bg-white/80" />
      ) : (
        <form
          noValidate
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = onboardingSchema.safeParse(draft);
            if (!parsed.success) {
              setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
              return;
            }
            setErrors({});
            save.mutate(parsed.data);
          }}
        >
          <FormError message={save.error ? (save.error instanceof ApiError ? save.error.message : "Something went wrong.") : null} />
          <ProfileFields value={draft} onChange={setDraft} errors={errors} />
          <p className="text-sm text-muted-rose">
            We use your timezone so reminders arrive on the right day. Your journal stays private by default.
          </p>
          <button type="submit" className="btn-primary w-full" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Enter my space"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
