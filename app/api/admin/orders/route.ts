import { NextRequest, NextResponse } from 'next/server';
import { getAdminUser, getAdmin, supabaseService } from '../../../../lib/admin-server';
import { logActivity } from '../../../../lib/activity';
import { escapeLike } from '../../../../lib/orders-server';
import { fetchAll, ORDER_STATUSES } from '../_lib/fetch-all';

// Admin orders access. RLS gives orders no client write policy and gates
// selects on the customer's own rows, so the admin list and status updates
// must run here under the service role.

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

const PER_PAGE = 25;

// GET — paginated list with search + status filter.
//   ?page=1&q=jane&status=paid          (all optional)
//   ?id=<uuid>                          (single order, for the packing slip)
export async function GET(req: NextRequest) {
  if (!(await getAdminUser())) return unauthorized();

  const params = req.nextUrl.searchParams;

  const id = params.get('id');
  if (id) {
    const { data, error } = await supabaseService.from('orders').select('*').eq('id', id).single();
    if (error || !data) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    return NextResponse.json({ order: data });
  }

  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = (params.get('q') || '').trim();
  const status = params.get('status') || '';
  const offset = (page - 1) * PER_PAGE;

  let query = supabaseService
    .from('orders')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id');

  if (status && ORDER_STATUSES.includes(status)) query = query.eq('status', status);

  if (q) {
    // Looks like an order reference (the admin shows the first 8 uuid chars)?
    // uuid columns don't support ilike, so prefix-match ids in the route.
    const looksLikeRef = /^[0-9a-fA-F-]{4,}$/.test(q) && !q.includes('@');
    if (looksLikeRef) {
      const { data: idRows } = await fetchAll<{ id: string }>((from, to) =>
        supabaseService.from('orders').select('id')
          .order('created_at', { ascending: false }).order('id').range(from, to));
      const matching = idRows
        .map(r => r.id as string)
        .filter(oid => oid.toLowerCase().startsWith(q.toLowerCase()));
      if (matching.length > 0) {
        query = query.in('id', matching.slice(0, 100));
      } else {
        const safeQ = escapeLike(q);
        query = query.or(`customer_name.ilike.%${safeQ}%,customer_email.ilike.%${safeQ}%`);
      }
    } else {
      const safeQ = escapeLike(q);
        query = query.or(`customer_name.ilike.%${safeQ}%,customer_email.ilike.%${safeQ}%`);
    }
  }

  const { data, count, error } = await query.range(offset, offset + PER_PAGE - 1);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Whole-table counts per status for the stat cards (the page itself only
  // holds 25 rows, so counting client-side under-reports).
  const countResults = await Promise.all(ORDER_STATUSES.map(s =>
    supabaseService.from('orders').select('id', { count: 'exact', head: true }).eq('status', s)));
  const statusCounts: Record<string, number> | null = countResults.some(r => r.error)
    ? null
    : Object.fromEntries(ORDER_STATUSES.map((s, i) => [s, countResults[i].count ?? 0]));

  return NextResponse.json({
    orders: data ?? [],
    statusCounts,
    total: count ?? 0,
    page,
    perPage: PER_PAGE,
  });
}

// PATCH — single: { id, status?|notes?|tracking_number?|tracking_url? }
//         bulk:   { ids: string[], status }
// Returns `changed`: the ids whose status actually changed, so the caller
// only emails customers whose order really moved (e.g. to "shipped").
export async function PATCH(req: NextRequest) {
  const admin = await getAdmin();
  if (!admin) return unauthorized();
  const adminEmail = admin.user.email;

  const body = await req.json();
  const validStatus = (s: unknown): s is string => typeof s === 'string' && ORDER_STATUSES.includes(s);
  const badStatus = () => NextResponse.json(
    { error: `Status must be one of: ${ORDER_STATUSES.join(', ')}.` }, { status: 400 },
  );

  if (Array.isArray(body.ids)) {
    if (!validStatus(body.status)) return badStatus();
    const ids = body.ids.filter((v: unknown): v is string => typeof v === 'string' && v.length > 0);
    if (ids.length === 0 || ids.length > 200) {
      return NextResponse.json({ error: 'Select between 1 and 200 orders.' }, { status: 400 });
    }
    const { data: changedRows, error } = await supabaseService
      .from('orders').update({ status: body.status }).in('id', ids).neq('status', body.status).select('id');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const changed = (changedRows || []).map(r => r.id as string);
    logActivity({ adminEmail, action: 'status', entity: 'order', entityId: ids.join(','), details: { status: body.status, bulk: true } });
    return NextResponse.json({ success: true, changed });
  }

  const { id, ...rest } = body;
  if (!id || typeof id !== 'string') return NextResponse.json({ error: 'id is required.' }, { status: 400 });

  const limits = { notes: 5000, tracking_number: 200, tracking_url: 1000 } as const;
  const updates: Record<string, string> = {};
  if (rest.status !== undefined) {
    if (!validStatus(rest.status)) return badStatus();
    updates.status = rest.status;
  }
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    if (rest[key] === undefined) continue;
    if (typeof rest[key] !== 'string') {
      return NextResponse.json({ error: `${key} must be text.` }, { status: 400 });
    }
    updates[key] = rest[key].slice(0, limits[key]);
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }

  const { data: updated, error } = await supabaseService
    .from('orders').update(updates).eq('id', id).select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!updated || updated.length === 0) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }
  if (updates.status) {
    logActivity({ adminEmail, action: 'status', entity: 'order', entityId: id, details: { status: updates.status } });
  }
  return NextResponse.json({ success: true });
}
