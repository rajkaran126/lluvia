"use client";

import { useEffect, useRef } from "react";

/** A modal confirmation built on <dialog> (native focus trap, Esc to cancel). */
export function ConfirmDialog({ open, title, body, confirmLabel, danger, busy, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}
      className="w-[min(92vw,440px)] rounded-xl border border-muted-rose/10 bg-white p-0 shadow-elevated backdrop:bg-deep-burgundy/30">
      <div className="p-6">
        <h2 id="confirm-title" className="font-display text-2xl text-deep-burgundy">{title}</h2>
        <div className="mt-2 text-sm text-charcoal/80">{body}</div>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" className="btn-ghost" onClick={onCancel} autoFocus>Cancel</button>
          <button type="button" className={danger ? "btn-danger" : "btn-primary"} disabled={busy} onClick={onConfirm}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
