"use client";

import Link from "next/link";
import type { ContactDetail } from "@lluvia/contracts";
import { PRICE_BAND_LABELS } from "@lluvia/contracts";
import { Icons } from "@/components/icons";
import { RitualsManager } from "@/components/rituals/Rituals";
import { useGiftIdeas, useMoments } from "@/lib/queries";

/** A person's gift wishlist and history, and the surprise pages made for them. */
export function ContactCelebrations({ contact }: { contact: ContactDetail }) {
  const ideas = useGiftIdeas(undefined, contact.id);
  const pages = useMoments(contact.id);
  const wish = (ideas.data ?? []).filter((i) => i.status === "idea");
  const given = (ideas.data ?? []).filter((i) => i.status === "given");
  return (
    <section aria-labelledby="cc-h" className="card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cc-h" className="font-display text-2xl text-deep-burgundy">Gifts &amp; surprises</h2>
        <div className="flex flex-wrap gap-2">
          <Link href={`/app/circle/${contact.id}/recap`} className="btn-ghost text-sm"><Icons.history className="h-4 w-4" />Year recap</Link>
          <Link href={`/app/moments/create?contact=${contact.id}`} className="btn-ghost text-sm"><Icons.moments className="h-4 w-4" />Surprise page</Link>
          <Link href={`/app/gifts/new?contact=${contact.id}`} className="btn-ghost text-sm"><Icons.gifts className="h-4 w-4" />Virtual gift</Link>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-deep-burgundy">Gift ideas</h3>
          {wish.length === 0 ? <p className="text-sm text-muted-rose">None saved. <Link href="/app/gifts" className="underline">Find ideas</Link>.</p> : (
            <ul className="mt-1 space-y-1 text-sm">{wish.slice(0, 5).map((i) => <li key={i.id}>{i.title}{i.price_band ? <span className="text-muted-rose"> · {PRICE_BAND_LABELS[i.price_band]}</span> : null}</li>)}</ul>
          )}
        </div>
        <div>
          <h3 className="text-sm font-semibold text-deep-burgundy">Already given</h3>
          {given.length === 0 ? <p className="text-sm text-muted-rose">Nothing recorded.</p> : (
            <ul className="mt-1 space-y-1 text-sm">{given.slice(0, 5).map((i) => <li key={i.id}>{i.title}{i.given_on ? <span className="text-muted-rose"> · {new Date(`${i.given_on}T00:00`).toLocaleDateString()}</span> : null}</li>)}</ul>
          )}
        </div>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-deep-burgundy">Rituals</h3>
        <div className="mt-1"><RitualsManager contactId={contact.id} compact /></div>
      </div>
      {(pages.data?.length ?? 0) > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-deep-burgundy">Surprise pages</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {pages.data!.map((p) => <li key={p.id}><Link href={`/app/moments/${p.id}/editor`} className="text-metallic-crimson underline">{p.title}</Link> <span className="text-muted-rose">· {p.status === "published" ? "live" : p.status}</span></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
