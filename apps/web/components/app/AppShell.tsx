"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "@lluvia/api-client";
import { LluviaMark } from "@/components/brand/LluviaMark";
import { Icons } from "@/components/icons";
import { MODULES } from "@/lib/modules";
import { useEntitlements, useNotifications, useProfile } from "@/lib/queries";
import { safeLink, useNotificationActions } from "@/lib/notifications";
import { relativeTime } from "@/lib/wishes";
import { isDemoMode, signOut } from "@/lib/session";
import { useRegisterWebDevice } from "@/lib/useRegisterWebDevice";
import { useCircleRealtime, useJournalSync, usePendingJournalChanges, useSyncState } from "@/lib/useSync";
import { VaultProvider } from "@/lib/vault";

/**
 * Registers public/sw.js so My Journal opens without a connection. Production builds only (or with
 * NEXT_PUBLIC_ENABLE_SW=1): in development it would serve stale bundles over hot reload.
 */
function useOfflineShell() {
  useEffect(() => {
    const enabled = process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_ENABLE_SW === "1";
    if (!enabled || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => { /* offline opening just won't work */ });
  }, []);
}

const COLLAPSE_KEY = "lluvia.sidebar.collapsed";

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Workspace"
      className={`sticky top-0 hidden h-screen flex-none flex-col border-r border-muted-rose/10 bg-white/60 backdrop-blur transition-[width] duration-200 md:flex print:!hidden ${collapsed ? "w-[76px]" : "w-[248px]"}`}
    >
      <div className={`flex h-16 items-center ${collapsed ? "justify-center" : "gap-2.5 px-5"}`}>
        <LluviaMark size={30} />
        {!collapsed && <span className="font-display text-xl uppercase tracking-[0.14em] text-[#A4133C]">LLUVIA</span>}
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
        {MODULES.map((m) => {
          const Icon = Icons[m.icon];
          const active = m.href === "/app" ? pathname === "/app" : pathname.startsWith(m.href);
          return (
            <li key={m.slug}>
              <Link
                href={m.href}
                title={collapsed ? m.label : undefined}
                aria-current={active ? "page" : undefined}
                className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] transition ${
                  active ? "bg-white font-medium text-metallic-crimson shadow-soft" : "text-charcoal/75 hover:bg-white/80 hover:text-deep-burgundy"
                } ${collapsed ? "justify-center" : ""}`}
              >
                <Icon className="h-5 w-5 flex-none" />
                {!collapsed && (
                  <>
                    <span className="flex-1">{m.label}</span>
                    {m.phase !== null && (
                      <span className="rounded-full bg-soft-blush px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-rose">
                        Soon
                      </span>
                    )}
                  </>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={onToggle}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-expanded={!collapsed}
        className="m-3 flex items-center justify-center gap-2 rounded-lg py-2 text-sm text-muted-rose hover:bg-white/80"
      >
        {collapsed ? <Icons.expand className="h-4 w-4" /> : <><Icons.collapse className="h-4 w-4" />Collapse</>}
      </button>
    </nav>
  );
}

function ProfileMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Profile menu"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-rose-pink font-display text-lg text-white shadow-soft"
      >
        {(name || "?").charAt(0).toUpperCase()}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-lg border border-muted-rose/10 bg-white py-1 shadow-elevated">
          <p className="truncate px-4 py-2 text-sm text-muted-rose">{name || "Your account"}</p>
          <Link role="menuitem" href="/app/settings" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-charcoal hover:bg-soft-blush/60">
            Settings
          </Link>
          <button
            role="menuitem"
            type="button"
            className="block w-full px-4 py-2 text-left text-sm text-charcoal hover:bg-soft-blush/60"
            onClick={async () => {
              await signOut();
              router.push("/login");
              router.refresh();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function NotificationBell({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const notes = useNotifications(enabled);
  const { read, readAll } = useNotificationActions();
  const unread = enabled ? notes.data?.unread ?? 0 : 0;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const items = (notes.data?.items ?? []).slice(0, 6);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="notif-popover"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative flex h-10 w-10 items-center justify-center rounded-full text-deep-burgundy hover:bg-white/80">
        <Icons.bell className="h-5 w-5" />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-metallic-crimson px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div id="notif-popover" role="dialog" aria-label="Notifications"
          className="absolute right-0 z-40 mt-2 w-[min(92vw,360px)] overflow-hidden rounded-lg border border-muted-rose/10 bg-white shadow-elevated">
          <div className="flex items-center justify-between border-b border-muted-rose/10 px-4 py-2.5">
            <p className="font-medium text-deep-burgundy">Notifications</p>
            {unread > 0 && <button type="button" className="text-xs text-metallic-crimson hover:underline" onClick={() => readAll.mutate()}>Mark all read</button>}
          </div>
          {items.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted-rose">You&apos;re all caught up.</p> : (
            <ul className="max-h-[60vh] divide-y divide-muted-rose/10 overflow-y-auto">
              {items.map((n) => {
                const href = safeLink(n.link) ?? "/app/notifications";
                return (
                  <li key={n.id}>
                    <Link href={href} onClick={() => { if (!n.read_at) read.mutate(n.id); setOpen(false); }}
                      className={`block px-4 py-3 hover:bg-soft-blush/50 ${n.read_at ? "" : "bg-soft-blush/30"}`}>
                      <span className={`block text-sm text-deep-burgundy ${n.read_at ? "" : "font-semibold"}`}>{!n.read_at && <span className="sr-only">Unread: </span>}{n.title}</span>
                      {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-charcoal/70">{n.body}</span>}
                      <span className="mt-0.5 block text-[11px] text-muted-rose">{relativeTime(n.created_at)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <Link href="/app/notifications" onClick={() => setOpen(false)} className="block border-t border-muted-rose/10 px-4 py-2.5 text-center text-sm text-metallic-crimson hover:bg-soft-blush/40">
            See all
          </Link>
        </div>
      )}
    </div>
  );
}

function MobileNav() {
  const pathname = usePathname();
  const items = MODULES.filter((m) => ["overview", "circle", "calendar", "journal", "wishes", "flow"].includes(m.slug));
  return (
    <nav aria-label="Workspace" className="fixed inset-x-0 bottom-0 z-30 print:hidden grid grid-cols-6 border-t border-muted-rose/10 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {items.map((m) => {
        const Icon = Icons[m.icon];
        const active = m.href === "/app" ? pathname === "/app" : pathname.startsWith(m.href);
        return (
          <Link key={m.slug} href={m.href} aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center gap-1 py-2.5 text-[11px] ${active ? "text-metallic-crimson" : "text-muted-rose"}`}>
            <Icon className="h-5 w-5" />
            {m.slug === "overview" ? "Home" : m.label.replace("My ", "")}
          </Link>
        );
      })}
    </nav>
  );
}

