/**
 * Private Vault on the phone (spec §17.2).
 *
 * - The Vault key is held in memory only while unlocked, and is wiped when the app goes to the
 *   background, after the auto-lock time, or on sign-out.
 * - Biometric unlock is optional. It stores a copy of the Vault key in the iOS Keychain / Android
 *   Keystore with `requireAuthentication`, so the OS only releases it after Face ID / Touch ID /
 *   fingerprint. Biometrics protect that local copy only — they are not part of the encryption, and
 *   the passphrase or recovery code is still what opens the Vault anywhere else.
 * - Set-up, recovery-code and passphrase changes happen in the web app.
 */
import { useQuery } from "@tanstack/react-query";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import type { VaultKeyMaterial, VaultStatus } from "@lluvia/contracts";
import {
  decryptEntry, encryptEntry, fromBase64, toBase64, unlockWithPassphrase, wipe, type VaultPayload,
} from "@lluvia/vault-crypto";
import { api } from "@/lib/api";
import { randomBytes } from "@/lib/journal";
import { forgetDecrypted } from "@/lib/journalMedia";
import { journalSync } from "@/lib/journalSync";

export const vaultKeys = { status: ["journal", "vault"] as const };
const BIO_FLAG = "lluvia.vault.biometric-key-id";
const bioKeyName = (keyId: string) => `lluvia.vault.key.${keyId.replace(/[^A-Za-z0-9]/g, "")}`;

interface VaultContextValue {
  /** Start fetching Vault status (called by useVault, so nothing is fetched before a journal screen opens). */
  activate: () => void;
  status: VaultStatus | undefined;
  loading: boolean;
  unlocked: boolean;
  unlock: (passphrase: string, onProgress?: (f: number) => void) => Promise<void>;
  lock: () => void;
  /** Call on activity in Vault screens; the Vault locks after the auto-lock time without it. */
  touch: () => void;
  /** Run `fn` right before the Vault locks (while the key is still available), e.g. to save an open Vault entry. */
  onBeforeLock: (fn: () => void) => () => void;
  key: () => Uint8Array | null;
  decrypt: (entryId: string, ciphertext: string | null, nonce: string | null) => VaultPayload | null;
  encrypt: (entryId: string, payload: VaultPayload) => { vault_ciphertext: string; vault_nonce: string };
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  enableBiometric: () => Promise<void>;
  disableBiometric: () => Promise<void>;
  unlockWithBiometric: () => Promise<boolean>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState(false);
  const status = useQuery({ queryKey: vaultKeys.status, queryFn: api.vault.status, staleTime: 60_000, enabled: active });
  // Same query key as usePreferences() in lib/queries.ts; the auto-lock time is set in Settings (web).
  const prefs = useQuery({ queryKey: ["me", "preferences"], queryFn: api.me.preferences, enabled: active });
  const autoLockMinutes = prefs.data?.vault_auto_lock_minutes ?? 5;
  const activate = useCallback(() => setActive(true), []);
  const keyRef = useRef<Uint8Array | null>(null);
  const cache = useRef(new Map<string, VaultPayload>());
  const [unlocked, setUnlocked] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricKeyId, setBiometricKeyId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const beforeLock = useRef(new Set<() => void>());
  const onBeforeLock = useCallback((fn: () => void) => {
    beforeLock.current.add(fn);
    return () => { beforeLock.current.delete(fn); };
  }, []);

  const material = status.data?.configured ? (status.data as VaultStatus & VaultKeyMaterial) : null;

  const lock = useCallback(() => {
    clearTimeout(timer.current);
    if (keyRef.current) beforeLock.current.forEach((fn) => { try { fn(); } catch { /* keep locking */ } });
    wipe(keyRef.current);
    keyRef.current = null;
    cache.current.clear();
    forgetDecrypted();
    journalSync().reencrypt = null;
    setUnlocked(false);
  }, []);

  const touch = useCallback(() => {
    clearTimeout(timer.current);
    if (keyRef.current) timer.current = setTimeout(lock, autoLockMinutes * 60_000);
  }, [lock, autoLockMinutes]);

  const adopt = useCallback((key: Uint8Array) => {
    keyRef.current = key;
    cache.current.clear();
    journalSync().reencrypt = (fields, fromId, toId) => {
      const k = keyRef.current;
      if (!k || !fields.vault_ciphertext || !fields.vault_nonce) return null;
      return { ...fields, ...encryptEntry(k, toId, decryptEntry(k, fromId, fields.vault_ciphertext, fields.vault_nonce), randomBytes) };
    };
    setUnlocked(true);
    touch();
    journalSync().retry();
  }, [touch]);

