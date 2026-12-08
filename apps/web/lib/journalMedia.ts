"use client";

import { decryptFile } from "@lluvia/vault-crypto";

export const MAX_PHOTO_EDGE = 2560;
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

export interface PreparedPhoto { blob: Blob; width: number; height: number; mimeType: string }

/**
 * Resize and re-encode a photo on the device before it leaves it (spec §13.5): smaller uploads, and
 * drawing to a canvas drops EXIF/GPS metadata. The server re-encodes again, so this is belt and braces.
 * If the browser can't decode the format (e.g. some HEIC files), the original is sent and the server
 * explains whether it can be used.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a photo (JPEG, PNG or WebP).");
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    if (blob) return { blob, width, height, mimeType: "image/jpeg" };
  } catch { /* fall through to the original file */ }
  if (file.size > MAX_PHOTO_BYTES) throw new Error("Photos can be up to 25 MB.");
  return { blob: file, width: 0, height: 0, mimeType: file.type };
}

export const blobBytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

const decrypted = new Map<string, string>();

/** Download a Vault file, decrypt it on this device and return an object URL (cached for this tab). */
export async function decryptedObjectUrl(key: Uint8Array, attachmentId: string, url: string, nonce: string,
                                         mimeType: string): Promise<string> {
  const hit = decrypted.get(attachmentId);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) throw new Error("The file couldn't be downloaded.");
  const plain = decryptFile(key, attachmentId, new Uint8Array(await res.arrayBuffer()), nonce);
  const objectUrl = URL.createObjectURL(new Blob([plain as BlobPart], { type: mimeType }));
  decrypted.set(attachmentId, objectUrl);
  return objectUrl;
}

/** Forget decrypted previews (on Vault lock). */
export function forgetDecrypted() {
  for (const u of decrypted.values()) URL.revokeObjectURL(u);
  decrypted.clear();
}

export function preferredAudioType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}
