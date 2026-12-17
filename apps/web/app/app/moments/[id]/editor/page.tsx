"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isVersionConflict } from "@lluvia/api-client";
import type { MediaRef, Moment, MomentComponent, MomentComponentType, MomentUpdate } from "@lluvia/contracts";
import { MOMENT_COMPONENT_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { ResponsesPanel, SettingsPanel, SharePanel } from "@/components/moments/EditorPanels";
import { MomentRenderer } from "@/components/moments/MomentRenderer";
import { SectionForm, blankSection, sectionSummary } from "@/components/moments/SectionForms";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, queryKeys, useMoment, useMomentsStatus } from "@/lib/queries";

type Tab = "sections" | "settings" | "share" | "responses";
const ADDABLE = Object.keys(MOMENT_COMPONENT_LABELS) as MomentComponentType[];

export default function MomentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const query = useMoment(id);
  const status = useMomentsStatus();
  const [page, setPage] = useState<Moment | null>(null);
  const [media, setMedia] = useState<Record<string, MediaRef>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("sections");
  const [adding, setAdding] = useState<MomentComponentType>("letter");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "pending" | "error">("saved");
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [showPreview, setShowPreview] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<Moment | null>(null);
  const pendingPatch = useRef<Omit<MomentUpdate, "version">>({});

  useEffect(() => {
    if (query.data && !latest.current) {
      latest.current = query.data;
      setPage(query.data);
      setMedia(query.data.media);
    }
  }, [query.data]);

  const accept = useCallback((m: Moment) => {
    latest.current = m;
    setPage(m);
    setMedia((prev) => ({ ...prev, ...m.media }));
    void qc.invalidateQueries({ queryKey: queryKeys.moments() });
  }, [qc]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const cur = latest.current;
    const patch = pendingPatch.current;
    if (!cur || Object.keys(patch).length === 0) return;
    pendingPatch.current = {};
    setSaveState("saving");
    try {
      const m = await api.moments.update(cur.id, { version: cur.version, ...patch });
      // Keep any edits made while saving.
      const merged = Object.keys(pendingPatch.current).length ? { ...m, ...(pendingPatch.current.doc ? { doc: pendingPatch.current.doc } : {}) } as Moment : m;
      latest.current = merged;
      setPage(merged);
      setMedia((prev) => ({ ...prev, ...m.media }));
      setSaveError(null);
      setSaveState(Object.keys(pendingPatch.current).length ? "pending" : "saved");
      void qc.invalidateQueries({ queryKey: queryKeys.moments() });
    } catch (e) {
      if (isVersionConflict(e)) {
        const current = (e.details as { current: Moment }).current;
        latest.current = current;
        setPage(current);
        setNotice("This page was changed somewhere else, so we loaded the latest version. Your last change wasn't saved — please make it again.");
        setSaveState("saved");
      } else {
        pendingPatch.current = { ...patch, ...pendingPatch.current };
        setSaveError(e);
        setSaveState("error");
      }
    }
  }, [qc]);

  const save = useCallback((patch: Omit<MomentUpdate, "version">, immediate = false) => {
    const cur = latest.current;
    if (!cur) return;
    pendingPatch.current = { ...pendingPatch.current, ...patch };
    const next = { ...cur, ...patch } as Moment;
    latest.current = next;
    setPage(next);
    setSaveState("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), immediate ? 0 : 800);
  }, [flush]);

  useEffect(() => () => { void flush(); }, [flush]);

  const publish = useMutation({
    mutationFn: async () => { await flush(); return api.moments.publish(id); },
    onSuccess: (r) => { accept(r.moment); setTab("share"); void invalidateCelebrations(qc); },
  });
  const preview = useMutation({ mutationFn: async () => { await flush(); return api.moments.previewLink(id); },
    onSuccess: (r) => { window.open(r.url, "_blank", "noopener,noreferrer"); } });

  if (query.isError) return <div className="mx-auto max-w-xl pt-10"><FormError message={errorMessage(query.error)} /><Link href="/app/moments" className="btn-secondary mt-4">Back</Link></div>;
  if (!page) return <div className="h-64 animate-pulse rounded-xl bg-soft-blush/50" />;

  const comps = page.doc.components;
  const setComps = (components: MomentComponent[]) => save({ doc: { version: 1, components } });
  const update = (c: MomentComponent) => setComps(comps.map((x) => (x.id === c.id ? c : x)));
  const moveSection = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= comps.length) return;
    const next = [...comps];
    [next[i], next[j]] = [next[j], next[i]];
    setComps(next);
  };
  const addSection = () => {
    const c = blankSection(adding);
    setComps([...comps, c]);
    setOpen(c.id);
  };
  const live = page.status === "published";
  const u = status.data?.usage;
  const firstPublish = page.published_at === null;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/app/moments" className="text-sm text-metallic-crimson hover:underline">← Surprise pages</Link>
        <span className={live ? "chip-strong" : "chip-muted"}>{live ? (page.has_unpublished_changes ? "Live · unpublished changes" : "Live") : page.status === "unpublished" ? "Unpublished" : "Draft"}</span>
        <span className="text-sm text-muted-rose" role="status" aria-live="polite">
          {saveState === "saving" ? "Saving…" : saveState === "pending" ? "Editing…" : saveState === "error" ? "Not saved" : "Saved"}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn-ghost text-sm xl:hidden" onClick={() => setShowPreview(!showPreview)} aria-expanded={showPreview}>
            {showPreview ? "Hide preview" : "Show preview"}</button>
          <button type="button" className="btn-ghost text-sm" disabled={preview.isPending} onClick={() => preview.mutate()}>
            <Icons.external className="h-4 w-4" />Preview in a new tab</button>
          {(!live || page.has_unpublished_changes) && (
            <button type="button" className="btn-primary !py-2 text-sm" disabled={publish.isPending || page.publish_problems.length > 0}
              onClick={() => publish.mutate()} aria-describedby="publish-help">
              {publish.isPending ? "Publishing…" : live ? "Publish changes" : "Publish"}</button>
          )}
        </div>
      </header>

      <div>
        <label htmlFor="m-title" className="sr-only">Page title (only you see this)</label>
        <input id="m-title" className="w-full bg-transparent font-display text-3xl text-deep-burgundy focus:outline-none" value={page.title} maxLength={80}
          onChange={(e) => save({ title: e.target.value || "Untitled" })} />
        <p id="publish-help" className="mt-1 text-sm text-muted-rose">
          {page.publish_problems.length > 0 ? `Before publishing: ${page.publish_problems.join(" ")}`
            : firstPublish && u ? `Publishing uses 1 of your ${u.limit} surprise pages this month (${u.used} used). Later updates are free.`
            : "Changes stay in your draft until you publish them."}
        </p>
      </div>
      {notice && <p role="alert" className="rounded-lg bg-[#FFF4E5] px-4 py-3 text-sm text-[#8A4B00]">{notice} <button type="button" className="underline" onClick={() => setNotice(null)}>Dismiss</button></p>}
      <FormError message={errorMessage(saveError ?? publish.error ?? preview.error)} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-4">
          <div role="tablist" aria-label="Editor" className="flex flex-wrap gap-1 border-b border-muted-rose/15">
            {(["sections", "settings", "share", "responses"] as Tab[]).map((t) => (
              <button key={t} role="tab" type="button" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`}
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === t ? "border-metallic-crimson text-metallic-crimson" : "border-transparent text-charcoal/70 hover:text-deep-burgundy"}`}>
                {t === "sections" ? "Sections" : t === "settings" ? "Settings" : t === "share" ? "Share" : `Responses${page.pending_messages ? ` (${page.pending_messages})` : ""}`}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="card p-5">
            {tab === "sections" && (
              <div className="space-y-3">
                <ol className="space-y-2">
                  {comps.map((c, i) => (
                    <li key={c.id} className={`rounded-lg border ${open === c.id ? "border-metallic-crimson/50 bg-white" : "border-muted-rose/15 bg-white/70"}`}>
                      <div className="flex items-center gap-2 px-3 py-2">
                        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open === c.id}
                          aria-controls={`sec-${c.id}`} onClick={() => setOpen(open === c.id ? null : c.id)}>
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-rose">{i + 1}</span>
                          <span className="min-w-0">
                            <span className="block font-medium text-deep-burgundy">{MOMENT_COMPONENT_LABELS[c.type]}{c.hidden ? " (hidden)" : ""}</span>
                            <span className="block truncate text-sm text-muted-rose">{sectionSummary(c)}</span>
                          </span>
                        </button>
                        <button type="button" className="btn-ghost !px-2 !py-1" disabled={i === 0} onClick={() => moveSection(i, -1)} aria-label={`Move ${MOMENT_COMPONENT_LABELS[c.type]} up`}>↑</button>
                        <button type="button" className="btn-ghost !px-2 !py-1" disabled={i === comps.length - 1} onClick={() => moveSection(i, 1)} aria-label={`Move ${MOMENT_COMPONENT_LABELS[c.type]} down`}>↓</button>
                        <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => update({ ...c, hidden: !c.hidden })}
                          aria-pressed={Boolean(c.hidden)} aria-label={`${c.hidden ? "Show" : "Hide"} ${MOMENT_COMPONENT_LABELS[c.type]}`}>{c.hidden ? "Show" : "Hide"}</button>
                        <button type="button" className="btn-ghost !px-2 !py-1 text-[#A30E19]" onClick={() => setComps(comps.filter((x) => x.id !== c.id))}
                          aria-label={`Remove ${MOMENT_COMPONENT_LABELS[c.type]}`}><Icons.trash className="h-4 w-4" /></button>
                      </div>
                      {open === c.id && (
                        <div id={`sec-${c.id}`} className="border-t border-muted-rose/15 px-4 py-4">
                          <SectionForm c={c} onChange={update} media={media} onMedia={(k, ref) => setMedia((m) => ({ ...m, [k]: ref }))} />
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
                {comps.length < 30 ? (
                  <div className="flex flex-wrap items-end gap-2 pt-2">
                    <div>
                      <label htmlFor="add-type" className="label">Add a section</label>
                      <select id="add-type" className="input" value={adding} onChange={(e) => setAdding(e.target.value as MomentComponentType)}>
                        {ADDABLE.map((t) => <option key={t} value={t}>{MOMENT_COMPONENT_LABELS[t]}</option>)}
                      </select>
                    </div>
                    <button type="button" className="btn-secondary !py-3" onClick={addSection}><Icons.plus className="h-4 w-4" />Add</button>
                  </div>
                ) : <p className="text-sm text-muted-rose">A page can have up to 30 sections.</p>}
                <p className="text-xs text-muted-rose">Hidden sections stay in your draft and are never published.</p>
              </div>
            )}
            {tab === "settings" && <SettingsPanel page={page} save={(p) => save(p, true)} onPage={accept} />}
            {tab === "share" && <SharePanel page={page} onPage={accept} />}
            {tab === "responses" && <ResponsesPanel page={page} />}
          </div>
        </div>

        <aside aria-label="Live preview" className={`${showPreview ? "" : "hidden"} xl:block`}>
          <div className="sticky top-4">
            <p className="mb-2 text-sm text-muted-rose">Live preview of your draft</p>
            <div className="h-[75vh] overflow-auto rounded-2xl border border-muted-rose/20 shadow-soft">
              <MomentRenderer doc={page.doc} theme={page.theme} media={media} mode="editor" embedded />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
