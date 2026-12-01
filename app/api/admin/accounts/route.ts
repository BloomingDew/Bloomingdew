import { NextRequest, NextResponse } from 'next/server';
import { getAdminUser, supabaseService } from '../../../../lib/admin-server';

// Sign-up accounts (everyone who registered on the site, whether or not they
// have ordered), newest pages as Supabase returns them. Admin only: the list
// comes from the auth admin API under the service role, which the browser can
// never call. Read-only.
//
//   ?page=1   (50 per page)

const PER_PAGE = 50;

export async function GET(req: NextRequest) {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const page = Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get('page')) || 1));

  const { data, error } = await supabaseService.auth.admin.listUsers({ page, perPage: PER_PAGE });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const users = data.users ?? [];
  const ids = users.map(u => u.id);
  const emails = [...new Set(users.map(u => u.email?.trim().toLowerCase()).filter((e): e is string => !!e))];

  // Orders placed by these accounts: signed-in orders carry user_id; guest
  // orders made with the same address are matched by email. Counted once each.
  const ordersByUser = new Map<string, Set<string>>();
  const ordersByEmail = new Map<string, Set<string>>();
  let ordersError: string | null = null;
  if (ids.length > 0) {
    const [byId, byEmail] = await Promise.all([
      supabaseService.from('orders').select('id, user_id').in('user_id', ids).limit(5000),
      emails.length > 0
        ? supabaseService.from('orders').select('id, customer_email').in('customer_email', emails).limit(5000)
        : Promise.resolve({ data: [], error: null }),
    ]);
    ordersError = byId.error?.message || byEmail.error?.message || null;
    for (const o of (byId.data ?? []) as { id: string; user_id: string | null }[]) {
      if (!o.user_id) continue;
      if (!ordersByUser.has(o.user_id)) ordersByUser.set(o.user_id, new Set());
      ordersByUser.get(o.user_id)!.add(o.id);
    }
    for (const o of (byEmail.data ?? []) as { id: string; customer_email: string | null }[]) {
      const key = o.customer_email?.trim().toLowerCase();
      if (!key) continue;
      if (!ordersByEmail.has(key)) ordersByEmail.set(key, new Set());
      ordersByEmail.get(key)!.add(o.id);
    }
  }

  const accounts = users.map(u => {
    const email = u.email ?? '';
    const orderIds = new Set<string>([
      ...(ordersByUser.get(u.id) ?? []),
      ...(ordersByEmail.get(email.trim().toLowerCase()) ?? []),
    ]);
    return {
      id: u.id,
      email,
      created_at: u.created_at,
      last_sign_in_at: u.last_sign_in_at ?? null,
      // null = the order lookup failed, so the number is unknown (not zero).
      orders: ordersError ? null : orderIds.size,
    };
  });

  const total = typeof data.total === 'number' ? data.total : null;
  return NextResponse.json({
    accounts,
    page,
    perPage: PER_PAGE,
    total,
    hasMore: total !== null ? page * PER_PAGE < total : users.length === PER_PAGE,
    ordersError: ordersError ? 'Could not count orders for these accounts.' : null,
  });
}
