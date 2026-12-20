import Link from "next/link";

const FREE = [
  "Up to 25 people in your Circle",
  "10 AI greetings a month",
  "Occasion reminders",
  "Manual WhatsApp sharing",
  "1 surprise website a month",
  "Private journal, mood tracking & letters",
  "Diary lock and Private Vault",
  "Offline diary writing",
  "Desktop, mobile web, Android & iOS",
  "No advertisements, ever",
];

const PLUS = [
  "Everything in Free",
  "Up to 100 people in your Circle",
  "50 AI greetings a month",
  "LLUVIA Muse, your AI companion",
  "Recurring scheduling & eligible automated delivery",
  "10 surprise websites a month",
  "Voice greetings, virtual gifts & time capsules",
  "Collaborative celebrations",
  "AI journal assistant & reflections (opt-in)",
  "Life Replay & personal memory books",
];

function Check() {
  return (
    <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 flex-none text-metallic-crimson" aria-hidden="true">
      <path d="M5 10.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Pricing() {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="card flex flex-col p-8">
        <h3 className="font-display text-2xl text-deep-burgundy">LLUVIA Free</h3>
        <p className="mt-1 text-sm text-muted-rose">For your everyday life and the people in it.</p>
        <p className="mt-6 font-display text-5xl text-deep-burgundy">
          ₹0<span className="ml-2 font-body text-base text-muted-rose">forever</span>
        </p>
        <ul className="mt-6 flex-1 space-y-2.5 text-[15px]">
          {FREE.map((f) => (
            <li key={f} className="flex gap-2.5"><Check />{f}</li>
          ))}
        </ul>
        <Link href="/signup" className="btn-secondary mt-8">Start free</Link>
      </div>

      <div className="relative flex flex-col overflow-hidden rounded-xl p-8 text-white shadow-elevated"
        style={{ background: "linear-gradient(150deg, #590D22 0%, #8D1236 40%, #C9184A 100%)" }}>
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <h3 className="font-display text-2xl">LLUVIA Plus</h3>
        <p className="mt-1 text-sm text-white/80">For celebrating everyone, effortlessly.</p>
        <p className="mt-6 font-display text-5xl">
          ₹49<span className="ml-2 font-body text-base text-white/80">/ month</span>
        </p>
        <p className="mt-1 text-sm text-white/80">or ₹499 / year</p>
        <ul className="mt-6 flex-1 space-y-2.5 text-[15px]">
          {PLUS.map((f) => (
            <li key={f} className="flex gap-2.5">
              <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 flex-none text-[#FFD0DB]" aria-hidden="true">
                <path d="M5 10.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {f}
            </li>
          ))}
        </ul>
        <Link href="/signup" className="mt-8 inline-flex items-center justify-center rounded-full bg-white px-6 py-3 text-[15px] font-medium text-deep-burgundy transition hover:bg-soft-blush">
          Start with Free
        </Link>
        <p className="mt-3 text-center text-xs text-white/75">Upgrade from Plan &amp; billing once you&apos;re signed in (web: Razorpay; apps: Google Play or the App Store), wherever payments are switched on.</p>
      </div>
      <p className="text-sm text-muted-rose md:col-span-2">
        One account, one subscription, every device. Privacy, security, data export and account deletion are
        never behind a paywall. AI and delivery allowances are fair-use and may be adjusted with notice.
      </p>
    </div>
  );
}
