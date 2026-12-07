"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { signInSchema } from "@lluvia/validation";
import { AuthShell, FieldError, FormError, safeNext } from "@/components/auth/AuthShell";
import { DemoModeNotice } from "@/components/auth/DemoModeNotice";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { isDemoMode } from "@/lib/session";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<string | null>(
    params.get("error") ? "We couldn't complete sign-in. Please try again." : null,
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (isDemoMode) return <DemoModeNotice next={next} />;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password") });
    if (!parsed.success) {
      setFieldErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setFieldErrors({});
    setBusy(true);
    const { error: authError } = await createSupabaseBrowserClient()!.auth.signInWithPassword(parsed.data);
    setBusy(false);
    if (authError) {
      // Same message for unknown email and wrong password — don't reveal which accounts exist.
      setError(authError.message.includes("confirm")
        ? "Please confirm your email first — check your inbox for the link."
        : "That email and password don't match. Please try again.");
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <GoogleButton next={next} onError={setError} />
      <div className="flex items-center gap-3 text-xs uppercase tracking-widest text-muted-rose">
        <span className="h-px flex-1 bg-muted-rose/20" />or<span className="h-px flex-1 bg-muted-rose/20" />
      </div>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={error} />
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" className="input"
            aria-invalid={!!fieldErrors.email} aria-describedby="email-error" />
          <FieldError id="email-error" message={fieldErrors.email} />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="password" className="label">Password</label>
            <Link href="/reset-password" className="text-sm text-metallic-crimson hover:underline">Forgot password?</Link>
          </div>
          <input id="password" name="password" type="password" autoComplete="current-password" className="input"
            aria-invalid={!!fieldErrors.password} aria-describedby="password-error" />
          <FieldError id="password-error" message={fieldErrors.password} />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="text-center text-sm text-muted-rose">
        New to LLUVIA? <Link href="/signup" className="font-medium text-metallic-crimson hover:underline">Create an account</Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your private space.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
