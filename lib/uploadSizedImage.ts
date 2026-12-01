'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { SIZED_WIDTHS, sizedPath, storagePathsForUrl } from './sized-images';
import { compressImage } from './compressImage';

const BUCKET = 'product-image';
const JPEG_QUALITY = 0.82;
// The paths are unique per upload and never rewritten, so browsers and the CDN
// may keep them for a year.
const CACHE_SECONDS = '31536000';

export type UploadedImage = { url: string; paths: string[] };

function newId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function renderJpeg(bitmap: ImageBitmap, width: number): Promise<Blob | null> {
  // Never upscale: a 900px original still gets a "1200" file, but at 900px.
  const scale = Math.min(1, width / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // JPEG has no transparency; without this a transparent PNG turns black.
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
}

// Upload one photo as a set of ready-made sizes and return the URL to store.
// If the browser cannot decode the file (HEIC in some browsers), falls back to
// a single flat upload, which the storefront resizes through Supabase instead.
// Throws with a readable message when the upload itself fails.
export async function uploadSizedImage(client: SupabaseClient, file: File): Promise<UploadedImage> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = null;
  }

  if (!bitmap) {
    const compressed = await compressImage(file);
    const ext = compressed.name.split('.').pop()?.toLowerCase() || 'jpg';
    const path = `${newId()}.${ext}`;
    const { error } = await client.storage.from(BUCKET).upload(path, compressed, { cacheControl: CACHE_SECONDS });
    if (error) throw new Error(error.message);
    return { url: client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, paths: [path] };
  }

  const id = newId();
  const uploaded: string[] = [];
  try {
    for (const width of SIZED_WIDTHS) {
      const blob = await renderJpeg(bitmap, width);
      if (!blob) throw new Error('Could not prepare the photo in this browser.');
      const path = sizedPath(id, width);
      const { error } = await client.storage.from(BUCKET).upload(path, blob, {
        contentType: 'image/jpeg',
        cacheControl: CACHE_SECONDS,
      });
      if (error) throw new Error(error.message);
      uploaded.push(path);
    }
  } catch (err) {
    // Don't leave a half-uploaded set behind.
    if (uploaded.length > 0) await client.storage.from(BUCKET).remove(uploaded);
    throw err;
  } finally {
    bitmap.close();
  }

  const largest = sizedPath(id, SIZED_WIDTHS[SIZED_WIDTHS.length - 1]);
  return { url: client.storage.from(BUCKET).getPublicUrl(largest).data.publicUrl, paths: uploaded };
}

// Remove every size of a photo, given the URL stored for it.
export async function removeImageByUrl(client: SupabaseClient, url: string): Promise<string | null> {
  const paths = storagePathsForUrl(url);
  if (paths.length === 0) return null;
  const { error } = await client.storage.from(BUCKET).remove(paths);
  return error ? error.message : null;
}
