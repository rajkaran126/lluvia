"use client";

import { useRouter } from "next/navigation";
import { startDemoSession } from "@/lib/session";

export function DemoModeNotice({ next }: { next: string }) {
  const router = useRouter();
  return (
    <div className="space-y-4">
      <div role="note" className="rounded-lg border border-metallic-rose-gold/50 bg-soft-blush/70 p-4 text-sm text-deep-burgundy">
        <p className="font-semibold">Local demo mode</p>
        <p className="mt-1">
          No Supabase project is configured, so real sign-in is unavailable. You can explore LLUVIA with a fictional
          demo account served by your local API. Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to enable accounts.
        </p>
      </div>
      <button
        type="button"
        className="btn-primary w-full"
        onClick={() => {
          startDemoSession();
          router.push(next);
          router.refresh();
        }}
      >
        Enter demo workspace
      </button>
    </div>
  );
}