function SyncIndicator() {
  const state = useSyncState();
  const pending = usePendingJournalChanges();
  const label = {
    offline: pending ? `Offline · ${pending} saved on this device` : "Offline",
    saving: "Saving…", syncing: "Syncing…", pending: `${pending} waiting to sync`, synced: "Up to date",
  }[state];
  const Icon = state === "offline" ? Icons.offline : state === "synced" ? Icons.check : Icons.sync;
  return (
    <span role="status" aria-live="polite"
      title={state === "offline" ? "Diary writing is kept on this device and syncs when you're back online. Other changes need a connection." : label}
      className={`hidden items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs sm:inline-flex ${state === "offline" ? "bg-[#FFF1F2] font-medium text-[#A30E19]" : "text-muted-rose"}`}>
      <Icon className={`h-3.5 w-3.5 ${state === "saving" || state === "syncing" ? "motion-safe:animate-spin" : ""}`} />
      {label}
    </span>
  );
}

function ApiUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto mt-24 max-w-md text-center">
      <LluviaMark size={56} className="mx-auto" />
      <h1 className="mt-6 font-display text-3xl text-deep-burgundy">We can&apos;t reach LLUVIA right now</h1>
      <p className="mt-3 text-charcoal/75">Check your connection and try again. Nothing you&apos;ve saved has been lost.</p>
      {process.env.NODE_ENV === "development" && (
        <p className="mt-3 text-sm text-muted-rose">Developer tip: start the API with <code>pnpm dev:api</code>.</p>
      )}
      <button type="button" className="btn-primary mt-6" onClick={onRetry}>Try again</button>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const profile = useProfile();
  const entitlements = useEntitlements();
  useRegisterWebDevice(profile.isSuccess);
  useCircleRealtime(profile.isSuccess);
  useJournalSync(profile.isSuccess);
  useOfflineShell();

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {}
  }, []);

  useEffect(() => {
    if (profile.data && !profile.data.onboarding_completed) router.replace("/onboarding");
  }, [profile.data, router]);

  useEffect(() => {
    if (profile.error instanceof ApiError && profile.error.status === 401) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [profile.error, pathname, router]);

  const toggle = () => {
    setCollapsed((c) => {
      try { localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1"); } catch {}
      return !c;
    });
  };

  const plan = entitlements.data?.plan;
  // The Journal keeps working offline (local drafts); other areas need the API.
  const offlineCapable = pathname.startsWith("/app/journal");

  return (
    <div className="flex min-h-screen bg-gradient-pearl">
      <a href="#workspace" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-4 focus:py-2">
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggle={toggle} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-muted-rose/10 bg-metallic-pearl/80 px-5 backdrop-blur md:px-8 print:hidden">
          <div className="flex items-center gap-2 md:hidden">
            <LluviaMark size={28} />
            <span className="font-display text-lg uppercase tracking-[0.14em] text-[#A4133C]">LLUVIA</span>
          </div>
          <div className="hidden md:block" />
          <div className="flex items-center gap-3">
            <SyncIndicator />
            {isDemoMode && (
              <span className="whitespace-nowrap rounded-full border border-metallic-rose-gold/50 bg-soft-blush px-3 py-1 text-xs font-medium text-deep-burgundy">
                Demo data
              </span>
            )}
            {plan && (
              <Link href="/app/settings#plan"
                className={`hidden whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider sm:inline-block ${plan === "plus" ? "bg-gradient-crimson text-white" : "border border-muted-rose/25 text-muted-rose"}`}>
                {plan === "plus" ? "Plus" : "Free plan"}
              </Link>
            )}
            <NotificationBell enabled={profile.isSuccess} />
            <ProfileMenu name={profile.data?.display_name ?? ""} />
          </div>
        </header>
        <main id="workspace" className="flex-1 px-5 pb-28 pt-8 md:px-8 md:pb-12">
          {profile.isError && !(profile.error instanceof ApiError && profile.error.status === 401)
            && !(offlineCapable && profile.error instanceof ApiError && profile.error.code === "network_unavailable") ? (
            <ApiUnavailable onRetry={() => profile.refetch()} />
          ) : (
            <VaultProvider>{children}</VaultProvider>
          )}
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
