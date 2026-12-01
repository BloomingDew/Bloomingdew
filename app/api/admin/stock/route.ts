import { NextResponse } from 'next/server';
import { getAdminUser } from '../../../../lib/admin-server';
import { loadLowStockThreshold, loadReadyToWearStock } from '../_lib/stock';

// Every ready-to-wear size and how many are left, for the Stock screen.
// Made-to-order products hold no stock and never appear. Read-only.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [threshold, stock] = await Promise.all([loadLowStockThreshold(), loadReadyToWearStock()]);
  if (stock.error) return NextResponse.json({ error: stock.error }, { status: 500 });

  return NextResponse.json({ items: stock.items, lowStockThreshold: threshold });
}
