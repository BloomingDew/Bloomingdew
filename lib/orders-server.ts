// Server-only. Recomputes order pricing from authoritative DB prices so the
// client can never dictate what it pays.
import Stripe from 'stripe';
import { supabaseService } from './admin-server';
import { sendOrderEmails, sendPaymentAlertEmail } from './email';
import { formatMoney, toMinorUnits, convertFromUsd } from './currency';
import { validateDiscountCode, claimDiscountUse } from './discounts';
import { getTaxRate, taxAmountUsd } from './tax';
import { getMadeToOrderSurchargePct, applySurcharge, isMadeToOrderSize } from './made-to-order';

export type IncomingItem = { id: number; size: string; quantity: number; colourId?: string | null };

export type PricedLine = {
  id: number;
  name: string;
  size: string;
  quantity: number;
  unitPrice: number;   // sale price per unit, in USD (base currency)
  priceLabel: string;  // formatted, e.g. "$50.00"
  colourId?: string | null;
  colourName?: string | null;  // resolved server-side; shown on orders/packing slips
  madeToOrder?: boolean;       // size outside the stocked range, priced with the uplift
  // True when this line is sold from counted stock: a ready-to-wear product in
  // a stocked size. Made-to-order products and sizes are cut per order, so
  // they have no stock to check or deduct.
  tracked?: boolean;
};

export type OrderPricing = {
  lines: PricedLine[];
  subtotal: number;     // USD
  amountMinor: number;  // USD cents, what Stripe charges (base-currency charge for now)
};

const isPositiveInt = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0;

// Validates the incoming cart and prices it from the products table.
// Throws on malformed input or unknown/unavailable products.
export async function priceOrder(items: unknown): Promise<OrderPricing> {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Cart is empty.');
  }

  const normalized: IncomingItem[] = items.map((raw) => {
    const id = Number((raw as any)?.id);
    const size = String((raw as any)?.size ?? '').trim();
    const quantity = Number((raw as any)?.quantity);
    const rawColour = (raw as any)?.colourId;
    const colourId = typeof rawColour === 'string' && rawColour.trim() ? rawColour.trim() : null;
    if (!isPositiveInt(id) || !size || !isPositiveInt(quantity) || quantity > 50) {
      throw new Error('Invalid cart item.');
    }
    return { id, size, quantity, colourId };
  });

  const ids = [...new Set(normalized.map(i => i.id))];
  const { data, error } = await supabaseService
    .from('products')
    .select('id, name, price, discount, available, made_to_order')
    .in('id', ids);

  if (error) throw new Error('Could not price the order.');

  const byId = new Map((data || []).map(p => [p.id, p]));

  // Resolve colour names server-side so the order records what was actually
  // bought (and so a client can't invent a colour that isn't ours).
  const colourIds = [...new Set(normalized.map(i => i.colourId).filter((c): c is string => !!c))];
  const colourById = new Map<string, { name: string; product_id: number }>();
  if (colourIds.length > 0) {
    const { data: colourRows } = await supabaseService
      .from('product_colours')
      .select('id, name, product_id')
      .in('id', colourIds);
    for (const row of colourRows || []) {
      colourById.set(row.id, { name: row.name, product_id: row.product_id });
    }
  }

  // Sizes outside the stocked range are cut individually and carry an uplift.
  // Derived here from the size itself, so a tampered cart can't buy a
  // made-to-order size at the shelf price.
  const surchargePct = await getMadeToOrderSurchargePct();

  const lines: PricedLine[] = normalized.map((item) => {
    const product = byId.get(item.id);
    if (!product || product.available === false) {
      throw new Error('One or more items are no longer available.');
    }
    const rawPrice = Number(product.price) || 0; // USD base price
    const discount = Number(product.discount) || 0;
    const shelfPrice = discount > 0 ? rawPrice * (1 - discount / 100) : rawPrice;
    const madeToOrder = isMadeToOrderSize(item.size);
    const unitPrice = madeToOrder ? applySurcharge(shelfPrice, surchargePct) : shelfPrice;

    // A colour must exist and belong to this product.
    let colourName: string | null = null;
    if (item.colourId) {
      const colour = colourById.get(item.colourId);
      if (!colour || colour.product_id !== item.id) {
        throw new Error('One or more items are no longer available.');
      }
      colourName = colour.name;
    }

    return {
      id: item.id,
      name: product.name,
      size: item.size,
      quantity: item.quantity,
      unitPrice,
      priceLabel: formatMoney(unitPrice, 'USD'),
      colourId: item.colourId ?? null,
      colourName,
      madeToOrder,
      tracked: product.made_to_order === false && !madeToOrder,
    };
  });

  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  // Charged in USD (base) for now; local-currency charging comes with payment routing.
  // Shipping is TBD (finalized with DHL) and not charged at checkout yet.
  const amountMinor = toMinorUnits(subtotal, 'USD');

  return { lines, subtotal, amountMinor };
}

export type Shipping = {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  address: string;
  apartment?: string;
  city: string;
  postcode: string;
  country: string;
};

// Stripe is not offered at checkout. Its routes stay in the codebase but
// answer 410 Gone unless STRIPE_ENABLED=true, so the older path (no tax, no
// stock check, no price-match) cannot be called directly while it is unused.
export function stripeEnabled(): boolean {
  return process.env.STRIPE_ENABLED === 'true';
}

