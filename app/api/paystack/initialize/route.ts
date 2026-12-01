import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import {
  quoteOrder, quoteForClient, nairaCharge, checkStock, stockMessage, validateShipping,
  savePendingOrder, deletePendingOrder, PAYSTACK_REFERENCE_PREFIX,
} from '../../../../lib/orders-server';
import { getRequestUserId } from '../../../../lib/admin-server';
import { rateLimit } from '../../../../lib/rate-limit';

// Availability probe — checkout hides the Paystack option when the key
// isn't configured in this environment.
export async function GET() {
  return NextResponse.json({ configured: !!process.env.PAYSTACK_SECRET_KEY });
}

// Paystack charges in NGN. The order is re-priced server-side in USD (base),
// converted at the same fx rate the storefront displays, and initialized with
// Paystack; the callback route and the webhook verify the payment before
// recording anything.
//
// Nothing here charges the customer — every error response below is safe to
// describe as "you have not been charged".
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!rateLimit(`paystack:${ip}`, 5, 60_000).allowed) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a moment.' }, { status: 429 });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.json({ error: 'Paystack is not configured.' }, { status: 503 });
  }

  let body: {
    items?: unknown;
    shipping?: unknown;
    discountCode?: unknown;
    sessionId?: unknown;
    expectedAmountKobo?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const checked = validateShipping(body.shipping);
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error, code: 'invalid_shipping' }, { status: 400 });
  }
  const shipping = checked.shipping;
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.slice(0, 80) : null;

  // The account an order belongs to comes from the verified session (see getRequestUserId),
  // never the request body — otherwise anyone could attach an order to
  // someone else's account by posting their id.
  const userId = await getRequestUserId(req);

  // Re-price from the database — never trust client amounts. A discount code
  // that no longer validates is an error here, not a silent full-price charge.
  const quoted = await quoteOrder({ items: body.items, discountCode: body.discountCode, country: shipping.country });
  if (!quoted.ok) {
    return NextResponse.json({ error: quoted.error, code: quoted.code }, { status: quoted.status });
  }
  const quote = quoted.quote;

  // Ready-to-wear sizes must actually be in stock before we take money.
  try {
    const short = await checkStock(quote.pricing.lines, sessionId);
    if (short.length > 0) {
      return NextResponse.json({ error: stockMessage(short), code: 'out_of_stock', unavailable: short }, { status: 409 });
    }
  } catch (err) {
    console.error('[paystack/initialize] stock check failed:', (err as Error)?.message || err);
    return NextResponse.json({ error: 'We couldn’t confirm stock just now. Please try again in a moment.' }, { status: 503 });
  }

  // Convert at the displayed storefront rate (fx_rates, refreshed daily).
  const naira = await nairaCharge(quote.totalUsd);
  if (!naira) {
    return NextResponse.json({ error: 'Naira pricing is unavailable right now. Please pay by card instead.' }, { status: 503 });
  }
  if (naira.amountKobo <= 0) {
    return NextResponse.json({ error: 'Order total is invalid.' }, { status: 400 });
  }

  // The customer must be charged the amount they were shown. If the page's
  // figure is stale (price, discount or rate moved), send back the fresh
  // totals so it can re-display them and ask again — don't charge a surprise.
  const expected = Number(body.expectedAmountKobo);
  if (Number.isFinite(expected) && expected > 0 && Math.round(expected) !== naira.amountKobo) {
    return NextResponse.json({
      error: 'Your order total has changed. Please review the updated total and try again.',
      code: 'price_changed',
      quote: quoteForClient(quote, naira),
    }, { status: 409 });
  }

  // Our own reference, generated up front, so the order context can be saved
  // BEFORE the customer is sent anywhere to pay.
  const reference = `${PAYSTACK_REFERENCE_PREFIX}${randomUUID().replace(/-/g, '')}`;

  // Save the order context (+ the exact expected charge). If this fails we
  // stop: a customer who pays without it has paid for an order nobody can see.
  const saved = await savePendingOrder(reference, {
    items: quote.pricing.lines.map(l => ({ id: l.id, size: l.size, quantity: l.quantity, colourId: l.colourId ?? null })),
    shipping,
    userId,
    subtotal: quote.pricing.subtotal,
    discountCode: quote.discountCode,
    extras: {
      snapshot: {
        lines: quote.pricing.lines,
        subtotal: quote.pricing.subtotal,
        discountCode: quote.discountCode,
        discountUsd: quote.discountUsd,
        taxUsd: quote.taxUsd,
        totalUsd: quote.totalUsd,
        chargedCurrency: 'NGN',
        amountMinor: naira.amountKobo,
        fxRate: naira.rate,
        sessionId,
      },
      // Pre-snapshot shape, still written so a rollback can read this row.
      paystack: { amountKobo: naira.amountKobo, totalUsd: quote.totalUsd, discountUsd: quote.discountUsd, taxUsd: quote.taxUsd },
    },
  });
  if (!saved) {
    return NextResponse.json(
      { error: 'We couldn’t start your payment just now. You have not been charged — please try again.' },
      { status: 503 },
    );
  }

  const origin = req.nextUrl.origin;
  let initRes: Response;
  try {
    initRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: shipping.email,
        amount: naira.amountKobo,
        currency: 'NGN',
        reference,
        callback_url: `${origin}/api/paystack/callback`,
        metadata: {
          custom_fields: [
            { display_name: 'Customer', variable_name: 'customer', value: `${shipping.firstName} ${shipping.lastName}` },
          ],
        },
      }),
    });
  } catch (err) {
    console.error('[paystack/initialize] network error:', (err as Error)?.message || err);
    await deletePendingOrder(reference);
    return NextResponse.json({ error: 'Could not reach Paystack. You have not been charged — please try again.' }, { status: 502 });
  }

  const init = await initRes.json().catch(() => null);
  if (!initRes.ok || !init?.status || !init?.data?.authorization_url) {
    console.error('[paystack/initialize] error:', init?.message || initRes.status);
    await deletePendingOrder(reference);
    return NextResponse.json({ error: 'Could not start the Paystack payment. Please try again.' }, { status: 502 });
  }

  return NextResponse.json({ authorizationUrl: init.data.authorization_url, reference });
}
