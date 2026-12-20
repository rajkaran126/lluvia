"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { REPORT_REASONS } from "@lluvia/contracts";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { Loading, Panel, Table, bytes, useStaffRole, when, yes } from "./AdminShell";

const reasonLabel = (r: string) => REPORT_REASONS.find((x) => x.value === r)?.label ?? r;

export function AdminOverviewPage() {
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: api.admin.overview, refetchInterval: 60_000 });
  if (!q.data) return <Loading q={q} />;
  const o = q.data;
  const stale = o.workers.length === 0 || o.workers.every((w) => w.seconds_ago > 1200);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Accounts">
        <p className="text-3xl font-semibold">{o.users.total}</p>
        <p className="text-sm text-[#6b4552]">{o.users.new_7_days} new in 7 days · {o.users.new_30_days} in 30 days</p>
        <p className="mt-2 text-xs text-[#6b4552]">Version {o.version} · {o.environment}</p>
      </Panel>
      <Panel title="Workers">
        {stale && <p role="alert" className="mb-2 text-sm text-[#a4133c]">No worker has reported in the last 20 minutes. Reminders and deliveries aren&apos;t being sent.</p>}
        <Table head={["Worker", "Version", "Last report", "Last job"]} empty="No worker has ever reported."
               rows={o.workers.map((w) => [w.worker, w.version, `${w.seconds_ago}s ago`, w.last_job ?? "—"])} />
      </Panel>
      <Panel title="Subscriptions (live)">
        <Table head={["Plan", "Provider", "Status", "Count"]}
               rows={o.subscriptions.map((s) => [s.plan, `${s.provider}${s.simulated ? " (simulated)" : ""}`, s.status, s.count])} />
      </Panel>
      <Panel title="AI and usage this month">
        <Table head={["Meter", "Used"]} rows={Object.entries(o.ai_and_usage_this_month).map(([k, v]) => [k.replaceAll("_", " "), v])}
               empty="No metered use yet this month." />
      </Panel>
      <Panel title="Storage">
        <Table head={["Kind", "Size"]} rows={Object.entries(o.storage_bytes).map(([k, v]) => [k.replaceAll("_", " "), bytes(v)])} />
      </Panel>
      <Panel title="Scheduled jobs and deliveries">
        <Table head={["Job status", "Count"]} rows={Object.entries(o.jobs_by_status).map(([k, v]) => [k, v])} />
        <div className="mt-3" />
        <Table head={["Channel (7 days)", "Status", "Count"]} rows={o.deliveries_last_7_days.map((d) => [d.channel, d.status, d.count])}
               empty="No deliveries in the last 7 days." />
      </Panel>
      <Panel title="Reports">
        <p><Link href="/admin/reports" className="underline">{o.open_reports} open report{o.open_reports === 1 ? "" : "s"}</Link></p>
      </Panel>
    </div>
  );
}

export function AdminUsersPage() {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const list = useQuery({ queryKey: ["admin", "users", term], queryFn: () => api.admin.users(term) });
  return (
    <Panel title="Accounts">
      <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} className="mb-4 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="admin-q">Search by name or account id</label>
        <input id="admin-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or account id"
               className="min-h-[40px] flex-1 rounded-lg border border-[#d9b8c2] px-3" />
        <button className="min-h-[40px] rounded-full bg-[#590D22] px-4 text-white">Search</button>
      </form>
      {list.data ? (
        <Table head={["Name", "Plan", "Joined", ""]} empty="No accounts match."
               rows={list.data.map((u) => [u.display_name ?? "—", `${u.plan}${u.subscription_status ? ` (${u.subscription_status})` : ""}`,
                                           when(u.created_at), <Link key={u.id} href={`/admin/users/${u.id}`} className="underline">Details</Link>])} />
      ) : <Loading q={list} />}
    </Panel>
  );
}

