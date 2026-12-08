"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { VaultSecretError } from "@lluvia/vault-crypto";
import { Icons } from "@/components/icons";
import { useVault } from "@/lib/vault";

/** Passphrase prompt for the Private Vault. Recovery lives on the Vault page. */
export function VaultUnlock({ compact, message }: { compact?: boolean; message?: string }) {
  const vault = useVault();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  if (vault.loading) return <div className="h-24 animate-pulse rounded-lg bg-soft-blush/40" />;
  if (!vault.status?.configured) {
    return (
      <div className={`card ${compact ? "p-5" : "p-8"} text-center`}>
        <Icons.lock className="mx-auto h-8 w-8 text-metallic-crimson" />
        <p className="mt-3 text-deep-burgundy">Your Private Vault isn&apos;t set up yet.</p>
        <Link href="/app/journal/vault" className="btn-primary mt-4">Set up the Vault</Link>
      </div>
    );
  }

  return (
    <form className={`card ${compact ? "p-5" : "p-8"} space-y-4`} onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      try {
        await vault.unlock(passphrase, setProgress);
        setPassphrase("");
      } catch (err) {
        setError(err instanceof VaultSecretError ? "That passphrase doesn't open your Vault." : "Couldn't unlock. Please try again.");
        // The Unlock button was disabled while working, which drops focus: put it back in the field.
        setTimeout(() => input.current?.select(), 0);
      } finally {
        setBusy(false);
        setProgress(0);
      }
    }}>
      <div className="flex items-center gap-3">
        <Icons.lock className="h-6 w-6 flex-none text-metallic-crimson" />
        <div>
          <h2 className="font-display text-xl text-deep-burgundy">Private Vault is locked</h2>
          <p className="text-sm text-muted-rose">{message ?? "Enter your Vault passphrase. It never leaves this device."}</p>
        </div>
      </div>
      <div>
        <label htmlFor="vault-passphrase" className="label">Vault passphrase</label>
        <input ref={input} id="vault-passphrase" type="password" className="input" autoComplete="current-password" value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)} required aria-invalid={Boolean(error)}
          aria-describedby={error ? "vault-error" : undefined} />
      </div>
      {error && <p id="vault-error" role="alert" className="text-sm text-[#A30E19]">{error}</p>}
      {busy && (
        <div role="progressbar" aria-label="Unlocking" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
          className="h-1.5 overflow-hidden rounded-full bg-soft-blush">
          <div className="h-full bg-metallic-crimson transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="btn-primary" disabled={busy || !passphrase}>{busy ? "Unlocking…" : "Unlock"}</button>
        <Link href="/app/journal/vault#recover" className="text-sm text-metallic-crimson hover:underline">Forgot it? Use your recovery code</Link>
      </div>
    </form>
  );
}
