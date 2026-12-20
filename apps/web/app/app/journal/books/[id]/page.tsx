"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BookChapter, MemoryBook } from "@lluvia/contracts";
import { MOMENT_THEMES } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, queryKeys, useEntitlements } from "@/lib/queries";

const fmt = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" });

export default function BookPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const ent = useEntitlements();
  const render = useQuery({ queryKey: [...queryKeys.book(id), "render"], queryFn: () => api.books.render(id) });
  const [book, setBook] = useState<MemoryBook | null>(null);
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { if (render.data) setBook(render.data.book); }, [render.data]);
  const save = useMutation({
    mutationFn: (patch: Partial<MemoryBook> & { chapters?: BookChapter[] }) => api.books.update(id, { version: book!.version, ...patch }),
    onSuccess: (b) => { setBook(b); void render.refetch(); void invalidateAdvanced(qc); },
  });
  const remove = useMutation({ mutationFn: () => api.books.remove(id), onSuccess: () => { void invalidateAdvanced(qc); router.push("/app/journal/books"); } });
  const plus = ent.data?.features.premium_templates;
  const r = render.data;
  const chapters = book?.chapters ?? [];
  const moveCh = (i: number, d: -1 | 1) => { const n = [...chapters]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; save.mutate({ chapters: n }); };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Link href="/app/journal/books" className="text-sm text-metallic-crimson hover:underline">← Memory books</Link>
        <span className="flex-1" />
        <button type="button" className={mode === "read" ? "chip-strong !px-3.5 !py-1.5 !text-sm" : "chip-muted !px-3.5 !py-1.5 !text-sm"} aria-pressed={mode === "read"} onClick={() => setMode("read")}>Read</button>
        <button type="button" className={mode === "edit" ? "chip-strong !px-3.5 !py-1.5 !text-sm" : "chip-muted !px-3.5 !py-1.5 !text-sm"} aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>Edit</button>
        <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <FormError message={errorMessage(render.error ?? save.error ?? remove.error)} />
      {!r || !book ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : mode === "edit" ? (
        <div className="space-y-5">
          <div className="card grid gap-4 p-6 sm:grid-cols-2">
            <div><label htmlFor="bk-t" className="label">Title</label><input id="bk-t" className="input" maxLength={80} defaultValue={book.title} onBlur={(e) => e.target.value.trim() && e.target.value !== book.title && save.mutate({ title: e.target.value.trim() })} /></div>
            <div><label htmlFor="bk-s" className="label">Subtitle</label><input id="bk-s" className="input" maxLength={120} defaultValue={book.subtitle} onBlur={(e) => e.target.value !== book.subtitle && save.mutate({ subtitle: e.target.value })} /></div>
            <div><label htmlFor="bk-c" className="label">Cover</label>
              <select id="bk-c" className="input" value={book.cover} onChange={(e) => save.mutate({ cover: e.target.value as MemoryBook["cover"] })}>
                <option value="classic">Classic</option><option value="minimal">Minimal</option>
                <option value="floral" disabled={!plus}>Floral{plus ? "" : " (Plus)"}</option><option value="photo" disabled={!plus}>Photo{plus ? "" : " (Plus)"}</option></select></div>
            <div><label htmlFor="bk-th" className="label">Colours</label>
              <select id="bk-th" className="input" value={book.theme} onChange={(e) => save.mutate({ theme: e.target.value as MemoryBook["theme"] })}>
                {MOMENT_THEMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
            <div><label htmlFor="bk-l" className="label">Photo layout</label>
              <select id="bk-l" className="input" value={book.layout} onChange={(e) => save.mutate({ layout: e.target.value as MemoryBook["layout"] })}>
                <option value="single">One per row</option><option value="grid">Grid</option><option value="scrapbook" disabled={!plus}>Scrapbook{plus ? "" : " (Plus)"}</option></select></div>
            <label className="mt-7 flex items-center gap-2 text-sm"><input type="checkbox" checked={book.include_photos} onChange={(e) => save.mutate({ include_photos: e.target.checked })} />Include photos</label>
          </div>
          <section aria-labelledby="ch-h" className="space-y-3">
            <h2 id="ch-h" className="font-display text-2xl text-deep-burgundy">Chapters</h2>
            {chapters.map((ch, i) => (
              <div key={i} className="card space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`chn-${i}`} className="sr-only">Chapter {i + 1} title</label>
                  <input id={`chn-${i}`} className="input-sm flex-1" maxLength={80} defaultValue={ch.title}
                    onBlur={(e) => e.target.value.trim() && e.target.value !== ch.title && save.mutate({ chapters: chapters.map((c, k) => (k === i ? { ...c, title: e.target.value.trim() } : c)) })} />
                  <button type="button" className="btn-ghost !px-2" disabled={i === 0} onClick={() => moveCh(i, -1)} aria-label={`Move ${ch.title} up`}>↑</button>
                  <button type="button" className="btn-ghost !px-2" disabled={i === chapters.length - 1} onClick={() => moveCh(i, 1)} aria-label={`Move ${ch.title} down`}>↓</button>
                  <button type="button" className="btn-ghost !px-2 text-[#A30E19]" onClick={() => save.mutate({ chapters: chapters.filter((_, k) => k !== i) })} aria-label={`Remove chapter ${ch.title}`}>Remove</button>
                </div>
                <ul className="space-y-1 text-sm">
                  {r.chapters[i]?.entries.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{fmt(e.date)} — {e.title || e.snippet}</span>
                      <button type="button" className="btn-ghost !py-0.5 text-xs" aria-label={`Remove ${e.title || fmt(e.date)} from the book`}
                        onClick={() => save.mutate({ chapters: chapters.map((c, k) => (k === i ? { ...c, entry_ids: c.entry_ids.filter((x) => x !== e.id) } : c)) })}>Remove</button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {chapters.length === 0 && <p className="text-charcoal/75">No chapters. Make a new book from a date range to fill one.</p>}
          </section>
          <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setDeleting(true)}>Delete this book</button>
        </div>
      ) : (
        <article className={`moment-${book.theme} moment-page book space-y-10 rounded-2xl p-8 sm:p-12 print:rounded-none print:p-0`}>
          <header className={`book-cover flex min-h-[60vh] flex-col items-center justify-center text-center ${book.cover === "minimal" ? "" : "moment-surface rounded-2xl"}`}>
            {book.cover === "floral" && <p aria-hidden="true" className="text-5xl">✿ ❀ ✿</p>}
            {book.cover === "photo" && r.chapters.flatMap((c) => c.entries).find((e) => e.photos[0]) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.chapters.flatMap((c) => c.entries).find((e) => e.photos[0])!.photos[0]} alt="" className="mb-6 h-56 w-56 rounded-full object-cover" />
            )}
            <h1 className="font-display text-5xl">{book.title}</h1>
            {book.subtitle && <p className="mt-3 text-xl" style={{ color: "var(--m-muted)" }}>{book.subtitle}</p>}
            {r.author && <p className="mt-8 text-sm" style={{ color: "var(--m-muted)" }}>{r.author}</p>}
          </header>
          {r.unavailable > 0 && <p className="text-sm print:hidden" style={{ color: "var(--m-muted)" }}>{r.unavailable} entr{r.unavailable === 1 ? "y is" : "ies are"} no longer available (deleted, or now in the Vault) and left out.</p>}
          {r.chapters.map((ch, i) => (
            <section key={i} className="book-chapter space-y-8 break-before-page">
              <h2 className="text-center font-display text-4xl">{ch.title}</h2>
              {ch.entries.map((e) => (
                <div key={e.id} className="break-inside-avoid space-y-3">
                  <p className="text-sm uppercase tracking-[0.15em]" style={{ color: "var(--m-muted)" }}>{fmt(e.date)}</p>
                  {e.title && <h3 className="font-display text-2xl">{e.title}</h3>}
                  <p className="whitespace-pre-line text-[17px] leading-relaxed">{e.text}</p>
                  {book.include_photos && e.photos.length > 0 && (
                    <div className={book.layout === "grid" ? "grid grid-cols-2 gap-3" : book.layout === "scrapbook" ? "flex flex-wrap gap-4" : "space-y-3"}>
                      {e.photos.map((u, k) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={k} src={u} alt={`Photo from ${e.title || fmt(e.date)}`} loading="lazy"
                          className={book.layout === "scrapbook" ? "w-[45%] rounded-sm bg-white p-2 shadow-md" : "w-full rounded-lg object-cover"}
                          style={book.layout === "scrapbook" ? { transform: `rotate(${((k % 3) - 1) * 2}deg)` } : undefined} />
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {ch.memories.map((m) => (
                <div key={m.id} className="moment-surface break-inside-avoid rounded-xl p-5">
                  <p className="font-medium">{m.title}</p>{m.body && <p className="mt-1 whitespace-pre-line">{m.body}</p>}
                </div>
              ))}
            </section>
          ))}
        </article>
      )}
      <ConfirmDialog open={deleting} danger title="Delete this book?" busy={remove.isPending} confirmLabel="Delete"
        body="Only the book is deleted. Your diary entries aren't touched." onConfirm={() => remove.mutate()} onCancel={() => setDeleting(false)} />
    </div>
  );
}
