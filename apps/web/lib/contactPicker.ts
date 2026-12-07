"use client";

import type { ImportCandidate } from "@lluvia/contracts";

/**
 * The browser Contact Picker API (Chrome on Android today). We only ever offer it after
 * feature detection, so there is never a button that cannot work (spec §8).
 */
interface PickedContact {
  name?: string[];
  email?: string[];
  tel?: string[];
}
interface ContactsManager {
  select(props: string[], opts?: { multiple?: boolean }): Promise<PickedContact[]>;
  getProperties?(): Promise<string[]>;
}

function manager(): ContactsManager | null {
  if (typeof navigator === "undefined" || typeof window === "undefined") return null;
  const nav = navigator as Navigator & { contacts?: ContactsManager };
  return "ContactsManager" in window && nav.contacts && typeof nav.contacts.select === "function" ? nav.contacts : null;
}

export const isContactPickerSupported = () => manager() !== null;

/** Opens the system picker. Resolves to [] if the person cancels. */
export async function pickPhoneContacts(): Promise<ImportCandidate[]> {
  const m = manager();
  if (!m) throw new Error("unsupported");
  const available = (await m.getProperties?.()) ?? ["name", "email", "tel"];
  const props = ["name", "email", "tel"].filter((p) => available.includes(p));
  const picked = await m.select(props, { multiple: true });
  return picked
    .map((c) => ({
      display_name: (c.name ?? []).find((n) => n.trim())?.trim() ?? "",
      phones: (c.tel ?? []).map((t) => t.trim()).filter(Boolean),
      emails: (c.email ?? []).map((e) => e.trim()).filter(Boolean),
    }))
    .filter((c) => c.display_name || c.phones.length || c.emails.length);
}
