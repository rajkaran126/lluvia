"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { GiftKind } from "@lluvia/contracts";
import { GIFT_KINDS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { GiftRevealCard } from "@/components/gifts/GiftReveal";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useContacts, useGiftStatus, useProfile, useVoiceClips, useVoiceStatus } from "@/lib/queries";

export default function NewGiftPage() {
  return <Suspense fallback={null}><NewGift /></Suspense>;
}

function NewGift() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const status = useGiftStatus();
  const profile = useProfile();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const voice = useVoiceStatus();
  const clips = useVoiceClips(undefined, Boolean(voice.data?.on_plan));
  const [kind, setKind] = useState<GiftKind>("flowers");
  const [style, setStyle] = useState("roses");
  const [contactId, setContactId] = useState(params.get("contact") ?? "");
  const [recipient, setRecipient] = useState("");
  const [sender, setSender] = useState("");
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null);
  const [clipId, setClipId] = useState("");
  const [reveal, setReveal] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (profile.data && !sender) setSender(profile.data.display_name.split(" ")[0] ?? ""); }, [profile.data, sender]);
  useEffect(() => { setStyle(GIFT_KINDS.find((g) => g.value === kind)!.styles[0].value); }, [kind]);
  useEffect(() => {
    const c = contacts.data?.items.find((x) => x.id === contactId);
    if (c) setRecipient((c.first_name || c.display_name).replace("(Demo)", "").trim());
  }, [contactId, contacts.data]);

  const upload = async (f: File) => {
    setUploading(true); setUploadError(null);
    try { const form = new FormData(); form.append("file", f); const a = await api.moments.uploadPhoto(form); setPhoto({ id: a.id, url: a.url }); }
    catch (e) { setUploadError(e); } finally { setUploading(false); if (file.current) file.current.value = ""; }
  };

  const create = useMutation({
    mutationFn: async () => {
      const g = await api.gifts.create({ kind, style, recipient_name: recipient.trim(), sender_name: sender.trim(), message: message.trim(),
        contact_id: contactId || null, photo_asset_id: photo?.id ?? null, voice_greeting_id: clipId || null,
        reveal_at: reveal ? new Date(reveal).toISOString() : null });
      return api.gifts.share(g.id);
    },
    onSuccess: () => { void invalidateCelebrations(qc); router.push("/app/gifts"); },
  });

  if (status.data && !status.data.virtual_gifts_on_plan) {
    return <div className="mx-auto max-w-xl pt-10 text-center"><p className="font-display text-2xl text-deep-burgundy">Virtual gifts are part of LLUVIA Plus.</p><Link href="/app/gifts" className="btn-secondary mt-6">Back to Gifts</Link></div>;
  }
  const styles = GIFT_KINDS.find((g) => g.value === kind)!.styles;
  const clipUrl = clips.data?.find((c) => c.id === clipId)?.url ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <Link href="/app/gifts" className="text-sm text-metallic-crimson hover:underline">← Gifts</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">A virtual gift</h1>
        <p className="mt-2 text-charcoal/75">They open a link and watch it unwrap. Nothing is bought, paid for or delivered.</p>
      </header>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <form className="card space-y-5 p-6" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <fieldset>
            <legend className="label">Gift</legend>
            <div className="flex flex-wrap gap-2">
              {GIFT_KINDS.map((g) => (
                <label key={g.value} className={`cursor-pointer rounded-full border px-4 py-2 text-sm ${kind === g.value ? "border-metallic-crimson bg-soft-blush font-medium text-deep-burgundy" : "border-muted-rose/25"}`}>
                  <input type="radio" name="kind" className="sr-only" checked={kind === g.value} onChange={() => setKind(g.value)} />{g.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="g-style" className="label">Style</label>
            <select id="g-style" className="input" value={style} onChange={(e) => setStyle(e.target.value)}>
              {styles.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            <div><label htmlFor="g-c" className="label">Person (optional)</label>
              <select id="g-c" className="input" value={contactId} onChange={(e) => setContactId(e.target.value)}>
                <option value="">—</option>{contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
              </select></div>
            <div><label htmlFor="g-to" className="label">To</label><input id="g-to" className="input" required maxLength={60} value={recipient} onChange={(e) => setRecipient(e.target.value)} /></div>
            <div><label htmlFor="g-from" className="label">From</label><input id="g-from" className="input" required maxLength={60} value={sender} onChange={(e) => setSender(e.target.value)} /></div>
          </div>
          <div><label htmlFor="g-msg" className="label">Message</label>
            <textarea id="g-msg" className="input" rows={4} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
          <div>
            <p className="label" id="g-photo-l">Photo (optional)</p>
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photo && <img src={photo.url} alt="" className="h-16 w-16 rounded-md object-cover" />}
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" aria-labelledby="g-photo-l"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
              <button type="button" className="btn-secondary !px-4 !py-2 text-sm" disabled={uploading} onClick={() => file.current?.click()}><Icons.upload className="h-4 w-4" />{uploading ? "Uploading…" : photo ? "Replace" : "Upload"}</button>
              {photo && <button type="button" className="btn-ghost text-sm" onClick={() => setPhoto(null)}>Remove</button>}
            </div>
            <p className="mt-1 text-xs text-muted-rose">Location and camera details are removed from photos.</p>
            <FormError message={errorMessage(uploadError)} />
          </div>
          {voice.data?.on_plan && (
            <div><label htmlFor="g-v" className="label">Voice message (optional)</label>
              <select id="g-v" className="input" value={clipId} onChange={(e) => setClipId(e.target.value)}>
                <option value="">None</option>{clips.data?.filter((c) => c.kind === "voice").map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted-rose">Record one in <Link href="/app/wishes/voice" className="underline">Voice greetings</Link>.</p></div>
          )}
          <div><label htmlFor="g-r" className="label">Can be opened from (optional)</label>
            <input id="g-r" type="datetime-local" className="input max-w-xs" value={reveal} onChange={(e) => setReveal(e.target.value)} />
            <p className="mt-1 text-xs text-muted-rose">Before then, the link shows it wrapped with the time it opens.</p></div>
          <FormError message={errorMessage(create.error)} />
          <button type="submit" className="btn-primary" disabled={create.isPending || !recipient.trim() || !sender.trim()}>{create.isPending ? "Wrapping…" : "Create and get the link"}</button>
          <p className="text-xs text-muted-rose">The gift is added to your gift history. You share the link yourself; opening it lets you see that it was opened (unless their browser asks not to be tracked).</p>
        </form>
        <aside aria-label="Preview">
          <div className="sticky top-4">
            <div className="flex items-center justify-between"><p className="text-sm text-muted-rose">Preview</p>
              <button type="button" className="btn-ghost !px-3 !py-1 text-sm" onClick={() => setPreviewKey((k) => k + 1)}>Wrap again</button></div>
            <div className="mt-2 h-[70vh] overflow-auto rounded-2xl border border-muted-rose/20 shadow-soft">
              <GiftRevealCard key={`${previewKey}-${kind}-${style}`} kind={kind} style={style} recipient={recipient || "them"} sender={sender || "you"}
                message={message || null} photoUrl={photo?.url} audioUrl={clipUrl} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
