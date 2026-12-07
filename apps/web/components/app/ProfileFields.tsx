"use client";

import { useMemo } from "react";
import { SUPPORTED_LANGUAGES } from "@lluvia/validation";
import { FieldError } from "@/components/auth/AuthShell";
import { listTimezones } from "@/lib/timezones";

export interface ProfileDraft {
  display_name: string;
  preferred_language: string;
  timezone: string;
}

export function ProfileFields({
  value, onChange, errors,
}: { value: ProfileDraft; onChange: (v: ProfileDraft) => void; errors: Record<string, string> }) {
  const zones = useMemo(() => {
    const all = listTimezones();
    return all.includes(value.timezone) ? all : [value.timezone, ...all];
  }, [value.timezone]);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="display_name" className="label">Display name</label>
        <input id="display_name" className="input" value={value.display_name} maxLength={60}
          autoComplete="given-name" aria-invalid={!!errors.display_name} aria-describedby="display_name-error"
          onChange={(e) => onChange({ ...value, display_name: e.target.value })} />
        <FieldError id="display_name-error" message={errors.display_name} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="preferred_language" className="label">Preferred language</label>
          <select id="preferred_language" className="input" value={value.preferred_language}
            onChange={(e) => onChange({ ...value, preferred_language: e.target.value })}>
            {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="timezone" className="label">Timezone</label>
          <select id="timezone" className="input" value={value.timezone}
            onChange={(e) => onChange({ ...value, timezone: e.target.value })}>
            {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </select>
          <FieldError id="timezone-error" message={errors.timezone} />
        </div>
      </div>
    </div>
  );
}
