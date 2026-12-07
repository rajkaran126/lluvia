// Rasterises the shared LLUVIA vector mark into every platform icon.
// Usage: node scripts/generate-brand-assets.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const logoTs = await readFile(path.join(root, "packages/design-tokens/src/logo.ts"), "utf8");
const pathBlock = logoTs.match(/LOGO_RIBBON_PATH\s*=\s*([\s\S]*?);/)[1];
const RIBBON = [...pathBlock.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("").trim();
const VIEWBOX = logoTs.match(/LOGO_VIEWBOX\s*=\s*"([^"]+)"/)[1];
const [vx, vy, vw, vh] = VIEWBOX.split(/\s+/).map(Number);

const STOPS = [[0, "#590D22"], [0.3, "#C9184A"], [0.49, "#FF9DB5"], [0.72, "#A4133C"], [1, "#C9184A"]];

/** variant: "metallic" | "mono" | "white" ; padding: fraction of canvas reserved around the mark */
function markSvg({ size, variant = "metallic", background = null, padding = 0.12 }) {
  const inner = size * (1 - padding * 2);
  const scale = inner / Math.max(vw, vh);
  const tx = (size - vw * scale) / 2 - vx * scale;
  const ty = (size - vh * scale) / 2 - vy * scale;
  const stroke = variant === "metallic" ? "url(#g)" : variant === "white" ? "#FFFFFF" : "#590D22";
  const bg = background
    ? background === "pearl"
      ? `<rect width="${size}" height="${size}" fill="url(#pearl)"/>`
      : `<rect width="${size}" height="${size}" fill="${background}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">${STOPS.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>
    <linearGradient id="s" x1="0" y1="0" x2="1" y2="0.6"><stop offset="0" stop-color="#fff" stop-opacity="0.05"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#fff" stop-opacity="0.05"/></linearGradient>
    <linearGradient id="pearl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3E9ED"/><stop offset="0.45" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F8E6EC"/></linearGradient>
  </defs>
  ${bg}
  <g transform="translate(${tx} ${ty}) scale(${scale})" fill="none" stroke-linejoin="round">
    ${variant === "metallic" ? `<path d="${RIBBON}" stroke="#590D22" stroke-opacity="0.16" stroke-width="20" transform="translate(3 6)"/>` : ""}
    <path d="${RIBBON}" stroke="${stroke}" stroke-width="20"/>
    ${variant === "metallic" ? `<path d="${RIBBON}" stroke="url(#s)" stroke-width="5"/>` : ""}
  </g>
</svg>`;
}

async function png(file, opts) {
  const out = path.join(root, file);
  await mkdir(path.dirname(out), { recursive: true });
  await sharp(Buffer.from(markSvg(opts))).png().toFile(out);
  console.log("wrote", file);
}

async function svg(file, opts) {
  const out = path.join(root, file);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, markSvg(opts));
  console.log("wrote", file);
}

function markGroup(x, y, width) {
  const scale = width / vw;
  return `<g transform="translate(${x - vx * scale} ${y - vy * scale}) scale(${scale})" fill="none" stroke-linejoin="round">
    <path d="${RIBBON}" stroke="#590D22" stroke-opacity="0.16" stroke-width="20" transform="translate(3 6)"/>
    <path d="${RIBBON}" stroke="url(#g)" stroke-width="20"/>
    <path d="${RIBBON}" stroke="url(#s)" stroke-width="5"/>
  </g>`;
}
const DEFS = markSvg({ size: 1 }).match(/<defs>[\s\S]*?<\/defs>/)[0];
const WORD_GRADIENT = `<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9184A"/><stop offset="0.55" stop-color="#A4133C"/><stop offset="1" stop-color="#590D22"/></linearGradient>`;

async function rawSvg(file, content) {
  const out = path.join(root, file);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, content);
  console.log("wrote", file);
}

// Primary lockup: mark, wordmark, tagline
await rawSvg("assets/brand/logo-primary.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 860" role="img" aria-label="LLUVIA — Let love rain.">
  ${DEFS.replace("</defs>", `${WORD_GRADIENT}</defs>`)}
  ${markGroup(265, 10, 470)}
  <text x="507" y="700" text-anchor="middle" font-family="'Playfair Display', Georgia, serif" font-size="180" letter-spacing="14" fill="url(#w)">LLUVIA</text>
  <line x1="110" y1="779" x2="235" y2="779" stroke="#C9184A" stroke-width="3"/>
  <text x="507" y="792" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="36" letter-spacing="14" fill="#A4133C">LET LOVE RAIN.</text>
  <line x1="765" y1="779" x2="890" y2="779" stroke="#C9184A" stroke-width="3"/>
</svg>
`);

// Horizontal navigation lockup
await rawSvg("assets/brand/logo-horizontal.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 140" role="img" aria-label="LLUVIA">
  ${DEFS}
  ${markGroup(6, 6, 128)}
  <text x="150" y="94" font-family="'Playfair Display', Georgia, serif" font-size="72" letter-spacing="8" fill="#A4133C">LLUVIA</text>
</svg>
`);

// Vector variants
await svg("assets/brand/logo-symbol.svg", { size: 512, padding: 0.04 });
await svg("assets/brand/logo-symbol-transparent.svg", { size: 512, padding: 0.04 });
await svg("assets/brand/logo-symbol-mono.svg", { size: 512, variant: "mono", padding: 0.04 });
await svg("assets/brand/logo-symbol-on-dark.svg", { size: 512, variant: "white", background: "#590D22", padding: 0.16 });
await svg("apps/web/public/icon.svg", { size: 64, padding: 0.04 });

// PWA / web
await png("apps/web/public/icons/icon-192.png", { size: 192, background: "pearl", padding: 0.16 });
await png("apps/web/public/icons/icon-512.png", { size: 512, background: "pearl", padding: 0.16 });
await png("apps/web/public/icons/maskable-512.png", { size: 512, background: "pearl", padding: 0.26 }); // safe zone
await png("apps/web/public/icons/apple-touch-icon.png", { size: 180, background: "pearl", padding: 0.16 });

// Native (Expo)
await png("apps/mobile/assets/icon.png", { size: 1024, background: "pearl", padding: 0.18 });
await png("apps/mobile/assets/adaptive-icon.png", { size: 1024, padding: 0.3 }); // Android foreground, transparent
await png("apps/mobile/assets/splash-icon.png", { size: 1024, padding: 0.08 });
await png("apps/mobile/assets/notification-icon.png", { size: 96, variant: "white", padding: 0.1 }); // Android: white silhouette
await png("apps/mobile/assets/favicon.png", { size: 48, padding: 0.04 });

// Sharing
await png("assets/brand/share-1200x1200.png", { size: 1200, background: "pearl", padding: 0.22 });
