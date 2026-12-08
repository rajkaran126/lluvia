/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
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
};

module.exports = nextConfig;
