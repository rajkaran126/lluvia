"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TimeCapsule } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { CapsuleItems } from "@/components/capsules/CapsuleItems";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { describeSummary } from "@/lib/capsules";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, queryKeys, useCapsule, useMemories, useVoiceClips } from "@/lib/queries";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });

function Draft({ c, onChange }: { c: TimeCapsule; onChange: (c: TimeCapsule) => void }) {
  const [note, setNote] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [recipient, setRecipient] = useState(c.recipient_name ?? "");
  const photo = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const clips = useVoiceClips();
  const memories = useMemories({ limit: 100 });
  const run = async (fn: () => Promise<TimeCapsule>) => {
    setBusy(true); setError(null);
    try { onChange(await fn()); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const uploadPhoto = (f: File) => run(async () => {
    const form = new FormData(); form.append("file", f);
    const a = await api.moments.uploadPhoto(form);
    return api.capsules.addItem(c.id, { kind: "photo", asset_id: a.id });
  });
  const uploadVideo = (f: File) => run(async () => {
    const duration = await new Promise<number | null>((resolve) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => { resolve(Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null); URL.revokeObjectURL(v.src); };
      v.onerror = () => resolve(null);
      v.src = URL.createObjectURL(f);
    });
    const form = new FormData(); form.append("file", f); form.append("title", f.name.replace(/\.[^.]+$/, "").slice(0, 120));
    if (duration != null) form.append("duration_ms", String(duration));
    return api.capsules.addVideo(c.id, form);
  });

  return (
    <div className="space-y-5">
      <section aria-labelledby="add-h" className="card space-y-4 p-6">
        <h2 id="add-h" className="font-display text-2xl text-deep-burgundy">What goes inside</h2>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(() => api.capsules.addItem(c.id, { kind: "note", title: noteTitle, body: note })).then(() => { setNote(""); setNoteTitle(""); }); }}>
          <div><label htmlFor="n-title" className="label">Letter title (optional)</label>
            <input id="n-title" className="input" maxLength={120} value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} /></div>
          <div><label htmlFor="n-body" className="label">Letter</label>
            <textarea id="n-body" className="input" rows={6} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Dear future me…" /></div>
          <button type="submit" className="btn-secondary" disabled={busy || !note.trim()}>Add letter</button>
        </form>
        <div className="flex flex-wrap gap-2 border-t border-muted-rose/15 pt-4">
          <input ref={photo} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" aria-label="Choose a photo"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPhoto(f); e.target.value = ""; }} />
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => photo.current?.click()}><Icons.image className="h-4 w-4" />Add a photo</button>
          <input ref={video} type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" aria-label="Choose a short video"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadVideo(f); e.target.value = ""; }} />
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => video.current?.click()}><Icons.upload className="h-4 w-4" />Add a short video</button>
          {(clips.data?.length ?? 0) > 0 && (
            <select aria-label="Add a voice recording" className="input-sm" value="" disabled={busy}
              onChange={(e) => e.target.value && void run(() => api.capsules.addItem(c.id, { kind: "audio", clip_id: e.target.value }))}>
              <option value="">Add a recording…</option>{clips.data!.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          )}
          {(memories.data?.items.length ?? 0) > 0 && (
            <select aria-label="Add a memory" className="input-sm" value="" disabled={busy}
              onChange={(e) => e.target.value && void run(() => api.capsules.addItem(c.id, { kind: "memory", memory_id: e.target.value }))}>
              <option value="">Add a memory…</option>{memories.data!.items.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          )}
        </div>
        <p className="text-xs text-muted-rose">Videos up to 2 minutes and 50 MB. Photos have location data removed. Memories are copied in, so later edits don&apos;t change the capsule.</p>
        {busy && <p role="status" className="text-sm text-muted-rose">Adding…</p>}
        <FormError message={errorMessage(error)} />
      </section>

      {c.items && c.items.length > 0 && (
        <section aria-labelledby="in-h" className="space-y-3">
          <h2 id="in-h" className="font-display text-2xl text-deep-burgundy">Inside so far</h2>
          <ul className="space-y-2">
            {c.items.map((it) => (
              <li key={it.id} className="card flex items-center justify-between gap-3 p-3">
                <span className="min-w-0 truncate text-sm"><span className="chip-muted mr-2">{it.kind}</span>{it.title || it.body.slice(0, 80)}</span>
                <button type="button" className="btn-ghost !px-2 text-[#A30E19]" aria-label={`Remove ${it.kind}`}
                  onClick={() => void run(() => api.capsules.removeItem(c.id, it.id))}><Icons.trash className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.audience === "shared" && (
        <section className="card space-y-3 p-6">
          <label htmlFor="rec" className="label">Who it&apos;s for (shown on the link)</label>
          <div className="flex gap-2">
            <input id="rec" className="input" maxLength={60} value={recipient} onChange={(e) => setRecipient(e.target.value)} />
            <button type="button" className="btn-secondary" disabled={busy || recipient === (c.recipient_name ?? "")}
              onClick={() => void run(() => api.capsules.update(c.id, { version: c.version, recipient_name: recipient }))}>Save</button>
          </div>
        </section>
      )}
    </div>
  );
}

export default function CapsulePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const capsule = useCapsule(id);
  const [sealing, setSealing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const set = (c: TimeCapsule) => { qc.setQueryData(queryKeys.capsule(id), c); void invalidateAdvanced(qc); };
  const seal = useMutation({ mutationFn: () => api.capsules.seal(id), onSuccess: (c) => { setSealing(false); set(c); } });
  const remove = useMutation({ mutationFn: () => api.capsules.remove(id), onSuccess: () => { void invalidateAdvanced(qc); router.push("/app/capsules"); } });
  const tz = useQuery({ queryKey: ["tz"], queryFn: () => Intl.DateTimeFormat().resolvedOptions().timeZone });
  const c = capsule.data;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/app/capsules" className="text-sm text-metallic-crimson hover:underline">← Time capsules</Link>
      <FormError message={errorMessage(capsule.error ?? seal.error ?? remove.error)} />
      {!c ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : (
        <>
          <header>
            <h1 className="font-display text-4xl text-deep-burgundy">{c.title}</h1>
            <p className="mt-2 text-charcoal/80">
              {c.is_open ? "Opened" : "Opens"} {when(c.unlock_at)}{tz.data && tz.data !== c.timezone ? ` (${c.timezone.replace(/_/g, " ")} time when sealed)` : ""}
              {c.audience === "shared" ? ` · for ${c.recipient_name ?? "someone"}` : " · for you"}
            </p>
          </header>

          {c.status === "draft" && (
            <>
              <Draft c={c} onChange={set} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary" disabled={!c.items?.length} onClick={() => setSealing(true)}><Icons.lock className="h-4 w-4" />Seal it</button>
                <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setDeleting(true)}>Delete</button>
              </div>
            </>
          )}

          {c.status === "sealed" && !c.is_open && (
            <section className="card space-y-3 p-8 text-center">
              <Icons.lock className="mx-auto h-10 w-10 text-metallic-crimson" />
              <p className="font-display text-2xl text-deep-burgundy">Sealed {c.sealed_at ? new Date(c.sealed_at).toLocaleDateString() : ""}</p>
              <p className="text-charcoal/80">Inside: {describeSummary(c.summary)}. You&apos;ll get a notification when it opens.</p>
              {c.public_url && (
                <div className="mx-auto max-w-md space-y-2 text-left">
                  <label htmlFor="link" className="label">Link for {c.recipient_name}</label>
                  <div className="flex gap-2">
                    <input id="link" className="input" readOnly value={c.public_url} onFocus={(e) => e.target.select()} />
                    <button type="button" className="btn-secondary !px-4 text-sm" onClick={async () => { await navigator.clipboard.writeText(c.public_url!); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
                  </div>
                  <p className="text-xs text-muted-rose">Before the opening time, the link shows only a countdown. You share it yourself.</p>
                </div>
              )}
              <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setDeleting(true)}>Delete capsule</button>
            </section>
          )}

          {c.is_open && c.items && (
            <div className={`moment-${c.theme} moment-page space-y-4 rounded-2xl p-6`}>
              <CapsuleItems items={c.items} />
            </div>
          )}
        </>
      )}
      <ConfirmDialog open={sealing} title="Seal this capsule?" busy={seal.isPending} confirmLabel="Seal"
        body={`After sealing you can't add, change or look at what's inside until ${c ? when(c.unlock_at) : ""}. You can still delete it.`}
        onConfirm={() => seal.mutate()} onCancel={() => setSealing(false)} />
      <ConfirmDialog open={deleting} danger title="Delete this capsule?" busy={remove.isPending} confirmLabel="Delete"
        body="Everything inside is deleted, including any shared link. This can't be undone." onConfirm={() => remove.mutate()} onCancel={() => setDeleting(false)} />
    </div>
  );
}
