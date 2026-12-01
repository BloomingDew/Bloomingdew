import Link from 'next/link';
import ClearCart from './ClearCart';
import TrackPurchase from './TrackPurchase';
import { findOrderByReference, isPaymentAwaitingOrder } from '../../lib/orders-server';

// What this page may truthfully say about the reference in the URL. Anyone
// can type any ?ref=, so nothing is claimed until it has been looked up.
//   confirmed  — an order exists for it
//   confirming — the payment is known to have been collected, but the order
//                has not been recorded yet (the studio has been alerted)
//   unknown    — we have no record under it (mistyped link, or a payment
//                whose outcome we could not establish)
type Outcome = 'confirmed' | 'confirming' | 'unknown';

const COPY: Record<Outcome, { eyebrow: string; heading: string; body: string }> = {
  confirmed: {
    eyebrow: 'Order Received',
    heading: 'Thank you for your order.',
    body: "We've received your order and we're so excited to make something beautiful for you. You'll receive a confirmation email shortly, and we'll be in touch within 48 hours.",
  },
  confirming: {
    eyebrow: 'Payment Received',
    heading: 'We’re confirming your order.',
    body: 'Your payment has been received safely. We could not finish recording your order automatically, so our team has been notified and will confirm it with you by email shortly. Please do not pay again — keep the reference below and quote it if you contact us at info@bloomingdew.com.',
  },
  unknown: {
    eyebrow: 'Order Status',
    heading: 'We couldn’t find that order.',
    body: 'There is no confirmed order under this reference yet. If you have just paid, please do not pay again — check your email for a confirmation, and if none arrives within an hour contact info@bloomingdew.com quoting the reference below. If you have not paid, your bag is still waiting for you.',
  },
};

export default async function OrderConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string; payment_intent?: string; redirect_status?: string }>;
}) {
  const params = await searchParams;
  // Inline path passes ?ref=<orderId>; the 3DS redirect returns with Stripe's
  // ?payment_intent=<pi>&redirect_status=succeeded (order created by the webhook).
  const rawRef = params.ref || params.payment_intent;
  // Shown back to the visitor, so only accept something reference-shaped.
  const ref = typeof rawRef === 'string' && /^[A-Za-z0-9_.=-]{1,100}$/.test(rawRef) ? rawRef : undefined;

  // Look the reference up server-side before saying anything about it.
  let orderId: string | null = null;
  let outcome: Outcome = 'unknown';
  if (ref) {
    try {
      orderId = await findOrderByReference(ref);
      if (orderId) outcome = 'confirmed';
      else if (await isPaymentAwaitingOrder(ref)) outcome = 'confirming';
    } catch (err) {
      // A failed lookup is not a confirmation: fall through to the neutral message.
      console.error('[order-confirmation] lookup failed:', (err as Error)?.message || err);
    }
  }
  const copy = COPY[outcome];

  return (
    <>
      {/* The bag is emptied only once we know the money has moved. */}
      {outcome !== 'unknown' && <ClearCart />}
      {/* The purchase event needs a real order (its id is the dedupe key). */}
      {orderId && <TrackPurchase orderId={orderId} />}
    <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4rem 2rem' }}>
      <div style={{ maxWidth: '560px', width: '100%', textAlign: 'center' }}>

        {/* Icon */}
        <div style={{
          width: '64px', height: '64px', borderRadius: '50%',
          backgroundColor: '#E8DDD3', display: 'flex', alignItems: 'center',
          justifyContent: 'center', margin: '0 auto 2rem',
        }}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#C9A882" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            {/* A tick only for a confirmed order; a clock while we confirm; a
                question mark when we have nothing under this reference. */}
            {outcome === 'confirmed' && <polyline points="20 6 9 17 4 12"/>}
            {outcome === 'confirming' && <><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></>}
            {outcome === 'unknown' && <><path d="M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.2-1.5 2.4"/><line x1="12" y1="18" x2="12" y2="18.01"/></>}
          </svg>
        </div>

        {/* Heading */}
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.25em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '1rem' }}>
          {copy.eyebrow}
        </p>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 'clamp(1.8rem, 4vw, 2.8rem)', fontWeight: 500, color: '#2C2C2C', marginBottom: '1.2rem', lineHeight: 1.2 }}>
          {copy.heading}
        </h1>
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.92rem', fontWeight: 400, color: '#5C5450', lineHeight: 1.9, marginBottom: ref ? '1.5rem' : '2.5rem' }}>
          {copy.body}
        </p>

        {ref && (
          <div style={{ display: 'inline-block', padding: '0.75rem 1.5rem', backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3', marginBottom: '2.5rem' }}>
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.68rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: '#C9A882', marginBottom: '0.3rem' }}>
              {outcome === 'confirmed' ? 'Your Order Reference' : 'Your Reference'}
            </p>
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', color: '#2C2C2C', letterSpacing: '0.05em' }}>
              {orderId ?? ref}
            </p>
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', fontWeight: 400, color: '#5C5450', marginTop: '0.3rem' }}>
              Please keep this for your records.
            </p>
          </div>
        )}

        {/* Info boxes — order talk only makes sense once there is an order */}
        {outcome !== 'unknown' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '3rem', textAlign: 'left' }}>
          {[
            { label: 'Updates', value: <>Via email</> },
            { label: 'Made', value: <>By hand, with love</> },
            {
              label: 'Questions?',
              value: (
                <>
                  Check our <Link href="/faq" style={{ color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '3px' }}>FAQ</Link>
                </>
              ),
            },
          ].map(({ label, value }) => (
            <div key={label} style={{ padding: '1.2rem', backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3' }}>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.68rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: '#B08D5F', marginBottom: '0.4rem', fontWeight: 500 }}>
                {label}
              </p>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 400, color: '#2C2C2C' }}>
                {value}
              </p>
            </div>
          ))}
        </div>
        )}

        {/* CTAs */}
        <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link href="/shop" style={{
            padding: '1rem 2.5rem', backgroundColor: '#2C2C2C', color: '#FAF7F4',
            fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
            letterSpacing: '0.18em', textTransform: 'uppercase', textDecoration: 'none', display: 'inline-block',
          }}>
            Continue Shopping
          </Link>
          <Link href="/" style={{
            padding: '1rem 2.5rem', backgroundColor: 'transparent', color: '#2C2C2C',
            fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
            letterSpacing: '0.18em', textTransform: 'uppercase', textDecoration: 'none',
            border: '1px solid #E8DDD3', display: 'inline-block',
          }}>
            Back to Home
          </Link>
        </div>
      </div>
    </div>
    </>
  );
}
