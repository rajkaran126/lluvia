"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MomentEventKind, PublicContributionIn, PublicMoment } from "@lluvia/contracts";
import { MomentRenderer } from "@/components/moments/MomentRenderer";
import { ReportLink } from "@/components/public/ReportLink";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

const tokenKey = (slug: string) => `lluvia.moment.${slug}`;

function Shell({ children, theme = "rose" }: { children: React.ReactNode; theme?: string }) {
  return (
    <main className={`moment-${theme} moment-page flex min-h-screen items-center justify-center px-4 py-16`}>
      <div className="moment-surface w-full max-w-md rounded-2xl px-8 py-10 text-center shadow-sm">{children}</div>
    </main>
  );
}

function Footer({ notice, slug }: { notice: boolean; slug?: string }) {
  return (
    <footer className="px-4 pb-10 text-center text-sm" style={{ color: "var(--m-muted)" }}>
      {notice && <p className="mb-2">The person who made this page sees anonymous counts of how it&apos;s used (no names, no addresses).</p>}
      <p>Made with <Link href="/" className="underline">LLUVIA</Link> · Let love rain.{slug && <> · <ReportLink target="surprise_page" refValue={slug} /></>}</p>
    </footer>
  );
}

function Locked({ data }: { data: PublicMoment }) {
  const at = data.unlock_at ? new Date(data.unlock_at) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = at ? Math.max(0, at.getTime() - now) : 0;
  useEffect(() => { if (at && left === 0) window.location.reload(); }, [at, left]);
  const d = Math.floor(left / 86_400_000), h = Math.floor(left / 3_600_000) % 24, m = Math.floor(left / 60_000) % 60;
  return (
    <Shell theme={data.theme}>
      <p className="text-sm uppercase tracking-[0.2em]" style={{ color: "var(--m-muted)" }}>Not yet…</p>
      <h1 className="mt-3 font-display text-3xl">{data.title}</h1>
      <p className="mt-4">This surprise opens {at?.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}.</p>
      <p className="mt-3 font-display text-2xl tabular-nums" aria-live="off">{d}d {h}h {m}m</p>
    </Shell>
  );
}

function PasswordGate({ slug, data, onUnlocked }: { slug: string; data: PublicMoment; onUnlocked: (t: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { access_token } = await api.public.unlockMoment(slug, password);
      onUnlocked(access_token);
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  };
  return (
    <Shell theme={data.theme}>
      <h1 className="font-display text-3xl">{data.title}</h1>
      <p className="mt-3">This surprise is protected. Enter the password you were given.</p>
      <form onSubmit={submit} className="mt-6 space-y-3 text-left">
        <label htmlFor="moment-pass" className="block text-sm font-medium">Password</label>
        <input id="moment-pass" type="password" className="moment-input" value={password} autoComplete="off"
          onChange={(e) => setPassword(e.target.value)} aria-describedby={error ? "moment-pass-err" : undefined} />
        {error && <p id="moment-pass-err" role="alert" className="text-sm">{error}</p>}
        <button type="submit" className="moment-btn w-full" disabled={busy || !password}>{busy ? "Checking…" : "Open"}</button>
      </form>
    </Shell>
  );
}

export function PublicMomentView({ slug, previewToken }: { slug?: string; previewToken?: string }) {
  const [data, setData] = useState<PublicMoment | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const load = useCallback(async (access: string | null) => {
    try {
      const d = previewToken ? await api.public.momentPreview(previewToken) : await api.public.moment(slug!, access);
      setData(d);
      setError(null);
    } catch (err) {
      const e = err as { status?: number };
      setError({ status: e.status ?? 0, message: errorMessage(err) ?? "This surprise isn't available." });
    }
  }, [slug, previewToken]);

  useEffect(() => {
    const saved = slug ? sessionStorage.getItem(tokenKey(slug)) : null;
    setToken(saved);
    void load(saved);
  }, [slug, load]);

  const counted = data?.state === "open" && !data.preview && data.analytics_notice;
  const onEvent = useCallback((kind: MomentEventKind) => {
    if (counted && slug) void api.public.momentEvent(slug, kind, token).catch(() => undefined);
  }, [counted, slug, token]);
  useEffect(() => { if (counted) onEvent("view"); }, [counted, onEvent]);

  const onContribute = useCallback(async (body: PublicContributionIn) => {
    try {
      return (await api.public.contribute(slug!, body, token)).message;
    } catch (err) {
      throw new Error(errorMessage(err) ?? "Couldn't send. Try again.");
    }
  }, [slug, token]);

  if (error) {
    return (
      <Shell>
        <h1 className="font-display text-3xl">{error.status === 410 ? "This surprise has ended" : error.status === 0 ? "Couldn't open this surprise" : error.status === 429 ? "Please wait a moment" : "Surprise not found"}</h1>
        <p className="mt-4">{error.status === 410 ? "The person who made it set it to close, and that time has passed."
          : error.status === 0 ? "LLUVIA couldn't be reached. Check your connection and reload the page."
          : error.status === 429 || previewToken ? error.message : "The link may be wrong, or the page was taken down or moved to a new link."}</p>
        <Link href="/" className="moment-btn mt-6">About LLUVIA</Link>
      </Shell>
    );
  }
  if (!data) return <Shell><p role="status">Opening your surprise…</p></Shell>;
  if (data.state === "locked") return <Locked data={data} />;
  if (data.state === "password") {
    return <PasswordGate slug={slug!} data={data} onUnlocked={(t) => { sessionStorage.setItem(tokenKey(slug!), t); setToken(t); void load(t); }} />;
  }
  return (
    <div className={`moment-${data.theme} moment-page`}>
      {data.preview && (
        <p role="status" className="sticky top-0 z-50 bg-deep-burgundy px-4 py-2 text-center text-sm text-white">
          Preview of your draft — only people with this private link can see it, and it expires in 30 minutes.
        </p>
      )}
      <MomentRenderer doc={data.doc!} theme={data.theme} media={data.media} wall={data.wall}
        mode={data.preview ? "preview" : "public"} onEvent={onEvent} onContribute={data.preview ? undefined : onContribute} />
      <Footer notice={data.analytics_notice} slug={slug} />
    </div>
  );
}
