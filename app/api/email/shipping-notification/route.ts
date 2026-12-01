import { NextRequest, NextResponse } from 'next/server';
import { getResend, FROM_EMAIL, buildEmail } from '../../../../lib/email';
import { getAdminUser, supabaseService } from '../../../../lib/admin-server';

type OrderRow = {
  id: string;
  customer_name: string | null;
  customer_email: string | null;
  status: string;
  items: { name?: string; size?: string; colour?: string | null; quantity?: number }[] | null;
  tracking_number: string | null;
  tracking_url: string | null;
};

// POST — { orderId, trackingNumber?, trackingUrl? }
//
// Sends the "your order has shipped" email for one order. The recipient and
// the item list come from the order row, never from the request, so an admin
// session (owner or staff) can only ever mail the customer of a real order
// that is marked shipped. Tracking values in the body are optional overrides
// for what the admin has just typed; otherwise the saved ones are used.
export async function POST(req: NextRequest) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { orderId, trackingNumber, trackingUrl } = await req.json();
    if (typeof orderId !== 'string' || !orderId) {
      return NextResponse.json({ error: 'orderId is required.' }, { status: 400 });
    }

    const { data, error: orderError } = await supabaseService
      .from('orders')
      .select('id, customer_name, customer_email, status, items, tracking_number, tracking_url')
      .eq('id', orderId)
      .maybeSingle();
    if (orderError) return NextResponse.json({ error: orderError.message }, { status: 500 });
    const order = data as OrderRow | null;
    if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    if (order.status !== 'shipped') {
      return NextResponse.json({ error: 'The order is not marked as shipped.' }, { status: 409 });
    }
    if (!order.customer_email) {
      return NextResponse.json({ error: 'This order has no customer email address.' }, { status: 422 });
    }

    const number = typeof trackingNumber === 'string' && trackingNumber.trim()
      ? trackingNumber.trim().slice(0, 200)
      : (order.tracking_number || '').trim();
    const rawUrl = typeof trackingUrl === 'string' && trackingUrl.trim()
      ? trackingUrl.trim().slice(0, 1000)
      : (order.tracking_url || '').trim();
    // Only allow real web links in the tracking line.
    const safeTrackingUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : null;

    const itemsList = (order.items || [])
      .map(i => `• ${i?.name ?? ''} (${i?.colour ? `${i.colour}, ` : ''}Size ${i?.size ?? ''}) x${i?.quantity ?? 1}`)
      .join('\n');
    const trackingInfo = number
      ? `Your tracking number is: ${number}${safeTrackingUrl ? `\nTrack your order here: ${safeTrackingUrl}` : ''}`
      : '';

    const email = await buildEmail('shipping-notification', {
      '{{customerName}}': order.customer_name || 'there',
      '{{items}}': itemsList,
      '{{trackingInfo}}': trackingInfo,
    });

    if (!email) {
      return NextResponse.json({ error: 'The shipping email template is missing.' }, { status: 404 });
    }

    // Resend reports most failures in the returned `error` rather than by
    // throwing, so check it — otherwise a failed send looks like a success.
    const { error: sendError } = await getResend().emails.send({
      from: FROM_EMAIL,
      to: order.customer_email,
      subject: email.subject,
      html: email.html,
    });
    if (sendError) {
      console.error('Shipping notification email error:', sendError);
      return NextResponse.json({ error: 'The email provider rejected the shipping email.' }, { status: 502 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Shipping notification email error:', err);
    return NextResponse.json({ error: 'Failed to send the shipping email.' }, { status: 500 });
  }
}
