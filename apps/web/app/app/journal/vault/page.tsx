"use client";

/**
 * Private Vault (spec §17.2): set-up, unlock, recovery, passphrase/recovery-code changes and reset.
 * Everything cryptographic happens in this browser via @lluvia/vault-crypto.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { VaultKeyMaterial } from "@lluvia/contracts";
import {
  VaultSecretError, checkPassphrase, createVault, rewrapWithNewRecoveryCode, rewrapWithPassphrase, type NewVault,
} from "@lluvia/vault-crypto";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { VaultUnlock } from "@/components/journal/VaultUnlock";
import { api } from "@/lib/api";
import { journalError, newId, randomBytes } from "@/lib/journal";
import { forgetDecrypted } from "@/lib/journalMedia";
import { useVault } from "@/lib/vault";

function PassphraseFields({ value, confirm, onValue, onConfirm, error, idPrefix }: {
  value: string; confirm: string; onValue: (v: string) => void; onConfirm: (v: string) => void; error: string | null; idPrefix: string;
}) {
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={`${idPrefix}-p`} className="label">Vault passphrase</label>
        <input id={`${idPrefix}-p`} type="password" className="input" autoComplete="new-password" value={value}
          onChange={(e) => onValue(e.target.value)} aria-describedby={`${idPrefix}-hint`} aria-invalid={Boolean(error)} />
        <p id={`${idPrefix}-hint`} className="mt-1 text-xs text-muted-rose">
          At least 10 characters. A few unrelated words are easy to remember and hard to guess. Use something different from
          your account password.
        </p>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-c`} className="label">Type it again</label>
        <input id={`${idPrefix}-c`} type="password" className="input" autoComplete="new-password" value={confirm}
          onChange={(e) => onConfirm(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-[#A30E19]">{error}</p>}
    </div>
  );
}

function RecoveryCodeDisplay({ code, onDone, busy, error, cta }: {
  code: string; onDone: () => void; busy: boolean; error: string | null; cta: string;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const download = () => {
    const blob = new Blob([`LLUVIA Private Vault recovery code\n\n${code}\n\nKeep this somewhere safe and private. Anyone with this code and access to your LLUVIA account can open your Vault. LLUVIA can't recover your Vault without it or your passphrase.\n`], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lluvia-vault-recovery-code.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-charcoal/80">
        This is your recovery code. If you forget your passphrase, it&apos;s the <strong>only</strong> way back into your Vault.
        It&apos;s shown once and LLUVIA doesn&apos;t keep a copy.
      </p>
      <p className="select-all rounded-lg border-2 border-dashed border-metallic-rose-gold bg-white p-4 text-center font-mono text-lg tracking-wider text-deep-burgundy"
        aria-label={`Recovery code: ${code.split("").join(" ")}`}>{code}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary !py-2" onClick={async () => {
          await navigator.clipboard.writeText(code); setCopied(true);
        }}>{copied ? "Copied" : "Copy"}</button>
        <button type="button" className="btn-secondary !py-2" onClick={download}>Download as a text file</button>
        <button type="button" className="btn-secondary !py-2" onClick={() => window.print()}>Print</button>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I&apos;ve saved my recovery code somewhere safe. I understand that if I lose both it and my passphrase, nobody —
        including LLUVIA — can open my Vault.
      </label>
      {error && <p role="alert" className="text-sm text-[#A30E19]">{error}</p>}
      <button type="button" className="btn-primary" disabled={!saved || busy} onClick={onDone}>{busy ? "Saving…" : cta}</button>
    </div>
  );
}

function SetUp() {
  const vault = useVault();
  const [p, setP] = useState("");
  const [c, setC] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<NewVault | null>(null);

  if (created) {
    return (
      <div className="card space-y-4 p-8">
        <h2 className="font-display text-2xl text-deep-burgundy">Save your recovery code</h2>
        <RecoveryCodeDisplay code={created.recoveryCode} busy={busy} error={error} cta="Finish setting up" onDone={async () => {
          setBusy(true);
          setError(null);
          try {
            const saved = await api.vault.setUp(created.material);  // only wrapped keys leave this device
            vault.adopt(created.vaultKey, saved);
          } catch (err) {
            setError(journalError(err, "Your Vault couldn't be saved. Please try again."));
          } finally {
            setBusy(false);
          }
        }} />
      </div>
    );
  }

  return (
    <form className="card space-y-5 p-8" onSubmit={async (e) => {
      e.preventDefault();
      const problem = checkPassphrase(p);
      if (problem) { setError(problem); return; }
      if (p !== c) { setError("The two passphrases don't match."); return; }
      setBusy(true);
      setError(null);
      try { setCreated(await createVault(p, randomBytes)); }
      catch (err) { setError(err instanceof Error ? err.message : "Couldn't create your Vault."); }
      finally { setBusy(false); }
    }}>
      <h2 className="font-display text-2xl text-deep-burgundy">Set up your Private Vault</h2>
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-charcoal/80">
        <li>Vault entries, photos and voice notes are encrypted <strong>on your device</strong> before they&apos;re uploaded, with
          XChaCha20-Poly1305. LLUVIA&apos;s servers only ever hold ciphertext.</li>
        <li>The servers can still see when each Vault entry was written, its type, whether it&apos;s pinned or a favourite,
          a sealed letter&apos;s opening date, and file sizes — not the words, titles, tags or pictures.</li>
        <li>No AI, search indexing or support staff can read Vault content. Search works on this device while unlocked.</li>
        <li>Forget your passphrase? Your recovery code opens the Vault. Lose both and the Vault can&apos;t be opened by anyone —
          you could only erase it and start again.</li>
        <li>This encryption uses well-reviewed open-source libraries (@noble). It hasn&apos;t had an independent audit of
          LLUVIA&apos;s own use of them yet.</li>
      </ul>
      <PassphraseFields idPrefix="setup" value={p} confirm={c} onValue={setP} onConfirm={setC} error={error} />
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Creating keys…" : "Continue"}</button>
    </form>
  );
}

function Recover() {
  const vault = useVault();
  const [code, setCode] = useState("");
  const [p, setP] = useState("");
  const [c, setC] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return <p role="status" className="card p-6 text-deep-burgundy">Your Vault is unlocked and has a new passphrase.</p>;
  return (
    <form id="recover" className="card scroll-mt-24 space-y-4 p-8" onSubmit={async (e) => {
      e.preventDefault();
      setError(null);
      const problem = checkPassphrase(p);
      if (problem) { setError(problem); return; }
      if (p !== c) { setError("The two passphrases don't match."); return; }
      setBusy(true);
      try {
        const key = await vault.unlockWithRecovery(code);
        const status = vault.status!;
        const fields = await rewrapWithPassphrase(key, status.key_id!, p, randomBytes);
        await api.vault.rewrap({ version: status.version!, key_id: status.key_id!, ...fields });
        await vault.refresh();
        setDone(true);
      } catch (err) {
        setError(err instanceof VaultSecretError ? err.message : journalError(err));
      } finally {
        setBusy(false);
      }
    }}>
      <h2 className="font-display text-2xl text-deep-burgundy">Forgot your passphrase?</h2>
      <p className="text-sm text-muted-rose">Enter your recovery code and choose a new passphrase. Your entries stay as they are.</p>
      <div>
        <label htmlFor="recovery-code" className="label">Recovery code</label>
        <input id="recovery-code" className="input font-mono uppercase" autoComplete="off" spellCheck={false} value={code}
          onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-…" />
      </div>
      <PassphraseFields idPrefix="recover" value={p} confirm={c} onValue={setP} onConfirm={setC} error={error} />
      <button type="submit" className="btn-primary" disabled={busy || !code}>{busy ? "Working…" : "Unlock and set new passphrase"}</button>
    </form>
  );
}

function Manage() {
  const vault = useVault();
  const router = useRouter();
  const status = vault.status as (VaultKeyMaterial & { version: number; entry_count: number });
  const [mode, setMode] = useState<"none" | "passphrase" | "recovery">("none");
  const [p, setP] = useState("");
  const [c, setC] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<{ code: string; fields: object } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <p className="flex items-center gap-2 font-medium text-deep-burgundy"><Icons.lock className="h-4 w-4" />Unlocked on this tab</p>
          <p className="text-sm text-muted-rose">{status.entry_count} Vault {status.entry_count === 1 ? "entry" : "entries"}. Locks automatically after inactivity.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary !py-2" onClick={() => router.push(`/app/journal?entry=${newId()}&new=1&vault=1`)}>New Vault entry</button>
          <Link href="/app/journal" className="btn-secondary !py-2">View entries</Link>
          <button type="button" className="btn-secondary !py-2" onClick={() => { forgetDecrypted(); vault.lock(); }}>Lock now</button>
        </div>
      </div>
      {message && <p role="status" className="rounded-lg bg-soft-blush/70 px-4 py-3 text-sm text-deep-burgundy">{message}</p>}

      <section className="card space-y-4 p-6">
        <h2 className="font-display text-xl text-deep-burgundy">Passphrase and recovery</h2>
        {mode === "none" && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary !py-2" onClick={() => { setMode("passphrase"); setMessage(null); }}>Change passphrase</button>
            <button type="button" className="btn-secondary !py-2" onClick={() => {
              const key = vault.key();
              if (!key) return;
              const r = rewrapWithNewRecoveryCode(key, status.key_id, randomBytes);
              setNewCode({ code: r.recoveryCode, fields: r.fields });
              setMode("recovery");
              setMessage(null);
            }}>Get a new recovery code</button>
          </div>
        )}
        {mode === "passphrase" && (
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            const problem = checkPassphrase(p);
            if (problem) { setError(problem); return; }
            if (p !== c) { setError("The two passphrases don't match."); return; }
            const key = vault.key();
            if (!key) return;
            setBusy(true);
            setError(null);
            try {
              const fields = await rewrapWithPassphrase(key, status.key_id, p, randomBytes);
              await api.vault.rewrap({ version: status.version, key_id: status.key_id, ...fields });
              await vault.refresh();
              setMode("none"); setP(""); setC("");
              setMessage("Passphrase changed. Use the new one on every device from now on.");
            } catch (err) { setError(journalError(err)); } finally { setBusy(false); }
          }}>
            <PassphraseFields idPrefix="change" value={p} confirm={c} onValue={setP} onConfirm={setC} error={error} />
            <div className="flex gap-2">
              <button type="submit" className="btn-primary !py-2" disabled={busy}>{busy ? "Saving…" : "Save new passphrase"}</button>
              <button type="button" className="btn-ghost" onClick={() => setMode("none")}>Cancel</button>
            </div>
          </form>
        )}
        {mode === "recovery" && newCode && (
          <>
            <p className="text-sm text-muted-rose">Your old recovery code stops working once you save this one.</p>
            <RecoveryCodeDisplay code={newCode.code} busy={busy} error={error} cta="Replace my recovery code" onDone={async () => {
              setBusy(true);
              setError(null);
              try {
                await api.vault.rewrap({ version: status.version, key_id: status.key_id, ...newCode.fields });
                await vault.refresh();
                setMode("none"); setNewCode(null);
                setMessage("New recovery code saved. The old one no longer works.");
              } catch (err) { setError(journalError(err)); } finally { setBusy(false); }
            }} />
            <button type="button" className="btn-ghost" onClick={() => { setMode("none"); setNewCode(null); }}>Cancel</button>
          </>
        )}
        <p className="text-xs text-muted-rose">
          Auto-lock timing is in <Link href="/app/settings#journal" className="underline">Settings</Link>.
        </p>
      </section>
    </div>
  );
}

function Reset() {
  const vault = useVault();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="rounded-xl border border-metallic-ruby/25 bg-metallic-ruby/[0.03] p-6">
      <h2 className="font-medium text-metallic-ruby">Lost both your passphrase and recovery code?</h2>
      <p className="mt-1 text-sm text-charcoal/80">
        You can erase the Vault and start again. Every Vault entry, photo and voice note is permanently deleted — they can&apos;t
        be decrypted by anyone, so they can&apos;t be recovered. Your standard journal isn&apos;t affected.
      </p>
      <label htmlFor="reset-confirm" className="label mt-4">Type <strong>ERASE MY VAULT</strong> to continue</label>
      <input id="reset-confirm" className="input max-w-sm" value={text} autoComplete="off" onChange={(e) => setText(e.target.value)} />
      {error && <p role="alert" className="mt-2 text-sm text-[#A30E19]">{error}</p>}
      <button type="button" className="btn-danger mt-4" disabled={text !== "ERASE MY VAULT"} onClick={() => setOpen(true)}>Erase Vault</button>
      <ConfirmDialog open={open} danger title="Erase your Vault permanently?" confirmLabel="Erase everything in the Vault"
        body="This deletes every Vault entry and file on all your devices. It can't be undone."
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          setOpen(false);
          try { await api.vault.reset(); forgetDecrypted(); vault.lock(); await vault.refresh(); setText(""); }
          catch (err) { setError(journalError(err)); }
        }} />
    </section>
  );
}

export default function VaultPage() {
  const vault = useVault();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/app/journal" className="text-sm text-metallic-crimson hover:underline">← My Journal</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Private Vault</h1>
        <p className="mt-1 text-sm text-muted-rose">End-to-end encrypted entries, opened only on your devices.</p>
      </div>
      {vault.loading ? <div className="h-48 animate-pulse rounded-xl bg-white/60" />
        : !vault.status?.configured ? <SetUp />
        : vault.unlocked ? <Manage />
        : <><VaultUnlock /><Recover /><Reset /></>}
      {vault.status?.configured && vault.unlocked && <Reset />}
    </div>
  );
}
