"use client";

/**
 * Card studio (spec §22.1). The saved card is the shared CardDoc JSON; Fabric.js only draws it and turns
 * pointer edits back into document changes. Everything on the canvas can also be done from the panels with
 * a keyboard (select in Layers, then edit position, size and style in Properties).
 */
import type * as Fabric from "fabric";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CardBackground, CardDoc, CardElement, CardShapeElement, CardSticker } from "@lluvia/contracts";
import { CARD_GRADIENTS, CARD_LIMITS, CARD_STICKERS } from "@lluvia/contracts";
import { Icons } from "@/components/icons";
import {
  CARD_SIZES, GRADIENT_LABELS, SWATCHES, elementLabel, gradientOf, isGradientPaint, newElementId, paintStops, pathSvg,
  shapeElement, shapePath, stickerElement, stickerPath, svgDataUrl, textElement,
} from "@/lib/cardDoc";

type FabricModule = typeof Fabric;
type Obj = Fabric.FabricObject & { lluviaId?: string; baseScaleX?: number; baseScaleY?: number };

const HISTORY_LIMIT = 100;
const FONT_VARS: Record<string, string> = { playfair: "--font-playfair", inter: "--font-inter" };

function fontFamily(font: string) {
  if (typeof document === "undefined") return "serif";
  const v = getComputedStyle(document.documentElement).getPropertyValue(FONT_VARS[font] ?? "").trim();
  return v || (font === "inter" ? "Inter, system-ui, sans-serif" : "'Playfair Display', Georgia, serif");
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();
function loadImg(F: FabricModule, url: string) {
  let p = imageCache.get(url);
  if (!p) {
    p = F.util.loadImage(url, url.startsWith("data:") ? {} : { crossOrigin: "anonymous" });
    p.catch(() => imageCache.delete(url));
    imageCache.set(url, p);
  }
  return p;
}

function fillFor(F: FabricModule, paint: string | null | undefined): string | Fabric.Gradient<"linear"> {
  if (!paint) return "transparent";
  if (!isGradientPaint(paint)) return paint;
  return new F.Gradient({ type: "linear", gradientUnits: "percentage", coords: { x1: 0, y1: 0, x2: 1, y2: 1 },
    colorStops: paintStops(paint).map((s) => ({ offset: s.offset, color: s.color })) });
}

function artUrl(el: CardElement): string | null {
  if (el.type === "sticker") return svgDataUrl(pathSvg(stickerPath(el.sticker), el.fill ?? "#C9184A"));
  if (el.type === "shape" && (el.shape === "heart" || el.shape === "star")) {
    const sw = el.stroke ? (el.stroke_width ?? 0) * 100 / Math.max(1, el.width) : 0;
    return svgDataUrl(pathSvg(shapePath(el.shape), el.fill ?? "transparent", { stroke: el.stroke, strokeWidth: sw }));
  }
  return null;
}

/** Builds the Fabric object for one element. Images must already be loaded into the cache. */
async function buildObject(F: FabricModule, el: CardElement, assets: Record<string, string>): Promise<Obj | null> {
  const common = {
    left: el.x + el.width / 2, top: el.y + el.height / 2, originX: "center" as const, originY: "center" as const,
    angle: el.rotation ?? 0, opacity: el.opacity ?? 1, selectable: !el.locked, evented: true,
    lockMovementX: el.locked, lockMovementY: el.locked, lockScalingX: el.locked, lockScalingY: el.locked,
    lockRotation: el.locked, hasControls: !el.locked, objectCaching: false,
  };
  let obj: Obj | null = null;
  if (el.type === "text") {
    const size = el.size ?? 64;
    obj = new F.Textbox(el.text, {
      ...common, width: el.width, fontSize: size, fontFamily: fontFamily(el.font ?? "playfair"),
      fontWeight: el.weight ?? 400, fontStyle: el.italic ? "italic" : "normal", textAlign: el.align ?? "center",
      fill: fillFor(F, el.fill ?? "#590D22"), lineHeight: el.line_height ?? 1.2,
      charSpacing: ((el.letter_spacing ?? 0) / size) * 1000, editable: !el.locked, splitByGrapheme: false,
    }) as Obj;
    obj.setControlsVisibility({ mt: false, mb: false });
  } else if (el.type === "image") {
    const url = assets[el.asset_id];
    if (!url) return null;
    const img = await loadImg(F, url);
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    let cropX = 0, cropY = 0, cw = iw, ch = ih, sx: number, sy: number;
    if ((el.fit ?? "cover") === "cover") {
      const target = el.width / el.height;
      if (iw / ih > target) { cw = ih * target; cropX = (iw - cw) / 2; } else { ch = iw / target; cropY = (ih - ch) / 2; }
      sx = el.width / cw; sy = el.height / ch;
    } else {
      const s = Math.min(el.width / iw, el.height / ih);
      sx = s; sy = s;
    }
    obj = new F.FabricImage(img, { ...common, cropX, cropY, width: cw, height: ch, scaleX: sx, scaleY: sy }) as Obj;
    if (el.radius) {
      obj.clipPath = new F.Rect({ width: cw, height: ch, rx: el.radius / sx, ry: el.radius / sy, originX: "center", originY: "center" });
    }
  } else if (el.type === "shape" && (el.shape === "rect" || el.shape === "line" || el.shape === "ellipse")) {
    const sw = el.stroke ? el.stroke_width ?? 0 : 0;
    const w = Math.max(1, el.width - sw), h = Math.max(1, el.height - sw);
    const style = { ...common, fill: fillFor(F, el.fill), stroke: el.stroke ?? undefined, strokeWidth: sw, strokeUniform: true };
    obj = (el.shape === "ellipse"
      ? new F.Ellipse({ ...style, rx: w / 2, ry: h / 2 })
      : new F.Rect({ ...style, width: w, height: h, rx: el.radius ?? 0, ry: el.radius ?? 0 })) as Obj;
  } else {
    const url = artUrl(el);
    if (!url) return null;
    const img = await loadImg(F, url);
    const iw = img.naturalWidth || 400, ih = img.naturalHeight || 400;
    obj = new F.FabricImage(img, { ...common, scaleX: el.width / iw, scaleY: el.height / ih }) as Obj;
  }
  obj.lluviaId = el.id;
  obj.baseScaleX = obj.scaleX;
  obj.baseScaleY = obj.scaleY;
  return obj;
}

/** Reads a Fabric object's geometry back into its element. */
function readBack(el: CardElement, obj: Obj): CardElement {
  const c = obj.getCenterPoint();
  const rx = (obj.scaleX ?? 1) / (obj.baseScaleX ?? 1), ry = (obj.scaleY ?? 1) / (obj.baseScaleY ?? 1);
  if (el.type === "text") {
    const tb = obj as unknown as Fabric.Textbox;
    const size = Math.min(400, Math.max(8, (el.size ?? 64) * ry));
    const width = Math.max(40, (tb.width ?? el.width) * rx);
    const height = (tb.height ?? el.height) * ry;
    return { ...el, text: (tb.text ?? el.text).slice(0, CARD_LIMITS.maxText), size: Math.round(size * 10) / 10, width, height,
      x: c.x - width / 2, y: c.y - height / 2, rotation: obj.angle ?? 0 };
  }
  const width = el.width * rx, height = el.height * ry;
  return { ...el, width, height, x: c.x - width / 2, y: c.y - height / 2, rotation: obj.angle ?? 0 };
}

function PaintPicker({ id, label, value, onChange, allowNone, allowGradient = true }: {
  id: string; label: string; value: string | null | undefined; onChange: (v: string | null) => void;
  allowNone?: boolean; allowGradient?: boolean;
}) {
  const solid = value && !isGradientPaint(value) ? value : "#C9184A";
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-deep-burgundy">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {allowNone && (
          <button type="button" aria-label="None" aria-pressed={!value} onClick={() => onChange(null)}
            className={`h-7 w-7 rounded-full border bg-[linear-gradient(135deg,#fff_45%,#C1121F_45%,#C1121F_55%,#fff_55%)] ${!value ? "ring-2 ring-metallic-crimson ring-offset-1" : "border-muted-rose/30"}`} />
        )}
        {SWATCHES.map((c) => (
          <button key={c} type="button" aria-label={c} aria-pressed={value?.toUpperCase() === c} onClick={() => onChange(c)}
            className={`h-7 w-7 rounded-full border border-muted-rose/30 ${value?.toUpperCase() === c ? "ring-2 ring-metallic-crimson ring-offset-1" : ""}`}
            style={{ background: c }} />
        ))}
        {allowGradient && CARD_GRADIENTS.map((g) => (
          <button key={g} type="button" aria-label={`${GRADIENT_LABELS[g]} gradient`} aria-pressed={value === `gradient:${g}`}
            onClick={() => onChange(`gradient:${g}`)}
            className={`h-7 w-7 rounded-full border border-muted-rose/30 ${value === `gradient:${g}` ? "ring-2 ring-metallic-crimson ring-offset-1" : ""}`}
            style={{ background: `linear-gradient(135deg, ${paintStops(`gradient:${g}`).map((s) => `${s.color} ${s.offset * 100}%`).join(", ")})` }} />
        ))}
        <label className="relative h-7 w-7 cursor-pointer overflow-hidden rounded-full border border-muted-rose/30" title="Custom colour">
          <span className="sr-only">Pick any {label.toLowerCase()}</span>
          <input id={id} type="color" value={solid.length === 7 ? solid : "#C9184A"} onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute -inset-2 h-12 w-12 cursor-pointer" />
        </label>
      </div>
    </fieldset>
  );
}

