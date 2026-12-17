"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DigitalGift, GiftIdea, GiftSuggestion, PriceBand } from "@lluvia/contracts";
import { GIFT_KINDS, PRICE_BAND_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { ContextUsedNote, DevNotice } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useContacts, useGiftIdeas, useGiftStatus, useGifts } from "@/lib/queries";

type Tab = "gifts" | "ideas" | "lists";
const OCCASIONS = ["birthday", "anniversary", "wedding", "festival", "graduation", "appreciation"];
const kindLabel = (k: DigitalGift["kind"]) => GIFT_KINDS.find((g) => g.value === k)?.label ?? k;

function VirtualGifts() {
  const qc = useQueryClient();
  const status = useGiftStatus();
  const gifts = useGifts();
  const [deleting, setDeleting] = useState<DigitalGift | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [remind, setRemind] = useState<{ id: string; day: string; at: string } | null>(null);
  const done = () => void invalidateCelebrations(qc);
  const share = useMutation({ mutationFn: (id: string) => api.gifts.share(id), onSuccess: done });
  const unshare = useMutation({ mutationFn: (id: string) => api.gifts.unshare(id), onSuccess: done });
  const remove = useMutation({ mutationFn: (id: string) => api.gifts.remove(id), onSuccess: () => { setDeleting(null); done(); } });
  const reminder = useMutation({ mutationFn: (r: { id: string; day: string; at: string }) => api.gifts.remind(r.id, r.day, r.at),
    onSuccess: () => setRemind(null) });
  const copy = async (g: DigitalGift) => { await navigator.clipboard.writeText(g.public_url!); setCopied(g.id); setTimeout(() => setCopied(null), 2500); };

  if (status.data && !status.data.virtual_gifts_on_plan) {
    return (
      <div className="card p-8 text-center">
        <Icons.gifts className="mx-auto h-10 w-10 text-metallic-crimson" />
        <p className="mt-4 font-display text-2xl text-deep-burgundy">Virtual gifts are part of LLUVIA Plus</p>
        <p className="mt-2 text-charcoal/75">Send flowers, a gift box to unwrap or a greeting gift with your message, a photo and a voice note. Gift ideas, wishlists and history work on every plan.</p>
        <Link href="/app/settings#plan" className="btn-secondary mt-6">See plans</Link>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-rose">Virtual gifts are animated reveals with your message. Nothing is bought or delivered — you share the link yourself.</p>
        <Link href="/app/gifts/new" className="btn-primary !py-2.5"><Icons.plus className="h-4 w-4" />New virtual gift</Link>
      </div>
      <FormError message={errorMessage(gifts.error ?? share.error ?? unshare.error ?? remove.error ?? reminder.error)} />
      {gifts.data?.length === 0 && <p className="card p-6 text-charcoal/80">No virtual gifts yet.</p>}
      <ul className="grid gap-4 sm:grid-cols-2">
        {gifts.data?.map((g) => (
          <li key={g.id} className="card space-y-3 p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-display text-xl text-deep-burgundy">{kindLabel(g.kind)} for {g.recipient_name}</p>
                <p className="text-sm text-muted-rose">{g.style} · made {new Date(g.created_at).toLocaleDateString()}{g.contact_name ? ` · ${g.contact_name}` : ""}</p>
              </div>
              {g.opened_at ? <span className="chip-strong">Opened</span> : g.public_url ? <span className="chip">Shared</span> : <span className="chip-muted">Not shared</span>}
            </div>
            {g.message && <p className="line-clamp-3 whitespace-pre-line text-sm text-charcoal/85">{g.message}</p>}
            {g.reveal_at && new Date(g.reveal_at) > new Date() && <p className="text-sm text-muted-rose">Can be opened from {new Date(g.reveal_at).toLocaleString()}</p>}
            <div className="flex flex-wrap gap-2">
              {g.public_url ? (
                <>
                  <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => void copy(g)}><Icons.copy className="h-4 w-4" />{copied === g.id ? "Copied" : "Copy link"}</button>
                  <a className="btn-ghost text-sm" href={`https://wa.me/?text=${encodeURIComponent(`A gift for you ${g.public_url}`)}`} target="_blank" rel="noopener noreferrer">WhatsApp<span className="sr-only"> (opens WhatsApp)</span></a>
                  <button type="button" className="btn-ghost text-sm" onClick={() => unshare.mutate(g.id)}>Stop sharing</button>
                </>
              ) : <button type="button" className="btn-secondary !px-4 !py-2 text-sm" disabled={share.isPending} onClick={() => share.mutate(g.id)}><Icons.share className="h-4 w-4" />Make a link</button>}
              <button type="button" className="btn-ghost text-sm" onClick={() => setRemind({ id: g.id, day: new Date().toISOString().slice(0, 10), at: "09:00" })}><Icons.clock className="h-4 w-4" />Remind me to send it</button>
              <button type="button" className="btn-ghost ml-auto text-sm text-[#A30E19]" aria-label={`Delete gift for ${g.recipient_name}`} onClick={() => setDeleting(g)}><Icons.trash className="h-4 w-4" /></button>
            </div>
            <p className="sr-only" role="status">{copied === g.id ? "Link copied." : ""}</p>
            {remind?.id === g.id && (
              <form className="flex flex-wrap items-end gap-2 rounded-lg bg-soft-blush/40 p-3" onSubmit={(e) => { e.preventDefault(); reminder.mutate(remind); }}>
                <div><label htmlFor={`rd-${g.id}`} className="label">Day</label><input id={`rd-${g.id}`} type="date" className="input-sm" value={remind.day} onChange={(e) => setRemind({ ...remind, day: e.target.value })} /></div>
                <div><label htmlFor={`rt-${g.id}`} className="label">Time</label><input id={`rt-${g.id}`} type="time" className="input-sm" value={remind.at} onChange={(e) => setRemind({ ...remind, at: e.target.value })} /></div>
                <button type="submit" className="btn-secondary !px-4 !py-2 text-sm" disabled={reminder.isPending}>Add reminder</button>
                <button type="button" className="btn-ghost text-sm" onClick={() => setRemind(null)}>Cancel</button>
                <p className="w-full text-xs text-muted-rose">A Flow reminder to share the gift yourself at that moment. LLUVIA doesn&apos;t send it.</p>
              </form>
            )}
            {reminder.isSuccess && reminder.variables?.id === g.id && <p role="status" className="text-sm text-[#1B6B3A]">Reminder added to <Link href="/app/flow" className="underline">Flow</Link>.</p>}
          </li>
        ))}
      </ul>
      <ConfirmDialog open={deleting !== null} danger busy={remove.isPending} title="Delete this gift?" confirmLabel="Delete"
        body="Its link stops working. The entry in your gift history stays." onConfirm={() => deleting && remove.mutate(deleting.id)} onCancel={() => setDeleting(null)} />
    </div>
  );
}

