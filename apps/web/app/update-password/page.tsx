"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { passwordSchema } from "@lluvia/validation";
import { AuthShell, FieldError, FormError } from "@/components/auth/AuthShell";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function UpdatePasswordPage() {
  const router = useRouter();
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(new FormData(e.currentTarget).get("password"));
    if (!parsed.success) return setFieldError(parsed.error.issues[0].message);
    setFieldError(undefined);
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: updateError } = supabase
      ? await supabase.auth.updateUser({ password: parsed.data })
      : { error: new Error("not configured") };
    setBusy(false);
    if (updateError) return setError("This reset link has expired. Please request a new one.");
    router.push("/app");
  }

  return (
    <AuthShell title="Choose a new password" subtitle="Use at least 10 characters.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={error} />
        <div>
          <label htmlFor="password" className="label">New password</label>
          <input id="password" name="password" type="password" autoComplete="new-password" className="input"
            aria-invalid={!!fieldError} aria-describedby="password-error" />
          <FieldError id="password-error" message={fieldError} />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </AuthShell>
  );
}
