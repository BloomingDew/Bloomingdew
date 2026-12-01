'use client';

import { useState } from 'react';
import Link from 'next/link';
import { JOST, PLAYFAIR, eyebrow, errorText } from './styles';

export type OrderItem = {
  id?: string | number | null;
  name: string;
  size?: string | null;
  quantity: number;
  price: string | number;
  colour?: string | null;
  colourName?: string | null;
};

export type Order = {
  id: string;
  created_at: string;
  status: string;
  total: number;
  subtotal?: number | null;
  shipping_cost?: number | null;
  discount_code?: string | null;
  discount_usd?: number | null;
  tax_usd?: number | null;
  items: OrderItem[] | null;
  shipping_address?: unknown;
  customer_name?: string | null;
  customer_phone?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  charged_amount?: number | null;
  charged_currency?: string | null;
};

export const ORDER_COLUMNS =
  'id, created_at, status, total, subtotal, shipping_cost, discount_code, discount_usd, tax_usd, items, shipping_address, customer_name, customer_phone, tracking_number, tracking_url, charged_amount, charged_currency';

// What the customer should read, not the internal status name. "Paid" told
// them nothing about where their order was.
const STATUS_LABELS: Record<string, string> = {
  pending: 'Awaiting payment',
  paid: 'Being prepared',
  in_production: 'Being made',
  shipped: 'On its way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const STATUS_COLORS: Record<string, { bg: string; color: string }> = {
  pending: { bg: '#FFF3E0', color: '#E65100' },
  paid: { bg: '#FFF3E0', color: '#E65100' },
  in_production: { bg: '#E3F2FD', color: '#1565C0' },
  shipped: { bg: '#F3E5F5', color: '#6A1B9A' },
  delivered: { bg: '#E8F5E9', color: '#2E7D32' },
};

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

// Item prices are numbers on current orders and strings ("$120.00") on old ones.
const toNumber = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const charged = (amount: number, currency: string) => {
  try {
    return amount.toLocaleString('en-US', { style: 'currency', currency });
  } catch {
    // Not a currency code Intl knows: still show what was taken.
    return `${amount.toLocaleString('en-US')} ${currency}`;
  }
};

// Only ever link out to a web address: a tracking_url is free text typed in
// the admin, and "javascript:" in an href would run on the customer's page.
const safeTrackingUrl = (url?: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

// Checkout stores { address, apartment, city, postcode, country }. Older rows
// may hold a plain string.
const addressLines = (value: unknown): string[] => {
  if (!value) return [];
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (typeof value !== 'object') return [];
  const a = value as Record<string, unknown>;
  const text = (k: string) => (typeof a[k] === 'string' ? (a[k] as string).trim() : '');
  return [
    text('address'),
    text('apartment'),
    [text('city'), text('postcode')].filter(Boolean).join(' '),
    text('country'),
  ].filter(Boolean);
};

const itemMeta = (item: OrderItem) =>
  [item.colourName || item.colour, item.size ? `Size ${item.size}` : '', `Qty ${item.quantity}`].filter(Boolean).join(' · ');

const row: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', gap: '1rem',
  fontFamily: JOST, fontSize: '0.9rem', color: '#5C5450', fontVariantNumeric: 'tabular-nums',
};
const text: React.CSSProperties = { fontFamily: JOST, fontSize: '0.9rem', fontWeight: 300, color: '#5C5450', lineHeight: 1.6 };
const link: React.CSSProperties = { color: '#2C2C2C', textDecoration: 'underline', textUnderlineOffset: '3px' };
// An inline link is one line of text tall. Padding with an equal negative
// margin grows the tap area to 44px without moving anything around it.
const inlineLink: React.CSSProperties = { ...link, display: 'inline-block', padding: '11px 0', margin: '-11px 0' };

