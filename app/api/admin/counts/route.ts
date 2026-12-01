import { NextResponse } from 'next/server';
import { getAdminUser, supabaseService } from '../../../../lib/admin-server';
import { fetchAll, PAID_STATUSES } from '../_lib/fetch-all';

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v);

type StockRow = {
  id: number | string;
  product_id: number;
  size: string;
  quantity: number;
  colour_id: string | null;
  products: One<{ name: string; made_to_order: boolean | null; has_colours: boolean | null; product_colours: { id: string }[] | null }>;
  product_colours: One<{ name: string }>;
};

// Dashboard/topbar counts. The orders table is RLS-gated so browser-side
// counts always returned zero — these run under the service role instead.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: thresholdRow } = await supabaseService
    .from('site_settings').select('value').eq('key', 'low_stock_threshold').maybeSingle();
  const parsedThreshold = Number(thresholdRow?.value);
  const threshold = Number.isFinite(parsedThreshold) && thresholdRow?.value != null && thresholdRow.value !== ''
    ? Math.max(0, parsedThreshold)
    : 3;

  const [
    { count: unreadEnquiries, error: enquiryError },
    { count: newOrders, error: orderError },
    paid,
    stock,
    { count: abandoned7d, error: abandonedError },
  ] = await Promise.all([
    // Newsletter sign-ups are stored as enquiries but need no reply, so they
    // don't count as unread work.
    supabaseService.from('enquiries').select('id', { count: 'exact', head: true })
      .eq('status', 'unread').or('type.is.null,type.neq.newsletter'),
    // "New" = paid and waiting to be fulfilled (shown as "New Order").
    supabaseService.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'paid'),
    // Revenue = money actually received: paid, shipped and delivered.
    fetchAll<{ total: number | null }>((from, to) =>
      supabaseService.from('orders').select('total')
        .in('status', PAID_STATUSES).order('created_at').order('id').range(from, to)),
    // Low stock only means something for ready-to-wear pieces; made-to-order
    // products hold no stock, so their rows are dropped below.
    fetchAll<StockRow>((from, to) =>
      supabaseService.from('product_size_inventory')
        .select('id, product_id, size, quantity, colour_id, products!inner(name, made_to_order, has_colours, product_colours(id)), product_colours(name)')
        .lte('quantity', threshold).gte('quantity', 0)
        .order('id').range(from, to)),
    // Checkouts started in the last 7 days and never completed (Today screen).
    supabaseService.from('abandoned_checkouts').select('id', { count: 'exact', head: true })
      .eq('status', 'started')
      .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()),
  ]);

  const error = enquiryError?.message || orderError?.message || paid.error;
  if (error) return NextResponse.json({ error }, { status: 500 });
  // A low-stock lookup failure shouldn't take the order/enquiry badges down
  // with it; report it alongside the other numbers instead.
  if (stock.error) console.error('[admin/counts] low-stock lookup failed:', stock.error);
  if (abandonedError) console.error('[admin/counts] abandoned-checkout count failed:', abandonedError.message);

  const revenue = paid.data.reduce((sum, o) => sum + (Number(o.total) || 0), 0);

  // One entry per product + colour + size. Rows left over from before a
  // product gained (or lost) colourways no longer drive what is sold, so skip
  // them rather than list the same size twice.
  const seen = new Set<string>();
  const lowStock: { product_id: number; name: string; colour: string | null; size: string; quantity: number }[] = [];
  for (const row of stock.error ? [] : stock.data) {
    const product = one(row.products);
    if (!product || product.made_to_order) continue;
    // Same rule as the product editor: colour stock applies only when colour
    // variants are switched on and at least one colour exists.
    const usesColours = !!product.has_colours && (product.product_colours?.length ?? 0) > 0;
    if (usesColours !== (row.colour_id !== null)) continue;
    const key = `${row.product_id}::${row.colour_id ?? 'none'}::${row.size}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lowStock.push({
      product_id: row.product_id,
      name: product.name,
      colour: one(row.product_colours)?.name ?? null,
      size: row.size,
      quantity: Number(row.quantity) || 0,
    });
  }
  lowStock.sort((a, b) => a.name.localeCompare(b.name) || (a.colour ?? '').localeCompare(b.colour ?? '') || a.size.localeCompare(b.size, undefined, { numeric: true }));

  return NextResponse.json({
    unreadEnquiries: unreadEnquiries ?? 0,
    newOrders: newOrders ?? 0,
    revenue,
    lowStock,
    lowStockError: stock.error ? 'Could not load low-stock sizes.' : null,
    lowStockThreshold: threshold,
    // Added for the Today screen. null = that number could not be loaded.
    soldOutSizes: stock.error ? null : lowStock.filter(i => i.quantity <= 0).length,
    lowStockSizes: stock.error ? null : lowStock.filter(i => i.quantity > 0).length,
    abandonedCheckouts7d: abandonedError ? null : abandoned7d ?? 0,
  });
}
