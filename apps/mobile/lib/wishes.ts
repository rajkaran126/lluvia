import type { Href } from "expo-router";
import type { GreetingOccasion } from "@lluvia/contracts";
import { GREETING_LANGUAGES, GREETING_OCCASION_LABELS } from "@lluvia/contracts";

export const languageLabel = (code: string) => {
  const l = GREETING_LANGUAGES.find((x) => x.code === code);
  return l ? (l.code === "en" ? l.label : `${l.label} · ${l.native}`) : code;
};

export const occasionLabel = (o: GreetingOccasion | string, custom?: string | null) =>
  o === "custom" && custom ? custom : GREETING_OCCASION_LABELS[o as GreetingOccasion] ?? o;

/** WhatsApp's own share screen with the text filled in; the person sends it from WhatsApp themselves. */
export function whatsappUrl(text: string, phone?: string | null) {
  const digits = (phone ?? "").replace(/\D/g, "");
  return `https://wa.me/${digits.length >= 8 ? digits : ""}?text=${encodeURIComponent(text)}`;
}

export function formatInZone(iso: string | null | undefined, timeZone?: string) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone })
      .format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function relativeTime(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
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

export const CHANGE_LABELS: Record<string, string> = {
  generated: "Written with AI", regenerated: "Rewritten with AI", translated: "Translated", grammar: "Grammar fixed",
  tone: "Tone changed", manual: "Your edit", template: "From a template", restored: "Restored",
};

/** Notification links are web paths (/app/...). Maps them to the matching screen in the app. */
export function routeForLink(link: string | null): Href | null {
  if (!link || !link.startsWith("/app")) return null;
  const [path, query = ""] = link.split("?");
  const params = Object.fromEntries(new URLSearchParams(query));
  const greeting = path.match(/^\/app\/wishes\/([0-9a-f-]{36})$/);
  if (greeting) return { pathname: "/wishes/[id]", params: { id: greeting[1], ...params } };
  if (path === "/app/wishes/new") return { pathname: "/wishes/new", params };
  if (path.startsWith("/app/wishes/voice")) return "/voice";
  if (path.startsWith("/app/wishes")) return "/wishes";
  if (path.startsWith("/app/flow")) return "/flow";
  if (path.startsWith("/app/notifications")) return "/notifications";
  if (path === "/app/journal" && /^[0-9a-f-]{36}$/.test(params.entry ?? "")) {
    return { pathname: "/journal/[id]", params: { id: params.entry } };
  }
  if (path.startsWith("/app/journal/books")) return "/books";
  if (path.startsWith("/app/journal")) return "/journal";
  if (path.startsWith("/app/memories")) return "/memories";
  if (path.startsWith("/app/muse")) return "/muse";
  const moment = path.match(/^\/app\/moments\/([0-9a-f-]{36})(\/editor)?$/);
  if (moment) return { pathname: "/moments/[id]", params: { id: moment[1] } };
  if (path.startsWith("/app/moments")) return "/moments";
  if (path.startsWith("/app/gifts")) return "/gifts";
  if (path.startsWith("/app/settings/billing")) return "/billing";
  const cap = path.match(/^\/app\/capsules\/([0-9a-f-]{36})$/);
  if (cap) return { pathname: "/capsules/[id]", params: { id: cap[1] } };
  if (path.startsWith("/app/capsules")) return "/capsules";
  if (path.startsWith("/app/rituals")) return "/rituals";
  if (path.startsWith("/app/circle")) return "/circle";
  return null;
}
