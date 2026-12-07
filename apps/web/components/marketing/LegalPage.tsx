import { SiteFooter, SiteHeader } from "@/components/marketing/SiteChrome";

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 py-16">
        <h1 className="font-display text-5xl text-deep-burgundy">{title}</h1>
        <p role="note" className="mt-6 rounded-lg border border-metallic-rose-gold/40 bg-soft-blush/60 p-4 text-sm text-deep-burgundy">
          Draft — this document describes how LLUVIA is being built and has not yet been reviewed by legal counsel.
          It will be finalised before public launch.
        </p>
        <div className="mt-10 space-y-8 leading-relaxed text-charcoal/85 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:text-deep-burgundy [&_li]:ml-5 [&_li]:list-disc [&_ul]:mt-3 [&_ul]:space-y-1.5">
          {children}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
