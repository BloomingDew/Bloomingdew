// Ready-made photo sizes.
//
// Supabase bills "image transformations" per distinct photo resized in a
// billing period, and the Pro plan includes 100. With ~250 product photos the
// site blew through that within days of every cycle, and an exceeded quota can
// stop photos loading altogether. So photos are no longer resized on the fly:
// the admin upload creates each size once and the storefront picks the nearest.
//
// Layout in the `product-image` bucket:
//   sized/<id>/400.jpg  800.jpg  1200.jpg  1600.jpg
// The URL saved in the database is the 1600 one. Photos uploaded before this
// existed keep their flat path and are still resized by Supabase until the
// one-time conversion (scripts/backfill-sized-images.mjs) has been run.
//
// Pure functions only: this file is imported by the next/image loader, by
// server routes and by client components.

export const SIZED_WIDTHS = [400, 800, 1200, 1600] as const;
export const SIZED_PREFIX = 'sized/';
const BUCKET_MARKER = '/product-image/';
const SIZED_URL = /\/product-image\/sized\/([A-Za-z0-9_-]+)\/(\d+)\.jpg(\?.*)?$/;

export function isSizedUrl(url: string): boolean {
  return SIZED_URL.test(url);
}

// The smallest ready-made width that still covers what the browser asked for.
export function pickSizedWidth(requested: number): number {
  return SIZED_WIDTHS.find(w => w >= requested) ?? SIZED_WIDTHS[SIZED_WIDTHS.length - 1];
}

// Swap the width segment of a sized URL. Returns the input untouched for any
// other URL, so callers can pass every photo through it.
export function sizedVariantUrl(url: string, requested: number): string {
  const match = url.match(SIZED_URL);
  if (!match) return url;
  return url.replace(SIZED_URL, `/product-image/sized/${match[1]}/${pickSizedWidth(requested)}.jpg`);
}

export function sizedPath(id: string, width: number): string {
  return `${SIZED_PREFIX}${id}/${width}.jpg`;
}

// Every storage object behind a photo URL: four for a sized photo, one for an
// older flat one. Use this for deletes so no size is left behind.
export function storagePathsForUrl(url: string): string[] {
  const sized = url.match(SIZED_URL);
  if (sized) return SIZED_WIDTHS.map(w => sizedPath(sized[1], w));
  const idx = url.indexOf(BUCKET_MARKER);
  if (idx === -1) return [];
  const path = url.slice(idx + BUCKET_MARKER.length).split('?')[0];
  return path ? [path] : [];
}
