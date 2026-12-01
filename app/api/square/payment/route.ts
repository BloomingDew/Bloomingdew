import { NextRequest, NextResponse } from 'next/server';
import { SquareClient, SquareEnvironment, SquareError } from 'square';
import {
  quoteOrder, quoteForClient, checkStock, stockMessage, validateShipping,
  savePendingOrder, readPendingOrder, deletePendingOrder, recordPaidOrder,
  findOrderByReference,
  type PendingSnapshot, type PricedLine, type Shipping,
} from '../../../../lib/orders-server';
import { getRequestUserId } from '../../../../lib/admin-server';
import { rateLimit } from '../../../../lib/rate-limit';
import { sendPaymentAlertEmail } from '../../../../lib/email';
import { sendTikTokEvent, tiktokRequestContext } from '../../../../lib/tiktok-server';

const square = new SquareClient({
  token: process.env.SQUARE_ACCESS_TOKEN!,
  environment: process.env.NEXT_PUBLIC_SQUARE_ENV === 'production'
    ? SquareEnvironment.Production
    : SquareEnvironment.Sandbox,
});

// The Square location's settlement currency. The account is a US location
// (Lawrenceville, GA), so it settles in USD — and the order totals are already
// USD, so no conversion is needed. Defaulting to GBP previously meant the USD
// total was billed as that many POUNDS (a ~26% overcharge) or rejected outright
// by Square for not matching the location currency.
const SQUARE_CURRENCY = process.env.SQUARE_CURRENCY || 'USD';

// Client-generated id for one checkout attempt (a UUID). It is Square's
// idempotency key AND the key of the pending order, and the browser re-sends
// the same one when it retries after an unclear outcome — which is what stops
// a lost response from turning into a second charge.
const ATTEMPT_RE = /^[A-Za-z0-9-]{16,40}$/;
const attemptKey = (attemptId: string) => `sq_${attemptId}`;

// Order-insensitive fingerprint of a cart, to tell "the same request again"
// from "the customer changed their bag and pressed Pay".
function cartFingerprint(items: unknown): string {
  if (!Array.isArray(items)) return '';
  return items
    .map(i => `${Number(i?.id)}|${String(i?.size ?? '').trim()}|${typeof i?.colourId === 'string' ? i.colourId.trim() : ''}|${Number(i?.quantity)}`)
    .sort()
    .join(',');
}

