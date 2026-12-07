import Link from "next/link";
import { HorizontalLogo, LluviaMark } from "@/components/brand/LluviaMark";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-white/60 bg-metallic-pearl/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link href="/" aria-label="LLUVIA home">
          <HorizontalLogo size={30} />
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-8 text-sm text-charcoal/80 md:flex">
          <a href="/#journal" className="hover:text-metallic-crimson">Journal</a>
          <a href="/#circle" className="hover:text-metallic-crimson">Circle</a>
          <a href="/#celebrate" className="hover:text-metallic-crimson">Celebrate</a>
          <a href="/#privacy" className="hover:text-metallic-crimson">Privacy</a>
          <Link href="/pricing" className="hover:text-metallic-crimson">Pricing</Link>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/login" className="rounded-full px-4 py-2 text-sm font-medium text-deep-burgundy hover:bg-white/70">
            Sign in
          </Link>
          <Link href="/signup" className="btn-primary !px-5 !py-2 text-sm">Get started</Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-muted-rose/15 bg-white/60">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 md:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-3">
            <LluviaMark size={36} />
            <div>
              <p className="font-display text-xl uppercase tracking-[0.14em] text-[#A4133C]">LLUVIA</p>
              <p className="text-xs uppercase tracking-[0.3em] text-muted-rose">Let love rain.</p>
            </div>
          </div>
          <p className="mt-4 max-w-sm text-sm text-muted-rose">
            Live. Reflect. Remember. Celebrate. A private space for your life, your memories and the people who
            make them meaningful.
          </p>
        </div>
        <div>
          <p className="text-sm font-semibold text-deep-burgundy">Product</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-rose">
            <li><Link href="/pricing" className="hover:text-metallic-crimson">Pricing</Link></li>
            <li><Link href="/signup" className="hover:text-metallic-crimson">Create account</Link></li>
            <li><Link href="/login" className="hover:text-metallic-crimson">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-sm font-semibold text-deep-burgundy">Trust</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-rose">
            <li><Link href="/privacy" className="hover:text-metallic-crimson">Privacy</Link></li>
            <li><Link href="/terms" className="hover:text-metallic-crimson">Terms</Link></li>
          </ul>
        </div>
      </div>
      <p className="pb-8 text-center text-xs text-muted-rose/80">© {new Date().getFullYear()} LLUVIA. No ads. Ever.</p>
    </footer>
  );
}
