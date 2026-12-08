"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ConsentLink, ContactDetail, Greeting, JobCreate, Recurrence } from "@lluvia/contracts";
import { newIdempotencyKey } from "@lluvia/api-client";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateFlow, queryKeys, useChannels, useConsents, useProfile } from "@/lib/queries";
import { listTimezones } from "@/lib/timezones";
import { WEEKDAYS, copyText, isPlanError, todayIso, whatsappShareUrl } from "@/lib/wishes";

type Mode = "remind" | "send";
const digits = (s: string) => s.replace(/\D/g, "");

export function RecurrenceFields({ recurrence, setRecurrence, weekdays, setWeekdays, allowRepeat, idPrefix, options }: {
  recurrence: Recurrence;
  setRecurrence: (r: Recurrence) => void;
  weekdays: number[];
  setWeekdays: (w: number[]) => void;
  allowRepeat: boolean;
  idPrefix: string;
  options?: Recurrence[];
}) {
  const opts = options ?? ["none", "yearly", "monthly", "weekly", "daily"];
  const labels: Record<Recurrence, string> = { none: "Once", daily: "Every day", weekly: "Every week", monthly: "Every month", yearly: "Every year" };
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={`${idPrefix}-repeat`} className="label">Repeat</label>
        <select id={`${idPrefix}-repeat`} className="input" value={recurrence}
          onChange={(e) => setRecurrence(e.target.value as Recurrence)} aria-describedby={!allowRepeat ? `${idPrefix}-repeat-hint` : undefined}>
          {opts.map((r) => (
            <option key={r} value={r} disabled={r !== "none" && !allowRepeat}>{labels[r]}{r !== "none" && !allowRepeat ? " (Plus)" : ""}</option>
          ))}
        </select>
        {!allowRepeat && (
          <p id={`${idPrefix}-repeat-hint`} className="mt-1 text-xs text-muted-rose">
            Repeating schedules are part of <Link href="/app/settings#plan" className="underline">LLUVIA Plus</Link>.
          </p>
        )}
      </div>
      {recurrence === "weekly" && (
        <fieldset>
          <legend className="label">On</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((d) => {
              const on = weekdays.includes(d.n);
              return (
                <label key={d.n} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${on ? "border-metallic-crimson bg-soft-blush font-medium text-deep-burgundy" : "border-muted-rose/25 bg-white text-charcoal/75"}`}>
                  <input type="checkbox" className="sr-only" checked={on} aria-label={d.long}
                    onChange={() => setWeekdays(on ? weekdays.filter((w) => w !== d.n) : [...weekdays, d.n].sort())} />
                  {d.short}
                </label>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-muted-rose">None chosen means the same weekday as the start date.</p>
        </fieldset>
      )}
    </div>
  );
}

function ConsentPanel({ contactId, phone }: { contactId: string | null; phone: string }) {
  const qc = useQueryClient();
  const consents = useConsents();
  const [link, setLink] = useState<ConsentLink | null>(null);
  const [copied, setCopied] = useState(false);
  const match = consents.data?.find((c) => digits(c.address).endsWith(digits(phone).slice(-9)) && digits(phone).length >= 8);
  const request = useMutation({
    mutationFn: () => api.flow.requestConsent({ contact_id: contactId!, phone }),
    onSuccess: (out) => { setLink(out); void qc.invalidateQueries({ queryKey: queryKeys.consents }); },
  });

  if (match?.status === "granted") {
    return <p className="flex items-center gap-2 text-sm text-[#1B6B3A]"><Icons.check className="h-4 w-4" />They&apos;ve agreed to WhatsApp messages from LLUVIA.</p>;
  }
  return (
    <div className="space-y-3 rounded-lg border border-muted-rose/15 bg-white/70 p-4 text-sm">
      <p className="text-charcoal/80">
        Automated WhatsApp messages come from LLUVIA&apos;s business number, not from you, and only after the person agrees.
        {match ? ` Status: ${match.status === "pending" ? "waiting for them" : match.status}.` : ""}
      </p>
      {!contactId && <p className="text-muted-rose">Choose someone from My Circle to ask for their agreement.</p>}
      {contactId && !link && (
        <button type="button" className="btn-secondary py-2 text-sm" disabled={request.isPending || digits(phone).length < 8}
          onClick={() => request.mutate()}>
          {match ? "Make a new consent link" : "Make a consent link"}
        </button>
      )}
      {link && (
        <div className="space-y-2">
          <p className="text-charcoal/80">Send them this yourself. LLUVIA doesn&apos;t message them to ask.</p>
          <p className="break-all rounded-md bg-soft-blush/60 px-3 py-2 font-mono text-xs">{link.link}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" onClick={async () => setCopied(await copyText(link.share_text))}>
              <Icons.copy className="h-4 w-4" />{copied ? "Copied" : "Copy message"}
            </button>
            <a className="btn-ghost" href={whatsappShareUrl(link.share_text, phone)} target="_blank" rel="noopener noreferrer">
              <Icons.chat className="h-4 w-4" />Share in WhatsApp<span className="sr-only"> (opens WhatsApp)</span>
            </a>
          </div>
        </div>
      )}
      <FormError message={errorMessage(request.error)} />
    </div>
  );
}

export function ScheduleDialog({ open, onClose, greeting, contact }: {
  open: boolean;
  onClose: () => void;
  greeting: Greeting;
  contact: ContactDetail | undefined;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const qc = useQueryClient();
  const profile = useProfile();
  const channels = useChannels();
  const zones = useMemo(() => listTimezones(), []);
  const occasion = contact?.occasions.find((o) => o.id === greeting.occasion_id);

  const [mode, setMode] = useState<Mode>("remind");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [address, setAddress] = useState("");
  const [date, setDate] = useState(occasion?.next_date ?? todayIso());
  const [time, setTime] = useState(() => `${String((new Date().getHours() + 1) % 24).padStart(2, "0")}:00`);
  const [tz, setTz] = useState("");
  const [recurrence, setRecurrence] = useState<Recurrence>("none");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [approval, setApproval] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const keyRef = useRef<string>(newIdempotencyKey());

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { d.showModal(); setDone(false); keyRef.current = newIdempotencyKey(); }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => { if (!tz && profile.data) setTz(profile.data.timezone); }, [profile.data, tz]);
  // Repeating sends ask each time by default; a one-off was just approved by scheduling it.
  useEffect(() => setApproval(recurrence !== "none"), [recurrence]);
  useEffect(() => {
    const options = channel === "email" ? contact?.emails : contact?.phones;
    setAddress(options?.[0] ?? "");
  }, [channel, contact]);

  const ch = channels.data;
  const onPlan = ch?.automated_delivery_on_plan ?? false;
  const info = ch ? ch[channel] : undefined;

  const create = useMutation({
    mutationFn: () => {
      const body: JobCreate = mode === "remind"
        ? { kind: "greeting_reminder", greeting_id: greeting.id, contact_id: greeting.contact_id, note: note.trim() || null,
            local_time: time, start_date: date, recurrence, weekdays, timezone: null }
        : { kind: "greeting_delivery", greeting_id: greeting.id, contact_id: greeting.contact_id, channel,
            recipient_address: address.trim(), local_time: time, start_date: date, recurrence, weekdays, timezone: tz,
            requires_approval: approval };
      return api.flow.create(body, keyRef.current);
    },
    onSuccess: () => { setDone(true); void invalidateFlow(qc); },
    onError: (e) => { if ((e as { status?: number }).status) keyRef.current = newIdempotencyKey(); },
  });

  const addressOptions = channel === "email" ? contact?.emails ?? [] : contact?.phones ?? [];

  return (
    <dialog ref={ref} aria-labelledby="schedule-title" onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="max-h-[92vh] w-[min(94vw,560px)] overflow-y-auto rounded-xl border border-muted-rose/10 bg-white p-0 shadow-elevated backdrop:bg-deep-burgundy/30">
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="schedule-title" className="font-display text-2xl text-deep-burgundy">Schedule</h2>
          <button type="button" className="btn-ghost -mr-2 -mt-1 px-2" onClick={onClose} aria-label="Close"><Icons.close className="h-5 w-5" /></button>
        </div>

        {done ? (
          <div className="mt-4 space-y-4">
            <p className="text-charcoal/80">
              {mode === "remind" ? "Reminder scheduled. It will appear in Notifications at that time."
                : approval ? "Scheduled. We'll ask you to approve it before it goes out."
                : "Scheduled. You can follow it in Flow."}
            </p>
            {mode === "send" && info?.simulated && (
              <p className="rounded-lg bg-soft-blush/60 px-3 py-2 text-sm text-deep-burgundy">
                Development mode: this server records the message locally instead of sending it. Its status will say “simulated”.
              </p>
            )}
            <div className="flex gap-3">
              <Link href="/app/flow" className="btn-primary">Open Flow</Link>
              <button type="button" className="btn-ghost" onClick={onClose}>Done</button>
            </div>
          </div>
        ) : (
          <form className="mt-4 space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <fieldset>
              <legend className="label">What should happen?</legend>
              <div className="grid gap-2">
                {([
                  ["remind", "Remind me to send it", "A notification at the time you choose. You send it yourself — on WhatsApp, by email or in person."],
                  ["send", "Send it for me", onPlan ? "LLUVIA sends it by email or WhatsApp, clearly marked as from you via LLUVIA." : "Part of LLUVIA Plus."],
                ] as const).map(([m, title, hint]) => (
                  <label key={m} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${mode === m ? "border-metallic-crimson bg-soft-blush/50" : "border-muted-rose/20"} ${m === "send" && !onPlan ? "opacity-70" : ""}`}>
                    <input type="radio" name="mode" className="mt-1 accent-[#C9184A]" checked={mode === m}
                      aria-labelledby={`mode-${m}`} aria-describedby={`mode-${m}-hint`}
                      disabled={m === "send" && !onPlan} onChange={() => { setMode(m); setRecurrence("none"); }} />
                    <span><span id={`mode-${m}`} className="font-medium text-deep-burgundy">{title}</span><span id={`mode-${m}-hint`} className="block text-sm text-muted-rose">{hint}</span></span>
                  </label>
                ))}
              </div>
              {!onPlan && ch && <p className="mt-2 text-sm"><Link href="/app/settings#plan" className="text-metallic-crimson underline">Compare plans</Link></p>}
            </fieldset>

            {mode === "send" && ch && (
              <>
                <fieldset>
                  <legend className="label">How</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(["email", "whatsapp"] as const).map((c) => (
                      <label key={c} className={`cursor-pointer rounded-lg border p-3 text-sm ${channel === c ? "border-metallic-crimson bg-soft-blush/50" : "border-muted-rose/20"} ${!ch[c].available ? "opacity-60" : ""}`}>
                        <input type="radio" name="channel" className="sr-only" checked={channel === c} disabled={!ch[c].available}
                          aria-label={c === "email" ? "Email" : "WhatsApp"} onChange={() => setChannel(c)} />
                        <span className="font-medium text-deep-burgundy">{c === "email" ? "Email" : "WhatsApp"}</span>
                        {ch[c].simulated && <span className="chip-muted ml-2">Simulated</span>}
                        {!ch[c].available && <span className="mt-1 block text-xs text-muted-rose">{ch[c].reason}</span>}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {info?.available && (
                  <>
                    <div>
                      <label htmlFor="address" className="label">{channel === "email" ? "Their email" : "Their WhatsApp number"}</label>
                      <input id="address" className="input" list="address-options" value={address} maxLength={320}
                        inputMode={channel === "email" ? "email" : "tel"} autoComplete="off"
                        placeholder={channel === "email" ? "name@example.com" : "+91 98765 43210"}
                        onChange={(e) => setAddress(e.target.value)} />
                      <datalist id="address-options">{addressOptions.map((a) => <option key={a} value={a} />)}</datalist>
                    </div>
                    {channel === "whatsapp" && <ConsentPanel contactId={greeting.contact_id} phone={address} />}
                    {channel === "whatsapp" && greeting.body.length > 900 && (
                      <p className="text-sm text-[#A30E19]">WhatsApp greetings can be up to 900 characters. Shorten it first.</p>
                    )}
                  </>
                )}
              </>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="date" className="label">Date</label>
                <input id="date" type="date" className="input" value={date} min={todayIso()} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div>
                <label htmlFor="time" className="label">Time</label>
                <input id="time" type="time" step={60} className="input" value={time} onChange={(e) => setTime(e.target.value)} />
              </div>
            </div>
            {mode === "send" ? (
              <div>
                <label htmlFor="tz" className="label">In their timezone</label>
                <select id="tz" className="input" value={tz} onChange={(e) => setTz(e.target.value)}>
                  {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
                </select>
              </div>
            ) : (
              <p className="text-xs text-muted-rose">In your timezone ({profile.data?.timezone.replace(/_/g, " ") ?? "…"}).</p>
            )}

            <RecurrenceFields recurrence={recurrence} setRecurrence={setRecurrence} weekdays={weekdays} setWeekdays={setWeekdays}
              allowRepeat={ch?.recurring_on_plan ?? false} idPrefix="sched" />

            {mode === "send" ? (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#C9184A]" checked={approval} onChange={(e) => setApproval(e.target.checked)}
                  aria-label="Ask me before each send" />
                <span><span className="font-medium text-deep-burgundy">Ask me before each send</span>
                  <span className="block text-muted-rose">You&apos;ll get a notification to approve it. Unapproved sends are skipped, not sent.</span></span>
              </label>
            ) : (
              <div>
                <label htmlFor="note" className="label">Note to yourself <span className="font-normal text-muted-rose">(optional)</span></label>
                <input id="note" className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Call her after" />
              </div>
            )}

            <FormError message={errorMessage(create.error)} />
            {isPlanError(create.error) && <p className="text-sm"><Link href="/app/settings#plan" className="text-metallic-crimson underline">See plans</Link></p>}
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={create.isPending || (mode === "send" && !info?.available)}>
                {create.isPending ? "Scheduling…" : "Schedule"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