// Response contract with components/SquarePaymentForm.tsx:
//   { orderId }                      order recorded — go to the confirmation page
//   { pendingConfirmation, reference } payment taken, order not yet recorded
//   { error, charged: false, ... }   definitely not charged — safe to start a fresh attempt
//   { error } without `charged`      outcome unknown — retry with the SAME attempt id
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!rateLimit(`square:${ip}`, 5, 60_000).allowed) {
    // No `charged` flag: this may be a retry of an attempt whose outcome is
    // unknown, so the browser must keep its attempt id.
    return NextResponse.json({ error: 'Too many attempts. Please wait a moment and press Pay again.' }, { status: 429 });
  }

  let body: {
    sourceId?: unknown;
    attemptId?: unknown;
    amountUsd?: unknown;
    items?: unknown;
    shipping?: unknown;
    discountCode?: unknown;
    sessionId?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.', charged: false }, { status: 400 });
  }

  const sourceId = typeof body.sourceId === 'string' ? body.sourceId : '';
  const attemptId = typeof body.attemptId === 'string' ? body.attemptId : '';
  if (!sourceId || !ATTEMPT_RE.test(attemptId)) {
    return NextResponse.json({ error: 'Missing required fields.', charged: false }, { status: 400 });
  }
  const pendingKey = attemptKey(attemptId);
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.slice(0, 80) : null;

  // The account an order belongs to comes from the verified session (see getRequestUserId),
  // never the request body.
  const userId = await getRequestUserId(req);

  // ── Retry of an attempt we have already seen? ─────────────────────────────
  // (a) The order exists: the first request succeeded and only its response
  //     was lost. Return it; do not go near Square again.
  const recordedId = await findOrderByReference(pendingKey);
  if (recordedId) {
    return NextResponse.json({ orderId: recordedId });
  }

  // (b) The charge went through but the order could not be saved. Try the
  //     save again from the stored snapshot — never charge a second time.
  const previous = await readPendingOrder(pendingKey);
  if (!previous.ok) {
    // Can't tell whether this attempt already charged. Refuse rather than risk
    // a double charge; the browser keeps the same attempt id for the retry.
    return NextResponse.json(
      { error: 'We couldn’t check your payment just now. Please press Pay again in a moment — you will not be charged twice.' },
      { status: 503 },
    );
  }
  const paidReference = previous.pending?.shipping?.paidReference;
  const paidSnapshot = previous.pending?.shipping?.snapshot;
  if (previous.pending && paidReference && paidSnapshot) {
    const { discountCode: _c, paystack: _p, snapshot: _s, paidReference: _r, ...savedShipping } = previous.pending.shipping;
    void _c; void _p; void _s; void _r;
    return recordAndRespond(req, {
      paymentId: paidReference,
      pendingKey,
      snapshot: paidSnapshot,
      shipping: savedShipping,
      userId: previous.pending.user_id ?? null,
      chargedCents: paidSnapshot.amountMinor,
      reviewNotes: [],
    });
  }

  const shownCents = Math.round(Number(body.amountUsd) * 100);

  // (c) The same request again while the first outcome is still unknown (its
  //     response was lost before we could record anything). Replay it to
  //     Square exactly as first sent — same key, same amount — so Square
  //     returns the original payment rather than making a new one. The checks
  //     below are skipped on purpose: they passed the first time, and failing
  //     one now would tell a customer who may already have paid that they
  //     have not.
  const replaySnapshot = previous.pending?.shipping?.snapshot;
  const isReplay = !!previous.pending && !!replaySnapshot
    && replaySnapshot.amountMinor === shownCents
    && cartFingerprint(previous.pending.items) === cartFingerprint(body.items);

  let snapshot: PendingSnapshot;
  let shipping: Shipping;
  let orderUserId: string | null;

  if (isReplay && previous.pending && replaySnapshot) {
    const { discountCode: _c, paystack: _p, snapshot: _s, paidReference: _r, ...savedShipping } = previous.pending.shipping;
    void _c; void _p; void _s; void _r;
    snapshot = replaySnapshot;
    shipping = savedShipping;
    orderUserId = previous.pending.user_id ?? null;
  } else {
    const prepared = await prepareAttempt(body, { pendingKey, sessionId, userId, shownCents });
    if ('response' in prepared) return prepared.response;
    snapshot = prepared.snapshot;
    shipping = prepared.shipping;
    orderUserId = userId;
  }

  try {
    const result = await square.payments.create({
      sourceId,
      // Same attempt id -> same key -> Square returns the original payment
      // instead of charging again when an identical request is replayed.
      idempotencyKey: attemptId,
      amountMoney: {
        amount: BigInt(snapshot.amountMinor),
        currency: SQUARE_CURRENCY as 'USD',
      },
      locationId: process.env.NEXT_PUBLIC_SQUARE_LOCATION_ID!,
      buyerEmailAddress: shipping.email,
      referenceId: attemptId.slice(0, 40),
      note: `Bloomingdew order — ${snapshot.lines.map(l => `${l.name} (${l.size})`).join(', ')}`.slice(0, 500),
    });

    const payment = result.payment;

    if (!payment?.id) {
      // No payment object at all: Square did not tell us what happened.
      console.error('[square/payment] no payment in response for attempt', attemptId);
      return NextResponse.json(
        { error: `We could not confirm your payment. Please press Pay again to check — you will not be charged twice. Reference: ${attemptId}` },
        { status: 502 },
      );
    }

    if (payment.status === 'FAILED' || payment.status === 'CANCELED') {
      await deletePendingOrder(pendingKey);
      return NextResponse.json({ error: 'Your card was not charged. Please check your details or try another card.', charged: false }, { status: 402 });
    }
    if (payment.status !== 'COMPLETED') {
      // APPROVED / PENDING: authorised but not captured. Not a failure and not
      // yet a sale, so no order is created — the pending order is kept and a
      // person is asked to look at it.
      console.error('[square/payment] unexpected payment status', payment.status, payment.id);
      await sendPaymentAlertEmail({
        provider: 'Square',
        reference: payment.id,
        problem: `Square returned the payment with status ${payment.status} instead of COMPLETED. Check it in the Square dashboard; the saved cart is in pending_orders under ${pendingKey}.`,
        chargedAmount: snapshot.amountMinor / 100,
        chargedCurrency: snapshot.chargedCurrency,
        totalUsd: snapshot.totalUsd,
        customerName: `${shipping.firstName} ${shipping.lastName}`.trim(),
        customerEmail: shipping.email,
        customerPhone: shipping.phone ?? null,
        shippingAddress: [shipping.address, shipping.apartment, shipping.city, shipping.postcode, shipping.country].filter(Boolean).join(', '),
        items: snapshot.lines.map(l => ({ name: l.name, size: l.size, colour: l.colourName ?? null, quantity: l.quantity, price: l.priceLabel })),
        discountCode: snapshot.discountCode,
      });
      return NextResponse.json({ pendingConfirmation: true, reference: payment.id });
    }

    // Square is the authority on what was collected.
    const chargedCents = Number(payment.amountMoney?.amount ?? snapshot.amountMinor);
    const reviewNotes: string[] = [];
    if (chargedCents !== snapshot.amountMinor) {
      reviewNotes.push(
        `Square collected $${(chargedCents / 100).toFixed(2)} but this order was priced at $${snapshot.totalUsd.toFixed(2)}. Do not fulfil until resolved.`,
      );
    }

    return await recordAndRespond(req, {
      paymentId: payment.id, pendingKey, snapshot, shipping, userId: orderUserId, chargedCents, reviewNotes,
    });
  } catch (err) {
    const squareErr = err instanceof SquareError ? err : null;
    const first = squareErr?.errors?.[0];
    console.error('[square/payment] error:', attemptId, squareErr?.statusCode, first?.code, first?.detail || (err as Error)?.message || err);

    // This key was already used with a different card token or amount: an
    // earlier request for this attempt reached Square and we cannot see how
    // it ended. Do not guess, and do not let the customer pay again blind.
    if (first?.code === 'IDEMPOTENCY_KEY_REUSED') {
      return NextResponse.json({
        error: `We could not confirm whether your payment went through. Please do not pay again — contact info@bloomingdew.com with reference ${attemptId} and we will check right away.`,
      }, { status: 409 });
    }

    // A 4xx from Square is a definite refusal (declined card, bad CVV, expired
    // token…): nothing was charged, so a fresh attempt is safe.
    const status = squareErr?.statusCode;
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      await deletePendingOrder(pendingKey);
      return NextResponse.json(
        { error: first?.detail || 'Your card was declined. Please check your details or try another card.', charged: false },
        { status: 402 },
      );
    }

    // Timeout, network failure or a Square 5xx: the charge may or may not
    // have happened. The pending order stays, and the browser retries with
    // the same attempt id so Square de-duplicates.
    return NextResponse.json(
      { error: `We could not confirm your payment. Please press Pay again to check — you will not be charged twice. Reference: ${attemptId}` },
      { status: 502 },
    );
  }
}

