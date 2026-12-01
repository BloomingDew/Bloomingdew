'use client';

import { useEffect, useRef, useState } from 'react';
import { customerAuthHeader } from '../lib/auth-header';

type Props = {
  amount: number;
  items: { id: number; name: string; size: string; quantity: number; price: number; colourId?: string | null }[];
  shipping: {
    firstName: string; lastName: string; email: string; phone: string;
    address: string; apartment: string; city: string; postcode: string; country: string;
  };
  // Kept for callers; no longer sent. The server takes the account from the
  // signed-in session, never from the request body.
  userId?: string | null;
  discountCode?: string | null;
  // Browser cart session, so the server's stock check doesn't count this
  // shopper's own holds against them.
  sessionId?: string | null;
  loading: boolean;
  setLoading: (v: boolean) => void;
  onSuccess: (orderId: string) => void;
  // Payment taken but the order is not confirmed yet — show the honest state.
  onPendingConfirmation?: (reference: string) => void;
  // The server's total differs from the one shown: re-display before paying.
  onReprice?: (quote: unknown) => void;
  // The discount code no longer validates server-side: drop it from the page.
  onDiscountRejected?: () => void;
  onError: (msg: string) => void;
};

// One checkout attempt = one id (Square's idempotency key) + one card token.
// Both are re-sent unchanged when the outcome of a request is unknown, so the
// server and Square can recognise the retry and not charge a second time.
type Attempt = { id: string; token: string | null };

function newAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Older browsers: same shape, from getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const UNCONFIRMED = 'We could not confirm your payment. Please press Pay again to check — you will not be charged twice.';

declare global {
  interface Window { Square?: any }
}

