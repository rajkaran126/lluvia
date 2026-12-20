import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import {
  DEFAULT_SCRYPT, VaultDataError, VaultSecretError, createVault, decryptEntry, decryptFile, encryptEntry, encryptFile,
  formatRecoveryCode, fromBase64, parseRecoveryCode, rewrapWithNewRecoveryCode, rewrapWithPassphrase, toBase64,
  unlockWithPassphrase, unlockWithRecoveryCode,
} from "../src/index.ts";

const random = (n: number) => new Uint8Array(randomBytes(n));
// Tests use a cheaper scrypt cost so they run quickly; the app uses DEFAULT_SCRYPT.
const FAST = { N: 2 ** 14, r: 8, p: 1 };

test("base64 round-trips every length", () => {
  for (let n = 0; n < 70; n++) {
    const b = random(n);
    const s = toBase64(b);
    assert.equal(s, Buffer.from(b).toString("base64"));
    assert.deepEqual(fromBase64(s), b);
  }
});

test("recovery codes round-trip and tolerate formatting", () => {
  const b = random(20);
  const code = formatRecoveryCode(b);
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.deepEqual(parseRecoveryCode(code), b);
  assert.deepEqual(parseRecoveryCode(code.toLowerCase().replace(/-/g, " ")), b);
  assert.throws(() => parseRecoveryCode("too-short"), VaultSecretError);
});

test("create, unlock with passphrase or recovery code", async () => {
  const v = await createVault("correct horse battery staple", random, {}, FAST);
  assert.equal(v.material.algorithm, "xchacha20poly1305");
  assert.equal(v.vaultKey.length, 32);
  const json = JSON.stringify(v.material);
  assert.ok(!json.includes("correct horse"), "passphrase must not appear in server material");
  assert.ok(!json.includes(v.recoveryCode.replace(/-/g, "")), "recovery code must not appear in server material");
  assert.ok(!json.includes(toBase64(v.vaultKey)), "raw key must not appear in server material");

  assert.deepEqual(await unlockWithPassphrase(v.material, "correct horse battery staple"), v.vaultKey);
  assert.deepEqual(unlockWithRecoveryCode(v.material, v.recoveryCode), v.vaultKey);
  await assert.rejects(unlockWithPassphrase(v.material, "wrong passphrase!!"), VaultSecretError);
  const otherCode = formatRecoveryCode(random(20));
  assert.throws(() => unlockWithRecoveryCode(v.material, otherCode), VaultSecretError);
});

test("weak passphrases are refused", async () => {
  await assert.rejects(createVault("short", random, {}, FAST), VaultSecretError);
  await assert.rejects(createVault("aaaaaaaaaaaa", random, {}, FAST), VaultSecretError);
});

test("default scrypt cost is the OWASP-equivalent setting", () => {
  assert.deepEqual(DEFAULT_SCRYPT, { N: 32768, r: 8, p: 3 });
});

test("entries encrypt with fresh nonces and are bound to their id", async () => {
  const v = await createVault("correct horse battery staple", random, {}, FAST);
  const payload = { v: 1 as const, title: "Secret", body: null, tags: ["x"] };
  const a = encryptEntry(v.vaultKey, "entry-1", payload, random);
  const b = encryptEntry(v.vaultKey, "entry-1", payload, random);
  assert.notEqual(a.vault_nonce, b.vault_nonce);
  assert.notEqual(a.vault_ciphertext, b.vault_ciphertext);
  assert.deepEqual(decryptEntry(v.vaultKey, "entry-1", a.vault_ciphertext, a.vault_nonce), payload);
  // Moving a ciphertext onto another entry fails authentication.
  assert.throws(() => decryptEntry(v.vaultKey, "entry-2", a.vault_ciphertext, a.vault_nonce), VaultDataError);
  // Tampering fails authentication.
  const bytes = fromBase64(a.vault_ciphertext);
  bytes[0] ^= 1;
  assert.throws(() => decryptEntry(v.vaultKey, "entry-1", toBase64(bytes), a.vault_nonce), VaultDataError);
  // A different Vault's key can't read it.
  const other = await createVault("another long passphrase", random, {}, FAST);
  assert.throws(() => decryptEntry(other.vaultKey, "entry-1", a.vault_ciphertext, a.vault_nonce), VaultDataError);
});

test("files round-trip and wrapped keys can't be swapped between slots", async () => {
  const v = await createVault("correct horse battery staple", random, {}, FAST);
  const data = random(5000);
  const enc = encryptFile(v.vaultKey, "att-1", data, random);
  assert.deepEqual(decryptFile(v.vaultKey, "att-1", enc.data, enc.nonce), data);
  assert.throws(() => decryptFile(v.vaultKey, "att-2", enc.data, enc.nonce), VaultDataError);
  const swapped = { ...v.material, wrapped_key_recovery: v.material.wrapped_key_passphrase,
    wrapped_key_recovery_nonce: v.material.wrapped_key_passphrase_nonce };
  assert.throws(() => unlockWithRecoveryCode(swapped, v.recoveryCode), VaultSecretError);
});

test("changing the passphrase or recovery code keeps the same Vault key", async () => {
  const v = await createVault("correct horse battery staple", random, {}, FAST);
  const p = await rewrapWithPassphrase(v.vaultKey, v.material.key_id, "a brand new passphrase", random, {}, FAST);
  const material2 = { ...v.material, ...p };
  assert.deepEqual(await unlockWithPassphrase(material2, "a brand new passphrase"), v.vaultKey);
  await assert.rejects(unlockWithPassphrase(material2, "correct horse battery staple"), VaultSecretError);
  const r = rewrapWithNewRecoveryCode(v.vaultKey, v.material.key_id, random);
  const material3 = { ...material2, ...r.fields };
  assert.deepEqual(unlockWithRecoveryCode(material3, r.recoveryCode), v.vaultKey);
  assert.throws(() => unlockWithRecoveryCode(material3, v.recoveryCode), VaultSecretError);
});

test("ciphertext format is standard XChaCha20-Poly1305 with the documented AAD", async () => {
  const v = await createVault("correct horse battery staple", random, {}, FAST);
  const enc = encryptEntry(v.vaultKey, "abc", { v: 1, title: "t", body: null, tags: [] }, random);
  const plain = xchacha20poly1305(v.vaultKey, fromBase64(enc.vault_nonce), new TextEncoder().encode("lluvia-vault-v1:entry:abc"))
    .decrypt(fromBase64(enc.vault_ciphertext));
  assert.equal(JSON.parse(new TextDecoder().decode(plain)).title, "t");
});

test("damaged or tampered key-derivation settings are refused before any work", async () => {
  const v = await createVault("correct horse battery staple", random, {}, FAST);
  for (const bad of [{ N: 2 }, { N: 2 ** 10 }, { N: 3 * 2 ** 14 }, { N: 2 ** 24 }, { r: 0 }, { r: 64 }, { p: 0 }, { p: 99 }]) {
    const material = { ...v.material, passphrase_kdf: { ...v.material.passphrase_kdf, ...bad } };
    await assert.rejects(unlockWithPassphrase(material, "correct horse battery staple"), VaultDataError, JSON.stringify(bad));
  }
  // The default and the test cost are both inside the bounds.
  const ok = await unlockWithPassphrase(v.material, "correct horse battery staple");
  assert.equal(ok.length, 32);
});
