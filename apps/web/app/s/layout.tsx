import type { Metadata } from "next";

/** Surprise pages are private links: never indexed or followed by search engines. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function SurpriseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
