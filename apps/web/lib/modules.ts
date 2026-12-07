import type { IconName } from "@/components/icons";

export interface ModuleDef {
  slug: string;
  label: string;
  icon: IconName;
  href: string;
  /** Build phase that delivers this module; null = available now. */
  phase: number | null;
  tagline: string;
  summary: string;
}

export const MODULES: ModuleDef[] = [
  { slug: "overview", label: "Overview", icon: "overview", href: "/app", phase: null,
    tagline: "Your day at a glance.", summary: "" },
  { slug: "circle", label: "My Circle", icon: "circle", href: "/app/circle", phase: 2,
    tagline: "Remember the people who matter.",
    summary: "Create contacts by hand, import from CSV, vCard or Google Contacts on desktop and from your phone in the native apps, with duplicate detection, groups and occasions." },
  { slug: "journal", label: "My Journal", icon: "journal", href: "/app/journal", phase: 3,
    tagline: "Some moments are meant just for you.",
    summary: "A distraction-free private diary with autosave, photo and voice entries, mood tracking, private letters, offline writing and the client-side encrypted Private Vault." },
  { slug: "wishes", label: "Wishes", icon: "wishes", href: "/app/wishes", phase: 4,
    tagline: "Say it beautifully, in your own voice.",
    summary: "AI greetings in 11+ languages with tone controls, a card studio, and scheduled delivery by email or eligible channels." },
  { slug: "moments", label: "Moments", icon: "moments", href: "/app/moments", phase: 6,
    tagline: "Turn occasions into experiences.",
    summary: "Interactive surprise websites with virtual cakes, memory timelines, gift reveals and private share links." },
  { slug: "muse", label: "Muse", icon: "muse", href: "/app/muse", phase: 5,
    tagline: "Your thoughtful AI companion.",
    summary: "An assistant that plans celebrations using only the context you authorise, and always previews before it acts." },
  { slug: "memories", label: "Memories", icon: "memories", href: "/app/memories", phase: 5,
    tagline: "Keep what you choose to keep.",
    summary: "Intentionally preserved experiences and relationship facts — every item user-approved, sourced and deletable." },
  { slug: "calendar", label: "Calendar", icon: "calendar", href: "/app/calendar", phase: 2,
    tagline: "Every occasion, in one view.",
    summary: "Month, week and agenda views of birthdays, anniversaries, rituals and scheduled celebrations, with optional Google Calendar sync." },
  { slug: "flow", label: "Flow", icon: "flow", href: "/app/flow", phase: 4,
    tagline: "Thoughtfulness on schedule.",
    summary: "Durable server-side scheduling for reminders and greetings that keeps running when your devices are off." },
  { slug: "gifts", label: "Gifts", icon: "gifts", href: "/app/gifts", phase: 6,
    tagline: "Small gestures, beautifully wrapped.",
    summary: "Virtual flowers and gift reveals, wishlists and recommendations based on what you've told LLUVIA." },
  { slug: "settings", label: "Settings", icon: "settings", href: "/app/settings", phase: null,
    tagline: "Your account, privacy and devices.", summary: "" },
];

export const UPCOMING_MODULES = Object.fromEntries(
  MODULES.filter((m) => m.phase !== null).map((m) => [m.slug, m]),
) as Record<string, ModuleDef>;
