/**
 * Journal constants and helpers for the phone app. They mirror apps/web/lib/journal.ts (labels, moods,
 * prompts) so both apps describe entries the same way.
 */
import * as Crypto from "expo-crypto";
import { ApiError } from "@lluvia/api-client";
import type { EntryType, MoodKind } from "@lluvia/contracts";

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

export const newId = () => Crypto.randomUUID();
export const randomBytes = (n: number) => Crypto.getRandomBytes(n);

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function parseIso(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export const dayLabel = (s: string) =>
  parseIso(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}_'’-]+/gu) ?? []).length;

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

const PROMPTS = [
  "What made you smile today?",
  "Who would you like to thank, and for what?",
  "What's one thing you'd like to remember about this week?",
  "What felt heavy today, and what helped?",
  "Describe a small moment you'd usually forget.",
  "What did you learn about yourself recently?",
  "Where did you feel most like yourself today?",
];
export function promptForDay(d = new Date()): string {
  const day = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
  return PROMPTS[((day % PROMPTS.length) + PROMPTS.length) % PROMPTS.length];
}

export function journalError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (err instanceof ApiError) {
    if (err.code === "network_unavailable") return "You're offline. Your writing is kept on this phone and will sync when you reconnect.";
    if (err.code === "storage_limit_reached") return "Your journal storage is full. Remove some photos or voice notes, or upgrade for more space.";
    return err.message || fallback;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}