export const STRIPE_DISABLED_BODY = { error: 'Stripe payments are not enabled.', code: 'stripe_disabled' } as const;

export type FinalizeResult =
  | { ok: true; orderId: string; alreadyRecorded: boolean }
  | { ok: false; status: number; error: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

// ── Shipping validation ─────────────────────────────────────────────────────
// The checkout form marks these fields required, but that only binds honest
// browsers. Every payment route validates here so an order can never be paid
// for without somewhere to send it. Also rebuilds the object from known keys
// only, so a crafted request cannot smuggle extra keys into the pending-order
// payload (which stores server-side context alongside the address).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateShipping(
  raw: unknown,
): { ok: true; shipping: Shipping } | { ok: false; error: string } {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: string, max: number) =>
    typeof src[key] === 'string' ? (src[key] as string).trim().slice(0, max) : '';

  const shipping: Shipping = {
    firstName: text('firstName', 100),
    lastName: text('lastName', 100),
    email: text('email', 254),
    phone: text('phone', 40),
    address: text('address', 200),
    apartment: text('apartment', 200),
    city: text('city', 100),
    postcode: text('postcode', 20),
    country: text('country', 60),
  };

  const labels: Array<[keyof Shipping, string]> = [
    ['firstName', 'first name'], ['lastName', 'last name'], ['email', 'email'],
    ['address', 'address'], ['city', 'city'], ['postcode', 'postal code'], ['country', 'country'],
  ];
  const missing = labels.filter(([key]) => !shipping[key]).map(([, label]) => label);
  if (missing.length > 0) {
    return { ok: false, error: `Please complete your delivery details: ${missing.join(', ')}.` };
  }
  if (!EMAIL_RE.test(shipping.email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  return { ok: true, shipping };
}

// ── quoteOrder ──────────────────────────────────────────────────────────────
// The one place an order total is computed: server prices, then the discount,
// then destination tax on the discounted subtotal. The checkout page displays
// this quote and both payment routes charge it, so the number the customer
// sees and the number they pay come from the same function.

export type OrderQuote = {
  pricing: OrderPricing;
  discountCode: string | null;  // canonical (upper-case) code, when one applied
  discountUsd: number;
  taxRate: number;              // percent
  taxUsd: number;
  totalUsd: number;
  amountCents: number;          // totalUsd in USD cents
};

export type QuoteResult =
  | { ok: true; quote: OrderQuote }
  | { ok: false; status: number; code: 'invalid_cart' | 'pricing_failed' | 'invalid_discount'; error: string };

export async function quoteOrder(params: {
  items: unknown;
  discountCode?: unknown;
  country?: string | null;
}): Promise<QuoteResult> {
  let pricing: OrderPricing;
  try {
    pricing = await priceOrder(params.items);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    // priceOrder's own messages are customer-safe; anything else is infrastructure.
    if (/cart|item/i.test(msg)) return { ok: false, status: 400, code: 'invalid_cart', error: msg };
    console.error('[quoteOrder] pricing failed:', msg || err);
    return { ok: false, status: 502, code: 'pricing_failed', error: 'We couldn’t price your order. Please try again.' };
  }

  // A code that no longer validates is an ERROR, never a silent full-price
  // charge: the customer was shown a discounted total.
  let discountCode: string | null = null;
  let discountUsd = 0;
  if (typeof params.discountCode === 'string' && params.discountCode.trim()) {
    const result = await validateDiscountCode(params.discountCode, pricing.subtotal);
    if (!result.valid) {
      return { ok: false, status: 400, code: 'invalid_discount', error: result.reason };
    }
    discountCode = result.codeRow.code;
    discountUsd = result.discountUsd;
  }

  const taxRate = await getTaxRate(params.country);
  const taxable = Math.max(0, pricing.subtotal - discountUsd);
  const taxUsd = taxAmountUsd(taxable, taxRate);
  const totalUsd = round2(taxable + taxUsd);

  return {
    ok: true,
    quote: { pricing, discountCode, discountUsd, taxRate, taxUsd, totalUsd, amountCents: Math.round(totalUsd * 100) },
  };
}

// The quote in the shape the browser consumes (/api/cart/price, and the 409
// "your total changed" responses from the payment routes).
export function quoteForClient(
  quote: OrderQuote,
  naira: { amount: number; amountKobo: number } | null,
) {
  return {
    lines: quote.pricing.lines.map(l => ({
      id: l.id, size: l.size, colourId: l.colourId ?? null, name: l.name, unitPrice: l.unitPrice,
    })),
    subtotal: quote.pricing.subtotal,
    discountCode: quote.discountCode,
    discountUsd: quote.discountUsd,
    taxRate: quote.taxRate,
    taxUsd: quote.taxUsd,
    totalUsd: quote.totalUsd,
    ngn: naira ? { amount: naira.amount, amountKobo: naira.amountKobo } : null,
  };
}

// Naira charge for a USD total, at the stored storefront rate. Null when no
// usable rate exists (Paystack is then unavailable rather than mispriced).
export async function nairaCharge(
  totalUsd: number,
): Promise<{ rate: number; amount: number; amountKobo: number } | null> {
  const { data: rateRow } = await supabaseService
    .from('fx_rates').select('rate_vs_usd').eq('currency', 'NGN').maybeSingle();
  const rate = Number(rateRow?.rate_vs_usd);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const amount = convertFromUsd(totalUsd, rate, 'NGN');
  return { rate, amount, amountKobo: toMinorUnits(amount, 'NGN') };
}

// ── Stock ───────────────────────────────────────────────────────────────────
// Server-side availability check run before any charge. The browser's cart
// reservations are advisory (that table is writable with the public key), so
// this reads real stock with the service role. Units held by OTHER live
// carts count as unavailable; the buyer's own hold (matched by the session id
// their browser sends) does not. The final guarantee is still the atomic
// `quantity >= n` decrement after payment — this check exists so a sold-out
// item is refused before money moves rather than discovered afterwards.

export type StockShortfall = {
  id: number; name: string; size: string; colourName: string | null;
  requested: number; available: number;
};

const stockKey = (productId: unknown, colourId: unknown, size: unknown) =>
  `${String(productId)}|${colourId ? String(colourId) : ''}|${String(size)}`;

export async function checkStock(lines: PricedLine[], sessionId?: string | null): Promise<StockShortfall[]> {
  const tracked = lines.filter(l => l.tracked);
  if (tracked.length === 0) return [];
  const ids = [...new Set(tracked.map(l => l.id))];

  const [inventory, reservations] = await Promise.all([
    supabaseService.from('product_size_inventory')
      .select('product_id, size, colour_id, quantity').in('product_id', ids),
    supabaseService.from('cart_reservations')
      .select('product_id, size, colour_id, quantity, session_id')
      .in('product_id', ids).gt('expires_at', new Date().toISOString()),
  ]);
  // Fail closed: without a stock reading we cannot promise the item exists.
  if (inventory.error || reservations.error) {
    throw new Error(`stock read failed: ${inventory.error?.message || reservations.error?.message}`);
  }

  const onHand = new Map<string, number>();
  for (const row of inventory.data || []) {
    onHand.set(stockKey(row.product_id, row.colour_id, row.size), Number(row.quantity) || 0);
  }
  const heldByOthers = new Map<string, number>();
  for (const row of reservations.data || []) {
    if (sessionId && row.session_id === sessionId) continue;
    const key = stockKey(row.product_id, row.colour_id, row.size);
    heldByOthers.set(key, (heldByOthers.get(key) || 0) + (Number(row.quantity) || 0));
  }

  // The same product/colour/size can appear on more than one cart line.
  const requested = new Map<string, { line: PricedLine; quantity: number }>();
  for (const line of tracked) {
    const key = stockKey(line.id, line.colourId, line.size);
    const entry = requested.get(key);
    if (entry) entry.quantity += line.quantity;
    else requested.set(key, { line, quantity: line.quantity });
  }

  const short: StockShortfall[] = [];
  for (const [key, { line, quantity }] of requested) {
    const available = Math.max(0, (onHand.get(key) || 0) - (heldByOthers.get(key) || 0));
    if (available < quantity) {
      short.push({
        id: line.id, name: line.name, size: line.size, colourName: line.colourName ?? null,
        requested: quantity, available,
      });
    }
  }
  return short;
}

export function stockMessage(short: StockShortfall[]): string {
  const parts = short.map(s => {
    const what = `${s.name} (${s.colourName ? `${s.colourName}, ` : ''}size ${s.size})`;
    return s.available <= 0 ? `${what} has just sold out` : `${what} has only ${s.available} left`;
  });
  return `Sorry — ${parts.join('; ')}. Please update your bag and try again. You have not been charged.`;
}

// ── pending_orders ──────────────────────────────────────────────────────────
// Server-stored order context, saved BEFORE the customer pays and keyed by
// the payment's reference (Paystack reference, Square checkout-attempt key,
// Stripe PaymentIntent id). It is what lets a webhook, a redirect return or a
// retry turn a completed payment into an order when the browser never comes
// back — and, when recording fails, what the studio reconciles from.

// The exact order the customer agreed to pay for, frozen at charge time, so
// finalizing never depends on re-pricing (prices or availability may have
// changed by the time a webhook arrives).
export type PendingSnapshot = {
  lines: PricedLine[];
  subtotal: number;
  discountCode: string | null;
  discountUsd: number;
  taxUsd: number;
  totalUsd: number;
  chargedCurrency: string;   // 'USD' | 'NGN'
  amountMinor: number;       // expected charge in minor units of chargedCurrency
  fxRate: number | null;     // chargedCurrency per 1 USD
  sessionId?: string | null; // browser cart session, to release its holds
};

// Extra context rides inside the existing shipping jsonb (no new column).
//   discountCode / paystack — the pre-snapshot shape; still written so rows
//                             created by one deploy can be read by the other.
//   paidReference           — set once the provider has confirmed the charge
//                             but the order could not be recorded.
export type PendingExtras = {
  discountCode?: string;
  paystack?: { amountKobo: number; totalUsd: number; discountUsd: number; taxUsd?: number };
  snapshot?: PendingSnapshot;
  paidReference?: string;
};

export type PendingOrder = { items: IncomingItem[]; shipping: Shipping & PendingExtras; user_id: string | null };

// Returns false when the row could not be saved. Callers that redirect the
// customer away to pay MUST treat false as fatal — without this row a paid
// order cannot be reconstructed.
export async function savePendingOrder(
  paymentIntentId: string,
  ctx: {
    items: IncomingItem[];
    shipping: Shipping;
    userId?: string | null;
    subtotal: number;
    discountCode?: string | null;
    extras?: PendingExtras;
  },
): Promise<boolean> {
  const { error } = await supabaseService.from('pending_orders').upsert(
    {
      payment_intent_id: paymentIntentId,
      items: ctx.items,
      shipping: {
        ...ctx.shipping,
        ...(ctx.discountCode ? { discountCode: ctx.discountCode } : {}),
        ...(ctx.extras || {}),
      },
      user_id: ctx.userId ?? null,
      subtotal: ctx.subtotal,
    },
    { onConflict: 'payment_intent_id' },
  );
  if (error) {
    console.error('[pending_orders] save failed:', error.message);
    return false;
  }
  return true;
}

export async function getPendingOrder(paymentIntentId: string): Promise<PendingOrder | null> {
  const { data } = await supabaseService
    .from('pending_orders')
    .select('items, shipping, user_id')
    .eq('payment_intent_id', paymentIntentId)
    .maybeSingle();
  return (data as PendingOrder | null) ?? null;
}

// Like getPendingOrder, but tells "no such row" apart from "the read failed".
// After a payment that difference matters: a failed read must be retried, not
// mistaken for a payment we know nothing about.
export async function readPendingOrder(
  paymentIntentId: string,
): Promise<{ ok: true; pending: PendingOrder | null } | { ok: false }> {
  const { data, error } = await supabaseService
    .from('pending_orders')
    .select('items, shipping, user_id')
    .eq('payment_intent_id', paymentIntentId)
    .maybeSingle();
  if (error) {
    console.error('[pending_orders] read failed:', error.message);
    return { ok: false };
  }
  return { ok: true, pending: (data as PendingOrder | null) ?? null };
}

export async function deletePendingOrder(paymentIntentId: string): Promise<void> {
  await supabaseService.from('pending_orders').delete().eq('payment_intent_id', paymentIntentId);
}

// Stamp a pending row as "the provider has the money". Best-effort: it runs
// in the same failure that stopped the order being recorded, so it may fail
// too — the studio alert email is the primary signal, this is the trail.
//
// Returns 'already' when the row was stamped by an earlier attempt, so a
// webhook retrying the same failure does not email the studio every time.
export async function markPendingPaid(
  pendingKey: string,
  reference: string,
): Promise<'marked' | 'already' | 'failed'> {
  try {
    const pending = await getPendingOrder(pendingKey);
    if (!pending) return 'failed';
    if (pending.shipping?.paidReference) return 'already';
    const { error } = await supabaseService
      .from('pending_orders')
      .update({ shipping: { ...pending.shipping, paidReference: reference } })
      .eq('payment_intent_id', pendingKey);
    if (error) {
      console.error('[pending_orders] mark paid failed:', error.message);
      return 'failed';
    }
    return 'marked';
  } catch (err) {
    console.error('[pending_orders] mark paid failed:', err);
    return 'failed';
  }
}

// ── Reference lookups (order-confirmation page) ─────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findOrderByPayment(paymentId: string, paymentIntentId?: string | null): Promise<string | null> {
  const { data } = await supabaseService
    .from('orders').select('id').eq('payment_id', paymentId).limit(1).maybeSingle();
  if (data) return String(data.id);
  if (paymentIntentId) {
    const { data: byIntent } = await supabaseService
      .from('orders').select('id').eq('payment_intent_id', paymentIntentId).limit(1).maybeSingle();
    if (byIntent) return String(byIntent.id);
  }
  return null;
}

