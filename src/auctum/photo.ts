/**
 * Tray photos: shrink on the phone, fingerprint, store encrypted.
 * The SHA-256 of the stored JPEG is what the evidence chain records.
 */
import { digestBytesHex } from "@/field/chain";
import { photoVault } from "./deviceVault";

export type StoredPhoto = { sha256: string; width: number; height: number; bytes: number };

const MAX_EDGE = 1600;

export async function preparePhoto(file: File): Promise<{ photo: StoredPhoto; previewUrl: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the photo."))), "image/jpeg", 0.85),
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sha256 = await digestBytesHex(bytes);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await photoVault().write(sha256, { mime: "image/jpeg", b64: btoa(bin) });
  return { photo: { sha256, width, height, bytes: bytes.length }, previewUrl: URL.createObjectURL(blob) };
}

/** Load a stored photo back, checking it still matches its fingerprint. */
export async function loadPhoto(sha256: string): Promise<Blob | null> {
  const r = await photoVault().read<{ mime: string; b64: string }>(sha256);
  if (r.status !== "ok") return null;
  const bytes = Uint8Array.from(atob(r.value.b64), (c) => c.charCodeAt(0));
  if ((await digestBytesHex(bytes)) !== sha256) return null;
  return new Blob([bytes], { type: r.value.mime });
}

/** Kept for Intake QC call sites. */
export const prepareTrayPhoto = preparePhoto;
