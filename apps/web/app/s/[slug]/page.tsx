import type { Metadata } from "next";
import { DEFAULT_API_BASE_URL } from "@lluvia/config";
import { PublicMomentView } from "@/components/moments/PublicMoment";

type Props = { params: Promise<{ slug: string }> };

const API = process.env.API_INTERNAL_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL;

/** Link previews show only the title and description the owner chose (defaults reveal nothing). Never indexed. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  let meta = { title: "A surprise for you", description: "Someone made you something special on LLUVIA." };
  try {
    const r = await fetch(`${API}/public/s/${encodeURIComponent(slug)}/meta`, { cache: "no-store" });
    if (r.ok) meta = await r.json();
  } catch {
    // API unreachable: fall back to the generic text.
  }
  return {
    title: meta.title,
    description: meta.description,
    robots: { index: false, follow: false },
    openGraph: { title: meta.title, description: meta.description, type: "website" },
  };
}

export default async function SurprisePage({ params }: Props) {
  const { slug } = await params;
  return <PublicMomentView slug={slug} />;
}