export default function SquarePaymentForm({ amount, items, shipping, discountCode, sessionId, loading, setLoading, onSuccess, onPendingConfirmation, onReprice, onDiscountRejected, onError }: Props) {
  const attemptRef = useRef<Attempt | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardInstance = useRef<any>(null);
  const paymentsRef = useRef<any>(null);
  const [cardReady, setCardReady] = useState(false);
  const [initError, setInitError] = useState('');

  useEffect(() => {
    // Load Square Web Payments SDK
    if (document.getElementById('square-sdk')) {
      initSquare();
      return;
    }
    const script = document.createElement('script');
    script.id = 'square-sdk';
    script.src = process.env.NEXT_PUBLIC_SQUARE_ENV === 'production'
      ? 'https://web.squarecdn.com/v1/square.js'
      : 'https://sandbox.web.squarecdn.com/v1/square.js';
    script.onload = initSquare;
    script.onerror = () => setInitError('Failed to load payment SDK. Please refresh.');
    document.head.appendChild(script);

    return () => {
      cardInstance.current?.destroy?.();
    };
  }, []);

  const initSquare = async () => {
    if (!window.Square) { setInitError('Payment SDK not available.'); return; }
    try {
      const payments = window.Square.payments(
        process.env.NEXT_PUBLIC_SQUARE_APP_ID!,
        process.env.NEXT_PUBLIC_SQUARE_LOCATION_ID!,
      );
      paymentsRef.current = payments;
      const card = await payments.card({
        style: {
          '.input-container': { borderColor: '#E8DDD3', borderRadius: '0px' },
          '.input-container.is-focus': { borderColor: '#2C2C2C' },
          '.input-container.is-error': { borderColor: '#C0392B' },
          input: { color: '#2C2C2C' },
          'input::placeholder': { color: '#9A8F87' },
          '.message-icon': { color: '#C0392B' },
        },
      });
      if (cardRef.current) {
        await card.attach(cardRef.current);
        cardInstance.current = card;
        setCardReady(true);
      }
    } catch (err: any) {
      console.error('Square init error:', err);
      setInitError('Could not initialize payment form. Please refresh and try again.');
    }
  };

  const handlePay = async () => {
    if (!cardInstance.current || !cardReady) return;
    setLoading(true);
    onError('');

    // Reuse the attempt (and its card token) left by a request whose outcome
    // we never learned; otherwise start a new one.
    const attempt: Attempt = attemptRef.current ?? { id: newAttemptId(), token: null };
    attemptRef.current = attempt;

    try {
      if (!attempt.token) {
        const result = await cardInstance.current.tokenize();
        if (result.status !== 'OK') {
          const msg = result.errors?.map((e: any) => e.message).join(', ') || 'Card details invalid.';
          attemptRef.current = null; // nothing was sent
          onError(msg);
          setLoading(false);
          return;
        }
        attempt.token = result.token;
      }

      const res = await fetch('/api/square/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await customerAuthHeader()) },
        body: JSON.stringify({
          sourceId: attempt.token,
          attemptId: attempt.id,
          amountUsd: amount,
          items,
          shipping,
          discountCode: discountCode || null,
          sessionId: sessionId || null,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.orderId) {
        attemptRef.current = null;
        onSuccess(data.orderId);
        return;
      }

      // Charged, but the order is still being confirmed on our side.
      if (res.ok && data.pendingConfirmation) {
        attemptRef.current = null;
        if (onPendingConfirmation) onPendingConfirmation(String(data.reference || attempt.id));
        else onSuccess(String(data.reference || attempt.id));
        return;
      }

      if (data.charged === false) {
        // The server is certain no money moved: the next press is a new attempt
        // with a fresh card token.
        attemptRef.current = null;
        if (data.code === 'price_changed' && data.quote && onReprice) onReprice(data.quote);
        if (data.code === 'invalid_discount' && onDiscountRejected) onDiscountRejected();
        onError(data.error || 'Payment failed. Please try again.');
        setLoading(false);
        return;
      }

      // Anything else: we don't know whether the charge happened. Keep the
      // attempt so pressing Pay again re-sends the identical request.
      onError(data.error || UNCONFIRMED);
      setLoading(false);
    } catch {
      // Network failure after the request may have left — same as above.
      onError(UNCONFIRMED);
      setLoading(false);
    }
  };

  if (initError) {
    return (
      <div style={{ padding: '1.5rem', border: '1px solid #E8DDD3', backgroundColor: '#FFF8F0' }}>
        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#C0392B' }}>{initError}</p>
      </div>
    );
  }

  return (
    <div>
      {/* Square card input */}
      <div style={{ marginBottom: '1.5rem' }}>
        <label style={labelStyle}>Card Details</label>
        <div
          ref={cardRef}
          style={{
            minHeight: '48px',
            border: '1px solid #E8DDD3',
            padding: '0.75rem 1rem',
            backgroundColor: '#FFFFFF',
          }}
        />
        {!cardReady && !initError && (
          <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#9A8F87', marginTop: '0.5rem' }}>
            Loading card form...
          </p>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9A8F87" strokeWidth="1.5">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
        </svg>
        <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#9A8F87', letterSpacing: '0.05em' }}>
          Payments secured by Square — your card details are never stored.
        </span>
      </div>

      <button
        onClick={handlePay}
        disabled={loading || !cardReady}
        style={{
          width: '100%', padding: '1.1rem',
          backgroundColor: loading || !cardReady ? '#9A8F87' : '#2C2C2C',
          color: '#FAF7F4',
          fontFamily: "'Jost', sans-serif", fontSize: '0.8rem',
          letterSpacing: '0.18em', textTransform: 'uppercase',
          border: 'none', cursor: loading || !cardReady ? 'not-allowed' : 'pointer',
          transition: 'background-color 0.2s',
        }}
      >
        {loading ? 'Processing...' : `Pay $${amount.toFixed(2)}`}
      </button>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block', fontFamily: "'Jost', sans-serif",
  fontSize: '0.72rem', letterSpacing: '0.12em', textTransform: 'uppercase',
  color: '#9A8F87', marginBottom: '0.5rem',
};
