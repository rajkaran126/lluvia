"use client";

import Link from "next/link";
import type { AppNotification } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { errorMessage } from "@/lib/circle";
import { safeLink, useNotificationActions } from "@/lib/notifications";
import { useNotifications } from "@/lib/queries";
import { relativeTime } from "@/lib/wishes";

function Row({ n }: { n: AppNotification }) {
  const { read, remove } = useNotificationActions();
  const href = safeLink(n.link);
  const unread = !n.read_at;
  return (
    <li className={`card flex items-start gap-3 p-4 ${unread ? "border-l-4 border-l-metallic-crimson" : ""}`}>
      <span className="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-full bg-soft-blush text-metallic-crimson" aria-hidden="true">
        {n.kind === "journal_reminder" ? <Icons.journal className="h-4 w-4" /> : n.kind === "occasion_reminder" ? <Icons.cake className="h-4 w-4" />
          : n.kind === "approval_request" ? <Icons.check className="h-4 w-4" /> : <Icons.bell className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-deep-burgundy ${unread ? "font-semibold" : "font-medium"}`}>
          {unread && <span className="sr-only">Unread: </span>}
          {href ? <Link href={href} onClick={() => unread && read.mutate(n.id)} className="hover:underline">{n.title}</Link> : n.title}
        </p>
        {n.body && <p className="mt-0.5 text-sm text-charcoal/75">{n.body}</p>}
        <p className="mt-1 text-xs text-muted-rose">{relativeTime(n.created_at)}</p>
      </div>
      <div className="flex flex-none gap-1">
        {unread && <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => read.mutate(n.id)}>Mark read</button>}
        <button type="button" className="btn-ghost px-2 py-1" aria-label={`Delete notification: ${n.title}`} onClick={() => remove.mutate(n.id)}>
          <Icons.close className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

export default function NotificationsPage() {
  const notes = useNotifications();
  const { readAll } = useNotificationActions();
  const items = notes.data?.items ?? [];
  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Notifications</p>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">What&apos;s new</h1>
        </div>
        {(notes.data?.unread ?? 0) > 0 && (
          <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled={readAll.isPending} onClick={() => readAll.mutate()}>
            Mark all as read
          </button>
        )}
      </div>
      <FormError message={errorMessage(notes.error ?? readAll.error)} />
      {notes.isLoading ? <div className="mt-6 h-40 animate-pulse rounded-xl bg-white/60" /> : items.length === 0 ? (
        <div className="card mt-6 p-10 text-center">
          <p className="text-charcoal/80">No notifications.</p>
          <p className="mt-1 text-sm text-muted-rose">Reminders and delivery updates from <Link href="/app/flow" className="underline">Flow</Link> appear here.</p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">{items.map((n) => <Row key={n.id} n={n} />)}</ul>
      )}
      <p className="mt-6 text-xs text-muted-rose">Read notifications are kept for 180 days, unread ones for a year. Change which ones you get in <Link href="/app/settings#privacy" className="underline">Settings</Link>.</p>
    </div>
  );
}