// Resolves whatever reference a customer arrives with — our order id, or a
// provider reference — to a recorded order id. Null when there is none.
export async function findOrderByReference(ref: string): Promise<string | null> {
  const value = ref.trim();
  if (!value || value.length > 100) return null;
  // Only query the id column with something shaped like an id: anything else
  // makes Postgres raise a type error instead of returning "no rows".
  if (UUID_RE.test(value) || /^\d{1,15}$/.test(value)) {
    const { data } = await supabaseService.from('orders').select('id').eq('id', value).maybeSingle();
    if (data) return String(data.id);
  }
  return findOrderByPayment(value, value);
}

// True when a payment under this reference is known to have been collected
// but its order is not recorded yet.
export async function isPaymentAwaitingOrder(ref: string): Promise<boolean> {
  const value = ref.trim();
  if (!value || value.length > 100) return false;
  const { data } = await supabaseService
    .from('pending_orders')
    .select('payment_intent_id')
    .eq('shipping->>paidReference', value)
    .limit(1)
    .maybeSingle();
  return !!data;
}

// ── recordPaidOrder ─────────────────────────────────────────────────────────
// THE single way a confirmed payment becomes an order. Every path — Square's
// inline response, the Paystack redirect, the Paystack webhook, Stripe — ends
// here, so they cannot drift apart again (that is how Square and Paystack
// sales came to skip the stock decrement that only Stripe had).
//
// The caller must already have verified with the provider that the payment
// succeeded. Idempotent on the payment reference: the unique indexes from
// migration 006 make the insert itself the lock, so a webhook and a redirect
// racing each other produce one order and one set of side effects.

