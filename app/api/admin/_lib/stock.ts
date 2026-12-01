import { supabaseService } from '../../../../lib/admin-server';
import { fetchAll } from './fetch-all';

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

export type StockItem = { product_id: number; name: string; colour: string | null; size: string; quantity: number };

// The low-stock alert level from Settings (default 3).
export async function loadLowStockThreshold(): Promise<number> {
  const { data: thresholdRow } = await supabaseService
    .from('site_settings').select('value').eq('key', 'low_stock_threshold').maybeSingle();
  const parsed = Number(thresholdRow?.value);
  return Number.isFinite(parsed) && thresholdRow?.value != null && thresholdRow.value !== ''
    ? Math.max(0, parsed)
    : 3;
}

// Stock held for ready-to-wear pieces, one entry per product + colour + size.
// Made-to-order products hold no stock, so their rows are dropped. Pass
// maxQuantity to load only the sizes at or below that level.
export async function loadReadyToWearStock(maxQuantity?: number): Promise<{ items: StockItem[]; error: string | null }> {
  const stock = await fetchAll<StockRow>((from, to) => {
    let query = supabaseService.from('product_size_inventory')
      .select('id, product_id, size, quantity, colour_id, products!inner(name, made_to_order, has_colours, product_colours(id)), product_colours(name)')
      .gte('quantity', 0);
    if (maxQuantity !== undefined) query = query.lte('quantity', maxQuantity);
    return query.order('id').range(from, to);
  });
  if (stock.error) return { items: [], error: stock.error };

  // Rows left over from before a product gained (or lost) colourways no longer
  // drive what is sold, so skip them rather than list the same size twice.
  const seen = new Set<string>();
  const items: StockItem[] = [];
  for (const row of stock.data) {
    const product = one(row.products);
    if (!product || product.made_to_order) continue;
    // Same rule as the product editor: colour stock applies only when colour
    // variants are switched on and at least one colour exists.
    const usesColours = !!product.has_colours && (product.product_colours?.length ?? 0) > 0;
    if (usesColours !== (row.colour_id !== null)) continue;
    const key = `${row.product_id}::${row.colour_id ?? 'none'}::${row.size}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      product_id: row.product_id,
      name: product.name,
      colour: one(row.product_colours)?.name ?? null,
      size: row.size,
      quantity: Number(row.quantity) || 0,
    });
  }
  items.sort((a, b) => a.name.localeCompare(b.name) || (a.colour ?? '').localeCompare(b.colour ?? '') || a.size.localeCompare(b.size, undefined, { numeric: true }));
  return { items, error: null };
}
