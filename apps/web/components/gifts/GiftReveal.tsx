"use client";

/** The animated reveal for a virtual gift (spec §27): flowers, a gift box or a greeting gift. Decorative art is
 * described in text for screen readers; motion is skipped when the visitor prefers reduced motion. */
import { useState } from "react";
import type { GiftKind } from "@lluvia/contracts";

const FLOWER = {
  roses: ["#C9184A", "#A4133C"], lilies: ["#FFF5F7", "#F2B8C6"], sunflowers: ["#FFC93C", "#8B5A3C"],
  tulips: ["#FF7AA2", "#C9184A"], marigolds: ["#FF9F1C", "#E36414"], mixed: ["#C9184A", "#FFC93C"],
} as Record<string, [string, string]>;
const BOX = { crimson: ["#A4133C", "#FFD6A5"], rose: ["#F2B8C6", "#A4133C"], gold: ["#C9A227", "#FFF5F7"], pearl: ["#F5EFE6", "#C9184A"] } as Record<string, [string, string]>;

export function GiftArt({ kind, style, open }: { kind: GiftKind; style: string; open: boolean }) {
  if (kind === "flowers") {
    const [petal, centre] = FLOWER[style] ?? FLOWER.mixed;
    const heads = [[60, 50], [100, 34], [140, 50], [80, 78], [120, 78]];
    return (
      <svg viewBox="0 0 200 200" className="mx-auto h-56 w-auto" role="img" aria-label={`A bouquet of ${style === "mixed" ? "mixed flowers" : style}`}>
        {heads.map(([x, y], i) => <path key={`s${i}`} d={`M${x} ${y + 10} Q100 130 100 170`} stroke="#2F7A3E" strokeWidth="4" fill="none" />)}
        {heads.map(([x, y], i) => (
          <g key={i} className={open ? "moment-pop" : ""} style={{ animationDelay: `${i * 0.08}s` }}>
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse key={a} cx={x} cy={y - 11} rx="8" ry="13" fill={style === "mixed" && i % 2 ? "#F2B8C6" : petal} transform={`rotate(${a} ${x} ${y})`} />
            ))}
            <circle cx={x} cy={y} r="7" fill={centre} />
          </g>
        ))}
        <path d="M70 150 L100 135 L130 150 L118 190 L82 190 Z" fill="#F2B8C6" />
        <path d="M88 150 q12 10 24 0" stroke="#A4133C" strokeWidth="4" fill="none" />
      </svg>
    );
  }
  if (kind === "gift_box") {
    const [paper, ribbon] = BOX[style] ?? BOX.crimson;
    return (
      <svg viewBox="0 0 160 170" className="mx-auto h-56 w-auto" role="img" aria-label={open ? "An open gift box" : "A wrapped gift box"}>
        <rect x="25" y="80" width="110" height="80" rx="6" fill={paper} />
        <rect x="73" y="80" width="14" height="80" fill={ribbon} />
        <g className={open ? "moment-lid-open" : ""} style={{ transformOrigin: "30px 70px" }}>
          <rect x="18" y="62" width="124" height="22" rx="5" fill={paper} />
          <rect x="73" y="62" width="14" height="22" fill={ribbon} />
          <path d="M80 62 C60 36 40 52 80 62 C120 52 100 36 80 62z" fill={ribbon} />
        </g>
      </svg>
    );
  }
  const palette = style === "starry" ? ["#1E0A14", "#FFD6A5"] : style === "floral" ? ["#FCE4EC", "#C9184A"] : ["#FFF5F7", "#A4133C"];
  return (
    <svg viewBox="0 0 180 140" className="mx-auto h-48 w-auto" role="img" aria-label="A greeting card">
      <rect x="20" y="15" width="140" height="110" rx="8" fill={palette[0]} stroke={palette[1]} strokeWidth="3" />
      {style === "starry" ? [[45, 40], [130, 35], [90, 60], [60, 95], [125, 100]].map(([x, y], i) => (
        <path key={i} d={`M${x} ${y - 7} L${x + 2} ${y - 2} L${x + 7} ${y} L${x + 2} ${y + 2} L${x} ${y + 7} L${x - 2} ${y + 2} L${x - 7} ${y} L${x - 2} ${y - 2}Z`} fill={palette[1]} />
      )) : <path d="M90 95 C70 80 55 65 70 52 C80 45 88 52 90 58 C92 52 100 45 110 52 C125 65 110 80 90 95z" fill={palette[1]} />}
    </svg>
  );
}

export function GiftRevealCard({ kind, style, recipient, sender, message, photoUrl, audioUrl, onOpen }: {
  kind: GiftKind; style: string; recipient: string; sender: string; message: string | null; photoUrl?: string | null;
  audioUrl?: string | null; onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const reveal = () => { setOpen(true); onOpen?.(); };
  return (
    <div className="moment-rose moment-page flex min-h-full flex-col items-center justify-center px-4 py-12 text-center">
      <p className="text-sm uppercase tracking-[0.2em]" style={{ color: "var(--m-muted)" }}>For {recipient}</p>
      <h1 className="mt-2 font-display text-4xl">{open ? `From ${sender}` : `${sender} sent you something`}</h1>
      <div className="mt-8"><GiftArt kind={kind} style={style} open={open} /></div>
      {!open ? (
        <button type="button" className="moment-btn mt-8" onClick={reveal}>{kind === "gift_box" ? "Open your gift" : "Reveal"}</button>
      ) : (
        <div className="moment-pop moment-surface mt-8 w-full max-w-lg space-y-4 rounded-2xl px-6 py-6" aria-live="polite">
          {message && <p className="whitespace-pre-line font-display text-2xl leading-snug">{message}</p>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photoUrl && <img src={photoUrl} alt="A photo from the sender" className="mx-auto max-h-80 rounded-lg" />}
          {audioUrl && <audio controls preload="none" src={audioUrl} className="mx-auto w-full">Your browser can&apos;t play this recording.</audio>}
          <p className="text-xs" style={{ color: "var(--m-muted)" }}>This is a virtual gift — nothing was bought or delivered.</p>
        </div>
      )}
    </div>
  );
}
