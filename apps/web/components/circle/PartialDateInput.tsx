"use client";

import type { PartialDate } from "@lluvia/contracts";
import { monthName } from "@/lib/circle";

export interface PartialDateDraft {
  day: string;
  month: string;
  year: string;
}

export const emptyDate: PartialDateDraft = { day: "", month: "", year: "" };

export const draftFromPartial = (d?: { day: number; month: number; year?: number | null } | null): PartialDateDraft =>
  d ? { day: String(d.day), month: String(d.month), year: d.year ? String(d.year) : "" } : emptyDate;

/** null = left blank; "invalid" = partially filled or impossible date. */
export function partialFromDraft(d: PartialDateDraft): PartialDate | null | "invalid" {
  if (!d.day && !d.month && !d.year) return null;
  const day = Number(d.day), month = Number(d.month), year = d.year ? Number(d.year) : null;
  if (!day || !month) return "invalid";
  if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) return "invalid";
  const probe = new Date(year ?? 2000, month - 1, day);
  if (probe.getMonth() !== month - 1) return "invalid";
  return { day, month, year };
}

export function PartialDateInput({ id, label, value, onChange, yearOptional = true, error }: {
  id: string;
  label: string;
  value: PartialDateDraft;
  onChange: (v: PartialDateDraft) => void;
  yearOptional?: boolean;
  error?: string;
}) {
  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="label">{label}</legend>
      <div className="flex gap-2">
        <label className="sr-only" htmlFor={`${id}-day`}>{label} day</label>
        <select id={`${id}-day`} className="input-sm w-20" value={value.day}
          onChange={(e) => onChange({ ...value, day: e.target.value })}>
          <option value="">Day</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
        <label className="sr-only" htmlFor={`${id}-month`}>{label} month</label>
        <select id={`${id}-month`} className="input-sm flex-1" value={value.month}
          onChange={(e) => onChange({ ...value, month: e.target.value })}>
          <option value="">Month</option>
          {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1)}</option>)}
        </select>
        <label className="sr-only" htmlFor={`${id}-year`}>{label} year{yearOptional ? " (optional)" : ""}</label>
        <input id={`${id}-year`} className="input-sm w-24" inputMode="numeric" maxLength={4}
          placeholder={yearOptional ? "Year?" : "Year"} value={value.year}
          onChange={(e) => onChange({ ...value, year: e.target.value.replace(/\D/g, "") })} />
      </div>
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-[#A30E19]">{error}</p>}
    </fieldset>
  );
}