// A COMPLETED Square payment -> order, through the shared finalize step.
async function recordAndRespond(
  req: NextRequest,
  ctx: {
    paymentId: string;
    pendingKey: string;
    snapshot: PendingSnapshot;
    shipping: Shipping;
    userId: string | null;
    chargedCents: number;
    reviewNotes: string[];
  },
) {
  const { snapshot, shipping } = ctx;
  const recorded = await recordPaidOrder({
    provider: 'square',
    paymentId: ctx.paymentId,
    paymentIntentId: ctx.pendingKey,
    pendingKey: ctx.pendingKey,
    lines: snapshot.lines,
    subtotal: snapshot.subtotal,
    discountCode: snapshot.discountCode,
    discountUsd: snapshot.discountUsd,
    taxUsd: snapshot.taxUsd,
    totalUsd: snapshot.totalUsd,
    chargedAmount: ctx.chargedCents / 100,
    chargedCurrency: snapshot.chargedCurrency,
    fxRate: snapshot.fxRate,
    shipping,
    userId: ctx.userId,
    sessionId: snapshot.sessionId ?? null,
    reviewNotes: ctx.reviewNotes,
  });

  if (!recorded.ok) {
    // Paid, not recorded. recordPaidOrder has emailed the studio the full
    // order and stamped the pending row. Tell the customer the truth — their
    // payment is safe and we are confirming the order — not a plain success.
    return NextResponse.json({ pendingConfirmation: true, reference: ctx.paymentId });
  }

  // Mirror the purchase to TikTok server-side. Same event_id as the browser
  // event on the confirmation page, so TikTok deduplicates the pair. Only for
  // an order this request created — a retry that found one must not resend.
  if (!recorded.alreadyRecorded) {
    await sendTikTokEvent({
      event: 'CompletePayment',
      eventId: recorded.orderId,
      email: shipping.email,
      phone: shipping.phone,
      value: snapshot.totalUsd,
      currency: 'USD',
      contents: snapshot.lines.map((l: PricedLine) => ({
        content_id: String(l.id),
        content_name: l.name,
        content_type: 'product' as const,
        price: Number(l.unitPrice.toFixed(2)),
        quantity: l.quantity,
      })),
      ...tiktokRequestContext(req),
    });
  }

  return NextResponse.json({ orderId: recorded.orderId, paymentId: ctx.paymentId });
}

