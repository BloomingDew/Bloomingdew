import { NextRequest, NextResponse } from 'next/server';
import { getAdmin, getAdminUser, supabaseService } from '../../../../lib/admin-server';
import { logActivity } from '../../../../lib/activity';

// Admin product_colours writes via the service role.

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

// POST — add a colour, returns the created row.
export async function POST(req: NextRequest) {
  if (!(await getAdminUser())) return unauthorized();

  const { productId, name, hexCode, displayOrder } = await req.json();
  if (!productId || !name) {
    return NextResponse.json({ error: 'productId and name are required.' }, { status: 400 });
  }

  const { data, error } = await supabaseService.from('product_colours').insert({
    product_id: Number(productId), name, hex_code: hexCode || '#000000',
    display_order: displayOrder ?? 0, is_available: true,
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ colour: data });
}

// DELETE — { id }. Owner-only. Removes the colour and (by cascade) its stock
// rows. Photos tagged with the colour are KEPT and become untagged — neither
// the image rows nor the storage files are deleted.
export async function DELETE(req: NextRequest) {
  const admin = await getAdmin();
  if (!admin) return unauthorized();
  if (admin.role !== 'owner') {
    return NextResponse.json({ error: 'Only the owner can delete colours.' }, { status: 403 });
  }

  const { id } = await req.json();
  if (!id || typeof id !== 'string') {
    return NextResponse.json({ error: 'id is required.' }, { status: 400 });
  }

  const { data: colour, error: findError } = await supabaseService
    .from('product_colours').select('id, product_id, name').eq('id', id).maybeSingle();
  if (findError) return NextResponse.json({ error: findError.message }, { status: 500 });
  if (!colour) return NextResponse.json({ error: 'Colour not found.' }, { status: 404 });

  // Untag explicitly rather than relying only on the foreign key's
  // ON DELETE SET NULL, so the photos survive whatever the constraint says.
  const { error: untagError } = await supabaseService
    .from('product_images').update({ colour_id: null }).eq('colour_id', id);
  if (untagError) return NextResponse.json({ error: untagError.message }, { status: 500 });

  const { error } = await supabaseService.from('product_colours').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // The colour's stock rows went with it; keep the product's stock total honest.
  const { error: refreshError } = await supabaseService
    .rpc('refresh_product_stock_total', { p_product_id: colour.product_id });
  if (refreshError) console.error('[product-colours] stock total refresh failed:', refreshError.message);

  logActivity({
    adminEmail: admin.user.email, action: 'delete', entity: 'product_colour',
    entityId: id, details: { name: colour.name, product_id: colour.product_id },
  });
  return NextResponse.json({ success: true });
}
