"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PublicMomentView } from "@/components/moments/PublicMoment";

function Preview() {
  const t = useSearchParams().get("t") ?? "";
  return <PublicMomentView previewToken={t} />;
}

export default function MomentPreviewPage() {
  return <Suspense fallback={null}><Preview /></Suspense>;
}
