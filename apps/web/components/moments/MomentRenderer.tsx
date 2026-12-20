"use client";

/**
 * Renders a surprise page document (spec §23). Used by the public page (/s/[slug]), the private preview link
 * and the editor's live preview. Every field is rendered as text — there is no HTML in the format.
 * Microphone use (blowing out candles) is optional, asks the browser's permission, analyses loudness locally
 * and never records; a button always does the same thing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CakeComponent, CountdownComponent, GalleryComponent, GiftComponent, HiddenMessagesComponent, InvitationComponent,
  MediaRef, MessageWallComponent, MomentComponent, MomentDoc, MomentEffect, MomentEventKind, MomentTheme,
  PublicContributionIn, QuizComponent, RsvpComponent, TimelineComponent, TreasureHuntComponent, WallMessage,
} from "@lluvia/contracts";

export type RenderMode = "public" | "preview" | "editor";

export interface RendererProps {
  doc: MomentDoc;
  theme: MomentTheme;
  media: Record<string, MediaRef>;
  wall?: WallMessage[];
  mode: RenderMode;
  /** Public pages only: the visitor did something worth counting (only when the owner turned counts on). */
  onEvent?: (kind: MomentEventKind) => void;
  /** Public pages only: send a wall message or RSVP. Resolves to the message to show. */
  onContribute?: (body: PublicContributionIn) => Promise<string>;
  /** Editor: render every section at once (no "open" gate) inside a scrollable frame. */
  embedded?: boolean;
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
const EFFECT_COLOURS = ["#C9184A", "#F2B8C6", "#E8B4A0", "#FFD6A5", "#A4133C", "#FFFFFF"];

