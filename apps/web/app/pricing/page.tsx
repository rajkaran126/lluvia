import type { Metadata } from "next";
import { Pricing } from "@/components/marketing/Pricing";
import { SiteFooter, SiteHeader } from "@/components/marketing/SiteChrome";

export const metadata: Metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-5 py-20">
        <p className="eyebrow text-center">Pricing</p>
        <h1 className="mt-3 text-center font-display text-5xl text-deep-burgundy">Premium without the price.</h1>
        <p className="mx-auto mt-4 max-w-xl text-center text-lg text-charcoal/75">
          Start free and stay free as long as you like. Upgrade to Plus when you want LLUVIA to do more.
        </p>
        <div className="mt-14"><Pricing /></div>
      </main>
      <SiteFooter />
    </>
  );
}
