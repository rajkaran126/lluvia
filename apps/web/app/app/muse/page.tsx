"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MuseAction, MuseMessage } from "@lluvia/contracts";
import { MUSE_TOOL_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { AIUsageMeter, DevNotice } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import {
  invalidateFlow, invalidateIntelligence, invalidateJournal, queryKeys, useIntelligenceStatus, useMuseConversation,
  useMuseConversations,
} from "@/lib/queries";

const EXAMPLES = [
  "What birthdays are coming up this month?",
  "Gift ideas for Kabir",
  "Make a birthday surprise for Meera",
  "Draft a birthday greeting for Rohit",
  "Remind me to call Amma tomorrow at 6pm",
  "What do I know about Kabir?",
];

const ACTION_STATE: Record<MuseAction["status"], string> = {
  proposed: "Waiting for your approval", executed: "Done", rejected: "Dismissed", failed: "Couldn't be done",
  expired: "Expired",
};

function ActionCard({ a, conversationId }: { a: MuseAction; conversationId: string }) {
  const qc = useQueryClient();
  const decide = useMutation({
    mutationFn: (approve: boolean) => (approve ? api.muse.approve(a.id) : api.muse.reject(a.id)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.museConversation(conversationId) });
      void invalidateFlow(qc); void invalidateIntelligence(qc); void invalidateJournal(qc);
    },
  });
  const link = a.result?.link as string | undefined;
  return (
    <div className="rounded-lg border border-metallic-rose-gold/50 bg-white p-3 text-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-rose">Suggestion · {ACTION_STATE[a.status]}</p>
      <p className="mt-1 text-deep-burgundy">{a.summary}</p>
      {a.error && <p className="mt-1 text-[#A30E19]">{a.error}</p>}
      <FormError message={errorMessage(decide.error)} />
      {a.status === "proposed" && (
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn-primary px-3 py-1.5" disabled={decide.isPending} onClick={() => decide.mutate(true)}>
            Approve
          </button>
          <button type="button" className="btn-ghost px-3 py-1.5" disabled={decide.isPending} onClick={() => decide.mutate(false)}>
            Dismiss
          </button>
        </div>
      )}
      {a.status === "executed" && link && (
        <Link href={link} className="mt-2 inline-block font-medium text-metallic-crimson hover:underline">Open</Link>
      )}
    </div>
  );
}

function Steps({ steps }: { steps: MuseMessage[] }) {
  if (!steps.length) return null;
  return (
    <ul className="space-y-0.5 text-xs text-muted-rose" aria-label="What Muse did">
      {steps.map((s) => {
        const failed = Boolean(s.tool_payload?.result && "error" in s.tool_payload.result);
        return (
          <li key={s.id} className="flex items-center gap-1.5">
            <Icons.check className="h-3 w-3" aria-hidden />
            {MUSE_TOOL_LABELS[s.tool_name ?? ""] ?? s.tool_name}{failed ? " — didn't work" : ""}
          </li>
        );
      })}
    </ul>
  );
}

function Conversation({ id }: { id: string }) {
  const qc = useQueryClient();
  const conv = useMuseConversation(id);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const send = useMutation({
    mutationFn: (t: string) => api.muse.send(id, t),
    onMutate: (t) => { setPending(t); setText(""); },
    onSuccess: (turn) => {
      setNotice(turn.notice);
      void qc.invalidateQueries({ queryKey: queryKeys.museConversation(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.museConversations });
      void invalidateIntelligence(qc);
      if (turn.messages.some((m) => m.tool_name === "draft_greeting")) void qc.invalidateQueries({ queryKey: queryKeys.wishes });
    },
    onError: (_e, t) => setText(t),
    onSettled: () => setPending(null),
  });
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [conv.data?.messages.length, pending]);

  // Group tool steps with the assistant reply that follows them.
  const blocks: { user?: MuseMessage; steps: MuseMessage[]; reply?: MuseMessage }[] = [];
  for (const m of conv.data?.messages ?? []) {
    if (m.role === "user") blocks.push({ user: m, steps: [] });
    else if (m.role === "tool") (blocks.at(-1) ?? blocks[blocks.push({ steps: [] }) - 1]).steps.push(m);
    else (blocks.at(-1) ?? blocks[blocks.push({ steps: [] }) - 1]).reply = m;
  }
  const actionsFor = (b: (typeof blocks)[number]) => {
    const ids = new Set(b.steps.map((s) => s.tool_payload?.result?.proposal_id).filter(Boolean) as string[]);
    return (conv.data?.actions ?? []).filter((a) => ids.has(a.id));
  };

  return (
    <div className="flex min-h-[60vh] flex-col">
      <div className="flex-1 space-y-5 overflow-y-auto pb-4" aria-live="polite" aria-busy={send.isPending}>
        {blocks.length === 0 && !pending && (
          <div className="py-6 text-center text-charcoal/75">
            <Icons.muse className="mx-auto h-10 w-10 text-metallic-crimson" />
            <p className="mt-3">Ask about upcoming occasions, get a greeting drafted, or set up a reminder.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((e) => (
                <button key={e} type="button" className="rounded-full border border-muted-rose/25 bg-white px-3 py-1.5 text-sm hover:border-metallic-crimson"
                  onClick={() => setText(e)}>{e}</button>
              ))}
            </div>
          </div>
        )}
        {blocks.map((b, i) => (
          <div key={b.user?.id ?? `b${i}`} className="space-y-2">
            {b.user && (
              <p className="ml-auto max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-sm bg-deep-burgundy px-4 py-2.5 text-white">
                <span className="sr-only">You: </span>{b.user.content}
              </p>
            )}
            <Steps steps={b.steps} />
            {b.reply && (
              <div className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-bl-sm bg-white px-4 py-2.5 text-charcoal shadow-sm">
                <span className="sr-only">Muse: </span>{b.reply.content}
              </div>
            )}
            {actionsFor(b).map((a) => <ActionCard key={a.id} a={a} conversationId={id} />)}
          </div>
        ))}
        {pending && (
          <div className="space-y-2">
            <p className="ml-auto max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-sm bg-deep-burgundy px-4 py-2.5 text-white">{pending}</p>
            <p className="text-sm text-muted-rose" role="status">Muse is thinking…</p>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <DevNotice notice={notice} />
      <FormError message={errorMessage(send.error)} />
      <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(text.trim()); }}>
        <label htmlFor="muse-input" className="sr-only">Message Muse</label>
        <textarea id="muse-input" className="input min-h-[48px] flex-1 resize-y" rows={2} maxLength={2000} value={text}
          placeholder="Ask Muse…" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (text.trim() && !send.isPending) send.mutate(text.trim()); } }} />
        <button type="submit" className="btn-primary" disabled={!text.trim() || send.isPending}>
          <Icons.send className="h-4 w-4" />Send
        </button>
      </form>
      <p className="mt-2 text-xs text-muted-rose">
        Muse reads only what you&apos;ve allowed AI to use. It never sends anything — reminders, memories and diary entries
        happen only when you approve them.
      </p>
    </div>
  );
}

