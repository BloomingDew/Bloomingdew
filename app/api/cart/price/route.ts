import { NextRequest, NextResponse } from 'next/server';
import { quoteOrder, quoteForClient, nairaCharge } from '../../../../lib/orders-server';
import { rateLimit } from '../../../../lib/rate-limit';

// PUBLIC. The authoritative quote for a cart: current unit prices, discount,
// destination tax, the USD total and (when a rate exists) the exact Naira
// amount Paystack would charge.
//
// The checkout page asks for this whenever the bag, discount code or country
// changes and displays the answer, instead of doing its own arithmetic on
// prices saved in the browser when the item was added — which is how the
// total on screen used to drift from the amount charged. Display only: the
// payment routes compute the same quote again and refuse to charge if the
// figure the customer was shown differs.
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  // Generous: one shopper re-quotes on every bag/country/discount change.
  if (!rateLimit(`cart-price:${ip}`, 40, 60_000).allowed) {
    return NextResponse.json({ error: 'Too many requests. Please wait a moment.' }, { status: 429 });
  }

  let body: { items?: unknown; discountCode?: unknown; country?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const country = typeof body.country === 'string' ? body.country.slice(0, 60) : null;

  let quoted = await quoteOrder({ items: body.items, discountCode: body.discountCode, country });

  // A code that has stopped validating must not hide the rest of the quote:
  // re-quote without it and tell the page why, so it can drop the code and
  // show the customer the real (undiscounted) total before they pay.
  let discountError: string | null = null;
  if (!quoted.ok && quoted.code === 'invalid_discount') {
    discountError = quoted.error;
    quoted = await quoteOrder({ items: body.items, country });
  }
  if (!quoted.ok) {
    return NextResponse.json({ error: quoted.error, code: quoted.code }, { status: quoted.status });
  }

  const naira = await nairaCharge(quoted.quote.totalUsd);
  return NextResponse.json({ ...quoteForClient(quoted.quote, naira), discountError });
}
