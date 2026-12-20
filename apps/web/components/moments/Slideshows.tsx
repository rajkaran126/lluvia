"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormError } from "@/components/auth/AuthShell";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { queryKeys, useSlideshows, useVoiceClips } from "@/lib/queries";

/** Slideshow videos made from your celebration photos (rendered on the server with FFmpeg). */
export function Slideshows() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["advanced", "slideshow-status"], queryFn: api.slideshows.status });
  const st = status.data;
  const photos = useQuery({ queryKey: ["celebrations", "photos"], queryFn: api.moments.photos, enabled: Boolean(st?.on_plan && st.available) });
  const clips = useVoiceClips(undefined, Boolean(st?.on_plan && st.available));
  const list = useSlideshows();
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [secs, setSecs] = useState(3);
  const [clip, setClip] = useState("");
  const make = useMutation({
    mutationFn: () => api.slideshows.create({ title, asset_ids: picked, seconds_per_photo: secs, clip_id: clip || null }),
    onSuccess: () => { setPicked([]); setTitle(""); void qc.invalidateQueries({ queryKey: queryKeys.slideshows }); void status.refetch(); },
  });
  return (
    <section aria-labelledby="ss-h" className="space-y-4">
      <h2 id="ss-h" className="font-display text-2xl text-deep-burgundy">Slideshow videos</h2>
      {!st ? null : !st.on_plan ? (
        <p className="text-sm text-charcoal/80">Turn your photos into a short video with music. Part of <Link href="/app/settings/billing" className="underline">LLUVIA Plus</Link>.</p>
      ) : !st.available ? (
        <p className="text-sm text-charcoal/80">Video rendering isn&apos;t set up on this server yet (it needs FFmpeg), so slideshows can&apos;t be made here.</p>
      ) : (
        <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); make.mutate(); }}>
          <p className="text-sm text-muted-rose">{st.usage.used} of {st.usage.limit} videos this month. Choose 2–20 photos, in order.</p>
          {(photos.data?.length ?? 0) === 0 ? <p className="text-sm">Upload photos to a surprise page or gift first.</p> : (
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {photos.data!.map((p) => {
                const n = picked.indexOf(p.id);
                return (
                  <li key={p.id}>
                    <button type="button" aria-pressed={n >= 0} aria-label={n >= 0 ? `Photo ${n + 1} in the video. Remove` : "Add this photo"}
                      onClick={() => setPicked(n >= 0 ? picked.filter((x) => x !== p.id) : picked.length < 20 ? [...picked, p.id] : picked)}
                      className={`relative block aspect-square w-full overflow-hidden rounded-md ${n >= 0 ? "ring-2 ring-metallic-crimson" : ""}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt="" className="h-full w-full object-cover" />
                      {n >= 0 && <span className="absolute left-1 top-1 rounded-full bg-metallic-crimson px-2 text-xs text-white">{n + 1}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="ss-t" className="label">Title</label><input id="ss-t" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div><label htmlFor="ss-s" className="label">Seconds per photo: {secs}</label><input id="ss-s" type="range" min={2} max={6} step={0.5} value={secs} onChange={(e) => setSecs(Number(e.target.value))} className="w-full" /></div>
            <div><label htmlFor="ss-m" className="label">Music or voice (optional)</label>
              <select id="ss-m" className="input" value={clip} onChange={(e) => setClip(e.target.value)}>
                <option value="">None</option>{clips.data?.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
          </div>
          <FormError message={errorMessage(make.error)} />
          <button type="submit" className="btn-primary" disabled={make.isPending || picked.length < 2}>Make video</button>
        </form>
      )}
      {(list.data?.length ?? 0) > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2">
          {list.data!.map((v) => (
            <li key={v.id} className="card space-y-2 p-4">
              <p className="font-medium text-deep-burgundy">{v.title || "Slideshow"} <span className="text-sm text-muted-rose">· {v.photos} photos</span></p>
              {v.status === "done" && v.url ? <video controls preload="metadata" src={v.url} className="w-full rounded-lg" />
                : v.status === "failed" ? <p className="text-sm text-[#A30E19]">Couldn&apos;t be made: {v.error}. It didn&apos;t count toward your allowance.</p>
                : <p role="status" className="text-sm text-muted-rose">{v.status === "queued" ? "Waiting to render…" : "Rendering…"}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