function MusePage() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const status = useIntelligenceStatus();
  const onPlan = status.data?.muse_on_plan ?? false;
  const convs = useMuseConversations(onPlan);
  const active = params.get("c") ?? convs.data?.[0]?.id ?? null;
  const [deleting, setDeleting] = useState<string | null>(null);

  const start = useMutation({
    mutationFn: api.muse.start,
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: queryKeys.museConversations }); router.replace(`/app/muse?c=${c.id}`); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.muse.remove(id),
    onSuccess: () => { setDeleting(null); router.replace("/app/muse"); void qc.invalidateQueries({ queryKey: queryKeys.muse }); },
  });
  useEffect(() => {
    if (onPlan && convs.data && convs.data.length === 0 && !start.isPending && !start.isSuccess && status.data?.ai.available) start.mutate();
  }, [onPlan, convs.data, start, status.data]);

  if (status.isLoading) return <p className="text-muted-rose" role="status">Loading…</p>;
  const s = status.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Muse</p>
          <h1 className="font-display text-4xl text-deep-burgundy">Your thoughtful companion.</h1>
        </div>
        {s && onPlan && <AIUsageMeter usage={s.assist_usage} label="AI assistance this month" />}
      </header>

      {s && !onPlan ? (
        <section className="card p-8 text-center">
          <Icons.muse className="mx-auto h-10 w-10 text-metallic-crimson" />
          <p className="mt-4 text-lg text-charcoal/80">Muse is part of LLUVIA Plus.</p>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted-rose">
            It looks up your occasions and memories, drafts greetings and suggests reminders — and always asks before
            it changes anything.
          </p>
          <Link href="/app/settings#plan" className="btn-primary mt-6">See plans</Link>
        </section>
      ) : s && !s.ai.available ? (
        <p role="status" className="card p-6 text-charcoal/80">Muse isn&apos;t available on this server yet: no AI provider is configured.</p>
      ) : (
        <>
          {s?.ai.simulated && (
            <p role="status" className="rounded-lg border border-metallic-rose-gold/50 bg-soft-blush/60 px-4 py-3 text-sm text-deep-burgundy">
              <strong className="font-semibold">Development mode:</strong> no AI provider is connected. This Muse is a
              rule-based stand-in that recognises a few fixed phrasings — it isn&apos;t AI.
            </p>
          )}
          <div className="grid gap-6 md:grid-cols-[220px_1fr]">
            <nav aria-label="Conversations" className="space-y-2">
              <button type="button" className="btn-secondary w-full" disabled={start.isPending} onClick={() => start.mutate()}>
                <Icons.plus className="h-4 w-4" />New conversation
              </button>
              <ul className="space-y-1">
                {convs.data?.map((c) => (
                  <li key={c.id} className="group flex items-center gap-1">
                    <Link href={`/app/muse?c=${c.id}`} aria-current={c.id === active ? "page" : undefined}
                      className={`min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-sm ${c.id === active ? "bg-soft-blush font-medium text-deep-burgundy" : "text-charcoal/80 hover:bg-white"}`}>
                      {c.title}
                    </Link>
                    <button type="button" className="rounded p-1.5 text-muted-rose hover:text-[#A30E19]" aria-label={`Delete conversation “${c.title}”`}
                      onClick={() => setDeleting(c.id)}><Icons.trash className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            </nav>
            <section className="card p-5" aria-label="Chat with Muse">
              {active ? <Conversation key={active} id={active} /> : <p className="text-muted-rose">Start a conversation.</p>}
              <FormError message={errorMessage(start.error)} />
            </section>
          </div>
        </>
      )}
      <ConfirmDialog open={deleting !== null} title="Delete this conversation?" danger busy={remove.isPending}
        body="The messages are deleted. Anything you already approved (reminders, memories) stays."
        confirmLabel="Delete" onConfirm={() => deleting && remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </div>
  );
}

export default function Page() {
  return <Suspense><MusePage /></Suspense>;
}
