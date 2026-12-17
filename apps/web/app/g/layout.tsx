import type { Metadata } from "next";

/** Gift links are private: never indexed. Link previews don't reveal who it's for or from. */
export const metadata: Metadata = {
  title: "A gift for you",
  description: "Someone sent you a gift on LLUVIA.",
  robots: { index: false, follow: false },
};

export default function GiftLayout({ children }: { children: React.ReactNode }) {
  return children;
}
