"use client";

/**
 * Private Vault session on the web (spec §17.2). The Vault key lives only in this tab's memory while
 * unlocked: it's never written to storage, and closing the tab, locking, signing out or inactivity
 * (auto-lock) erases it. Biometric unlock isn't offered on the web; the mobile app can use the
 * device's biometrics to protect a locally stored copy of the key.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { VaultKeyMaterial, VaultStatus } from "@lluvia/contracts";
import {
  decryptEntry, encryptEntry, unlockWithPassphrase, unlockWithRecoveryCode, wipe, type VaultPayload,
} from "@lluvia/vault-crypto";
import { api } from "@/lib/api";
import { randomBytes } from "@/lib/journal";
import { forgetDecrypted } from "@/lib/journalMedia";
import { journalSync } from "@/lib/journalSync";
import { usePreferences } from "@/lib/queries";

interface VaultContextValue {
  status: VaultStatus | undefined;
  loading: boolean;
  unlocked: boolean;
  /** Unlock with the passphrase. `onProgress` reports key-stretching progress (0..1). */
  unlock: (passphrase: string, onProgress?: (f: number) => void) => Promise<void>;
  unlockWithRecovery: (code: string) => Promise<Uint8Array>;
  /** Use a key obtained during setup or recovery. Pass the new status after setup, so the Vault isn't seen as missing. */
  adopt: (key: Uint8Array, status?: VaultStatus) => void;
  lock: () => void;
  key: () => Uint8Array | null;
  decrypt: (entryId: string, ciphertext: string | null, nonce: string | null) => VaultPayload | null;
  encrypt: (entryId: string, payload: VaultPayload) => { vault_ciphertext: string; vault_nonce: string };
  refresh: () => Promise<unknown>;
}

const VaultContext = createContext<VaultContextValue | null>(null);
export const vaultStatusKey = ["journal", "vault"] as const;

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: vaultStatusKey, queryFn: api.vault.status, staleTime: 60_000 });
  const prefs = usePreferences();
  const keyRef = useRef<Uint8Array | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const cache = useRef(new Map<string, VaultPayload>());

  const lock = useCallback(() => {
    wipe(keyRef.current);
    keyRef.current = null;
    cache.current.clear();
    forgetDecrypted();
    journalSync().reencrypt = null;
    setUnlocked(false);
  }, []);

  const adopt = useCallback((key: Uint8Array, newStatus?: VaultStatus) => {
    if (newStatus) qc.setQueryData(vaultStatusKey, newStatus);
    keyRef.current = key;
    cache.current.clear();
    journalSync().reencrypt = (fields, fromId, toId) => {
      const k = keyRef.current;
      if (!k || !fields.vault_ciphertext || !fields.vault_nonce) return null;
      const payload = decryptEntry(k, fromId, fields.vault_ciphertext, fields.vault_nonce);
      return { ...fields, ...encryptEntry(k, toId, payload, randomBytes) };
    };
    setUnlocked(true);
    journalSync().retry();
  }, [qc]);

  const material = status.data?.configured ? (status.data as VaultStatus & VaultKeyMaterial) : null;

  const unlock = useCallback(async (passphrase: string, onProgress?: (f: number) => void) => {
    if (!material) throw new Error("Your Vault isn't set up yet.");
    adopt(await unlockWithPassphrase(material, passphrase, { onProgress }));
  }, [material, adopt]);

  const unlockWithRecovery = useCallback(async (code: string) => {
    if (!material) throw new Error("Your Vault isn't set up yet.");
    const key = unlockWithRecoveryCode(material, code);
    adopt(key);
    return key;
  }, [material, adopt]);

  // Auto-lock after inactivity (spec §17.2). Activity = keyboard, pointer or scroll in this tab.
  const minutes = prefs.data?.vault_auto_lock_minutes ?? 5;
  useEffect(() => {
    if (!unlocked) return;
    let timer = setTimeout(lock, minutes * 60_000);
    const reset = () => { clearTimeout(timer); timer = setTimeout(lock, minutes * 60_000); };
    const events = ["keydown", "pointerdown", "scroll", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [unlocked, minutes, lock]);

  // A different Vault (reset elsewhere) invalidates the key in memory.
  useEffect(() => {
    if (unlocked && status.data && !status.data.configured) lock();
  }, [status.data, unlocked, lock]);

  const value = useMemo<VaultContextValue>(() => ({
    status: status.data,
    loading: status.isLoading,
    unlocked,
    unlock,
    unlockWithRecovery,
    adopt,
    lock,
    key: () => keyRef.current,
    decrypt: (entryId, ciphertext, nonce) => {
      const k = keyRef.current;
      if (!k || !ciphertext || !nonce) return null;
      const hit = cache.current.get(`${entryId}:${nonce}`);
      if (hit) return hit;
      try {
        const payload = decryptEntry(k, entryId, ciphertext, nonce);
        cache.current.set(`${entryId}:${nonce}`, payload);
        return payload;
      } catch {
        return null;
      }
    },
    encrypt: (entryId, payload) => {
      const k = keyRef.current;
      if (!k) throw new Error("Unlock your Vault first.");
      return encryptEntry(k, entryId, payload, randomBytes);
    },
    refresh: () => qc.invalidateQueries({ queryKey: vaultStatusKey }),
  }), [status.data, status.isLoading, unlocked, unlock, unlockWithRecovery, adopt, lock, qc]);

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault(): VaultContextValue {
  const v = useContext(VaultContext);
  if (!v) throw new Error("useVault must be used inside <VaultProvider>");
  return v;
}
