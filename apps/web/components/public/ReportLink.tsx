"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { REPORT_REASONS, type ReportReason, type ReportTarget } from "@lluvia/contracts";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

/** "Report this" on public links (surprise pages, gifts, time capsules, Together invitations).
 * Reports go to LLUVIA's team; the person who made the page isn't told who reported it. */
export function ReportLink({ target, refValue }: { target: ReportTarget; refValue: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [contact, setContact] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // The dialog is portalled outside the page theme, so it carries its own button styles.
  const primary = "inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#a4133c] px-5 font-medium text-white disabled:opacity-60";
  const secondary = "inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#a4133c] px-5 font-medium text-[#590D22]";
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open, mounted]);

  function close() {
    setOpen(false);
    opener.current?.focus();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason) { setError("Choose a reason."); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await api.public.report({ target_type: target, ref: refValue, reason, details: details.trim(),
                                          contact: contact.trim(), website });
      setDone(r.message ?? "Thank you. LLUVIA's team will review this.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)} className="underline underline-offset-2"
              style={{ minHeight: 24 }}>
        Report this
      </button>
      {mounted && createPortal(
      <dialog ref={dialog} aria-labelledby={titleId} onClose={() => setOpen(false)}
              className="w-[min(92vw,28rem)] rounded-2xl bg-white p-0 text-left text-[#3b1a24] shadow-xl backdrop:bg-black/40">
        <div className="p-6">
          <h2 id={titleId} className="font-display text-2xl">Report this page</h2>
          {done ? (
            <>
              <p className="mt-3" role="status">{done}</p>
              <button type="button" onClick={close} className={`${primary} mt-6`}>Close</button>
            </>
          ) : (
            <form onSubmit={submit} className="mt-3 space-y-4">
              <p className="text-sm text-[#6b4552]">
                Reports go to LLUVIA&apos;s team, not to the person who made this. If someone is in danger, contact local
                emergency services first.
              </p>
              <fieldset>
                <legend className="text-sm font-medium">What&apos;s wrong?</legend>
                <div className="mt-2 grid gap-1">
                  {REPORT_REASONS.map((r) => (
                    <label key={r.value} className="flex min-h-[32px] items-center gap-2 text-sm">
                      <input type="radio" name="reason" value={r.value} checked={reason === r.value}
                             onChange={() => setReason(r.value)} />
                      {r.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm">
                <span className="font-medium">Anything else we should know? (optional)</span>
                <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3}
                          className="mt-1 w-full rounded-lg border border-[#d9b8c2] p-2" />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Email for a reply (optional)</span>
                <input type="email" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200}
                       autoComplete="email" className="mt-1 w-full rounded-lg border border-[#d9b8c2] p-2" />
              </label>
              <label className="sr-only" aria-hidden="true">
                Leave this empty
                <input tabIndex={-1} value={website} onChange={(e) => setWebsite(e.target.value)} autoComplete="off" />
              </label>
              {error && <p role="alert" className="text-sm text-[#a4133c]">{error}</p>}
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className={primary}>{busy ? "Sending…" : "Send report"}</button>
                <button type="button" onClick={close} className={secondary}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      </dialog>, document.body)}
    </>
  );
}
