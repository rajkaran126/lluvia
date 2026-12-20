"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Contribution, Moment, MomentUpdate } from "@lluvia/contracts";
import { MOMENT_THEMES } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { queryKeys, useContacts, useContributions, useMomentStats } from "@/lib/queries";

const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function SettingsPanel({ page, save, onPage }: { page: Moment; save: (p: Omit<MomentUpdate, "version">) => void;
  onPage: (m: Moment) => void }) {
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [password, setPassword] = useState("");
  const [shareTitle, setShareTitle] = useState(page.share_title ?? "");
  const [shareDesc, setShareDesc] = useState(page.share_description ?? "");
  const pw = useMutation({
    mutationFn: (p: string | null) => api.moments.setPassword(page.id, p),
    onSuccess: (m) => { onPage(m); setPassword(""); },
  });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ms-theme" className="label">Look</label>
          <select id="ms-theme" className="input" value={page.theme} onChange={(e) => save({ theme: e.target.value as Moment["theme"] })}>
            {MOMENT_THEMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ms-contact" className="label">For (only you see this)</label>
          <select id="ms-contact" className="input" value={page.contact_id ?? ""} onChange={(e) => save({ contact_id: e.target.value || null })}>
            <option value="">No one in particular</option>
            {contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
          </select>
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="font-medium text-deep-burgundy">Link preview</legend>
        <p className="text-sm text-muted-rose">What chat apps show when you paste the link. By default it says “A surprise for you”, so nothing is given away.</p>
        <div>
          <label htmlFor="ms-st" className="label">Preview title</label>
          <input id="ms-st" className="input" maxLength={80} value={shareTitle} placeholder="A surprise for you"
            onChange={(e) => setShareTitle(e.target.value)} onBlur={() => shareTitle !== (page.share_title ?? "") && save({ share_title: shareTitle })} />
        </div>
        <div>
          <label htmlFor="ms-sd" className="label">Preview description</label>
          <input id="ms-sd" className="input" maxLength={160} value={shareDesc} placeholder="Someone made you something special on LLUVIA."
            onChange={(e) => setShareDesc(e.target.value)} onBlur={() => shareDesc !== (page.share_description ?? "") && save({ share_description: shareDesc })} />
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-medium text-deep-burgundy">Who can open it, and when</legend>
        <div>
          <label htmlFor="ms-pw" className="label">{page.has_password ? "Change password" : "Password (optional)"}</label>
          <div className="flex flex-wrap gap-2">
            <input id="ms-pw" type="password" className="input max-w-xs" minLength={4} maxLength={64} autoComplete="new-password"
              value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="ms-pw-h" />
            <button type="button" className="btn-secondary !px-4 !py-2 text-sm" disabled={password.length < 4 || pw.isPending} onClick={() => pw.mutate(password)}>
              {page.has_password ? "Change" : "Set password"}
            </button>
            {page.has_password && <button type="button" className="btn-ghost text-sm" disabled={pw.isPending} onClick={() => pw.mutate(null)}>Remove password</button>}
          </div>
          <p id="ms-pw-h" className="mt-1 text-xs text-muted-rose">
            {page.has_password ? "A password is set. " : ""}At least 4 characters. Tell the person yourself — LLUVIA doesn&apos;t send it. Changing it signs out everyone who opened the page.
          </p>
          <FormError message={errorMessage(pw.error)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ms-unlock" className="label">Opens at (optional)</label>
            <input id="ms-unlock" type="datetime-local" className="input" value={toLocal(page.unlock_at)}
              onChange={(e) => save({ unlock_at: fromLocal(e.target.value) })} />
            <p className="mt-1 text-xs text-muted-rose">Before then, visitors see only a countdown.</p>
          </div>
          <div>
            <label htmlFor="ms-exp" className="label">Closes at (optional)</label>
            <input id="ms-exp" type="datetime-local" className="input" value={toLocal(page.expires_at)}
              onChange={(e) => save({ expires_at: fromLocal(e.target.value) })} />
            <p className="mt-1 text-xs text-muted-rose">After this, the link shows that the surprise has ended.</p>
          </div>
        </div>
      </fieldset>

      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1" checked={page.analytics_enabled} onChange={(e) => save({ analytics_enabled: e.target.checked })} />
        <span>
          <span className="font-medium text-deep-burgundy">Count visits (anonymous)</span>
          <span className="block text-sm text-muted-rose">Daily totals only — opens, candles blown, gifts unwrapped. No names, IP addresses or cookies. The page tells visitors, and browsers that ask not to be tracked aren&apos;t counted.</span>
        </span>
      </label>
    </div>
  );
}

export function TogetherInvites({ page }: { page: Moment }) {
  const qc = useQueryClient();
  const key = ["celebrations", "invites", page.id];
  const invites = useQuery({ queryKey: key, queryFn: () => api.moments.invites(page.id) });
  const [label, setLabel] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const create = useMutation({ mutationFn: () => api.moments.createInvite(page.id, { label: label.trim() }),
    onSuccess: (i) => { setFresh(i.url); setLabel(""); void qc.invalidateQueries({ queryKey: key }); } });
  const revoke = useMutation({ mutationFn: (inviteId: string) => api.moments.revokeInvite(page.id, inviteId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }) });
  const hasSection = page.doc.components.some((c) => c.type === "together");
  return (
    <div className="space-y-3 border-t border-muted-rose/15 pt-4">
      <h3 className="font-medium text-deep-burgundy">Invite people to add to it (Together)</h3>
      <p className="text-sm text-charcoal/80">Friends and family can add a message and a photo with a link — no account needed. You approve each one under Responses. {hasSection ? "" : "Add a “From all of us” section so approved ones appear on the page."}</p>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <label htmlFor="inv-label" className="sr-only">Who the link is for (only you see this)</label>
        <input id="inv-label" className="input-sm flex-1" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. College friends" />
        <button type="submit" className="btn-secondary !px-4 !py-2 text-sm" disabled={create.isPending}>Make an invite link</button>
      </form>
      {fresh && (
        <div role="status" className="space-y-1 rounded-lg bg-soft-blush/60 p-3 text-sm">
          <p className="font-medium text-deep-burgundy">Copy this link now — it won&apos;t be shown again.</p>
          <div className="flex gap-2"><input className="input-sm flex-1" readOnly value={fresh} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-ghost text-sm" onClick={() => void navigator.clipboard.writeText(fresh)}>Copy</button></div>
          <p className="text-xs text-muted-rose">Valid for 14 days, up to 50 contributions. You can revoke it any time.</p>
        </div>
      )}
      <FormError message={errorMessage(create.error ?? revoke.error)} />
      {(invites.data?.length ?? 0) > 0 && (
        <ul className="space-y-1 text-sm">
          {invites.data!.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2">
              <span>{i.label || "Invite link"} · {i.uses}/{i.max_uses} used · {i.revoked ? "revoked" : new Date(i.expires_at) < new Date() ? "expired" : `until ${new Date(i.expires_at).toLocaleDateString()}`}</span>
              {!i.revoked && <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => revoke.mutate(i.id)}>Revoke</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SharePanel({ page, onPage }: { page: Moment; onPage: (m: Moment) => void }) {
  const [copied, setCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const revoke = useMutation({ mutationFn: () => api.moments.revokeLink(page.id), onSuccess: (m) => { setConfirmRevoke(false); onPage(m); } });
  const unpublish = useMutation({ mutationFn: () => api.moments.unpublish(page.id), onSuccess: onPage });
  const url = page.public_url;
  if (!url) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-charcoal/80">{page.status === "unpublished" ? "This page is unpublished, so its link doesn't work. Publish it again to bring it back at the same link." : "Publish the page to get a link you can share."}</p>
        <TogetherInvites page={page} />
      </div>
    );
  }
  const text = `${page.share_title || "A surprise for you"} ${url}`;
  const copy = async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); };
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="share-url" className="label">Private link</label>
        <div className="flex gap-2">
          <input id="share-url" className="input" readOnly value={url} onFocus={(e) => e.target.select()} />
          <button type="button" className="btn-secondary !px-4 text-sm" onClick={copy}><Icons.copy className="h-4 w-4" />{copied ? "Copied" : "Copy"}</button>
        </div>
        <p className="mt-1 text-xs text-muted-rose" role="status">{copied ? "Link copied." : "Anyone with this link can open the page" + (page.has_password ? " if they know the password." : ".")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a className="btn-ghost text-sm" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          <Icons.chat className="h-4 w-4" />WhatsApp<span className="sr-only"> (opens WhatsApp)</span></a>
        <a className="btn-ghost text-sm" href={`mailto:?subject=${encodeURIComponent(page.share_title || "A surprise for you")}&body=${encodeURIComponent(url)}`}>
          <Icons.mail className="h-4 w-4" />Email</a>
        {typeof navigator !== "undefined" && "share" in navigator && (
          <button type="button" className="btn-ghost text-sm" onClick={() => void navigator.share({ title: page.share_title || "A surprise for you", url }).catch(() => undefined)}>
            <Icons.share className="h-4 w-4" />More…</button>
        )}
        <a className="btn-ghost text-sm" href={url} target="_blank" rel="noopener noreferrer"><Icons.external className="h-4 w-4" />Open<span className="sr-only"> (new tab)</span></a>
      </div>
      <p className="text-xs text-muted-rose">These open your own apps; LLUVIA doesn&apos;t send anything.</p>
      <div className="flex flex-wrap gap-2 border-t border-muted-rose/15 pt-4">
        <button type="button" className="btn-ghost text-sm" onClick={() => setConfirmRevoke(true)}>Replace the link</button>
        <button type="button" className="btn-ghost text-sm" disabled={unpublish.isPending} onClick={() => unpublish.mutate()}>Unpublish</button>
      </div>
      <FormError message={errorMessage(revoke.error ?? unpublish.error)} />
      <TogetherInvites page={page} />
      <ConfirmDialog open={confirmRevoke} title="Replace the link?" busy={revoke.isPending} confirmLabel="Replace link"
        body="The current link stops working straight away and anyone who had it can't open the page. You'll get a new link to share."
        onConfirm={() => revoke.mutate()} onCancel={() => setConfirmRevoke(false)} />
    </div>
  );
}

export function ResponsesPanel({ page }: { page: Moment }) {
  const qc = useQueryClient();
  const list = useContributions(page.id);
  const stats = useMomentStats(page.id, page.analytics_enabled);
  const refresh = () => { void qc.invalidateQueries({ queryKey: queryKeys.contributions(page.id) }); void qc.invalidateQueries({ queryKey: queryKeys.moments() }); };
  const moderate = useMutation({ mutationFn: ({ id, status }: { id: string; status: "approved" | "hidden" }) => api.moments.moderate(id, status), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.moments.removeContribution(id), onSuccess: refresh });
  const items = list.data ?? [];
  const wall = items.filter((i) => i.kind !== "rsvp");
  const rsvps = items.filter((i) => i.kind === "rsvp");
  const yes = rsvps.filter((r) => r.rsvp_response === "yes");
  const headcount = yes.reduce((n, r) => n + 1 + (r.guests ?? 0), 0);
  const row = (c: Contribution) => (
    <li key={c.id} className="rounded-lg border border-muted-rose/15 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-deep-burgundy">{c.name}{c.kind === "rsvp" && ` — ${c.rsvp_response === "yes" ? "Coming" : c.rsvp_response === "no" ? "Can't come" : "Maybe"}${c.guests ? ` +${c.guests}` : ""}`}</p>
          {c.kind === "together" && <span className="chip-muted mb-1">Together</span>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.photo_url && <img src={c.photo_url} alt={`Photo from ${c.name}`} className="my-2 h-32 w-32 rounded-md object-cover" />}
          {c.message && <p className="whitespace-pre-line text-sm text-charcoal/85">{c.message}</p>}
          <p className="text-xs text-muted-rose">{new Date(c.created_at).toLocaleString()}{c.kind !== "rsvp" ? ` · ${c.status === "pending" ? "Waiting for approval" : c.status === "approved" ? "Shown on the page" : "Hidden"}` : ""}</p>
        </div>
        <div className="flex gap-1">
          {c.kind !== "rsvp" && c.status !== "approved" && <button type="button" className="btn-secondary !px-3 !py-1 text-sm" onClick={() => moderate.mutate({ id: c.id, status: "approved" })}>Approve</button>}
          {c.kind !== "rsvp" && c.status === "approved" && <button type="button" className="btn-ghost !px-3 !py-1 text-sm" onClick={() => moderate.mutate({ id: c.id, status: "hidden" })}>Hide</button>}
          <button type="button" className="btn-ghost !px-2 !py-1 text-[#A30E19]" aria-label={`Delete ${c.kind === "rsvp" ? "RSVP" : "message"} from ${c.name}`} onClick={() => remove.mutate(c.id)}><Icons.trash className="h-4 w-4" /></button>
        </div>
      </div>
    </li>
  );
  return (
    <div className="space-y-5">
      <FormError message={errorMessage(list.error ?? moderate.error ?? remove.error)} />
      <section aria-labelledby="resp-wall">
        <h3 id="resp-wall" className="font-medium text-deep-burgundy">Messages ({wall.length})</h3>
        {wall.length === 0 ? <p className="mt-1 text-sm text-muted-rose">No messages yet.</p> : <ul className="mt-2 space-y-2">{wall.map(row)}</ul>}
      </section>
      <section aria-labelledby="resp-rsvp">
        <h3 id="resp-rsvp" className="font-medium text-deep-burgundy">RSVPs ({rsvps.length}){yes.length > 0 && ` · ${headcount} coming including guests`}</h3>
        {rsvps.length === 0 ? <p className="mt-1 text-sm text-muted-rose">No replies yet.</p> : <ul className="mt-2 space-y-2">{rsvps.map(row)}</ul>}
      </section>
      {page.analytics_enabled && (
        <section aria-labelledby="resp-stats">
          <h3 id="resp-stats" className="font-medium text-deep-burgundy">Last 30 days (anonymous)</h3>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            {([["view", "Opens"], ["candles", "Candles blown"], ["gift_opened", "Gifts unwrapped"], ["quiz_completed", "Quizzes finished"],
              ["hunt_completed", "Hunts finished"], ["finale", "Reached the end"]] as const).map(([k, l]) => (
              <div key={k} className="rounded-lg bg-soft-blush/50 px-3 py-2"><dt className="text-muted-rose">{l}</dt><dd className="text-lg font-semibold text-deep-burgundy">{stats.data?.totals[k] ?? 0}</dd></div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
