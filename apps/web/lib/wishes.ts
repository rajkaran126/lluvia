import type { GreetingOccasion, OccasionKind } from "@lluvia/contracts";
import { GREETING_LANGUAGES, GREETING_OCCASION_LABELS } from "@lluvia/contracts";

export const languageLabel = (code: string) => {
  const l = GREETING_LANGUAGES.find((x) => x.code === code);
  return l ? (l.code === "en" ? l.label : `${l.label} · ${l.native}`) : code;
};

export const occasionLabel = (occasion: GreetingOccasion, custom?: string | null) =>
  occasion === "custom" && custom ? custom : GREETING_OCCASION_LABELS[occasion] ?? occasion;

/** Circle occasion kinds map onto greeting occasions. */
export const greetingOccasionFor = (kind: OccasionKind): GreetingOccasion =>
  kind === "birthday" ? "birthday" : kind === "anniversary" ? "anniversary" : "custom";

/**
 * Personal sharing: opens WhatsApp's own share screen with the text filled in. The person picks the
 * chat and presses send in WhatsApp themselves — LLUVIA never sends from their account.
 */
export function whatsappShareUrl(text: string, phone?: string | null) {
  const digits = (phone ?? "").replace(/\D/g, "");
  const base = digits.length >= 8 ? `https://wa.me/${digits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(text)}`;
}

export const mailtoUrl = (text: string, subject: string, to?: string | null) =>
  `mailto:${encodeURIComponent(to ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** "Tue 14 Jan, 09:00" in the given zone. */
export function formatInZone(iso: string | null | undefined, timeZone?: string, withYear = false) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}),
      hour: "2-digit", minute: "2-digit", timeZone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (Math.abs(mins) < 1) return "just now";
  if (Math.abs(mins) < 60) return mins > 0 ? `${mins} min ago` : `in ${-mins} min`;
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 24) return hours > 0 ? `${hours} h ago` : `in ${-hours} h`;
  const days = Math.round(hours / 24);
  return days > 0 ? `${days} d ago` : `in ${-days} d`;
}

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const WEEKDAYS = [
  { n: 1, short: "Mon", long: "Monday" }, { n: 2, short: "Tue", long: "Tuesday" },
  { n: 3, short: "Wed", long: "Wednesday" }, { n: 4, short: "Thu", long: "Thursday" },
  { n: 5, short: "Fri", long: "Friday" }, { n: 6, short: "Sat", long: "Saturday" },
  { n: 7, short: "Sun", long: "Sunday" },
];

export const CHANGE_LABELS: Record<string, string> = {
  generated: "Written with AI", regenerated: "Rewritten with AI", translated: "Translated", grammar: "Grammar fixed",
  tone: "Tone changed", manual: "Your edit", template: "From a template", restored: "Restored",
};

/** True if the error is a plan/limit problem that an upgrade would solve. */
export const isPlanError = (err: unknown) => {
  const code = (err as { code?: string })?.code ?? "";
  return code === "plan_required" || code.endsWith("_limit_reached");
};
