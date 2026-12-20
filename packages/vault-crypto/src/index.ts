/**
 * LLUVIA Private Vault — client-side encryption (spec §17.2).
 *
 * No custom cryptography: every primitive comes from the audited @noble libraries.
 *   - Content:   XChaCha20-Poly1305 (authenticated encryption, 192-bit random nonces — safe to
 *                generate at random for every message).
 *   - Passphrase: scrypt (memory-hard) stretches the passphrase into a wrapping key.
 *   - Recovery:  a random 160-bit recovery code; HKDF-SHA256 derives its wrapping key (no stretching
 *                needed because the code itself has full entropy).
 *
 * Key model: one random 256-bit Vault key encrypts every Vault entry and attachment. That key is stored
 * on the server only *wrapped* (encrypted) twice — under the passphrase and under the recovery code.
 * Forgetting the passphrase is recoverable with the recovery code; losing both means the Vault cannot be
 * opened by anyone, including LLUVIA.
 *
 * Associated data binds every ciphertext to its purpose and id, so a ciphertext can't be moved onto
 * another entry or swapped with a wrapped key without failing authentication.
 *
 * Randomness is injected (`RandomBytes`) so each platform supplies its CSPRNG: WebCrypto in browsers and
 * Node, expo-crypto on iOS/Android.
 */
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { JournalDoc, KdfParams, VaultKeyMaterial } from "@lluvia/contracts";

export type RandomBytes = (length: number) => Uint8Array;

export const ALGORITHM = "xchacha20poly1305" as const;
const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const RECOVERY_BYTES = 20;
const AAD_PREFIX = "lluvia-vault-v1";

/**
 * scrypt cost. OWASP lists N=2^15, r=8, p=3 as equivalent in work to N=2^17, r=8, p=1 while using a quarter
 * of the memory (32 MiB), which keeps unlocking reliable on phones.
 */
export const DEFAULT_SCRYPT = { N: 2 ** 15, r: 8, p: 3 } as const;
export const MIN_PASSPHRASE_LENGTH = 10;

export class VaultSecretError extends Error {
  constructor(message = "That passphrase or recovery code doesn't open this Vault.") {
    super(message);
    this.name = "VaultSecretError";
  }
}

export class VaultDataError extends Error {
  constructor(message = "This Vault item couldn't be decrypted. It may be damaged or belong to another Vault.") {
    super(message);
    this.name = "VaultDataError";
  }
}

// ---------------------------------------------------------------------------
// Encoding helpers (no Buffer/atob dependency, so they behave the same on Hermes)
// ---------------------------------------------------------------------------
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = new Map([...B64].map((c, i) => [c, i]));

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64[n & 63] : "=";
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  if (/[^A-Za-z0-9+/]/.test(clean) || clean.length % 4 === 1) throw new VaultDataError("Invalid base64 data.");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64_LOOKUP.get(clean[i])! << 18) | (B64_LOOKUP.get(clean[i + 1])! << 12)
      | ((B64_LOOKUP.get(clean[i + 2]) ?? 0) << 6) | (B64_LOOKUP.get(clean[i + 3]) ?? 0);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out;
}

const utf8 = (s: string) => new TextEncoder().encode(s);
const fromUtf8 = (b: Uint8Array) => new TextDecoder().decode(b);
const aad = (...parts: string[]) => utf8([AAD_PREFIX, ...parts].join(":"));

// Crockford base32: no I, L, O, U — easy to read aloud and write down.
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 160-bit recovery code shown as 8 groups of 4 characters, e.g. `7K2M-…`. */
export function formatRecoveryCode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join("-");
}

