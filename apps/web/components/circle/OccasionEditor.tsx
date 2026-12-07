"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isVersionConflict } from "@lluvia/api-client";
import type { Occasion, OccasionKind } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { PartialDateInput, draftFromPartial, emptyDate, partialFromDraft } from "@/components/circle/PartialDateInput";
import { api } from "@/lib/api";
import { KIND_LABELS, errorMessage } from "@/lib/circle";
import { invalidateCircle } from "@/lib/queries";

/** Add or edit one occasion. `contactId` null = an occasion not tied to a person (e.g. a family event). */
export function OccasionEditor({ occasion, contactId, people, onDone }: {
  occasion?: Occasion;
  contactId: string | null;
  /** When given (calendar), lets the person choose who the occasion belongs to. */
  people?: { id: string; display_name: string }[];
  onDone: () => void;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const [kind, setKind] = useState<OccasionKind>(occasion?.kind ?? "birthday");
  const [owner, setOwner] = useState<string>(occasion?.contact_id ?? contactId ?? "");
  const [title, setTitle] = useState(occasion && occasion.kind === "custom" ? occasion.title : "");
  const [date, setDate] = useState(occasion ? draftFromPartial(occasion) : emptyDate);
  const [recurrence, setRecurrence] = useState<"yearly" | "none">(occasion?.recurrence ?? "yearly");
  const [feb29, setFeb29] = useState<"feb28" | "mar1">(occasion?.feb29_policy ?? "feb28");
  const [notes, setNotes] = useState(occasion?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(occasion?.version ?? 0);

  const save = useMutation({
    mutationFn: async () => {
      const parsed = partialFromDraft(date);
      if (parsed === null || parsed === "invalid") throw new Error("Choose a day and month that exist.");
      if (recurrence === "none" && !parsed.year) throw new Error("A one-time occasion needs a year.");
      const needsTitle = kind === "custom" || !owner;
      if (needsTitle && !title.trim()) throw new Error("Give this occasion a name.");
      const body = {
        kind, date: parsed, recurrence, feb29_policy: feb29, notes: notes.trim() || null,
        title: title.trim() || null,
      };
      return occasion
        ? api.occasions.update(occasion.id, { ...body, version })
        : api.occasions.create({ ...body, contact_id: owner || null });
    },
    onSuccess: () => {
      void invalidateCircle(qc);
      onDone();
    },
    onError: (err) => {
      if (isVersionConflict(err)) {
        const current = err.details.current as Occasion;
        setVersion(current.version);
        setError("This occasion was changed on another device. Your edits are still here — save again to keep them, or cancel to keep the other change.");
        void invalidateCircle(qc);
      } else {
        setError(err instanceof Error && !("code" in err) ? err.message : errorMessage(err));
      }
    },
  });

  const isFeb29 = date.month === "2" && date.day === "29";
  const f = (n: string) => `${uid}-${n}`;

  return (
    <form noValidate className="space-y-4 rounded-lg border border-muted-rose/15 bg-white p-4"
      onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }}>
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        {people && (
          <div className="sm:col-span-2">
            <label htmlFor={f("who")} className="label">Who is it for?</label>
            <select id={f("who")} className="input-sm w-full" value={owner} disabled={Boolean(occasion)}
              onChange={(e) => setOwner(e.target.value)}>
              <option value="">No one in particular</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label htmlFor={f("kind")} className="label">Type</label>
          <select id={f("kind")} className="input-sm w-full" value={kind} onChange={(e) => setKind(e.target.value as OccasionKind)}>
            {(Object.keys(KIND_LABELS) as OccasionKind[]).map((k) => <option key={k} value={k}>{k === "custom" ? "Something else" : KIND_LABELS[k]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={f("title")} className="label">
            Name {kind !== "custom" && owner ? <span className="font-normal text-muted-rose">(optional)</span> : null}
          </label>
          <input id={f("title")} className="input-sm w-full" value={title} maxLength={120}
            placeholder={kind === "custom" ? "e.g. Graduation, Housewarming" : "We'll name it for you"}
            onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      <PartialDateInput id={f("date")} label="Date" value={date} onChange={setDate} yearOptional={recurrence === "yearly"} />
      <fieldset>
        <legend className="label">Repeats</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name={f("rec")} className="accent-[#C9184A]" checked={recurrence === "yearly"} onChange={() => setRecurrence("yearly")} />Every year</label>
          <label className="flex items-center gap-2"><input type="radio" name={f("rec")} className="accent-[#C9184A]" checked={recurrence === "none"} onChange={() => setRecurrence("none")} />Just once</label>
        </div>
      </fieldset>
      {isFeb29 && recurrence === "yearly" && (
        <fieldset>
          <legend className="label">In years without 29 February, mark it on</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name={f("feb")} className="accent-[#C9184A]" checked={feb29 === "feb28"} onChange={() => setFeb29("feb28")} />28 February</label>
            <label className="flex items-center gap-2"><input type="radio" name={f("feb")} className="accent-[#C9184A]" checked={feb29 === "mar1"} onChange={() => setFeb29("mar1")} />1 March</label>
          </div>
        </fieldset>
      )}
      <div>
        <label htmlFor={f("notes")} className="label">Notes <span className="font-normal text-muted-rose">(optional)</span></label>
        <textarea id={f("notes")} className="input-sm min-h-[64px] w-full" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn-primary px-5 py-2 text-sm" disabled={save.isPending}>
          {save.isPending ? "Saving…" : occasion ? "Save occasion" : "Add occasion"}
        </button>
      </div>
    </form>
  );
}
