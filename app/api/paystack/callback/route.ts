import { NextRequest, NextResponse } from 'next/server';
import { finalizePaystackCharge } from '../../../../lib/orders-server';
import { sendTikTokEvent, tiktokRequestContext } from '../../../../lib/tiktok-server';

// Paystack redirects the customer here after payment. Verify the transaction
// with Paystack's API (never trust the redirect alone), then hand a confirmed
// charge to the shared finalize step — the same one the webhook uses, and
// idempotent on the Paystack reference, so the two can both run safely.
//
// What the customer is told depends on what we actually know:
//   - not paid (failed / abandoned)       -> "you have not been charged"
//   - unknown (pending, or verify failed) -> "don't pay again yet", with the reference
//   - paid                                -> ALWAYS the confirmation page, never an
//                                            error telling them to pay again
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const reference = req.nextUrl.searchParams.get('reference') || req.nextUrl.searchParams.get('trxref');
  const failure = (reason: string) => {
    const url = new URL('/checkout', origin);
    url.searchParams.set('payment', 'failed');
    url.searchParams.set('reason', reason);
    if (reference) url.searchParams.set('reference', reference);
    return NextResponse.redirect(url);
  };

  if (!reference) return failure('missing-reference');

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return failure('not-configured');

  // 1. Verify with Paystack. A network failure here says nothing about the
  //    payment itself, so it must not be reported as "not charged".
  let verifyRes: Response;
  try {
    verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${secretKey}` }, cache: 'no-store' },
    );
  } catch (err) {
    console.error('[paystack/callback] verify network error:', reference, (err as Error)?.message || err);
    return failure('verify-unavailable');
  }
  const verify = await verifyRes.json().catch(() => null);
  const tx = verify?.data;

  if (!verifyRes.ok || !verify?.status || !tx) {
    console.error('[paystack/callback] verify failed:', reference, verifyRes.status, verify?.message);
    // 400/404: Paystack does not know this reference, so nothing was paid under
    // it. Anything else (bad key, outage) leaves the outcome unknown.
    return failure(verifyRes.status === 400 || verifyRes.status === 404 ? 'not-found' : 'verify-unavailable');
  }

  if (tx.status !== 'success') {
    console.error('[paystack/callback] transaction not successful:', reference, tx.status);
    if (tx.status === 'failed') return failure('declined');
    if (tx.status === 'abandoned') return failure('abandoned');
    if (tx.status === 'reversed') return failure('reversed');
    // pending / ongoing / processing / queued — bank transfers and USSD can
    // complete minutes later. The webhook records the order when they do.
    return failure('processing');
  }

  // 2. Confirmed paid. From here on the customer is never sent back to
  //    checkout with an error: the order is recorded (flagged for review if
  //    anything is off), or they are told we have their payment.
  const result = await finalizePaystackCharge(
    {
      reference,
      amountKobo: Number(tx.amount),
      currency: String(tx.currency || ''),
      customerEmail: typeof tx.customer?.email === 'string' ? tx.customer.email : null,
    },
    { fromOurCheckout: true },
  );

  if (result.status !== 'recorded') {
    // Payment received, order not written. The studio has been emailed; the
    // confirmation page shows the honest "we are confirming your order" state.
    return NextResponse.redirect(`${origin}/order-confirmation?ref=${encodeURIComponent(reference)}`);
  }

  // Mirror the purchase to TikTok server-side, sharing event_id with the
  // browser event on the confirmation page so the pair is deduplicated. Only
  // on a fresh order — a refreshed callback (or the webhook getting there
  // first) must not report the sale again from here.
  if (result.fresh) {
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
      ...tiktokRequestContext(req),
    });
  }

  return NextResponse.redirect(`${origin}/order-confirmation?ref=${encodeURIComponent(result.orderId)}`);
}