function Ideas() {
  const qc = useQueryClient();
  const status = useGiftStatus();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [contactId, setContactId] = useState("");
  const [occasion, setOccasion] = useState("birthday");
  const [budget, setBudget] = useState<PriceBand | "">("");
  const [useDetails, setUseDetails] = useState(true);
  const [notes, setNotes] = useState("");
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const catalogue = useMutation({ mutationFn: () => api.gifts.suggestions({ contact_id: contactId || undefined, occasion, budget: budget || undefined }) });
  const ai = useMutation({ mutationFn: () => api.gifts.recommend({ contact_id: contactId || null, occasion, budget: budget || null, notes, use_contact_details: useDetails }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["celebrations", "gift-status"] }) });
  const keep = useMutation({
    mutationFn: (s: GiftSuggestion & { source: "suggestion" | "recommendation" }) => api.gifts.createIdea({
      title: s.title, note: s.why, price_band: s.price_band, occasion, contact_id: contactId || null, source: s.source }),
    onSuccess: (i) => { setSaved(new Set(saved).add(i.title)); void invalidateCelebrations(qc); },
  });
  const st = status.data;
  const list = (items: GiftSuggestion[], source: "suggestion" | "recommendation") => (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2">
      {items.map((s) => (
        <li key={s.title} className="rounded-lg border border-muted-rose/15 bg-white p-4">
          <p className="font-medium text-deep-burgundy">{s.title}</p>
          <p className="text-sm text-charcoal/80">{s.why}</p>
          <p className="mt-1 text-xs text-muted-rose">{PRICE_BAND_LABELS[s.price_band]}</p>
          <button type="button" className="btn-ghost mt-2 !px-3 !py-1 text-sm" disabled={saved.has(s.title)} onClick={() => keep.mutate({ ...s, source })}>
            {saved.has(s.title) ? "Saved to wishlist" : "Save to wishlist"}</button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-5">
      <form className="card grid gap-4 p-5 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); catalogue.mutate(); }}>
        <div><label htmlFor="gi-c" className="label">For</label>
          <select id="gi-c" className="input" value={contactId} onChange={(e) => setContactId(e.target.value)}>
            <option value="">Anyone</option>{contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
          </select></div>
        <div><label htmlFor="gi-o" className="label">Occasion</label>
          <select id="gi-o" className="input" value={occasion} onChange={(e) => setOccasion(e.target.value)}>
            {OCCASIONS.map((o) => <option key={o} value={o}>{o[0].toUpperCase() + o.slice(1)}</option>)}
          </select></div>
        <div><label htmlFor="gi-b" className="label">Budget</label>
          <select id="gi-b" className="input" value={budget} onChange={(e) => setBudget(e.target.value as PriceBand | "")}>
            <option value="">Any</option>{(Object.keys(PRICE_BAND_LABELS) as PriceBand[]).map((b) => <option key={b} value={b}>{PRICE_BAND_LABELS[b]}</option>)}
          </select></div>
        <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-secondary" disabled={catalogue.isPending}>Show ideas</button>
          <p className="text-sm text-muted-rose">From LLUVIA&apos;s list of ideas, matched to the interests and gift preferences you saved for them. No AI, nothing leaves LLUVIA, and no shopping.</p>
        </div>
      </form>
      <FormError message={errorMessage(catalogue.error ?? keep.error)} />
      {catalogue.data && (
        <section aria-labelledby="cat-h">
          <h2 id="cat-h" className="font-display text-2xl text-deep-burgundy">Ideas</h2>
          {catalogue.data.used_interests.length > 0 && <p className="text-sm text-muted-rose">Matched to: {catalogue.data.used_interests.join(", ")}</p>}
          {catalogue.data.items.length === 0 ? <p className="mt-2 text-charcoal/80">Nothing in that budget for this occasion. Try “Any”.</p> : list(catalogue.data.items, "suggestion")}
        </section>
      )}

      <section aria-labelledby="ai-h" className="card space-y-3 p-5">
        <h2 id="ai-h" className="font-display text-2xl text-deep-burgundy">Personalised recommendations</h2>
        {!st ? null : !st.recommendations_on_plan ? <p className="text-charcoal/80">Part of <Link href="/app/settings#plan" className="underline">LLUVIA Plus</Link>.</p>
          : !st.ai_available ? <p className="text-charcoal/80">AI isn&apos;t set up on this server yet.</p> : (
          <>
            {st.ai_simulated && <p className="text-sm text-muted-rose">Development mode: no AI provider is connected, so these come from LLUVIA&apos;s fixed list (labelled “not AI”).</p>}
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={useDetails} onChange={(e) => setUseDetails(e.target.checked)} />
              <span>Use what I&apos;ve saved about them — only the details and memories you allowed for AI on their page. Your diary is never used.</span></label>
            <div><label htmlFor="ai-n" className="label">Anything else to consider? (optional)</label>
              <input id="ai-n" className="input" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. they just moved to a new flat" /></div>
            <button type="button" className="btn-primary" disabled={ai.isPending} onClick={() => ai.mutate()}>{ai.isPending ? "Thinking…" : "Recommend"}</button>
            <p className="text-xs text-muted-rose">Uses 1 of your AI assistance this month ({st.assist_usage.used} of {st.assist_usage.limit} used).</p>
            <FormError message={errorMessage(ai.error)} />
            {ai.data && (<>
              <DevNotice notice={ai.data.notice} />
              <ContextUsedNote used={ai.data.context_used} />
              {list(ai.data.items, "recommendation")}
            </>)}
          </>
        )}
      </section>
    </div>
  );
}

function Lists() {
  const qc = useQueryClient();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const ideas = useGiftIdeas("idea");
  const given = useGiftIdeas("given");
  const [title, setTitle] = useState("");
  const [contactId, setContactId] = useState("");
  const [band, setBand] = useState<PriceBand | "">("");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"idea" | "given">("idea");
  const refresh = () => void invalidateCelebrations(qc);
  const add = useMutation({ mutationFn: () => api.gifts.createIdea({ title: title.trim(), contact_id: contactId || null, price_band: band || null, url: url.trim() || null, status }),
    onSuccess: () => { setTitle(""); setUrl(""); refresh(); } });
  const mark = useMutation({ mutationFn: (i: GiftIdea) => api.gifts.updateIdea(i.id, { version: i.version, status: i.status === "idea" ? "given" : "idea" }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.gifts.removeIdea(id), onSuccess: refresh });
  const row = (i: GiftIdea) => (
    <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-muted-rose/15 bg-white p-3">
      <div className="min-w-0">
        <p className="font-medium text-deep-burgundy">{i.title}</p>
        <p className="text-sm text-muted-rose">{[i.contact_name, i.price_band ? PRICE_BAND_LABELS[i.price_band] : null, i.occasion, i.given_on ? `given ${new Date(`${i.given_on}T00:00`).toLocaleDateString()}` : null].filter(Boolean).join(" · ")}</p>
        {i.note && <p className="text-sm text-charcoal/80">{i.note}</p>}
        {i.url && <a href={i.url} target="_blank" rel="noopener noreferrer nofollow" className="text-sm text-metallic-crimson underline">Link<span className="sr-only"> (opens a new tab)</span></a>}
      </div>
      <div className="flex gap-1">
        {i.source !== "digital_gift" && <button type="button" className="btn-ghost !px-3 !py-1 text-sm" onClick={() => mark.mutate(i)}>{i.status === "idea" ? "Mark as given" : "Back to ideas"}</button>}
        <button type="button" className="btn-ghost !px-2 !py-1 text-[#A30E19]" aria-label={`Delete ${i.title}`} onClick={() => remove.mutate(i.id)}><Icons.trash className="h-4 w-4" /></button>
      </div>
    </li>
  );
  return (
    <div className="space-y-5">
      <form className="card grid gap-3 p-5 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate(); }}>
        <div className="sm:col-span-2"><label htmlFor="li-t" className="label">Gift</label><input id="li-t" className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} required /></div>
        <div><label htmlFor="li-c" className="label">For</label><select id="li-c" className="input" value={contactId} onChange={(e) => setContactId(e.target.value)}>
          <option value="">—</option>{contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}</select></div>
        <div><label htmlFor="li-b" className="label">Price</label><select id="li-b" className="input" value={band} onChange={(e) => setBand(e.target.value as PriceBand | "")}>
          <option value="">—</option>{(Object.keys(PRICE_BAND_LABELS) as PriceBand[]).map((b) => <option key={b} value={b}>{PRICE_BAND_LABELS[b]}</option>)}</select></div>
        <div><label htmlFor="li-s" className="label">List</label><select id="li-s" className="input" value={status} onChange={(e) => setStatus(e.target.value as "idea" | "given")}>
          <option value="idea">Wishlist</option><option value="given">Already given</option></select></div>
        <div className="flex items-end"><button type="submit" className="btn-secondary w-full !py-3" disabled={add.isPending || !title.trim()}>Add</button></div>
        <div className="sm:col-span-6"><label htmlFor="li-u" className="label">Link (optional, https)</label>
          <input id="li-u" className="input" maxLength={500} value={url} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} />
          <p className="mt-1 text-xs text-muted-rose">Saved for you only. LLUVIA doesn&apos;t visit it or buy anything.</p></div>
      </form>
      <FormError message={errorMessage(add.error ?? mark.error ?? remove.error)} />
      <section aria-labelledby="wl-h"><h2 id="wl-h" className="font-display text-2xl text-deep-burgundy">Wishlist</h2>
        {ideas.data?.length === 0 ? <p className="mt-1 text-sm text-muted-rose">No ideas saved yet.</p> : <ul className="mt-2 space-y-2">{ideas.data?.map(row)}</ul>}</section>
      <section aria-labelledby="hi-h"><h2 id="hi-h" className="font-display text-2xl text-deep-burgundy">Gift history</h2>
        <p className="text-sm text-muted-rose">Recommendations skip gifts already listed here for that person.</p>
        {given.data?.length === 0 ? <p className="mt-1 text-sm text-muted-rose">Nothing recorded yet.</p> : <ul className="mt-2 space-y-2">{given.data?.map(row)}</ul>}</section>
    </div>
  );
}

export default function GiftsPage() {
  const [tab, setTab] = useState<Tab>("gifts");
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="eyebrow">LLUVIA Gifts</p>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Small gestures, beautifully wrapped</h1>
        <p className="mt-2 max-w-2xl text-charcoal/75">Virtual gifts, ideas for real ones, and a record of what you&apos;ve given. LLUVIA doesn&apos;t sell or deliver physical gifts or take payments.</p>
      </header>
      <div role="tablist" aria-label="Gifts" className="flex flex-wrap gap-1 border-b border-muted-rose/15">
        {([["gifts", "Virtual gifts"], ["ideas", "Ideas"], ["lists", "Wishlist & history"]] as [Tab, string][]).map(([t, l]) => (
          <button key={t} type="button" role="tab" id={`gt-${t}`} aria-selected={tab === t} aria-controls={`gp-${t}`} onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === t ? "border-metallic-crimson text-metallic-crimson" : "border-transparent text-charcoal/70 hover:text-deep-burgundy"}`}>{l}</button>
        ))}
      </div>
      <div role="tabpanel" id={`gp-${tab}`} aria-labelledby={`gt-${tab}`}>
        {tab === "gifts" ? <VirtualGifts /> : tab === "ideas" ? <Ideas /> : <Lists />}
      </div>
    </div>
  );
}