function OrderCard({ order }: { order: Order }) {
  const [open, setOpen] = useState(false);
  const items = Array.isArray(order.items) ? order.items : [];
  const number = order.id.slice(0, 8).toUpperCase();
  const detailsId = `order-details-${order.id}`;
  const trackingUrl = safeTrackingUrl(order.tracking_url);
  const hasTracking = Boolean(order.tracking_number || trackingUrl);
  const shipTo = addressLines(order.shipping_address);
  const pieces = items.reduce((n, i) => n + (Number(i.quantity) || 0), 0);
  const subtotal = order.subtotal != null ? Number(order.subtotal) : items.reduce((n, i) => n + toNumber(i.price) * (Number(i.quantity) || 0), 0);
  const discount = Number(order.discount_usd) || 0;
  const tax = Number(order.tax_usd) || 0;
  const showCharged = typeof order.charged_amount === 'number' && !!order.charged_currency && order.charged_currency.toUpperCase() !== 'USD';

  return (
    <li style={{ border: '1px solid #E8DDD3', padding: 'clamp(1rem, 4vw, 1.5rem)', backgroundColor: '#FFFFFF' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h3 style={{ ...eyebrow, fontWeight: 400, marginBottom: '0.25rem' }}>Order #{number}</h3>
          <p style={{ fontFamily: JOST, fontSize: '0.9rem', color: '#5C5450' }}>
            {new Date(order.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span style={{
            padding: '0.3rem 0.75rem', fontSize: '0.75rem', letterSpacing: '0.08em', textTransform: 'uppercase',
            fontFamily: JOST, whiteSpace: 'nowrap',
            backgroundColor: STATUS_COLORS[order.status]?.bg || '#F5F5F5',
            color: STATUS_COLORS[order.status]?.color || '#5C5450',
          }}>
            {STATUS_LABELS[order.status] || order.status?.replace('_', ' ')}
          </span>
          <p style={{ fontFamily: JOST, fontSize: '0.95rem', fontWeight: 500, color: '#2C2C2C', fontVariantNumeric: 'tabular-nums' }}>
            {money(Number(order.total) || 0)}
          </p>
        </div>
      </div>

      {/* Collapsed: one line saying what was bought, and tracking if it exists. */}
      {!open && (
        <div style={{ marginTop: '0.9rem', paddingTop: '0.9rem', borderTop: '1px solid #F5F5F5' }}>
          {items.length > 0 && (
            <p className="wrap-anywhere" style={text}>
              {items[0].name}
              {items.length > 1 ? ` and ${items.length - 1} more` : ''}
              {pieces > 1 ? ` (${pieces} pieces)` : ''}
            </p>
          )}
          {hasTracking && (
            <p className="wrap-anywhere" style={{ fontFamily: JOST, fontSize: '0.9rem', color: '#2C2C2C', marginTop: '0.35rem' }}>
              Tracking{order.tracking_number ? `: ${order.tracking_number}` : ''}
              {trackingUrl && (
                <>
                  {' '}
                  <a href={trackingUrl} target="_blank" rel="noopener noreferrer" style={inlineLink}>Track this order</a>
                </>
              )}
            </p>
          )}
        </div>
      )}

      {open && (
        <div id={detailsId} style={{ marginTop: '0.9rem', paddingTop: '1rem', borderTop: '1px solid #F5F5F5', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <ul aria-label={`Items in order ${number}`} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {items.map((item, i) => {
              const qty = Number(item.quantity) || 0;
              const unit = toNumber(item.price);
              const hasId = item.id !== undefined && item.id !== null && String(item.id) !== '';
              return (
                <li key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <p className="wrap-anywhere" style={{ fontFamily: JOST, fontSize: '0.95rem', color: '#2C2C2C' }}>
                      {hasId ? (
                        <Link href={`/products/${encodeURIComponent(String(item.id))}`} style={inlineLink}>{item.name}</Link>
                      ) : item.name}
                    </p>
                    <p className="wrap-anywhere" style={{ ...text, fontSize: '0.875rem' }}>{itemMeta(item)}</p>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                    <p style={{ fontFamily: JOST, fontSize: '0.95rem', color: '#2C2C2C' }}>{money(unit * qty)}</p>
                    {qty > 1 && <p style={{ fontFamily: JOST, fontSize: '0.8rem', color: '#9A8F87' }}>{money(unit)} each</p>}
                  </div>
                </li>
              );
            })}
          </ul>

          <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem', paddingTop: '1rem', borderTop: '1px solid #F5F5F5' }}>
            <div style={row}><dt>Subtotal</dt><dd style={{ margin: 0 }}>{money(subtotal)}</dd></div>
            {discount > 0 && (
              <div style={row}>
                <dt className="wrap-anywhere">Discount{order.discount_code ? ` (${order.discount_code})` : ''}</dt>
                <dd style={{ margin: 0, color: '#2E7D32', flexShrink: 0 }}>−{money(discount)}</dd>
              </div>
            )}
            {tax > 0 && <div style={row}><dt>Tax</dt><dd style={{ margin: 0 }}>{money(tax)}</dd></div>}
            {order.shipping_cost != null && (
              <div style={row}><dt>Shipping</dt><dd style={{ margin: 0 }}>{Number(order.shipping_cost) > 0 ? money(Number(order.shipping_cost)) : 'Free'}</dd></div>
            )}
            <div style={{ ...row, color: '#2C2C2C', fontWeight: 500, paddingTop: '0.5rem', marginTop: '0.2rem', borderTop: '1px solid #E8DDD3' }}>
              <dt>Total</dt><dd style={{ margin: 0 }}>{money(Number(order.total) || 0)}</dd>
            </div>
            {showCharged && (
              <div style={{ ...row, fontSize: '0.875rem' }}>
                <dt>Charged to you in {order.charged_currency!.toUpperCase()}</dt>
                <dd style={{ margin: 0, flexShrink: 0 }}>{charged(order.charged_amount!, order.charged_currency!.toUpperCase())}</dd>
              </div>
            )}
          </dl>

          {(shipTo.length > 0 || order.customer_name) && (
            <div>
              <h4 style={{ ...eyebrow, fontWeight: 400, marginBottom: '0.35rem' }}>Delivery address</h4>
              <p className="wrap-anywhere" style={text}>
                {order.customer_name && <><span style={{ color: '#2C2C2C', fontWeight: 400 }}>{order.customer_name}</span><br /></>}
                {shipTo.map((l, i) => <span key={i}>{l}{i < shipTo.length - 1 && <br />}</span>)}
                {order.customer_phone && <><br />{order.customer_phone}</>}
              </p>
            </div>
          )}

          {hasTracking && (
            <div>
              <h4 style={{ ...eyebrow, fontWeight: 400, marginBottom: '0.35rem' }}>Tracking</h4>
              {order.tracking_number && <p className="wrap-anywhere" style={{ ...text, color: '#2C2C2C', fontWeight: 400 }}>{order.tracking_number}</p>}
              {trackingUrl && (
                <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="tap" style={{ ...link, fontFamily: JOST, fontSize: '0.9rem' }}>
                  Track this order
                </a>
              )}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        aria-label={`${open ? 'Hide' : 'View'} details for order ${number}`}
        onClick={() => setOpen(o => !o)}
        style={{
          marginTop: '0.75rem', width: '100%', minHeight: '44px',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
          fontFamily: JOST, fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase',
          color: '#2C2C2C', background: 'none', border: '1px solid #E8DDD3', borderRadius: 0, cursor: 'pointer',
        }}
      >
        {open ? 'Hide details' : 'View details'}
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : 'none' }}>
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </li>
  );
}

export default function OrdersTab({ orders, error }: { orders: Order[] | null; error: string }) {
  if (error) return <p role="alert" style={errorText}>{error}</p>;

  // Still loading: say nothing rather than flash "No orders yet" at someone
  // who has orders.
  if (orders === null) {
    return (
      <div aria-busy="true" aria-label="Loading your orders" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {[0, 1].map(i => <div key={i} className="skeleton" style={{ height: '132px' }} />)}
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '5rem 0' }}>
        <p style={{ fontFamily: PLAYFAIR, fontSize: '1.3rem', color: '#2C2C2C', marginBottom: '0.75rem' }}>No orders yet</p>
        <p style={{ fontFamily: JOST, fontSize: '0.9rem', fontWeight: 300, color: '#5C5450', marginBottom: '2rem' }}>Your order history will appear here.</p>
        <Link href="/shop" style={{ fontFamily: JOST, fontSize: '0.78rem', letterSpacing: '0.15em', textTransform: 'uppercase', padding: '0 2rem', minHeight: '50px', display: 'inline-flex', alignItems: 'center', backgroundColor: '#2C2C2C', color: '#FAF7F4' }}>
          Shop Now
        </Link>
      </div>
    );
  }

  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {orders.map(order => <OrderCard key={order.id} order={order} />)}
    </ul>
  );
}
