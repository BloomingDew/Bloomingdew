// Supabase/PostgREST silently caps a select at 1000 rows. Admin totals, exports
// and lists must see every row, so page through with .range() until a short
// page comes back. The query passed in MUST have a stable order (include a
// unique column such as id as the final tiebreaker) or rows can repeat/skip.

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

const PAGE_SIZE = 1000;
// Safety stop so a runaway query can't loop forever (200k rows).
const MAX_PAGES = 200;

export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<{ data: T[]; error: string | null }> {
  const all: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const from = i * PAGE_SIZE;
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) return { data: all, error: error.message };
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return { data: all, error: null };
}

// Statuses that mean money was actually received.
export const PAID_STATUSES = ['paid', 'shipped', 'delivered'];
export const ORDER_STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];