export function parseRecoveryCode(code: string): Uint8Array {
  const clean = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (clean.length !== 32 || /[^0-9A-HJKMNP-TV-Z]/.test(clean)) {
    throw new VaultSecretError("A recovery code has 32 letters and numbers (dashes optional).");
  }
  const out = new Uint8Array(RECOVERY_BYTES);
  let bits = 0, value = 0, o = 0;
  for (const c of clean) {
    value = (value << 5) | CROCKFORD.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out[o++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Key derivation and wrapping
// ---------------------------------------------------------------------------
export interface DeriveOptions {
  /** 0..1 progress for long passphrase derivations, so the UI can show it. */
  onProgress?: (fraction: number) => void;
}

/** Accepted scrypt costs. The parameters are stored with the Vault on the server; bounds stop a damaged or tampered
 * record from making the device hang (huge costs) or from being silently accepted with a trivially weak cost. */
const SCRYPT_BOUNDS = { minN: 2 ** 14, maxN: 2 ** 20, maxR: 16, maxP: 8 } as const;

function checkScrypt(kdf: KdfParams) {
  const { N, r, p } = kdf;
  const pow2 = typeof N === "number" && Number.isInteger(N) && N > 1 && (N & (N - 1)) === 0;
  if (!pow2 || N! < SCRYPT_BOUNDS.minN || N! > SCRYPT_BOUNDS.maxN
      || !Number.isInteger(r) || r! < 1 || r! > SCRYPT_BOUNDS.maxR
      || !Number.isInteger(p) || p! < 1 || p! > SCRYPT_BOUNDS.maxP
      || N! * r! * 128 > 2 ** 30) {
    throw new VaultDataError("This Vault's key settings look damaged. Contact LLUVIA support before trying again.");
  }
}

async function passphraseKey(passphrase: string, kdf: KdfParams, opts: DeriveOptions = {}): Promise<Uint8Array> {
  if (kdf.name !== "scrypt" || !kdf.N || !kdf.r || !kdf.p) throw new VaultDataError("Unsupported passphrase KDF.");
  checkScrypt(kdf);
  return scryptAsync(utf8(passphrase.normalize("NFKC")), fromBase64(kdf.salt), {
    N: kdf.N, r: kdf.r, p: kdf.p, dkLen: KEY_BYTES, asyncTick: 15, onProgress: opts.onProgress,
    maxmem: 2 ** 30,
  });
}

function recoveryKey(code: Uint8Array, kdf: KdfParams): Uint8Array {
  if (kdf.name !== "hkdf-sha256") throw new VaultDataError("Unsupported recovery KDF.");
  return hkdf(sha256, code, fromBase64(kdf.salt), utf8(`${AAD_PREFIX}:recovery`), KEY_BYTES);
}

function seal(key: Uint8Array, plaintext: Uint8Array, associated: Uint8Array, random: RandomBytes) {
  const nonce = random(NONCE_BYTES);
  if (nonce.length !== NONCE_BYTES) throw new Error("Random source returned the wrong length.");
  return { ciphertext: xchacha20poly1305(key, nonce, associated).encrypt(plaintext), nonce };
}

function open(key: Uint8Array, ciphertext: Uint8Array, nonce: Uint8Array, associated: Uint8Array): Uint8Array {
  return xchacha20poly1305(key, nonce, associated).decrypt(ciphertext);
}

function wrap(vaultKey: Uint8Array, wrappingKey: Uint8Array, keyId: string, slot: "passphrase" | "recovery",
              random: RandomBytes) {
  const { ciphertext, nonce } = seal(wrappingKey, vaultKey, aad("wrap", keyId, slot), random);
  return { wrapped: toBase64(ciphertext), nonce: toBase64(nonce) };
}

function unwrap(material: VaultKeyMaterial, wrappingKey: Uint8Array, slot: "passphrase" | "recovery"): Uint8Array {
  const wrapped = slot === "passphrase" ? material.wrapped_key_passphrase : material.wrapped_key_recovery;
  const nonce = slot === "passphrase" ? material.wrapped_key_passphrase_nonce : material.wrapped_key_recovery_nonce;
  try {
    const key = open(wrappingKey, fromBase64(wrapped), fromBase64(nonce), aad("wrap", material.key_id, slot));
    if (key.length !== KEY_BYTES) throw new Error("bad key length");
    return key;
  } catch {
    throw new VaultSecretError();
  }
}

function newKeyId(random: RandomBytes): string {
  const b = random(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function checkPassphrase(passphrase: string): string | null {
  if (passphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
    return `Use at least ${MIN_PASSPHRASE_LENGTH} characters. A few unrelated words work well.`;
  }
  if (/^(.)\1+$/.test(passphrase) || /^(0123456789|1234567890|password\d*|qwerty\w*)$/i.test(passphrase)) {
    return "That passphrase is too easy to guess.";
  }
  return null;
}

export interface NewVault {
  /** Send to the server. Contains only wrapped keys and public KDF parameters. */
  material: VaultKeyMaterial;
  /** Keep in memory only while the Vault is unlocked. Never send or log it. */
  vaultKey: Uint8Array;
  /** Show once; the person must store it themselves. Never send it anywhere. */
  recoveryCode: string;
}

export async function createVault(passphrase: string, random: RandomBytes, opts: DeriveOptions = {},
                                  scrypt: { N: number; r: number; p: number } = DEFAULT_SCRYPT): Promise<NewVault> {
  const problem = checkPassphrase(passphrase);
  if (problem) throw new VaultSecretError(problem);
  const vaultKey = random(KEY_BYTES);
  const keyId = newKeyId(random);
  const passphraseKdf: KdfParams = { name: "scrypt", salt: toBase64(random(16)), ...scrypt };
  const recoveryKdf: KdfParams = { name: "hkdf-sha256", salt: toBase64(random(16)) };
  const recoveryBytes = random(RECOVERY_BYTES);
  const p = wrap(vaultKey, await passphraseKey(passphrase, passphraseKdf, opts), keyId, "passphrase", random);
  const r = wrap(vaultKey, recoveryKey(recoveryBytes, recoveryKdf), keyId, "recovery", random);
  return {
    vaultKey,
    recoveryCode: formatRecoveryCode(recoveryBytes),
    material: {
      key_id: keyId, algorithm: ALGORITHM,
      passphrase_kdf: passphraseKdf, wrapped_key_passphrase: p.wrapped, wrapped_key_passphrase_nonce: p.nonce,
      recovery_kdf: recoveryKdf, wrapped_key_recovery: r.wrapped, wrapped_key_recovery_nonce: r.nonce,
    },
  };
}

export async function unlockWithPassphrase(material: VaultKeyMaterial, passphrase: string,
                                           opts: DeriveOptions = {}): Promise<Uint8Array> {
  return unwrap(material, await passphraseKey(passphrase, material.passphrase_kdf, opts), "passphrase");
}

export function unlockWithRecoveryCode(material: VaultKeyMaterial, code: string): Uint8Array {
  return unwrap(material, recoveryKey(parseRecoveryCode(code), material.recovery_kdf), "recovery");
}

/** New passphrase for the same Vault key (e.g. after recovering). Entries don't need re-encrypting. */
export async function rewrapWithPassphrase(vaultKey: Uint8Array, keyId: string, passphrase: string,
                                           random: RandomBytes, opts: DeriveOptions = {},
                                           scrypt: { N: number; r: number; p: number } = DEFAULT_SCRYPT) {
  const problem = checkPassphrase(passphrase);
  if (problem) throw new VaultSecretError(problem);
  const passphrase_kdf: KdfParams = { name: "scrypt", salt: toBase64(random(16)), ...scrypt };
  const w = wrap(vaultKey, await passphraseKey(passphrase, passphrase_kdf, opts), keyId, "passphrase", random);
  return { passphrase_kdf, wrapped_key_passphrase: w.wrapped, wrapped_key_passphrase_nonce: w.nonce };
}

/** Replace the recovery code. The old code stops working once the server stores the new wrap. */
export function rewrapWithNewRecoveryCode(vaultKey: Uint8Array, keyId: string, random: RandomBytes) {
  const recovery_kdf: KdfParams = { name: "hkdf-sha256", salt: toBase64(random(16)) };
  const code = random(RECOVERY_BYTES);
  const w = wrap(vaultKey, recoveryKey(code, recovery_kdf), keyId, "recovery", random);
  return {
    recoveryCode: formatRecoveryCode(code),
    fields: { recovery_kdf, wrapped_key_recovery: w.wrapped, wrapped_key_recovery_nonce: w.nonce },
  };
}

// ---------------------------------------------------------------------------
// Entries and attachments
// ---------------------------------------------------------------------------
/** Everything private about a Vault entry lives in here. The server sees only type, date and flags. */
export interface VaultPayload {
  v: 1;
  title: string | null;
  body: JournalDoc | null;
  tags: string[];
  letter_recipient_label?: string | null;
  /** Voice-note transcripts, keyed by attachment id (kept out of the plaintext attachment rows). */
  transcripts?: Record<string, string>;
}

export function encryptEntry(vaultKey: Uint8Array, entryId: string, payload: VaultPayload, random: RandomBytes) {
  const { ciphertext, nonce } = seal(vaultKey, utf8(JSON.stringify(payload)), aad("entry", entryId), random);
  return { vault_ciphertext: toBase64(ciphertext), vault_nonce: toBase64(nonce) };
}

export function decryptEntry(vaultKey: Uint8Array, entryId: string, ciphertext: string, nonce: string): VaultPayload {
  let plain: Uint8Array;
  try {
    plain = open(vaultKey, fromBase64(ciphertext), fromBase64(nonce), aad("entry", entryId));
  } catch {
    throw new VaultDataError();
  }
  const payload = JSON.parse(fromUtf8(plain)) as VaultPayload;
  if (payload.v !== 1) throw new VaultDataError("This Vault entry was written by a newer version of LLUVIA.");
  return payload;
}

export function encryptFile(vaultKey: Uint8Array, attachmentId: string, data: Uint8Array, random: RandomBytes) {
  const { ciphertext, nonce } = seal(vaultKey, data, aad("file", attachmentId), random);
  return { data: ciphertext, nonce: toBase64(nonce) };
}

export function decryptFile(vaultKey: Uint8Array, attachmentId: string, data: Uint8Array, nonce: string): Uint8Array {
  try {
    return open(vaultKey, data, fromBase64(nonce), aad("file", attachmentId));
  } catch {
    throw new VaultDataError();
  }
}

/** Overwrite key bytes when locking, so they don't linger in memory longer than needed. */
export function wipe(bytes: Uint8Array | null | undefined): void {
  bytes?.fill(0);
}
