import { NextResponse } from 'next/server';
import { getAdminUser, supabaseService } from '../../../../lib/admin-server';
import { fetchAll, PAID_STATUSES } from '../_lib/fetch-all';

type OrderRow = {
  total: number | null;
  status: string;
  created_at: string;
};

// Headline sales numbers for the Today screen: the last 30 days against the
// 30 days before. All numbers count only orders that were paid for: paid,
// shipped or delivered.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const since = new Date();
  since.setDate(since.getDate() - 60);

  // Page through the window — a plain select stops at 1000 rows.
  const { data, error } = await fetchAll<OrderRow>((from, to) =>
    supabaseService
      .from('orders')
      .select('total, status, created_at')
      .gte('created_at', since.toISOString())
      .order('created_at')
      .order('id')
      .range(from, to));
  if (error) return NextResponse.json({ error }, { status: 500 });

  const orders = data.filter(o => PAID_STATUSES.includes(o.status));

  // This 30 days vs previous 30 days
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  let current = 0, currentOrders = 0, previous = 0, previousOrders = 0;
  for (const o of orders) {
    const t = new Date(o.created_at);
    if (t >= cutoff) { current += Number(o.total) || 0; currentOrders += 1; }
    else { previous += Number(o.total) || 0; previousOrders += 1; }
  }

  return NextResponse.json({
    revenue30d: current,
    orders30d: currentOrders,
    prevRevenue30d: previous,
    prevOrders30d: previousOrders,
    avgOrderValue: currentOrders > 0 ? current / currentOrders : 0,
  });
}