function NumberField({ id, label, value, onChange, min, max, step = 1 }: {
  id: string; label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number;
}) {
  const [draft, setDraft] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => setDraft(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    else setDraft(String(Math.round(value * 10) / 10));
  };
  return (
    <div>
      <label htmlFor={id} className="text-xs font-medium text-muted-rose">{label}</label>
      <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step} value={draft} className="input-sm mt-0.5 w-full"
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
    </div>
  );
}

export interface CardEditorHandle {
  exportImage: (format: "png" | "jpeg") => string | null;
}

export function CardEditor({ doc: initialDoc, assets: initialAssets, onChange, onUploadImage, exportRef }: {
  doc: CardDoc;
  assets: Record<string, string>;
  /** Called after every committed change with the new document. */
  onChange: (doc: CardDoc) => void;
  onUploadImage: (file: File) => Promise<{ id: string; url: string; width: number | null; height: number | null }>;
  exportRef: React.MutableRefObject<CardEditorHandle | null>;
}) {
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const F = useRef<FabricModule | null>(null);
  const canvas = useRef<Fabric.Canvas | null>(null);
  const docRef = useRef<CardDoc>(initialDoc);
  const assetsRef = useRef<Record<string, string>>(initialAssets);
  const past = useRef<CardDoc[]>([]);
  const future = useRef<CardDoc[]>([]);
  const renderToken = useRef(0);
  const rebuilding = useRef(false);
  const zoomRef = useRef(1);
  const [doc, setDocState] = useState<CardDoc>(initialDoc);
  const [selected, setSelected] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState(0);
  const [announce, setAnnounce] = useState("");
  const [panel, setPanel] = useState<"add" | "layers" | "background">("add");

  const select = useCallback((id: string | null) => { selectedRef.current = id; setSelected(id); }, []);
  // The parent's callback may change every render; the canvas must not be rebuilt because of it.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const emit = useCallback((d: CardDoc) => onChangeRef.current(d), []);

  const render = useCallback(async (d: CardDoc) => {
    const f = F.current, c = canvas.current;
    if (!f || !c) return;
    const token = ++renderToken.current;
    // Load every image first so the swap is instant (no flicker, no half-drawn card).
    const urls = new Set<string>();
    for (const el of d.elements) {
      if (el.hidden) continue;
      if (el.type === "image" && assetsRef.current[el.asset_id]) urls.add(assetsRef.current[el.asset_id]);
      const art = artUrl(el);
      if (art) urls.add(art);
    }
    const bgUrl = d.background.kind === "image" && d.background.asset_id ? assetsRef.current[d.background.asset_id] : null;
    if (bgUrl) urls.add(bgUrl);
    const failed: string[] = [];
    await Promise.all([...urls].map((u) => loadImg(f, u).catch(() => { failed.push(u); })));
    const objects: Obj[] = [];
    for (const el of d.elements) {
      if (el.hidden) continue;
      try {
        const o = await buildObject(f, el, assetsRef.current);
        if (o) objects.push(o);
      } catch { /* an image that failed to load is skipped */ }
    }
    let bgImage: Fabric.FabricImage | undefined;
    if (bgUrl && !failed.includes(bgUrl)) {
      const img = await loadImg(f, bgUrl);
      const s = Math.max(d.width / img.naturalWidth, d.height / img.naturalHeight);
      bgImage = new f.FabricImage(img, { originX: "center", originY: "center", left: d.width / 2, top: d.height / 2, scaleX: s, scaleY: s });
    }
    if (token !== renderToken.current) return;
    const want = selectedRef.current;
    rebuilding.current = true;
    c.renderOnAddRemove = false;
    c.discardActiveObject();
    c.remove(...c.getObjects());
    const bg = d.background;
    c.backgroundColor = bg.kind === "gradient" && bg.gradient
      ? new f.Gradient({ type: "linear", gradientUnits: "pixels", coords: { x1: 0, y1: 0, x2: d.width, y2: d.height },
          colorStops: paintStops(`gradient:${bg.gradient}`).map((s) => ({ offset: s.offset, color: s.color })) })
      : bg.color;
    c.backgroundImage = bgImage;
    c.add(...objects);
    const keep = want ? objects.find((o) => o.lluviaId === want) : undefined;
    if (keep) c.setActiveObject(keep);
    rebuilding.current = false;
    if (!keep && want && !d.elements.some((e) => e.id === want)) select(null);
    c.renderOnAddRemove = true;
    c.requestRenderAll();
    setLoadError(failed.length ? "Some images couldn't be loaded. Check your connection and reopen the card." : null);
  }, [select]);

  const fit = useCallback(() => {
    const c = canvas.current, wrap = wrapRef.current;
    if (!c || !wrap) return;
    const d = docRef.current;
    const availW = wrap.clientWidth - 2;
    const availH = Math.max(360, window.innerHeight - 220);
    const z = Math.min(1, availW / d.width, availH / d.height);
    zoomRef.current = z;
    c.setDimensions({ width: Math.round(d.width * z), height: Math.round(d.height * z) });
    c.setZoom(z);
    c.requestRenderAll();
  }, []);

  /** Applies a change: records history, redraws (unless the canvas already shows it) and reports it. */
  const commit = useCallback((next: CardDoc, opts: { redraw?: boolean; coalesce?: boolean } = {}) => {
    const prev = docRef.current;
    if (!opts.coalesce) {
      past.current.push(prev);
      if (past.current.length > HISTORY_LIMIT) past.current.shift();
      future.current = [];
    }
    docRef.current = next;
    setDocState(next);
    setHistoryTick((t) => t + 1);
    if (prev.width !== next.width || prev.height !== next.height) fit();
    if (opts.redraw !== false) void render(next);
    emit(next);
  }, [emit, fit, render]);

  const updateEl = useCallback((id: string, patch: Partial<CardElement>, opts?: { coalesce?: boolean }) => {
    const d = docRef.current;
    commit({ ...d, elements: d.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as CardElement) : e)) }, opts);
  }, [commit]);

  // Set up Fabric once.
  useEffect(() => {
    let disposed = false;
    (async () => {
      const f = await import("fabric");
      if (disposed || !canvasEl.current) return;
      F.current = f;
      const c = new f.Canvas(canvasEl.current, {
        preserveObjectStacking: true, selection: false, enableRetinaScaling: true, controlsAboveOverlay: true,
      });
      c.selectionColor = "rgba(201,24,74,0.08)";
      f.FabricObject.ownDefaults.borderColor = "#C9184A";
      f.FabricObject.ownDefaults.cornerColor = "#FFFFFF";
      f.FabricObject.ownDefaults.cornerStrokeColor = "#C9184A";
      f.FabricObject.ownDefaults.cornerStyle = "circle";
      f.FabricObject.ownDefaults.transparentCorners = false;
      f.FabricObject.ownDefaults.cornerSize = 14;
      f.FabricObject.ownDefaults.touchCornerSize = 28;
      canvas.current = c;

      const onSel = () => {
        if (rebuilding.current) return;
        const o = c.getActiveObject() as Obj | undefined;
        select(o?.lluviaId ?? null);
      };
      c.on("selection:created", onSel);
      c.on("selection:updated", onSel);
      c.on("selection:cleared", () => { if (!rebuilding.current) select(null); });
      c.on("object:modified", (e) => {
        const o = e.target as Obj | undefined;
        if (!o?.lluviaId) return;
        const d = docRef.current;
        const el = d.elements.find((x) => x.id === o.lluviaId);
        if (!el) return;
        commit({ ...d, elements: d.elements.map((x) => (x.id === el.id ? readBack(el, o) : x)) });
      });
      c.on("text:editing:exited", (e) => {
        const o = e.target as unknown as Obj;
        const d = docRef.current;
        const el = d.elements.find((x) => x.id === o.lluviaId);
        if (!el || el.type !== "text") return;
        const next = readBack(el, o);
        if ((next as typeof el).text !== el.text || next.height !== el.height) {
          commit({ ...d, elements: d.elements.map((x) => (x.id === el.id ? next : x)) });
        }
      });

      // Fonts load asynchronously; draw once they're ready so text is measured correctly.
      await document.fonts?.ready.catch(() => undefined);
      if (disposed) return;
      fit();
      await render(docRef.current);
      setReady(true);
    })().catch(() => setLoadError("The card editor couldn't start in this browser."));
    return () => {
      disposed = true;
      const c = canvas.current;
      canvas.current = null;
      void c?.dispose();
    };
  }, [commit, fit, render, select]);

  useEffect(() => {
    const ro = new ResizeObserver(() => fit());
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [fit]);

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(docRef.current);
    docRef.current = prev;
    setDocState(prev);
    setHistoryTick((t) => t + 1);
    fit();
    void render(prev);
    emit(prev);
    setAnnounce("Undone");
  }, [emit, fit, render]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(docRef.current);
    docRef.current = next;
    setDocState(next);
    setHistoryTick((t) => t + 1);
    fit();
    void render(next);
    emit(next);
    setAnnounce("Redone");
  }, [emit, fit, render]);

  const addElement = (el: CardElement) => {
    const d = docRef.current;
    if (d.elements.length >= CARD_LIMITS.maxElements) {
      setAnnounce(`A card can hold up to ${CARD_LIMITS.maxElements} items.`);
      return;
    }
    selectedRef.current = el.id;
    setSelected(el.id);
    commit({ ...d, elements: [...d.elements, el] });
    setAnnounce(`${elementLabel(el)} added`);
  };

  const removeSelected = useCallback(() => {
    const id = selectedRef.current;
    if (!id) return;
    const d = docRef.current;
    const el = d.elements.find((e) => e.id === id);
    select(null);
    commit({ ...d, elements: d.elements.filter((e) => e.id !== id) });
    if (el) setAnnounce(`${elementLabel(el)} deleted`);
  }, [commit, select]);

  const move = useCallback((id: string, dir: "up" | "down" | "top" | "bottom") => {
    const d = docRef.current;
    const i = d.elements.findIndex((e) => e.id === id);
    if (i < 0) return;
    const els = [...d.elements];
    const [el] = els.splice(i, 1);
    const j = dir === "up" ? Math.min(els.length, i + 1) : dir === "down" ? Math.max(0, i - 1) : dir === "top" ? els.length : 0;
    els.splice(j, 0, el);
    commit({ ...d, elements: els });
  }, [commit]);

  const duplicate = () => {
    const el = docRef.current.elements.find((e) => e.id === selectedRef.current);
    if (!el) return;
    addElement({ ...el, id: newElementId(el.type), x: el.x + 30, y: el.y + 30, locked: false } as CardElement);
  };

  const align = (where: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => {
    const d = docRef.current;
    const el = d.elements.find((e) => e.id === selectedRef.current);
    if (!el) return;
    const patch = where === "left" ? { x: 0 } : where === "hcenter" ? { x: (d.width - el.width) / 2 }
      : where === "right" ? { x: d.width - el.width } : where === "top" ? { y: 0 }
      : where === "vcenter" ? { y: (d.height - el.height) / 2 } : { y: d.height - el.height };
    updateEl(el.id, patch);
  };

  // Keyboard shortcuts on the canvas area (not while typing in a field or editing text on the card).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const active = canvas.current?.getActiveObject() as (Obj & { isEditing?: boolean }) | undefined;
      if (active?.isEditing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      const id = selectedRef.current;
      if (!id || !wrapRef.current?.closest("[data-card-studio]")?.contains(document.activeElement ?? null) && document.activeElement !== document.body) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSelected(); return; }
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      if (dx || dy) {
        e.preventDefault();
        const el = docRef.current.elements.find((x) => x.id === id);
        if (el && !el.locked) updateEl(id, { x: el.x + dx, y: el.y + dy });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [redo, removeSelected, undo, updateEl]);

  exportRef.current = {
    exportImage: (format) => {
      const c = canvas.current;
      if (!c) return null;
      c.discardActiveObject();
      c.requestRenderAll();
      try {
        return c.toDataURL({ format, quality: 0.92, multiplier: 1 / zoomRef.current, enableRetinaScaling: false });
      } catch {
        return null;
      }
    },
  };

  const upload = async (file: File, asBackground: boolean) => {
    setUploadError(null);
    setUploading(true);
    try {
      const a = await onUploadImage(file);
      assetsRef.current = { ...assetsRef.current, [a.id]: a.url };
      const d = docRef.current;
      if (asBackground) {
        commit({ ...d, background: { kind: "image", color: d.background.color, asset_id: a.id } });
      } else {
        const ratio = a.width && a.height ? a.width / a.height : 1;
        const w = d.width * 0.6, h = w / ratio;
        addElement({ id: newElementId("photo"), type: "image", asset_id: a.id, x: (d.width - w) / 2, y: (d.height - h) / 2,
          width: w, height: h, fit: "cover", radius: 0 });
      }
    } catch (err) {
      setUploadError((err as { message?: string }).message || "That image couldn't be added.");
    } finally {
      setUploading(false);
    }
  };

  const sel = useMemo(() => doc.elements.find((e) => e.id === selected) ?? null, [doc, selected]);
  void historyTick;

  const setBackground = (bg: CardBackground) => commit({ ...docRef.current, background: bg });

  return (
    <div data-card-studio className="grid gap-5 xl:grid-cols-[260px_minmax(0,1fr)_300px]">
      {/* Left: add / layers / background */}
      <div className="card order-2 p-4 xl:order-1">
        <div role="tablist" aria-label="Card tools" className="flex gap-1">
          {(["add", "layers", "background"] as const).map((p) => (
            <button key={p} type="button" role="tab" aria-selected={panel === p} aria-controls={`tools-${p}`} id={`tools-tab-${p}`}
              onClick={() => setPanel(p)}
              className={`flex-1 rounded-md px-2 py-1.5 text-sm capitalize ${panel === p ? "bg-soft-blush font-medium text-deep-burgundy" : "text-muted-rose hover:bg-white"}`}>
              {p}
            </button>
          ))}
        </div>
        <div id={`tools-${panel}`} role="tabpanel" aria-labelledby={`tools-tab-${panel}`} className="mt-4 space-y-5">
          {panel === "add" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn-secondary px-3 py-2 text-sm" onClick={() => addElement(textElement(docRef.current))}>
                  <Icons.text className="h-4 w-4" />Text
                </button>
                <label className={`btn-secondary cursor-pointer px-3 py-2 text-sm ${uploading ? "opacity-60" : ""}`}>
                  <Icons.image className="h-4 w-4" />{uploading ? "Adding…" : "Photo"}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="sr-only" disabled={uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f, false); }} />
                </label>
              </div>
              {uploadError && <p role="alert" className="text-sm text-[#A30E19]">{uploadError}</p>}
              <div>
                <p className="mb-2 text-sm font-medium text-deep-burgundy">Shapes</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {(["rect", "ellipse", "heart", "star", "line"] as CardShapeElement["shape"][]).map((s) => (
                    <button key={s} type="button" aria-label={`Add ${s === "rect" ? "rectangle" : s}`}
                      onClick={() => addElement(shapeElement(docRef.current, s))}
                      className="flex aspect-square items-center justify-center rounded-md border border-muted-rose/20 bg-white hover:border-metallic-crimson">
                      <svg viewBox="0 0 100 100" className="h-6 w-6" aria-hidden="true">
                        {s === "rect" && <rect x="12" y="12" width="76" height="76" rx="8" fill="#FFB3C6" />}
                        {s === "ellipse" && <ellipse cx="50" cy="50" rx="40" ry="40" fill="#FFB3C6" />}
                        {(s === "heart" || s === "star") && <path d={shapePath(s)} fill="#FFB3C6" />}
                        {s === "line" && <rect x="8" y="46" width="84" height="8" fill="#C9184A" />}
                      </svg>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium text-deep-burgundy">Stickers</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {CARD_STICKERS.map((s: CardSticker) => (
                    <button key={s} type="button" aria-label={`Add ${s} sticker`} onClick={() => addElement(stickerElement(docRef.current, s))}
                      className="flex aspect-square items-center justify-center rounded-md border border-muted-rose/20 bg-white hover:border-metallic-crimson">
                      <svg viewBox="0 0 100 100" className="h-7 w-7" aria-hidden="true"><path d={stickerPath(s)} fill="#C9184A" /></svg>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {panel === "layers" && (
            doc.elements.length === 0 ? <p className="text-sm text-muted-rose">Nothing on the card yet.</p> : (
              <ol className="space-y-1" aria-label="Layers, top first">
                {[...doc.elements].reverse().map((el) => (
                  <li key={el.id} className={`flex items-center gap-1 rounded-md px-1 ${selected === el.id ? "bg-soft-blush" : ""}`}>
                    <button type="button" className="min-w-0 flex-1 truncate py-1.5 pl-1 text-left text-sm" aria-pressed={selected === el.id}
                      onClick={() => {
                        select(el.id);
                        const o = canvas.current?.getObjects().find((x) => (x as Obj).lluviaId === el.id);
                        if (o) { canvas.current!.setActiveObject(o); canvas.current!.requestRenderAll(); }
                      }}>
                      <span className={el.hidden ? "text-muted-rose line-through" : ""}>{elementLabel(el)}</span>
                    </button>
                    <button type="button" className="rounded p-1 text-muted-rose hover:bg-white" aria-label={el.hidden ? `Show ${elementLabel(el)}` : `Hide ${elementLabel(el)}`}
                      aria-pressed={Boolean(el.hidden)} onClick={() => updateEl(el.id, { hidden: !el.hidden })}>
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
                        <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" />
                        {el.hidden && <path d="M4 4l16 16" />}
                      </svg>
                    </button>
                    <button type="button" className="rounded p-1 text-muted-rose hover:bg-white" aria-label={el.locked ? `Unlock ${elementLabel(el)}` : `Lock ${elementLabel(el)}`}
                      aria-pressed={Boolean(el.locked)} onClick={() => updateEl(el.id, { locked: !el.locked })}>
                      <Icons.lock className={`h-4 w-4 ${el.locked ? "text-metallic-crimson" : ""}`} />
                    </button>
                    <button type="button" className="rounded p-1 text-muted-rose hover:bg-white" aria-label={`Move ${elementLabel(el)} up`} onClick={() => move(el.id, "up")}>▲</button>
                    <button type="button" className="rounded p-1 text-muted-rose hover:bg-white" aria-label={`Move ${elementLabel(el)} down`} onClick={() => move(el.id, "down")}>▼</button>
                  </li>
                ))}
              </ol>
            )
          )}
          {panel === "background" && (
            <div className="space-y-4">
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-deep-burgundy">Size</legend>
                <div className="grid grid-cols-2 gap-1.5">
                  {CARD_SIZES.map((s) => (
                    <button key={s.id} type="button" aria-pressed={doc.width === s.width && doc.height === s.height}
                      onClick={() => commit({ ...docRef.current, width: s.width, height: s.height })}
                      className={`rounded-md border px-2 py-1.5 text-xs ${doc.width === s.width && doc.height === s.height ? "border-metallic-crimson bg-soft-blush text-deep-burgundy" : "border-muted-rose/20 bg-white"}`}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <PaintPicker id="bg-colour" label="Background" allowGradient
                value={doc.background.kind === "gradient" ? `gradient:${doc.background.gradient}` : doc.background.kind === "solid" ? doc.background.color : null}
                onChange={(v) => {
                  if (!v) return;
                  setBackground(isGradientPaint(v)
                    ? { kind: "gradient", color: doc.background.color, gradient: gradientOf(v) }
                    : { kind: "solid", color: v });
                }} />
              <div>
                <label className={`btn-secondary w-full cursor-pointer px-3 py-2 text-sm ${uploading ? "opacity-60" : ""}`}>
                  <Icons.image className="h-4 w-4" />{doc.background.kind === "image" ? "Change background photo" : "Use a photo"}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="sr-only" disabled={uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f, true); }} />
                </label>
                {doc.background.kind === "image" && (
                  <button type="button" className="btn-ghost mt-1 w-full" onClick={() => setBackground({ kind: "solid", color: doc.background.color })}>
                    Remove background photo
                  </button>
                )}
              </div>
              <p className="text-xs text-muted-rose">Photos are re-encoded on our servers, which removes location and camera details.</p>
            </div>
          )}
        </div>
      </div>

      {/* Centre: canvas */}
      <div className="order-1 xl:order-2">
        <div className="mb-3 flex flex-wrap items-center gap-1">
          <button type="button" className="btn-ghost px-3" onClick={undo} disabled={!past.current.length} aria-label="Undo (Ctrl+Z)"><Icons.undo className="h-4 w-4" />Undo</button>
          <button type="button" className="btn-ghost px-3" onClick={redo} disabled={!future.current.length} aria-label="Redo (Ctrl+Shift+Z)"><Icons.redo className="h-4 w-4" />Redo</button>
          <span className="ml-auto text-xs text-muted-rose">{doc.width} × {doc.height}px</span>
        </div>
        <div ref={wrapRef} className="relative flex min-h-[360px] items-start justify-center rounded-xl border border-muted-rose/15 bg-[repeating-conic-gradient(#f5eef1_0%_25%,#fff_0%_50%)] bg-[length:20px_20px] p-0">
          <canvas ref={canvasEl} role="img" aria-label={`Card preview with ${doc.elements.length} items. Use the Layers and Properties panels to edit with a keyboard.`} />
          {!ready && !loadError && <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-rose">Opening the card…</div>}
        </div>
        {loadError && <p role="alert" className="mt-2 text-sm text-[#A30E19]">{loadError}</p>}
        <p className="mt-2 text-xs text-muted-rose">Double-click text on the card to edit it. Arrow keys nudge the selected item (Shift for 10px); Delete removes it.</p>
        <p role="status" aria-live="polite" className="sr-only">{announce}</p>
      </div>

      {/* Right: properties */}
      <div className="card order-3 p-4">
        <h3 className="font-display text-lg text-deep-burgundy">{sel ? elementLabel(sel) : "Properties"}</h3>
        {!sel ? (
          <p className="mt-2 text-sm text-muted-rose">Select something on the card or in Layers to change it.</p>
        ) : (
          <div className="mt-3 space-y-4">
            {sel.type === "text" && (
              <>
                <div>
                  <label htmlFor="p-text" className="text-xs font-medium text-muted-rose">Text</label>
                  <textarea id="p-text" dir="auto" className="input-sm mt-0.5 min-h-[90px] w-full" maxLength={CARD_LIMITS.maxText} value={sel.text}
                    onChange={(e) => updateEl(sel.id, { text: e.target.value }, { coalesce: true })}
                    onFocus={() => commit(docRef.current, { redraw: false })} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="p-font" className="text-xs font-medium text-muted-rose">Font</label>
                    <select id="p-font" className="input-sm mt-0.5 w-full" value={sel.font ?? "playfair"} onChange={(e) => updateEl(sel.id, { font: e.target.value as "playfair" | "inter" })}>
                      <option value="playfair">Playfair (serif)</option>
                      <option value="inter">Inter (sans)</option>
                    </select>
                  </div>
                  <NumberField id="p-size" label="Size" value={sel.size ?? 64} min={8} max={400} onChange={(v) => updateEl(sel.id, { size: v })} />
                  <div>
                    <label htmlFor="p-weight" className="text-xs font-medium text-muted-rose">Weight</label>
                    <select id="p-weight" className="input-sm mt-0.5 w-full" value={sel.weight ?? 400} onChange={(e) => updateEl(sel.id, { weight: Number(e.target.value) as 400 })}>
                      <option value={400}>Regular</option><option value={500}>Medium</option><option value={600}>Semibold</option><option value={700}>Bold</option>
                    </select>
                  </div>
                  <NumberField id="p-lh" label="Line height" value={sel.line_height ?? 1.2} min={0.8} max={3} step={0.05} onChange={(v) => updateEl(sel.id, { line_height: v })} />
                </div>
                <div className="flex gap-1" role="group" aria-label="Alignment and style">
                  {(["left", "center", "right"] as const).map((a) => (
                    <button key={a} type="button" aria-pressed={(sel.align ?? "center") === a} onClick={() => updateEl(sel.id, { align: a })}
                      className={`flex-1 rounded-md border px-2 py-1 text-xs capitalize ${(sel.align ?? "center") === a ? "border-metallic-crimson bg-soft-blush" : "border-muted-rose/20"}`}>{a}</button>
                  ))}
                  <button type="button" aria-pressed={Boolean(sel.italic)} onClick={() => updateEl(sel.id, { italic: !sel.italic })}
                    className={`rounded-md border px-3 py-1 text-xs italic ${sel.italic ? "border-metallic-crimson bg-soft-blush" : "border-muted-rose/20"}`}>Italic</button>
                </div>
                <PaintPicker id="p-fill" label="Colour" value={sel.fill ?? "#590D22"} onChange={(v) => v && updateEl(sel.id, { fill: v })} />
              </>
            )}
            {sel.type === "shape" && (
              <>
                <PaintPicker id="p-fill" label="Fill" allowNone={sel.shape !== "line"} value={sel.fill} onChange={(v) => updateEl(sel.id, { fill: v })} />
                {sel.shape !== "line" && (
                  <>
                    <PaintPicker id="p-stroke" label="Outline" allowNone allowGradient={false} value={sel.stroke}
                      onChange={(v) => updateEl(sel.id, { stroke: v, stroke_width: v ? Math.max(sel.stroke_width ?? 0, 4) : 0 })} />
                    <div className="grid grid-cols-2 gap-2">
                      <NumberField id="p-sw" label="Outline width" value={sel.stroke_width ?? 0} min={0} max={60} onChange={(v) => updateEl(sel.id, { stroke_width: v })} />
                      {sel.shape === "rect" && <NumberField id="p-radius" label="Corner radius" value={sel.radius ?? 0} min={0} max={2000} onChange={(v) => updateEl(sel.id, { radius: v })} />}
                    </div>
                  </>
                )}
              </>
            )}
            {sel.type === "sticker" && (
              <PaintPicker id="p-fill" label="Colour" value={sel.fill ?? "#C9184A"} onChange={(v) => v && updateEl(sel.id, { fill: v })} />
            )}
            {sel.type === "image" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="p-fit" className="text-xs font-medium text-muted-rose">Fit</label>
                  <select id="p-fit" className="input-sm mt-0.5 w-full" value={sel.fit ?? "cover"} onChange={(e) => updateEl(sel.id, { fit: e.target.value as "cover" | "contain" })}>
                    <option value="cover">Fill the frame</option><option value="contain">Show it all</option>
                  </select>
                </div>
                <NumberField id="p-radius" label="Corner radius" value={sel.radius ?? 0} min={0} max={2000} onChange={(v) => updateEl(sel.id, { radius: v })} />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <NumberField id="p-x" label="X" value={sel.x} min={-4000} max={8000} onChange={(v) => updateEl(sel.id, { x: v })} />
              <NumberField id="p-y" label="Y" value={sel.y} min={-4000} max={8000} onChange={(v) => updateEl(sel.id, { y: v })} />
              <NumberField id="p-w" label="Width" value={sel.width} min={1} max={8000} onChange={(v) => updateEl(sel.id, { width: v })} />
              <NumberField id="p-h" label="Height" value={sel.height} min={1} max={8000} onChange={(v) => updateEl(sel.id, { height: v })} />
              <NumberField id="p-rot" label="Rotation°" value={sel.rotation ?? 0} min={-360} max={360} onChange={(v) => updateEl(sel.id, { rotation: v })} />
              <div>
                <label htmlFor="p-op" className="text-xs font-medium text-muted-rose">Opacity {Math.round((sel.opacity ?? 1) * 100)}%</label>
                <input id="p-op" type="range" min={0} max={100} value={Math.round((sel.opacity ?? 1) * 100)} className="mt-2 w-full accent-[#C9184A]"
                  onChange={(e) => updateEl(sel.id, { opacity: Number(e.target.value) / 100 }, { coalesce: true })}
                  onPointerDown={() => commit(docRef.current, { redraw: false })} />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-muted-rose">Align to card</p>
              <div className="mt-1 grid grid-cols-6 gap-1">
                {([["left", "⇤"], ["hcenter", "↔"], ["right", "⇥"], ["top", "⤒"], ["vcenter", "↕"], ["bottom", "⤓"]] as const).map(([w, glyph]) => (
                  <button key={w} type="button" className="rounded-md border border-muted-rose/20 py-1 text-sm hover:border-metallic-crimson"
                    aria-label={`Align ${w.replace("hcenter", "centre horizontally").replace("vcenter", "centre vertically")}`} onClick={() => align(w)}>{glyph}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" className="btn-ghost px-3 py-1" onClick={() => move(sel.id, "top")}><Icons.layers className="h-4 w-4" />To front</button>
              <button type="button" className="btn-ghost px-3 py-1" onClick={() => move(sel.id, "bottom")}>To back</button>
              <button type="button" className="btn-ghost px-3 py-1" onClick={duplicate}><Icons.copy className="h-4 w-4" />Duplicate</button>
              <button type="button" className="btn-ghost px-3 py-1 text-[#A30E19]" onClick={removeSelected}><Icons.trash className="h-4 w-4" />Delete</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
