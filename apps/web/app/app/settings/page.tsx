"use client";

import Link from "next/link";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { UserPreferences } from "@lluvia/contracts";
import { ApiError } from "@lluvia/api-client";
import { onboardingSchema } from "@lluvia/validation";
import { FormError } from "@/components/auth/AuthShell";
import { ProfileFields, type ProfileDraft } from "@/components/app/ProfileFields";
import { api } from "@/lib/api";
import {
  queryKeys, useDevices, useEntitlements, useIntelligenceStatus, usePreferences, useProfile, useWritingStyle,
} from "@/lib/queries";
import { formatBytes } from "@/lib/journal";
import { clearJournalDevice, journalSync } from "@/lib/journalSync";
import { signOut } from "@/lib/session";
import { currentDeviceId, forgetCurrentDevice } from "@/lib/useRegisterWebDevice";

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="card scroll-mt-24 p-7">
      <h2 id={`${id}-title`} className="font-display text-2xl text-deep-burgundy">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted-rose">{description}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div>
        <label htmlFor={id} className="font-medium text-deep-burgundy">{label}</label>
        {hint && <p id={`${id}-hint`} className="mt-0.5 text-sm text-muted-rose">{hint}</p>}
      </div>
      <button id={id} type="button" role="switch" aria-checked={checked} aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => onChange(!checked)}
        className={`relative mt-1 h-6 w-11 flex-none rounded-full transition ${checked ? "bg-metallic-crimson" : "bg-muted-rose/30"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

function usePrefsUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.me.updatePreferences,
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: queryKeys.preferences });
      const previous = qc.getQueryData<UserPreferences>(queryKeys.preferences);
      if (previous) qc.setQueryData(queryKeys.preferences, { ...previous, ...patch });
      return { previous };
    },
    onError: (_e, _p, ctx) => ctx?.previous && qc.setQueryData(queryKeys.preferences, ctx.previous),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.preferences });
      void qc.invalidateQueries({ queryKey: queryKeys.intelligence });
    },
  });
}

function WritingStyleEditor() {
  const qc = useQueryClient();
  const style = useWritingStyle();
  const [examples, setExamples] = useState<string[] | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (style.data && examples === null) {
      setExamples(style.data.examples.map((e) => e.text));
      setEnabled(style.data.enabled);
    }
  }, [style.data, examples]);
  const save = useMutation({
    mutationFn: () => api.intelligence.setWritingStyle(enabled, (examples ?? []).map((t) => t.trim()).filter(Boolean)
      .map((text) => ({ text, source: "typed" as const }))),
    onSuccess: (d) => { qc.setQueryData(queryKeys.writingStyle, d); setSaved(true); setTimeout(() => setSaved(false), 2000); },
  });
  if (!style.data || examples === null) return <div className="h-24 animate-pulse rounded-lg bg-soft-blush/50" />;
  if (!style.data.available_on_plan) {
    return (
      <p className="py-3 text-sm text-muted-rose">
        <span className="font-medium text-deep-burgundy">Writing in your style</span> — AI greetings that sound like you,
        from a few examples you choose. Part of LLUVIA Plus.
      </p>
    );
  }
  const tooShort = examples.some((t) => t.trim() && t.trim().length < 20);
  return (
    <form className="space-y-3 py-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="font-medium text-deep-burgundy" id="style-title">Write greetings in my style</p>
          <p className="mt-0.5 text-sm text-muted-rose">
            Paste up to five messages you&apos;ve written (20–600 characters each). They&apos;re sent with AI greeting
            requests as style examples only.
          </p>
        </div>
        <button type="button" role="switch" aria-checked={enabled} aria-labelledby="style-title" onClick={() => setEnabled(!enabled)}
          className={`relative mt-1 h-6 w-11 flex-none rounded-full transition ${enabled ? "bg-metallic-crimson" : "bg-muted-rose/30"}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${enabled ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>
      {examples.map((t, i) => (
        <div key={i} className="flex items-start gap-2">
          <label htmlFor={`style-${i}`} className="sr-only">Example {i + 1}</label>
          <textarea id={`style-${i}`} className="input min-h-[64px] flex-1" maxLength={600} value={t}
            onChange={(e) => setExamples(examples.map((x, j) => (j === i ? e.target.value : x)))} />
          <button type="button" className="btn-ghost px-2" aria-label={`Remove example ${i + 1}`}
            onClick={() => setExamples(examples.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {examples.length < 5 && (
        <button type="button" className="btn-ghost" onClick={() => setExamples([...examples, ""])}>Add an example</button>
      )}
      {tooShort && <p className="text-sm text-[#A30E19]">Each example needs at least 20 characters.</p>}
      <FormError message={save.error ? (save.error as Error).message : null} />
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={save.isPending || tooShort || (enabled && !examples.some((t) => t.trim()))}>
          {save.isPending ? "Saving…" : "Save style"}
        </button>
        {saved && <span role="status" className="text-sm text-[#1B6B3A]">Saved</span>}
      </div>
    </form>
  );
}

function IntelligenceSection() {
  const prefs = usePreferences();
  const status = useIntelligenceStatus();
  const update = usePrefsUpdate();
  if (!prefs.data) return <div className="h-40 animate-pulse rounded-lg bg-soft-blush/50" />;
  const p = prefs.data;
  const s = status.data;
  return (
    <div className="divide-y divide-muted-rose/10">
      <FormError message={update.isError ? "That change didn't save. Please try again." : null} />
      {s && (
        <p className="pb-3 text-sm text-charcoal/80">
          {!s.ai.available ? "No AI provider is configured on this server, so AI features are unavailable."
            : s.ai.simulated ? "Development mode: AI features use clearly labelled rule-based stand-ins, not real AI."
              : "AI features use an external AI service. Only what you allow below is sent, for the request you make."}
          {s.search.available && s.search.simulated && " Search by meaning uses a word-matching stand-in in development."}
        </p>
      )}
      <Toggle id="memory_ai_enabled" label="AI may use my memories"
        hint="For greetings and Muse. Each memory and each person also has its own switch. Off means no memory is ever sent to AI."
        checked={p.memory_ai_enabled} onChange={(v) => update.mutate({ memory_ai_enabled: v })} />
      <Toggle id="journal_ai_enabled" label="Journal AI"
        hint={`Off by default${s && !s.journal_ai_on_plan ? " (LLUVIA Plus)" : ""}. When on, AI may read only entries you mark “AI may read this entry” — never Vault entries on our servers. Turning it off deletes the diary search index.`}
        checked={p.journal_ai_enabled} onChange={(v) => update.mutate({ journal_ai_enabled: v })} />
      <WritingStyleEditor />
    </div>
  );
}

function ProfileSection() {
  const qc = useQueryClient();
  const profile = useProfile();
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile.data && !draft) {
      const { display_name, preferred_language, timezone } = profile.data;
      setDraft({ display_name, preferred_language, timezone });
    }
  }, [profile.data, draft]);

  const save = useMutation({
    mutationFn: api.me.update,
    onSuccess: (p) => {
      qc.setQueryData(queryKeys.me, p);
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      setSaved(true);
    },
  });

  if (!draft) return <div className="h-40 animate-pulse rounded-lg bg-soft-blush/50" />;
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => {
      e.preventDefault();
      setSaved(false);
      const parsed = onboardingSchema.safeParse(draft);
      if (!parsed.success) {
        setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
        return;
      }
      setErrors({});
      save.mutate(parsed.data);
    }}>
      <FormError message={save.error instanceof ApiError ? save.error.message : save.error ? "Couldn't save." : null} />
      <ProfileFields value={draft} onChange={(d) => { setDraft(d); setSaved(false); }} errors={errors} />
      <div className="flex items-center gap-4">
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save profile"}</button>
        <span role="status" className="text-sm text-muted-rose">{saved ? "Saved." : ""}</span>
      </div>
    </form>
  );
}

