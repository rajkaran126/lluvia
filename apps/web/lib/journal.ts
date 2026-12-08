import type { EntryType, JournalDoc, MoodKind } from "@lluvia/contracts";

export const ENTRY_TYPES: { value: EntryType; label: string; hint: string }[] = [
  { value: "daily", label: "Daily", hint: "How today went" },
  { value: "personal", label: "Personal", hint: "Anything on your mind" },
  { value: "gratitude", label: "Gratitude", hint: "What you're thankful for" },
  { value: "dream", label: "Dream", hint: "What you dreamt" },
  { value: "travel", label: "Travel", hint: "Places and journeys" },
  { value: "relationship", label: "Relationship", hint: "The people in your life" },
  { value: "achievement", label: "Achievement", hint: "Something you're proud of" },
  { value: "reflection", label: "Reflection", hint: "Looking back" },
  { value: "goals", label: "Goals", hint: "What you're working towards" },
  { value: "photo", label: "Photo", hint: "A moment in pictures" },
  { value: "voice", label: "Voice", hint: "Spoken, not typed" },
  { value: "private_letter", label: "Private letter", hint: "A letter you keep" },
  { value: "unsent_letter", label: "Unsent letter", hint: "Words for someone — never sent" },
  { value: "future_letter", label: "Letter to future me", hint: "Sealed until a date you choose" },
];

export const LETTER_TYPES: EntryType[] = ["private_letter", "unsent_letter", "future_letter"];
export const typeLabel = (t: EntryType) => ENTRY_TYPES.find((x) => x.value === t)?.label ?? t;

export const MOODS: { value: MoodKind; label: string; emoji: string; colour: string }[] = [
  { value: "happy", label: "Happy", emoji: "😊", colour: "#F6B93B" },
  { value: "excited", label: "Excited", emoji: "🤩", colour: "#FF758F" },
  { value: "calm", label: "Calm", emoji: "😌", colour: "#7FB7A4" },
  { value: "grateful", label: "Grateful", emoji: "🙏", colour: "#C58A82" },
  { value: "neutral", label: "Neutral", emoji: "😐", colour: "#B8A9AE" },
  { value: "tired", label: "Tired", emoji: "😴", colour: "#8E9BB5" },
  { value: "stressed", label: "Stressed", emoji: "😣", colour: "#D9822B" },
  { value: "sad", label: "Sad", emoji: "😢", colour: "#6C8EBF" },
  { value: "frustrated", label: "Frustrated", emoji: "😤", colour: "#C1121F" },
  { value: "custom", label: "Something else", emoji: "✳️", colour: "#79515E" },
];
export const moodInfo = (m: MoodKind) => MOODS.find((x) => x.value === m) ?? MOODS[MOODS.length - 1];

export const emptyDoc = (): JournalDoc => ({ type: "doc", content: [{ type: "paragraph" }] });

/** Plain text of a document — the same rules as the API's journal_doc.plain_text. */
export function docText(doc: JournalDoc | null | undefined): string {
  if (!doc) return "";
  const lines: string[] = [];
  const inline = (nodes?: { type: string; text?: string }[]) =>
    (nodes ?? []).map((n) => (n.type === "text" ? n.text : "\n")).join("");
  const walk = (node: { type: string; content?: unknown[] }) => {
    if (node.type === "paragraph" || node.type === "heading") lines.push(inline(node.content as never));
    else if (node.content) for (const c of node.content) walk(c as never);
  };
  for (const b of doc.content) walk(b as never);
  return lines.join("\n").trim();
}

export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}_'’-]+/gu) ?? []).length;
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 200));

export function newId(): string {
  return crypto.randomUUID();
}

export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Reflection prompts (not AI). Chosen by day so the same prompt shows all day. */
const PROMPTS = [
  "What made you smile today?",
  "Who would you like to thank, and for what?",
  "What's one thing you'd like to remember about this week?",
  "What felt heavy today, and what helped?",
  "Describe a small moment you'd usually forget.",
  "What are you looking forward to?",
  "What did you learn about yourself recently?",
  "Write to someone you miss.",
];
export const promptForDay = (iso: string) =>
  PROMPTS[[...iso].reduce((a, c) => a + c.charCodeAt(0), 0) % PROMPTS.length];

/** Human message for journal API errors. */
export function journalError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const e = err as { code?: string; message?: string; details?: { used_bytes?: number; limit_bytes?: number } };
  if (!e) return fallback;
  if (e.code === "storage_limit_reached" && e.details?.limit_bytes) {
    return `Your journal storage is full (${formatBytes(e.details.used_bytes ?? 0)} of ${formatBytes(e.details.limit_bytes)}). Remove some photos or voice notes, or upgrade for more space.`;
  }
  if (e.code === "network_unavailable") return "You're offline. Your writing is kept on this device and will sync when you reconnect.";
  return e.message || fallback;
}
