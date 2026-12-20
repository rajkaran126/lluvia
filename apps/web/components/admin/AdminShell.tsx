"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@lluvia/api-client";
import { api } from "@/lib/api";

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Accounts" },
  { href: "/admin/subscriptions", label: "Subscriptions" },
  { href: "/admin/jobs", label: "Jobs & deliveries" },
  { href: "/admin/providers", label: "Providers" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/feature-flags", label: "Feature flags" },
  { href: "/admin/templates", label: "Templates" },
  { href: "/admin/audit", label: "Audit log" },
];

export function useStaffRole() {
  return useQuery({ queryKey: ["admin", "me"], queryFn: api.admin.me, retry: false });
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useStaffRole();

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [me.error, pathname, router]);

  if (me.isPending) {
    return <main className="flex min-h-screen items-center justify-center"><p role="status">Checking access…</p></main>;
  }
  if (me.error) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-md text-center">
          <h1 className="font-display text-3xl text-[#590D22]">Not available</h1>
          <p className="mt-3 text-[#6b4552]">This page is only for LLUVIA staff.</p>
          <Link href="/app" className="mt-6 inline-block underline">Back to LLUVIA</Link>
        </div>
      </main>
    );
  }
  return (
    <div className="min-h-screen bg-[#fdf7f9] text-[#3b1a24]">
      <header className="border-b border-[#f0dbe2] bg-white px-4 py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <p className="font-display text-xl text-[#590D22]">LLUVIA staff</p>
          <p className="text-sm text-[#6b4552]">
            Role: <strong>{me.data.role}</strong> · Aggregates and account details only — no diary, Vault, letters,
            moods, memories, media or AI conversations. Your views and changes are audited.
          </p>
        </div>
        <nav aria-label="Admin" className="mx-auto mt-3 flex max-w-6xl flex-wrap gap-1">
          {NAV.map((n) => {
            const active = n.href === "/admin" ? pathname === "/admin" : pathname.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-[40px] items-center rounded-full px-3 text-sm ${active ? "bg-[#590D22] text-white" : "hover:bg-[#fbe9ee]"}`}>
                {n.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#f0dbe2] bg-white p-5">
      <h2 className="font-display text-xl text-[#590D22]">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Table({ head, rows, empty = "Nothing here." }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-[#6b4552]">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr>{head.map((h) => <th key={h} scope="col" className="border-b border-[#f0dbe2] px-2 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-[#f7eaee] align-top">
              {r.map((c, j) => <td key={j} className="px-2 py-2">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Loading({ q }: { q: { isPending: boolean; error: unknown } }) {
  if (q.isPending) return <p role="status">Loading…</p>;
  if (q.error) return <p role="alert" className="text-[#a4133c]">{q.error instanceof Error ? q.error.message : "Couldn't load this."}</p>;
  return null;
}

export const bytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} KB` : `${n} B`;
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "—");
export const yes = (b: boolean) => (b ? "Configured" : "Not configured");
