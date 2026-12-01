import { getAdminUser, supabaseService } from '../../../../../lib/admin-server';
import { NextResponse } from 'next/server';
import { fetchAll } from '../../_lib/fetch-all';

// CSV export of all orders, newest first. Opens as a download.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  type Row = {
    id: string; created_at: string; customer_name: string | null; customer_email: string | null;
    customer_phone: string | null;
    shipping_address: { city?: string; country?: string } | null;
    items: { name?: string; size?: string; colour?: string | null; quantity?: number }[] | null;
    subtotal: number | null; shipping_cost: number | null; total: number | null; status: string;
    payment_provider: string | null; tracking_number: string | null;
  };
  // Page through every order — a plain select stops at 1000 rows.
  const { data, error } = await fetchAll<Row>((from, to) =>
    supabaseService
      .from('orders')
      .select('id, created_at, customer_name, customer_email, customer_phone, shipping_address, items, subtotal, shipping_cost, total, status, payment_provider, tracking_number')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to));
  if (error) return NextResponse.json({ error }, { status: 500 });

  // Customer-typed text (names, addresses) can start with = + - @ tab or CR,
  // which Excel/Sheets would run as a formula. Prefix those with an apostrophe
  // so they open as plain text. Numbers are left alone.
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const header = [
    'Order', 'Date', 'Customer', 'Email', 'Phone', 'City', 'Country',
    'Items', 'Subtotal', 'Shipping', 'Total', 'Status', 'Provider', 'Tracking',
  ].join(',');

  const rows = data.map(o => {
    const items = (o.items || [])
      .map(i => `${i.name} (${i.colour ? `${i.colour}, ` : ''}${i.size}) x${i.quantity}`)
      .join('; ');
    return [
      o.id.slice(0, 8).toUpperCase(),
      new Date(o.created_at).toISOString().slice(0, 10),
      o.customer_name, o.customer_email, o.customer_phone,
      o.shipping_address?.city, o.shipping_address?.country,
      items, o.subtotal, o.shipping_cost, o.total, o.status,
      o.payment_provider, o.tracking_number,
    ].map(esc).join(',');
  });

  const csv = [header, ...rows].join('\n');
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bloomingdew-orders-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
