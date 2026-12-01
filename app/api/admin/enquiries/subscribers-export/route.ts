import { NextResponse } from 'next/server';
import { getAdminUser, supabaseService } from '../../../../../lib/admin-server';
import { fetchAll } from '../../_lib/fetch-all';

// CSV export of newsletter subscribers (enquiries of type "newsletter"), one
// row per email address with the date they first signed up. Opens as a download.
export async function GET() {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Oldest first, so the first row seen for an address is its first sign-up.
  const { data, error } = await fetchAll<{ email: string | null; created_at: string }>((from, to) =>
    supabaseService
      .from('enquiries')
      .select('email, created_at')
      .eq('type', 'newsletter')
      .order('created_at', { ascending: true })
      .order('id')
      .range(from, to));
  if (error) return NextResponse.json({ error }, { status: 500 });

  // Visitor-typed text can start with = + - @ tab or CR, which Excel/Sheets
  // would run as a formula. Prefix those with an apostrophe so they open as
  // plain text (same rule as the orders export).
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const seen = new Set<string>();
  const rows: string[] = [];
  for (const row of data) {
    const email = row.email?.trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push([email, new Date(row.created_at).toISOString().slice(0, 10)].map(esc).join(','));
  }
  // Newest first, like the screen.
  rows.reverse();

  const csv = ['Email,Signed up', ...rows].join('\n');
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bloomingdew-subscribers-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
