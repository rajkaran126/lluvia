"use client";

import type { CapsuleItem } from "@lluvia/contracts";

/** Shows what's inside an opened capsule (used by the owner's page and the shared link). */
export function CapsuleItems({ items }: { items: CapsuleItem[] }) {
  return (
    <ul className="space-y-5">
      {items.map((it) => (
        <li key={it.id} className="moment-surface rounded-2xl p-6">
          {it.title && <h3 className="font-display text-2xl">{it.title}</h3>}
          {it.kind === "photo" && it.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={it.url} alt={it.title || "A photo from the capsule"} className="mt-3 max-h-[28rem] w-full rounded-lg object-contain" />
          )}
          {it.kind === "audio" && it.url && <audio controls preload="none" src={it.url} className="mt-3 w-full" />}
          {it.kind === "video" && it.url && (
            <video controls preload="metadata" src={it.url} className="mt-3 max-h-[28rem] w-full rounded-lg">
              Your browser can&apos;t play this video.
            </video>
          )}
          {(it.kind === "photo" || it.kind === "audio" || it.kind === "video") && !it.url && (
            <p className="mt-3 opacity-70">This file isn&apos;t available any more.</p>
          )}
          {it.body && <p className={`whitespace-pre-line leading-relaxed ${it.title ? "mt-3" : ""} ${it.kind === "note" ? "text-lg" : ""}`}>{it.body}</p>}
        </li>
      ))}
    </ul>
  );
}