export function AdminUserPage({ userId }: { userId: string }) {
  const role = useStaffRole();
  const qc = useQueryClient();
  const u = useQuery({ queryKey: ["admin", "user", userId], queryFn: () => api.admin.user(userId) });
  const [key, setKey] = useState("contacts");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const grant = useMutation({
    mutationFn: () => {
      const bool = value === "yes" || value === "no";
      return api.admin.grant(userId, { key, note, ...(bool ? { bool_value: value === "yes" } : { int_value: Number(value) }) });
    },
    onSuccess: () => { setMsg("Saved."); void qc.invalidateQueries({ queryKey: ["admin", "user", userId] }); },
    onError: (e) => setMsg(errorMessage(e)),
  });
  const revoke = useMutation({
    mutationFn: (k: string) => api.admin.revokeGrant(userId, k),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "user", userId] }),
  });
  if (!u.data) return <Loading q={u} />;
  const d = u.data;
  const isAdmin = role.data?.role === "admin";
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title={d.display_name ?? "Account"}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>Account id</dt><dd className="break-all font-mono text-xs">{d.id}</dd>
          <dt>Joined</dt><dd>{when(d.created_at)}</dd>
          <dt>Time zone</dt><dd>{d.timezone}</dd>
          <dt>Plan</dt><dd>{d.plan}</dd>
          <dt>Staff role</dt><dd>{d.staff_role ?? "—"}</dd>
          <dt>Storage</dt><dd>{bytes(d.storage_bytes)}</dd>
        </dl>
        <p className="mt-3 text-xs text-[#6b4552]">This view was recorded in the audit log.</p>
      </Panel>
      <Panel title="Subscription">
        {d.subscription ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt>Provider</dt><dd>{d.subscription.provider}{d.subscription.simulated ? " (simulated)" : ""}</dd>
            <dt>Status</dt><dd>{d.subscription.status}</dd>
            <dt>Billing</dt><dd>{d.subscription.interval ?? "—"}</dd>
            <dt>Renews / ends</dt><dd>{when(d.subscription.current_period_end)}{d.subscription.cancel_at_period_end ? " (cancelling)" : ""}</dd>
          </dl>
        ) : <p className="text-sm">Free plan.</p>}
      </Panel>
      <Panel title="Counts and usage this month">
        <Table head={["What", "Count"]} rows={[...Object.entries(d.counts), ...Object.entries(d.usage_this_month)]
          .map(([k, v]) => [k.replaceAll("_", " "), v])} />
      </Panel>
      <Panel title="Support grants">
        <Table head={["Key", "Value", "Until", ""]} empty="No grants."
               rows={d.grants.map((g) => [g.key, g.int_value ?? (g.bool_value ? "yes" : "no"), when(g.expires_at),
                 isAdmin ? <button key={g.key} onClick={() => revoke.mutate(g.key)} className="underline">Remove</button> : ""])} />
        {isAdmin ? (
          <form className="mt-4 grid gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); setMsg(null); grant.mutate(); }}>
            <label>Key <input value={key} onChange={(e) => setKey(e.target.value)} pattern="[a-z_]+" required
                              className="ml-2 rounded border border-[#d9b8c2] px-2 py-1" /></label>
            <label>Value (a number, or yes/no) <input value={value} onChange={(e) => setValue(e.target.value)} required
                              pattern="[0-9]+|yes|no" className="ml-2 rounded border border-[#d9b8c2] px-2 py-1" /></label>
            <label>Reason (kept in the audit log) <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200}
                              className="ml-2 rounded border border-[#d9b8c2] px-2 py-1" /></label>
            <button disabled={grant.isPending} className="min-h-[40px] w-fit rounded-full bg-[#590D22] px-4 text-white">Save grant</button>
            {msg && <p role="status">{msg}</p>}
          </form>
        ) : <p className="mt-3 text-xs text-[#6b4552]">Only the admin role can change grants.</p>}
      </Panel>
    </div>
  );
}

export function AdminSubscriptionsPage() {
  const [status, setStatus] = useState("");
  const q = useQuery({ queryKey: ["admin", "subs", status], queryFn: () => api.admin.subscriptions(status || undefined) });
  return (
    <Panel title="Subscriptions">
      <label className="mb-3 block text-sm">Status{" "}
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="ml-2 rounded border border-[#d9b8c2] px-2 py-1">
          {["", "active", "trialing", "past_due", "grace", "cancelled", "expired"].map((s) => <option key={s} value={s}>{s || "All"}</option>)}
        </select>
      </label>
      {q.data ? (
        <Table head={["Account", "Plan", "Provider", "Status", "Period end", "Grace until"]}
               rows={q.data.map((s) => [<Link key={s.id} href={`/admin/users/${s.user_id}`} className="underline">Open</Link>, s.plan,
                 `${s.provider}${s.simulated ? " (simulated)" : ""}`, `${s.status}${s.cancel_at_period_end ? " · cancelling" : ""}`,
                 when(s.current_period_end), when(s.grace_until)])} />
      ) : <Loading q={q} />}
    </Panel>
  );
}

