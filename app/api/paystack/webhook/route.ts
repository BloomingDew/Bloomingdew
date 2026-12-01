import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { finalizePaystackCharge } from '../../../../lib/orders-server';
import { sendTikTokEvent } from '../../../../lib/tiktok-server';

// Needs the Node runtime: raw body + crypto for signature verification.
export const runtime = 'nodejs';

// Paystack webhook — the safety net for every payment where the customer's
// browser never comes back to /api/paystack/callback: bank transfer and USSD
// payments that complete minutes later, closed tabs, dropped connections.
// Without it those customers pay and no order exists.
//
// SETUP: Paystack dashboard -> Settings -> API Keys & Webhooks -> Webhook URL
//   https://<your-domain>/api/paystack/webhook
// (set it for both test and live mode). No extra secret is needed: Paystack
// signs each event with the account's secret key.
//
// Responses: 200 = handled, do not resend. 5xx = try again later (Paystack
// retries failed deliveries). Finalizing is idempotent on the reference, so a
// retry — or this racing the redirect callback — never creates a second order.
export async function POST(req: NextRequest) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    console.error('[paystack/webhook] PAYSTACK_SECRET_KEY not set — refusing');
    return NextResponse.json({ error: 'Not configured.' }, { status: 503 });
  }

  // The signature covers the exact bytes Paystack sent, so read the raw body
  // and only parse it after the signature checks out.
  const rawBody = await req.text();
  const signature = req.headers.get('x-paystack-signature') || '';
  const expected = createHmac('sha512', secretKey).update(rawBody).digest('hex');

  const given = Buffer.from(signature, 'utf8');
  const wanted = Buffer.from(expected, 'utf8');
  // timingSafeEqual throws on unequal lengths, so compare lengths first.
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    console.error('[paystack/webhook] invalid signature');
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 });
  }

  let event: { event?: unknown; data?: Record<string, unknown> };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 });
  }

  // Only successful charges create orders. Acknowledge everything else so
  // Paystack does not keep resending events we will never act on.
  const data = event.data;
  if (event.event !== 'charge.success' || !data || data.status !== 'success') {
    return NextResponse.json({ received: true });
  }

  const reference = typeof data.reference === 'string' ? data.reference : '';
  const amountKobo = Number(data.amount);
  if (!reference || !Number.isFinite(amountKobo)) {
    console.error('[paystack/webhook] charge.success without reference/amount');
    return NextResponse.json({ received: true });
  }
  const customer = data.customer as { email?: unknown } | undefined;

  try {
    const result = await finalizePaystackCharge(
      {
        reference,
        amountKobo,
        currency: String(data.currency || ''),
        customerEmail: typeof customer?.email === 'string' ? customer.email : null,
      },
      { fromOurCheckout: false },
    );

    if (result.status === 'paid_unrecorded' && result.retryable) {
      // Database trouble: ask Paystack to deliver again later.
      return NextResponse.json({ error: 'Could not record the order yet.' }, { status: 500 });
    }

    // The webhook created the order (the customer's browser never made it
    // back), so the purchase event has to be sent from here. Same event_id as
    // the browser event, so TikTok still deduplicates if both arrive.
    if (result.status === 'recorded' && result.fresh) {
      await sendTikTokEvent({
        event: 'CompletePayment',
        eventId: result.orderId,
        email: result.shipping?.email,
        phone: result.shipping?.phone,
        value: result.totalUsd,
        currency: 'USD',
        contents: result.lines.map(l => ({
          content_id: String(l.id),
          content_name: l.name,
          content_type: 'product' as const,
          price: Number(l.unitPrice.toFixed(2)),
          quantity: l.quantity,
        })),
      });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('[paystack/webhook] finalize threw:', reference, (err as Error)?.message || err);
    return NextResponse.json({ error: 'Could not process the event.' }, { status: 500 });
  }
}
