import { NextRequest, NextResponse } from 'next/server';
import { getAdmin, getAdminUser, supabaseService } from '../../../../lib/admin-server';

// Admin product_images writes (RLS select-only for browser clients).

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

const MAX_IMAGES = 12;

const storagePathFromUrl = (url: string): string | null => {
  const marker = '/product-image/';
  const idx = url.indexOf(marker);
  return idx !== -1 ? url.slice(idx + marker.length) : null;
};

// POST — insert one image row, returns the created row.
export async function POST(req: NextRequest) {
  if (!(await getAdminUser())) return unauthorized();

  const { productId, url, altText, position, colourId } = await req.json();
  if (!productId || !url) {
    return NextResponse.json({ error: 'productId and url are required.' }, { status: 400 });
  }

  // Enforce the per-product photo cap here, and work out the next position
  // from what is actually saved — a multi-file upload from the browser sends
  // every file with the same stale count otherwise.
  const { data: existing, error: existingError } = await supabaseService
    .from('product_images').select('position').eq('product_id', Number(productId));
  if (existingError) return NextResponse.json({ error: existingError.message }, { status: 500 });
  if ((existing?.length ?? 0) >= MAX_IMAGES) {
    return NextResponse.json({ error: `Maximum ${MAX_IMAGES} images per product.` }, { status: 400 });
  }
  const nextPosition = (existing || []).reduce((max, r) => Math.max(max, Number(r.position) || 0), -1) + 1;

  const row: Record<string, unknown> = {
    product_id: Number(productId), url, alt_text: altText || '',
    position: typeof position === 'number' ? Math.max(position, nextPosition) : nextPosition,
  };
  if (colourId) row.colour_id = colourId;

  const { data, error } = await supabaseService.from('product_images').insert(row).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ image: data });
}

// PATCH — { positions: [{ id, position }] } reorder,
//       or { id, colourId } to tag a photo with a colourway (null = shown for
//       every colour / used as the fallback).
export async function PATCH(req: NextRequest) {
  if (!(await getAdminUser())) return unauthorized();

  const body = await req.json();

  if (body.id !== undefined && 'colourId' in body) {
    const colourId = body.colourId ?? null;
    const { error } = await supabaseService
      .from('product_images')
      .update({ colour_id: colourId })
      .eq('id', body.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  const { positions } = body;
  if (!Array.isArray(positions)) {
    return NextResponse.json({ error: 'positions array is required.' }, { status: 400 });
  }

  const results = await Promise.all(
    positions.map((p: { id: number; position: number }) =>
      supabaseService.from('product_images').update({ position: p.position }).eq('id', p.id),
    ),
  );
  const failed = results.find(r => r.error)?.error;
  if (failed) return NextResponse.json({ error: failed.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

// DELETE — { id }. Owner-only. Deletes the row, then its storage file. The
// storage path comes from the deleted row itself — never from the request —
// so this can't be used to remove arbitrary files from the bucket.
export async function DELETE(req: NextRequest) {
  const admin = await getAdmin();
  if (!admin) return unauthorized();
  if (admin.role !== 'owner') {
    return NextResponse.json({ error: 'Only the owner can delete photos.' }, { status: 403 });
  }

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: 'id is required.' }, { status: 400 });

  const { data: deleted, error } = await supabaseService
    .from('product_images').delete().eq('id', id).select('url');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!deleted || deleted.length === 0) {
    return NextResponse.json({ error: 'Photo not found.' }, { status: 404 });
  }

  const url = deleted[0].url as string | null;
  const path = url ? storagePathFromUrl(url) : null;
  let warning: string | undefined;
  if (url && path) {
    // Keep the file if another product photo still points at it.
    const { count, error: countError } = await supabaseService
      .from('product_images').select('id', { count: 'exact', head: true }).eq('url', url);
    if (!countError && (count ?? 0) === 0) {
      const { error: storageError } = await supabaseService.storage.from('product-image').remove([path]);
      if (storageError) {
        console.error('[product-images] storage cleanup failed:', storageError.message);
        warning = 'Photo removed from the product, but its file could not be deleted from storage.';
      }
    }
  }

  return NextResponse.json({ success: true, warning });
}
