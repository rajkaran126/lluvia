"use client";

import Link from "next/link";
import { useState } from "react";
import { signUpSchema } from "@lluvia/validation";
import { AuthShell, FieldError, FormError } from "@/components/auth/AuthShell";
import { DemoModeNotice } from "@/components/auth/DemoModeNotice";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { isDemoMode } from "@/lib/session";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function SignupPage() {
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const parsed = signUpSchema.safeParse({
      display_name: form.get("display_name"),
      email: form.get("email"),
      password: form.get("password"),
    });
    if (!parsed.success) {
      setFieldErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    const { error: authError } = await createSupabaseBrowserClient()!.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: { display_name: parsed.data.display_name },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/onboarding`,
      },
    });
    setBusy(false);
    if (authError) {
      setError(authError.message.toLowerCase().includes("password")
        ? authError.message
        : "We couldn't create your account right now. Please try again.");
      return;
    }
    setSentTo(parsed.data.email);
  }

  return (
    <AuthShell title="Start your journey" subtitle="Free forever. No ads. Your space, your people.">
      {isDemoMode ? (
        <DemoModeNotice next="/app" />
      ) : sentTo ? (
        <div role="status" className="card p-6">
          <p className="font-display text-2xl text-deep-burgundy">Check your inbox</p>
          <p className="mt-2 text-charcoal/80">
            We sent a confirmation link to <strong>{sentTo}</strong>. Open it on this device to finish setting up.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <GoogleButton next="/onboarding" onError={setError} />
          <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-muted-rose">
            <span className="h-px flex-1 bg-muted-rose/20" />or<span className="h-px flex-1 bg-muted-rose/20" />
          </div>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FormError message={error} />
            <div>
              <label htmlFor="display_name" className="label">What should we call you?</label>
              <input id="display_name" name="display_name" autoComplete="given-name" className="input"
                aria-invalid={!!fieldErrors.display_name} aria-describedby="name-error" />
              <FieldError id="name-error" message={fieldErrors.display_name} />
            </div>
            <div>
              <label htmlFor="email" className="label">Email</label>
              <input id="email" name="email" type="email" autoComplete="email" className="input"
                aria-invalid={!!fieldErrors.email} aria-describedby="email-error" />
              <FieldError id="email-error" message={fieldErrors.email} />
            </div>
            <div>
              <label htmlFor="password" className="label">Password</label>
              <input id="password" name="password" type="password" autoComplete="new-password" className="input"
                aria-invalid={!!fieldErrors.password} aria-describedby="password-error password-hint" />
              <p id="password-hint" className="mt-1.5 text-xs text-muted-rose">At least 10 characters.</p>
              <FieldError id="password-error" message={fieldErrors.password} />
            </div>
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? "Creating your space…" : "Create account"}
            </button>
            <p className="text-xs text-muted-rose">
              By continuing you agree to our <Link href="/terms" className="underline">Terms</Link> and{" "}
              <Link href="/privacy" className="underline">Privacy</Link> notes.
            </p>
          </form>
          <p className="text-center text-sm text-muted-rose">
            Already have an account? <Link href="/login" className="font-medium text-metallic-crimson hover:underline">Sign in</Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
