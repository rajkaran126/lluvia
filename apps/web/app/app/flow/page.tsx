"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChannelInfo, Recurrence, ScheduledJob } from "@lluvia/contracts";
import { DELIVERY_STATUS_LABELS, JOB_STATUS_LABELS } from "@lluvia/contracts";
import { newIdempotencyKey } from "@lluvia/api-client";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { RecurrenceFields } from "@/components/wishes/ScheduleDialog";
import { AIUsageMeter } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateFlow, queryKeys, useChannels, useConsents, useDeliveries, useJobs, usePreferences, useProfile } from "@/lib/queries";
import { WEEKDAYS, formatInZone, isPlanError, todayIso } from "@/lib/wishes";

const KIND_LABELS: Record<string, string> = {
  occasion_reminder: "Occasion reminder", journal_reminder: "Diary reminder", custom_reminder: "Reminder",
  greeting_reminder: "Reminder to send", greeting_delivery: "Scheduled greeting",
};

function statusClass(s: string) {
  if (s === "failed" || s === "expired") return "bg-[#FFF1F2] text-[#A30E19]";
  if (s === "approval_required") return "bg-[#FFF4E5] text-[#8A4B00]";
  if (s === "delivered") return "bg-[#EAF6EE] text-[#1B6B3A]";
  if (s === "cancelled") return "border border-muted-rose/25 text-muted-rose";
  return "bg-soft-blush text-deep-burgundy";
}

function repeatLabel(j: ScheduledJob) {
  if (j.recurrence === "none") return "Once";
  if (j.recurrence === "weekly" && j.weekdays.length) {
    return `Every ${j.weekdays.map((d) => WEEKDAYS.find((w) => w.n === d)?.short).join(", ")}`;
  }
  return { daily: "Every day", weekly: "Every week", monthly: "Every month", yearly: "Every year", none: "Once" }[j.recurrence];
}