function PrivacySection() {
  const qc = useQueryClient();
  const prefs = usePreferences();
  const update = useMutation({
    mutationFn: api.me.updatePreferences,
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: queryKeys.preferences });
      const previous = qc.getQueryData<UserPreferences>(queryKeys.preferences);
      if (previous) qc.setQueryData(queryKeys.preferences, { ...previous, ...patch });
      return { previous };
    },
    onError: (_e, _p, ctx) => ctx?.previous && qc.setQueryData(queryKeys.preferences, ctx.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.preferences }),
  });

  if (!prefs.data) return <div className="h-40 animate-pulse rounded-lg bg-soft-blush/50" />;
  const p = prefs.data;
  const setNotif = (key: Exclude<keyof UserPreferences["notifications"], "reminder_time">, v: boolean) =>
    update.mutate({ notifications: { ...p.notifications, [key]: v } });

  return (
    <div className="divide-y divide-muted-rose/10">
      <FormError message={update.isError ? "That change didn't save. Please try again." : null} />
      <Toggle id="hide_journal_previews" label="Hide journal previews" hint="Keep diary text off the dashboard and other screens."
        checked={p.hide_journal_previews} onChange={(v) => update.mutate({ hide_journal_previews: v })} />
      <Toggle id="hide_sensitive_previews" label="Hide sensitive notification content" hint="Notifications say that something happened, not what it says."
        checked={p.notifications.hide_sensitive_previews} onChange={(v) => setNotif("hide_sensitive_previews", v)} />
      <Toggle id="occasion_reminders" label="Occasion reminders"
        hint="Before each birthday, anniversary and occasion in My Circle, on the days you chose for it."
        checked={p.notifications.occasion_reminders} onChange={(v) => setNotif("occasion_reminders", v)} />
      <div className="flex items-start justify-between gap-6 py-3">
        <div>
          <label htmlFor="reminder_time" className="font-medium text-deep-burgundy">Reminder time</label>
          <p id="reminder_time-hint" className="mt-0.5 text-sm text-muted-rose">When occasion reminders arrive, in your timezone.</p>
        </div>
        <input id="reminder_time" type="time" step={60} aria-describedby="reminder_time-hint" className="input-sm w-32"
          value={p.notifications.reminder_time ?? "09:00"}
          onChange={(e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) update.mutate({ notifications: { ...p.notifications, reminder_time: e.target.value } }); }} />
      </div>
      <Toggle id="journal_reminders" label="Gentle journaling reminders"
        hint="No streaks, no guilt. Choose the days and time in Flow; switching this off pauses them."
        checked={p.notifications.journal_reminders} onChange={(v) => setNotif("journal_reminders", v)} />
      <Toggle id="delivery_updates" label="Delivery updates" hint="A notification when a scheduled greeting is sent, or couldn't be."
        checked={p.notifications.delivery_updates} onChange={(v) => setNotif("delivery_updates", v)} />
      <Toggle id="reduce_motion" label="Reduce motion" hint="Also follows your system setting automatically."
        checked={p.reduce_motion} onChange={(v) => update.mutate({ reduce_motion: v })} />
    </div>
  );
}

