import { NextRequest, NextResponse } from 'next/server';
import { sendOrderConfirmationEmail } from '../../../../lib/email';
import { getAdmin } from '../../../../lib/admin-server';

// Customer confirmation emails are sent server-side by /api/orders/create.
// This HTTP endpoint remains only for admin-triggered resends and is therefore
// restricted to authenticated admins (previously it was an open send-as-Bloomingdew relay).
// The recipient and contents come from the request body, so it is owner-only:
// a staff account must not be able to send branded mail to arbitrary addresses.
export async function POST(req: NextRequest) {
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (admin.role !== 'owner') {
    return NextResponse.json({ error: 'Only the owner can resend confirmation emails.' }, { status: 403 });
  }

  try {
    const { customerName, customerEmail, items, orderTotal, shipping } = await req.json();
    const ok = await sendOrderConfirmationEmail({ customerName, customerEmail, items, orderTotal, shipping });
    if (!ok) return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Order confirmation email error:', err);
    return NextResponse.json({ error: 'Failed to send the confirmation email.' }, { status: 500 });
  }
}
