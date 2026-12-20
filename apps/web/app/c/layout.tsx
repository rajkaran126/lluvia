import type { Metadata } from "next";

/** Shared time capsules are private links: never indexed; previews reveal nothing. */
export const metadata: Metadata = {
  title: "A time capsule for you",
  description: "Someone put something away for you on LLUVIA.",
  robots: { index: false, follow: false },
};

export default function CapsuleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
