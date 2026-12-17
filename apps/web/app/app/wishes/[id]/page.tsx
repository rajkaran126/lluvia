"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ContextUsed, Greeting, GreetingTone, GreetingVersion, TransformRequest } from "@lluvia/contracts";
import { GREETING_LANGUAGES, GREETING_TONE_LABELS, GREETING_TONES } from "@lluvia/contracts";
import { isVersionConflict, newIdempotencyKey } from "@lluvia/api-client";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { AIUsageMeter, ContextUsedNote, DevNotice, GreetingControls, type GreetingSettings } from "@/components/wishes/GreetingControls";
import { ScheduleDialog } from "@/components/wishes/ScheduleDialog";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import {
  invalidateWishes, queryKeys, useAIStatus, useCards, useContact, useGreeting, useGreetingVersions, useJobs,
} from "@/lib/queries";
import {
  CHANGE_LABELS, copyText, formatInZone, isPlanError, languageLabel, mailtoUrl, occasionLabel, relativeTime,
  whatsappShareUrl,
} from "@/lib/wishes";
import { JOB_STATUS_LABELS } from "@lluvia/contracts";

type SaveState = "saved" | "saving" | "unsaved" | "error";

function ShareBar({ g, phone, email }: { g: Greeting; phone?: string; email?: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), []);
  const empty = !g.body.trim();
  const subject = `${occasionLabel(g.occasion, g.custom_occasion)} wishes`;
  return (
    <section aria-labelledby="share-title" className="card p-5">
      <h2 id="share-title" className="font-display text-xl text-deep-burgundy">Send it yourself</h2>
      <p className="mt-1 text-sm text-muted-rose">Opens WhatsApp or your email app with the text filled in. You choose the chat and press send there.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled={empty}
          onClick={async () => { setCopied(await copyText(g.body)); setTimeout(() => setCopied(false), 2000); }}>
          <Icons.copy className="h-4 w-4" />{copied ? "Copied" : "Copy"}
        </button>
        {empty ? (
          <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled><Icons.chat className="h-4 w-4" />WhatsApp</button>
        ) : (
          <a className="btn-secondary px-4 py-2 text-sm" href={whatsappShareUrl(g.body, phone)} target="_blank" rel="noopener noreferrer">
            <Icons.chat className="h-4 w-4" />WhatsApp<span className="sr-only"> (opens WhatsApp)</span>
          </a>
        )}
        {empty ? (
          <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled><Icons.mail className="h-4 w-4" />Email</button>
        ) : (
          <a className="btn-secondary px-4 py-2 text-sm" href={mailtoUrl(g.body, subject, email)}>
            <Icons.mail className="h-4 w-4" />Email<span className="sr-only"> (opens your email app)</span>
          </a>
        )}
        {canShare && (
          <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled={empty}
            onClick={() => navigator.share({ text: g.body }).catch(() => {})}>
            <Icons.share className="h-4 w-4" />More…
          </button>
        )}
      </div>
      <p role="status" aria-live="polite" className="sr-only">{copied ? "Copied to clipboard" : ""}</p>
    </section>
  );
}

