'use client';

import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import { BASE_CURRENCY, formatMoney, subtotalLocal } from '../lib/currency';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { useOverlay } from './useOverlay';

function CountdownTimer({ expiresAt }: { expiresAt: Date | string }) {
  const [timeLeft, setTimeLeft] = useState('');
  // expiresAt is a plain string after cart rehydration from localStorage.
  const expiryMs = new Date(expiresAt).getTime();

  useEffect(() => {
    const update = () => {
      const diff = expiryMs - Date.now();
      if (diff <= 0) { setTimeLeft('Expired'); return; }
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${mins}:${secs.toString().padStart(2, '0')}`);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [expiryMs]);

  const isUrgent = expiryMs - Date.now() < 5 * 60 * 1000;

  return (
    <span style={{
      fontFamily: "'Jost', sans-serif", fontSize: '0.72rem',
      color: isUrgent ? '#C0392B' : '#9A8F87',
      display: 'flex', alignItems: 'center', gap: '0.3rem',
      // Fixed-width digits: the line does not jitter as the seconds tick.
      fontVariantNumeric: 'tabular-nums',
    }}>
      <span aria-hidden="true">⏱</span>
      {timeLeft === 'Expired' ? 'Reservation expired' : `Reserved for ${timeLeft}`}
    </span>
  );
}

export default function CartDrawer() {
  const { items, isOpen, closeCart, removeItem, updateQuantity, totalPriceUsd, totalItems } = useCart();
  const { format, currency, rates } = useCurrency();
  // In a non-USD currency each line is rounded on its own, so the subtotal
  // must be the sum of those rounded lines or it will not match what the
  // shopper can add up on screen.
  const rate = rates[currency];
  const subtotalShown = currency === BASE_CURRENCY || rate === undefined
    ? format(totalPriceUsd)
    : formatMoney(subtotalLocal(items, rate, currency), currency);
  const router = useRouter();
  const [stockErrors, setStockErrors] = useState<Record<string, string>>({});
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Escape, focus trap, page scroll lock and focus return (see useOverlay).
  useOverlay(isOpen, closeCart, panelRef, closeRef);

  const handleQuantity = async (id: number, size: string, quantity: number, colourId: string | null = null) => {
    const key = `${id}-${colourId ?? 'x'}-${size}`;
    const result = await updateQuantity(id, size, quantity, colourId);
    setStockErrors(prev => {
      const next = { ...prev };
      if (result.success) delete next[key];
      else next[key] = result.message || 'Unable to update quantity.';
      return next;
    });
  };

  return (
    <>
      {/* Backdrop. Always mounted so it can fade out as well as in. */}
      <div className="drawer-backdrop" data-open={isOpen} onClick={closeCart} aria-hidden="true" />

      {/* Drawer. While closed it is inert: off-screen content must not be
          reachable by Tab or read out by a screen reader. Its height is
          100dvh (see .drawer-panel in globals.css), so the checkout button
          clears the mobile browser's URL bar. */}
      <div
        ref={panelRef}
        className="drawer-panel"
        data-open={isOpen}
        inert={!isOpen}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bag-title"
      >

        {/* Header */}
        <div style={{
          padding: 'calc(0.75rem + env(safe-area-inset-top, 0px)) max(calc(var(--gutter) - 13px), 0.25rem) 0.75rem var(--gutter)',
          borderBottom: '1px solid #E8DDD3',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem' }}>
            <h2 id="bag-title" style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.2rem', fontWeight: 500, color: '#2C2C2C' }}>
              Your Bag
            </h2>
            {totalItems > 0 && (
              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87' }}>
                {totalItems} {totalItems === 1 ? 'item' : 'items'}
              </span>
            )}
          </div>
          <button ref={closeRef} type="button" onClick={closeCart} aria-label="Close bag" className="icon-btn">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Items */}
        <div className="drawer-scroll" style={{ padding: '1.5rem var(--gutter)' }}>
          {items.length === 0 ? (
            <div style={{ textAlign: 'center', paddingTop: '4rem' }}>
              <p style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.1rem', color: '#2C2C2C', marginBottom: '0.75rem' }}>
                Your bag is empty
              </p>
              <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', fontWeight: 300, color: '#9A8F87', marginBottom: '1.5rem' }}>
                Discover pieces made just for you.
              </p>
              <button type="button" className="tap" onClick={closeCart} style={{
                fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', letterSpacing: '0.15em',
                textTransform: 'uppercase', textDecoration: 'underline', textUnderlineOffset: '5px',
                color: '#2C2C2C',
              }}>
                Continue Shopping
              </button>
            </div>
          ) : (
            <ul style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', listStyle: 'none' }}>
              {items.map((item) => {
                const key = `${item.id}-${item.colourId ?? 'x'}-${item.size}`;
                const image = item.image;
                return (
                  <li key={key} style={{
                    display: 'flex', gap: '1rem', paddingBottom: '1.5rem',
                    borderBottom: '1px solid #E8DDD3',
                  }}>
                    {/* Photo: the same 3:4 frame as everywhere else. */}
                    <div aria-hidden="true" style={{
                      width: '78px', aspectRatio: '3 / 4', flexShrink: 0, alignSelf: 'flex-start',
                      backgroundColor: '#E8DDD3', position: 'relative', overflow: 'hidden',
                    }}>
                      {image && <Image src={image} alt="" fill sizes="78px" style={{ objectFit: 'cover' }} />}
                    </div>

                    {/* min-width: 0 lets a long name wrap instead of pushing
                        the price and Remove off the edge of the drawer. */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p className="wrap-anywhere" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', fontWeight: 400, color: '#2C2C2C', marginBottom: '0.25rem' }}>
                        {item.name}
                      </p>
                      <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', fontWeight: 300, color: '#9A8F87', marginBottom: '0.4rem' }}>
                        {item.colourName ? `${item.colourName} · ` : ''}Size: {item.size}
                      </p>
                      {item.expiresAt && !item.madeToOrder && (
                        <div style={{ marginBottom: '0.5rem' }}>
                          <CountdownTimer expiresAt={item.expiresAt} />
                        </div>
                      )}
                      {item.madeToOrder && (
                        <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.72rem', color: '#9A8F87', marginBottom: '0.5rem' }}>
                          Made to order
                        </p>
                      )}

                      {/* Quantity + price + remove */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.25rem 0.5rem' }}>
                        <div role="group" aria-label={`Quantity of ${item.name}`} style={{ display: 'flex', alignItems: 'center', border: '1px solid #E8DDD3' }}>
                          <button
                            type="button"
                            aria-label={item.quantity <= 1 ? `Remove ${item.name} from bag` : 'Decrease quantity'}
                            onClick={() => handleQuantity(item.id, item.size, item.quantity - 1, item.colourId ?? null)}
                            style={{ width: '44px', height: '44px', color: '#2C2C2C', fontSize: '1rem' }}>
                            <span aria-hidden="true">−</span>
                          </button>
                          <span aria-live="polite" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', minWidth: '24px', textAlign: 'center', color: '#2C2C2C', fontVariantNumeric: 'tabular-nums' }}>
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => handleQuantity(item.id, item.size, item.quantity + 1, item.colourId ?? null)}
                            style={{ width: '44px', height: '44px', color: '#2C2C2C', fontSize: '1rem' }}>
                            <span aria-hidden="true">+</span>
                          </button>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginLeft: 'auto' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.1rem', fontVariantNumeric: 'tabular-nums' }}>
                            {item.originalPriceUsd && (
                              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#B0A8A0', textDecoration: 'line-through' }}>
                                {format(item.originalPriceUsd)}
                              </span>
                            )}
                            <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.88rem', color: item.originalPriceUsd ? '#C0392B' : '#2C2C2C', fontWeight: item.originalPriceUsd ? 500 : 400 }}>
                              {format(item.priceUsd)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="tap"
                            aria-label={`Remove ${item.name} from bag`}
                            onClick={() => removeItem(item.id, item.size, item.colourId ?? null)}
                            style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', color: '#9A8F87', letterSpacing: '0.08em', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                            Remove
                          </button>
                        </div>
                      </div>
                      {stockErrors[key] && (
                        <p role="alert" style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.78rem', color: '#C0392B', marginTop: '0.5rem' }}>
                          {stockErrors[key]}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer: padded clear of the home indicator (see .drawer-foot). */}
        {items.length > 0 && (
          <div className="drawer-foot">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.85rem', color: '#9A8F87', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Subtotal
              </span>
              <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.95rem', fontWeight: 400, color: '#2C2C2C', fontVariantNumeric: 'tabular-nums' }}>
                {subtotalShown}
              </span>
            </div>
            <p style={{ fontFamily: "'Jost', sans-serif", fontSize: '0.75rem', fontWeight: 300, color: '#9A8F87', marginBottom: '1rem', textAlign: 'center' }}>
              Shipping to be confirmed
            </p>
            <button type="button" style={{
              width: '100%', minHeight: '54px',
              backgroundColor: '#2C2C2C', color: '#FAF7F4',
              fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
              letterSpacing: '0.18em', textTransform: 'uppercase',
              marginBottom: '0.75rem',
            }} onClick={() => { closeCart(); router.push('/checkout'); }}>
              Checkout
            </button>
            <button type="button" onClick={closeCart} style={{
              width: '100%', minHeight: '50px',
              backgroundColor: 'transparent', color: '#2C2C2C',
              fontFamily: "'Jost', sans-serif", fontSize: '0.78rem',
              letterSpacing: '0.15em', textTransform: 'uppercase',
              border: '1px solid #E8DDD3',
            }}>
              Continue Shopping
            </button>
          </div>
        )}
      </div>
    </>
  );
}