  // Lock whenever the app leaves the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s !== "active") lock(); });
    return () => sub.remove();
  }, [lock]);

  // A reset or new key elsewhere: the key in memory (and any biometric copy) no longer applies.
  useEffect(() => {
    if (!status.data) return;
    if (!status.data.configured || (biometricKeyId && status.data.key_id !== biometricKeyId)) {
      if (unlocked) lock();
      if (biometricKeyId) {
        void SecureStore.deleteItemAsync(bioKeyName(biometricKeyId));
        void SecureStore.deleteItemAsync(BIO_FLAG);
        setBiometricKeyId(null);
      }
    }
  }, [status.data, biometricKeyId, unlocked, lock]);

  useEffect(() => {
    (async () => {
      const ok = SecureStore.canUseBiometricAuthentication()
        && (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      setBiometricAvailable(ok);
      setBiometricKeyId(await SecureStore.getItemAsync(BIO_FLAG));
    })().catch(() => setBiometricAvailable(false));
  }, []);

  const unlock = useCallback(async (passphrase: string, onProgress?: (f: number) => void) => {
    if (!material) throw new Error("Your Vault isn't set up yet.");
    adopt(await unlockWithPassphrase(material, passphrase, { onProgress }));
  }, [material, adopt]);

  const enableBiometric = useCallback(async () => {
    const k = keyRef.current;
    if (!k || !material) throw new Error("Unlock your Vault first.");
    await SecureStore.setItemAsync(bioKeyName(material.key_id), toBase64(k), {
      requireAuthentication: true,
      authenticationPrompt: "Allow unlocking your Private Vault on this phone",
      keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
    });
    await SecureStore.setItemAsync(BIO_FLAG, material.key_id);
    setBiometricKeyId(material.key_id);
  }, [material]);

  const disableBiometric = useCallback(async () => {
    if (biometricKeyId) await SecureStore.deleteItemAsync(bioKeyName(biometricKeyId));
    await SecureStore.deleteItemAsync(BIO_FLAG);
    setBiometricKeyId(null);
  }, [biometricKeyId]);

  const unlockWithBiometric = useCallback(async () => {
    if (!material || biometricKeyId !== material.key_id) return false;
    try {
      const stored = await SecureStore.getItemAsync(bioKeyName(material.key_id), {
        requireAuthentication: true, authenticationPrompt: "Unlock your Private Vault",
      });
      if (!stored) return false;
      adopt(fromBase64(stored));
      return true;
    } catch {
      return false;  // cancelled, locked out, or biometrics changed (the OS then invalidates the item)
    }
  }, [material, biometricKeyId, adopt]);

  const value = useMemo<VaultContextValue>(() => ({
    activate,
    status: status.data,
    loading: status.isLoading,
    unlocked,
    unlock,
    lock,
    touch,
    onBeforeLock,
    key: () => keyRef.current,
    decrypt: (entryId, ciphertext, nonce) => {
      const k = keyRef.current;
      if (!k || !ciphertext || !nonce) return null;
      const hit = cache.current.get(`${entryId}:${nonce}`);
      if (hit) return hit;
      try {
        const p = decryptEntry(k, entryId, ciphertext, nonce);
        cache.current.set(`${entryId}:${nonce}`, p);
        return p;
      } catch {
        return null;
      }
    },
    encrypt: (entryId, payload) => {
      const k = keyRef.current;
      if (!k) throw new Error("Unlock your Vault first.");
      touch();
      return encryptEntry(k, entryId, payload, randomBytes);
    },
    biometricAvailable,
    biometricEnabled: Boolean(material && biometricKeyId === material.key_id),
    enableBiometric,
    disableBiometric,
    unlockWithBiometric,
  }), [activate, status.data, status.isLoading, unlocked, unlock, lock, touch, onBeforeLock, biometricAvailable, material, biometricKeyId,
    enableBiometric, disableBiometric, unlockWithBiometric]);

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault(): VaultContextValue {
  const v = useContext(VaultContext);
  if (!v) throw new Error("useVault must be used inside <VaultProvider>");
  const { activate } = v;
  useEffect(() => activate(), [activate]);
  return v;
}

/** Sign-out: forget any biometric copy of the Vault key on this phone. */
export async function forgetVaultOnDevice() {
  const keyId = await SecureStore.getItemAsync(BIO_FLAG);
  if (keyId) await SecureStore.deleteItemAsync(bioKeyName(keyId));
  await SecureStore.deleteItemAsync(BIO_FLAG);
}