function VersionHistory({ g, versions, onRestore, busy }: {
  g: Greeting; versions: GreetingVersion[]; onRestore: (v: GreetingVersion) => void; busy: boolean;
}) {
  const [compare, setCompare] = useState<string | null>(null);
  return (
    <ol className="mt-3 space-y-2">
      {versions.map((v) => {
        const current = v.body === g.body;
        const open = compare === v.id;
        return (
          <li key={v.id} className="rounded-lg border border-muted-rose/15 bg-white/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <span className="font-medium text-deep-burgundy">
                  {v.provider === "dev" ? "Development sample text" : CHANGE_LABELS[v.change] ?? v.change}
                </span>
                <span className="text-muted-rose"> · {relativeTime(v.created_at)} · {languageLabel(v.language)}</span>
                {current && <span className="chip ml-2">Current</span>}
              </span>
              <span className="flex gap-1">
                <button type="button" className="btn-ghost px-3 py-1" aria-expanded={open} onClick={() => setCompare(open ? null : v.id)}>
                  {open ? "Hide" : "Compare"}
                </button>
                {!current && (
                  <button type="button" className="btn-ghost px-3 py-1" disabled={busy} onClick={() => onRestore(v)}>Restore</button>
                )}
              </span>
            </div>
            {open && (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-rose">This version</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{v.body}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-rose">Now</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{g.body || "—"}</p>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export default function GreetingEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const greeting = useGreeting(id);
  const ai = useAIStatus();
  const [showHistory, setShowHistory] = useState(false);
  const versions = useGreetingVersions(id, showHistory);
  const contact = useContact(greeting.data?.contact_id ?? null);
  const cards = useCards(id);
  const jobs = useJobs({ active: true });

  const [text, setText] = useState("");
  const [save, setSave] = useState<SaveState>("saved");
  const [conflictNote, setConflictNote] = useState(false);
  const loaded = useRef<string | null>(null);
  const latest = useRef<Greeting | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [contextUsed, setContextUsed] = useState<ContextUsed | null>(null);
  const [translateTo, setTranslateTo] = useState("hi");
  const [toneTo, setToneTo] = useState<GreetingTone>("poetic");
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [settings, setSettings] = useState<GreetingSettings | null>(null);
  const [variations, setVariations] = useState<GreetingVersion[] | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [templateTitle, setTemplateTitle] = useState<string | null>(null);
  const [templateSaved, setTemplateSaved] = useState(false);

  const accept = useCallback((g: Greeting, replaceText = true) => {
    latest.current = g;
    qc.setQueryData(queryKeys.greeting(g.id), g);
    if (replaceText) setText(g.body);
  }, [qc]);

  useEffect(() => {
    if (greeting.data && loaded.current !== greeting.data.id) {
      loaded.current = greeting.data.id;
      accept(greeting.data);
    } else if (greeting.data && latest.current && greeting.data.version > latest.current.version && save === "saved") {
      accept(greeting.data);
    }
  }, [greeting.data, accept, save]);

  const persist = useCallback(async (body: string) => {
    const cur = latest.current;
    if (!cur || body === cur.body) { setSave("saved"); return; }
    setSave("saving");
    try {
      const g = await api.greetings.update(cur.id, { version: cur.version, body });
      accept(g, false);
      setSave("saved");
      void qc.invalidateQueries({ queryKey: ["wishes", "versions", cur.id] });
    } catch (err) {
      if (isVersionConflict(err)) {
        accept(err.details.current as Greeting);
        setConflictNote(true);
        setSave("saved");
      } else {
        setSave("error");
      }
    }
  }, [accept, qc]);

  const onType = (v: string) => {
    setText(v);
    setSave("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(v), 900);
  };

  // Opened from a "time to send" reminder: go straight to sharing.
  const greetingLoaded = Boolean(greeting.data);
  useEffect(() => {
    if (greetingLoaded && new URLSearchParams(window.location.search).get("share") === "1") {
      document.getElementById("share-title")?.scrollIntoView({ block: "center" });
    }
  }, [greetingLoaded]);

  // Save before leaving the page.
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (save === "unsaved" || save === "saving") e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save]);

  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    await persist(text);
  };

  const patch = useMutation({
    mutationFn: async (p: Partial<Greeting>) => {
      await flush();
      return api.greetings.update(latest.current!.id, { version: latest.current!.version, ...p } as never);
    },
    onSuccess: (g) => { accept(g, false); void invalidateWishes(qc); },
    onError: (e) => { if (isVersionConflict(e)) accept(e.details.current as Greeting); },
  });

  const transform = useMutation({
    mutationFn: async (req: Omit<TransformRequest, "version">) => {
      await flush();
      return api.greetings.transform(latest.current!.id, { ...req, version: latest.current!.version });
    },
    onSuccess: (out) => {
      accept(out.greeting);
      setNotice(out.notice);
      qc.setQueryData(queryKeys.aiStatus, (s: unknown) => (s ? { ...(s as object), usage: out.usage } : s));
      void invalidateWishes(qc);
    },
    onError: (e) => { if (isVersionConflict(e)) { accept(e.details.current as Greeting); setConflictNote(true); } },
  });

  const rewriteKey = useRef<string | null>(null);
  const rewrite = useMutation({
    mutationFn: async () => {
      await flush();
      const g = latest.current!;
      const s = settings!;
      rewriteKey.current ??= newIdempotencyKey();
      return api.greetings.generate({
        greeting_id: g.id, contact_id: g.contact_id, occasion_id: g.occasion_id, occasion: s.occasion,
        custom_occasion: s.occasion === "custom" ? s.custom_occasion.trim() || null : null, language: s.language,
        tone: s.tone, length: s.length, options: s.options, recipient_name: g.recipient_name, count: 3,
      }, rewriteKey.current);
    },
    onSuccess: (out) => {
      rewriteKey.current = null;
      accept(out.greeting);
      setVariations(out.variations);
      setNotice(out.notice);
      setContextUsed(out.context_used);
      setRewriteOpen(false);
      qc.setQueryData(queryKeys.aiStatus, (s: unknown) => (s ? { ...(s as object), usage: out.usage } : s));
      void invalidateWishes(qc);
    },
    onError: (e) => { if ((e as { status?: number }).status) rewriteKey.current = null; },
  });

  const restore = useMutation({
    mutationFn: async (v: GreetingVersion) => { await flush(); return api.greetings.restore(latest.current!.id, v.id); },
    onSuccess: (g) => { accept(g); void invalidateWishes(qc); },
  });

  const remove = useMutation({
    mutationFn: () => api.greetings.remove(id),
    onSuccess: () => { void invalidateWishes(qc); router.push("/app/wishes"); },
  });

  const saveTemplate = useMutation({
    mutationFn: async (title: string) => { await flush(); return api.templates.save({ kind: "greeting", title, greeting_id: id }); },
    onSuccess: () => { setTemplateTitle(null); setTemplateSaved(true); void invalidateWishes(qc); },
  });

  if (greeting.isError) {
    return (
      <div className="mx-auto max-w-xl pt-16 text-center">
        <h1 className="font-display text-3xl text-deep-burgundy">This greeting isn&apos;t here</h1>
        <p className="mt-2 text-charcoal/75">It may have been deleted on another device.</p>
        <Link href="/app/wishes" className="btn-primary mt-6">Back to Wishes</Link>
      </div>
    );
  }
  const g = latest.current ?? greeting.data;
  if (!g) return <div className="mx-auto h-96 max-w-5xl animate-pulse rounded-xl bg-white/60" />;

  const aiReady = ai.data?.available ?? false;
  const simulated = ai.data?.simulated ?? false;
  const busy = transform.isPending || rewrite.isPending || restore.isPending;
  const who = g.contact_name ?? g.recipient_name;
  const myJobs = (jobs.data ?? []).filter((j) => j.greeting_id === g.id);
  const aiErr = transform.error ?? rewrite.error;

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/app/wishes" className="btn-ghost -ml-4 mb-2"><Icons.arrowRight className="h-4 w-4 rotate-180" />Wishes</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">{occasionLabel(g.occasion, g.custom_occasion)} · {languageLabel(g.language)} · {GREETING_TONE_LABELS[g.tone]}</p>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">{who ? `For ${who}` : "Greeting"}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-ghost" aria-pressed={g.is_favourite} disabled={patch.isPending}
            onClick={() => patch.mutate({ is_favourite: !g.is_favourite })}>
            <Icons.star className={`h-5 w-5 ${g.is_favourite ? "fill-current text-metallic-crimson" : ""}`} />
            {g.is_favourite ? "Favourite" : "Add to favourites"}
          </button>
          <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setDeleting(true)} aria-label="Delete greeting">
            <Icons.trash className="h-5 w-5" />
          </button>
        </div>
      </div>

      {conflictNote && (
        <p role="status" className="mt-4 rounded-lg border border-metallic-rose-gold/40 bg-soft-blush/60 px-4 py-2.5 text-sm text-deep-burgundy">
          This greeting was changed on another device, so we loaded the latest text. Your earlier wording is in History.
          <button type="button" className="ml-2 underline" onClick={() => setConflictNote(false)}>Dismiss</button>
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <section className="card p-5" aria-labelledby="text-label">
            <div className="flex items-center justify-between">
              <label id="text-label" htmlFor="greeting-text" className="font-display text-xl text-deep-burgundy">Your greeting</label>
              <span role="status" aria-live="polite" className={`text-xs ${save === "error" ? "text-[#A30E19]" : "text-muted-rose"}`}>
                {save === "saving" ? "Saving…" : save === "unsaved" ? "Editing…" : save === "error" ? "Not saved — check your connection" : "Saved"}
              </span>
            </div>
            <textarea id="greeting-text" value={text} onChange={(e) => onType(e.target.value)} onBlur={() => void flush()}
              maxLength={4000} dir="auto" placeholder="Write your message…"
              className="mt-3 min-h-[260px] w-full resize-y rounded-lg border border-muted-rose/20 bg-white px-4 py-3 font-display text-[19px] leading-relaxed text-charcoal focus:border-metallic-crimson focus:outline-none focus:ring-2 focus:ring-metallic-crimson/20" />
            <div className="mt-1 flex justify-between text-xs text-muted-rose">
              <span>{save === "error" && <button type="button" className="underline" onClick={() => void flush()}>Try saving again</button>}</span>
              <span>{text.length} / 4000{text.length > 900 ? " · too long for automated WhatsApp (900)" : ""}</span>
            </div>
            <DevNotice notice={notice} />
            <ContextUsedNote used={contextUsed} />
          </section>

          {variations && variations.length > 1 && (
            <section aria-labelledby="var-title" className="card p-5">
              <div className="flex items-center justify-between">
                <h2 id="var-title" className="font-display text-xl text-deep-burgundy">New versions</h2>
                <button type="button" className="btn-ghost px-3 py-1" onClick={() => setVariations(null)}>Close</button>
              </div>
              <ol className="mt-3 space-y-3">
                {variations.map((v, i) => (
                  <li key={v.id} className="rounded-lg border border-muted-rose/15 bg-white/70 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-rose">Version {i + 1}{v.body === g.body ? " · in use" : ""}</p>
                    <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{v.body}</p>
                    {v.body !== g.body && (
                      <button type="button" className="btn-ghost mt-2 px-3 py-1" disabled={busy} onClick={() => restore.mutate(v)}>Use this one</button>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <ShareBar g={{ ...g, body: text }} phone={contact.data?.phones[0]} email={contact.data?.emails[0]} />

          <section aria-labelledby="history-title" className="card p-5">
            <div className="flex items-center justify-between">
              <h2 id="history-title" className="font-display text-xl text-deep-burgundy">History</h2>
              <button type="button" className="btn-ghost px-3 py-1" aria-expanded={showHistory} onClick={() => setShowHistory((s) => !s)}>
                <Icons.history className="h-4 w-4" />{showHistory ? "Hide" : "Show versions"}
              </button>
            </div>
            {showHistory && (versions.data
              ? versions.data.length ? <VersionHistory g={{ ...g, body: text }} versions={versions.data} busy={busy} onRestore={(v) => restore.mutate(v)} />
                : <p className="mt-3 text-sm text-muted-rose">No earlier versions yet.</p>
              : <div className="mt-3 h-20 animate-pulse rounded-lg bg-soft-blush/50" />)}
            <FormError message={errorMessage(restore.error)} />
          </section>
        </div>

        <aside className="space-y-6">
          <section aria-labelledby="ai-title" className="card p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="ai-title" className="font-display text-xl text-deep-burgundy">AI help</h2>
              {simulated && <span className="chip-muted">Development</span>}
            </div>
            {ai.data && <div className="mt-3"><AIUsageMeter usage={ai.data.usage} label="Used this month" /></div>}
            {!aiReady ? (
              <p className="mt-3 text-sm text-muted-rose">AI writing isn&apos;t set up on this server yet.</p>
            ) : (
              <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="translate-to" className="text-sm font-medium text-deep-burgundy">Translate</label>
                  <div className="mt-1 flex gap-2">
                    <select id="translate-to" className="input-sm min-w-0 flex-1" value={translateTo} onChange={(e) => setTranslateTo(e.target.value)}>
                      {GREETING_LANGUAGES.filter((l) => l.code !== g.language).map((l) => (
                        <option key={l.code} value={l.code}>{l.code === "en" ? l.label : `${l.label} · ${l.native}`}</option>
                      ))}
                    </select>
                    <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled={busy || !text.trim() || simulated}
                      onClick={() => transform.mutate({ action: "translate", language: translateTo })}>Go</button>
                  </div>
                </div>
                <div>
                  <label htmlFor="tone-to" className="text-sm font-medium text-deep-burgundy">Change tone</label>
                  <div className="mt-1 flex gap-2">
                    <select id="tone-to" className="input-sm min-w-0 flex-1" value={toneTo} onChange={(e) => setToneTo(e.target.value as GreetingTone)}>
                      {GREETING_TONES.filter((t) => t !== g.tone).map((t) => <option key={t} value={t}>{GREETING_TONE_LABELS[t]}</option>)}
                    </select>
                    <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled={busy || !text.trim() || simulated}
                      onClick={() => transform.mutate({ action: "tone", tone: toneTo })}>Go</button>
                  </div>
                </div>
                <button type="button" className="btn-secondary w-full py-2 text-sm" disabled={busy || !text.trim()}
                  onClick={() => transform.mutate({ action: "grammar" })}>Fix grammar &amp; spelling</button>
                <button type="button" className="btn-secondary w-full py-2 text-sm" disabled={busy} aria-expanded={rewriteOpen}
                  onClick={() => {
                    setSettings({ occasion: g.occasion, custom_occasion: g.custom_occasion ?? "", language: g.language, tone: g.tone, length: g.length, options: g.options });
                    setRewriteOpen((o) => !o);
                  }}>
                  <Icons.sparkle className="h-4 w-4" />Write new versions…
                </button>
                {simulated && <p className="text-xs text-muted-rose">Translate and tone need a connected AI provider.</p>}
                {busy && <p role="status" className="text-sm text-muted-rose">Working…</p>}
                <FormError message={errorMessage(aiErr)} />
                {isPlanError(aiErr) && <Link href="/app/settings#plan" className="text-sm text-metallic-crimson underline">See plans</Link>}
              </div>
            )}
          </section>

          <section aria-labelledby="schedule-title-side" className="card p-5">
            <h2 id="schedule-title-side" className="font-display text-xl text-deep-burgundy">Schedule</h2>
            {myJobs.length > 0 ? (
              <ul className="mt-3 space-y-2 text-sm">
                {myJobs.map((j) => (
                  <li key={j.id} className="rounded-lg bg-soft-blush/40 px-3 py-2">
                    <span className="font-medium text-deep-burgundy">{j.kind === "greeting_delivery" ? `Send by ${j.channel === "email" ? "email" : "WhatsApp"}` : "Reminder"}</span>
                    <span className="block text-muted-rose">{JOB_STATUS_LABELS[j.status]} · {formatInZone(j.next_run_at, j.timezone)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-muted-rose">Get a reminder to send it, or have LLUVIA send it at the right time.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn-primary px-5 py-2.5 text-sm" disabled={!text.trim()}
                onClick={async () => { await flush(); setScheduleOpen(true); }}>
                <Icons.clock className="h-4 w-4" />Schedule…
              </button>
              {myJobs.length > 0 && <Link href="/app/flow" className="btn-ghost">Manage in Flow</Link>}
            </div>
          </section>

          <section aria-labelledby="card-title" className="card p-5">
            <h2 id="card-title" className="font-display text-xl text-deep-burgundy">Card</h2>
            {cards.data && cards.data.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {cards.data.map((c) => (
                  <li key={c.id}><Link className="text-metallic-crimson underline" href={`/app/wishes/cards/${c.id}`}>{c.title}</Link></li>
                ))}
              </ul>
            )}
            <Link href={`/app/wishes/cards/new?greeting=${g.id}`} className="btn-secondary mt-3 px-4 py-2 text-sm">
              <Icons.image className="h-4 w-4" />Design a card with this text
            </Link>
          </section>

          <section aria-labelledby="more-title" className="card p-5">
            <h2 id="more-title" className="font-display text-xl text-deep-burgundy">Details</h2>
            <p className="mt-2 text-sm text-muted-rose">
              {g.source === "ai" ? (simulated ? "Started from development sample text — not AI." : "Written with AI — yours to edit.") : g.source === "template" ? "Started from a template." : "Written by you."}
            </p>
            {templateTitle === null ? (
              <button type="button" className="btn-ghost -ml-3 mt-2" disabled={!text.trim()} onClick={() => { setTemplateSaved(false); setTemplateTitle(""); }}>
                Save as my template
              </button>
            ) : (
              <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (templateTitle.trim()) saveTemplate.mutate(templateTitle.trim()); }}>
                <label htmlFor="tpl-title" className="sr-only">Template name</label>
                <input id="tpl-title" autoFocus className="input-sm min-w-0 flex-1" maxLength={80} placeholder="Template name"
                  value={templateTitle} onChange={(e) => setTemplateTitle(e.target.value)} />
                <button type="submit" className="btn-secondary px-4 py-2 text-sm" disabled={saveTemplate.isPending}>Save</button>
              </form>
            )}
            {templateSaved && <p role="status" className="mt-2 text-sm text-[#1B6B3A]">Saved to your templates. Names are replaced with a placeholder.</p>}
            <FormError message={errorMessage(saveTemplate.error ?? patch.error)} />
          </section>
        </aside>
      </div>

      {rewriteOpen && settings && (
        <section aria-labelledby="rewrite-title" className="card mt-6 p-6">
          <h2 id="rewrite-title" className="font-display text-2xl text-deep-burgundy">Write new versions</h2>
          <p className="mt-1 text-sm text-muted-rose">Replaces the text with three new versions. Your current text stays in History.</p>
          <div className="mt-4"><GreetingControls value={settings} onChange={setSettings} idPrefix="rw" /></div>
          <div className="mt-5 flex gap-3">
            <button type="button" className="btn-primary" disabled={rewrite.isPending} onClick={() => rewrite.mutate()}>
              <Icons.sparkle className="h-4 w-4" />{rewrite.isPending ? "Writing…" : "Write three versions"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => setRewriteOpen(false)}>Cancel</button>
          </div>
        </section>
      )}

      <ScheduleDialog open={scheduleOpen} onClose={() => setScheduleOpen(false)} greeting={{ ...g, body: text }} contact={contact.data} />
      <ConfirmDialog open={deleting} title="Delete this greeting?" danger busy={remove.isPending} confirmLabel="Delete"
        body={<>The greeting and its history are removed. Cards made from it are kept.{remove.error ? <span className="mt-2 block text-[#A30E19]">{errorMessage(remove.error)}</span> : null}</>}
        onConfirm={() => remove.mutate()} onCancel={() => setDeleting(false)} />
    </div>
  );
}
