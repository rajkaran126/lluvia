/** @type {import('next').NextConfig} */

// Security headers (spec §39). The Content-Security-Policy allows only this site, the LLUVIA API (and its media),
// Supabase, and Razorpay Checkout. Inline scripts are allowed because Next.js streams inline bootstrap scripts;
// everything else (objects, framing by other sites, foreign form targets) is blocked.
const isDev = process.env.NODE_ENV !== "production";
const origin = (url) => {
  try { return url ? new URL(url).origin : ""; } catch { return ""; }
};
const api = origin(process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1");
const supabase = origin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const supabaseWs = supabase ? supabase.replace(/^http/, "ws") : "";
const razorpay = "https://checkout.razorpay.com https://api.razorpay.com https://lumberjack.razorpay.com";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${api} ${supabase} https://*.supabase.co`.trim(),
  `media-src 'self' blob: ${api} ${supabase} https://*.supabase.co`.trim(),
  "font-src 'self' data:",
  `connect-src 'self' ${api} ${supabase} ${supabaseWs} https://*.supabase.co wss://*.supabase.co ${razorpay}${isDev ? " ws://localhost:* http://localhost:*" : ""}`,
  `frame-src ${razorpay}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera and microphone are used for diary photos and voice notes, on this site only.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(self \"https://checkout.razorpay.com\")" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: [
    "@lluvia/api-client",
    "@lluvia/config",
    "@lluvia/contracts",
    "@lluvia/design-tokens",
    "@lluvia/validation",
    "@lluvia/vault-crypto",
  ],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
    ],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Signed-in and staff pages are personal: never cache them in shared caches.
      { source: "/app/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/admin/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }, { key: "X-Robots-Tag", value: "noindex" }] },
    ];
  },
};

module.exports = nextConfig;
