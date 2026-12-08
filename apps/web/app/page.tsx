import Link from "next/link";
import { LluviaMark } from "@/components/brand/LluviaMark";
import { Pricing } from "@/components/marketing/Pricing";
import { DesktopPreview, PhonePreview } from "@/components/marketing/ProductPreviews";
import { SiteFooter, SiteHeader } from "@/components/marketing/SiteChrome";

const DROPS = [
  { left: "12%", delay: "0s" }, { left: "24%", delay: "2.2s" }, { left: "71%", delay: "1.1s" },
  { left: "83%", delay: "3.4s" }, { left: "90%", delay: "4.6s" }, { left: "6%", delay: "5.1s" },
];

const PILLARS = [
  {
    id: "journal", status: "Available on the web", eyebrow: "LLUVIA Journal", title: "Some moments are meant just for you.",
    body: "A calm, distraction-free diary for daily entries, gratitude, dreams, travel and unsent letters. Add photos and voice notes, record how you feel, and write even when you're offline. AI help is off until you choose to turn it on.",
    points: ["Rich, autosaving editor", "Mood calendar — your words, never a diagnosis", "Letters to your future self", "Private Vault, encrypted on your device"],
  },
  {
    id: "circle", status: "Rolling out", eyebrow: "LLUVIA Circle", title: "Remember the people who matter.",
    body: "Keep birthdays, anniversaries, favourite things and shared moments for everyone you love — whether or not they ever use LLUVIA. Add people by hand on any device, or import from your phone's contacts in the Android and iOS apps.",
    points: ["Relationship profiles and occasions", "Duplicate-aware imports with a preview", "Gentle reminders before every occasion", "You decide what AI can see, per person"],
  },
  {
    id: "celebrate", status: "Rolling out", eyebrow: "Wishes · Moments · Gifts", title: "Turn occasions into experiences.",
    body: "Write a heartfelt greeting in your language and your voice, design a card, or build an interactive surprise website with a virtual cake, a memory timeline and a gift reveal — then share it in a tap.",
    points: ["Greetings in 11+ languages", "Card studio and surprise pages", "Share to WhatsApp, email or a private link", "Time capsules that open on a future date"],
  },
];

const STEPS = [
  ["Add your people", "Create contacts by hand or import from your phone. Add the occasions you never want to miss."],
  ["Keep your story", "Write, reflect and save the moments worth remembering — privately."],
  ["Celebrate beautifully", "When a day arrives, LLUVIA helps you say it well and make it memorable."],
];

const FAQ = [
  ["Do the people in my Circle need LLUVIA?", "No. LLUVIA is useful on its own. Contacts never need an account, and importing someone never means they've agreed to receive automated messages."],
  ["Is my journal end-to-end encrypted?", "Standard journal entries are private to your account, protected by access controls and encrypted in transit and at rest — but that is not end-to-end encryption. The Private Vault encrypts entries on your device before upload, so our servers store only ciphertext they cannot read. If you forget your Vault passphrase and lose your recovery code, those entries cannot be recovered by anyone — including us."],
  ["Does AI read my diary?", "Not unless you ask it to. Journal AI is off by default, works only on entries you select, and Vault entries are never processed on our servers. Your diary is never used for advertising or model training."],
  ["Is there really no advertising?", "None, on any plan. LLUVIA is funded by an optional ₹49/month Plus subscription."],
  ["Will I lose my diary if I stop paying?", "No. Your entries stay yours and only premium-only features pause. You can export your diary or all your data, or delete your account, at any time on every plan."],
];

