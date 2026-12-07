import { LluviaMark } from "@/components/brand/LluviaMark";
import { GiftIllustration } from "@/components/illustrations/GiftIllustration";

const SIDEBAR = ["Overview", "My Circle", "My Journal", "Wishes", "Moments", "Muse", "Memories", "Calendar"];

/** Illustrative preview of the desktop workspace. Names shown are example data. */
export function DesktopPreview() {
  return (
    <figure aria-label="Preview of the LLUVIA desktop workspace" className="overflow-hidden rounded-xl border border-white bg-white shadow-elevated">
      <div className="flex h-7 items-center gap-1.5 border-b border-muted-rose/10 bg-metallic-pearl px-3">
        <span className="h-2.5 w-2.5 rounded-full bg-[#FF758F]/60" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#C58A82]/60" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#C9184A]/40" />
      </div>
      <div className="grid grid-cols-[118px_1fr] text-[11px]">
        <div className="space-y-1 border-r border-muted-rose/10 bg-metallic-pearl/70 p-3">
          <div className="mb-3 flex items-center gap-1.5">
            <LluviaMark size={18} />
            <span className="font-display text-[12px] tracking-[0.12em] text-[#A4133C]">LLUVIA</span>
          </div>
          {SIDEBAR.map((s, i) => (
            <div key={s} className={`rounded-md px-2 py-1.5 ${i === 0 ? "bg-white font-medium text-metallic-crimson shadow-soft" : "text-muted-rose"}`}>
              {s}
            </div>
          ))}
        </div>
        <div className="space-y-3 p-4">
          <p className="font-display text-[18px] text-deep-burgundy">Good evening, Ananya</p>
          <div className="relative overflow-hidden rounded-lg bg-soft-blush p-3">
            <p className="text-[9px] font-semibold uppercase tracking-widest text-metallic-crimson">Upcoming celebration</p>
            <p className="mt-1 whitespace-nowrap font-display text-[16px] text-deep-burgundy">Rohit&apos;s Birthday</p>
            <p className="text-muted-rose">in 3 days</p>
            <span className="mt-2 inline-block whitespace-nowrap rounded-full bg-metallic-crimson px-3 py-1 text-[10px] text-white">Create a Surprise →</span>
            <GiftIllustration size={88} className="absolute -bottom-2 right-1" />
          </div>
          <div className="rounded-lg border border-muted-rose/10 px-3 py-2">
            <p className="text-[9px] font-semibold uppercase tracking-widest text-metallic-crimson">Today&apos;s prompt</p>
            <p className="mt-0.5 font-display text-[12px] leading-snug text-deep-burgundy">What made you smile today, even briefly?</p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[["24", "My Circle"], ["3", "Upcoming"], ["2", "Scheduled"]].map(([n, l]) => (
              <div key={l} className="rounded-lg border border-muted-rose/10 p-3 text-center">
                <p className="font-display text-[18px] text-deep-burgundy">{n}</p>
                <p className="text-muted-rose">{l}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <figcaption className="sr-only">Example data shown for illustration.</figcaption>
    </figure>
  );
}

/** Illustrative preview of the native mobile home screen. */
export function PhonePreview() {
  return (
    <figure aria-label="Preview of the LLUVIA mobile app" className="w-[230px] rounded-[38px] border-[6px] border-[#C58A82]/70 bg-metallic-pearl p-2 shadow-elevated">
      <div className="mx-auto mb-2 h-5 w-20 rounded-full bg-charcoal" />
      <div className="space-y-2.5 px-2 pb-3 text-[10px]">
        <div className="flex items-center gap-1.5">
          <LluviaMark size={18} />
          <span className="font-display text-[12px] tracking-[0.12em] text-[#A4133C]">LLUVIA</span>
        </div>
        <p className="font-display text-[15px] leading-tight text-deep-burgundy">Good morning, Ananya ♡</p>
        <p className="-mt-1.5 text-muted-rose">Your personal celebration space.</p>
        <div className="relative overflow-hidden rounded-xl bg-soft-blush p-2.5">
          <p className="text-[8px] font-semibold uppercase tracking-widest text-metallic-crimson">Upcoming celebration</p>
          <p className="font-display text-[13px] text-deep-burgundy">Rohit&apos;s Birthday</p>
          <p className="text-muted-rose">in 3 days</p>
          <span className="mt-1.5 inline-block rounded-full bg-metallic-crimson px-2 py-0.5 text-[8px] text-white">Create a Surprise →</span>
          <GiftIllustration size={64} className="absolute -bottom-1 right-0" />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {[["24", "Circle"], ["3", "Upcoming"], ["2", "Scheduled"]].map(([n, l]) => (
            <div key={l} className="rounded-lg bg-white p-1.5 text-center shadow-soft">
              <p className="font-display text-[13px] text-deep-burgundy">{n}</p>
              <p className="text-[8px] text-muted-rose">{l}</p>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-5 border-t border-muted-rose/10 pt-2 text-center text-[8px] text-muted-rose">
          <span className="font-semibold text-metallic-crimson">Home</span><span>Circle</span><span>Create</span><span>Journal</span><span>Profile</span>
        </div>
      </div>
      <figcaption className="sr-only">Example data shown for illustration.</figcaption>
    </figure>
  );
}
