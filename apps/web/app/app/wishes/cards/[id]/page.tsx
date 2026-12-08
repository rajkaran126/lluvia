"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Card, CardDoc } from "@lluvia/contracts";
import { isVersionConflict } from "@lluvia/api-client";
import { CardEditor, type CardEditorHandle } from "@/components/cards/CardEditor";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { tidy } from "@/lib/cardDoc";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, queryKeys, useCard } from "@/lib/queries";

type SaveState = "saved" | "pending" | "saving" | "error";

export default function CardStudioPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const card = useCard(id);
  const latest = useRef<Card | null>(null);
  const pendingDoc = useRef<CardDoc | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportRef = useRef<CardEditorHandle | null>(null);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [templateDone, setTemplateDone] = useState(false);

  useEffect(() => {
    if (card.data && !latest.current) {
      latest.current = card.data;
      setTitle(card.data.title);
    }
  }, [card.data]);

  const persist = useCallback(async () => {
    const cur = latest.current;
    const doc = pendingDoc.current;
    if (!cur || !doc) return;
    pendingDoc.current = null;
    setSave("saving");
    try {
      const next = await api.cards.update(cur.id, { version: cur.version, doc: tidy(doc) });
      latest.current = { ...next, assets: { ...cur.assets, ...next.assets } };
      qc.setQueryData(queryKeys.card(cur.id), latest.current);
      setSaveError(null);
      setSave(pendingDoc.current ? "pending" : "saved");
    } catch (err) {
      if (isVersionConflict(err)) {
        latest.current = err.details.current as Card;
        qc.setQueryData(queryKeys.card(cur.id), latest.current);
        setConflict(true);
        setEditorKey((k) => k + 1);
        setSave("saved");
      } else {
        pendingDoc.current = pendingDoc.current ?? doc;
        setSaveError(errorMessage(err));
        setSave("error");
      }
    }
  }, [qc]);

  const onChange = useCallback((doc: CardDoc) => {
    pendingDoc.current = doc;
    setSave("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 1200);
  }, [persist]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await persist();
  }, [persist]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pendingDoc.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); if (timer.current) clearTimeout(timer.current); };
  }, []);

  const rename = useMutation({
    mutationFn: async (t: string) => {
      await flush();
      return api.cards.update(id, { version: latest.current!.version, title: t });
    },
    onSuccess: (c) => { latest.current = { ...c, assets: { ...latest.current?.assets, ...c.assets } }; void invalidateWishes(qc); },
  });

  const remove = useMutation({
    mutationFn: () => api.cards.remove(id),
    onSuccess: () => { pendingDoc.current = null; void invalidateWishes(qc); router.push("/app/wishes?tab=cards"); },
  });

  const saveTemplate = useMutation({
    mutationFn: async () => { await flush(); return api.templates.save({ kind: "card", title: title || "My card", card_id: id }); },
    onSuccess: () => { setTemplateDone(true); void invalidateWishes(qc); },
  });

  const download = (format: "png" | "jpeg") => {
    setExportError(null);
    const url = exportRef.current?.exportImage(format);
    if (!url) {
      setExportError("This card couldn't be exported. If it has a photo, reopen the card and try again.");
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "card").replace(/[^\w\- ]+/g, "").trim() || "card"}.${format === "jpeg" ? "jpg" : "png"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (card.isError) {
    return (
      <div className="mx-auto max-w-xl pt-16 text-center">
        <h1 className="font-display text-3xl text-deep-burgundy">This card isn&apos;t here</h1>
        <Link href="/app/wishes?tab=cards" className="btn-primary mt-6">Back to cards</Link>
      </div>
    );
  }
  const c = latest.current ?? card.data;
  if (!c) return <div className="mx-auto h-[70vh] max-w-6xl animate-pulse rounded-xl bg-white/60" />;

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={c.greeting_id ? `/app/wishes/${c.greeting_id}` : "/app/wishes?tab=cards"} className="btn-ghost -ml-4">
          <Icons.arrowRight className="h-4 w-4 rotate-180" />{c.greeting_id ? "Greeting" : "Cards"}
        </Link>
        <form className="flex min-w-[200px] flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) rename.mutate(title.trim()); }}>
          <label htmlFor="card-title" className="sr-only">Card name</label>
          <input id="card-title" className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 font-display text-2xl text-deep-burgundy hover:border-muted-rose/25 focus:border-metallic-crimson focus:bg-white focus:outline-none"
            maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { if (title.trim() && title.trim() !== c.title) rename.mutate(title.trim()); }} />
        </form>
        <span role="status" aria-live="polite" className={`text-xs ${save === "error" ? "text-[#A30E19]" : "text-muted-rose"}`}>
          {save === "saving" ? "Saving…" : save === "pending" ? "Unsaved changes" : save === "error" ? "Not saved" : "Saved"}
        </span>
        {save === "error" && <button type="button" className="btn-ghost" onClick={() => void flush()}>Retry</button>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary px-4 py-2 text-sm" onClick={() => download("png")}><Icons.download className="h-4 w-4" />PNG</button>
          <button type="button" className="btn-secondary px-4 py-2 text-sm" onClick={() => download("jpeg")}><Icons.download className="h-4 w-4" />JPEG</button>
          <button type="button" className="btn-ghost" disabled={saveTemplate.isPending} onClick={() => saveTemplate.mutate()}>Save as template</button>
          <button type="button" className="btn-ghost text-[#A30E19]" aria-label="Delete card" onClick={() => setDeleting(true)}><Icons.trash className="h-4 w-4" /></button>
        </div>
      </div>
      {conflict && (
        <p role="status" className="mt-3 rounded-lg border border-metallic-rose-gold/40 bg-soft-blush/60 px-4 py-2 text-sm text-deep-burgundy">
          This card was changed on another device, so we opened the latest version.
          <button type="button" className="ml-2 underline" onClick={() => setConflict(false)}>Dismiss</button>
        </p>
      )}
      <FormError message={saveError ?? exportError ?? errorMessage(rename.error ?? saveTemplate.error)} />
      {templateDone && <p role="status" className="mt-2 text-sm text-[#1B6B3A]">Saved to your card templates.</p>}

      <div className="mt-4">
        <CardEditor key={editorKey} doc={c.doc} assets={c.assets} onChange={onChange} exportRef={exportRef}
          onUploadImage={async (file) => {
            const form = new FormData();
            form.append("file", file);
            return api.cards.uploadImage(form);
          }} />
      </div>
      <p className="mt-4 text-xs text-muted-rose">
        Exports are made in your browser at full size ({c.doc.width} × {c.doc.height}px). Share the image yourself. Scheduled emails and WhatsApp messages carry the greeting text only; cards aren't attached yet.
      </p>

      <ConfirmDialog open={deleting} title="Delete this card?" danger busy={remove.isPending} confirmLabel="Delete"
        body="The card is removed. Photos used only by this card are cleaned up later." onConfirm={() => remove.mutate()} onCancel={() => setDeleting(false)} />
    </div>
  );
}