export function AdminJobsPage() {
  const q = useQuery({ queryKey: ["admin", "jobs"], queryFn: api.admin.jobs });
  if (!q.data) return <Loading q={q} />;
  return (
    <div className="grid gap-4">
      <Panel title="Scheduled jobs">
        <Table head={["Kind", "Status", "Count"]} rows={q.data.jobs.map((j) => [j.kind, j.status, j.count])} />
      </Panel>
      <Panel title="Failed deliveries">
        <p className="mb-3 text-xs text-[#6b4552]">Error details only — recipient addresses and message text aren&apos;t shown here.</p>
        <Table head={["When", "Channel", "Error", "Attempts", "Account"]} empty="No failed deliveries."
               rows={q.data.failed_deliveries.map((d) => [when(d.created_at), d.channel, `${d.error_code ?? ""} ${d.error}`.trim() || "—",
                 d.attempts ?? "—", <Link key={d.id} href={`/admin/users/${d.owner_id}`} className="underline">Open</Link>])} />
      </Panel>
    </div>
  );
}

export function AdminProvidersPage() {
  const q = useQuery({ queryKey: ["admin", "providers"], queryFn: api.admin.providers });
  if (!q.data) return <Loading q={q} />;
  const p = q.data;
  const rows: [string, string][] = [
    ["AI models", p.ai.simulated ? "Development stand-in only (not AI)"
      : p.ai.configured.length ? p.ai.configured.join(", ") : "Not configured"],
    ["Text to speech (Google)", yes(p.text_to_speech.google)],
    ["Email (Resend)", yes(p.email.resend)],
    ["WhatsApp (Meta)", yes(p.whatsapp.meta)],
    ["Push (Expo)", yes(p.push.expo)],
    ["Razorpay", yes(p.payments.razorpay)],
    ["Google Play billing", yes(p.payments.google_play)],
    ["App Store billing", yes(p.payments.app_store)],
    ["Simulated checkout (dev only)", p.payments.dev_simulation ? "On" : "Off"],
    ["Video rendering (FFmpeg)", p.video_rendering.ffmpeg ? "Available" : "Not installed"],
    ["Media storage (Supabase)", yes(p.media_storage.supabase)],
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title="Configuration">
        <p className="mb-3 text-xs text-[#6b4552]">Shows whether each provider is configured on this server. Keys are never shown.</p>
        <Table head={["Provider", "State"]} rows={rows} />
      </Panel>
      <Panel title="Deliveries in the last 24 hours">
        <Table head={["Channel", "Status", "Count"]} rows={p.deliveries_last_24h.map((d) => [d.channel, d.status, d.count])}
               empty="No deliveries in the last 24 hours." />
      </Panel>
    </div>
  );
}

