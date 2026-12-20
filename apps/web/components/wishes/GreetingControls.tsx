"use client";

import Link from "next/link";
import type { AIStatus, AIUsage, ContextUsed, GreetingLength, GreetingOccasion, GreetingOptions, GreetingTone } from "@lluvia/contracts";
import {
  GREETING_LANGUAGES, GREETING_OCCASION_LABELS, GREETING_OCCASIONS, GREETING_TONE_LABELS, GREETING_TONES,
} from "@lluvia/contracts";

export interface GreetingSettings {
  occasion: GreetingOccasion;
  custom_occasion: string;
  language: string;
  tone: GreetingTone;
  length: GreetingLength;
  options: GreetingOptions;
}

const SCALES: { key: "emotional_intensity" | "humour" | "formality" | "personalisation"; label: string; low: string; high: string }[] = [
  { key: "emotional_intensity", label: "Emotion", low: "Light", high: "Deep" },
  { key: "humour", label: "Humour", low: "None", high: "Playful" },
  { key: "formality", label: "Formality", low: "Relaxed", high: "Formal" },
  { key: "personalisation", label: "Personal touch", low: "General", high: "Very personal" },
];

export function AIUsageMeter({ usage, label = "AI greetings this month" }: { usage: AIUsage; label?: string }) {
  const pct = usage.limit > 0 ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0;
  return (
    <div className="min-w-[180px]">
      <div className="flex justify-between gap-3 text-xs text-muted-rose">
        <span>{label}: {usage.used} of {usage.limit}</span>
        {usage.used >= usage.limit && (
          <Link href="/app/settings/billing" className="font-medium text-metallic-crimson hover:underline">Upgrade</Link>
        )}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-soft-blush" role="progressbar" aria-label={label}
        aria-valuenow={usage.used} aria-valuemin={0} aria-valuemax={usage.limit}>
        <div className={`h-full rounded-full ${pct >= 100 ? "bg-[#C1121F]" : "bg-metallic-crimson"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Says plainly when the server has no AI provider and is producing labelled sample text instead. */
export function AIAvailabilityNote({ status }: { status: AIStatus | undefined }) {
  if (!status) return null;
  if (!status.available) {
    return (
      <p role="status" className="rounded-lg border border-muted-rose/20 bg-white/70 px-4 py-3 text-sm text-charcoal/80">
        AI writing isn&apos;t set up on this server yet. You can still write greetings yourself and start from templates.
      </p>
    );
  }
  if (status.simulated) {
    return (
      <p role="status" className="rounded-lg border border-metallic-rose-gold/50 bg-soft-blush/60 px-4 py-3 text-sm text-deep-burgundy">
        <strong className="font-semibold">Development mode:</strong> no AI provider is connected, so “Write with AI”
        produces clearly labelled sample text in English. It can&apos;t translate or change tone.
      </p>
    );
  }
  return null;
}

const FIELD_LABELS: Record<string, string> = {
  interests: "interests", hobbies: "hobbies", favourite_colours: "favourite colours", favourite_foods: "favourite foods",
  nickname: "nickname", notes: "notes",
};

/** Says what the AI request was given about the person (source attribution). */
export function ContextUsedNote({ used }: { used: ContextUsed | null | undefined }) {
  if (!used) return null;
  const parts = [
    used.fields.length ? `their ${used.fields.map((f) => FIELD_LABELS[f] ?? f).join(", ")}` : null,
    used.memories.length ? `${used.memories.length === 1 ? "a memory" : `${used.memories.length} memories`} (${used.memories.map((m) => `“${m.title}”`).join(", ")})` : null,
    used.previous_greetings ? "your recent greetings to them, to avoid repeating" : null,
    used.writing_style ? "your writing-style examples" : null,
  ].filter(Boolean);
  return (
    <p className="text-xs text-muted-rose">
      {parts.length ? `Written using ${parts.join("; ")}.` : "Nothing you've saved about them was used."}
    </p>
  );
}

export function DevNotice({ notice }: { notice: string | null | undefined }) {
  if (!notice) return null;
  return (
    <p role="status" className="rounded-lg border border-metallic-rose-gold/50 bg-soft-blush/60 px-4 py-2.5 text-sm text-deep-burgundy">
      {notice}
    </p>
  );
}

export function GreetingControls({ value, onChange, idPrefix = "g", compact = false }: {
  value: GreetingSettings;
  onChange: (next: GreetingSettings) => void;
  idPrefix?: string;
  compact?: boolean;
}) {
  const set = <K extends keyof GreetingSettings>(k: K, v: GreetingSettings[K]) => onChange({ ...value, [k]: v });
  const setOpt = <K extends keyof GreetingOptions>(k: K, v: GreetingOptions[K]) =>
    onChange({ ...value, options: { ...value.options, [k]: v } });
  const id = (s: string) => `${idPrefix}-${s}`;

  return (
    <div className="space-y-5">
      <div className={`grid gap-4 ${compact ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
        <div>
          <label htmlFor={id("occasion")} className="label">Occasion</label>
          <select id={id("occasion")} className="input" value={value.occasion}
            onChange={(e) => set("occasion", e.target.value as GreetingOccasion)}>
            {GREETING_OCCASIONS.map((o) => <option key={o} value={o}>{GREETING_OCCASION_LABELS[o]}</option>)}
          </select>
        </div>
        {value.occasion === "custom" && (
          <div>
            <label htmlFor={id("custom")} className="label">What&apos;s the occasion?</label>
            <input id={id("custom")} className="input" maxLength={60} value={value.custom_occasion}
              placeholder="e.g. New home" onChange={(e) => set("custom_occasion", e.target.value)} />
          </div>
        )}
        <div>
          <label htmlFor={id("language")} className="label">Language</label>
          <select id={id("language")} className="input" value={value.language} onChange={(e) => set("language", e.target.value)}>
            {GREETING_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.code === "en" ? l.label : `${l.label} · ${l.native}`}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={id("tone")} className="label">Tone</label>
          <select id={id("tone")} className="input" value={value.tone} onChange={(e) => set("tone", e.target.value as GreetingTone)}>
            {GREETING_TONES.map((t) => <option key={t} value={t}>{GREETING_TONE_LABELS[t]}</option>)}
          </select>
        </div>
        <fieldset>
          <legend className="label">Length</legend>
          <div className="flex gap-2">
            {(["short", "medium", "long"] as const).map((l) => (
              <label key={l} className={`flex-1 cursor-pointer rounded-md border px-3 py-2.5 text-center text-sm capitalize transition ${
                value.length === l ? "border-metallic-crimson bg-soft-blush font-medium text-deep-burgundy" : "border-muted-rose/25 bg-white text-charcoal/80"}`}>
                <input type="radio" name={id("length")} value={l} checked={value.length === l} className="sr-only" aria-label={l}
                  onChange={() => set("length", l)} />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Emoji</legend>
          <div className="flex gap-2">
            {(["none", "some", "lots"] as const).map((l) => (
              <label key={l} className={`flex-1 cursor-pointer rounded-md border px-3 py-2.5 text-center text-sm capitalize transition ${
                value.options.emoji === l ? "border-metallic-crimson bg-soft-blush font-medium text-deep-burgundy" : "border-muted-rose/25 bg-white text-charcoal/80"}`}>
                <input type="radio" name={id("emoji")} value={l} checked={value.options.emoji === l} className="sr-only" aria-label={l}
                  onChange={() => setOpt("emoji", l)} />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className={`grid gap-x-6 gap-y-4 ${compact ? "" : "sm:grid-cols-2"}`}>
        {SCALES.map((s) => (
          <div key={s.key}>
            <div className="flex items-baseline justify-between">
              <label htmlFor={id(s.key)} className="text-sm font-medium text-deep-burgundy">{s.label}</label>
              <span className="text-xs text-muted-rose">{value.options[s.key]} of 5</span>
            </div>
            <input id={id(s.key)} type="range" min={1} max={5} step={1} value={value.options[s.key]}
              aria-valuetext={`${value.options[s.key]} of 5`}
              onChange={(e) => setOpt(s.key, Number(e.target.value))} className="mt-1 w-full accent-[#C9184A]" />
            <div className="flex justify-between text-[11px] text-muted-rose/80"><span>{s.low}</span><span>{s.high}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}
