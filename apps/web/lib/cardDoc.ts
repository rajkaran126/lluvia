import type {
  CardDoc, CardElement, CardGradient, CardShapeElement, CardSticker, CardStickerElement, CardTextElement,
} from "@lluvia/contracts";
import { CARD_LIMITS, STICKER_PATHS } from "@lluvia/contracts";
import { gradients } from "@lluvia/design-tokens";

export const CARD_SIZES = [
  { id: "portrait", label: "Portrait 4:5", width: 1080, height: 1350 },
  { id: "square", label: "Square", width: 1080, height: 1080 },
  { id: "story", label: "Story 9:16", width: 1080, height: 1920 },
  { id: "landscape", label: "Landscape", width: 1500, height: 1050 },
] as const;

export const SWATCHES = ["#590D22", "#800F2F", "#A4133C", "#C9184A", "#FF4D6D", "#FF758F", "#FFB3C6", "#FFE5EC",
  "#FFF5F7", "#FFFFFF", "#79515E", "#2B0A14", "#C58A82", "#1F1F1F"];

export const GRADIENT_LABELS: Record<CardGradient, string> = {
  metallicCrimson: "Crimson", metallicRuby: "Ruby", metallicRosePink: "Rose pink", metallicRoseGold: "Rose gold",
  metallicPearl: "Pearl",
};

export const newElementId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

export function blankDoc(width = 1080, height = 1350): CardDoc {
  return { version: 1, width, height, background: { kind: "solid", color: "#FFF5F7" }, elements: [] };
}

/** A starter card around a greeting's text. */
export function docForText(text: string): CardDoc {
  const doc = blankDoc();
  doc.elements = [
    { id: "frame", type: "shape", shape: "rect", x: 50, y: 50, width: 980, height: 1250, fill: null, stroke: "#C58A82",
      stroke_width: 6, radius: 36 },
    { id: "heart", type: "sticker", sticker: "heart", x: 465, y: 150, width: 150, height: 150, fill: "gradient:metallicCrimson" },
    { id: "message", type: "text", text: text.slice(0, CARD_LIMITS.maxText), x: 120, y: 380, width: 840, height: 700,
      font: "playfair", size: text.length > 300 ? 40 : text.length > 160 ? 48 : 60, weight: 400, align: "center",
      fill: "#590D22", line_height: 1.35 },
  ];
  return doc;
}

export function textElement(doc: CardDoc): CardTextElement {
  return { id: newElementId("text"), type: "text", text: "Your words", x: doc.width * 0.15, y: doc.height * 0.42,
    width: doc.width * 0.7, height: 100, font: "playfair", size: 72, weight: 400, align: "center", fill: "#590D22",
    line_height: 1.2 };
}

export function stickerElement(doc: CardDoc, sticker: CardSticker): CardStickerElement {
  const size = Math.round(Math.min(doc.width, doc.height) * 0.2);
  return { id: newElementId(sticker), type: "sticker", sticker, x: (doc.width - size) / 2, y: (doc.height - size) / 2,
    width: size, height: size, fill: "#C9184A" };
}

export function shapeElement(doc: CardDoc, shape: CardShapeElement["shape"]): CardShapeElement {
  const w = shape === "line" ? doc.width * 0.6 : Math.min(doc.width, doc.height) * 0.4;
  const h = shape === "line" ? 6 : w;
  return { id: newElementId(shape), type: "shape", shape, x: (doc.width - w) / 2, y: (doc.height - h) / 2, width: w,
    height: h, fill: shape === "line" ? "#C9184A" : "#FFB3C6", stroke: null, stroke_width: 0, radius: 0 };
}

export const isGradientPaint = (p: string | null | undefined): p is `gradient:${CardGradient}` =>
  Boolean(p?.startsWith("gradient:"));
export const gradientOf = (p: string) => p.slice("gradient:".length) as CardGradient;

/** Stops for a paint; a solid colour is a single stop. */
export function paintStops(paint: string) {
  return isGradientPaint(paint) ? gradients[gradientOf(paint)].stops : [{ offset: 0, color: paint }];
}

/** A stand-alone SVG for a sticker or path shape in a 100×100 box, so web and mobile draw identical art. */
export function pathSvg(path: string, paint: string, opts: { stroke?: string | null; strokeWidth?: number } = {}) {
  const grad = isGradientPaint(paint);
  const defs = grad
    ? `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">${paintStops(paint)
        .map((s) => `<stop offset="${s.offset}" stop-color="${s.color}"/>`).join("")}</linearGradient></defs>`
    : "";
  const stroke = opts.stroke ? ` stroke="${opts.stroke}" stroke-width="${opts.strokeWidth ?? 0}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none" width="400" height="400">${defs}` +
    `<path d="${path}" fill="${grad ? "url(#g)" : paint}" fill-rule="nonzero"${stroke}/></svg>`;
}

export const stickerPath = (s: CardSticker) => STICKER_PATHS[s];
export const shapePath = (shape: "heart" | "star") => STICKER_PATHS[shape];

export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function elementLabel(el: CardElement): string {
  switch (el.type) {
    case "text": return el.text.split("\n")[0].slice(0, 28) || "Text";
    case "image": return "Photo";
    case "shape": return { rect: "Rectangle", ellipse: "Ellipse", heart: "Heart", star: "Star", line: "Line" }[el.shape];
    case "sticker": return `${el.sticker[0].toUpperCase()}${el.sticker.slice(1)} sticker`;
  }
}

/** Rounds numbers so saved documents stay small and stable. */
export function tidy(doc: CardDoc): CardDoc {
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    ...doc,
    elements: doc.elements.map((e) => ({ ...e, x: r(e.x), y: r(e.y), width: Math.max(1, r(e.width)), height: Math.max(1, r(e.height)),
      rotation: r(((e.rotation ?? 0) % 360 + 540) % 360 - 180) })),
  } as CardDoc;
}
