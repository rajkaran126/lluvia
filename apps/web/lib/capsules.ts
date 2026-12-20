const KIND: Record<string, string> = { note: "letter", photo: "photo", audio: "recording", video: "video", memory: "memory" };

/** "1 letter, 2 photos" — what's inside a capsule, without showing it. */
export const describeSummary = (s: Record<string, number | undefined>) =>
  Object.entries(s).filter(([, n]) => n).map(([k, n]) => `${n} ${KIND[k] ?? k}${n === 1 ? "" : "s"}`).join(", ") || "Empty";