function Effect({ effect, burst }: { effect: MomentEffect; burst: number }) {
  const pieces = useMemo(() => Array.from({ length: 36 }, (_, i) => ({
    left: (i * 37) % 100, delay: (i % 12) * 0.12, size: 8 + (i % 4) * 4, colour: EFFECT_COLOURS[i % EFFECT_COLOURS.length],
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [burst]);
  if (!burst) return null;
  return (
    <div className="moment-effect" aria-hidden="true" key={burst}>
      {pieces.map((p, i) => (
        <span key={i} className="moment-piece" style={{ left: `${p.left}%`, animationDelay: `${p.delay}s` }}>
          {effect === "hearts" ? (
            <svg width={p.size + 4} height={p.size + 4} viewBox="0 0 24 24" fill={p.colour}><path d="M12 21s-7.5-4.6-9.5-9.2C1 8.3 3.2 5 6.6 5c2 0 3.6 1.1 5.4 3 1.8-1.9 3.4-3 5.4-3C20.8 5 23 8.3 21.5 11.8 19.5 16.4 12 21 12 21z" /></svg>
          ) : effect === "petals" ? (
            <svg width={p.size + 2} height={p.size + 6} viewBox="0 0 10 16" fill={p.colour}><ellipse cx="5" cy="8" rx="4" ry="7.5" /></svg>
          ) : effect === "sparkles" ? (
            <svg width={p.size + 4} height={p.size + 4} viewBox="0 0 24 24" fill={p.colour}><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" /></svg>
          ) : (
            <span style={{ display: "block", width: p.size, height: p.size * 0.6, background: p.colour, borderRadius: 2 }} />
          )}
        </span>
      ))}
    </div>
  );
}

function useEffectBurst() {
  const [burst, setBurst] = useState(0);
  return { burst, fire: useCallback(() => setBurst((b) => b + 1), []) };
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------
function Section({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <section aria-label={label} className="moment-surface mx-auto w-full max-w-2xl rounded-2xl px-6 py-8 text-center shadow-sm sm:px-10">
      {children}
    </section>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return children ? <h2 className="font-display text-3xl leading-tight">{children}</h2> : null;
}

function Text({ children, className = "" }: { children: string; className?: string }) {
  return children ? <p className={`whitespace-pre-line leading-relaxed ${className}`}>{children}</p> : null;
}

function Photo({ refId, media, alt, className = "" }: { refId: string; media: Record<string, MediaRef>; alt: string; className?: string }) {
  const m = media[refId];
  if (!m) return <div className={`flex items-center justify-center rounded-lg border border-dashed p-6 text-sm opacity-70 ${className}`}>Photo not available</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={m.url} alt={alt} className={`rounded-lg object-cover ${className}`} loading="lazy" />;
}

const FLAVOUR = { strawberry: ["#F7B7C8", "#E36F8F"], chocolate: ["#8B5A3C", "#5C3A26"], vanilla: ["#FFF1D6", "#E8CFA0"], red_velvet: ["#C0394B", "#8D1236"] } as const;

function Cake({ c, onEvent }: { c: CakeComponent; onEvent?: RendererProps["onEvent"] }) {
  const [lit, setLit] = useState(true);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const { burst, fire } = useEffectBurst();
  const stopRef = useRef<() => void>(() => {});
  const [top, side] = FLAVOUR[c.flavour];

  const blow = useCallback(() => {
    stopRef.current();
    setLit(false);
    fire();
    onEvent?.("candles");
  }, [fire, onEvent]);

  useEffect(() => () => stopRef.current(), []);

  const listen = async () => {
    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let loudFor = 0;
      let raf = 0;
      const stop = () => { cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); setListening(false); stopRef.current = () => {}; };
      stopRef.current = stop;
      setListening(true);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / data.length);
        loudFor = rms > 0.2 ? loudFor + 1 : 0;
        if (loudFor > 12) { blow(); return; }
        raf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setMicError("The microphone isn't available. Use the button instead.");
    }
  };

  return (
    <Section label="Birthday cake">
      <Effect effect="confetti" burst={burst} />
      <svg viewBox="0 0 200 170" className="mx-auto h-48 w-auto" role="img"
        aria-label={`A cake with ${c.candles} candle${c.candles === 1 ? "" : "s"}${lit ? ", lit" : ", blown out"}`}>
        <ellipse cx="100" cy="158" rx="88" ry="9" fill="#000" opacity="0.08" />
        <rect x="22" y="92" width="156" height="62" rx="10" fill={side} />
        <rect x="22" y="86" width="156" height="22" rx="10" fill={top} />
        <path d="M22 104 q13 14 26 0 t26 0 t26 0 t26 0 t26 0 t26 0" fill="none" stroke="#fff" strokeWidth="5" opacity="0.8" />
        {Array.from({ length: c.candles }, (_, i) => {
          const x = 22 + (156 / (c.candles + 1)) * (i + 1);
          return (
            <g key={i}>
              <rect x={x - 3} y="56" width="6" height="32" rx="2" fill={i % 2 ? "#FFD6A5" : "#F2B8C6"} />
              {lit ? <path className="moment-flame" d={`M${x} 36 q7 10 0 18 q-7 -8 0 -18z`} fill="#FFB703" /> :
                <path d={`M${x} 52 q4 -8 -1 -16`} stroke="#999" strokeWidth="1.5" fill="none" opacity="0.6" />}
            </g>
          );
        })}
      </svg>
      <p className="mt-4 font-display text-2xl" aria-live="polite">{lit ? c.message || "Make a wish" : "Wish made!"}</p>
      {lit && (
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" className="moment-btn" onClick={blow}>Blow out the candles</button>
          {c.allow_microphone && typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function" && (
            listening ? <button type="button" className="moment-btn-outline" onClick={() => stopRef.current()}>Stop listening</button>
              : <button type="button" className="moment-btn-outline" onClick={listen}>Blow into the microphone</button>
          )}
        </div>
      )}
      {listening && <p className="mt-3 text-sm" style={{ color: "var(--m-muted)" }}>Listening… blow gently. Nothing is recorded.</p>}
      {micError && <p className="mt-3 text-sm" role="alert">{micError}</p>}
    </Section>
  );
}

const WRAP = { crimson: ["#A4133C", "#FFD6A5"], rose: ["#F2B8C6", "#A4133C"], gold: ["#C9A227", "#FFF5F7"], pearl: ["#F5EFE6", "#C9184A"] } as const;

function Gift({ c, media, onEvent }: { c: GiftComponent; media: Record<string, MediaRef>; onEvent?: RendererProps["onEvent"] }) {
  const [open, setOpen] = useState(false);
  const { burst, fire } = useEffectBurst();
  const [paper, ribbon] = WRAP[c.wrap];
  const unwrap = () => { setOpen(true); fire(); onEvent?.("gift_opened"); };
  return (
    <Section label="A gift">
      <Effect effect="sparkles" burst={burst} />
      {!open ? (
        <>
          <svg viewBox="0 0 160 150" className="mx-auto h-44 w-auto" role="img" aria-label="A wrapped gift">
            {c.style === "envelope" ? (
              <g><rect x="15" y="40" width="130" height="90" rx="8" fill={paper} /><path d="M15 44 L80 95 L145 44" fill="none" stroke={ribbon} strokeWidth="5" /></g>
            ) : (
              <g>
                <rect x="25" y="62" width="110" height="80" rx="6" fill={paper} />
                <rect x="73" y="62" width="14" height="80" fill={ribbon} />
                <g><rect x="18" y="46" width="124" height="22" rx="5" fill={paper} /><rect x="73" y="46" width="14" height="22" fill={ribbon} />
                  <path d="M80 46 C60 20 40 36 80 46 C120 36 100 20 80 46z" fill={ribbon} /></g>
              </g>
            )}
          </svg>
          <button type="button" className="moment-btn mt-5" onClick={unwrap}>Unwrap your gift</button>
        </>
      ) : (
        <div className="moment-pop space-y-4" aria-live="polite">
          <Heading>{c.reveal_title || "For you"}</Heading>
          <Text>{c.reveal_text}</Text>
          {c.photo && <Photo refId={c.photo.asset_id} media={media} alt={c.photo.alt || c.photo.caption || "Gift photo"} className="mx-auto max-h-80 w-auto" />}
        </div>
      )}
    </Section>
  );
}

function Timeline({ c, media }: { c: TimelineComponent; media: Record<string, MediaRef> }) {
  return (
    <Section label={c.title || "Timeline"}>
      <Heading>{c.title}</Heading>
      <ol className="mt-6 space-y-6 text-left">
        {c.items.map((it, i) => (
          <li key={i} className="relative border-l-2 pl-6" style={{ borderColor: "var(--m-accent)" }}>
            <span aria-hidden="true" className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full" style={{ background: "var(--m-accent)" }} />
            {it.date_label && <p className="text-sm font-medium" style={{ color: "var(--m-muted)" }}>{it.date_label}</p>}
            <h3 className="text-lg font-semibold">{it.title}</h3>
            <Text>{it.text}</Text>
            {it.photo && <Photo refId={it.photo.asset_id} media={media} alt={it.photo.alt || it.photo.caption || it.title} className="mt-3 max-h-72 w-full" />}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Gallery({ c, media }: { c: GalleryComponent; media: Record<string, MediaRef> }) {
  const [i, setI] = useState(0);
  const photos = c.photos;
  if (!photos.length) return null;
  if (c.layout === "slideshow") {
    const p = photos[i % photos.length];
    return (
      <Section label={c.title || "Slideshow"}>
        <Heading>{c.title}</Heading>
        <figure className="mt-5">
          <Photo refId={p.asset_id} media={media} alt={p.alt || p.caption || `Photo ${i + 1}`} className="mx-auto max-h-[28rem] w-auto" />
          {p.caption && <figcaption className="mt-2">{p.caption}</figcaption>}
        </figure>
        <div className="mt-4 flex items-center justify-center gap-4">
          <button type="button" className="moment-btn-outline" onClick={() => setI((i - 1 + photos.length) % photos.length)} aria-label="Previous photo">‹</button>
          <span aria-live="polite">{(i % photos.length) + 1} of {photos.length}</span>
          <button type="button" className="moment-btn-outline" onClick={() => setI((i + 1) % photos.length)} aria-label="Next photo">›</button>
        </div>
      </Section>
    );
  }
  return (
    <Section label={c.title || "Photos"}>
      <Heading>{c.title}</Heading>
      <ul className={`mt-5 grid gap-4 ${photos.length > 1 ? "grid-cols-2 sm:grid-cols-3" : ""}`}>
        {photos.map((p, k) => (
          <li key={k} className={c.layout === "scrapbook" ? "rounded-sm bg-white p-2 pb-3 shadow-md" : ""}
            style={c.layout === "scrapbook" ? { transform: `rotate(${((k % 3) - 1) * 2}deg)` } : undefined}>
            <Photo refId={p.asset_id} media={media} alt={p.alt || p.caption || `Photo ${k + 1}`} className="aspect-square w-full" />
            {p.caption && <p className={`mt-2 text-sm ${c.layout === "scrapbook" ? "text-charcoal" : ""}`}>{p.caption}</p>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Countdown({ c }: { c: CountdownComponent }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const target = c.target ? new Date(c.target).getTime() : null;
  const left = target ? Math.max(0, target - now) : null;
  const parts = left !== null ? [
    [Math.floor(left / 86_400_000), "days"], [Math.floor(left / 3_600_000) % 24, "hours"],
    [Math.floor(left / 60_000) % 60, "minutes"], [Math.floor(left / 1000) % 60, "seconds"],
  ] as const : null;
  return (
    <Section label={c.title || "Countdown"}>
      <Heading>{c.title}</Heading>
      {left === null ? <p className="mt-4 opacity-70">No date set yet.</p> : left === 0 ? (
        <p className="mt-5 font-display text-3xl" role="status">{c.done_text}</p>
      ) : (
        <>
          <div className="mt-6 flex justify-center gap-3" aria-hidden="true">
            {parts!.map(([v, label]) => (
              <div key={label} className="min-w-16 rounded-xl px-3 py-3" style={{ background: "var(--m-line)" }}>
                <p className="font-display text-3xl tabular-nums">{v}</p><p className="text-xs uppercase tracking-wide">{label}</p>
              </div>
            ))}
          </div>
          <p className="sr-only">{`${parts![0][0]} days and ${parts![1][0]} hours to go, until ${new Date(target!).toLocaleString()}`}</p>
          <p className="mt-3 text-sm" style={{ color: "var(--m-muted)" }}>{new Date(target!).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}</p>
        </>
      )}
    </Section>
  );
}

function Quiz({ c, onEvent }: { c: QuizComponent; onEvent?: RendererProps["onEvent"] }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const done = c.questions.length > 0 && Object.keys(answers).length === c.questions.length;
  const score = c.questions.filter((q, i) => answers[i] === q.answer).length;
  useEffect(() => { if (done) onEvent?.("quiz_completed"); }, [done, onEvent]);
  return (
    <Section label={c.title || "Quiz"}>
      <Heading>{c.title || "Quiz"}</Heading>
      <ol className="mt-6 space-y-6 text-left">
        {c.questions.map((q, i) => {
          const picked = answers[i];
          return (
            <li key={i}>
              <fieldset>
                <legend className="font-medium">{i + 1}. {q.question}</legend>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {q.options.map((o, k) => {
                    const state = picked === undefined ? "" : k === q.answer ? "✓ " : k === picked ? "✗ " : "";
                    return (
                      <button key={k} type="button" disabled={picked !== undefined} onClick={() => setAnswers({ ...answers, [i]: k })}
                        className="rounded-lg border px-4 py-2.5 text-left disabled:cursor-default"
                        style={{ borderColor: picked !== undefined && k === q.answer ? "var(--m-accent)" : "var(--m-line)",
                          fontWeight: picked !== undefined && k === q.answer ? 600 : 400 }}
                        aria-pressed={picked === k}>
                        {state}{o}
                      </button>
                    );
                  })}
                </div>
                {picked !== undefined && (
                  <p className="mt-2 text-sm" role="status">
                    {picked === q.answer ? "Correct!" : `Not quite — it's “${q.options[q.answer]}”.`} {q.explanation}
                  </p>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>
      {done && <p className="mt-6 font-display text-2xl" role="status">You got {score} of {c.questions.length}!</p>}
    </Section>
  );
}

const norm = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").trim().toLowerCase().replace(/\s+/g, " ");

function TreasureHunt({ c, onEvent }: { c: TreasureHuntComponent; onEvent?: RendererProps["onEvent"] }) {
  const [step, setStep] = useState(0);
  const [guess, setGuess] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const finished = step >= c.steps.length;
  const s = c.steps[step];
  const check = (e: React.FormEvent) => {
    e.preventDefault();
    if (!s) return;
    if (norm(guess) === norm(s.answer)) {
      setStep(step + 1); setGuess(""); setHint(false); setMsg("That's it!");
      if (step + 1 >= c.steps.length) onEvent?.("hunt_completed");
    } else setMsg("Not quite. Try again.");
  };
  return (
    <Section label={c.title || "Treasure hunt"}>
      <Heading>{c.title || "Treasure hunt"}</Heading>
      {!finished ? (
        <form onSubmit={check} className="mx-auto mt-5 max-w-md space-y-3 text-left">
          <p className="text-sm" style={{ color: "var(--m-muted)" }}>Clue {step + 1} of {c.steps.length}</p>
          <p className="text-lg">{s.clue}</p>
          <label className="block text-sm font-medium" htmlFor={`hunt-${c.id}`}>Your answer</label>
          <input id={`hunt-${c.id}`} className="moment-input" value={guess} onChange={(e) => setGuess(e.target.value)} autoComplete="off" />
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="moment-btn" disabled={!guess.trim()}>Check</button>
            {s.hint && !hint && <button type="button" className="moment-btn-outline" onClick={() => setHint(true)}>Show a hint</button>}
          </div>
          {hint && <p className="text-sm">Hint: {s.hint}</p>}
          {msg && <p role="status" className="text-sm">{msg}</p>}
        </form>
      ) : (
        <p className="moment-pop mt-5 whitespace-pre-line font-display text-2xl" role="status">{c.final_text || "You found it!"}</p>
      )}
    </Section>
  );
}

function Hidden({ c }: { c: HiddenMessagesComponent }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  return (
    <Section label={c.title || "Hidden messages"}>
      <Heading>{c.title}</Heading>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {c.items.map((it, i) => {
          const shown = open.has(i);
          return (
            <li key={i}>
              <button type="button" aria-expanded={shown} onClick={() => setOpen(new Set(open).add(i))}
                className="w-full rounded-xl border px-4 py-4 text-left" style={{ borderColor: "var(--m-line)" }}>
                <span className="font-medium">{it.label}</span>
                {shown ? <span className="moment-pop mt-2 block whitespace-pre-line">{it.message}</span>
                  : <span className="mt-1 block text-sm" style={{ color: "var(--m-muted)" }}>Tap to reveal</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Wall({ c, wall, mode, onContribute }: { c: MessageWallComponent; wall: WallMessage[]; mode: RenderMode;
  onContribute?: RendererProps["onContribute"] }) {
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = wall.filter((w) => w.component_id === c.id);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onContribute) return;
    setBusy(true);
    try {
      setStatus(await onContribute({ component_id: c.id, name, message, website }));
      setMessage("");
    } catch (err) {
      setStatus((err as Error).message || "Couldn't send. Try again.");
    } finally { setBusy(false); }
  };
  return (
    <Section label={c.title || "Message wall"}>
      <Heading>{c.title}</Heading>
      {c.prompt && <p className="mt-2" style={{ color: "var(--m-muted)" }}>{c.prompt}</p>}
      {mine.length > 0 && (
        <ul className="mt-6 grid gap-3 text-left sm:grid-cols-2">
          {mine.map((w) => (
            <li key={w.id} className="rounded-xl px-4 py-3" style={{ background: "var(--m-line)" }}>
              <p className="whitespace-pre-line">{w.message}</p>
              <p className="mt-2 text-sm font-medium">— {w.name}</p>
            </li>
          ))}
        </ul>
      )}
      {mode === "public" ? (
        <form onSubmit={send} className="mx-auto mt-6 max-w-md space-y-3 text-left">
          <div><label htmlFor={`wn-${c.id}`} className="mb-1 block text-sm font-medium">Your name</label>
            <input id={`wn-${c.id}`} className="moment-input" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></div>
          <div><label htmlFor={`wm-${c.id}`} className="mb-1 block text-sm font-medium">Message</label>
            <textarea id={`wm-${c.id}`} className="moment-input" rows={3} value={message} maxLength={500} required onChange={(e) => setMessage(e.target.value)} /></div>
          <div className="hidden" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
          <button type="submit" className="moment-btn" disabled={busy || !name.trim() || !message.trim()}>{busy ? "Sending…" : "Leave a message"}</button>
          <p className="text-xs" style={{ color: "var(--m-muted)" }}>Messages appear after the page&apos;s creator approves them.</p>
          {status && <p role="status" className="text-sm">{status}</p>}
        </form>
      ) : <p className="mt-6 text-sm" style={{ color: "var(--m-muted)" }}>Visitors can leave messages on the published page. They appear after you approve them.</p>}
    </Section>
  );
}

function TogetherWall({ title, prompt, items, mode }: { title: string; prompt: string; items: WallMessage[]; mode: RenderMode }) {
  return (
    <Section label={title || "From all of us"}>
      <Heading>{title || "From all of us"}</Heading>
      {items.length === 0 ? (
        <p className="mt-4" style={{ color: "var(--m-muted)" }}>
          {mode === "public" ? "Nothing here yet." : `${prompt ? `“${prompt}” — ` : ""}people you invite add here; you approve each one.`}
        </p>
      ) : (
        <ul className="mt-6 grid gap-4 text-left sm:grid-cols-2">
          {items.map((w) => (
            <li key={w.id} className="overflow-hidden rounded-xl" style={{ background: "var(--m-line)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {w.photo_url && <img src={w.photo_url} alt={`Photo from ${w.name}`} className="aspect-square w-full object-cover" loading="lazy" />}
              <div className="px-4 py-3">
                {w.message && <p className="whitespace-pre-line">{w.message}</p>}
                <p className="mt-2 text-sm font-medium">— {w.name}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function formatLocal(local: string, tz: string) {
  const [d, t] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  const date = new Date(Date.UTC(y, m - 1, day, hh, mm));
  const text = date.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short", timeZone: "UTC" });
  return `${text} (${tz.replace(/_/g, " ")} time)`;
}

function icsFor(c: InvitationComponent) {
  const stamp = c.starts_at!.replace(/[-:]/g, "") + "00";
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LLUVIA//Moments//EN", "BEGIN:VEVENT",
    `UID:${c.id}-${stamp}@lluvia`, `DTSTART;TZID=${c.timezone}:${stamp}`, `SUMMARY:${esc(c.title || "Invitation")}`,
    c.venue ? `LOCATION:${esc(c.venue)}` : "", c.details ? `DESCRIPTION:${esc(c.details)}` : "",
    "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
}

function Invitation({ c }: { c: InvitationComponent }) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([icsFor(c)], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url; a.download = "invitation.ics"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Section label={c.title || "Invitation"}>
      <p className="text-sm uppercase tracking-[0.2em]" style={{ color: "var(--m-muted)" }}>You&apos;re invited</p>
      <Heading>{c.title}</Heading>
      <dl className="mx-auto mt-5 max-w-md space-y-3 text-left">
        {c.starts_at && <div><dt className="text-sm font-medium" style={{ color: "var(--m-muted)" }}>When</dt><dd>{formatLocal(c.starts_at, c.timezone)}</dd></div>}
        {c.venue && <div><dt className="text-sm font-medium" style={{ color: "var(--m-muted)" }}>Where</dt><dd className="whitespace-pre-line">{c.venue}</dd></div>}
        {c.dress_code && <div><dt className="text-sm font-medium" style={{ color: "var(--m-muted)" }}>Dress code</dt><dd>{c.dress_code}</dd></div>}
      </dl>
      <Text className="mt-4">{c.details}</Text>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        {c.starts_at && <button type="button" className="moment-btn-outline" onClick={download}>Add to calendar</button>}
        {c.map_url && <a className="moment-btn-outline" href={c.map_url} target="_blank" rel="noopener noreferrer nofollow">Open map<span className="sr-only"> (opens a new tab)</span></a>}
      </div>
    </Section>
  );
}

function Rsvp({ c, mode, onContribute }: { c: RsvpComponent; mode: RenderMode; onContribute?: RendererProps["onContribute"] }) {
  const [name, setName] = useState("");
  const [answer, setAnswer] = useState<"yes" | "no" | "maybe" | "">("");
  const [guests, setGuests] = useState(0);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closed = c.deadline ? new Date(`${c.deadline}T23:59:59`) < new Date() : false;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onContribute || !answer) return;
    setBusy(true);
    try {
      setStatus(await onContribute({ component_id: c.id, name, rsvp_response: answer, guests: c.ask_guests ? guests : undefined, message: note }));
    } catch (err) { setStatus((err as Error).message || "Couldn't send. Try again."); } finally { setBusy(false); }
  };
  return (
    <Section label={c.title || "RSVP"}>
      <Heading>{c.title}</Heading>
      <Text className="mt-2">{c.question}</Text>
      {c.deadline && <p className="mt-1 text-sm" style={{ color: "var(--m-muted)" }}>Please reply by {new Date(`${c.deadline}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" })}</p>}
      {mode !== "public" ? <p className="mt-5 text-sm" style={{ color: "var(--m-muted)" }}>Guests can reply on the published page. Only you see the replies.</p>
        : closed ? <p className="mt-5" role="status">Replies have closed.</p> : status ? <p className="mt-5" role="status">{status}</p> : (
        <form onSubmit={send} className="mx-auto mt-5 max-w-md space-y-4 text-left">
          <div><label htmlFor={`rn-${c.id}`} className="mb-1 block text-sm font-medium">Your name</label>
            <input id={`rn-${c.id}`} className="moment-input" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Will you come?</legend>
            <div className="flex flex-wrap gap-3">
              {(["yes", "maybe", "no"] as const).map((v) => (
                <label key={v} className="flex items-center gap-2 rounded-full border px-4 py-2" style={{ borderColor: "var(--m-line)" }}>
                  <input type="radio" name={`rsvp-${c.id}`} value={v} checked={answer === v} onChange={() => setAnswer(v)} />
                  {v === "yes" ? "Yes" : v === "no" ? "Can't make it" : "Maybe"}
                </label>
              ))}
            </div>
          </fieldset>
          {c.ask_guests && answer !== "no" && (
            <div><label htmlFor={`rg-${c.id}`} className="mb-1 block text-sm font-medium">Guests coming with you (up to {c.max_guests})</label>
              <input id={`rg-${c.id}`} type="number" min={0} max={c.max_guests} className="moment-input" value={guests}
                onChange={(e) => setGuests(Math.max(0, Math.min(c.max_guests, Number(e.target.value) || 0)))} /></div>
          )}
          <div><label htmlFor={`rm-${c.id}`} className="mb-1 block text-sm font-medium">Note (optional)</label>
            <textarea id={`rm-${c.id}`} className="moment-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <button type="submit" className="moment-btn" disabled={busy || !name.trim() || !answer}>{busy ? "Sending…" : "Send reply"}</button>
          <p className="text-xs" style={{ color: "var(--m-muted)" }}>Your reply goes only to the person who invited you.</p>
        </form>
      )}
    </Section>
  );
}

function Celebration({ text, effect, title, big, onShow }: { text: string; effect: MomentEffect; title?: string; big?: boolean;
  onShow?: () => void }) {
  const { burst, fire } = useEffectBurst();
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !shown.current) { shown.current = true; fire(); onShow?.(); }
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [fire, onShow]);
  return (
    <div ref={ref}>
      <Section label={title || "Celebration"}>
        <Effect effect={effect} burst={burst} />
        {title && <h2 className={`font-display leading-tight ${big ? "text-4xl sm:text-5xl" : "text-3xl"}`}>{title}</h2>}
        <Text className={title ? "mt-4 text-lg" : "font-display text-2xl"}>{text}</Text>
        <button type="button" className="moment-btn-outline mt-6" onClick={fire}>Celebrate again</button>
      </Section>
    </div>
  );
}

function Audio({ title, clipId, media }: { title: string; clipId: string | null; media: Record<string, MediaRef> }) {
  const m = clipId ? media[clipId] : undefined;
  return (
    <Section label={title || "Audio"}>
      <Heading>{title}</Heading>
      {m ? <audio controls preload="none" src={m.url} className="mx-auto mt-5 w-full max-w-md">Your browser can&apos;t play this recording.</audio>
        : <p className="mt-4 opacity-70">This recording isn&apos;t available.</p>}
    </Section>
  );
}

function Block({ c, p }: { c: MomentComponent; p: RendererProps }) {
  const media = p.media;
  switch (c.type) {
    case "welcome":
      return null; // rendered by the page gate
    case "greeting":
      return <Section label="Greeting"><Text className="font-display text-2xl leading-snug">{c.text}</Text>{c.signature && <p className="mt-4">— {c.signature}</p>}</Section>;
    case "cake": return <Cake c={c} onEvent={p.onEvent} />;
    case "gift": return <Gift c={c} media={media} onEvent={p.onEvent} />;
    case "timeline": return <Timeline c={c} media={media} />;
    case "gallery": return <Gallery c={c} media={media} />;
    case "countdown": return <Countdown c={c} />;
    case "letter":
      return (
        <Section label={c.title || "Letter"}>
          <div className="mx-auto max-w-xl text-left">
            {c.title && <h2 className="font-display text-2xl">{c.title}</h2>}
            <Text className="mt-4 text-lg">{c.text}</Text>
            {c.signature && <p className="mt-6 font-display text-xl">{c.signature}</p>}
          </div>
        </Section>
      );
    case "audio": return <Audio title={c.title} clipId={c.clip_id} media={media} />;
    case "celebration": return <Celebration text={c.text} effect={c.effect} />;
    case "quiz": return <Quiz c={c} onEvent={p.onEvent} />;
    case "treasure_hunt": return <TreasureHunt c={c} onEvent={p.onEvent} />;
    case "hidden_messages": return <Hidden c={c} />;
    case "message_wall": return <Wall c={c} wall={(p.wall ?? []).filter((w) => w.kind !== "together")} mode={p.mode} onContribute={p.onContribute} />;
    case "together": return <TogetherWall title={c.title} prompt={c.prompt} items={(p.wall ?? []).filter((w) => w.kind === "together")} mode={p.mode} />;
    case "invitation": return <Invitation c={c} />;
    case "rsvp": return <Rsvp c={c} mode={p.mode} onContribute={p.onContribute} />;
    case "finale": return <Celebration title={c.title} text={c.text} effect={c.effect} big onShow={() => p.onEvent?.("finale")} />;
  }
}

export function MomentRenderer(p: RendererProps) {
  const visible = p.doc.components.filter((c) => !c.hidden);
  const welcome = visible[0]?.type === "welcome" ? visible[0] : null;
  const [opened, setOpened] = useState(!welcome || Boolean(p.embedded));
  const rest = visible.filter((c) => c.type !== "welcome");
  const firstRef = useRef<HTMLDivElement>(null);
  const open = () => { setOpened(true); setTimeout(() => firstRef.current?.focus(), 50); };

  return (
    <div className={`moment-${p.theme} moment-page ${p.embedded ? "min-h-full" : "min-h-screen"} px-4 py-10 sm:py-14`}>
      <div className="mx-auto flex max-w-3xl flex-col gap-8">
        {welcome && (
          <header className="mx-auto max-w-2xl py-10 text-center">
            <h1 className="font-display text-4xl leading-tight sm:text-5xl">{welcome.title || "A surprise for you"}</h1>
            {welcome.subtitle && <p className="mt-4 text-lg" style={{ color: "var(--m-muted)" }}>{welcome.subtitle}</p>}
            {!opened && <button type="button" className="moment-btn mt-8" onClick={open}>{welcome.button_label || "Open"}</button>}
          </header>
        )}
        {opened && (
          <div ref={firstRef} tabIndex={-1} className="flex flex-col gap-8 outline-none">
            {!welcome && rest.length === 0 && <p className="text-center opacity-70">This page is empty.</p>}
            {rest.map((c) => <Block key={c.id} c={c} p={p} />)}
          </div>
        )}
      </div>
    </div>
  );
}
