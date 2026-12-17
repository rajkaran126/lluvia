"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MOMENT_COMPONENT_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useContacts, useMomentTemplates } from "@/lib/queries";

const CATEGORY_LABELS: Record<string, string> = {
  birthday: "Birthdays", anniversary: "Anniversaries", friendship: "Friendship", family: "Family", proposal: "Proposals",
  graduation: "Graduations", wedding: "Weddings", festival: "Festivals", appreciation: "Appreciation", custom: "Custom & invitations",
};
const SWATCH: Record<string, string> = {
  rose: "linear-gradient(135deg,#FFF5F7,#F2B8C6)", midnight: "linear-gradient(135deg,#1E0A14,#5C1A35)",
  pearl: "linear-gradient(135deg,#FFFDF9,#E9E1D6)", gold: "linear-gradient(135deg,#FFF8EC,#E5C98F)",
};

function CreateMoment() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const templates = useMomentTemplates();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [category, setCategory] = useState<string>("all");
  const [picked, setPicked] = useState<string | null>(params.get("template"));
  const [contactId, setContactId] = useState(params.get("contact") ?? "");
  const [recipient, setRecipient] = useState("");
  const [title, setTitle] = useState("");

  useEffect(() => {
    if (picked) document.getElementById("moment-details")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [picked]);

  const create = useMutation({
    mutationFn: () => api.moments.create({ template_key: picked!, contact_id: contactId || null,
      recipient_name: recipient.trim() || undefined, title: title.trim() || undefined }),
    onSuccess: (m) => { void invalidateCelebrations(qc); router.push(`/app/moments/${m.id}/editor`); },
  });

  const list = (templates.data ?? []).filter((t) => category === "all" || t.category === category);
  const chosen = templates.data?.find((t) => t.key === picked);
  const cats = Array.from(new Set((templates.data ?? []).map((t) => t.category)));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <Link href="/app/moments" className="text-sm text-metallic-crimson hover:underline">← Surprise pages</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Choose a template</h1>
        <p className="mt-2 text-charcoal/75">Everything in a template can be changed, reordered or removed afterwards.</p>
      </header>

      <div role="group" aria-label="Filter templates" className="flex flex-wrap gap-2">
        {["all", ...cats].map((c) => (
          <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
            className={category === c ? "chip-strong !px-3.5 !py-1.5 !text-sm" : "chip-muted !px-3.5 !py-1.5 !text-sm hover:bg-white"}>
            {c === "all" ? "All" : CATEGORY_LABELS[c] ?? c}
          </button>
        ))}
      </div>

      <FormError message={errorMessage(templates.error)} />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((t) => (
          <li key={t.key}>
            <button type="button" onClick={() => setPicked(t.key)} disabled={!t.available} aria-pressed={picked === t.key}
              className={`card flex h-full w-full flex-col p-0 text-left transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 ${picked === t.key ? "ring-2 ring-metallic-crimson" : ""}`}>
              <span aria-hidden="true" className="block h-20 rounded-t-xl" style={{ background: SWATCH[t.theme] }} />
              <span className="flex flex-1 flex-col p-4">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display text-xl text-deep-burgundy">{t.name}</span>
                  {t.premium && <span className="chip-strong">Plus</span>}
                </span>
                <span className="mt-1 text-sm text-charcoal/75">{t.description}</span>
                <span className="mt-3 text-xs text-muted-rose">{t.sections.map((s) => MOMENT_COMPONENT_LABELS[s]).join(" · ")}</span>
                {!t.available && <span className="mt-2 text-xs text-muted-rose">Part of LLUVIA Plus.</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {chosen && (
        <form id="moment-details" className="card space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <h2 className="font-display text-2xl text-deep-burgundy">{chosen.name}: who&apos;s it for?</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="m-contact" className="label">Person in your Circle (optional)</label>
              <select id="m-contact" className="input" value={contactId} onChange={(e) => setContactId(e.target.value)}>
                <option value="">No one in particular</option>
                {contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="m-name" className="label">Name to show on the page</label>
              <input id="m-name" className="input" value={recipient} maxLength={60} onChange={(e) => setRecipient(e.target.value)}
                placeholder={contactId ? "Their first name" : "e.g. Asha"} aria-describedby="m-name-hint" />
              <p id="m-name-hint" className="mt-1 text-xs text-muted-rose">Only what you type or choose appears on the page.</p>
            </div>
            <div>
              <label htmlFor="m-title" className="label">Title for you (optional)</label>
              <input id="m-title" className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
            </div>
          </div>
          <p className="text-sm text-muted-rose">Choosing a person only helps you find the page later. Their details aren&apos;t put on it.</p>
          <FormError message={errorMessage(create.error)} />
          <button type="submit" className="btn-primary" disabled={create.isPending}>{create.isPending ? "Creating…" : "Create and edit"}</button>
        </form>
      )}
    </div>
  );
}

export default function CreateMomentPage() {
  return <Suspense fallback={null}><CreateMoment /></Suspense>;
}
