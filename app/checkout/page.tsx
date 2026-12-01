'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useCart } from '../../context/CartContext';
import { useUser } from '../../context/UserContext';
import { useCurrency } from '../../context/CurrencyContext';
import { formatMoney, convertFromUsd, lineTotalLocal, subtotalLocal } from '../../lib/currency';
import { getSessionId } from '../../lib/session';
import { customerAuthHeader } from '../../lib/auth-header';
import { supabase } from '../../lib/supabase';
import SquarePaymentForm from '../../components/SquarePaymentForm';
import PhoneInput from '../../components/PhoneInput';
import { trackTikTok, toContents } from '../../lib/tiktok';

// The server's quote for the current bag (see /api/cart/price). This — not
// arithmetic on prices saved in the browser — is what the summary shows and
// what the payment routes charge.
type Quote = {
  lines: { id: number; size: string; colourId: string | null; name: string; unitPrice: number }[];
  subtotal: number;
  discountCode: string | null;
  discountUsd: number;
  taxRate: number;
  taxUsd: number;
  totalUsd: number;
  ngn: { amount: number; amountKobo: number } | null;
};

// Paystack sends the customer back with a reason code. Each maps to a fixed
// message that says only what we actually know — in particular, "you have not
// been charged" appears only where that is certain.
function paystackReturnMessage(reason: string | null, reference: string | null): string {
  const ref = reference ? ` Reference: ${reference}.` : '';
  switch (reason) {
    case 'declined':
      return 'Your Paystack payment was declined. You have not been charged — please try again or use another method.';
    case 'abandoned':
      return 'Your Paystack payment was not completed. You have not been charged — please try again.';
    case 'not-found':
    case 'missing-reference':
      return 'We could not find that Paystack payment, so no order was placed. Please try again.';
    case 'reversed':
      return `Your Paystack payment was reversed, so no order was placed. Any amount taken is being returned by your bank.${ref}`;
    case 'processing':
      return `Your payment is still being processed by Paystack. Please do not pay again — as soon as it completes we will confirm your order by email.${ref}`;
    case 'not-configured':
      return 'Paystack is not available right now. Please pay by card instead.';
    case 'verify-unavailable':
    default:
      return `We could not confirm your payment with Paystack just now. Please do not pay again yet — if you were charged, your order will be confirmed by email. If you hear nothing within an hour, contact info@bloomingdew.com.${ref}`;
  }
}

