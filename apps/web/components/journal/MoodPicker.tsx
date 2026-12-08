"use client";

import { useState } from "react";
import type { MoodKind } from "@lluvia/contracts";
import { MOODS } from "@/lib/journal";

export interface MoodChoice { mood: MoodKind; intensity: number | null; custom_label: string | null; note: string | null }

/** Self-reported mood (spec §14): optional intensity and note. No scoring, no interpretation. */
export function MoodPicker({ onSave, busy, withNote = true, idPrefix = "mood" }: {
  onSave: (c: MoodChoice) => void; busy?: boolean; withNote?: boolean; idPrefix?: string;
}) {
  const [mood, setMood] = useState<MoodKind | null>(null);
  const [intensity, setIntensity] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="label">How are you feeling?</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Mood">
          {MOODS.map((m) => (
            <button key={m.value} type="button" role="radio" aria-checked={mood === m.value}
              onClick={() => { setMood(m.value); setError(null); }}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${
                mood === m.value ? "border-metallic-crimson bg-soft-blush text-deep-burgundy" : "border-muted-rose/20 bg-white text-charcoal hover:border-muted-rose/50"}`}>
              <span aria-hidden>{m.emoji}</span>{m.label}
            </button>
          ))}
        </div>
      </fieldset>
      {mood === "custom" && (
        <div>
          <label htmlFor={`${idPrefix}-label`} className="label">Name it</label>
          <input id={`${idPrefix}-label`} className="input-sm w-full max-w-xs" maxLength={40} value={label}
            onChange={(e) => setLabel(e.target.value)} aria-invalid={Boolean(error)} />
        </div>
      )}
      {mood && (
        <>
          <fieldset>
            <legend className="text-sm text-muted-rose">How strongly? (optional)</legend>
            <div className="mt-1 flex gap-1.5" role="radiogroup" aria-label="Intensity">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={intensity === n} aria-label={`${n} of 5`}
                  onClick={() => setIntensity(intensity === n ? null : n)}
                  className={`h-9 w-9 rounded-full border text-sm ${intensity === n ? "border-metallic-crimson bg-metallic-crimson text-white" : "border-muted-rose/25 bg-white text-deep-burgundy"}`}>
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
          {withNote && (
            <div>
              <label htmlFor={`${idPrefix}-note`} className="text-sm text-muted-rose">A few words (optional)</label>
              <input id={`${idPrefix}-note`} className="input-sm mt-1 w-full" maxLength={500} value={note}
                onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-[#A30E19]">{error}</p>}
          <button type="button" className="btn-secondary !py-2" disabled={busy} onClick={() => {
            if (mood === "custom" && !label.trim()) { setError("Give your mood a name."); return; }
            onSave({ mood, intensity, custom_label: mood === "custom" ? label.trim() : null, note: note.trim() || null });
            setMood(null); setIntensity(null); setLabel(""); setNote("");
          }}>
            Save mood
          </button>
        </>
      )}
    </div>
  );
}
