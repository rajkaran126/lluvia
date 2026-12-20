"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, useBooks, useEntitlements } from "@/lib/queries";

export default function BooksPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const books = useBooks();
  const ent = useEntitlements();
  const year = new Date().getFullYear();
  const [title, setTitle] = useState("");
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const create = useMutation({
    mutationFn: () => api.books.create({ title: title.trim(), subtitle: `${new Date(from).getFullYear()}`, from_date: from, to_date: to }),
    onSuccess: (b) => { void invalidateAdvanced(qc); router.push(`/app/journal/books/${b.id}`); },
  });
  const plus = ent.data?.plan === "plus";
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <Link href="/app/journal" className="text-sm text-metallic-crimson hover:underline">← Journal</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Memory books</h1>
        <p className="mt-2 max-w-2xl text-charcoal/75">Turn diary entries into a book with chapters, a cover and your photos — to read, print, or save as a PDF.
          Vault entries and unopened letters are never included. Books point to your entries, so editing or deleting an entry changes the book too.</p>
        <p className="mt-1 text-sm text-muted-rose">{plus ? "LLUVIA Plus: up to 20 books, 500 entries each, all covers and layouts." : "LLUVIA Free: 1 book with up to 20 entries. Plus adds more books, longer books and more covers."}</p>
      </header>
      <form className="card grid gap-4 p-6 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <div><label htmlFor="b-title" className="label">Title</label><input id="b-title" className="input" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Our first year in Pune" /></div>
        <div><label htmlFor="b-from" className="label">Entries from</label><input id="b-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label htmlFor="b-to" className="label">to</label><input id="b-to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <button type="submit" className="btn-primary" disabled={create.isPending || !title.trim()}><Icons.plus className="h-4 w-4" />Make a book</button>
        <p className="text-xs text-muted-rose sm:col-span-4">One chapter per month. You can rename, reorder and remove afterwards.</p>
        <div className="sm:col-span-4"><FormError message={errorMessage(create.error)} /></div>
      </form>
      <FormError message={errorMessage(books.error)} />
      <ul className="grid gap-4 sm:grid-cols-2">
        {books.data?.map((b) => (
          <li key={b.id}><Link href={`/app/journal/books/${b.id}`} className={`moment-${b.theme} moment-page block rounded-2xl p-6 shadow-soft transition hover:-translate-y-0.5`}>
            <p className="font-display text-2xl">{b.title}</p>
            {b.subtitle && <p style={{ color: "var(--m-muted)" }}>{b.subtitle}</p>}
            <p className="mt-3 text-sm" style={{ color: "var(--m-muted)" }}>{b.chapters.length} chapters · {b.entry_count} entries{b.source === "life_replay" ? " · from Life Replay" : ""}</p>
          </Link></li>
        ))}
      </ul>
      {books.data?.length === 0 && <p className="text-charcoal/70">No books yet.</p>}
    </div>
  );
}