export default function CheckoutPage() {
  const { items, totalPriceUsd, clearCart, syncPrices } = useCart();
  const { user, profile } = useUser();
  const { currency, rates } = useCurrency();
  const router = useRouter();
  const [step, setStep] = useState<'shipping' | 'payment'>('shipping');
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [itemImages, setItemImages] = useState<Record<number, string>>({});
  const [timeLeft, setTimeLeft] = useState<string | null>(null);
  const [reservationExpired, setReservationExpired] = useState(false);
  const checkoutTracked = useRef(false);

  // InitiateCheckout — fires once, on the first render where the cart has
  // actually hydrated from localStorage (it's empty on the very first pass).
  useEffect(() => {
    if (checkoutTracked.current || items.length === 0) return;
    checkoutTracked.current = true;
    trackTikTok('InitiateCheckout', {
      contents: toContents(items),
      value: Number(totalPriceUsd.toFixed(2)),
      currency: 'USD',
    });
  }, [items, totalPriceUsd]);

  useEffect(() => {
    const reservedItems = items.filter(i => !i.madeToOrder && i.expiresAt);
    if (reservedItems.length === 0) { setTimeLeft(null); setReservationExpired(false); return; }
    const earliest = new Date(Math.min(...reservedItems.map(i => new Date(i.expiresAt!).getTime())));
    const tick = () => {
      const diff = earliest.getTime() - Date.now();
      if (diff <= 0) { setTimeLeft(null); setReservationExpired(true); return; }
      setReservationExpired(false);
      const m = Math.floor(diff / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${m}:${s.toString().padStart(2, '0')}`);
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [items]);

  useEffect(() => {
    if (items.length === 0) return;
    const ids = [...new Set(items.map(i => i.id))];
    supabase.from('product_images').select('product_id, url').in('product_id', ids).order('position')
      .then(({ data }) => {
        const map: Record<number, string> = {};
        (data || []).forEach(row => { if (!map[row.product_id]) map[row.product_id] = row.url; });
        setItemImages(map);
      });
  }, [items]);

  const [shipping, setShipping] = useState({
    firstName: '', lastName: '', email: '', phone: '',
    address: '', apartment: '', city: '', postcode: '', country: 'Nigeria',
  });

  // Pre-fill from profile when logged in
  useEffect(() => {
    if (profile || user) {
      setShipping(prev => ({
        ...prev,
        firstName: profile?.first_name || prev.firstName,
        lastName: profile?.last_name || prev.lastName,
        email: user?.email || prev.email,
        phone: profile?.phone || prev.phone,
      }));
    }
  }, [profile, user]);

  // The countries the checkout's select offers; a saved address elsewhere
  // keeps the default so the select and the tax lookup stay in step.
  const CHECKOUT_COUNTRIES = ['Nigeria', 'United Kingdom', 'United States', 'Canada', 'Australia', 'France', 'Germany', 'Ghana', 'Other'];

  // Signed-in shoppers with a saved address shouldn't have to type it again.
  // Only fills fields that are still empty, so it never overwrites typing.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    supabase
      .from('addresses')
      .select('first_name, last_name, address, apartment, city, postcode, country, phone')
      .eq('user_id', user.id)
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setShipping(prev => ({
          ...prev,
          firstName: prev.firstName || data.first_name || '',
          lastName: prev.lastName || data.last_name || '',
          phone: prev.phone || data.phone || '',
          address: prev.address || data.address || '',
          apartment: prev.apartment || data.apartment || '',
          city: prev.city || data.city || '',
          postcode: prev.postcode || data.postcode || '',
          // Country has a default, so only take the saved one while the
          // address itself is still untouched.
          country: prev.address || !CHECKOUT_COUNTRIES.includes(data.country) ? prev.country : data.country,
        }));
      });
    return () => { cancelled = true; };
  }, [user]);

  const handleShippingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStep('payment');
    // Fire-and-forget abandoned-checkout capture — never blocks checkout.
    try {
      fetch('/api/abandoned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: shipping.email,
          firstName: shipping.firstName,
          items: items.map(i => ({ id: i.id, size: i.size, quantity: i.quantity, colourId: i.colourId ?? null })),
        }),
      }).catch(() => {});
    } catch {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const [paymentError, setPaymentError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'paystack'>('card');
  const [paystackLoading, setPaystackLoading] = useState(false);
  const [paystackAvailable, setPaystackAvailable] = useState(false);

  // Destination-based tax: rate follows the shipping country (display only —
  // the payment routes recompute and enforce it server-side).
  const [taxRate, setTaxRate] = useState(0);
  useEffect(() => {
    fetch(`/api/tax?country=${encodeURIComponent(shipping.country)}`)
      .then(r => r.json())
      .then(({ rate }) => setTaxRate(Number(rate) || 0))
      .catch(() => setTaxRate(0));
  }, [shipping.country]);

  // Only show the Paystack option where the key is configured (e.g. hidden in
  // production until the live key is added).
  useEffect(() => {
    fetch('/api/paystack/initialize')
      .then(r => r.json())
      .then(({ configured }) => setPaystackAvailable(!!configured))
      .catch(() => {});
  }, []);

  // Returning from a Paystack redirect that did not end in an order.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'failed') {
      // The reference comes from the URL, so show it only if it looks like one.
      const rawRef = params.get('reference') || '';
      const reference = /^[A-Za-z0-9_.=-]{4,64}$/.test(rawRef) ? rawRef : null;
      setStep('payment');
      setPaymentMethod('paystack');
      setPaymentError(paystackReturnMessage(params.get('reason'), reference));
      window.history.replaceState(null, '', '/checkout');
    }
  }, []);

  // Discount code — validated server-side against the re-priced cart; the
  // server re-checks again at charge time, so this is display + intent only.
  const [discountInput, setDiscountInput] = useState('');
  const [discountError, setDiscountError] = useState('');
  const [applyingDiscount, setApplyingDiscount] = useState(false);
  const [appliedDiscount, setAppliedDiscount] = useState<{ code: string; amountUsd: number } | null>(null);

  const applyDiscount = async () => {
    const code = discountInput.trim();
    if (!code || applyingDiscount) return;
    setApplyingDiscount(true);
    setDiscountError('');
    try {
      const res = await fetch('/api/discount/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          items: items.map(i => ({ id: i.id, size: i.size, quantity: i.quantity, colourId: i.colourId ?? null })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.valid) {
        setAppliedDiscount({ code: data.code, amountUsd: data.discountUsd });
        setDiscountInput('');
      } else {
        setDiscountError(data.reason || 'That code isn’t valid.');
      }
    } catch {
      setDiscountError('Could not check that code. Please try again.');
    }
    setApplyingDiscount(false);
  };

  const removeDiscount = () => {
    setAppliedDiscount(null);
    setDiscountError('');
  };

  // ── Server quote ──────────────────────────────────────────────────────────
  // Re-fetched whenever the bag, the discount code or the destination changes,
  // so: prices saved in the browser when an item was added are refreshed, a
  // percentage discount follows the bag instead of staying frozen at the
  // amount from when it was applied, and tax follows the country.
  const [quote, setQuote] = useState<{ key: string; data: Quote } | null>(null);
  const [priceNotice, setPriceNotice] = useState('');
  const cartKey = JSON.stringify([
    items.map(i => [i.id, i.size, i.colourId ?? null, i.quantity]),
    appliedDiscount?.code ?? null,
    shipping.country,
  ]);
  // syncPrices is a new function each render; hold the latest in a ref so the
  // quote effect below depends only on what actually changes the quote.
  const syncPricesRef = useRef(syncPrices);
  useEffect(() => { syncPricesRef.current = syncPrices; });

  const acceptQuote = (key: string, data: Quote) => {
    setQuote({ key, data });
    if (syncPricesRef.current(data.lines)) {
      setPriceNotice('Some prices in your bag have changed since you added them. The totals shown are up to date.');
    }
  };

  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;
    // Small delay so a burst of changes (typing a country, +/- in the bag)
    // makes one request.
    const timer = setTimeout(() => {
      fetch('/api/cart/price', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map(i => ({ id: i.id, size: i.size, quantity: i.quantity, colourId: i.colourId ?? null })),
          discountCode: appliedDiscount?.code ?? null,
          country: shipping.country,
        }),
      })
        .then(async r => ({ ok: r.ok, data: await r.json().catch(() => null) }))
        .then(({ ok, data }) => {
          if (cancelled || !ok || !data) return;
          if (data.discountError) {
            // The code stopped validating (expired, used up, bag now below its
            // minimum). Drop it and say so — the effect re-runs without it.
            setAppliedDiscount(null);
            setDiscountError(`${data.discountError} The code has been removed from your order.`);
            return;
          }
          acceptQuote(cartKey, data as Quote);
        })
        .catch(() => {
          // Display falls back to the local figures; the payment routes
          // re-price regardless and refuse to charge a total that differs.
        });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey]);

  // Only trust a quote computed for exactly the bag on screen.
  const liveQuote = quote && quote.key === cartKey ? quote.data : null;

  // Square: payment + order saved in one API call, returns orderId directly
  const handleSquareSuccess = (orderId: string) => {
    setRedirecting(true);
    clearCart();
    router.push(`/order-confirmation?ref=${encodeURIComponent(orderId)}`);
  };

  // Square took the payment but the order is not recorded yet. The money has
  // moved, so the bag is cleared; the confirmation page shows the honest
  // "payment received, confirming your order" state with this reference.
  const handleSquarePending = (reference: string) => {
    setRedirecting(true);
    clearCart();
    router.push(`/order-confirmation?ref=${encodeURIComponent(reference)}`);
  };

  // A payment route found the total on screen was stale and sent fresh totals.
  const handleReprice = (fresh: unknown) => {
    if (fresh && typeof fresh === 'object' && Array.isArray((fresh as Quote).lines)) {
      acceptQuote(cartKey, fresh as Quote);
    }
  };

  // Paystack: initialize server-side (re-priced + converted to NGN), then send
  // the customer to Paystack's hosted page. The callback route verifies the
  // payment, records the order, and lands them on the confirmation page.
  const payWithPaystack = async () => {
    if (paystackLoading) return;
    setPaystackLoading(true);
    setPaymentError('');
    try {
      const res = await fetch('/api/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await customerAuthHeader()) },
        body: JSON.stringify({
          items: items.map(i => ({ id: i.id, size: i.size, quantity: i.quantity, colourId: i.colourId ?? null })),
          shipping,
          discountCode: appliedDiscount?.code ?? null,
          sessionId: getSessionId(),
          // The Naira figure on the button. The server refuses to start a
          // payment for any other amount and sends back the fresh total.
          expectedAmountKobo: liveQuote?.ngn?.amountKobo ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authorizationUrl) {
        if (data.code === 'price_changed') handleReprice(data.quote);
        if (data.code === 'invalid_discount') setAppliedDiscount(null);
        // Nothing has been charged at this point — Paystack was never opened.
        setPaymentError(data.error || 'Could not start the Paystack payment. Please try again.');
        setPaystackLoading(false);
        return;
      }
      setRedirecting(true);
      window.location.href = data.authorizationUrl;
    } catch {
      setPaymentError('Could not start the Paystack payment. Please try again.');
      setPaystackLoading(false);
    }
  };

  // All amounts are USD (base). The server quote is authoritative; the local
  // arithmetic is only a stand-in for the moment before it arrives.
  const subtotalUsd = liveQuote ? liveQuote.subtotal : totalPriceUsd;
  const discountUsd = liveQuote
    ? liveQuote.discountUsd
    : appliedDiscount ? Math.min(appliedDiscount.amountUsd, totalPriceUsd) : 0;
  const shownTaxRate = liveQuote ? liveQuote.taxRate : taxRate;
  const taxUsd = liveQuote
    ? liveQuote.taxUsd
    : Math.round(Math.max(0, totalPriceUsd - discountUsd) * taxRate) / 100;
  const orderTotal = liveQuote
    ? liveQuote.totalUsd
    : Math.round((Math.max(0, totalPriceUsd - discountUsd) + taxUsd) * 100) / 100;

  // Exact Naira charge for the Paystack option, straight from the server
  // (falls back to the cached display rate until the quote arrives).
  const ngnTotal = liveQuote?.ngn
    ? formatMoney(liveQuote.ngn.amount, 'NGN')
    : rates.NGN
      ? formatMoney(convertFromUsd(orderTotal, rates.NGN, 'NGN'), 'NGN')
      : null;
  const payingInNaira = paymentMethod === 'paystack' && paystackAvailable && !!ngnTotal;

  // Summary in the visitor's currency. Each line is the displayed unit price
  // (converted and rounded once) times its quantity, and the subtotal is the
  // sum of those lines — so the column adds up. Converting the USD subtotal in
  // one go rounds differently and used to disagree with the lines above it.
  // With no rate for the chosen currency, everything shows in USD.
  const displayRate = rates[currency];
  const displayCurrency = displayRate ? currency : 'USD';
  const rate = displayRate || 1;
  const isUsd = displayCurrency === 'USD';
  const lineLocal = (unitUsd: number, quantity: number) =>
    formatMoney(lineTotalLocal(unitUsd, quantity, rate, displayCurrency), displayCurrency);
  const subtotalShown = isUsd ? subtotalUsd : subtotalLocal(items, rate, displayCurrency);
  const discountShown = convertFromUsd(discountUsd, rate, displayCurrency);
  const taxShown = convertFromUsd(taxUsd, rate, displayCurrency);
  // USD: the server's total, exactly as charged. Other currencies: the sum of
  // the rows above (indicative — the note under the total states the charge).
  const totalShown = isUsd ? orderTotal : Math.max(0, subtotalShown - discountShown) + taxShown;

  if (items.length === 0 && !loading && !redirecting) {
    return (
      <div style={{ textAlign: 'center', padding: '8rem 2rem' }}>
        <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.8rem', color: '#2C2C2C', marginBottom: '1rem' }}>
          Your bag is empty
        </h2>
        <Link href="/shop" style={{
          fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', letterSpacing: '0.15em',
          textTransform: 'uppercase', padding: '1rem 2.5rem',
          backgroundColor: '#2C2C2C', color: '#FAF7F4', textDecoration: 'none', display: 'inline-block',
        }}>
          Continue Shopping
        </Link>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '3rem 2rem 6rem' }}>

      {/* Header */}
      <div style={{ marginBottom: '3rem', textAlign: 'center' }}>
        <Link href="/" style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.6rem', fontWeight: 500, color: '#2C2C2C', textDecoration: 'none' }}>
          Bloomingdew
        </Link>
      </div>

      {/* Steps indicator */}
      <div className="checkout-steps" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '1rem', marginBottom: '3rem' }}>
        {['Bag', 'Shipping', 'Payment'].map((s, i) => (
          <div key={s} className="checkout-step" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{
                width: '24px', height: '24px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                backgroundColor: i === 0 ? '#C9A882' : step === 'payment' && i === 2 ? '#C9A882' : step === 'shipping' && i === 1 ? '#C9A882' : '#E8DDD3',
                fontFamily: "'Jost', sans-serif", fontSize: '0.7rem', color: '#FAF7F4',
              }}>
                {i + 1}
              </div>
              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#2C2C2C' }}>
                {s}
              </span>
            </div>
            {i < 2 && <div className="checkout-step-line" style={{ width: '40px', height: '1px', backgroundColor: '#E8DDD3' }} />}
          </div>
        ))}
      </div>

      {/* Reservation timer */}
      {timeLeft && (
        <div style={{
          backgroundColor: '#FFF8F0', border: '1px solid #C9A882',
          padding: '0.75rem 1.5rem', marginBottom: '2rem',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem',
        }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#C9A882" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
          </svg>
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#5C5450', fontWeight: 300 }}>
            Your items are reserved for <span style={{ fontFamily: "'Jost', sans-serif", fontWeight: 500, color: '#2C2C2C' }}>{timeLeft}</span> — complete your order before they're released.
          </p>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 420px', gap: '4rem', alignItems: 'start' }} className="checkout-grid">

        {/* Left — forms */}
        <div>
          {step === 'shipping' && (
            <form onSubmit={handleShippingSubmit}>
              <h2 style={sectionHeading}>Shipping Information</h2>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }} className="form-row">
                <div>
                  <label style={labelStyle}>First Name *</label>
                  <input required style={inputStyle} value={shipping.firstName} onChange={e => setShipping({ ...shipping, firstName: e.target.value })} placeholder="Jane" />
                </div>
                <div>
                  <label style={labelStyle}>Last Name *</label>
                  <input required style={inputStyle} value={shipping.lastName} onChange={e => setShipping({ ...shipping, lastName: e.target.value })} placeholder="Doe" />
                </div>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Email *</label>
                <input required type="email" style={inputStyle} value={shipping.email} onChange={e => setShipping({ ...shipping, email: e.target.value })} placeholder="jane@example.com" />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Phone</label>
                <PhoneInput
                  value={shipping.phone}
                  onChange={phone => setShipping({ ...shipping, phone })}
                  inputStyle={inputStyle}
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Address *</label>
                <input required style={inputStyle} value={shipping.address} onChange={e => setShipping({ ...shipping, address: e.target.value })} placeholder="123 Example Street" />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Apartment, suite, etc. (optional)</label>
                <input style={inputStyle} value={shipping.apartment} onChange={e => setShipping({ ...shipping, apartment: e.target.value })} placeholder="Apt 4B" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }} className="form-row">
                <div>
                  <label style={labelStyle}>City *</label>
                  <input required style={inputStyle} value={shipping.city} onChange={e => setShipping({ ...shipping, city: e.target.value })} placeholder="Lagos" />
                </div>
                <div>
                  <label style={labelStyle}>Postal Code *</label>
                  <input required style={inputStyle} value={shipping.postcode} onChange={e => setShipping({ ...shipping, postcode: e.target.value })} placeholder="100001" />
                </div>
              </div>

              <div style={{ marginBottom: '2rem' }}>
                <label style={labelStyle}>Country *</label>
                <select required style={inputStyle} value={shipping.country} onChange={e => setShipping({ ...shipping, country: e.target.value })}>
                  <option>Nigeria</option>
                  <option>United Kingdom</option>
                  <option>United States</option>
                  <option>Canada</option>
                  <option>Australia</option>
                  <option>France</option>
                  <option>Germany</option>
                  <option>Ghana</option>
                  <option>Other</option>
                </select>
              </div>

              <button type="submit" style={primaryBtn}>
                Continue to Payment
              </button>
            </form>
          )}

          {step === 'payment' && (
            <div>
              {/* Shipping summary */}
              <div style={{ padding: '1.5rem', backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3', marginBottom: '2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9A8F87' }}>Shipping to</span>
                  <button onClick={() => setStep('shipping')} style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#C9A882', background: 'none', border: 'none', cursor: 'pointer', borderBottom: '1px solid #C9A882' }}>Edit</button>
                </div>
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', color: '#2C2C2C' }}>
                  {shipping.firstName} {shipping.lastName} — {shipping.address}, {shipping.city}, {shipping.postcode}
                </p>
              </div>

              <h2 style={sectionHeading}>Payment</h2>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', fontWeight: 300, color: '#9A8F87', marginBottom: '1.2rem' }}>
                All transactions are secure and encrypted.
              </p>

              {reservationExpired ? (
                <div style={{ backgroundColor: '#FFF3E0', border: '1px solid #FFB74D', padding: '1.2rem 1.5rem' }}>
                  <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#E65100', lineHeight: 1.7 }}>
                    Your reservation has expired, so we can no longer guarantee these
                    items are in stock. Please return to your bag to re-add them.
                  </p>
                  <Link href="/shop" style={{
                    display: 'inline-block', marginTop: '0.8rem',
                    fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
                    letterSpacing: '0.12em', textTransform: 'uppercase',
                    color: '#E65100', borderBottom: '1px solid #E65100', textDecoration: 'none',
                  }}>
                    Back to Shop
                  </Link>
                </div>
              ) : (
                <div style={{ border: '1px solid #E8DDD3', backgroundColor: '#FFFFFF' }}>
                  {/* ── Credit card ── */}
                  <button
                    type="button"
                    onClick={() => { setPaymentMethod('card'); setPaymentError(''); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '0.8rem', width: '100%',
                      padding: '1rem 1.2rem', background: paymentMethod === 'card' ? '#FAF7F4' : 'none',
                      border: 'none', borderLeft: `3px solid ${paymentMethod === 'card' ? '#C9A882' : 'transparent'}`,
                      cursor: 'pointer', textAlign: 'left',
                    }}>
                    <span style={{
                      width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0,
                      border: `2px solid ${paymentMethod === 'card' ? '#C9A882' : '#D4C4B5'}`,
                      backgroundColor: 'transparent', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {paymentMethod === 'card' && <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#C9A882' }} />}
                    </span>
                    <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', color: '#2C2C2C', flex: 1 }}>
                      Credit / Debit card
                    </span>
                    <span style={{ display: 'flex', gap: '0.3rem' }}>
                      {['VISA', 'MC', 'AMEX'].map(b => (
                        <span key={b} style={{
                          fontFamily: "'Jost', sans-serif", fontSize: '0.58rem', fontWeight: 600, letterSpacing: '0.04em',
                          padding: '0.2rem 0.4rem', border: '1px solid #E8DDD3', color: '#5C5450', backgroundColor: '#FFFFFF',
                        }}>{b}</span>
                      ))}
                    </span>
                  </button>
                  {paymentMethod === 'card' && (
                    <div style={{ padding: '1.2rem', borderTop: '1px solid #F0EAE3' }}>
                      <SquarePaymentForm
                        amount={orderTotal}
                        items={items.map(i => ({ id: i.id, name: i.name, size: i.size, quantity: i.quantity, price: i.priceUsd, colourId: i.colourId ?? null }))}
                        shipping={shipping}
                        discountCode={appliedDiscount?.code ?? null}
                        sessionId={getSessionId()}
                        loading={loading}
                        setLoading={setLoading}
                        onSuccess={handleSquareSuccess}
                        onPendingConfirmation={handleSquarePending}
                        onReprice={handleReprice}
                        onDiscountRejected={() => setAppliedDiscount(null)}
                        onError={(msg) => setPaymentError(msg)}
                      />
                    </div>
                  )}

                  {paystackAvailable && <>
                  <div style={{ borderTop: '1px solid #E8DDD3' }} />

                  {/* ── Paystack (NGN) ── */}
                  <button
                    type="button"
                    onClick={() => { setPaymentMethod('paystack'); setPaymentError(''); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '0.8rem', width: '100%',
                      padding: '1rem 1.2rem', background: paymentMethod === 'paystack' ? '#FAF7F4' : 'none',
                      border: 'none', borderLeft: `3px solid ${paymentMethod === 'paystack' ? '#C9A882' : 'transparent'}`,
                      cursor: 'pointer', textAlign: 'left',
                    }}>
                    <span style={{
                      width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0,
                      border: `2px solid ${paymentMethod === 'paystack' ? '#C9A882' : '#D4C4B5'}`,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {paymentMethod === 'paystack' && <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#C9A882' }} />}
                    </span>
                    <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.9rem', color: '#2C2C2C', flex: 1 }}>
                      Paystack <span style={{ color: '#9A8F87', fontSize: '0.78rem' }}>— pay in Naira</span>
                    </span>
                    <span style={{ display: 'flex', gap: '0.3rem' }}>
                      {['CARD', 'BANK', 'USSD'].map(b => (
                        <span key={b} style={{
                          fontFamily: "'Jost', sans-serif", fontSize: '0.58rem', fontWeight: 600, letterSpacing: '0.04em',
                          padding: '0.2rem 0.4rem', border: '1px solid #E8DDD3', color: '#5C5450', backgroundColor: '#FFFFFF',
                        }}>{b}</span>
                      ))}
                    </span>
                  </button>
                  {paymentMethod === 'paystack' && (
                    <div style={{ padding: '1.2rem', borderTop: '1px solid #F0EAE3' }}>
                      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.7, marginBottom: '1rem' }}>
                        Pay in Nigerian Naira{ngnTotal ? <> — <strong style={{ fontWeight: 500 }}>{ngnTotal}</strong></> : null}{' '}
                        by card, bank transfer, or USSD. You&apos;ll be securely redirected to Paystack to complete your payment.
                      </p>
                      <button
                        type="button"
                        onClick={payWithPaystack}
                        disabled={paystackLoading}
                        style={{
                          width: '100%', padding: '1rem', backgroundColor: '#2C2C2C', color: '#FAF7F4',
                          border: 'none', fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
                          letterSpacing: '0.15em', textTransform: 'uppercase',
                          cursor: paystackLoading ? 'default' : 'pointer', opacity: paystackLoading ? 0.7 : 1,
                        }}>
                        {paystackLoading ? 'Starting…' : `Pay with Paystack${ngnTotal ? ` — ${ngnTotal}` : ''}`}
                      </button>
                    </div>
                  )}
                  </>}
                </div>
              )}

              {paymentError && (
                <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#C0392B', marginTop: '1rem' }}>
                  {paymentError}
                </p>
              )}

              {/* Terms */}
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', fontWeight: 400, color: '#5C5450', lineHeight: 1.7, marginTop: '1.5rem' }}>
                By placing your order you acknowledge that{' '}
                <strong style={{ fontWeight: 500, color: '#2C2C2C' }}>all purchases are final sale</strong>{' '}
                and agree to our{' '}
                <Link href="/refund-policy" target="_blank" style={{ color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                  Refund, Return &amp; Exchange Policy
                </Link>.
                {items.some(i => i.madeToOrder)
                  ? ' Custom and made-to-order pieces take 7–10 days for production and delivery.'
                  : ''}
              </p>
            </div>
          )}
        </div>

        {/* Right — order summary */}
        <div style={{ position: 'sticky', top: '120px', backgroundColor: '#FAF7F4', border: '1px solid #E8DDD3', padding: '2rem' }}>
          <h3 style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.1rem', fontWeight: 500, color: '#2C2C2C', marginBottom: '1.5rem' }}>
            Order Summary
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem', marginBottom: '1.5rem' }}>
            {items.map((item) => (
              <div key={`${item.id}-${item.colourId ?? "x"}-${item.size}`} style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                <div style={{
                  width: '64px', height: '80px', flexShrink: 0,
                  background: 'linear-gradient(150deg, #F0E8E0, #D4C4B5)',
                  position: 'relative', overflow: 'hidden',
                }}>
                  {itemImages[item.id] && (
                    <Image src={itemImages[item.id]} alt={item.name} fill sizes="64px" style={{ objectFit: 'cover' }} />
                  )}
                  <span style={{
                    position: 'absolute', top: '-8px', right: '-8px',
                    backgroundColor: '#2C2C2C', color: '#FAF7F4',
                    borderRadius: '50%', width: '20px', height: '20px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontFamily: "'Jost', sans-serif", fontSize: '0.65rem',
                  }}>
                    {item.quantity}
                  </span>
                </div>
                <div style={{ flex: 1 }}>
                  <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 400, color: '#2C2C2C', marginBottom: '0.2rem' }}>{item.name}</p>
                  <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87' }}>{item.colourName ? `${item.colourName} · ` : ''}Size: {item.size}</p>
                </div>
                <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#2C2C2C' }}>{lineLocal(item.priceUsd, item.quantity)}</span>
              </div>
            ))}
          </div>

          {/* Discount code */}
          <div style={{ borderTop: '1px solid #E8DDD3', paddingTop: '1.2rem', marginBottom: '1.2rem' }}>
            {appliedDiscount ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.8rem', color: '#2E7D32' }}>
                  Code {appliedDiscount.code} applied
                </span>
                <button onClick={removeDiscount} aria-label="Remove discount code" style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#9A8F87',
                }}>
                  ✕
                </button>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    value={discountInput}
                    onChange={e => { setDiscountInput(e.target.value.toUpperCase()); setDiscountError(''); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyDiscount(); } }}
                    placeholder="Discount code"
                    style={{
                      flex: 1, minWidth: 0, padding: '0.6rem 0.8rem',
                      backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3',
                      color: '#2C2C2C', fontFamily: "'Jost', sans-serif",
                      fontSize: '0.82rem', fontWeight: 300, outline: 'none',
                    }}
                  />
                  <button onClick={applyDiscount} disabled={applyingDiscount || !discountInput.trim()} style={{
                    padding: '0.6rem 1.1rem',
                    backgroundColor: applyingDiscount || !discountInput.trim() ? '#9A8F87' : '#2C2C2C',
                    color: '#FAF7F4', fontFamily: "'Jost', sans-serif", fontSize: '0.7rem',
                    letterSpacing: '0.12em', textTransform: 'uppercase', border: 'none',
                    cursor: applyingDiscount || !discountInput.trim() ? 'not-allowed' : 'pointer',
                  }}>
                    {applyingDiscount ? '…' : 'Apply'}
                  </button>
                </div>
                {discountError && (
                  <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#C62828', marginTop: '0.5rem' }}>
                    {discountError}
                  </p>
                )}
              </>
            )}
          </div>

          {priceNotice && (
            <p role="status" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#8A5A00', backgroundColor: '#FFF8F0', border: '1px solid #C9A882', padding: '0.6rem 0.8rem', marginBottom: '1.2rem', lineHeight: 1.6 }}>
              {priceNotice}
            </p>
          )}

          <div style={{ borderTop: '1px solid #E8DDD3', paddingTop: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={summaryLabel}>Subtotal</span>
              <span style={summaryValue}>{formatMoney(subtotalShown, displayCurrency)}</span>
            </div>
            {appliedDiscount && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ ...summaryLabel, color: '#2E7D32' }}>Code {appliedDiscount.code}</span>
                <span style={{ ...summaryValue, color: '#2E7D32' }}>− {formatMoney(discountShown, displayCurrency)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={summaryLabel}>Shipping</span>
              {/* Nothing is charged for shipping at checkout. "TBD" next to a
                  total reads like a pending surprise charge, which is the last
                  thing a buyer wants to see on the payment step. */}
              <span style={{ ...summaryValue, color: '#C9A882' }}>Arranged after checkout</span>
            </div>
            {taxUsd > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={summaryLabel}>Tax ({shownTaxRate}%)</span>
                <span style={summaryValue}>{formatMoney(taxShown, displayCurrency)}</span>
              </div>
            )}
            <div style={{ borderTop: '1px solid #E8DDD3', paddingTop: '0.75rem', display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 500, color: '#2C2C2C' }}>Total</span>
              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', fontWeight: 500, color: '#2C2C2C' }}>
                {/* Paying by Paystack: show the exact Naira amount that will be charged. */}
                {payingInNaira ? ngnTotal : formatMoney(totalShown, displayCurrency)}
              </span>
            </div>
            {/* Which currency actually leaves the customer's account depends on
                the payment method, so the note follows the selection: Paystack
                charges Naira, the card form charges USD. */}
            {payingInNaira ? (
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', fontWeight: 300, color: '#9A8F87', marginTop: '0.25rem' }}>
                Charged in Naira by Paystack ({ngnTotal}).
              </p>
            ) : !isUsd && (
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', fontWeight: 300, color: '#9A8F87', marginTop: '0.25rem' }}>
                Card payments are charged in USD ({formatMoney(orderTotal, 'USD')}). Amounts in {displayCurrency} are approximate.
              </p>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @media (max-width: 900px) {
          .checkout-grid { grid-template-columns: 1fr !important; }
          .form-row { grid-template-columns: 1fr !important; }
        }
        /* The three steps were wider than a phone and were cut off both sides. */
        @media (max-width: 480px) {
          .checkout-steps, .checkout-step { gap: 0.5rem !important; }
          .checkout-step-line { width: 14px !important; }
        }
      `}</style>
    </div>
  );
}

const sectionHeading: React.CSSProperties = {
  fontFamily: "'Playfair Display', serif", fontSize: '1.3rem',
  fontWeight: 500, color: '#2C2C2C', marginBottom: '1.5rem',
};

const labelStyle: React.CSSProperties = {
  display: 'block', fontFamily: "'Jost', sans-serif",
  fontSize: '0.72rem', letterSpacing: '0.12em', textTransform: 'uppercase',
  color: '#9A8F87', marginBottom: '0.5rem',
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.85rem 1rem',
  backgroundColor: '#FFFFFF', border: '1px solid #E8DDD3',
  color: '#2C2C2C', fontFamily: "'Jost', sans-serif",
  fontSize: '0.88rem', fontWeight: 300, outline: 'none',
  appearance: 'none', marginBottom: '0',
};

const primaryBtn: React.CSSProperties = {
  width: '100%', padding: '1.1rem',
  backgroundColor: '#2C2C2C', color: '#FAF7F4',
  fontFamily: "'Jost', sans-serif", fontSize: '0.8rem',
  letterSpacing: '0.18em', textTransform: 'uppercase',
  border: 'none', cursor: 'pointer',
};

const summaryLabel: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', fontWeight: 300, color: '#9A8F87',
};

const summaryValue: React.CSSProperties = {
  fontFamily: "'Jost', sans-serif", fontSize: '0.82rem', color: '#2C2C2C',
};