export type PaidOrderInput = {
  provider: 'square' | 'paystack' | 'stripe';
  paymentId: string;               // provider reference -> orders.payment_id
  paymentIntentId?: string | null; // Stripe PI id / Square attempt key -> orders.payment_intent_id
  pendingKey?: string | null;      // pending_orders row to clear once recorded
  lines: PricedLine[];
  subtotal: number;
  discountCode: string | null;
  discountUsd: number;
  taxUsd: number;
  totalUsd: number;
  chargedAmount: number;           // major units actually collected
  chargedCurrency: string;
  fxRate: number | null;
  shipping: Shipping;
  userId: string | null;
  sessionId?: string | null;
  reviewNotes?: string[];          // problems found before recording (e.g. amount mismatch)
};

export type PaidOrderResult =
  | { ok: true; orderId: string; alreadyRecorded: boolean; reviewNotes: string[] }
  | { ok: false; error: string };

const PROVIDER_LABEL = { square: 'Square', paystack: 'Paystack', stripe: 'Stripe' } as const;

export async function recordPaidOrder(input: PaidOrderInput): Promise<PaidOrderResult> {
  const { provider, paymentId, shipping, lines } = input;
  const customerName = `${shipping.firstName} ${shipping.lastName}`.trim();
  const reviewNotes = [...(input.reviewNotes || [])];
  const shippingAddress = {
    address: shipping.address,
    apartment: shipping.apartment ?? '',
    city: shipping.city,
    postcode: shipping.postcode,
    country: shipping.country,
  };

  // 1. Already recorded? (Cheap pre-check; the unique index below is the
  //    real guard against two requests passing this at the same moment.)
  const existing = await findOrderByPayment(paymentId, input.paymentIntentId);
  if (existing) {
    if (input.pendingKey) await deletePendingOrder(input.pendingKey);
    return { ok: true, orderId: existing, alreadyRecorded: true, reviewNotes: [] };
  }

  // 2. Insert the order.
  const { data: order, error: orderError } = await supabaseService
    .from('orders')
    .insert({
      customer_name: customerName,
      customer_email: shipping.email,
      customer_phone: shipping.phone ?? '',
      user_id: input.userId ?? null,
      shipping_address: shippingAddress,
      items: lines.map(l => ({
        id: l.id, name: l.name, size: l.size,
        colour: l.colourName ?? null, colourId: l.colourId ?? null,
        quantity: l.quantity, price: l.unitPrice,
      })),
      subtotal: input.subtotal,
      shipping_cost: 0,
      tax_usd: input.taxUsd > 0 ? input.taxUsd : null,
      total: input.totalUsd,
      discount_code: input.discountCode,
      discount_usd: input.discountCode && input.discountUsd > 0 ? input.discountUsd : null,
      status: 'paid',
      payment_provider: provider,
      payment_id: paymentId,
      payment_intent_id: input.paymentIntentId ?? null,
      ...(provider === 'stripe' ? { payment_method: 'stripe' } : {}),
      charged_amount: input.chargedAmount,
      charged_currency: input.chargedCurrency,
      fx_rate: input.fxRate,
      notes: reviewNotes.length ? reviewNotes.map(n => `REVIEW: ${n}`).join('\n') : null,
    })
    .select('id')
    .single();

  if (orderError || !order) {
    // 23505 = unique violation: another request recorded this payment between
    // our pre-check and our insert. That request owns the side effects.
    if (orderError?.code === '23505') {
      const winner = await findOrderByPayment(paymentId, input.paymentIntentId);
      if (winner) return { ok: true, orderId: winner, alreadyRecorded: true, reviewNotes: [] };
    }

    // The customer has paid and we have no order. Never silent: log, leave a
    // trail on the pending row, and email the studio everything they need.
    console.error(`[recordPaidOrder] ${provider} ${paymentId}: order insert failed:`, orderError?.message);
    const trail = input.pendingKey ? await markPendingPaid(input.pendingKey, paymentId) : 'failed';
    if (trail !== 'already') await sendPaymentAlertEmail({
      provider: PROVIDER_LABEL[provider],
      reference: paymentId,
      problem: `The order could not be saved (${orderError?.message || 'unknown database error'}).`,
      chargedAmount: input.chargedAmount,
      chargedCurrency: input.chargedCurrency,
      totalUsd: input.totalUsd,
      customerName,
      customerEmail: shipping.email,
      customerPhone: shipping.phone ?? null,
      shippingAddress: Object.values(shippingAddress).filter(Boolean).join(', '),
      items: lines.map(l => ({
        name: l.name, size: l.size, colour: l.colourName ?? null, quantity: l.quantity, price: l.priceLabel,
      })),
      discountCode: input.discountCode,
    });
    return { ok: false, error: 'Payment received but the order could not be recorded.' };
  }

  const orderId = String(order.id);
  const lateNotes: string[] = [];

  // 3. Deduct stock — atomically and per colour (decrement_stock_v2, 006).
  //    false means the row was missing or had too few units: someone else
  //    bought the last one between our pre-charge check and now. The order
  //    stands (it is paid); the studio is told to sort it out.
  for (const line of lines) {
    if (!line.tracked) continue;
    const { data: deducted, error: stockError } = await supabaseService.rpc('decrement_stock_v2', {
      p_product_id: line.id,
      p_size: line.size,
      p_colour_id: line.colourId ?? null,
      p_quantity: line.quantity,
    });
    if (stockError || deducted !== true) {
      console.error('[recordPaidOrder] stock decrement failed', {
        orderId, product: line.id, size: line.size, colour: line.colourId, error: stockError?.message,
      });
      lateNotes.push(
        `Stock not deducted for ${line.quantity} × ${line.name}${line.colourName ? ` (${line.colourName})` : ''} size ${line.size} — check inventory before fulfilling.`,
      );
    }
  }

  // 4. Count the discount redemption (atomic, 006).
  if (input.discountCode) {
    const claimed = await claimDiscountUse(input.discountCode);
    if (!claimed) {
      lateNotes.push(`Discount code ${input.discountCode} was already at its usage limit when this order was paid.`);
    }
  }

  if (lateNotes.length > 0) {
    reviewNotes.push(...lateNotes);
    const { error: notesError } = await supabaseService
      .from('orders')
      .update({ notes: reviewNotes.map(n => `REVIEW: ${n}`).join('\n') })
      .eq('id', order.id);
    if (notesError) console.error('[recordPaidOrder] could not save review notes:', notesError.message);
  }

  // 5. Best-effort housekeeping. None of it may fail the order.
  try {
    await supabaseService
      .from('abandoned_checkouts')
      .update({ status: 'recovered', updated_at: new Date().toISOString() })
      .eq('status', 'started')
      // Escaped: the email is customer input and % / _ are LIKE wildcards.
      .ilike('email', escapeLike(shipping.email.trim()));
  } catch { /* non-fatal */ }

  // Release the buyer's cart holds for what they just bought; otherwise the
  // units are counted twice (sold AND reserved) until the hold expires.
  if (input.sessionId) {
    try {
      const soldIds = [...new Set(lines.filter(l => l.tracked).map(l => l.id))];
      if (soldIds.length > 0) {
        await supabaseService.from('cart_reservations')
          .delete().eq('session_id', input.sessionId).in('product_id', soldIds);
      }
    } catch { /* non-fatal */ }
  }

  // 6. Customer confirmation + studio notification (failures handled inside).
  await sendOrderEmails({
    orderId,
    customerName,
    customerEmail: shipping.email,
    customerPhone: shipping.phone ?? null,
    paymentProvider: PROVIDER_LABEL[provider],
    paymentReference: paymentId,
    items: lines.map(l => ({
      name: l.name, size: l.size, colour: l.colourName ?? null, quantity: l.quantity, price: l.priceLabel,
    })),
    subtotal: input.subtotal,
    discountCode: input.discountCode,
    discountUsd: input.discountUsd,
    taxUsd: input.taxUsd,
    orderTotal: input.totalUsd,
    chargedAmount: input.chargedAmount,
    chargedCurrency: input.chargedCurrency,
    shipping: shippingAddress,
    reviewNotes,
  });

  if (input.pendingKey) await deletePendingOrder(input.pendingKey);
  return { ok: true, orderId, alreadyRecorded: false, reviewNotes };
}

