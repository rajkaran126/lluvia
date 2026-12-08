/**
 * Photo and voice-note files on the phone.
 *
 * Vault files are encrypted on the phone before they're queued (only ciphertext is written to the uploads
 * folder or sent). To show one, it's decrypted into the app's private cache folder; those copies are
 * deleted when the Vault locks.
 */
import { Directory, File, Paths } from "expo-file-system";
import { decryptFile, encryptFile } from "@lluvia/vault-crypto";
import { randomBytes } from "@/lib/journal";

const decrypted = new Map<string, string>();
const tempFolder = () => new Directory(Paths.cache, "vault-view");

export async function decryptedFileUri(key: Uint8Array, attachmentId: string, url: string, nonce: string): Promise<string> {
  const hit = decrypted.get(attachmentId);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) throw new Error("This file couldn't be loaded.");
  const plain = decryptFile(key, attachmentId, new Uint8Array(await res.arrayBuffer()), nonce);
  const dir = tempFolder();
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, attachmentId);
  if (f.exists) f.delete();
  f.create();
  await f.write(plain);
  decrypted.set(attachmentId, f.uri);
  return f.uri;
}

/** Decrypt a Vault file that's still queued on this phone (its ciphertext is in the uploads folder). */
export async function decryptedLocalUri(key: Uint8Array, attachmentId: string, path: string, nonce: string): Promise<string> {
  const hit = decrypted.get(attachmentId);
  if (hit) return hit;
  const plain = decryptFile(key, attachmentId, await new File(path).bytes(), nonce);
  const dir = tempFolder();
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, attachmentId);
  if (f.exists) f.delete();
  f.create();
  await f.write(plain);
  decrypted.set(attachmentId, f.uri);
  return f.uri;
}

/** Delete decrypted copies (called when the Vault locks). */
export function forgetDecrypted() {
  decrypted.clear();
  try { const d = tempFolder(); if (d.exists) d.delete(); } catch { /* ignore */ }
}

/** Encrypt a picked or recorded file for a Vault entry. Returns the ciphertext file and its nonce. */
export async function encryptForVault(key: Uint8Array, attachmentId: string, sourceUri: string): Promise<{ file: File; nonce: string }> {
  const plain = await new File(sourceUri).bytes();
  const enc = encryptFile(key, attachmentId, plain, randomBytes);
  const dir = new Directory(Paths.cache, "vault-out");
  if (!dir.exists) dir.create({ intermediates: true });
  const out = new File(dir, attachmentId);
  if (out.exists) out.delete();
  out.create();
  await out.write(enc.data);
  try { new File(sourceUri).delete(); } catch { /* picker cache files may be read-only */ }
  return { file: out, nonce: enc.nonce };
}

/** Copy a picked or recorded file so the outbox owns it. */
export async function stageFile(sourceUri: string, id: string): Promise<File> {
  const dir = new Directory(Paths.cache, "journal-staging");
  if (!dir.exists) dir.create({ intermediates: true });
  const out = new File(dir, id);
  if (out.exists) out.delete();
  await new File(sourceUri).copy(out);
  return out;
}