// Everything that has to be true before a NEW attempt may charge: complete
// delivery details, a server-side price that matches the screen, stock on
// hand, and the order saved. Returns the frozen order, or the response to
// send instead. Nothing in here charges the customer.
async function prepareAttempt(
  body: { items?: unknown; shipping?: unknown; discountCode?: unknown },
  ctx: { pendingKey: string; sessionId: string | null; userId: string | null; shownCents: number },
): Promise<{ snapshot: PendingSnapshot; shipping: Shipping } | { response: NextResponse }> {
  // Complete delivery details are required server-side: the form's `required`
  // attributes only bind honest browsers.
  const checked = validateShipping(body.shipping);
  if (!checked.ok) {
    return { response: NextResponse.json({ error: checked.error, code: 'invalid_shipping', charged: false }, { status: 400 }) };
  }
  const shipping = checked.shipping;

  // Never trust client prices — re-price every line from the database, then
  // re-validate the discount and apply destination tax.
  const quoted = await quoteOrder({ items: body.items, discountCode: body.discountCode, country: shipping.country });
  if (!quoted.ok) {
    return { response: NextResponse.json({ error: quoted.error, code: quoted.code, charged: false }, { status: quoted.status }) };
  }
  const quote = quoted.quote;

  // The customer must be charged the amount on their screen. If the page's
  // total is stale (a price, discount or tax rate changed), send back fresh
  // totals so it can re-display them and ask again — don't charge a surprise.
  if (!Number.isFinite(ctx.shownCents) || ctx.shownCents !== quote.amountCents) {
    return {
      response: NextResponse.json({
        error: 'Your order total has changed. Please review the updated total and pay again.',
        code: 'price_changed',
        charged: false,
        quote: quoteForClient(quote, null),
      }, { status: 409 }),
    };
  }
  if (quote.amountCents <= 0) {
    return { response: NextResponse.json({ error: 'Order total is invalid.', charged: false }, { status: 400 }) };
  }

  // Ready-to-wear sizes must actually be in stock before we take money.
  try {
    const short = await checkStock(quote.pricing.lines, ctx.sessionId);
    if (short.length > 0) {
      return {
        response: NextResponse.json(
          { error: stockMessage(short), code: 'out_of_stock', unavailable: short, charged: false },
          { status: 409 },
        ),
      };
    }
  } catch (err) {
    console.error('[square/payment] stock check failed:', (err as Error)?.message || err);
    return {
      response: NextResponse.json(
        { error: 'We couldn’t confirm stock just now. You have not been charged — please try again in a moment.', charged: false },
        { status: 503 },
      ),
    };
  }

  // Save the order BEFORE charging. If the insert after payment fails, this
  // row is what a retry — and the studio — recover the order from.
  const snapshot: PendingSnapshot = {
    lines: quote.pricing.lines,
    subtotal: quote.pricing.subtotal,
    discountCode: quote.discountCode,
    discountUsd: quote.discountUsd,
    taxUsd: quote.taxUsd,
    totalUsd: quote.totalUsd,
    chargedCurrency: SQUARE_CURRENCY,
    amountMinor: quote.amountCents,
    fxRate: 1,
    sessionId: ctx.sessionId,
  };
  const saved = await savePendingOrder(ctx.pendingKey, {
    items: quote.pricing.lines.map(l => ({ id: l.id, size: l.size, quantity: l.quantity, colourId: l.colourId ?? null })),
    shipping,
    userId: ctx.userId,
    subtotal: quote.pricing.subtotal,
    discountCode: quote.discountCode,
    extras: { snapshot },
  });
  if (!saved) {
    return {
      response: NextResponse.json(
        { error: 'We couldn’t start your payment just now. You have not been charged — please try again.', charged: false },
        { status: 503 },
      ),
    };
  }

  return { snapshot, shipping };
}