export function AdminReportsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<"open" | "actioned" | "dismissed" | "all">("open");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["admin", "reports", status], queryFn: () => api.admin.reports(status) });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "dismiss" | "takedown" | "restore" }) =>
      api.admin.resolveReport(id, action, notes[id] ?? ""),
    onSuccess: (r) => { setMsg(`Report ${r.status}.`); void qc.invalidateQueries({ queryKey: ["admin"] }); },
    onError: (e) => setMsg(errorMessage(e)),
  });
  return (
    <Panel title="Abuse reports">
      <label className="mb-3 block text-sm">Show{" "}
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="ml-2 rounded border border-[#d9b8c2] px-2 py-1">
          <option value="open">Open</option><option value="actioned">Actioned</option><option value="dismissed">Dismissed</option><option value="all">All</option>
        </select>
      </label>
      {msg && <p role="status" className="mb-3 text-sm">{msg}</p>}
      {!q.data ? <Loading q={q} /> : q.data.length === 0 ? <p className="text-sm">No reports.</p> : (
        <ul className="space-y-3">
          {q.data.map((r) => (
            <li key={r.id} className="rounded-xl border border-[#f0dbe2] p-4 text-sm">
              <p><strong>{reasonLabel(r.reason)}</strong> · {r.target_type.replace("_", " ")} · {when(r.created_at)} · {r.status}
                {r.taken_down && " · taken down"}</p>
              {r.details && <p className="mt-1 whitespace-pre-wrap">“{r.details}”</p>}
              {r.contact && <p className="mt-1 text-[#6b4552]">Reporter asked for a reply at: {r.contact}</p>}
              {r.public_url ? <p className="mt-1"><a href={r.public_url} target="_blank" rel="noreferrer noopener" className="underline">Open the reported link</a> (it&apos;s public to anyone with the link)</p>
                : <p className="mt-1 text-[#6b4552]">The link no longer works.</p>}
              {r.resolution_note && <p className="mt-1 text-[#6b4552]">Note: {r.resolution_note}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`note-${r.id}`}>Note</label>
                <input id={`note-${r.id}`} placeholder="Note (optional)" maxLength={500} value={notes[r.id] ?? ""}
                       onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} className="min-h-[36px] rounded border border-[#d9b8c2] px-2" />
                {!r.taken_down && <button onClick={() => act.mutate({ id: r.id, action: "takedown" })} className="min-h-[36px] rounded-full bg-[#a4133c] px-3 text-white">Take down</button>}
                {r.taken_down && <button onClick={() => act.mutate({ id: r.id, action: "restore" })} className="min-h-[36px] rounded-full border border-[#590D22] px-3">Restore</button>}
                {r.status === "open" && <button onClick={() => act.mutate({ id: r.id, action: "dismiss" })} className="min-h-[36px] rounded-full border border-[#590D22] px-3">Dismiss</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function AdminFlagsPage() {
  const qc = useQueryClient();
  const role = useStaffRole();
  const q = useQuery({ queryKey: ["admin", "flags"], queryFn: api.admin.flags });
  const set = useMutation({
    mutationFn: ({ key, enabled }: { key: string; enabled: boolean }) => api.admin.setFlag(key, enabled),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "flags"] }),
  });
  const isAdmin = role.data?.role === "admin";
  return (
    <Panel title="Feature flags">
      <p className="mb-3 text-xs text-[#6b4552]">Flags for unfinished features stay off until they&apos;re built and reviewed. {isAdmin ? "" : "Only the admin role can change flags."}</p>
      {q.data ? (
        <Table head={["Flag", "What it does", "State", "Changed"]}
               rows={q.data.map((f) => [<code key={f.key}>{f.key}</code>, f.description,
                 <label key={`${f.key}-t`} className="inline-flex items-center gap-2">
                   <input type="checkbox" checked={f.enabled} disabled={!isAdmin || set.isPending}
                          onChange={(e) => set.mutate({ key: f.key, enabled: e.target.checked })} />
                   {f.enabled ? "On" : "Off"}
                 </label>, when(f.updated_at)])} />
      ) : <Loading q={q} />}
    </Panel>
  );
}

export function AdminTemplatesPage() {
  const q = useQuery({ queryKey: ["admin", "templates"], queryFn: api.admin.templates });
  if (!q.data) return <Loading q={q} />;
  return (
    <div className="grid gap-4">
      <p className="text-sm text-[#6b4552]">Built-in templates ship with the code and change through code review, so they&apos;re listed here rather than edited.</p>
      <Panel title="Surprise page templates">
        <Table head={["Template", "Plan", "Pages made"]} rows={q.data.surprise_pages.map((t) => [t.name, t.premium ? "Plus" : "Free", t.uses])} />
      </Panel>
      <Panel title="Card templates">
        <Table head={["Template", "Plan", "Cards made"]} rows={q.data.cards.map((t) => [t.title, t.premium ? "Plus" : "Free", t.uses])} />
      </Panel>
      <Panel title="Greeting templates">
        <Table head={["Template", "Plan"]} rows={q.data.greetings.map((t) => [t.title, t.premium ? "Plus" : "Free"])} />
      </Panel>
    </div>
  );
}

export function AdminAuditPage() {
  const [action, setAction] = useState("");
  const q = useQuery({ queryKey: ["admin", "audit", action], queryFn: () => api.admin.audit(action || undefined) });
  return (
    <Panel title="Audit log">
      <label className="mb-3 block text-sm">Filter{" "}
        <select value={action} onChange={(e) => setAction(e.target.value)} className="ml-2 rounded border border-[#d9b8c2] px-2 py-1">
          <option value="">Everything</option><option value="admin">Staff actions</option><option value="staff">Role changes</option>
          <option value="account">Account events</option>
        </select>
      </label>
      {q.data ? (
        <Table head={["When", "Action", "By", "Target"]} empty="No entries."
               rows={q.data.map((a) => [when(a.created_at), a.action, a.actor_id ? a.actor_id.slice(0, 8) : "system",
                 `${a.target_type ?? ""} ${a.target_id ? a.target_id.slice(0, 8) : ""}`])} />
      ) : <Loading q={q} />}
    </Panel>
  );
}
