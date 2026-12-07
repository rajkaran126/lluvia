"use client";

import Link from "next/link";
import { useState } from "react";
import { emailSchema } from "@lluvia/validation";
import { AuthShell, FieldError } from "@/components/auth/AuthShell";
import { DemoModeNotice } from "@/components/auth/DemoModeNotice";
import { isDemoMode } from "@/lib/session";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const [sent, setSent] = useState(false);
  const [fieldError, setFieldError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = emailSchema.safeParse(new FormData(e.currentTarget).get("email"));
    if (!parsed.success) return setFieldError(parsed.error.issues[0].message);
    setFieldError(undefined);
    setBusy(true);
    await createSupabaseBrowserClient()!.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${window.location.origin}/auth/callback?next=/update-password`,
    });
    setBusy(false);
    // Always show the same confirmation, whether or not the account exists.
    setSent(true);
  }

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a secure link.">
      {isDemoMode ? (
        <DemoModeNotice next="/app" />
      ) : sent ? (
        <div role="status" className="card p-6 text-charcoal/80">
          If an account exists for that email, a reset link is on its way.{" "}
          <Link href="/login" className="text-metallic-crimson underline">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="email" className="label">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" className="input"
              aria-invalid={!!fieldError} aria-describedby="email-error" />
            <FieldError id="email-error" message={fieldError} />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
