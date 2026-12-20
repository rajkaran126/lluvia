"use client";

import { RitualsManager } from "@/components/rituals/Rituals";

export default function RitualsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="eyebrow">LLUVIA Rituals</p>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">The things you keep doing together</h1>
      </header>
      <RitualsManager />
    </div>
  );
}
