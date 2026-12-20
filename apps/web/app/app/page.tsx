"use client";

import Link from "next/link";
import type { DashboardSummary, OccasionSummary, UsageMeter } from "@lluvia/contracts";
import { Icons, type IconName } from "@/components/icons";
import { GiftIllustration } from "@/components/illustrations/GiftIllustration";
import { useDashboard, useProfile, useSuggestions } from "@/lib/queries";

function greetingFor(timezone: string | undefined): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: timezone || undefined }).format(new Date()),
  );
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function whenLabel(days: number) {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `in ${days} days`;
}

function formatDate(iso: string) {
  // Occasion dates are calendar dates; format without shifting through UTC.
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

function HeroCard({ occasion }: { occasion: OccasionSummary | null }) {
  if (!occasion) {
    return (
      <section aria-labelledby="hero-title" className="card relative flex min-h-[220px] flex-col justify-center overflow-hidden p-8">
        <p className="eyebrow">Upcoming celebrations</p>
        <h2 id="hero-title" className="mt-2 font-display text-3xl text-deep-burgundy">Nothing in the next 30 days</h2>
        <p className="mt-2 max-w-md text-charcoal/75">Add the people you love and their special days, and LLUVIA will remind you in good time.</p>
        <Link href="/app/circle" className="btn-secondary mt-5 self-start">Add people to your Circle</Link>
      </section>
    );
  }
  return (
    <section aria-labelledby="hero-title"
      className="relative min-h-[220px] overflow-hidden rounded-xl border border-white p-8 shadow-elevated"
      style={{ background: "linear-gradient(135deg, #FFF5F8 0%, #FFE5EC 55%, #FFD6E0 100%)" }}>
      <div className="pointer-events-none absolute -bottom-24 -left-10 h-64 w-[30rem] rotate-6 rounded-full bg-white/60 blur-2xl" aria-hidden="true" />
      <div className="relative sm:max-w-[60%]">
        <p className="eyebrow">Upcoming celebration</p>
        <h2 id="hero-title" className="mt-2 font-display text-3xl leading-tight text-deep-burgundy sm:text-4xl">{occasion.title}</h2>
        <p className="mt-2 flex items-center gap-2 text-charcoal/80">
          <Icons.calendar className="h-4 w-4 text-metallic-crimson" />
          <span>{whenLabel(occasion.days_until)} · {formatDate(occasion.next_date)}</span>
        </p>
        <Link href="/app/moments" className="btn-primary mt-6">
          Create a Surprise <Icons.arrowRight className="h-4 w-4" />
        </Link>
      </div>
      <GiftIllustration size={200} className="absolute -bottom-3 right-4 hidden sm:block" />
    </section>
  );
}

function Stat({ icon, value, label, href }: { icon: IconName; value: number; label: string; href: string }) {
  const Icon = Icons[icon];
  return (
    <Link href={href} className="card group flex flex-col items-center gap-1 p-5 text-center transition hover:-translate-y-0.5 hover:shadow-elevated">
      <Icon className="h-6 w-6 text-metallic-crimson" />
      <span className="mt-1 font-display text-3xl text-deep-burgundy">{String(value).padStart(2, "0")}</span>
      <span className="text-sm text-muted-rose">{label}</span>
    </Link>
  );
}

function Meter({ label, meter }: { label: string; meter: UsageMeter }) {
  const pct = meter.limit > 0 ? Math.min(100, Math.round((meter.used / meter.limit) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span className="text-charcoal/80">{label}</span>
        <span className="text-muted-rose">{meter.used} / {meter.limit}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-soft-blush" role="progressbar"
        aria-label={label} aria-valuenow={meter.used} aria-valuemin={0} aria-valuemax={meter.limit}>
        <div className="h-full rounded-full bg-gradient-crimson" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const CREATE_TILES: { icon: IconName; title: string; body: string; href: string }[] = [
  { icon: "wishes", title: "LLUVIA Wishes", body: "Personalised greetings", href: "/app/wishes" },
  { icon: "moments", title: "LLUVIA Moments", body: "Interactive surprises", href: "/app/moments" },
  { icon: "muse", title: "LLUVIA Muse", body: "Your AI companion", href: "/app/muse" },
  { icon: "memories", title: "LLUVIA Memories", body: "Preserve your moments", href: "/app/memories" },
  { icon: "gifts", title: "LLUVIA Gifts", body: "Virtual gifts and ideas", href: "/app/gifts" },
  { icon: "cake", title: "Invitations", body: "Invite with an RSVP", href: "/app/moments/create?template=invitation" },
  { icon: "chat", title: "Voice greetings", body: "Say it out loud", href: "/app/wishes/voice" },
  { icon: "image", title: "Greeting cards", body: "Design a card", href: "/app/wishes/cards/new" },
  { icon: "lock", title: "Time capsules", body: "Open it later", href: "/app/capsules" },
  { icon: "history", title: "Life Replay", body: "Your year, chosen by you", href: "/app/journal/replay" },
  { icon: "journal", title: "Memory books", body: "Your diary as a book", href: "/app/journal/books" },
  { icon: "sync", title: "Rituals", body: "The things you keep doing", href: "/app/rituals" },
];

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your dashboard" className="animate-pulse space-y-6">
      <div className="h-10 w-80 rounded-lg bg-white/80" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="h-56 rounded-xl bg-white/80" />
        <div className="h-56 rounded-xl bg-white/80" />
      </div>
      <div className="grid grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className="h-32 rounded-xl bg-white/80" />)}</div>
    </div>
  );
}

function Dashboard({ data, timezone }: { data: DashboardSummary; timezone?: string }) {
  const suggestions = useSuggestions();
  const ready = new Set((suggestions.data ?? []).filter((s) => s.has_greeting).map((s) => s.occasion_id));
  const firstName = data.display_name.split(" ")[0];
  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <header>
        <h1 className="font-display text-4xl text-deep-burgundy">
          {greetingFor(timezone)}{firstName ? `, ${firstName}` : ""} <span className="text-metallic-crimson" aria-hidden="true">♡</span>
        </h1>
        <p className="mt-1 text-muted-rose">Your personal celebration space.</p>
        {data.is_demo_data && (
          <p className="mt-3 inline-block rounded-md bg-soft-blush px-3 py-1.5 text-sm text-deep-burgundy">
            You&apos;re viewing a fictional demo account. Nothing here is real.
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[2fr_1fr]">
        <HeroCard occasion={data.hero_occasion} />
        <section aria-labelledby="prompt-title" className="card flex flex-col p-7">
          <p className="eyebrow flex items-center gap-2"><Icons.journal className="h-4 w-4" />Today&apos;s journal prompt</p>
          <h2 id="prompt-title" className="mt-3 flex-1 font-display text-2xl leading-snug text-deep-burgundy">{data.journal_prompt}</h2>
          <Link href="/app/journal" className="btn-secondary mt-5 self-start">
            <Icons.pen className="h-4 w-4" />Write privately
          </Link>
        </section>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Stat icon="circle" value={data.stats.circle_count} label="My Circle" href="/app/circle" />
        <Stat icon="calendar" value={data.stats.upcoming_count} label="Upcoming" href="/app/calendar" />
        <Stat icon="flow" value={data.stats.scheduled_count} label="Scheduled" href="/app/flow" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[2fr_1fr]">
        <section aria-labelledby="upcoming-title" className="card p-7">
          <div className="flex items-baseline justify-between">
            <h2 id="upcoming-title" className="font-display text-2xl text-deep-burgundy">Next 30 days</h2>
            <Link href="/app/calendar" className="text-sm text-metallic-crimson hover:underline">Calendar</Link>
          </div>
          {data.upcoming_occasions.length === 0 ? (
            <p className="mt-4 text-charcoal/70">No occasions coming up. Enjoy the quiet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-muted-rose/10">
              {data.upcoming_occasions.map((o) => (
                <li key={o.id} className="flex items-center gap-4 py-3.5">
                  <span aria-hidden="true" className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-gradient-rose-pink font-display text-lg text-white">
                    {(o.contact_name ?? o.title).charAt(0)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-deep-burgundy">{o.title}</p>
                    <p className="text-sm text-muted-rose">
                      {formatDate(o.next_date)}
                      {ready.has(o.id) && <span className="ml-2 inline-flex items-center gap-1 text-[#1B6B3A]"><Icons.check className="h-3.5 w-3.5" aria-hidden />Greeting written</span>}
                    </p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-sm ${o.days_until <= 3 ? "bg-metallic-crimson/10 font-medium text-metallic-crimson" : "text-muted-rose"}`}>
                    {whenLabel(o.days_until)}
                  </span>
                  <Link href={`/app/wishes/new?type=${o.kind === "custom" ? "custom" : o.kind}${o.contact_id ? `&contact=${o.contact_id}&occasion=${o.id}` : ""}`}
                    className="btn-ghost px-3 py-1.5" aria-label={`Write a greeting for ${o.title}`}>
                    <Icons.pen className="h-4 w-4" /><span className="hidden sm:inline">Write</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="plan-title" className="card space-y-5 p-7">
          <div className="flex items-baseline justify-between">
            <h2 id="plan-title" className="font-display text-2xl text-deep-burgundy">
              {data.entitlements.plan === "plus" ? "LLUVIA Plus" : "LLUVIA Free"}
            </h2>
            <Link href="/app/settings#plan" className="text-sm text-metallic-crimson hover:underline">Details</Link>
          </div>
          <Meter label="People in your Circle" meter={data.entitlements.contacts} />
          <Meter label="AI greetings this month" meter={data.entitlements.ai_greetings_this_month} />
          {data.entitlements.deliveries_this_month && data.entitlements.deliveries_this_month.limit > 0 && (
            <Meter label="Scheduled sends this month" meter={data.entitlements.deliveries_this_month} />
          )}
          <Meter label="Surprise pages this month" meter={data.entitlements.surprise_pages_this_month} />
        </section>
      </div>

      <section aria-labelledby="create-title">
        <h2 id="create-title" className="font-display text-2xl text-deep-burgundy">Create something beautiful</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {CREATE_TILES.map((t) => {
            const Icon = Icons[t.icon];
            return (
              <Link key={t.title} href={t.href} className="card group p-6 transition hover:-translate-y-0.5 hover:shadow-elevated">
                <Icon className="h-8 w-8 text-metallic-crimson" />
                <p className="mt-4 font-display text-xl text-deep-burgundy">{t.title}</p>
                <p className="text-sm text-muted-rose">{t.body}</p>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default function OverviewPage() {
  const dashboard = useDashboard();
  const profile = useProfile();
  if (dashboard.isPending || profile.isPending) return <Skeleton />;
  if (dashboard.isError) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <p className="font-display text-2xl text-deep-burgundy">Your dashboard didn&apos;t load</p>
        <button type="button" className="btn-primary mt-5" onClick={() => dashboard.refetch()}>Try again</button>
      </div>
    );
  }
  return <Dashboard data={dashboard.data} timezone={profile.data?.timezone} />;
}
