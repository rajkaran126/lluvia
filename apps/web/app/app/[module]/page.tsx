import Link from "next/link";
import { notFound } from "next/navigation";
import { Icons } from "@/components/icons";
import { UPCOMING_MODULES } from "@/lib/modules";

export function generateStaticParams() {
  return Object.keys(UPCOMING_MODULES).map((module) => ({ module }));
}

export default async function ModuleStatusPage({ params }: { params: Promise<{ module: string }> }) {
  const mod = UPCOMING_MODULES[(await params).module];
  if (!mod) notFound();
  const Icon = Icons[mod.icon];
  return (
    <div className="mx-auto max-w-2xl pt-10 text-center">
      <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-white shadow-metallic">
        <Icon className="h-9 w-9 text-metallic-crimson" />
      </span>
      <p className="eyebrow mt-8">{mod.label} · In development</p>
      <h1 className="mt-3 font-display text-4xl text-deep-burgundy">{mod.tagline}</h1>
      <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-charcoal/75">{mod.summary}</p>
      <p className="mt-6 inline-block rounded-full border border-muted-rose/20 bg-white/70 px-4 py-1.5 text-sm text-muted-rose">
        Planned for build phase {mod.phase}. Nothing here is available yet.
      </p>
      <div className="mt-10">
        <Link href="/app" className="btn-secondary">Back to overview</Link>
      </div>
    </div>
  );
}