// ── Paystack ────────────────────────────────────────────────────────────────
// Shared by the redirect callback and the webhook: both hold a charge that
// Paystack has confirmed as successful, and both must end in the same order.

// References we generate at initialize start with this, which is how the
// webhook tells our checkout's payments from anything else on the account.
export const PAYSTACK_REFERENCE_PREFIX = 'bd_';

export type PaystackCharge = {
  reference: string;
  amountKobo: number;       // what Paystack actually collected
  currency: string;
  customerEmail?: string | null;
};

export type PaystackFinalizeResult =
  // An order exists for this payment (fresh = this call created it).
  | { status: 'recorded'; orderId: string; fresh: boolean; totalUsd: number; lines: PricedLine[]; shipping: Shipping | null }
  // Paid, but no order could be written. The studio has been alerted.
  // retryable: trying again later may succeed (a database failure, rather
  // than order details that are missing for good).
  | { status: 'paid_unrecorded'; retryable: boolean }
  // Not a payment from this checkout (webhook only). Nothing was done.
  | { status: 'not_ours' };

export async function finalizePaystackCharge(
  charge: PaystackCharge,
  opts: { fromOurCheckout: boolean },
): Promise<PaystackFinalizeResult> {
  const { reference } = charge;

  // 1. Idempotency — callback refreshes and webhook retries land here.
  const existing = await findOrderByPayment(reference);
  if (existing) {
    await deletePendingOrder(reference);
    return { status: 'recorded', orderId: existing, fresh: false, totalUsd: 0, lines: [], shipping: null };
  }

  const paidNgn = charge.amountKobo / 100;

  // 2. The order context saved at initialize.
  const read = await readPendingOrder(reference);
  if (!read.ok) {
    // Database trouble, not a missing order. The webhook is retried by
    // Paystack, so only the customer-facing redirect raises the alarm here.
    if (opts.fromOurCheckout) {
      await sendPaymentAlertEmail({
        provider: 'Paystack',
        reference,
        problem: 'A successful payment could not be matched to its saved order because the database read failed. It will be retried if the Paystack webhook is configured; otherwise record it by hand.',
        chargedAmount: paidNgn,
        chargedCurrency: charge.currency,
        customerEmail: charge.customerEmail ?? null,
      });
    }
    return { status: 'paid_unrecorded', retryable: true };
  }
  const pending = read.pending;
  if (!pending) {
    if (!opts.fromOurCheckout && !reference.startsWith(PAYSTACK_REFERENCE_PREFIX)) {
      return { status: 'not_ours' };
    }
    // Paid, and we cannot say for what. Initialize refuses to proceed without
    // a saved context, so this should be unreachable — but if it happens the
    // studio must hear about it, not the customer alone.
    console.error('[paystack] paid charge with no pending order context:', reference);
    await sendPaymentAlertEmail({
      provider: 'Paystack',
      reference,
      problem: 'A successful payment arrived with no saved order details (items and address unknown).',
      chargedAmount: paidNgn,
      chargedCurrency: charge.currency,
      customerEmail: charge.customerEmail ?? null,
    });
    return { status: 'paid_unrecorded', retryable: false };
  }

  const { discountCode: legacyCode, paystack: legacy, snapshot, paidReference: _paid, ...shippingRest } = pending.shipping;
  void _paid;
  const shipping: Shipping = shippingRest;

  // 3. What the customer agreed to pay for: the frozen snapshot, or (rows
  //    saved by the previous deploy) a re-price plus the legacy amounts.
  let order: {
    lines: PricedLine[]; subtotal: number; discountCode: string | null; discountUsd: number;
    taxUsd: number; totalUsd: number; expectedKobo: number; fxRate: number | null; sessionId: string | null;
  };
  if (snapshot) {
    order = {
      lines: snapshot.lines, subtotal: snapshot.subtotal, discountCode: snapshot.discountCode,
      discountUsd: snapshot.discountUsd, taxUsd: snapshot.taxUsd, totalUsd: snapshot.totalUsd,
      expectedKobo: snapshot.amountMinor, fxRate: snapshot.fxRate, sessionId: snapshot.sessionId ?? null,
    };
  } else if (legacy) {
    try {
      const pricing = await priceOrder(pending.items);
      order = {
        lines: pricing.lines, subtotal: pricing.subtotal, discountCode: legacyCode || null,
        discountUsd: legacy.discountUsd || 0, taxUsd: legacy.taxUsd || 0, totalUsd: legacy.totalUsd,
        expectedKobo: legacy.amountKobo,
        fxRate: legacy.totalUsd > 0 ? legacy.amountKobo / 100 / legacy.totalUsd : null,
        sessionId: null,
      };
    } catch (err) {
      console.error('[paystack] could not re-price a paid legacy order:', reference, err);
      await markPendingPaid(reference, reference);
      await sendPaymentAlertEmail({
        provider: 'Paystack',
        reference,
        problem: 'Payment succeeded but an item in the order is no longer available to price. The saved cart is in pending_orders under this reference.',
        chargedAmount: paidNgn,
        chargedCurrency: charge.currency,
        totalUsd: legacy.totalUsd,
        customerName: `${shipping.firstName} ${shipping.lastName}`.trim(),
        customerEmail: shipping.email,
        customerPhone: shipping.phone ?? null,
        shippingAddress: [shipping.address, shipping.apartment, shipping.city, shipping.postcode, shipping.country].filter(Boolean).join(', '),
        discountCode: legacyCode || null,
      });
      return { status: 'paid_unrecorded', retryable: false };
    }
  } else {
    console.error('[paystack] pending order has no charge context:', reference);
    await markPendingPaid(reference, reference);
    await sendPaymentAlertEmail({
      provider: 'Paystack',
      reference,
      problem: 'Payment succeeded but the saved order has no pricing details. The saved cart is in pending_orders under this reference.',
      chargedAmount: paidNgn,
      chargedCurrency: charge.currency,
      customerEmail: shipping.email,
    });
    return { status: 'paid_unrecorded', retryable: false };
  }

  // 4. Amount check. A verified successful charge is ALWAYS recorded — the
  //    money has moved — but a mismatch is flagged for the studio to resolve
  //    (refund the difference, or chase it) instead of being waved through.
  const reviewNotes: string[] = [];
  if (charge.amountKobo !== order.expectedKobo || charge.currency !== 'NGN') {
    console.error('[paystack] amount mismatch:', reference, charge.amountKobo, charge.currency, 'vs', order.expectedKobo, 'NGN');
    reviewNotes.push(
      `Paystack collected ${formatMoney(paidNgn, charge.currency || 'NGN')} but this order was priced at ${formatMoney(order.expectedKobo / 100, 'NGN')}. Do not fulfil until resolved.`,
    );
  }

  const result = await recordPaidOrder({
    provider: 'paystack',
    paymentId: reference,
    pendingKey: reference,
    lines: order.lines,
    subtotal: order.subtotal,
    discountCode: order.discountCode,
    discountUsd: order.discountUsd,
    taxUsd: order.taxUsd,
    totalUsd: order.totalUsd,
    chargedAmount: paidNgn,
    chargedCurrency: charge.currency || 'NGN',
    fxRate: order.fxRate,
    shipping,
    userId: pending.user_id ?? null,
    sessionId: order.sessionId,
    reviewNotes,
  });

  if (!result.ok) return { status: 'paid_unrecorded', retryable: true };
  return {
    status: 'recorded', orderId: result.orderId, fresh: !result.alreadyRecorded,
    totalUsd: order.totalUsd, lines: order.lines, shipping,
  };
}