export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        {/* Hero */}
        <section className="surface-pearl relative overflow-hidden">
          {DROPS.map((d, i) => (
            <span key={i} className="raindrop" style={{ left: d.left, top: "18%", animationDelay: d.delay }} aria-hidden="true" />
          ))}
          <div className="pointer-events-none absolute -left-40 top-24 h-96 w-[42rem] rotate-12 rounded-full bg-[#FF758F]/10 blur-3xl" aria-hidden="true" />
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-16 lg:grid-cols-[0.95fr_1.1fr] lg:pt-24">
            <div>
              <LluviaMark size={84} animate className="mb-6" title="LLUVIA heart and raindrop" />
              <p className="eyebrow">Live · Reflect · Remember · Celebrate</p>
              <h1 className="mt-4 font-display text-5xl leading-[1.08] text-deep-burgundy md:text-6xl">
                Make every moment <span className="metallic-text italic">matter.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-charcoal/80">
                A private space to reflect on your life, preserve your memories, remember the people who matter and
                turn everyday occasions into extraordinary experiences.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/signup" className="btn-primary">Start your journey</Link>
                <a href="#explore" className="btn-secondary">Explore LLUVIA</a>
              </div>
              <p className="mt-5 text-sm text-muted-rose">Free forever plan · No ads · Web today, Android &amp; iOS apps in development</p>
              <p className="mt-3 max-w-xl rounded-lg border border-muted-rose/20 bg-white/70 px-4 py-3 text-sm text-charcoal/80">
                <strong className="font-semibold text-deep-burgundy">Early access.</strong> Your account, dashboard,
                privacy settings, Circle and Journal work today on the web. Reminders and the creation tools below are
                being built and roll out in stages.
              </p>
            </div>
            <div className="relative flex justify-center sm:block sm:pb-12 sm:pr-32">
              <div className="hidden sm:block"><DesktopPreview /></div>
              <div className="sm:absolute sm:bottom-0 sm:right-0 sm:origin-bottom-right sm:scale-[0.88]"><PhonePreview /></div>
            </div>
          </div>
        </section>

        {/* Pillars */}
        <section id="explore" className="mx-auto max-w-6xl space-y-20 px-5 py-24">
          <div className="max-w-2xl">
            <p className="eyebrow">One private ecosystem</p>
            <h2 className="mt-3 font-display text-4xl text-deep-burgundy">Your life, your memories and your people — together.</h2>
            <p className="mt-4 text-lg text-charcoal/75">
              Just as rain nurtures life, LLUVIA nurtures relationships. Not a social network: nothing is public, there
              are no feeds and no followers.
            </p>
          </div>
          {PILLARS.map((p, i) => (
            <article id={p.id} key={p.id} className={`grid scroll-mt-24 items-center gap-10 md:grid-cols-2 ${i % 2 ? "md:[&>*:first-child]:order-2" : ""}`}>
              <div>
                <p className="eyebrow">
                  {p.eyebrow}
                  <span className="ml-2 rounded-full bg-soft-blush px-2 py-0.5 align-middle text-[10px] tracking-wider text-muted-rose">
                    {p.status}
                  </span>
                </p>
                <h3 className="mt-3 font-display text-3xl text-deep-burgundy">{p.title}</h3>
                <p className="mt-4 leading-relaxed text-charcoal/80">{p.body}</p>
              </div>
              <ul className="card grid gap-3 p-7">
                {p.points.map((pt) => (
                  <li key={pt} className="flex items-center gap-3 text-[15px] text-deep-burgundy">
                    <span className="h-2 w-2 flex-none rounded-full bg-gradient-crimson" aria-hidden="true" />
                    {pt}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        {/* Privacy */}
        <section id="privacy" className="scroll-mt-24 bg-deep-burgundy text-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#FFB3C4]">Privacy by design</p>
              <h2 className="mt-3 font-display text-4xl">Private means private.</h2>
              <p className="mt-4 leading-relaxed text-white/80">
                We tell you exactly how your words are protected — including what we can and cannot see.
              </p>
            </div>
            <div className="grid gap-4">
              <div className="rounded-xl border border-white/15 bg-white/5 p-6">
                <p className="font-display text-xl">Private Journal</p>
                <p className="mt-2 text-sm leading-relaxed text-white/80">
                  Only you can access your entries. They&apos;re protected by row-level access controls, sent over
                  encrypted connections and encrypted at rest. This is strong server-side protection, not end-to-end
                  encryption.
                </p>
              </div>
              <div className="rounded-xl border border-[#FFB3C4]/40 bg-white/10 p-6">
                <p className="font-display text-xl">Private Vault</p>
                <p className="mt-2 text-sm leading-relaxed text-white/80">
                  Vault entries are encrypted on your device with a key only your passphrase or recovery code can
                  open, so LLUVIA&apos;s servers store ciphertext they cannot read. Keep your recovery code safe:
                  without it and your passphrase, Vault entries cannot be recovered by anyone — including us.
                </p>
              </div>
              <p className="text-sm text-white/70">AI is opt-in. No ads. Your diary is never used for advertising or model training.</p>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="mx-auto max-w-6xl px-5 py-24">
          <p className="eyebrow">How LLUVIA works</p>
          <h2 className="mt-3 font-display text-4xl text-deep-burgundy">Three gentle steps.</h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map(([t, b], i) => (
              <li key={t} className="card p-7">
                <span className="font-display text-3xl text-metallic-crimson">0{i + 1}</span>
                <p className="mt-3 font-display text-xl text-deep-burgundy">{t}</p>
                <p className="mt-2 text-[15px] text-charcoal/75">{b}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-24 bg-soft-blush/60">
          <div className="mx-auto max-w-5xl px-5 py-24">
            <p className="eyebrow text-center">Pricing</p>
            <h2 className="mt-3 text-center font-display text-4xl text-deep-burgundy">Two plans. No surprises.</h2>
            <div className="mt-12"><Pricing /></div>
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-3xl px-5 py-24">
          <h2 className="font-display text-4xl text-deep-burgundy">Questions, answered</h2>
          <div className="mt-8 divide-y divide-muted-rose/15">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-deep-burgundy">
                  {q}
                  <span className="ml-4 text-metallic-crimson transition group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="mt-3 leading-relaxed text-charcoal/75">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section className="surface-pearl">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-5 py-20 text-center">
            <LluviaMark size={64} />
            <h2 className="mt-6 font-display text-4xl text-deep-burgundy">Let love rain.</h2>
            <p className="mt-3 text-lg text-charcoal/75">Start free. Bring your people, your story and your celebrations together.</p>
            <Link href="/signup" className="btn-primary mt-8">Start your journey</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