function ChannelRow({ name, info, note }: { name: string; info: ChannelInfo; note?: string }) {
  const state = !info.available ? "Not set up" : info.simulated ? "Simulated (development)" : "Connected";
  return (
    <li className="flex items-start justify-between gap-4 py-2.5">
      <div>
        <p className="font-medium text-deep-burgundy">{name}</p>
        <p className="text-sm text-muted-rose">{info.reason ?? note}</p>
      </div>
      <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${!info.available ? "border border-muted-rose/25 text-muted-rose" : info.simulated ? "bg-[#FFF4E5] text-[#8A4B00]" : "bg-[#EAF6EE] text-[#1B6B3A]"}`}>
        {state}
      </span>
    </li>
  );
}

function NewReminder({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const channels = useChannels();
  const prefs = usePreferences();
  const [kind, setKind] = useState<"custom_reminder" | "journal_reminder">("journal_reminder");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState("21:00");
  const [recurrence, setRecurrence] = useState<Recurrence>("daily");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const key = useRef(newIdempotencyKey());

  const create = useMutation({
    mutationFn: () => api.flow.create({
      kind, title: title.trim() || null, note: note.trim() || null, local_time: time, start_date: date, recurrence, weekdays,
    }, key.current),
    onSuccess: () => { void invalidateFlow(qc); onDone(); },
    onError: (e) => { if ((e as { status?: number }).status) key.current = newIdempotencyKey(); },
  });
  const diaryOff = kind === "journal_reminder" && prefs.data && !prefs.data.notifications.journal_reminders;

  return (
    <form className="card space-y-5 p-6" noValidate onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <h2 className="font-display text-2xl text-deep-burgundy">New reminder</h2>
      <fieldset>
        <legend className="label">Kind</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {([["journal_reminder", "Diary reminder", "A gentle nudge to write. Never says what you wrote."],
            ["custom_reminder", "Something else", "Any reminder for yourself."]] as const).map(([k, t, h]) => (
            <label key={k} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${kind === k ? "border-metallic-crimson bg-soft-blush/50" : "border-muted-rose/20"}`}>
              <input type="radio" name="kind" className="mt-1 accent-[#C9184A]" checked={kind === k} aria-labelledby={`kind-${k}`} aria-describedby={`kind-${k}-hint`}
                onChange={() => { setKind(k); setRecurrence(k === "journal_reminder" ? "daily" : "none"); }} />
              <span><span id={`kind-${k}`} className="font-medium text-deep-burgundy">{t}</span><span id={`kind-${k}-hint`} className="block text-sm text-muted-rose">{h}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      {diaryOff && (
        <p className="rounded-lg bg-[#FFF4E5] px-3 py-2 text-sm text-[#8A4B00]">
          Journaling reminders are switched off in <Link href="/app/settings#privacy" className="underline">Settings</Link>, so this won&apos;t notify you until you turn them on.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="r-title" className="label">Name {kind === "journal_reminder" && <span className="font-normal text-muted-rose">(optional)</span>}</label>
          <input id="r-title" className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === "journal_reminder" ? "Diary reminder" : "e.g. Call Mum"} />
        </div>
        <div>
          <label htmlFor="r-note" className="label">Note <span className="font-normal text-muted-rose">(optional)</span></label>
          <input id="r-note" className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div>
          <label htmlFor="r-date" className="label">Starting</label>
          <input id="r-date" type="date" className="input" min={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <label htmlFor="r-time" className="label">Time</label>
          <input id="r-time" type="time" step={60} className="input" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>
      <RecurrenceFields recurrence={recurrence} setRecurrence={setRecurrence} weekdays={weekdays} setWeekdays={setWeekdays} idPrefix="r"
        allowRepeat={kind === "journal_reminder" || (channels.data?.recurring_on_plan ?? false)}
        options={kind === "journal_reminder" ? ["daily", "weekly", "monthly"] : undefined} />
      <p className="text-xs text-muted-rose">Times follow your timezone, including daylight-saving changes.</p>
      <FormError message={errorMessage(create.error)} />
      {isPlanError(create.error) && <Link href="/app/settings#plan" className="text-sm text-metallic-crimson underline">See plans</Link>}
      <div className="flex gap-3">
        <button type="submit" className="btn-primary" disabled={create.isPending}>{create.isPending ? "Saving…" : "Save reminder"}</button>
        <button type="button" className="btn-ghost" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function JobRow({ j }: { j: ScheduledJob }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<"cancel" | "delete" | null>(null);
  const act = useMutation({
    mutationFn: async (a: "approve" | "cancel" | "delete"): Promise<void> => {
      if (a === "approve") await api.flow.approve(j.id);
      else if (a === "cancel") await api.flow.cancel(j.id);
      else await api.flow.remove(j.id);
    },
    onSuccess: () => { setConfirm(null); void invalidateFlow(qc); },
  });
  const active = ["scheduled", "approval_required", "queued", "processing", "draft"].includes(j.status);
  const external = j.kind === "greeting_delivery";
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-rose">{KIND_LABELS[j.kind] ?? j.kind}</p>
          <p className="mt-0.5 font-medium text-deep-burgundy">
            {j.greeting_id ? <Link href={`/app/wishes/${j.greeting_id}`} className="hover:underline">{j.title}</Link> : j.title}
          </p>
          <p className="mt-1 text-sm text-charcoal/75">
            {j.next_run_at ? <>Next: {formatInZone(j.next_run_at, j.timezone)} <span className="text-muted-rose">({j.timezone.replace(/_/g, " ")})</span></> : "No upcoming run"}
            {" · "}{repeatLabel(j)}
          </p>
          {external && (
            <p className="mt-1 text-sm text-muted-rose">
              By {j.channel === "email" ? "email" : "WhatsApp"} to {j.recipient_address}{j.requires_approval ? " · asks you first" : ""}
            </p>
          )}
          {j.note && <p className="mt-1 text-sm text-muted-rose">{j.note}</p>}
          {j.last_error && <p className="mt-1 text-sm text-[#A30E19]">{j.last_error}</p>}
          {j.approved_at && j.status === "scheduled" && j.requires_approval && <p className="mt-1 text-sm text-[#1B6B3A]">Approved for the next send.</p>}
        </div>
        <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${statusClass(j.status)}`}>{JOB_STATUS_LABELS[j.status]}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {j.status === "approval_required" && (
          <button type="button" className="btn-primary px-4 py-2 text-sm" disabled={act.isPending} onClick={() => act.mutate("approve")}>
            <Icons.check className="h-4 w-4" />Approve next send
          </button>
        )}
        {!j.editable ? (
          j.contact_id && <Link href={`/app/circle/${j.contact_id}`} className="btn-ghost px-3 py-1.5">Change in My Circle</Link>
        ) : active ? (
          <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setConfirm("cancel")}>Cancel schedule</button>
        ) : (
          <button type="button" className="btn-ghost px-3 py-1.5 text-[#A30E19]" onClick={() => setConfirm("delete")}>Remove</button>
        )}
      </div>
      <FormError message={errorMessage(act.error)} />
      <ConfirmDialog open={confirm !== null} danger={confirm === "delete"} busy={act.isPending}
        title={confirm === "cancel" ? "Cancel this schedule?" : "Remove this schedule?"}
        confirmLabel={confirm === "cancel" ? "Cancel schedule" : "Remove"}
        body={confirm === "cancel" ? "Nothing more will be sent or reminded. The greeting itself is kept." : "Its delivery history is removed too."}
        onConfirm={() => confirm && act.mutate(confirm)} onCancel={() => setConfirm(null)} />
    </li>
  );
}

function Consents() {
  const qc = useQueryClient();
  const consents = useConsents();
  const withdraw = useMutation({
    mutationFn: (id: string) => api.flow.withdrawConsent(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.consents }),
  });
  if (!consents.data?.length) return null;
  return (
    <section aria-labelledby="consents-title" className="card p-5">
      <h2 id="consents-title" className="font-display text-xl text-deep-burgundy">WhatsApp agreements</h2>
      <p className="mt-1 text-sm text-muted-rose">People who&apos;ve been asked to receive greetings from LLUVIA&apos;s WhatsApp business number.</p>
      <ul className="mt-3 divide-y divide-muted-rose/10">
        {consents.data.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>{c.address} · <span className="text-muted-rose">{c.status === "pending" ? "waiting for them" : c.status}</span></span>
            <button type="button" className="btn-ghost px-3 py-1" disabled={withdraw.isPending} onClick={() => withdraw.mutate(c.id)}>
              {c.status === "granted" ? "Forget agreement" : "Withdraw request"}
            </button>
          </li>
        ))}
      </ul>
      <FormError message={errorMessage(withdraw.error)} />
      <p className="mt-2 text-xs text-muted-rose">Forgetting an agreement stops automated WhatsApp sends to that number. The person can also reply STOP at any time.</p>
    </section>
  );
}

export default function FlowPage() {
  const profile = useProfile();
  const channels = useChannels();
  const active = useJobs({ active: true });
  const deliveries = useDeliveries();
  const [creating, setCreating] = useState(false);
  const needsApproval = (active.data ?? []).filter((j) => j.status === "approval_required");
  const ch = channels.data;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Flow</p>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Thoughtfulness on schedule</h1>
          <p className="mt-2 text-charcoal/75">Reminders and scheduled greetings run on our servers, even when your devices are off.</p>
        </div>
        {!creating && <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Icons.plus className="h-4 w-4" />New reminder</button>}
      </div>

      {needsApproval.length > 0 && (
        <p role="status" className="mt-6 rounded-lg bg-[#FFF4E5] px-4 py-3 text-sm text-[#8A4B00]">
          {needsApproval.length === 1 ? "One scheduled greeting needs" : `${needsApproval.length} scheduled greetings need`} your approval before sending.
        </p>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          {creating && <NewReminder onDone={() => setCreating(false)} />}
          <section aria-labelledby="upcoming-title">
            <h2 id="upcoming-title" className="font-display text-2xl text-deep-burgundy">Upcoming</h2>
            {active.isLoading ? <div className="mt-3 h-32 animate-pulse rounded-xl bg-white/60" />
              : active.isError ? <FormError message={errorMessage(active.error)} />
              : !active.data?.length ? (
                <div className="card mt-3 p-8 text-center">
                  <p className="text-charcoal/80">Nothing scheduled yet.</p>
                  <p className="mt-1 text-sm text-muted-rose">Occasion reminders appear here when people in My Circle have occasions. Schedule a greeting from its page in Wishes.</p>
                </div>
              ) : (
                <ul className="mt-3 space-y-3">{active.data.map((j) => <JobRow key={j.id} j={j} />)}</ul>
              )}
          </section>

          <section aria-labelledby="history-title">
            <h2 id="history-title" className="font-display text-2xl text-deep-burgundy">History</h2>
            {deliveries.isLoading ? <div className="mt-3 h-24 animate-pulse rounded-xl bg-white/60" />
              : !deliveries.data?.length ? <p className="mt-3 text-sm text-muted-rose">Nothing has run yet.</p> : (
                <div className="card mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Recent reminders and deliveries</caption>
                    <thead className="text-xs uppercase tracking-wider text-muted-rose">
                      <tr><th scope="col" className="px-4 py-2.5">What</th><th scope="col" className="px-4 py-2.5">When</th><th scope="col" className="px-4 py-2.5">How</th><th scope="col" className="px-4 py-2.5">Status</th></tr>
                    </thead>
                    <tbody className="divide-y divide-muted-rose/10">
                      {deliveries.data.map((d) => (
                        <tr key={d.id}>
                          <td className="px-4 py-2.5">{d.job_title ?? "—"}</td>
                          <td className="whitespace-nowrap px-4 py-2.5">{formatInZone(d.occurrence_at, profile.data?.timezone)}</td>
                          <td className="px-4 py-2.5">{d.channel === "in_app" ? "Notification" : d.channel === "email" ? "Email" : d.channel === "whatsapp" ? "WhatsApp" : "Push"}</td>
                          <td className="px-4 py-2.5">
                            <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${statusClass(d.status)}`}>{DELIVERY_STATUS_LABELS[d.status]}</span>
                            {d.simulated && <span className="chip-muted ml-1.5" title="A development adapter handled this; nothing was actually sent.">Simulated</span>}
                            {d.error_message && <span className="mt-1 block text-xs text-[#A30E19]">{d.error_message}</span>}
                            {d.status === "submitted" && <span className="mt-1 block text-xs text-muted-rose">Waiting for the provider to confirm delivery.</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </section>
        </div>

        <aside className="space-y-6">
          {ch && (
            <section aria-labelledby="channels-title" className="card p-5">
              <h2 id="channels-title" className="font-display text-xl text-deep-burgundy">Delivery channels</h2>
              <ul className="mt-2 divide-y divide-muted-rose/10">
                <ChannelRow name="Notifications" info={{ available: true, simulated: false, reason: null }} note="In LLUVIA, under the bell." />
                <ChannelRow name="Push to your phone" info={ch.push} />
                <ChannelRow name="Email" info={ch.email} note={ch.email.simulated ? "Messages are written to a local outbox, not sent." : "Sent by LLUVIA, marked as from you."} />
                <ChannelRow name="WhatsApp (automated)" info={ch.whatsapp} note="From LLUVIA's business number, only to people who agreed." />
              </ul>
              {ch.automated_delivery_on_plan
                ? <div className="mt-4"><AIUsageMeter usage={ch.deliveries_this_month} label="Sends this month" /></div>
                : <p className="mt-3 text-sm text-muted-rose">Automated sending is part of <Link href="/app/settings#plan" className="underline">LLUVIA Plus</Link>. On Free, schedule reminders and share on WhatsApp yourself.</p>}
            </section>
          )}
          <Consents />
        </aside>
      </div>
    </div>
  );
}