// ── finalizeOrder (Stripe) ──────────────────────────────────────────────────
// Stripe is not offered at checkout today (its routes are gated behind
// STRIPE_ENABLED); this is kept working so re-enabling it is a config change.
// Verifies with Stripe that the intent actually succeeded and that the amount
// paid matches the server-recomputed total, then records through the same
// recordPaidOrder as every other provider.
export async function finalizeOrder(params: {
  paymentIntentId: string;
  items: unknown;
  shipping: Shipping;
  userId?: string | null;
}): Promise<FinalizeResult> {
  const { paymentIntentId, items, userId } = params;

  if (!paymentIntentId || !params.shipping?.email || !params.shipping?.address) {
    return { ok: false, status: 400, error: 'Missing order details.' };
  }
  // Drop any pending-order context keys riding in the shipping payload.
  const { discountCode: _c, paystack: _p, snapshot: _s, paidReference: _r, ...shipping } =
    params.shipping as Shipping & PendingExtras;
  void _c; void _p; void _s; void _r;

  // 1. Re-price from authoritative DB prices.
  let pricing: OrderPricing;
  try {
    pricing = await priceOrder(items);
  } catch (err) {
    return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Invalid cart.' };
  }

  // 2. Verify the payment with Stripe.
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (pi.status !== 'succeeded') {
    return { ok: false, status: 402, error: 'Payment not completed.' };
  }

  // 2b. Discounts: the code applied at intent creation lives in the PI metadata
  // (set server-side, never by the client). Re-validate it and verify the amount
  // actually received equals subtotal minus discount.
  const discountCode = typeof pi.metadata?.discount_code === 'string' && pi.metadata.discount_code
    ? pi.metadata.discount_code
    : null;
  let discountUsd = 0;
  if (discountCode) {
    const result = await validateDiscountCode(discountCode, pricing.subtotal);
    if (result.valid) {
      discountUsd = result.discountUsd;
    } else {
      // The code was valid when the intent was created (and charged accordingly)
      // but no longer validates (e.g. expired or hit max uses in between). Fall
      // back to the amount recorded in metadata so a legitimately paid order is
      // not stranded; the amount check below still guards the charge.
      const metaDiscount = Number(pi.metadata?.discount_usd);
      discountUsd = Number.isFinite(metaDiscount) ? Math.min(Math.max(metaDiscount, 0), pricing.subtotal) : 0;
      console.warn('[finalizeOrder] discount re-validation failed, using metadata amount', {
        code: discountCode, reason: result.reason, metaDiscount,
      });
    }
  }
  const expectedMinor = Math.max(0, pricing.amountMinor - Math.round(discountUsd * 100));
  if (pi.amount_received !== expectedMinor) {
    console.error('[finalizeOrder] amount mismatch', { received: pi.amount_received, expected: expectedMinor, discountCode });
    return { ok: false, status: 409, error: 'Payment amount mismatch.' };
  }

  // 3. Record (idempotent on the PaymentIntent id).
  const recorded = await recordPaidOrder({
    provider: 'stripe',
    paymentId: paymentIntentId,
    paymentIntentId,
    pendingKey: paymentIntentId,
    lines: pricing.lines,
    subtotal: pricing.subtotal,
    discountCode,
    discountUsd,
    taxUsd: 0, // the Stripe flow has never charged tax
    totalUsd: Math.max(0, pricing.subtotal - discountUsd),
    chargedAmount: pi.amount_received / 100,
    chargedCurrency: 'USD',
    fxRate: 1,
    shipping,
    userId: userId ?? null,
  });

  if (!recorded.ok) {
    return {
      ok: false,
      status: 500,
      error: 'Payment succeeded but the order could not be recorded. Please contact hello@bloomingdew.com with reference ' + paymentIntentId,
    };
  }

  // 4. Save address for logged-in users (deduped).
  if (userId && !recorded.alreadyRecorded) {
    const { data: dupes } = await supabaseService
      .from('addresses')
      .select('id')
      .eq('user_id', userId)
      .eq('address', shipping.address)
      .eq('postcode', shipping.postcode);
    if (!dupes || dupes.length === 0) {
      await supabaseService.from('addresses').insert({
        user_id: userId,
        label: 'Shipping',
        first_name: shipping.firstName,
        last_name: shipping.lastName,
        address: shipping.address,
        apartment: shipping.apartment,
        city: shipping.city,
        postcode: shipping.postcode,
        country: shipping.country,
        phone: shipping.phone,
        is_default: false,
      });
    }
  }

  return { ok: true, orderId: recorded.orderId, alreadyRecorded: recorded.alreadyRecorded };
}

// Escape PostgREST/SQL LIKE wildcards in a user-supplied value before it is
// used in .ilike()/.or(). Without this, an email like "a%@b.co" matches other
// customers' rows.
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
