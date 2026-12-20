import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Add to a surprise",
  description: "You've been invited to add a message to a surprise on LLUVIA.",
  robots: { index: false, follow: false },
};

export default function TogetherLayout({ children }: { children: React.ReactNode }) {
  return children;
}