function JournalSection() {
  const qc = useQueryClient();
  const prefs = usePreferences();
  const ent = useEntitlements();
  const [exporting, setExporting] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [newDate, setNewDate] = useState("");
  const update = useMutation({
    mutationFn: api.me.updatePreferences,
    onSuccess: (p) => qc.setQueryData(queryKeys.preferences, p),
  });
  const save = async (what: string, fn: () => Promise<Blob>, filename: string) => {
    setExporting(what);
    setMessage(null);
    try {
      const blob = await fn();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
      setMessage("Your download has started. Standard entries inside it are not encrypted — keep it somewhere private.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "The export couldn't be created. Please try again.");
    } finally {
      setExporting(null);
    }
  };
  if (!prefs.data) return <div className="h-40 animate-pulse rounded-lg bg-soft-blush/50" />;
  const p = prefs.data;
  const storage = ent.data?.journal_storage_bytes;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-6">
      <FormError message={update.isError ? "That change didn't save. Please try again." : null} />
      {storage && (
        <div>
          <p className="text-sm text-deep-burgundy">
            Photos and voice notes: {formatBytes(storage.used)} of {formatBytes(storage.limit)}
          </p>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-soft-blush" role="progressbar" aria-label="Journal storage used"
            aria-valuemin={0} aria-valuemax={storage.limit} aria-valuenow={storage.used}>
            <div className="h-full bg-metallic-crimson" style={{ width: `${Math.min(100, (storage.used / Math.max(1, storage.limit)) * 100)}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted-rose">Writing is unlimited. Only files count towards storage.</p>
        </div>
      )}
      <div className="divide-y divide-muted-rose/10">
        <Toggle id="on_this_day" label="On This Day" hint="Show entries from this date in earlier years. Vault entries and sealed letters never appear."
          checked={p.on_this_day_enabled} onChange={(v) => update.mutate({ on_this_day_enabled: v })} />
        <div className="py-3">
          <p className="font-medium text-deep-burgundy">Dates to skip in On This Day</p>
          {p.on_this_day_excluded_dates.length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-2">
              {p.on_this_day_excluded_dates.map((d) => (
                <li key={d} className="chip">
                  {new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                  <button type="button" aria-label={`Stop skipping ${d}`} className="ml-1 text-muted-rose"
                    onClick={() => update.mutate({ on_this_day_excluded_dates: p.on_this_day_excluded_dates.filter((x) => x !== d) })}>×</button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-sm text-muted-rose">None.</p>}
          <div className="mt-2 flex gap-2">
            <label htmlFor="skip-date" className="sr-only">Date to skip</label>
            <input id="skip-date" type="date" className="input-sm" max={today} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            <button type="button" className="btn-ghost" disabled={!newDate} onClick={() => {
              update.mutate({ on_this_day_excluded_dates: [...p.on_this_day_excluded_dates, newDate] });
              setNewDate("");
            }}>Skip this date</button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-6 py-3">
          <div>
            <label htmlFor="auto-lock" className="font-medium text-deep-burgundy">Lock the Private Vault after</label>
            <p className="text-sm text-muted-rose">of inactivity. Closing the tab always locks it.</p>
          </div>
          <select id="auto-lock" className="input-sm" value={p.vault_auto_lock_minutes}
            onChange={(e) => update.mutate({ vault_auto_lock_minutes: Number(e.target.value) })}>
            {[1, 2, 5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} {m === 1 ? "minute" : "minutes"}</option>)}
          </select>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="font-medium text-deep-burgundy">Export</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary !py-2" disabled={Boolean(exporting)}
            onClick={() => save("journal", () => api.journal.exportZip(undefined, true), "lluvia-journal.zip")}>
            {exporting === "journal" ? "Preparing…" : "Download my journal"}
          </button>
          <button type="button" className="btn-secondary !py-2" disabled={Boolean(exporting)}
            onClick={() => save("text", () => api.journal.exportZip(undefined, false), "lluvia-journal-text.zip")}>
            {exporting === "text" ? "Preparing…" : "Text only (no photos)"}
          </button>
          <button type="button" className="btn-secondary !py-2" disabled={Boolean(exporting)}
            onClick={() => save("account", api.me.exportData, "lluvia-account.zip")}>
            {exporting === "account" ? "Preparing…" : "Download all my account data"}
          </button>
        </div>
        <p className="text-xs text-muted-rose">
          Entries come as Markdown and JSON with your photos and voice notes. Vault entries stay encrypted in the export.
          Sealed letters are only included in the full account download.
        </p>
        {message && <p role="status" className="text-sm text-deep-burgundy">{message}</p>}
      </div>

      <div className="space-y-2">
        <h3 className="font-medium text-deep-burgundy">This browser</h3>
        <p className="text-sm text-muted-rose">
          Diary changes are kept in this browser until they sync, so you can write offline. They aren&apos;t encrypted here
          (Vault drafts are), and they&apos;re removed when you sign out.
        </p>
        <button type="button" className="btn-ghost" onClick={async () => {
          const engine = journalSync();
          if (engine.pendingCount > 0 && !window.confirm(`${engine.pendingCount} change(s) haven't synced yet and will be lost. Clear anyway?`)) return;
          await clearJournalDevice();
          setMessage("This browser's journal data was cleared.");
        }}>Clear journal data from this browser</button>
      </div>
    </div>
  );
}

function DevicesSection() {
  const qc = useQueryClient();
  const devices = useDevices();
  const thisDevice = currentDeviceId();
  const revoke = useMutation({
    mutationFn: api.devices.revoke,
    onSuccess: (_d, id) => {
      if (id === thisDevice) forgetCurrentDevice();
      qc.invalidateQueries({ queryKey: queryKeys.devices });
    },
  });
  if (!devices.data) return <div className="h-24 animate-pulse rounded-lg bg-soft-blush/50" />;
  if (devices.data.length === 0) return <p className="text-charcoal/70">No devices registered yet.</p>;
  return (
    <ul className="divide-y divide-muted-rose/10">
      {devices.data.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-4 py-3">
          <div>
            <p className="font-medium text-deep-burgundy">
              {d.device_name}{d.id === thisDevice && <span className="ml-2 text-sm font-normal text-metallic-crimson">This device</span>}
            </p>
            <p className="text-sm text-muted-rose">
              {d.platform.toUpperCase()} · last active {new Date(d.last_seen_at).toLocaleDateString()}
            </p>
          </div>
          <button type="button" className="text-sm font-medium text-metallic-ruby hover:underline disabled:opacity-50"
            disabled={revoke.isPending} onClick={() => revoke.mutate(d.id)}>
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}

function PlanSection() {
  const ent = useEntitlements();
  if (!ent.data) return <div className="h-24 animate-pulse rounded-lg bg-soft-blush/50" />;
  const e = ent.data;
  return (
    <div className="space-y-3 text-[15px]">
      <p>
        You&apos;re on <strong className="text-deep-burgundy">{e.plan === "plus" ? "LLUVIA Plus" : "LLUVIA Free"}</strong>.
        Your plan follows your account on every device.
      </p>
      <ul className="grid gap-2 sm:grid-cols-3">
        <li className="rounded-lg bg-soft-blush/60 p-3">People: {e.contacts.used} / {e.contacts.limit}</li>
        <li className="rounded-lg bg-soft-blush/60 p-3">AI greetings: {e.ai_greetings_this_month.used} / {e.ai_greetings_this_month.limit}</li>
        <li className="rounded-lg bg-soft-blush/60 p-3">Surprise pages: {e.surprise_pages_this_month.used} / {e.surprise_pages_this_month.limit}</li>
        <li className="rounded-lg bg-soft-blush/60 p-3">Journal files: {formatBytes(e.journal_storage_bytes.used)} / {formatBytes(e.journal_storage_bytes.limit)}</li>
      </ul>
      <Link href="/app/settings/billing" className="btn-secondary !px-4 !py-2 text-sm">
        {e.plan === "free" ? "Upgrade, usage & billing" : "Manage plan, usage & billing"}
      </Link>
    </div>
  );
}

function AccountSection() {
  const router = useRouter();
  const [confirmText, setConfirmText] = useState("");
  const del = useMutation({
    mutationFn: api.me.deleteAccount,
    onSuccess: async () => {
      forgetCurrentDevice();
      await signOut();
      router.replace("/");
    },
  });
  const phrase = "DELETE MY ACCOUNT";

  return (
    <div className="space-y-8">
      <button type="button" className="btn-secondary" onClick={async () => {
        await signOut();
        router.push("/login");
        router.refresh();
      }}>
        Sign out
      </button>

      <div className="rounded-lg border border-metallic-ruby/25 bg-metallic-ruby/[0.03] p-5">
        <h3 className="font-medium text-metallic-ruby">Delete account</h3>
        <p className="mt-1 text-sm text-charcoal/80">
          Permanently deletes your account, your Circle, your journal (including the Vault, photos and voice notes) and
          everything you&apos;ve created. This cannot be undone. You may want to download your data first.
        </p>
        <label htmlFor="confirm-delete" className="label mt-4">Type <strong>{phrase}</strong> to confirm</label>
        <input id="confirm-delete" className="input max-w-sm" value={confirmText} autoComplete="off"
          onChange={(e) => setConfirmText(e.target.value)} />
        <FormError message={del.isError ? "We couldn't delete your account. Please try again." : null} />
        <button type="button" className="mt-4 rounded-full bg-metallic-ruby px-5 py-2.5 text-sm font-medium text-white disabled:opacity-40"
          disabled={confirmText !== phrase || del.isPending} onClick={() => del.mutate()}>
          {del.isPending ? "Deleting…" : "Permanently delete my account"}
        </button>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-display text-4xl text-deep-burgundy">Settings</h1>
      <Section id="profile" title="Profile"><ProfileSection /></Section>
      <Section id="privacy" title="Privacy & notifications" description="Changes save automatically. Reminders appear in Notifications (the bell); push to your phone works once it's switched on for this server."><PrivacySection /></Section>
      <Section id="intelligence" title="AI & memories" description="What LLUVIA's AI may use. Changes save automatically."><IntelligenceSection /></Section>
      <Section id="journal" title="Journal" description="On This Day, the Private Vault, storage and exports."><JournalSection /></Section>
      <Section id="devices" title="Devices" description="Everywhere your account is signed in."><DevicesSection /></Section>
      <Section id="plan" title="Plan & usage"><PlanSection /></Section>
      <Section id="account" title="Account"><AccountSection /></Section>
    </div>
  );
}
