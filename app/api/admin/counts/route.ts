import { NextResponse } from 'next/server';
import { getAdminUser, supabaseService } from '../../../../lib/admin-server';
import { fetchAll, PAID_STATUSES } from '../_lib/fetch-all';
import { loadLowStockThreshold, loadReadyToWearStock } from '../_lib/stock';

// Menu badges and Today-screen counts. The orders table is RLS-gated so
// browser-side counts always returned zero — these run under the service role
// instead.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const threshold = await loadLowStockThreshold();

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
    // "New" = paid and waiting to be fulfilled (shown as "To ship").
    supabaseService.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'paid'),
    // Revenue = money actually received: paid, shipped and delivered.
    fetchAll<{ total: number | null }>((from, to) =>
      supabaseService.from('orders').select('total')
        .in('status', PAID_STATUSES).order('created_at').order('id').range(from, to)),
    // Low stock only means something for ready-to-wear pieces.
    loadReadyToWearStock(threshold),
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
  const lowStock = stock.items;

  return NextResponse.json({
    unreadEnquiries: unreadEnquiries ?? 0,
    newOrders: newOrders ?? 0,
    revenue,
    lowStock,
    lowStockError: stock.error ? 'Could not load low-stock sizes.' : null,
    lowStockThreshold: threshold,
    // null = that number could not be loaded.
    soldOutSizes: stock.error ? null : lowStock.filter(i => i.quantity <= 0).length,
    lowStockSizes: stock.error ? null : lowStock.filter(i => i.quantity > 0).length,
    abandonedCheckouts7d: abandonedError ? null : abandoned7d ?? 0,
  });
}
