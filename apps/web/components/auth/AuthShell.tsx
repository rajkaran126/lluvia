import Link from "next/link";
import { LluviaMark } from "@/components/brand/LluviaMark";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="surface-pearl relative hidden flex-col items-center justify-center overflow-hidden lg:flex">
        <div className="pointer-events-none absolute -right-24 bottom-10 h-80 w-[36rem] -rotate-12 rounded-full bg-[#FF758F]/15 blur-3xl" aria-hidden="true" />
        <LluviaMark size={190} animate />
        <p className="mt-8 font-display text-6xl uppercase tracking-[0.14em] text-[#A4133C]">LLUVIA</p>
        <p className="mt-4 flex items-center gap-4 text-sm uppercase tracking-[0.35em] text-metallic-crimson">
          <span className="h-px w-10 bg-metallic-crimson/60" />Let love rain.<span className="h-px w-10 bg-metallic-crimson/60" />
        </p>
      </aside>
      <section className="flex items-center justify-center bg-white/70 px-5 py-12">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-10 inline-flex items-center gap-2 lg:hidden" aria-label="LLUVIA home">
            <LluviaMark size={34} />
            <span className="font-display text-xl uppercase tracking-[0.14em] text-[#A4133C]">LLUVIA</span>
          </Link>
          <h1 className="font-display text-4xl text-deep-burgundy">{title}</h1>
          <p className="mt-2 text-muted-rose">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </section>
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-metallic-ruby/30 bg-metallic-ruby/5 px-4 py-3 text-sm text-metallic-ruby">
      {message}
    </p>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return <p id={id} className="mt-1.5 text-sm text-metallic-ruby">{message}</p>;
}

export function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
}
