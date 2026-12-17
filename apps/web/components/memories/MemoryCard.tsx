"use client";

import type { Memory } from "@lluvia/contracts";
import { MEMORY_CATEGORY_LABELS } from "@lluvia/contracts";
import { Icons } from "@/components/icons";

export function originLabel(m: Memory) {
  const src = m.sources[0];
  if (m.origin === "journal") return src?.source_deleted_at ? "From a diary entry (since deleted)" : "From your diary";
  if (m.origin === "muse") return "Saved with Muse";
  return null;
}

export function MemoryCard({ m, selected, onSelect, onEdit, onDelete, onToggleAI }: {
  m: Memory;
  selected?: boolean;
  onSelect?: (v: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleAI: () => void;
}) {
  const origin = originLabel(m);
  return (
    <li className="card flex gap-3 p-4">
      {onSelect && (
        <input type="checkbox" className="mt-1.5 h-4 w-4 flex-none accent-[#C9184A]" checked={selected}
          aria-label={`Select “${m.title}”`} onChange={(e) => onSelect(e.target.checked)} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {m.is_pinned && <span className="sr-only">Pinned.</span>}
          {m.is_pinned && <Icons.star className="h-4 w-4 text-metallic-crimson" aria-hidden />}
          <h3 className="font-medium text-deep-burgundy">{m.title}</h3>
          <span className="rounded-full bg-soft-blush px-2 py-0.5 text-xs text-deep-burgundy">{MEMORY_CATEGORY_LABELS[m.category]}</span>
          {!m.ai_allowed && <span className="rounded-full border border-muted-rose/25 px-2 py-0.5 text-xs text-muted-rose">AI off</span>}
        </div>
        {m.body && <p className="mt-1 whitespace-pre-line text-sm text-charcoal/80">{m.body}</p>}
        <p className="mt-2 text-xs text-muted-rose">
          {[m.contact_name, m.happened_on && new Date(`${m.happened_on}T00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }), origin,
            m.score !== null && m.score !== undefined ? `match ${Math.round(m.score * 100)}%` : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex flex-none flex-col items-end gap-1 sm:flex-row sm:items-start">
        <button type="button" className="btn-ghost px-2.5 py-1 text-sm" onClick={onToggleAI}
          aria-label={`${m.ai_allowed ? "Stop AI using" : "Let AI use"} “${m.title}”`}>
          {m.ai_allowed ? "Turn AI off" : "Allow AI"}
        </button>
        <button type="button" className="btn-ghost px-2.5 py-1 text-sm" onClick={onEdit} aria-label={`Edit “${m.title}”`}>Edit</button>
        <button type="button" className="btn-ghost px-2.5 py-1 text-sm text-[#A30E19]" onClick={onDelete} aria-label={`Delete “${m.title}”`}>Delete</button>
      </div>
    </li>
  );
}
